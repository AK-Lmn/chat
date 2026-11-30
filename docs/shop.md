# Shops

A shop is not a one-page site. It has a home page, collection pages, product pages and a cart, and it ends at Thor's own hosted
checkout. The model sends words only; chat draws every page on the Worker. Prices always come from Thor, never from us.

Say "make me an online shop for candles" and the model sends one `shop` action; chat then asks about a Thor store first (see Ask first). A "site" (`src/sites.js`) stays the one-page
website that only shows things.

## The spec

Stored as JSON by `cleanShop` (`src/shop.js`). Everything else the model sends (price, stock, sku, currency, checkoutUrl, image, any url) is dropped.

```json
{
  "name": "Hearth",
  "tagline": "Warm things",
  "look": "cinematic",
  "accent": "midnight",
  "collections": [{ "name": "Candles", "slug": "candles", "blurb": "Slow light" }],
  "source": "preview",
  "store": { "slug": "...", "storeId": "...", "channelId": "...", "market": "...", "currency": "..." }
}
```

- `look` is `cinematic` or `editorial` and `accent` one of the four in `src/sites.js`; an unknown value falls back.
- At most 12 collections. Emails and phone numbers are removed from every word.
- `store` is optional and holds opaque ids only (`[A-Za-z0-9_-]{1,64}`), from the connect flow, never typed into chat. `cleanShop` drops `store`, `source` and `publicStore` from model input, so the model cannot ask for `source: "thor"`; only the server sets them (grant flow, or the owner-only public store below).
- The spec is capped at 32 KB.

## Routes

| Route | Page |
| --- | --- |
| `GET /shop/<id>` | Home: name, collections, products |
| `GET /shop/<id>/collections/<slug>` | One collection, with `?after=<cursor>` for the next page |
| `GET /shop/<id>/products/<handle>` | One product; the handle is Thor's product id |
| `GET /shop/<id>/cart` | The cart, drawn in the browser from Thor's last answer |
| `POST /shop/<id>/api/cart-create`, `cart-add-line` | The cart's only calls to Thor, through the Worker. Anything else is 400; in preview 409 |

`<id>` is 16 hex characters. The spec is one row of the existing `sites` table with the id `shop-<id>`, so there is no new table. A `/s/`
page can never be a shop and a `/shop/` page can never be a site. Sites cleanup skips `shop-` rows; shops are counted and dropped on their own.

## Preview and Thor

- `preview` (the default): the spec's words and collection names with placeholder tiles (outline art, no photo) and **no price**. A banner says "Preview: not connected to a Thor store. Prices and checkout appear once your store is connected." The cart and the Checkout button are off. We invent no fixture prices.
- `thor`: `thorSource` (`src/shop-source.js`) reads Thor live on every request through login.flisk.si's `/commerce/` proxy (`capabilities/commerce.json`). It is fully coded and tested against an injected fetch, but it only switches on when something hands the Worker a store grant (`commerceConn`). Nothing does yet, so without a public store (next section) every shop is a preview.

`thorSource` allows five operations only (`ProductGrid`, `ProductDetail`, `ProductPrice`, `CartCreate`, `CartAddLine`) with validated
variables. It quotes search text, times out after 12 seconds, refuses redirects, caps an answer at 512 KB, drops `extensions`, reduces an
error to one short message and never puts the grant in anything it returns. Credentials arrive only as the injected `conn`; nothing is read from the environment.

Collections are the shop's own named collections matched by name to Thor's categories, because the Storefront schema exposes categories only. The categories come from the `categories` field of a `ProductGrid` answer, not from the `categories_list` capability (`GET /categories`), which this shop does not call; it stays in `capabilities/commerce.json` because that file is a copy of the connectors repo. When no category matches, the collection page shows Thor's note ("No category in this store matches that collection yet.") instead of an unexplained empty list.

A collection named without Latin letters or digits (Cyrillic, CJK) gets the generated slug `c<position>`; its name is kept for display.

Who may set the store: the model sends words only. `cleanShop` ignores any `store` or `source` in model input, so a model-made shop is always a preview. Only `loadShop` reads back stored store ids (`{ trusted: true }`), and when a shop is live the grant answer `commerceConn({ login, spec })` is the only source of store ids: `spec.store` is never merged in. A real `commerceConn` must return a grant that belongs to `login`, the shop's owner, and must not look one up from `spec.store`; the grant is spent on behalf of every anonymous visitor, so it must never be someone else's.

## Ask first: connect a Thor store or make a preview

Asking chat for a shop no longer publishes a placeholder at once, for a page that says it can draw the buttons. The page sends `askShop: true` and `shopState` ('made' once an assistant message holds a shop link of this site, 'asked' once the question was put), both computed over the **whole** chat, because the server only sees the last 6 messages. Other clients (`/classic`, `/embed`, the browser-pod socket, voice) never send `askShop`, so they keep the old direct preview.

When the model sends a `shop` action and `shouldAskShop` (`src/shop.js`) says yes, the loop (`src/loop.js`) builds **nothing**: it emits a `shopask` event carrying the cleaned spec and answers with `SHOP_ASK`: make a preview first (sample products, no prices, checkout off), or connect a Thor store (what Thor is; the store has to be public; protected stores are not supported); never paste a token. The page (`web/src/App.jsx`) draws two buttons under it:

- **Connect now** (owners) opens the ids dialog in create mode: slug, store id, price channel id, country, currency. **Make my shop with this store** calls `POST /api/shop-create` with `{ spec, store }`. A guest sees **Sign in to connect** instead, since connecting needs GitHub sign-in.
- **Make a preview** calls the same route with `{ spec }`.

`POST /api/shop-create` (`askedShop` in `src/shop-route.js`) is the only place the owner can create and attach in one step. Same-origin and a session are required. The spec is run through `cleanShop` again, so `price`, `source`, `store`, `publicStore` and anything else the page sends are dropped; the ids go through `cleanPublicStore`. A store with an anonymous session is 403 (a guest can still make a preview). Only a call that attaches a store counts toward the 20-per-day `shop-store` limit; previews never use it. No new table: it is the same `sites` row `publishShop` writes. The route does not check that the store exists or has products: the shop shows the preview until Thor answers, and the copy says so.

Asked once per chat: a shop link (assistant message) or the question itself in the chat, or `shopState`, means a later `shop` action is built directly. So a typed answer ("preview", "yes", "make it with candles") builds the preview instead of asking again, and a new message removes the old buttons. When the shop is made the question text is replaced by the link card. The ask is a UX step, not a gate: a client can claim `shopState: 'made'` and get a preview, never a store.

Known limits: the spec lives in the page between the question and the choice; signing in with GitHub reloads the page and loses the pending buttons (a typed answer still builds the preview); a chat reopened from the list shows the question without buttons.

## Behaviour change: shop requests are previews

The prompt no longer sends "a shop" to the Flisk app path (a real app with its own API). Every shop request now goes to the `shop` action, which makes a preview with placeholder tiles, no prices and checkout off, until the owner attaches a public Thor store (see Public stores) or login can hand out a Thor store grant. Until then chat cannot make a shop that sells anything. Say so plainly to the user.

## Public stores (built)

A shop's owner can attach a Thor project whose Storefront API is public (no token). `publicThorSource` (`src/shop-source.js`) is the source.

- **Attach:** `POST /api/shop-store` with `{ shop, store: { slug, storeId, priceChannelId, country, currency } }`. Same-origin, a session, GitHub sign-in (an anonymous session gets 403), the shop must belong to the caller (else 404), at most 20 attaches per owner per day (429). The ids are validated again by `cleanPublicStore` and on every call. The model and visitors cannot set it.
- **Detach:** the same route with `{ shop, detach: true }` removes `publicStore`, and only when there is one (same owner check, session, GitHub sign-in and daily limit). A shop with no public store is left untouched (200, `changed: false`), so it is never downgraded. A shop that also has a granted store (`spec.store`) stays `thor` after the public store goes. `store: null` is not a detach (400), so a bad attach can never remove a store.
- **Status:** `{ shop, status: true }` changes nothing and does not count against the daily limit. Every answer carries `source`, `changed`, `grant` (a granted store is on the shop) and `store` (slug, country, currency of the public store, or null). The ids are format-checked only; Thor is not asked on attach, so a wrong id or a protected store is saved. A protected store (401/403 or an auth error code) shows the preview; a wrong id answers a GraphQL error that is not an auth error, and the shop then stays live and shows an error line instead of products.
- **Owner UI:** under a shop link in chat the "Connect a store" button (same-site `/shop/<16 hex>` links only) opens a dialog (`web/src/ShopStore.jsx`, state and calls in `web/src/shop-store.js`, which mirrors `cleanPublicStore`; the server checks again). The card says "Shop" with sample products until connected, and that connecting works on your own shops only. The dialog reads the status when it opens and says "Store ids saved: <slug> (country-currency). Not checked against Thor." or "Preview only", never "connected"; Disconnect is enabled only when a public store is attached. Saving says the ids are not checked against Thor, that a protected store shows the preview and that a wrong id shows an error instead of products. Fields: project slug, store id, price channel id, country, currency; errors are on the inputs and the first bad one is focused. It says plainly that only public Thor stores work, that protected stores are not supported, and never to paste a token (there is no token field). An anonymous visitor sees that GitHub sign-in is needed. Server errors are shown as sent. Every string, including every server error of the route, is in `src/i18n.js` (uk) and `src/i18n-ja.js` (ja); `test/shop-store-ui.test.js` reads the error strings from the source and checks them.
- **Host and documents:** every call goes to `https://api.thorcommerce.io/<slug>/storefront/graphql`; the slug is the only part from the owner and is a strict `[a-z0-9-]` label. Five fixed documents only, the reference storefront's own (see Parity): `ProductGrid`, `ProductDetail`, `ProductPrice`, `CartCreate`, `CartAddLine`. No token, cookie or authorization header is ever sent; redirects are refused, 12 s timeout, 512 KB cap.
- **Protected store:** an HTTP 401/403, or a GraphQL error whose `extensions.code` is `UNAUTHENTICATED`, `UNAUTHORIZED` or `FORBIDDEN`, means the project needs `x-thor-storefront-token`. The error text is never searched for words such as "token" or "permission". Any other Thor failure (a wrong store id, an unknown channel, a bad cursor) is not protected: the shop stays live and shows one error line. The shop then falls back to the preview with the notice "This store is protected; connecting protected stores is not available yet." (the banner shows that notice only) and the cart answers 409. Detection is a guess about Thor's codes (the reference has none, see Parity).
- **Collections:** the shop's collections are matched by name to the `categories` of the `ProductGrid` answer, and a collection page filters with `category_id:"<id>"` exactly as the reference BFF does. A collection with no matching category shows no products and says so.
- **Cart and checkout:** the cart page shows Thor's lines, subtotal and total text and the `checkoutUrl`. The Checkout link is kept only when it is `https`, has no username or password, and its host is `thorcommerce.io` or a subdomain (`thorCheckoutUrl`); anything else is dropped and no Checkout button shows.
- **Prices:** only Thor's `price.value`, formatted from `centAmount` and `fractionDigits`; never computed.

## Parity with flisk-thor-storefront

The reference is the Flisk Thor storefront, `flisk-sh/flisk-thor-storefront` (read at commit `a3cb11bd241e2cf8bb9cfa92707ae249a6510ae0`). Its `thor-bff` is the only code that talks to Thor there. Chat's public-store source follows it; `test/shop-thor-parity.test.js` checks the documents against copies in `test/fixtures/flisk-thor-storefront/` (`SOURCE.md` there names the repo and commit). **Nothing has run against a real Thor store yet**: not the reference, not chat. Every check is against a fake fetch and hand-made answers (`answers.json`) whose keys the tests check against what the documents select (`test/shop-thor-parity.test.js`).

Only the five documents are verified against the reference (byte for byte). The behaviour is modelled on the reference's code and pinned by hand-written expectations, not run against Thor or against the reference's own tests.

**Documents: byte-identical (tested)**

- The five GraphQL documents, and the request body and variables built from them (list below).

**Behaviour: modelled on the reference, unverified against Thor**

- The five GraphQL documents (`ProductGrid`, `ProductDetail`, `ProductPrice`, `CartCreate`, `CartAddLine`), byte for byte (`src/thor-documents.js`). Chat used to send four documents of its own (different variable names, product by slug, extra fields, no `ProductPrice`); those are gone.
- Request body `{ query, operationName, variables }` and endpoint `https://api.thorcommerce.io/<slug>/storefront/graphql`.
- Variables and types: `storeId`, `priceChannelId`, `priceCountry`, `priceCurrency` on products; `query` and `after` (both `null` when unset) on the grid; `id` on detail and price; `input { storeId, priceChannelId, currency, countryCode }` on `CartCreate` (no line items); `input { cartId, lineItems: [{ variantId, quantity }] }` on `CartAddLine`, quantity a whole number from 1 to 10000.
- Search and category filters: `JSON.stringify(search)` and `category_id:"<id>"`, joined with ` AND `, so user text cannot add filter expressions.
- Anonymous vs protected: the token header is `x-thor-storefront-token`, sent only when a token is configured; with none the request is anonymous. `storefrontHeaders()` is that one decision. Chat's shop never has a token (see below).
- Market and channel: one context of store id, price channel, country (two capitals) and currency (three capitals), used for every product and cart call. The product handle is Thor's product id.
- The store check is modelled on `thor:preflight` (`thorPreflight`): the Storefront URL (https, no userinfo, query or fragment) and the store id, channel, country and currency are all required, with the reference's codes (`THOR_STOREFRONT_URL_REQUIRED`, `THOR_STORE_ID_REQUIRED`, `THOR_CHANNEL_REQUIRED`, `THOR_CONTEXT_INVALID`). A store that fails is never called. Chat adds format rules the reference lacks (see below) and a code for a present but malformed id (`THOR_STORE_ID_INVALID`, `THOR_CHANNEL_INVALID`).
- Reading answers: price text from `centAmount`/`fractionDigits` (never computed); `availability.availableForSale` (aliased from `availableForPurchase` by the document); the hero variant leads and gives the tile its image and price; a variant is buyable only with a price and `availableForSale` not false (the reference's `canAdd`); `categories`; `pageInfo`; a cart with `subtotal`, `total` and `lineItems`; `UserError` messages on a mutation are an error; any GraphQL `errors` fail the operation with one fixed sentence and Thor's text is not repeated; `data` must be an object, `product: null` means gone.
- Cart flow: create a cart with the context, then add one line to that cart id; Thor's `checkoutUrl` is the only way out.

**Intentionally different**

- No BFF, no Admin and no auth plugin. The Worker calls the Storefront endpoint itself, the page never sees a Thor URL or document, and there is no `GET /collections` (it needs the Admin key), no customer sign-in (`THOR_AUTH_SECRET`) and no company-location pricing.
- One market per shop, set by the owner, instead of `THOR_MARKETS` and a market switcher.
- No token anywhere. The reference holds `THOR_ACCESS_TOKEN` on its server. Chat has no home for a token (see The token gap) and no UI asks for one: a protected project is a preview with a notice. `publicThorSource` has an unused `token` option only so the header decision above is tested; nothing passes it.
- Protected detection: the reference only fails (`THOR_REQUEST_FAILED (HTTP n)` or the fixed GraphQL sentence). Chat treats 401/403 and an auth `extensions.code` as "protected" to show the preview and notice. This is a guess about Thor, not something the reference confirms.
- Checkout is stricter: only `https` on `thorcommerce.io` or a subdomain. The reference keeps any `http` or `https` link (`checkoutLink`). Images are `https` only.
- Request limits: 12 s timeout (reference 15 s), redirects refused by `manual` (reference `error`), 512 KB answer cap, the answer is read in pieces and cut off once it passes the cap (a chunked body is not buffered whole), at most 24 products shown, money formatted in `en` (reference: the browser locale). A price whose `fractionDigits` is not a whole number from 0 to 20 shows no price and cannot be bought; the digits are never guessed.
- Ids and cursors are opaque, as in the reference: a non-empty string without control characters, ids up to 200 characters and cursors up to 500. Chat does not judge their other characters, so a base64 id or a JSON cursor is kept. A product link encodes the id.
- Stricter store ids: the owner's store id and price channel id are `[A-Za-z0-9_-]{1,64}` and the project slug is `[a-z0-9][a-z0-9-]{0,62}` (the reference only requires non-empty values). A cart error shows every message, joined with a space as the reference does, cut at 300 characters.
- Collections: chat has no counterpart in the reference for matching the shop's own collection names to Thor categories by name (the reference gets collections from the Admin API). It is chat's own invention, and nothing has shown that Thor's `category_id:` filter accepts the Storefront category ids of the grid's `categories` field.
- A failure that is not an auth error keeps the shop live with an error line, as the reference fails the operation; only a protected store becomes the preview.
- Not sent: `discountedPrice`, `quantityRule` and anything else the documents do not select, so a discount is not shown and quantity rules apply only if a payload carries them.
- The grant-based `thorSource` (login proxy, not built) speaks the reference BFF's own protocol (`{ operation, variables, marketId }`). Chat used to quote the search text before sending, which the BFF would quote again; it now sends plain text.
- No cart read, line update or removal: the reference has none either.

**Does a public store need a token?** The reference cannot say, and nothing here has asked Thor. Its README says to leave `THOR_ACCESS_TOKEN` empty "only if your store allows anonymous access", and none of its five operations is marked as needing one. So whether any of them works anonymously depends on the Thor project, and chat does not know until a real project is tried. If one of these operations answers 401/403 on a project the owner believes is public, the shop shows the protected notice and stays a preview; nothing was added to ask for a token.

## Checkout

Checkout is a plain link to the `checkoutUrl` Thor returned with the cart, shown only when it is `https` (`http` only for a local dev
grant). There is no pay or order action, no payment form and no order record in chat. We never add up a total or work out tax: the cart
page shows the text of Thor's own numbers. The cart id and Thor's last answer sit in the visitor's `localStorage`, keyed by shop and
market; a market change drops them.

## Security

A `/shop/` page has one script, the cart, allowed by a per-response nonce. Its CSP (`shopCsp`): `script-src 'nonce-…'`, `connect-src 'self'`,
`img-src https: data:`, `form-action 'none'`, `frame-ancestors 'none'`. Only `/shop/` gets it; `/s/` pages stay sandboxed with no way to
call out, and `test/sites.test.js` and its no-script rule are untouched. Every word goes through `esc`/`clip`, links through `safeUrl`, pictures only from https. A `/shop/`
response with no CSP of its own gets `default-src 'none'; frame-ancestors 'none'` and no microphone (`src/security-headers.js`).

## The token gap

Nobody is asked for a token, in chat or anywhere. The Thor Storefront token has no home today:

- flisk-sh/login accepts only `connect=github-read` and `src/grant.js` there is GitHub-specific. There is no `connect=commerce-storefront` and no `/commerce/` allow-list proxy.
- Fleet's vault holds sandbox-provider ids only.
- How a merchant hands the token over (a login-hosted form, or a Thor OAuth flow if there is one) is undecided.
- Thor's docs (docs.thorcommerce.io, concepts/api/authentication) are said to settle this, but that was not re-read or tried for this change, and the reference cannot confirm it (see Parity): a *public* Storefront project should allow anonymous requests, so it needs no token, only ids (project slug, store id, price channel, country, currency; the store id is not the slug). A *protected* project needs `X-Thor-Storefront-Token`, which stays secret and server-side. Only protected stores need a home for a secret.
- A store can be created by the visitor with Thor's own `npx create-thor-store` onboarding (browser steps done by the person; it ends with slug, token, channel, market, currency). Running it on a fleet computer so the values never pass through chat is an idea, not built or confirmed.

Until then the shop stays in preview. `capabilities/commerce.json`, flisk-sh/connectors `connectors/commerce.json` and login's future
allow list must change together; the sync script and tests pin only the first two, and the chat copy is a manual copy for now.

## Not built

- Login's `commerce-storefront` connect and `/commerce/` proxy.
- A real `commerceConn` (a grant that belongs to the shop's owner). Until it exists, a shop sells only through a public store (see Public stores above); otherwise it is a preview.
- The connect flow that sets a shop's `store` (nothing but the server may; the model cannot).
- Assumption: a `ProductGrid` answer carries `categories`. If it does not, every collection page says the note and no products.
- Thor cart read and line remove or update (thor-bff has none): the cart page shows only what `CartCreate` and `CartAddLine` answered.
- Admin collections (they need the Admin key, which has no vault home).
- A lasting shop on a custom domain, customer sign-in, a market switcher.
- Public store: **nothing has run against a real Thor store.** The documents are the reference's, but no request has reached Thor; whether an anonymous request to a protected project answers 401/403 or a GraphQL error is unknown (the reference does not say), so protected-store detection is a guess (HTTP 401/403 or an auth `extensions.code`); the checkout host allowlist (`thorcommerce.io`) is an assumption about where Thor hosts checkout.
- Chat does not validate the documents against Thor's public schema (`https://api.thorcommerce.io/storefront/graphql/schema.graphql`); it copies the reference's, which the reference's own README says has not been run against a live store either.

## Open decisions

- **Retention.** A shop is kept 7 days, like a site, and the newest two per login. That is a poor fit for a shop that should last.
- **Storage.** Reusing the `sites` row (`html` holds JSON) is a stopgap. A column or table change on the shared D1 would need agreeing first; the row has no HTML-only constraint or size check in `schema.sql`.
- **Categories vs collections.** See above.
- **Shop requests are previews only.** 'a shop' was taken out of the app-path prompt rules. Restore it, or limit the shop action to requests that name Thor or a connected store, if a working but plain app shop matters more than the Thor preview.
- **Numbers are proposals, not agreed:** `SHOPS_PER_LOGIN` = 2, `SHOP_QUOTA` = 600 store calls per visitor address per day (`src/limits.js`), at most 24 products shown per page (`MAX_PAGE_ITEMS`; Thor decides the page, because the reference grid operation takes no page-size variable), a 32 KB spec.
- **Request context.** Thor requires one context from product pages to the cart: `storeId`, price channel, `priceCurrency`/`priceCountry` (cart: `currency`/`countryCode`), optional locale. Keep a server-side market-to-ids map; the browser may only pick a market. An existing cart keeps its own context, so changing market means a new cart. Cache keys must include market, locale, filters, sort and page. Optional B2B `THOR_COMPANY_LOCATION_ID` gives buyer prices; not supported here.
- **Collections.** Thor has real collections (Admin side); whether the Storefront API lists them is unchecked, so categories still stand in.
- **Is a preview enough** for the owner to see a real shop? A product decision.
- **Name.** The connector is `commerce`, with Thor behind it; renaming it would touch both repos.

## Gaps: what a live check needs (agents cannot do it)

Everything above is tested against an injected fetch. Nobody has yet seen a real Thor store through this shop. A live check needs:

- A real **public** Thor Storefront project (no token). Thor's `npx create-thor-store` has browser steps that only a human can do.
- From that project: its slug, store id, price channel id, country and currency, to type into the "Connect a store" dialog.
- Then check by eye: products and Thor's own prices on the home and product pages, a cart, and a Checkout link on `thorcommerce.io`.

Not asked of anyone: tokens or OAuth apps. A protected project stays a preview until sign-in and grants exist in flisk-sh/login.

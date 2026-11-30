# Shops

A shop is not a one-page site. It has a home page, collection pages, product pages and a cart, and it ends at Thor's own hosted
checkout. The model sends words only; chat draws every page on the Worker. Prices always come from Thor, never from us.

Say "make me an online shop for candles" and the model sends one `shop` action. A "site" (`src/sites.js`) stays the one-page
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
- `store` is optional and holds opaque ids only (`[A-Za-z0-9_-]{1,64}`), from the connect flow, never typed into chat. With a `slug` and a `storeId` the model may ask for `source: "thor"`; without them the source is `preview`.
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
- `thor`: `thorSource` (`src/shop-source.js`) reads Thor live on every request through login.flisk.si's `/commerce/` proxy (`capabilities/commerce.json`). It is fully coded and tested against an injected fetch, but it only switches on when something hands the Worker a store grant (`commerceConn`). Nothing does yet, so every shop is a preview.

`thorSource` allows five operations only (`ProductGrid`, `ProductDetail`, `ProductPrice`, `CartCreate`, `CartAddLine`) with validated
variables. It quotes search text, times out after 12 seconds, refuses redirects, caps an answer at 512 KB, drops `extensions`, reduces an
error to one short message and never puts the grant in anything it returns. Credentials arrive only as the injected `conn`; nothing is read from the environment.

Collections are the shop's own named collections matched by name to Thor's categories, because the Storefront schema exposes categories only. The categories come from the `categories` field of a `ProductGrid` answer, not from the `categories_list` capability (`GET /categories`), which this shop does not call; it stays in `capabilities/commerce.json` because that file is a copy of the connectors repo. When no category matches, the collection page shows Thor's note ("No category in this store matches that collection yet.") instead of an unexplained empty list.

A collection named without Latin letters or digits (Cyrillic, CJK) gets the generated slug `c<position>`; its name is kept for display.

Who may set the store: the model sends words only. `cleanShop` ignores any `store` or `source` in model input, so a model-made shop is always a preview. Only `loadShop` reads back stored store ids (`{ trusted: true }`), and when a shop is live the grant answer `commerceConn({ login, spec })` is the only source of store ids: `spec.store` is never merged in. A real `commerceConn` must return a grant that belongs to `login`, the shop's owner, and must not look one up from `spec.store`; the grant is spent on behalf of every anonymous visitor, so it must never be someone else's.

## Behaviour change: shop requests are previews

The prompt no longer sends "a shop" to the Flisk app path (a real app with its own API). Every shop request now goes to the `shop` action, which makes a preview with placeholder tiles, no prices and checkout off, until login can hand out a Thor store grant. Until then chat cannot make a shop that sells anything. Say so plainly to the user.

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
- Thor's docs (docs.thorcommerce.io, concepts/api/authentication) settle most of this: a *public* Storefront project allows anonymous requests, so it needs no token, only ids (project slug, store id, price channel, country, currency; the store id is not the slug). A *protected* project needs `X-Thor-Storefront-Token`, which stays secret and server-side. Only protected stores need a home for a secret.
- A store can be created by the visitor with Thor's own `npx create-thor-store` onboarding (browser steps done by the person; it ends with slug, token, channel, market, currency). Running it on a fleet computer so the values never pass through chat is an idea, not built or confirmed.

Until then the shop stays in preview. `capabilities/commerce.json`, flisk-sh/connectors `connectors/commerce.json` and login's future
allow list must change together; the sync script and tests pin only the first two, and the chat copy is a manual copy for now.

## Not built

- Login's `commerce-storefront` connect and `/commerce/` proxy.
- A real `commerceConn` (a grant that belongs to the shop's owner). Until it exists, shop requests no longer reach the app path and only make previews.
- The connect flow that sets a shop's `store` (nothing but the server may; the model cannot).
- Assumption: a `ProductGrid` answer carries `categories`. If it does not, every collection page says the note and no products.
- Thor cart read and line remove or update (thor-bff has none): the cart page shows only what `CartCreate` and `CartAddLine` answered.
- Admin collections (they need the Admin key, which has no vault home).
- A lasting shop on a custom domain, customer sign-in, a market switcher.
- The new GraphQL documents were checked against the reference storefront's `api.ts`, not Thor's public schema, and no live store was contacted. How thor-bff quotes search text is an assumption (`quoteSearch`).

## Open decisions

- **Retention.** A shop is kept 7 days, like a site, and the newest two per login. That is a poor fit for a shop that should last.
- **Storage.** Reusing the `sites` row (`html` holds JSON) is a stopgap. A column or table change on the shared D1 would need agreeing first; the row has no HTML-only constraint or size check in `schema.sql`.
- **Categories vs collections.** See above.
- **Shop requests are previews only.** 'a shop' was taken out of the app-path prompt rules. Restore it, or limit the shop action to requests that name Thor or a connected store, if a working but plain app shop matters more than the Thor preview.
- **Numbers are proposals, not agreed:** `SHOPS_PER_LOGIN` = 2, `SHOP_QUOTA` = 600 store calls per visitor address per day (`src/limits.js`), at most 24 products shown per page (`MAX_PAGE_ITEMS`; Thor decides the page, because the reference grid operation takes no page-size variable), a 32 KB spec.
- **Public stores first.** Since a public Thor project needs no token, `source: thor` could be switched on for public stores with ids only, before login grows `commerce-storefront`. Protected stores wait for login. Not built.
- **Request context.** Thor requires one context from product pages to the cart: `storeId`, price channel, `priceCurrency`/`priceCountry` (cart: `currency`/`countryCode`), optional locale. Keep a server-side market-to-ids map; the browser may only pick a market. An existing cart keeps its own context, so changing market means a new cart. Cache keys must include market, locale, filters, sort and page. Optional B2B `THOR_COMPANY_LOCATION_ID` gives buyer prices; not supported here.
- **Collections.** Thor has real collections (Admin side); whether the Storefront API lists them is unchecked, so categories still stand in.
- **Is a preview enough** for the owner to see a real shop? A product decision.
- **Name.** The connector is `commerce`, with Thor behind it; renaming it would touch both repos.

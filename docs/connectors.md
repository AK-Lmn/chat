# Connector files

`capabilities/<service>.json` says what a Flisk service can do. `bun scripts/sync-capabilities.mjs` builds
`src/capabilities.generated.js` from these files.

| Field | Meaning |
| --- | --- |
| `auth` | Who may call: `none`, `login.flisk.si`, or `fleet-key` (a fleet API key) |
| `asks` | What a visitor says to ask for it. Required unless the action has `http` |
| `http` | Method and path of the API route |
| `access` | `read`, `write` (changes something) or `spend` (may cost money). Required with `http` |

`access` is a description only. Nothing enforces it yet.

## fleet

`capabilities/fleet.json` lists the six tools of fleet's MCP server. chat does not send a fleet key: it calls fleet as a
trusted site (`src/fleet.js`). That client takes the method and path of five pod actions from the file, so editing a
route there changes what chat calls. After an edit, run the sync script. `test/fleet-connector.test.js` checks the exact
requests. Sign-in, request bodies and chat's other fleet calls (connections, public links) stay in `src/fleet.js`.
`access` is not enforced.

## Live connectors (GitHub, Linear, web search, maps)

A request that starts with one of these commands is answered by chat itself, without the model. `web/src/connector-commands.js`
reads the text with the connector's parser in `flisk-connectors/client/` (`github.js`, `linear.js`, `web-search.js`, `maps.js`; `google-drive` stays in `src/plugin-gdrive.js`),
and a ready one (status `ready` in `plugins/catalog.json`) is sent to `POST /api/connector`, which runs `src/connectors.js` and
answers `{ ok, text }` (markdown). A coming-soon one (Slack, Drive, Notion, Thor commerce) gets a "not connected yet" reply on the page.

| Connector | Says | Goes to | Account |
| --- | --- | --- | --- |
| Web search | `search the web for ...` | search.flisk.si `/mcp` (`search_web`) | none, guests too |
| Maps | `directions from A to B [by bike]`, `find place ...`, `show X on the map` | maps.flisk.si `/mcp` (`get_directions`, `find_place`) | none, guests too |
| GitHub | `open my pull requests`, `open pr owner/repo#12`, `show issue 7 in owner/repo` | api.github.com | the sign-in token (`public_repo`, public repositories only); a lookup that names the repo also works for guests |
| Thor commerce | `show shop products`, `list shop collections`, `open product <handle>` | a Thor store through login.flisk.si `/commerce/` | a store grant from login, which does not exist yet: status `soon`, and the server answers "not connected" |
| Linear | `my issues`, `open ENG-123`, `create a linear issue [in ENG] for ...`, `close ENG-123`, `assign ENG-123 to me` (or a name), `unassign ENG-123` | api.linear.app GraphQL | a personal API key saved in Settings, Connectors |

One click: when the Worker has `LINEAR_CLIENT_ID` and `LINEAR_CLIENT_SECRET` (a Linear OAuth app whose redirect URL is
`<origin>/connect/linear/callback`), Settings shows a **Connect Linear** button (`/connect/linear/start`, then `/connect/linear/callback`).
The token is sealed in `linear_tokens` with an `oauth:` marker and sent as a Bearer token. Without those secrets the paste-a-key form stays.

The Linear key is checked with Linear (`POST /api/connector-key`), sealed with `KEY_SECRET` in the `linear_tokens` table (created
on first save, also in `schema.sql`) and deleted on sign-out or from Settings. No token or key is ever put in an answer.
Every `/api/connector` call counts against a daily cap (`connector` in `src/limits.js`: 100 a day for a guest, per network address; 300 signed in), then answers 429.
Creating, closing and assigning an issue are the only writes, and each only happens when the person typed that command (the key must be in capitals, so "close utf-8" does nothing). Closing moves the issue to its team's Done state; assigning matches a person by name and stops to ask when two people match. With several Linear teams,
the command must name one (`in ENG`).

### Thor commerce

`capabilities/commerce.json` is a copy of flisk-sh/connectors `connectors/commerce.json`: one grant per store, server to server, through
login.flisk.si (`connect=commerce-storefront`, not built yet). It lists categories, products, one product, a re-price, a cart, a cart line
and the cart's Thor `checkoutUrl`. It has no pay or order action and no price in any input; `test/commerce-connector.test.js` pins that.
The in-chat commands (`flisk-connectors/client/commerce.js`) only read, and `runCommerce` in `src/connectors.js` answers "not connected" until a grant is
injected (`ctx.commerce`). The shop that uses the same source is described in `docs/shop.md`. Edit both copies of the file together, then run
`bun scripts/sync-capabilities.mjs`.

To add a connector: a parser in `flisk-connectors/client/<name>.js` (or `src/plugin-<name>.js` if chat-only), a branch in `src/connectors.js`, an entry in `plugins/catalog.json`
and the parser in `PARSERS` in `web/src/connector-commands.js`.

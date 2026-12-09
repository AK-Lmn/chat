<div align="center"><a name="readme-top"></a>

[![Ask for a task or a website. Get the result and a live link.](docs/images/banner.png)](https://chat.flisk.si)

# chat.flisk.si

**Ask for a task or a website. Get the result and a live link.**

A free model plans the task and a real computer from [fleet](https://github.com/flisk-sh/fleet) does it.<br/>
You sign in with GitHub and create no keys.

```sh
git clone https://github.com/flisk-sh/chat && cd chat && bun install && bun install --cwd web && bun run --cwd web build && bun scripts/dev-browser-pod.mjs ../fleet/web
```

The script prints `chat on http://localhost:8853, pod files on http://localhost:8854/browserpod/`. Open `http://localhost:8853`.

**English** · [Add a widget](docs/add-a-widget.md) · [Connect computers](docs/connect-computers.md) · [Security](SECURITY.md) · [Feedback](https://github.com/flisk-sh/chat/issues) · [Discord](https://discord.gg/qMu5Xn8Kaq) · [Sponsor](https://github.com/sponsors/flisk-sh)

<!-- SHIELD GROUP -->

[![Discord](https://img.shields.io/badge/discord-join-5865F2?labelColor=black&logo=discord&logoColor=white&style=flat-square)](https://discord.gg/qMu5Xn8Kaq)
[![Sponsor](https://img.shields.io/badge/sponsor-flisk--sh-ea4aaa?labelColor=black&logo=githubsponsors&logoColor=white&style=flat-square)](https://github.com/sponsors/flisk-sh)
[![CI](https://img.shields.io/github/actions/workflow/status/flisk-sh/chat/check.yml?label=ci&labelColor=black&style=flat-square)](https://github.com/flisk-sh/chat/actions/workflows/check.yml)
[![Last commit](https://img.shields.io/github/last-commit/flisk-sh/chat?color=ff7a3d&labelColor=black&style=flat-square)](https://github.com/flisk-sh/chat/commits)
[![Stars](https://img.shields.io/github/stars/flisk-sh/chat?color=ffcb47&labelColor=black&style=flat-square)](https://github.com/flisk-sh/chat/stargazers)
[![Forks](https://img.shields.io/github/forks/flisk-sh/chat?color=8ae8ff&labelColor=black&style=flat-square)](https://github.com/flisk-sh/chat/network/members)
[![Issues](https://img.shields.io/github/issues/flisk-sh/chat?color=ff80eb&labelColor=black&style=flat-square)](https://github.com/flisk-sh/chat/issues)

**Share chat.flisk.si**

[![][share-x-shield]][share-x-link]
[![][share-telegram-shield]][share-telegram-link]
[![][share-reddit-shield]][share-reddit-link]
[![][share-linkedin-shield]][share-linkedin-link]

</div>

<details>
<summary><kbd>Table of contents</kbd></summary>

- [👋🏻 Getting Started](#-getting-started)
  - [Prerequisites](#prerequisites)
  - [Quick start](#quick-start)
  - [Usage](#usage)
  - [Configuration](#configuration)
  - [Examples](#examples)
- [✨ Features](#-features)
  - [`Step 1` Describe it](#step-1-describe-it)
  - [`Step 2` Pick how much work it does](#step-2-pick-how-much-work-it-does)
  - [`Step 3` Connect a computer](#step-3-connect-a-computer)
- [🔐 Security](#-security)
- [🔍 Pull request reviews](#-pull-request-reviews)
- [🚀 Deploy](#-deploy)
- [📖 Documentation](#-documentation)
- [🛠 Troubleshooting](#-troubleshooting)
- [🗺 Roadmap](#-roadmap)
- [🤝 Contributing](#-contributing)
- [❤️ Sponsor](#️-sponsor)
- [📝 License](#license)

<br/>

</details>

<br/>

## 👋🏻 Getting Started

### What is chat.flisk.si?

Ask for a task or a website. A free model plans it, a real computer from [fleet](https://github.com/flisk-sh/fleet) does it, you get the result and a live link. It runs as a Cloudflare Worker, written for Bun.

- Sign in with GitHub, nothing else. No keys to create.
- The model is [Flisk Inference](https://inference.flisk.si) (`flisk-wolf-chat`, free).
- Computers come from your own sandbox account (Daytona, Upstash Box, E2B, Isorun). Paste one key the first time a task needs a computer. It is stored encrypted in fleet.
- With no sandbox account connected, a task runs on the **browser computer**: a small Linux inside the visitor's own tab ([linux2wasm](https://github.com/flisk-sh/linux2wasm), served by fleet at `/browserpod/`). No key, no cost. It has busybox `sh` only: no internet, Python, Node or Flisk, and no public link for a port, so it fits "make a website" and file tasks. The page opens a WebSocket to `/api/run`; chat thinks, the tab runs each step (`src/browserpod.js`). `BROWSER_POD_URL` moves it, and an empty value turns it off.
- "Make a website": the model writes one `index.html`, chat stores it and serves it at `/s/<id>` in a sandbox (no cookies, noindex, 7 days, 5 per person, 200 KB).
- 20 tasks a day signed in (10 for guests).

### Prerequisites

- **Bun** 1.1 or newer, or **Node.js** 20 or newer ([CONTRIBUTING.md](CONTRIBUTING.md); `engines.node` is `>=20`). Check with `bun --version`.
- A checkout of [fleet](https://github.com/flisk-sh/fleet). The local browser-computer server serves fleet's `web` folder.

### Quick start

Try the browser computer locally, with no Cloudflare and no keys:

```sh
git clone https://github.com/flisk-sh/chat && cd chat
bun install
bun install --cwd web && bun run --cwd web build
bun scripts/dev-browser-pod.mjs <path to fleet>/web
```

When it works, the script prints this, and `http://localhost:8853` opens chat:

```text
chat on http://localhost:8853, pod files on http://localhost:8854/browserpod/
```

The script serves chat with a scripted stand-in for the AI model and an empty fleet. No cloud computer is involved. It proves the page, the WebSocket relay, the Linux in the tab and publish. It does not prove the real model or Cloudflare's own WebSocket.

| [![Discord](https://img.shields.io/badge/discord-join-5865F2?labelColor=black&logo=discord&logoColor=white&style=for-the-badge)](https://discord.gg/qMu5Xn8Kaq) | Join the Flisk Discord to ask a question, get help picking a task, or talk to other people running Flisk. |
| :--- | :--- |
| [![Sponsor](https://img.shields.io/badge/sponsor-flisk--sh-ea4aaa?labelColor=black&logo=githubsponsors&logoColor=white&style=for-the-badge)](https://github.com/sponsors/flisk-sh) | Sponsors pay for the work behind Flisk: releases, the demo that must always run, and answers to your issues. |

> [!IMPORTANT]
>
> **Star us** to follow every change as it ships ⭐️

[![Star chat.flisk.si on GitHub: you get every release the day it ships](docs/images/star.png)](https://github.com/flisk-sh/chat/stargazers)

<sub>The star bar is drawn for this README, with the real counts. The app screenshots in this README are real captures of the local dev server (`scripts/dev-browser-pod.mjs`), which uses a scripted stand-in for the AI model.</sub>

<details>
  <summary><kbd>Star History</kbd></summary>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=flisk-sh%2Fchat&theme=dark&type=Date">
    <img width="100%" src="https://api.star-history.com/svg?repos=flisk-sh%2Fchat&type=Date">
  </picture>
</details>

### Usage

Run the tests:

```bash
bun test
```

`bun run test` runs both suites: `bun test test` and then `node --test scripts/*.test.mjs evals/answers/*.test.mjs`. Run them separately if you prefer. The tests import the built web bundle, so build it first with `bun install && (cd web && bun install && bun run build)`.

Answers can come as cards (weather, charts, running services). See [docs/add-a-widget.md](docs/add-a-widget.md) to add a widget or a tool.

An answer can also carry an interface (charts, tables, forms, buttons) written in OpenUI Lang. See [docs/adr/0004-openui-generative-ui.md](docs/adr/0004-openui-generative-ui.md). Its `Query` and `Mutation` calls go to `POST /api/ui-tool` (read-only: `weather`, `day_out`, `web_search`), and a broken program is corrected once through `POST /api/ui-fix`. Form values are kept in this browser; edits in an editable table are kept after "Save Changes". To try it with a scripted model, after the web build:

```sh
bun scripts/openui-qa.mjs --serve   # http://localhost:8788/
bun scripts/openui-qa.mjs           # the same flows checked in Chromium
```

### Configuration

| Setting | Where | What it changes |
| --- | --- | --- |
| `BROWSER_POD_URL` | env var in `wrangler.toml` | Where the browser computer's files are served from. An empty value turns the browser computer off. |
| `PORT` | env var for `scripts/dev-browser-pod.mjs` | Port of the local dev server. Default `8853`. The pod files use the next port. |
| `API` | env var for `scripts/dev-browser-pod.mjs` | When set, the scripted model writes a small API Worker instead of a website. |
| `INFERENCE_MODEL` | `wrangler.toml` | The model chat asks for. Default `flisk-wolf-chat`. |
| `CONNECTORS_GATEWAY` | `wrangler.toml` | `1` turns the connectors gateway on. `0` goes back to the old paths. It also needs the `CONNECTORS_APP_SECRET` secret. |
| Secrets | `wrangler secret` | Listed in [Deploy](#-deploy). |

### Examples

Make a website on the browser computer. The scripted model writes the page, looks at it, publishes it and says so:

```sh
bun scripts/dev-browser-pod.mjs <path to fleet>/web
```

Run a small API in the tab instead. Send `GET /hello` or `GET /count` from the card in the page:

```sh
API=1 bun scripts/dev-browser-pod.mjs <path to fleet>/web
```

Ask for a pull request review: comment `@flisk-chat review` on the pull request. See [Pull request reviews](#-pull-request-reviews).

## ✨ Features

<div align="center">

### Say what you want, get a link

Chat plans it, a computer does it, and the result comes back with a live link.

</div>

<table>
  <tr>
    <td width="50%" valign="top">
      <b>🔑 GitHub sign-in only</b><br/>
      Sign in with GitHub. No keys to make.
    </td>
    <td width="50%" valign="top">
      <b>🧠 A free model</b><br/>
      <a href="https://inference.flisk.si">Flisk Inference</a> serves <code>flisk-wolf-chat</code>, free. 20 tasks a day signed in (10 for guests).
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>🖥 Real computers</b><br/>
      Daytona, Upstash Box, E2B or Isorun, from your own sandbox account. One key, stored encrypted in fleet.
    </td>
    <td width="50%" valign="top">
      <b>🌐 Browser computer</b><br/>
      With no sandbox account, a small Linux runs in your tab. No key, no cost.
    </td>
  </tr>
</table>

### `Step 1` Describe it

Open chat and type a task, or pick an example: a coffee shop website, a wedding invite page, a bakery menu page. Guests start with no sign-up. Signing in with GitHub is optional and keeps your chats.

![The chat.flisk.si home screen with a typed prompt, three examples and the composer](docs/images/feature-1.png)

<div align="right">

[![][back-to-top]](#readme-top)

</div>

### `Step 2` Pick how much work it does

The composer has three modes. **Quick answer** answers in seconds and is the default. **Ask me first** asks a few short questions before the AI starts. **Take your time** works longer and does the whole job.

![The composer with its three modes: Quick answer, Ask me first and Take your time](docs/images/feature-2.png)

For "make a website", the model writes one `index.html`. Chat stores it and serves it at `/s/<id>` in a sandbox: no cookies, noindex, 7 days, 5 per person, 200 KB.

<div align="right">

[![][back-to-top]](#readme-top)

</div>

### `Step 3` Connect a computer

Settings has a Computers page that opens fleet, where you connect the computers and cloud accounts that run your tasks. Paste one key the first time a task needs a computer. With no sandbox account connected, the task runs on the browser computer instead.

![Settings open on the Computers page, with an Open Fleet button](docs/images/feature-3.png)

<div align="right">

[![][back-to-top]](#readme-top)

</div>

## 🔐 Security

- **Sign-in.** GitHub only. The session secret is required, or sign-in shows "Sign-in is not set up".
- **Keys.** The sandbox key you paste is stored encrypted in fleet. `KEY_SECRET` encrypts saved AI keys. Never change it.
- **Published sites.** Served in a sandbox with no cookies, noindex, for 7 days, 5 per person, 200 KB each.
- **Reporting.** Do not report vulnerabilities in public issues, discussions or pull requests. Submit a draft [security advisory](https://github.com/flisk-sh/chat/security/advisories/new) or write to security@flisk.si. Include reproduction steps, impact and affected configurations. Reports are acknowledged within 48 hours. Only the latest commit on `main` is supported. See [SECURITY.md](SECURITY.md).

<div align="right">

[![][back-to-top]](#readme-top)

</div>

## 🔍 Pull request reviews

Chat reviews a pull request when someone comments `@flisk-chat review`. How to use it is in the Flisk contributor guide: [Review a pull request](https://github.com/flisk-sh/flisk-cli/blob/main/docs/contributing/04-review-a-pr.md#review-with-flisk-chat). Setup for this repo is in the [Deploy](#-deploy) list below.

<div align="right">

[![][back-to-top]](#readme-top)

</div>

## 🚀 Deploy

Create the database, set the secrets, then deploy. Put the D1 id in `wrangler.toml`. The GitHub OAuth app callback is `https://chat.flisk.si/auth/callback`. The PR review webhook is `https://chat.flisk.si/github/webhook`.

<details>
<summary><kbd>Deploy commands</kbd></summary>

```bash
bunx wrangler@4 d1 create flisk-chat        # put the id in wrangler.toml
bunx wrangler@4 d1 execute flisk-chat --remote --file schema.sql
bunx wrangler@4 secret put GITHUB_CLIENT_ID
bunx wrangler@4 secret put GITHUB_CLIENT_SECRET   # OAuth app, callback https://chat.flisk.si/auth/callback
bunx wrangler@4 secret put SESSION_SECRET
bunx wrangler@4 secret put FLEET_SERVICE_SECRET   # same value as CHAT_SERVICE_SECRET on fleet
bunx wrangler@4 secret put INFERENCE_KEY
bunx wrangler@4 secret put CONNECTORS_APP_SECRET  # the "chat" entry of the connectors APP_SECRETS; wrangler.toml turns the connectors gateway on, and it stays off without this
bunx wrangler@4 secret put KEY_SECRET            # long random; encrypts saved AI keys, never change it
# PR reviews: a GitHub App with webhook https://chat.flisk.si/github/webhook (see wrangler.toml), then
bunx wrangler@4 secret put GITHUB_APP_ID
bunx wrangler@4 secret put GITHUB_APP_KEY         # the .pem as PKCS#8: openssl pkcs8 -topk8 -nocrypt -in app.pem
bunx wrangler@4 secret put GITHUB_WEBHOOK_SECRET
bunx wrangler@4 deploy
```

</details>

<div align="right">

[![][back-to-top]](#readme-top)

</div>

## 📖 Documentation

- [Add a widget or a tool](docs/add-a-widget.md): how a widget works and how to add one.
- [Connector files](docs/connectors.md): what each `capabilities/<service>.json` field means.
- [Connect computers](docs/connect-computers.md): a proposal to connect computers without copying API keys.
- [AI via inference](docs/ai-via-inference.md): chat gets AI only from models that inference serves.
- [Decision records](docs/adr): architecture decisions.
- [Contributing](CONTRIBUTING.md) and [Security](SECURITY.md).

<div align="right">

[![][back-to-top]](#readme-top)

</div>

## 🛠 Troubleshooting

| What you see | Why, and what to do |
| --- | --- |
| "Sign-in is not set up. This copy of chat has no session secret yet." | `SESSION_SECRET` is not set. Set it with `bunx wrangler@4 secret put SESSION_SECRET`. |
| "Sign-in failed. The sign-in link expired. Start again." | The GitHub callback state did not match. Start the sign-in again. |
| `give the path to fleet's web folder` | `scripts/dev-browser-pod.mjs` needs one argument: `bun scripts/dev-browser-pod.mjs <path to fleet>/web`. |
| `bun test` fails to import `src/app.generated.js` | The web bundle is built, not committed. Run `bun install && cd web && bun install && bun run build`, then `bun test`. |

<div align="right">

[![][back-to-top]](#readme-top)

</div>

## 🗺 Roadmap

- [Connect computers](docs/connect-computers.md) is a proposal: connect a provider without copying its API key. Nothing in it is built yet.
- [North star](docs/north-star/README.md): lower the bounce rate on the first screen, from 66% to 44% or less.
- Open work is tracked in [GitHub Issues](https://github.com/flisk-sh/chat/issues).

## 🤝 Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). In short:

- Run `bun test` before you open a pull request.
- Sign off every commit with `git commit -s` ([DCO](https://developercertificate.org/)).
- Use conventional commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`) and branch names like `fix/<issue-id>-summary`, `feat/<summary>` or `docs/<summary>`.
- Keep changes focused, and reference the issue in the description (for example `Closes #194`).

<a href="https://github.com/flisk-sh/chat/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=flisk-sh/chat">
</a>

<div align="right">

[![][back-to-top]](#readme-top)

</div>

<!-- LINK GROUP -->

[back-to-top]: https://img.shields.io/badge/-BACK_TO_TOP-151515?style=flat-square
[share-linkedin-link]: https://linkedin.com/feed?shareActive=true&text=chat.flisk.si%3A%20ask%20for%20a%20task%20or%20a%20website%20https%3A%2F%2Fgithub.com%2Fflisk-sh%2Fchat
[share-linkedin-shield]: https://img.shields.io/badge/-share%20on%20linkedin-black?labelColor=black&logo=linkedin&logoColor=white&style=flat-square
[share-reddit-link]: https://www.reddit.com/submit?title=chat.flisk.si%3A%20ask%20for%20a%20task%20or%20a%20website&url=https%3A%2F%2Fgithub.com%2Fflisk-sh%2Fchat
[share-reddit-shield]: https://img.shields.io/badge/-share%20on%20reddit-black?labelColor=black&logo=reddit&logoColor=white&style=flat-square
[share-telegram-link]: https://t.me/share/url?text=chat.flisk.si%3A%20ask%20for%20a%20task%20or%20a%20website&url=https%3A%2F%2Fgithub.com%2Fflisk-sh%2Fchat
[share-telegram-shield]: https://img.shields.io/badge/-share%20on%20telegram-black?labelColor=black&logo=telegram&logoColor=white&style=flat-square
[share-x-link]: https://x.com/intent/tweet?text=chat.flisk.si%3A%20ask%20for%20a%20task%20or%20a%20website&url=https%3A%2F%2Fgithub.com%2Fflisk-sh%2Fchat
[share-x-shield]: https://img.shields.io/badge/-share%20on%20x-black?labelColor=black&logo=x&logoColor=white&style=flat-square

## ❤️ Sponsor

Sponsors pay for the work behind Flisk: releases, the demo that must always run, and answers to your issues. Sponsoring goes to the flisk-sh organization, and this repository shows the same Sponsor button on GitHub.

[![Sponsor flisk-sh on GitHub](https://img.shields.io/badge/sponsor-flisk--sh%20on%20GitHub-ea4aaa?labelColor=black&logo=githubsponsors&logoColor=white&style=for-the-badge)](https://github.com/sponsors/flisk-sh) [![Join the Flisk Discord](https://img.shields.io/badge/discord-join-5865F2?labelColor=black&logo=discord&logoColor=white&style=for-the-badge)](https://discord.gg/qMu5Xn8Kaq)

<div align="right">

[![][back-to-top]](#readme-top)

</div>

## License

MIT, see [LICENSE](LICENSE).

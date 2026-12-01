# AI Readiness Suite for Magento 2 and Mage-OS

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE.md) [![Packagist](https://img.shields.io/packagist/v/qoliber/ai-readiness-suite.svg)](https://packagist.org/packages/qoliber/ai-readiness-suite)

Everything a Magento store needs to be read, searched and shopped by AI agents, and an admin audit that shows how far along it is. One Composer metapackage installs twelve open-source modules:

- **Publish** what agents look for: Markdown versions of every public page, a search endpoint for agents, discovery documents, and the catalog over the Universal Commerce Protocol, by REST and by MCP.
- **Audit** what an outside agent actually finds on each store view, with a readiness score, a level from Not Ready to Agent-Native, and a next step for every finding.

With the suite enabled and robots.txt rules set in Magento's own configuration, a store reaches **Verified level 4, Agent-Integrated** in its own audit. This repository's integration tests check that on a real Magento store.

```bash
composer require qoliber/ai-readiness-suite
bin/magento setup:upgrade
bin/magento setup:di:compile
bin/magento setup:static-content:deploy
bin/magento cache:flush
```

All features are off until you enable them per store view (see [Set it up](#set-it-up)).

## Packages

| Package | What it does |
|---|---|
| [`qoliber/markdown-content`](https://github.com/qoliber/markdown-content) | Serves storefront pages as Markdown on the same URL to clients that send `Accept: text/markdown`, from the page itself or from a Tsuku template you write |
| [`qoliber/agent-readiness`](https://github.com/qoliber/agent-readiness) | Search for Agents, the API catalog, Agentic Resource Discovery (ARD), browser WebMCP, Link headers and robots.txt rules for AI crawlers |
| [`qoliber/agent-readiness-markdown`](https://github.com/qoliber/agent-readiness-markdown) | Puts the Search for Agents endpoint into Markdown Content's front matter |
| [`qoliber/ucp`](https://github.com/qoliber/ucp) | The Universal Commerce Protocol catalog over REST: profile, search, lookup and product detail |
| [`qoliber/ucp-mcp`](https://github.com/qoliber/ucp-mcp) | The same catalog as remote MCP tools, with an MCP Server Card |
| [`qoliber/agent-readiness-ucp`](https://github.com/qoliber/agent-readiness-ucp) | Lists the UCP catalog in the API catalog and ARD |
| [`qoliber/ai-readiness-audit`](https://github.com/qoliber/ai-readiness-audit) | The admin audit: [`agent-readiness-audit`](https://github.com/qoliber/agent-readiness-audit) and five check groups ([discoverability](https://github.com/qoliber/agent-readiness-discoverability), [content](https://github.com/qoliber/agent-readiness-content), [bot access](https://github.com/qoliber/agent-readiness-bot-access), [capabilities](https://github.com/qoliber/agent-readiness-capabilities), [commerce](https://github.com/qoliber/agent-readiness-commerce)) |

Each package installs on its own too; this metapackage keeps compatible versions together. Composer also installs [`qoliber/core`](https://packagist.org/packages/qoliber/core) and [`qoliber/tsuku`](https://github.com/qoliber/tsuku), Markdown Content's dependencies, and [`mcp/sdk`](https://packagist.org/packages/mcp/sdk) 0.10 for UCP MCP.

## How the pieces fit

| Audit check | Passes with |
|---|---|
| robots.txt, AI bot rules, Content Signals | Magento's own robots.txt settings (Content → Design → Configuration → Search Engine Robots) |
| Link headers, API Catalog, Agent Skills, Agentic Resource Discovery | Agent Readiness |
| Markdown negotiation | Markdown Content |
| Search for Agents | Agent Readiness, Agent Readiness Markdown and Markdown Content |
| Universal Commerce Protocol (UCP) | UCP |
| MCP Server Card | UCP with UCP MCP |

The remaining checks cover things a store publishes itself, such as OAuth metadata, an A2A Agent Card or payment protocols; the [audit's module pages](https://github.com/qoliber/ai-readiness-audit/tree/main/docs/modules) say what each one looks for.

## Set it up

1. **Robots rules.** Under **Content → Design → Configuration**, edit the website row, open **Search Engine Robots** and add your rules, for example `User-agent: *`, `Disallow: /checkout/` and `Content-Signal: search=yes, ai-input=yes, ai-train=no`.
2. **Agent Readiness.** **Stores → Configuration → General → Agent Readiness**: set **Enable Agent Discovery** and **Enable Public Search** for each store view.
3. **Markdown Content.** **Stores → Configuration → Qoliber → Markdown Content**: set **Enable Markdown Responses** per store view, and enable the `qoliber_markdown_content` cache type under System → Cache Management. Behind Varnish or a CDN, add the rule from its [installation guide](https://github.com/qoliber/markdown-content/blob/main/docs/installation.md#behind-varnish-or-a-cdn).
4. **UCP.** **Stores → Configuration → Qoliber → UCP Catalog**: set **Enable UCP Catalog**, and **Enable Catalog MCP Transport** for remote MCP, on an HTTPS store view. Put the profile snapshots of the agent platforms you onboard into **Cached Platform Profiles (JSON)** (see the [UCP README](https://github.com/qoliber/ucp#agent-onboarding)).
5. **Audit.** Give your admin role **AI Readiness Audit**, open **System → Tools → AI Readiness**, choose the store view and run the audit.

Behind a reverse proxy, forward the enabled `/.well-known/` routes, `/ucp/` and `/llms.txt` to Magento, preserve the `Accept` header and the MCP headers, and keep HTML and Markdown responses from sharing a cache entry.

## Compatibility

The packages require PHP 8.3, 8.4 or 8.5. Use the PHP version supported by your Magento or Mage-OS release.

| Platform | Composer installation | Audit runtime | Full-suite runtime |
|---|---|---|---|
| Mage-OS 4.0.0 | Verified. Remove Bricklayer for the full suite as described below. | PHP 8.4 in developer and production modes. PHP 8.5 in developer mode. | PHP 8.4 in developer and production modes. PHP 8.5 in developer mode. |
| Mage-OS 3.6.0 | Verified | PHP 8.4 in developer mode. | PHP 8.4 in developer mode. |
| Mage-OS 2.3.0 and 1.3.1 | Verified | PHP 8.3 in developer mode. | PHP 8.3 in developer mode. |
| Magento Open Source 2.4.8 | Resolves | Pending | Pending. The 2.4.8-p4 CI jobs require Magento repository credentials. |
| Magento Open Source 2.4.7 | Blocked by Composer's security advisory on Magento's required `league/flysystem` 2.x. | — | — |
| Magento Open Source 2.4.6 and older | Blocked by the packages' PHP 8.3 minimum. Markdown Content and UCP have separate PHP 8.1 requirements. | — | — |

Each runtime entry is a fresh install from the packaged releases followed by every unit test and Playwright test. [Audit release gate](https://github.com/qoliber/ai-readiness-audit/actions/runs/46634307282) · [Full-suite release gate](https://github.com/qoliber/ai-readiness-suite/actions/runs/46635689251)

## Installation problems

Composer checks every requirement before it changes anything. When something does not fit it stops with `Your requirements could not be resolved to an installable set of packages.`, lists the requirements that clash, and leaves `composer.json` as it was.

**Bricklayer and the MCP SDK** (Mage-OS 4.0 projects):

```
- Root composer.json requires inchoo/magento-bricklayer ^1.18 -> satisfiable by inchoo/magento-bricklayer[1.18.0].
- inchoo/magento-bricklayer 1.18.0 requires mcp/sdk ^0.3 || ^1.0 -> satisfiable by mcp/sdk[v0.3.0].
- qoliber/ucp-mcp 1.0.0 requires mcp/sdk ^0.10 -> satisfiable by mcp/sdk[v0.10.0].
```

Bricklayer is a development tool in Mage-OS 4.0's project template; it accepts the MCP SDK 0.3 or 1.x, and UCP MCP needs 0.10. Remove it (it is under `require-dev`, so a plain `composer remove` keeps it) and require the suite again:

```bash
composer remove --dev inchoo/magento-bricklayer
composer require qoliber/ai-readiness-suite
```

To keep Bricklayer, install everything but UCP MCP: `composer require qoliber/ai-readiness-audit qoliber/markdown-content qoliber/agent-readiness qoliber/agent-readiness-markdown qoliber/ucp qoliber/agent-readiness-ucp`.

**PHP older than 8.3:**

```
- qoliber/agent-readiness-audit 1.0.0 requires php ~8.3.0 || ~8.4.0 || ~8.5.0 -> your php version (8.2.x) does not satisfy that requirement.
```

Use PHP 8.3, 8.4 or 8.5 with a platform combination from the [compatibility table](#compatibility).

**Magento Open Source 2.4.7:**

```
- magento/product-community-edition 2.4.7-p10 requires league/flysystem ^2.4 -> found league/flysystem[2.4.0, ..., 2.5.0] but these were not loaded, because they are affected by security advisories ("PKSA-w9tt-7782-78jx").
```

This comes from Magento 2.4.7 itself, not from these packages: Composer refuses the version of `league/flysystem` it requires. Upgrade to Magento 2.4.8, or resolve the advisory for your project with your security team before installing anything new.

## Tests

`tests/playwright` is the suite's integration test, run against a Magento store with every package installed:

- **Catalog regression**: three products (one visible, one not visible individually, one disabled for the store view) read back from Magento's search page, Search for Agents, the product's Markdown page, UCP over REST and UCP over MCP. Every surface must show the same products with the same SKU, URL, price and stock, and follow a change of visibility or store-view status without a cache flush.
- **Real storefront audit**: each enabled module must pass the audit checks it implements, and the store must reach Verified level 4.

```bash
cd tests/playwright
npm ci
MAGENTO_ROOT=/path/to/magento AUDIT_QA_DATABASE=<test database name> npx playwright test
```

Run it on a test installation only: its fixture changes configuration and creates products, restores everything afterwards, and refuses any database except the one `AUDIT_QA_DATABASE` names. Each package also has its own tests; see its repository.

`dev/ci/` holds the release gate: it packs every package into a versioned archive with `composer archive`, installs the archives into a brand-new Magento or Mage-OS project (no path repository, no symlink, nothing generated beforehand), compiles and deploys, serves the store over HTTPS and runs the tests. `.github/workflows/release-gate.yml` runs it for every change.

## Contributing and support

Issues and pull requests are welcome in each package's repository; questions about how the packages work together belong here. See [CONTRIBUTING.md](CONTRIBUTING.md) and, for AI coding agents, [AGENTS.md](AGENTS.md). Report security issues privately as described in [SECURITY.md](SECURITY.md). For commercial support or custom work, contact [Qoliber](https://qoliber.com).

## License

[MIT](LICENSE.md) © Qoliber

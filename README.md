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

PHP 8.3, 8.4 or 8.5; Magento Open Source 2.4.7 or later, or Mage-OS. UCP MCP needs `mcp/sdk` 0.10. Mage-OS projects ship Bricklayer (`inchoo/magento-bricklayer`), which accepts only SDK 0.3 or 1.x, so remove it before installing the full suite:

```bash
composer remove --dev inchoo/magento-bricklayer
composer require qoliber/ai-readiness-suite
```

Every package except UCP MCP installs beside Bricklayer, including the whole [AI Readiness Audit](https://github.com/qoliber/ai-readiness-audit).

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

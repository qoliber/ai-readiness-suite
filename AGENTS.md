# AGENTS.md

Guidance for AI coding agents and assistants working on this repository.

## What this repository is

`qoliber/ai-readiness-suite` is a Composer **metapackage** that installs twelve Magento 2 / Mage-OS modules, plus the suite's integration tests (`tests/playwright`) and release gate (`dev/ci/`). It contains no module code. Each package has its own repository under github.com/qoliber, named after the package: change a module there, not here.

| Area | Repositories |
|---|---|
| Publishing for agents | `markdown-content`, `agent-readiness`, `agent-readiness-markdown`, `agent-readiness-ucp` |
| Catalog over UCP | `ucp`, `ucp-mcp` |
| Admin audit | `ai-readiness-audit` (metapackage and docs), `agent-readiness-audit`, `agent-readiness-discoverability`, `agent-readiness-content`, `agent-readiness-bot-access`, `agent-readiness-capabilities`, `agent-readiness-commerce` |

## Layout

- `composer.json`: the metapackage. Raise a constraint here when the suite needs a newer package version.
- `tests/playwright`: the integration suite. `fixtures/suite-fixture.php` enables the storefront modules for the default store view, onboards a UCP platform profile, writes robots.txt rules and creates three products, recording every prior value; `specs/` holds the catalog regression and the real-storefront audit.
- `dev/ci/`: `build-artifacts.sh`, `install-fresh.sh` and `serve.sh`, used by `.github/workflows/release-gate.yml`.

## Rules for changes

- The catalog regression's promise is that every agent surface agrees, and follows a product change, without a cache flush. Do not add cache flushes or sleeps to make it pass; find the surface that does not follow.
- The fixture changes only what its manifest records, and cleanup restores it. Keep both in step when you add a setting or an entity.
- The fixture refuses any database except the one `AUDIT_QA_DATABASE` names. Never weaken that guard.
- A change to the metapackage needs an entry in `CHANGELOG.md` in [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format.

## Running the tests

In a Magento installation with the suite installed and a test database:

```bash
cd tests/playwright
npm ci
MAGENTO_ROOT=/path/to/magento AUDIT_QA_DATABASE=<test db> npx playwright test
```

The audit package has its own suite in `vendor/qoliber/agent-readiness-audit/Test/Playwright`. Both share one run lock in `var/qoliber-qa`, so they never run at the same time.

# Changelog

All notable changes to the `qoliber/ai-readiness-suite` metapackage are documented in this file. Each package keeps its own changelog in its repository.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.1.0] - 2026-11-30

### Changed
- Every package of the suite is open source under the MIT licence, on GitHub under github.com/qoliber and on Packagist
- Requires the AI Readiness Audit packages at 1.1, with one verdict rule for every check, a single time budget for an audit, and their own test suites
- Adds the integration suite in `tests/playwright`: the catalog on every agent surface (Magento search, Search for Agents, product Markdown, UCP over REST and MCP), and the audit of a real storefront running every module
- Adds the release gate in `dev/ci/`, which installs packed releases into fresh Magento and Mage-OS projects

### Fixed
- Search for Agents (`qoliber/agent-readiness`) now drops products that Update attributes, the product grid's mass actions or an import disable, hide or move to another website, instead of listing them until its index expired

## [1.0.0] - 2026-11-29

### Added
- The metapackage, installing Markdown Content, Agent Readiness with its Markdown and UCP companions, UCP, UCP MCP and the AI Readiness Audit packages

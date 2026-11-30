# Changelog

All notable changes to the `qoliber/ai-readiness-suite` metapackage are documented in this file. Each package keeps its own changelog in its repository.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.0.0] - 2026-11-30

The first open-source release, under the MIT licence.

### Added
- The metapackage, installing Markdown Content, Agent Readiness with its Markdown and UCP companions, UCP, UCP MCP and the six AI Readiness Audit packages
- The integration suite in `tests/playwright`: the catalog on every agent surface (Magento search, Search for Agents, product Markdown, UCP over REST and MCP), and the audit of a real storefront running every module
- The release gate in `dev/ci/`, which installs packed releases into fresh Magento and Mage-OS projects and runs the tests there

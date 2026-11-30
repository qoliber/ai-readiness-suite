#!/usr/bin/env bash
# Installs released package artifacts into a brand-new Magento or Mage-OS project and runs the
# release checks against it: setup, DI compilation, static content deployment and the authenticated
# audit suite. The project is created from scratch every time, so no path repository, symlinked
# module or previously generated file can hide a packaging mistake.
#
# Required environment:
#   EDITION        mage-os | magento
#   VERSION        project version, for example 4.0.0 (Mage-OS) or 2.4.8-p3 (Magento)
#   CASE           audit-only | audit-bundle | audit-with-bricklayer | full-bundle
#   ARTIFACTS      directory of zips from build-artifacts.sh
#   WORKDIR        empty directory for the new project
#   DB_HOST DB_PORT DB_USER DB_PASSWORD DB_NAME   a database the script may drop and recreate
#   SEARCH_HOST SEARCH_PORT                        OpenSearch
#   SEARCH_PREFIX  index prefix of the new project (default qoliber_release_gate), never another project's
# Optional:
#   MODE           developer (default) | production
#   BASE_URL       storefront URL the web server answers (default https://agent-readiness-ci.test/)
#   PHP            PHP binary (default php)
#   RUN_TESTS      1 (default) runs the Playwright suites; 0 stops after deployment
#   INTEGRATION_TESTS  the bundle's integration suite for CASE=full-bundle (default tests/playwright)
set -euo pipefail

: "${EDITION:?}" "${VERSION:?}" "${CASE:?}" "${ARTIFACTS:?}" "${WORKDIR:?}"
: "${DB_HOST:?}" "${DB_PORT:?}" "${DB_USER:?}" "${DB_NAME:?}" "${SEARCH_HOST:?}" "${SEARCH_PORT:?}"
MODE="${MODE:-developer}"
SEARCH_PREFIX="${SEARCH_PREFIX:-qoliber_release_gate}"
BASE_URL="${BASE_URL:-https://agent-readiness-ci.test/}"
PHP="${PHP:-php}"
RUN_TESTS="${RUN_TESTS:-1}"
suite="$(cd "$(dirname "$0")/../.." && pwd)"
ARTIFACTS="$(cd "$ARTIFACTS" && pwd)"

step() { printf '\n== %s\n' "$*"; }
fail() { echo "FAIL: $*" >&2; exit 1; }

step "Create a fresh $EDITION $VERSION project in $WORKDIR"
[ -z "$(ls -A "$WORKDIR" 2>/dev/null)" ] || fail "$WORKDIR must be empty"
case "$EDITION" in
    mage-os) composer create-project --no-install --no-interaction --repository-url=https://repo.mage-os.org/ \
        "mage-os/project-community-edition=$VERSION" "$WORKDIR" ;;
    magento) composer create-project --no-install --no-interaction --repository-url=https://repo.magento.com/ \
        "magento/project-community-edition=$VERSION" "$WORKDIR" ;;
    *) fail "EDITION must be mage-os or magento" ;;
esac
cd "$WORKDIR"
# Artifacts first, so a released version of the same package elsewhere cannot shadow them.
composer config --no-interaction repositories.qoliber-artifacts '{"type": "artifact", "url": "'"$ARTIFACTS"'", "canonical": true}'
version_of() { unzip -p "$(ls "$ARTIFACTS"/"${1//\//-}"-*.zip | head -1)" composer.json | "$PHP" -r 'echo json_decode(stream_get_contents(STDIN), true)["version"];'; }
audit=(agent-readiness-audit agent-readiness-discoverability agent-readiness-content agent-readiness-bot-access
    agent-readiness-capabilities agent-readiness-commerce)
requires=()
case "$CASE" in
    audit-only|audit-with-bricklayer)
        for package in "${audit[@]}"; do requires+=("qoliber/$package:$(version_of "qoliber/$package")"); done
        [ "$CASE" = audit-only ] || requires+=("qoliber/bricklayer:${BRICKLAYER_VERSION:-^1.18}") ;;
    audit-bundle) requires+=("qoliber/ai-readiness-audit:$(version_of qoliber/ai-readiness-audit)") ;;
    full-bundle) requires+=("qoliber/ai-readiness-suite:$(version_of qoliber/ai-readiness-suite)") ;;
    *) fail "CASE must be audit-only, audit-bundle, audit-with-bricklayer or full-bundle" ;;
esac

if [ "$CASE" = full-bundle ] && grep -q '"inchoo/magento-bricklayer"' composer.json; then
    # Mage-OS projects ship Bricklayer, which needs mcp/sdk 0.3 or 1.x; UCP MCP needs 0.10.
    step "Remove Bricklayer: its mcp/sdk range excludes the 0.10 that UCP MCP needs"
    # Mage-OS lists it under require-dev; a plain remove only warns about that and keeps it.
    composer remove --dev --no-update --no-interaction inchoo/magento-bricklayer || true
    composer remove --no-update --no-interaction inchoo/magento-bricklayer || true
    if grep -q '"inchoo/magento-bricklayer"' composer.json; then fail "Bricklayer is still required"; fi
fi

step "Require ${requires[*]}"
composer require --no-interaction --no-progress --update-with-all-dependencies "${requires[@]}"

step "Nothing is installed from a path or by symlink"
composer config repositories | grep -q '"path"' && fail "a path repository is configured"
for package in vendor/qoliber/*; do
    [ -L "$package" ] && fail "$package is a symlink"
done
[ -z "$(ls -A generated 2>/dev/null | grep -v '^.htaccess$')" ] || fail "generated/ is not empty before setup"
if [ "$CASE" = full-bundle ]; then
    sdk="$(composer show mcp/sdk --format=json | "$PHP" -r 'echo json_decode(stream_get_contents(STDIN), true)["versions"][0];')"
    case "$sdk" in v0.10.*|0.10.*) echo "mcp/sdk $sdk" ;; *) fail "the full bundle needs mcp/sdk 0.10, got $sdk" ;; esac
fi

step "Install Magento on a new database"
"$PHP" -r '$pdo = new PDO("mysql:host=" . $argv[1] . ";port=" . $argv[2], $argv[3], $argv[4]);
    $pdo->exec("DROP DATABASE IF EXISTS `" . $argv[5] . "`"); $pdo->exec("CREATE DATABASE `" . $argv[5] . "`");' \
    "$DB_HOST" "$DB_PORT" "$DB_USER" "${DB_PASSWORD:-}" "$DB_NAME"
secure=0; case "$BASE_URL" in https://*) secure=1 ;; esac
"$PHP" bin/magento setup:install --no-interaction \
    --base-url="$BASE_URL" --base-url-secure="$BASE_URL" --use-secure="$secure" --use-secure-admin="$secure" \
    --db-host="$DB_HOST:$DB_PORT" --db-name="$DB_NAME" --db-user="$DB_USER" --db-password="${DB_PASSWORD:-}" \
    --search-engine=opensearch --opensearch-host="$SEARCH_HOST" --opensearch-port="$SEARCH_PORT" \
    --opensearch-index-prefix="$SEARCH_PREFIX" \
    --backend-frontname=backend --admin-firstname=Release --admin-lastname=Gate \
    --admin-email=release-gate@example.test --admin-user="gate$RANDOM" \
    --admin-password="Gate!$(openssl rand -hex 16)" --language=en_US --currency=USD --timezone=UTC \
    --use-rewrites=1 --cleanup-database
"$PHP" bin/magento module:status | grep -q Qoliber_AgentReadinessAudit || fail "Qoliber_AgentReadinessAudit is not installed"

step "Compile and deploy ($MODE mode)"
"$PHP" bin/magento setup:di:compile
"$PHP" bin/magento setup:static-content:deploy -f en_US
if [ "$MODE" = production ]; then
    "$PHP" bin/magento deploy:mode:set production --skip-compilation
else
    "$PHP" bin/magento deploy:mode:set developer
fi
"$PHP" bin/magento cache:flush

[ "$RUN_TESTS" = 1 ] || { step "Deployed; RUN_TESTS=0 stops here"; exit 0; }

step "Run the audit package's own Playwright suite"
export MAGENTO_ROOT="$WORKDIR" AUDIT_QA_DATABASE="$DB_NAME" AUDIT_QA_PHP="$PHP"
(cd vendor/qoliber/agent-readiness-audit/Test/Playwright && npm ci --no-audit --no-fund && npx playwright install chromium \
    && npx playwright test)

INTEGRATION_TESTS="${INTEGRATION_TESTS:-$suite/tests/playwright}"
if [ "$CASE" = full-bundle ] && [ -d "$INTEGRATION_TESTS" ]; then
    step "Run the bundle's integration suite: catalog on every agent surface, including MCP at runtime"
    (cd "$INTEGRATION_TESTS" && npm ci --no-audit --no-fund && npx playwright test)
fi

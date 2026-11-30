#!/usr/bin/env bash
# Builds the versioned Composer artifacts a release installs: one zip per package, named after its
# composer.json version, exactly as `composer archive` packs it. Nothing points back at this checkout,
# so a project that installs them uses no path repository and no symlink.
#
#   dev/ci/build-artifacts.sh <output-dir> [package-dir...]
#
# Builds every package directory passed after the output directory. Without any, it builds the
# development repository's layout: the six audit packages under app/code/Qoliber and the packages/
# metapackages.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
out="$(mkdir -p "${1:-$root/build/artifacts}" && cd "${1:-$root/build/artifacts}" && pwd)"
shift || true

if [ "$#" -gt 0 ]; then
    packages=("$@")
else
    packages=("$root"/app/code/Qoliber/AgentReadiness* "$root"/packages/*)
fi
for package in "${packages[@]}"; do
    [ -f "$package/composer.json" ] || { echo "No composer.json in $package" >&2; exit 1; }
    name="$(php -r 'echo json_decode(file_get_contents($argv[1]), true)["name"];' "$package/composer.json")"
    version="$(php -r 'echo json_decode(file_get_contents($argv[1]), true)["version"] ?? "";' "$package/composer.json")"
    [ -n "$version" ] || { echo "$name has no version in composer.json; artifacts must be versioned." >&2; exit 1; }
    file="${name//\//-}-$version"
    rm -f "$out/$file.zip"
    composer archive --working-dir="$package" --format=zip --dir="$out" --file="$file" --quiet
    # The archive must not carry a test run's dependencies or results.
    if unzip -l "$out/$file.zip" | grep -qE '/(node_modules|test-results|playwright-report|auth)/'; then
        echo "$file.zip contains test run files; check the package's archive excludes." >&2
        exit 1
    fi
    echo "$out/$file.zip"
done

#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
[[ $(uname -s) == Linux && $(uname -m) == x86_64 && $(id -u) != 0 ]] || {
  echo 'Use an isolated Linux x86-64 host as a non-root user.' >&2; exit 2;
}
tools="$PWD/runtime/m02-cloud-tools"
mkdir -p -- "$tools" "$tools/downloads"

install_node() {
  local version=$1 hash=$2 archive="node-v$1-linux-x64.tar.xz"
  if [[ ! -x "$tools/node-v$version-linux-x64/bin/node" ]]; then
    curl --fail --silent --show-error --proto '=https' --connect-timeout 15 --max-time 240 \
      "https://nodejs.org/dist/v$version/$archive" -o "$tools/downloads/$archive"
    (cd "$tools/downloads"; printf '%s  %s\n' "$hash" "$archive" | sha256sum --check --status)
    tar -xJf "$tools/downloads/$archive" -C "$tools" --no-same-owner --no-same-permissions
  fi
  test "$("$tools/node-v$version-linux-x64/bin/node" --version)" = "v$version"
}

install_node 24.23.0 2fc22187ff0f84142061112bb34fa8e1f5161172f0735b8aa98ba45917fa2369
install_node 22.18.0 c1bfeecf1d7404fa74728f9db72e697decbd8119ccc6f5a294d795756dfcfca7
export PATH="$tools/node-v24.23.0-linux-x64/bin:$PATH"
export PLAYWRIGHT_BROWSERS_PATH="$tools/browsers"
export npm_config_registry=https://registry.npmjs.org/

install_playwright() {
  npm install --prefix "$tools/playwright" --no-audit --no-fund --ignore-scripts --save-exact playwright@1.58.2
  node "$tools/playwright/node_modules/playwright/cli.js" install --with-deps "$@"
}

case "${1:-base}" in
  base) ;;
  browser) install_playwright chromium firefox ;;
  *) echo 'Usage: bash scripts/cloud/setup-m02.sh [base|browser]' >&2; exit 2 ;;
esac

node --version
"$tools/node-v22.18.0-linux-x64/bin/node" --version
pg_config --version
redis-server --version

#!/bin/sh
set -eu
cd -- "$(dirname -- "$0")"

if ! command -v node >/dev/null 2>&1 ||
   ! node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"; then
  printf '%s\n' 'Будь ласка, встановіть Node.js 24 або новішу версію.' >&2
  exit 1
fi

if [ ! -f node_modules/express/package.json ] || [ ! -f node_modules/socket.io/package.json ] || [ ! -f node_modules/zod/package.json ]; then
  npm ci --include=dev --no-audit --no-fund
fi
if ! node server/client-build.mjs --check; then
  if [ ! -x node_modules/.bin/vite ] || [ ! -x node_modules/.bin/tsc ]; then
    npm ci --include=dev --no-audit --no-fund
  fi
  npm run build
fi

exec node server/index.ts

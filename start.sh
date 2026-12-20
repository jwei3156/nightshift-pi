#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
node -e 'const [n,m]=process.versions.node.split(".").map(Number); if(n<22 || (n===22 && m<22)){console.error("Use Node.js 22.22+");process.exit(1)}'
if [ "$(pnpm --version 2>/dev/null || true)" = "11.25.0" ]; then
  set -- pnpm
else
  set -- npx --yes pnpm@11.25.0
fi
"$@" install --frozen-lockfile
"$@" build
export PATH="$PWD/node_modules/.bin:$PATH"
exec node --env-file-if-exists=.env --import tsx server/main.ts

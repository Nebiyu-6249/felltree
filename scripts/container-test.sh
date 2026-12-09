#!/bin/sh
# Run the test suite and the tree-kill comparison inside a container image.
#   scripts/container-test.sh node:22-slim
# The repository is mounted read-only and copied, so the container installs
# its own node_modules (alpine needs musl builds of the dev tools).
set -eu
image="$1"
docker run --rm ${DOCKER_EXTRA_ARGS:-} -v "$(pwd):/src:ro" "$image" sh -ec '
  mkdir /w && cd /src && tar --exclude=./node_modules --exclude=./dist --exclude=./.git -cf - . | tar -xf - -C /w && cd /w
  echo "ps on this image: $(command -v ps || echo none)"
  npm ci --no-audit --no-fund --loglevel=error
  npm run build >/dev/null
  npx vitest run
  node compare/compare.cjs
'

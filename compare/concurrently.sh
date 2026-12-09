#!/bin/sh
# concurrently --kill-others in a container, once with its own tree-kill and
# once with tree-kill overridden to felltree. Prints, for each, the exit code,
# the time taken and every process still running afterwards.
#   compare/concurrently.sh node:22-slim
set -eu
image="$1"
npm pack --silent --pack-destination "${TMPDIR:-/tmp}" >/dev/null
tgz="${TMPDIR:-/tmp}/felltree-$(node -p 'require("./package.json").version').tgz"
docker run --rm ${DOCKER_EXTRA_ARGS:-} -v "$tgz:/felltree.tgz:ro" "$image" sh -ec '
  others() {
    # Every process in the container except PID 1, this shell and its children.
    for d in /proc/[0-9]*; do
      p=${d#/proc/}
      [ "$p" = 1 ] || [ "$p" = $$ ] && continue
      st=$(sed "s/.*) //" "$d/stat" 2>/dev/null | cut -d" " -f1,2) || continue
      case "$st" in Z*|"") continue ;; esac
      [ "$(echo "$st" | cut -d" " -f2)" = $$ ] && continue
      echo "$p $(tr "\0" " " < "$d/cmdline")"
    done
  }
  run() {
    start=$(date +%s)
    set +e
    ./node_modules/.bin/concurrently --kill-others "sleep 30" "sleep 1" > /tmp/out.txt 2>&1
    code=$?
    set -e
    end=$(date +%s)
    sleep 1
    echo "== $1: exit $code after $((end - start))s"
    sed "s/^/   | /" /tmp/out.txt | tail -6
    left=$(others)
    if [ -n "$left" ]; then echo "   still running:"; echo "$left" | sed "s/^/   - /"; else echo "   still running: nothing"; fi
    # clean up for the next run
    for p in $(echo "$left" | cut -d" " -f1); do kill -9 "$p" 2>/dev/null || true; done
  }
  mkdir /a /b
  cd /a && npm init -y >/dev/null && npm i --no-audit --no-fund --loglevel=error concurrently@10 >/dev/null
  run "concurrently with tree-kill"
  cd /b && npm init -y >/dev/null
  node -e "const p=require(\"./package.json\");p.overrides={\"tree-kill\":\"file:/felltree.tgz\"};require(\"fs\").writeFileSync(\"package.json\",JSON.stringify(p,null,2))"
  npm i --no-audit --no-fund --loglevel=error concurrently@10 >/dev/null
  echo "   tree-kill resolves to: $(node -p "require(\"tree-kill/package.json\").name")"
  run "concurrently with tree-kill -> felltree"
'

#!/bin/bash
set -euo pipefail
unset DOCKER_CONTEXT
export DOCKER_HOST="unix://$HOME/.colima/ce22/docker.sock"
test -S "$HOME/.colima/ce22/docker.sock"
id=$(docker create --network none --shm-size=512m -e CE_FIREFOX=1 --pull=never -w /tmp/prova mcr.microsoft.com/playwright:v1.60.0-noble node scripts/ce-subappalti/collauda-anteprima.mjs)
trap 'docker rm -f "$id" >/dev/null' EXIT
COPYFILE_DISABLE=1 tar --no-xattrs -chf - scripts/ce-subappalti/collauda-anteprima.mjs node_modules/playwright-core work/Conto-cantiere.html | docker cp - "$id:/tmp/prova"
docker start -a "$id"
test "$(docker inspect -f '{{.State.ExitCode}}' "$id")" = 0
for width in 375 820 1440; do docker cp "$id:/tmp/prova/work/Conto-firefox-$width.png" "work/Conto-firefox-$width.png"; done

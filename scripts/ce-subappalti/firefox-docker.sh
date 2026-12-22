#!/bin/bash
set -euo pipefail
unset DOCKER_CONTEXT
export DOCKER_HOST="unix://$HOME/.colima/ce22/docker.sock"
test -S "$HOME/.colima/ce22/docker.sock"
d=$(mktemp -d)
CE_BUNDLE="$d/prova.json" node scripts/ce-subappalti/interfaccia.mjs
id=$(docker create --network none --shm-size=512m --pull=never -e CE_BROWSER=firefox -w /tmp/prova mcr.microsoft.com/playwright:v1.60.0-noble node --input-type=module -e 'import {verifica} from "./verifica-browser.mjs";import {readFileSync} from "node:fs";await verifica(JSON.parse(readFileSync("prova.json","utf8")));')
trap 'docker rm -f "$id" >/dev/null' EXIT
mkdir -p "$d/node_modules"
cp -R -L node_modules/playwright-core "$d/node_modules/"
cp scripts/ce-subappalti/verifica-browser.mjs "$d/"
docker cp "$d/." "$id:/tmp/prova"
docker start -a "$id"
test "$(docker inspect -f '{{.State.ExitCode}}' "$id")" = 0
for width in 375 390 1440; do docker cp "$id:/tmp/ce21-firefox-$width.png" "/tmp/ce21-firefox-$width.png"; done

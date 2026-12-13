#!/usr/bin/env bash
# Da eseguire dalla radice del repository. Nessun parametro di connessione remoto.
set -euo pipefail
umask 077
export DOCKER_CONTEXT=colima
unset DOCKER_HOST EIC_LOCAL_PRIVATE_ERROR
log=$(mktemp "${TMPDIR:-/tmp}/listini-qa.XXXXXXXX")
laboratorio() {
  sed -nE 's/^\{"local_fixture": "(eic-history-[a-f0-9]{10})"\}$/\1/p' "$log"
}
pulisci() {
  local db
  db=$(laboratorio)
  if [[ "$db" =~ ^eic-history-[a-f0-9]{10}$ ]] && [[ "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$db")" == none ]]; then
    for servizio in "$db-auth" "$db-rest" "$db"; do
      if docker inspect "$servizio" >/dev/null 2>&1; then
        docker rm -f "$servizio" >/dev/null
      fi
    done
    rm -f "node_modules/.cache/$db-listini.json"
  fi
  rm -f "$log"
}
trap pulisci EXIT
EIC_LOCAL_KEEP_FIXTURE=1 python3 scripts/test-commercial-financial-activation.py | tee "$log"
db=$(laboratorio)
[[ "$db" =~ ^eic-history-[a-f0-9]{10}$ ]]
[[ "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$db")" == none ]]
docker exec -i "$db" psql -X -U supabase_admin -d postgres -Atq -v ON_ERROR_STOP=1 <scripts/prove-db/listini-commessa.sql
node scripts/prove-db/listini-api.mjs "$db"

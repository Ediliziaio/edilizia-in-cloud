#!/bin/bash
set -euo pipefail
unset DOCKER_CONTEXT
export DOCKER_HOST="unix://$HOME/.colima/ce22/docker.sock"
[[ ${1:-} =~ ^eic-history-[0-9a-f]{10}$ ]]
test "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$1")" = none
psql_ce=(docker exec -i "$1" psql -XqAt -U supabase_admin -d postgres -v ON_ERROR_STOP=1)
test "$("${psql_ce[@]}" -c 'select count(*) from supabase_migrations.schema_migrations')" = "$(find supabase/migrations -name '*.sql' |wc -l|tr -d ' ')"
"${psql_ce[@]}" <scripts/ce-subappalti/ciclo.sql
test "$("${psql_ce[@]}" -c "select count(*) from companies where email='ce22@example.invalid'")" = 0
echo 'Rollback verificato'

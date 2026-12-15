#!/bin/bash
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d /tmp/eicfree.XXXXXXXX)
initdb -A trust -D "$tmp/db" >/dev/null
pg_ctl -D "$tmp/db" -l "$tmp/log" -o "-h '' -k $tmp" start
trap 'pg_ctl -D "$tmp/db" stop -m fast' EXIT
psql -X -h "$tmp" -d postgres -f smoke.sql

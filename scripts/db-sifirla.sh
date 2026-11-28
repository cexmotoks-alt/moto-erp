#!/usr/bin/env bash
# Yerel test veritabanını sıfırdan kurar: shim + migrations (+ istenirse demo veri).
# Kullanım: scripts/db-sifirla.sh [--demo]
set -euo pipefail
cd "$(dirname "$0")/.."
DB_URL_ADMIN="${DB_URL_ADMIN:-postgresql://postgres@127.0.0.1:54322/postgres}"
DB_ADI="${DB_ADI:-moto_erp_test}"
psql "$DB_URL_ADMIN" -q -v ON_ERROR_STOP=1 -c "drop database if exists $DB_ADI with (force)" -c "create database $DB_ADI"
URL="${DB_URL_ADMIN%/*}/$DB_ADI"
psql "$URL" -q -v ON_ERROR_STOP=1 -f supabase/test/shim.sql
for f in supabase/migrations/*.sql; do psql "$URL" -q -v ON_ERROR_STOP=1 -f "$f"; done
if [[ "${1:-}" == "--demo" ]]; then psql "$URL" -q -v ON_ERROR_STOP=1 -f supabase/seed.sql; fi
echo "Veritabanı hazır: $URL"

#!/usr/bin/env bash
# Ejecuta OQ-LC-SEC-001 contra un PostgreSQL 17 temporal y local (nunca Neon).
# Uso: bash ejecutar_prueba_fuga_local.sh <carpeta_evidencia> [carpeta_migraciones]
#   Sin carpeta de migraciones usa el borrador LC-001 de la Fase 0; con ella aplica todas las LC-*.sql en orden (OQ formal).
# Salida: <carpeta_evidencia>/OQ-LC-SEC-001_<fecha>.log con versiones, hash de la migración y resultado de cada caso.
set -euo pipefail
PGBIN="${PGBIN:-/c/Program Files/PostgreSQL/17/bin}"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT_DIR="${1:?carpeta de evidencia}"; mkdir -p "$OUT_DIR"
MIG_DIR="${2:-}"
if [ -n "$MIG_DIR" ]; then mapfile -t MIGS < <(ls "$MIG_DIR"/LC-*.sql | sort); else MIGS=("$HERE/../../fase0/sql/LC-001_lc_meta_core_rls.sql"); fi
STAMP="$(date +%Y%m%dT%H%M%S)"
LOG="$OUT_DIR/OQ-LC-SEC-001_${STAMP}.log"
TMP="$(mktemp -d)"; PORT=55433
cleanup(){ "$PGBIN/pg_ctl.exe" -D "$TMP/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
P(){ "$PGBIN/psql.exe" -p $PORT -d postgres -X -q "$@"; }

"$PGBIN/initdb.exe" -D "$TMP/data" -U lc_owner -A trust -E UTF8 >/dev/null
"$PGBIN/pg_ctl.exe" -D "$TMP/data" -o "-p $PORT" -l "$TMP/pg.log" start -w >/dev/null

{
  echo "Prueba: OQ-LC-SEC-001 · Aislamiento entre tenants (RLS)"
  echo "Fecha de ejecución: $(date -Iseconds)"
  echo "Ejecutado por: $(git config user.name 2>/dev/null || whoami) en $(hostname)"
  echo "Motor: $("$PGBIN/postgres.exe" --version)"
  [ -n "$MIG_DIR" ] && echo "Commit: $(git -C "$MIG_DIR" rev-parse HEAD 2>/dev/null) · Etiqueta: $(git -C "$MIG_DIR" describe --tags --exact-match 2>/dev/null || echo '-')"
  for m in "${MIGS[@]}"; do echo "Migración: $(basename "$m") · SHA-256: $(sha256sum "$m" | cut -d' ' -f1)"; done
  echo "SHA-256 prueba: $(sha256sum "$HERE/prueba_fuga_tenants.sql" | cut -d' ' -f1)"
  echo "---"
  for pass in 1 2; do
    ok=1; for m in "${MIGS[@]}"; do P -U lc_owner -v ON_ERROR_STOP=1 -f "$m" >/dev/null 2>&1 || ok=0; done
    [ $ok = 1 ] && echo "Aplicación $pass de ${#MIGS[@]} migraciones: OK" || echo "Aplicación $pass de migraciones: ERROR"
  done
  P -U lc_owner -c "CREATE ROLE tester LOGIN IN ROLE lc_app;" \
    -c "INSERT INTO core.tenants(id,spi_client_id,name) VALUES ('aaaaaaaa-0000-0000-0000-000000000001',1,'A'),('bbbbbbbb-0000-0000-0000-000000000002',2,'B');" >/dev/null
  echo "Usuario de prueba: tester (miembro de lc_app, sin superusuario, sin BYPASSRLS)"
  P -U tester -f "$HERE/prueba_fuga_tenants.sql" 2>&1 | sed -E 's/^.*(NOTICE|NOTA|AVISO):  //' | grep -E "^C[0-9]"
  NORLS=$(P -U lc_owner -t -A -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN information_schema.columns col ON col.table_schema=n.nspname AND col.table_name=c.relname AND col.column_name='tenant_id' WHERE c.relkind='r' AND NOT (c.relrowsecurity AND c.relforcerowsecurity)")
  echo "C9 Tablas con tenant_id sin RLS forzada = 0: $([ "$NORLS" = 0 ] && echo PASS || echo "FAIL ($NORLS)")"
} > "$LOG"

PASS=$(grep -c ": PASS" "$LOG" || true); FAIL=$(grep -c ": FAIL" "$LOG" || true)
echo "--- Resultado: $PASS PASS / $FAIL FAIL" >> "$LOG"
H=$(sha256sum "$LOG" | cut -d' ' -f1); echo "SHA-256 del registro (antes de esta línea): $H" >> "$LOG"
cat "$LOG"
[ "$FAIL" = 0 ] && [ "$PASS" -ge 9 ]

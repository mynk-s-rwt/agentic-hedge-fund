#!/usr/bin/env bash
# Phase 1 verification — quick or full mode.
# Source: .planning/phases/01-single-agent-end-to-end/01-VALIDATION.md
#
# Usage:
#   bash scripts/verify-phase-1.sh quick   # local structure + seed + typecheck
#   bash scripts/verify-phase-1.sh full    # quick checks + Phase 0 gate + sponsor proofs + boot + DB evidence

set -euo pipefail

MODE="${1:-quick}"
FAIL=0
DB_PATH="${PRIMA_DB_PATH:-./data/prima.db}"
LOG_DIR="logs/phase-1"
API_BOOT_LOG="${LOG_DIR}/api-boot.log"
AGENT_BOOT_LOG="${LOG_DIR}/agent-cycle-boot.log"
ACTIVE_API_PORT=""
ACTIVE_API_BASE_URL=""

red() { printf '\033[31m[FAIL]\033[0m %s\n' "$*" >&2; FAIL=1; }
green() { printf '\033[32m[OK]\033[0m %s\n' "$*"; }
info() { printf '[INFO] %s\n' "$*"; }

check() {
  local name="$1"
  shift
  if eval "$@" >/dev/null 2>&1; then
    green "$name"
  else
    red "$name (cmd: $*)"
  fi
}

run_named() {
  local name="$1"
  shift
  if "$@" >/dev/null 2>&1; then
    green "$name"
  else
    red "$name"
  fi
}

stop_pid() {
  local pid="$1"
  if kill -0 "$pid" >/dev/null 2>&1; then
    kill "$pid" >/dev/null 2>&1 || true
    wait "$pid" >/dev/null 2>&1 || true
  fi
}

start_api_server() {
  local attempt api_pid api_port
  for attempt in 1 2 3 4 5; do
    api_port="${PRIMA_PHASE1_VERIFY_PORT:-$((43000 + RANDOM % 1000))}"
    rm -f "$API_BOOT_LOG"
    PORT="$api_port" bun -e "
      const entry = (await import('./apps/api/src/index.ts')).default;
      Bun.serve({
        port: Number(process.env.PORT ?? entry.port ?? 3000),
        fetch: entry.fetch,
      });
      setInterval(() => {}, 60_000);
    " >"$API_BOOT_LOG" 2>&1 &
    api_pid=$!
    sleep 1

    if kill -0 "$api_pid" >/dev/null 2>&1; then
      ACTIVE_API_PORT="$api_port"
      ACTIVE_API_BASE_URL="http://127.0.0.1:${api_port}"
      echo "$api_pid"
      return 0
    fi

    wait "$api_pid" >/dev/null 2>&1 || true
    if [ -n "${PRIMA_PHASE1_VERIFY_PORT:-}" ] || ! grep -q 'EADDRINUSE' "$API_BOOT_LOG"; then
      return 1
    fi
  done

  return 1
}

check_seed_rows() {
  bun -e "
    import { Database } from 'bun:sqlite';
    import { resolve } from 'node:path';
    const db = new Database(resolve('${DB_PATH}'));
    const accounts = db.query('SELECT COUNT(*) AS count FROM accounts').get();
    const agents = db.query('SELECT COUNT(*) AS count FROM agents').get();
    const cycle = db
      .query(\"SELECT account_id, wallet_address, keeperhub_wallet_address, status, active FROM agents WHERE handle = ?\")
      .get('prima-cycle');
    if (!accounts || accounts.count !== 2) process.exit(1);
    if (!agents || agents.count !== 1) process.exit(1);
    if (!cycle || cycle.account_id !== 'eth-momentum') process.exit(1);
    if (cycle.wallet_address === cycle.keeperhub_wallet_address) process.exit(1);
    if (cycle.status !== 'paused') process.exit(1);
    if (cycle.active !== 0) process.exit(1);
  "
}

check_api_boot() {
  local api_pid
  api_pid="$(start_api_server)" || return 1
  sleep 3

  if ! kill -0 "$api_pid" >/dev/null 2>&1; then
    wait "$api_pid" >/dev/null 2>&1 || true
    return 1
  fi

  if ! curl -fsS "${ACTIVE_API_BASE_URL}/healthz" | jq -e '.ok == true and .service == "prima-api"' >/dev/null 2>&1; then
    stop_pid "$api_pid"
    return 1
  fi

  stop_pid "$api_pid"
}

check_agent_boot() {
  rm -f "$AGENT_BOOT_LOG"
  local api_pid
  api_pid="$(start_api_server)" || return 1
  sleep 3

  if ! kill -0 "$api_pid" >/dev/null 2>&1; then
    wait "$api_pid" >/dev/null 2>&1 || true
    return 1
  fi

  AGENT_HANDLE="prima-cycle" \
  AGENT_TICK_MS=60000 \
  PRIMA_API_BASE_URL="$ACTIVE_API_BASE_URL" \
  bun run apps/agent-cycle/src/index.ts >"$AGENT_BOOT_LOG" 2>&1 &
  local agent_pid=$!
  sleep 8

  if ! kill -0 "$agent_pid" >/dev/null 2>&1; then
    wait "$agent_pid" >/dev/null 2>&1 || true
    stop_pid "$api_pid"
    return 1
  fi

  if ! grep -q '\[agent-cycle\] booted prima-cycle using prompts/cycle.md' "$AGENT_BOOT_LOG"; then
    stop_pid "$agent_pid"
    stop_pid "$api_pid"
    return 1
  fi

  if ! grep -q 'waiting for activation' "$AGENT_BOOT_LOG"; then
    stop_pid "$agent_pid"
    stop_pid "$api_pid"
    return 1
  fi

  stop_pid "$agent_pid"
  stop_pid "$api_pid"
}

check_hold_row() {
  bun -e "
    import { Database } from 'bun:sqlite';
    import { resolve } from 'node:path';
    const db = new Database(resolve('${DB_PATH}'));
    const result = db.query(\"SELECT COUNT(*) AS count FROM audit_rows WHERE outcome = 'hold'\").get();
    if (!result || result.count < 1) process.exit(1);
  "
}

check_risk_blocked_rows() {
  bun -e "
    import { Database } from 'bun:sqlite';
    import { resolve } from 'node:path';
    const db = new Database(resolve('${DB_PATH}'));
    const blocked = db.query(\"SELECT COUNT(*) AS count FROM audit_rows WHERE outcome = 'risk_blocked'\").get();
    const reasons = db.query(\`
      SELECT COUNT(DISTINCT json_extract(payload, '$.payload.reason')) AS count
      FROM events
      WHERE type = 'risk_blocked'
        AND json_extract(payload, '$.payload.reason') IS NOT NULL
    \`).get();
    if (!blocked || blocked.count < 3) process.exit(1);
    if (!reasons || reasons.count < 3) process.exit(1);
  "
}

check_settled_execution() {
  bun -e "
    import { Database } from 'bun:sqlite';
    import { resolve } from 'node:path';
    const db = new Database(resolve('${DB_PATH}'));
    const result = db.query(\`
      SELECT COUNT(*) AS count
      FROM executions
      WHERE status IN ('success', 'completed')
        AND tx_hash LIKE '0x%'
    \`).get();
    if (!result || result.count < 1) process.exit(1);
  "
}

check_settled_audit_join() {
  bun -e "
    import { Database } from 'bun:sqlite';
    import { resolve } from 'node:path';
    const db = new Database(resolve('${DB_PATH}'));
    const result = db.query(\`
      SELECT COUNT(*) AS count
      FROM audit_rows ar
      JOIN executions ex ON ex.run_id = ar.execution_run_id
      WHERE ar.outcome = 'settled'
        AND ar.decision_id IS NOT NULL
        AND ar.quote_id IS NOT NULL
        AND ar.trade_id IS NOT NULL
        AND ex.tx_hash LIKE '0x%'
    \`).get();
    if (!result || result.count < 1) process.exit(1);
  "
}

mkdir -p "$LOG_DIR"

echo "==========================================="
echo "Phase 1 verify — mode: $MODE"
echo "==========================================="

check "phase 1 files exist" \
  'test -f apps/agent-cycle/src/index.ts && test -f apps/api/src/seed.ts && test -f scripts/verify-phase-1.sh && test -f .planning/phases/01-single-agent-end-to-end/01-VALIDATION.md'
check "agent-cycle entrypoint references prompts/cycle.md + AgentRuntime" \
  'grep -q "prompts/cycle.md" apps/agent-cycle/src/index.ts && grep -q "AgentRuntime" apps/agent-cycle/src/index.ts'
check "seed routine references prima-cycle + eth-momentum" \
  'grep -q "prima-cycle" apps/api/src/seed.ts && grep -q "eth-momentum" apps/api/src/seed.ts'
check "bun --filter '*' typecheck" 'bun --filter "*" typecheck'
check "phase 1 seed script runs" 'bun run apps/api/src/seed.ts'
run_named "phase 1 seed rows are present and distinct" check_seed_rows

if [ "$MODE" = "quick" ]; then
  if [ "$FAIL" -eq 1 ]; then
    echo "==========================================="
    echo "QUICK VERIFY FAILED"
    echo "==========================================="
    exit 1
  fi
  echo "==========================================="
  echo "QUICK VERIFY PASSED"
  echo "==========================================="
  exit 0
fi

if [ "$MODE" != "full" ]; then
  echo "Unknown mode: $MODE (use 'quick' or 'full')"
  exit 2
fi

check "phase 0 full verify" 'bash scripts/verify-phase-0.sh full'
check "compute sponsor proof" \
  "test -f ${LOG_DIR}/compute-ready.log && jq -e '.computeReady == true and (.providerAddress | startswith(\"0x\")) and (.chatId | type == \"string\" and length > 0) and .teeVerified == true' ${LOG_DIR}/compute-ready.log"
check "storage sponsor proof" \
  "test -f ${LOG_DIR}/storage-ready.log && jq -e '.storageReady == true and (.rootHash | startswith(\"0x\")) and (.txHash | startswith(\"0x\")) and (.keyPath | type == \"string\" and length > 0)' ${LOG_DIR}/storage-ready.log"
check "keeperhub sponsor proof" \
  "test -f ${LOG_DIR}/keeperhub-ready.log && jq -e '(.workflowId | type == \"string\" and length > 0) and (.triggered.runId | type == \"string\" and length > 0) and (.terminal.status == \"success\" or .terminal.status == \"completed\") and .terminal_marker == \"terminal_status=success\"' ${LOG_DIR}/keeperhub-ready.log"
run_named "api boots and serves /healthz" check_api_boot
run_named "agent-cycle boots from config and waits for activation" check_agent_boot
run_named "manual HOLD evidence present" check_hold_row
run_named "manual risk-blocked evidence present" check_risk_blocked_rows
run_named "manual settled execution evidence present" check_settled_execution
run_named "manual settled audit join evidence present" check_settled_audit_join

echo "==========================================="
if [ "$FAIL" -eq 1 ]; then
  echo "FULL VERIFY FAILED"
  echo "==========================================="
  exit 1
fi
echo "FULL VERIFY PASSED"
echo "==========================================="

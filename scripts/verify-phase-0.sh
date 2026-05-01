#!/usr/bin/env bash
# Phase 0 verification — quick or full mode.
# Source: .planning/phases/00-scaffold-sponsor-spikes/00-VALIDATION.md
#
# Usage:
#   bash scripts/verify-phase-0.sh quick   # ~5s — structure + typecheck
#   bash scripts/verify-phase-0.sh full    # ~30s — structure + typecheck + spike logs + balances

set -euo pipefail

MODE="${1:-quick}"
FAIL=0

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

echo "==========================================="
echo "Phase 0 verify — mode: $MODE"
echo "==========================================="

# Quick checks (always run)
check "workspace dirs (apps + packages)" \
  '[ -d apps/api ] && [ -d apps/agent-cycle ] && [ -d apps/agent-scalper ] && [ -d packages/shared ] && [ -d packages/adapters ] && [ -d packages/agent-runtime ] && [ -d packages/learning-bus ]'
check "tsconfig.base.json present" 'test -f tsconfig.base.json'
check "package.json + workspaces config" 'grep -q "\"workspaces\":" package.json'
check "bun.lock committed" 'test -f bun.lockb || test -f bun.lock'
check ".env.example documents env vars" 'grep -q "OG_RPC_URL" .env.example && grep -q "KH_API_KEY" .env.example'
check "FEEDBACK.md exists" 'test -f FEEDBACK.md'
check "FEEDBACK.md has 4 required sections" \
  'grep -q "## SDK Pain Points" FEEDBACK.md && grep -q "## Doc Gaps" FEEDBACK.md && grep -q "## Missing Features" FEEDBACK.md && grep -q "## What Worked Well" FEEDBACK.md'
check "tools/axl/README.md placeholder exists" 'test -f tools/axl/README.md'
check "bun --filter '*' typecheck" 'bun --filter "*" typecheck'

if [ "$MODE" = "quick" ]; then
  if [ "$FAIL" -eq 1 ]; then
    echo "==========================================="; echo "QUICK VERIFY FAILED"; echo "==========================================="
    exit 1
  fi
  echo "==========================================="; echo "QUICK VERIFY PASSED"; echo "==========================================="
  exit 0
fi

if [ "$MODE" != "full" ]; then
  echo "Unknown mode: $MODE (use 'quick' or 'full')"
  exit 2
fi

# Full mode adds spike + balance checks
if [ -f logs/spike-compute.log ]; then
  check "spike-compute: tee_verified=true" 'grep -q "\[OK\] tee_verified: true" logs/spike-compute.log'
else
  info "logs/spike-compute.log absent — run 'bun run spike:compute' first (or sidecar fallback if Bun-incompatible)"
fi

if [ -f logs/spike-storage.log ]; then
  count=$(grep -c "\[OK\]" logs/spike-storage.log || true)
  if [ "$count" -ge 4 ]; then
    green "spike-storage: $count [OK] markers (>=4)"
  else
    red "spike-storage: only $count [OK] markers (need >=4)"
  fi
else
  info "logs/spike-storage.log absent — run 'bun run spike:storage' first"
fi

check "og-sidecar scaffold committed" 'test -d apps/og-sidecar && grep -q "9101" apps/og-sidecar/src/index.ts'

if [ -f logs/spike-keeperhub.log ]; then
  check "spike-keeperhub: workflow_created" 'grep -q "workflow_created:" logs/spike-keeperhub.log'
  if grep -q "tx_hash: 0x" logs/spike-keeperhub.log; then
    green "spike-keeperhub: tx_hash returned"
  else
    info "spike-keeperhub: no tx_hash (paused workflow may not trigger; non-blocking)"
  fi
else
  info "logs/spike-keeperhub.log absent — run 'bun run spike:keeperhub' first"
fi

if [ -f config/agents.json ]; then
  check "agents.json: prima-cycle wallet 0x" 'jq -e ".[\"prima-cycle\"].walletAddress | startswith(\"0x\")" config/agents.json'
  check "agents.json: prima-scalper wallet 0x" 'jq -e ".[\"prima-scalper\"].walletAddress | startswith(\"0x\")" config/agents.json'
  check "agents.json: prima-cycle workflows" 'jq -e ".[\"prima-cycle\"].tradeWorkflowId != null and .[\"prima-cycle\"].reflectWorkflowId != null" config/agents.json'
  check "agents.json: prima-scalper workflows" 'jq -e ".[\"prima-scalper\"].tradeWorkflowId != null and .[\"prima-scalper\"].reflectWorkflowId != null" config/agents.json'
  check "agents.json: distinct wallets (Pitfall E)" 'jq -e ".[\"prima-cycle\"].walletAddress != .[\"prima-scalper\"].walletAddress" config/agents.json'
else
  red "config/agents.json absent — run 'bun run scripts/provision-agents.ts' first"
fi

if [ -f config/agents.json ]; then
  if bun run scripts/check-balances.ts 2>&1 | tee /tmp/check-balances.out; then
    green "check-balances exit 0"
  else
    red "check-balances exit non-zero — see README.md for funding instructions"
  fi
fi

echo "==========================================="
if [ "$FAIL" -eq 1 ]; then
  echo "FULL VERIFY FAILED"; echo "==========================================="
  exit 1
fi
echo "FULL VERIFY PASSED"; echo "==========================================="

---
phase: 1
slug: single-agent-end-to-end
status: draft
nyquist_compliant: false
created: 2026-05-02
---

# Phase 1 — Validation Strategy

> Per-phase validation contract for the first real sponsor-backed trading loop.

## Test Infrastructure

| Property | Value |
|----------|-------|
| Framework | Shell smoke checks + manual onchain verification |
| Quick run command | `bash scripts/verify-phase-1.sh quick` |
| Full suite command | `bash scripts/verify-phase-1.sh full` |
| Runtime | API process + `prima-cycle` process |

## Sampling Rate

- After every task commit: `bash scripts/verify-phase-1.sh quick`
- After every execution wave: `bash scripts/verify-phase-1.sh full`
- Before Phase 1 sign-off: full suite must prove one HOLD, three risk blocks, and one real settled swap

## Phase 0 Preflight

Run these before attempting any real Phase 1 execution:

```bash
bash scripts/verify-phase-0.sh full
bun run scripts/check-balances.ts
```

Required operator confirmations:
- `config/agents.json` still has real workflow IDs for `prima-cycle`
- the wallet used for Phase 1 balance reads is funded with Sepolia ETH and test USDC
- if KeeperHub execution settles against a different address than `walletAddress`, record that explicitly during validation rather than treating the addresses as interchangeable

Required sponsor evidence before the real-swap gate:
- `logs/phase-1/compute-ready.log` proving the compute account/provider sub-account has been initialized and inference can complete for the Phase 1 provider
- `logs/phase-1/storage-ready.log` proving encrypted upload works with the canonical 32-byte key contract
- `logs/phase-1/keeperhub-ready.log` proving the configured `prima-cycle.tradeWorkflowId` can be triggered and polled successfully

Required sponsor evidence contract:
- `logs/phase-1/compute-ready.log` is JSON with:
  - `computeReady: true`
  - `providerAddress` as a `0x...` address
  - `chatId` as the verified inference/chat identifier
  - `teeVerified: true`
- `logs/phase-1/storage-ready.log` is JSON with:
  - `storageReady: true`
  - `rootHash` as a `0x...` storage root
  - `txHash` as a `0x...` upload transaction hash
  - `keyPath` as the uploaded artifact path
- `logs/phase-1/keeperhub-ready.log` is JSON with:
  - `workflowId`
  - `triggered.runId`
  - `terminal.status` equal to `success` or `completed`
  - `terminal_marker` equal to `terminal_status=success`

## Per-Plan Verification Map

| Task ID | Plan | Wave | Requirement | Type | Automated Command | Status |
|---------|------|------|-------------|------|-------------------|--------|
| 1-01-01 | 01-01 | 1 | AGNT-07 / DECN-03 | structure | `test -f prompts/cycle.md && grep -q 'USDC/WETH' prompts/cycle.md` | ⬜ pending |
| 1-01-02 | 01-01 | 1 | RISK-01 / RISK-02 / RISK-03 | structure | `test -f packages/risk-engine/src/index.ts && grep -q 'confidence_too_low' packages/risk-engine/src/index.ts` | ⬜ pending |
| 1-01-03 | 01-01 | 1 | AGNT-08 | typecheck | `bun --filter '*' typecheck` exits 0 after shared schema additions | ⬜ pending |
| 1-02-01 | 01-02 | 1 | AUDT-01 | structure | `grep -q 'audit_rows' apps/api/src/migrate.ts && grep -q 'events' apps/api/src/migrate.ts` | ⬜ pending |
| 1-02-02 | 01-02 | 1 | AGNT-04 | route | `grep -q 'activate' apps/api/src/routes/agents.ts && grep -q 'pause' apps/api/src/routes/agents.ts` | ⬜ pending |
| 1-03-01 | 01-03 | 2 | DECN-06 | structure | `test -f packages/adapters/src/token-bucket.ts` | ⬜ pending |
| 1-03-02 | 01-03 | 2 | DECN-02 / DECN-04 / DECN-05 | structure | `grep -q 'processResponse' packages/adapters/src/og-compute.ts && grep -q 'OG_USE_SIDECAR' packages/adapters/src/og-storage.ts && grep -q 'OG_STORAGE_ENCRYPTION_KEY' packages/adapters/src/og-storage.ts` | ⬜ pending |
| 1-03-03 | 01-03 | 2 | DECN-02 / DECN-05 | sponsor-proof | `test -f logs/phase-1/compute-ready.log && jq -e '.computeReady == true and (.providerAddress | startswith("0x")) and (.chatId | type == "string" and length > 0) and .teeVerified == true' logs/phase-1/compute-ready.log && test -f logs/phase-1/storage-ready.log && jq -e '.storageReady == true and (.rootHash | startswith("0x")) and (.txHash | startswith("0x")) and (.keyPath | type == "string" and length > 0)' logs/phase-1/storage-ready.log` | ⬜ pending |
| 1-04-01 | 01-04 | 2 | EXEC-01 | structure | `test -f packages/adapters/src/uniswap.ts && grep -q 'pool_usdc_weth_005' packages/adapters/src/uniswap.ts` | ⬜ pending |
| 1-04-02 | 01-04 | 2 | EXEC-03 / EXEC-04 | structure | `test -f packages/adapters/src/keeper-hub.ts && grep -q 'txHash' packages/adapters/src/keeper-hub.ts` | ⬜ pending |
| 1-04-03 | 01-04 | 2 | EXEC-03 / EXEC-04 | sponsor-proof | `test -f logs/phase-1/keeperhub-ready.log && jq -e '(.workflowId | type == "string" and length > 0) and (.triggered.runId | type == "string" and length > 0) and (.terminal.status == "success" or .terminal.status == "completed") and .terminal_marker == "terminal_status=success"' logs/phase-1/keeperhub-ready.log` | ⬜ pending |
| 1-05-01 | 01-05 | 3 | AGNT-03 / AGNT-05 | structure | `grep -q 'RiskChecking' packages/agent-runtime/src/fsm.ts && grep -q 'Broadcasting' packages/agent-runtime/src/fsm.ts` | ⬜ pending |
| 1-05-02 | 01-05 | 3 | AGNT-06 / DECN-01 / RISK-03 | structure | `grep -q 'recordHold' packages/agent-runtime/src/index.ts && grep -q 'recordRiskBlocked' packages/agent-runtime/src/index.ts` | ⬜ pending |
| 1-06-01 | 01-06 | 3 | EXEC-05 / AUDT-03 | structure | `grep -q 'persistTradeRecord' packages/agent-runtime/src/index.ts` | ⬜ pending |
| 1-06-02 | 01-06 | 3 | AUDT-01 | structure | `test -f apps/api/src/routes/trades.ts && grep -q 'audit_rows' apps/api/src/internal-events.ts` | ⬜ pending |
| 1-07-01 | 01-07 | 4 | AGNT-01 / AGNT-07 | boot | `grep -q 'prompts/cycle.md' apps/agent-cycle/src/index.ts && grep -q 'AgentRuntime' apps/agent-cycle/src/index.ts` | ⬜ pending |
| 1-07-02 | 01-07 | 4 | ACCT-01 / ACCT-02 / ACCT-04 | structure | `test -f apps/api/src/seed.ts && grep -q 'prima-cycle' apps/api/src/seed.ts && grep -q 'eth-momentum' apps/api/src/seed.ts` | ⬜ pending |
| 1-07-03 | 01-07 | 4 | Phase gate | structure | `test -f scripts/verify-phase-1.sh && grep -q 'quick' scripts/verify-phase-1.sh && grep -q 'full' scripts/verify-phase-1.sh` | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

## Required Manual Proofs

1. **Real settled trade**
Run one real Sepolia `USDC/WETH` trade through `prima-cycle`.

Required evidence:
- decision persisted
- quote persisted
- KeeperHub run created
- tx hash recorded
- trade blob uploaded to 0G Storage
- one `audit_rows` row ties them together

2. **HOLD path**
Force a low-confidence or neutral market condition and confirm:
- no KeeperHub execution is triggered
- one `audit_rows.outcome='hold'` row exists

3. **Risk-block path**
Validate at least these three rejections:
- malformed signal
- confidence_too_low
- trade_too_large

Each must produce an auditable blocked result.

## Open Assumptions To Confirm During Execution

- KeeperHub workflow IDs in `config/agents.json` are still valid after the latest pull
- the address that actually receives and holds assets for the Phase 1 demo is the same one the API reads for balance checks; if not, Phase 1 execution must persist both addresses distinctly
- sidecar fallback is only enabled if Bun-direct 0G integration regresses
- `bash scripts/verify-phase-0.sh full` alone is not treated as sufficient sponsor-readiness proof if spike evidence is missing or stale
- sponsor evidence files under `logs/phase-1/` are the machine-checkable contract for compute, storage, and KeeperHub readiness

## Core Commands

```bash
bash scripts/verify-phase-1.sh quick
bash scripts/verify-phase-1.sh full
```

## Minimum Full-Suite Assertions

- `bun --filter '*' typecheck` exits 0
- `bash scripts/verify-phase-0.sh full` exits 0 before the real-swap gate
- `logs/phase-1/compute-ready.log` exists and satisfies the JSON proof contract for `computeReady`, `providerAddress`, `chatId`, and `teeVerified`
- `logs/phase-1/storage-ready.log` exists and satisfies the JSON proof contract for `storageReady`, `rootHash`, `txHash`, and `keyPath`
- `logs/phase-1/keeperhub-ready.log` exists and satisfies the JSON proof contract for `workflowId`, `triggered.runId`, `terminal.status`, and `terminal_marker`
- API migration completes
- `apps/api` boots and serves `/healthz`
- `apps/agent-cycle` boots without config/prompt errors and waits for activation
- one HOLD row exists in SQLite
- three `risk_blocked` rows exist with distinct reasons in event payloads
- one settled execution has a tx hash
- one audit row joins decision, quote, execution, trade, and tx references

## Validation Sign-Off

- [ ] All plan tasks have an automated verification hook or an explicit manual gate
- [ ] `scripts/verify-phase-1.sh` exists with `quick` and `full` modes
- [ ] HOLD, risk-blocked, and settled-trade flows are all manually demonstrated
- [ ] No hidden dependency on Phase 2 LearningBus or Phase 3 reflection logic
- [ ] Phase 0 preflight is rerun before the real Sepolia swap attempt
- [ ] Sponsor readiness is evidenced directly, not inferred only from the Phase 0 verifier
- [ ] `nyquist_compliant: true` set only after the real-swap checkpoint passes

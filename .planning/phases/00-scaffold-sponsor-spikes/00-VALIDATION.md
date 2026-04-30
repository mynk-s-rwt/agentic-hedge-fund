---
phase: 0
slug: scaffold-sponsor-spikes
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-04-30
---

# Phase 0 — Validation Strategy

> Per-phase validation contract. Per project convention, validation uses shell-command smoke checks (not automated test suites).

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Shell smoke checks (no test framework — see project convention in CLAUDE.md / global preferences) |
| **Config file** | None — `scripts/verify-phase-0.sh` is the entry point |
| **Quick run command** | `bash scripts/verify-phase-0.sh quick` |
| **Full suite command** | `bash scripts/verify-phase-0.sh full` |
| **Estimated runtime** | ~30 seconds (full); ~5 seconds (quick) |

---

## Sampling Rate

- **After every task commit:** `bash scripts/verify-phase-0.sh quick` (typecheck + file presence)
- **After every plan wave:** `bash scripts/verify-phase-0.sh full` (typecheck + spike script execution + balance check)
- **Before `/gsd:verify-work`:** Full suite must exit 0
- **Max feedback latency:** 30 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Type | Automated Command | Status |
|---------|------|------|-------------|------|-------------------|--------|
| 0-01-01 | 01-monorepo | 1 | EXEC-06 (precursor) | typecheck | `bun --filter '*' typecheck` exits 0 | ⬜ pending |
| 0-01-02 | 01-monorepo | 1 | EXEC-06 (precursor) | structure | `test -f apps/api/package.json && test -d packages/shared` | ⬜ pending |
| 0-01-03 | 01-monorepo | 1 | EXEC-06 (precursor) | structure | `test -f tsconfig.base.json` | ⬜ pending |
| 0-02-01 | 02-spikes-0g | 2 | EXEC-06 (precursor) | smoke | `bun run spike:compute && grep -q '\[OK\] tee_verified: true' logs/spike-compute.log` | ⬜ pending |
| 0-02-02 | 02-spikes-0g | 2 | EXEC-06 (precursor) | smoke | `bun run spike:storage && grep -c '\[OK\]' logs/spike-storage.log` returns 4 | ⬜ pending |
| 0-02-03 | 02-spikes-0g | 2 | EXEC-06 (precursor) | fallback | If spike fails: `test -d apps/og-sidecar && grep -q '9101' apps/og-sidecar/src/index.ts` | ⬜ pending |
| 0-03-01 | 03-spike-keeperhub | 2 | EXEC-06 | smoke | `bun run spike:keeperhub && grep -q 'workflow_created:' logs/spike-keeperhub.log` | ⬜ pending |
| 0-03-02 | 03-spike-keeperhub | 2 | EXEC-06 | smoke | `grep -q 'tx_hash: 0x' logs/spike-keeperhub.log` | ⬜ pending |
| 0-04-01 | 04-keeperhub-provisioning | 3 | ACCT-03, EXEC-06 | structure | `jq -e '.[\"prima-cycle\"].walletAddress \| startswith(\"0x\")' config/agents.json` | ⬜ pending |
| 0-04-02 | 04-keeperhub-provisioning | 3 | ACCT-03, EXEC-06 | structure | `jq -e '.[\"prima-scalper\"].walletAddress \| startswith(\"0x\")' config/agents.json` | ⬜ pending |
| 0-04-03 | 04-keeperhub-provisioning | 3 | EXEC-06 | structure | `jq -e '.[\"prima-cycle\"].tradeWorkflowId != null and .[\"prima-cycle\"].reflectWorkflowId != null' config/agents.json` | ⬜ pending |
| 0-04-04 | 04-keeperhub-provisioning | 3 | EXEC-06 | structure | `jq -e '.[\"prima-scalper\"].tradeWorkflowId != null and .[\"prima-scalper\"].reflectWorkflowId != null' config/agents.json` | ⬜ pending |
| 0-04-05 | 04-keeperhub-provisioning | 3 | ACCT-03 | structure | `jq -e '.[\"prima-cycle\"].walletAddress != .[\"prima-scalper\"].walletAddress' config/agents.json` (distinct wallets) | ⬜ pending |
| 0-05-01 | 05-fund-wallets | 4 | ACCT-03 | rpc | `bun run scripts/check-balances.ts` shows non-zero ETH on both wallets | ⬜ pending |
| 0-05-02 | 05-fund-wallets | 4 | ACCT-03 | rpc | `bun run scripts/check-balances.ts` shows non-zero USDC on both wallets | ⬜ pending |
| 0-06-01 | 06-feedback-md | 1 | (track) | structure | `test -f FEEDBACK.md` | ⬜ pending |
| 0-06-02 | 06-feedback-md | 1 | (track) | structure | `grep -q '## SDK Pain Points' FEEDBACK.md && grep -q '## Doc Gaps' FEEDBACK.md && grep -q '## Missing Features' FEEDBACK.md && grep -q '## What Worked Well' FEEDBACK.md` | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

No test framework setup needed — validation is shell-script based per project preference.

- [ ] `scripts/verify-phase-0.sh` exists with `quick` and `full` modes
- [ ] `scripts/check-balances.ts` exists (viem-based balance reader)
- [ ] `logs/.gitkeep` ensures the logs directory survives commits

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Bun + 0G SDK Bun-vs-Node decision | EXEC-06 | One-time gate; outcome determines runtime fork for `agent-runtime` | Run `bun run spike:compute` and `bun run spike:storage`. If both return `[OK]` markers under Bun: agent-runtime ships on Bun. If either fails: build `apps/og-sidecar/` Node service on `localhost:9101` and document in CLAUDE.md / FEEDBACK.md. |
| KeeperHub auth header format verification | EXEC-06 | First-call verification; SDK docs are 403-gated | First REST call: try `Authorization: Bearer ${KH_API_KEY}`. If 401, retry with `X-API-Key: ${KH_API_KEY}`. Log working format to FEEDBACK.md. |
| Demo-day pool depth check (Sepolia USDC/WETH 0.05% pool) | (demo readiness) | Liquidity is voluntary on testnet | Within 1 hour of any demo: `bun run scripts/check-pool-depth.ts` → expect TVL > $200K USD-equivalent. If lower, post in FEEDBACK.md and consider seeding. |

---

## Validation Sign-Off

- [ ] All tasks have automated verify command or Wave 0 dependency satisfied
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify (this phase has 17 verifications across 16 tasks — exceeds threshold)
- [ ] Wave 0 deliverables (scripts/verify-phase-0.sh, scripts/check-balances.ts) committed
- [ ] No long-running watch-mode commands in verification
- [ ] Feedback latency < 30s for full suite
- [ ] `nyquist_compliant: true` set in frontmatter once all checks pass

**Approval:** pending

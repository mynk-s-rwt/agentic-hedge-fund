---
phase: 01-single-agent-end-to-end
plan: "05"
subsystem: runtime-orchestration
tags: [agent-runtime, fsm, monitor, risk, internal-events]
dependency_graph:
  requires:
    - phase: "01-single-agent-end-to-end/01-01"
      provides: "Shared decision, market snapshot, and internal event schemas"
    - phase: "01-single-agent-end-to-end/01-03"
      provides: "0G adapter surfaces and rate-limited signal path"
    - phase: "01-single-agent-end-to-end/01-04"
      provides: "Real execution adapter contracts for price monitoring and future execution"
  provides:
    - phase1-runtime-fsm
    - api-internal-event-client
    - pre-execution-tick-loop
  affects:
    - "01-06 (settlement and audit persistence now has runtime entry points to extend)"
    - "01-07 (agent-cycle app can now wire a real runtime instance)"
tech_stack:
  added:
    - "viem-based wallet balance reads in runtime monitor"
    - "HTTP internal-event client for apps/api"
  patterns:
    - "Single-threaded busy-guard tick orchestration"
    - "Strict FSM transitions with reset-to-monitoring between ticks"
    - "One signal event per tick, with HOLD encoded in payload instead of duplicate events"
key_files:
  created:
    - packages/agent-runtime/src/types.ts
    - packages/agent-runtime/src/fsm.ts
    - packages/agent-runtime/src/api-client.ts
  modified:
    - packages/agent-runtime/package.json
    - packages/agent-runtime/src/index.ts
decisions:
  - "The runtime reads WETH and USDC token balances from the agent wallet because the risk gate reasons about tradeable balances, not raw gas ETH."
  - "A successful pre-execution tick stops at `Quoting` for Phase 1 Wave 3 and resets to `Monitoring` after returning the ready-for-execution result."
  - "HOLD is represented by a single `signal_received` event carrying `outcome: hold`, avoiding duplicate events for the same tick."
  - "TEE verification remains asynchronous and posts a later `tee_verified` event only on success."
requirements_completed:
  - AGNT-01
  - AGNT-03
  - AGNT-05
  - AGNT-06
  - DECN-01
  - RISK-01
  - RISK-02
  - RISK-03
metrics:
  duration: "19m"
  completed: "2026-05-02"
  tasks_completed: 2
  tasks_total: 2
  files_created: 3
  files_modified: 2
---

# Phase 01 Plan 05 Summary

**Phase 1 now has a typed single-agent runtime skeleton with a strict FSM, real monitor/signal/risk flow, and API event emission for HOLD and risk-blocked outcomes.**

## Results

### Delivered runtime layer

- `packages/agent-runtime/src/types.ts` defines the Phase 1 runtime dependency contract, lifecycle states, and typed HOLD / risk-blocked / ready-for-execution results.
- `packages/agent-runtime/src/fsm.ts` defines the explicit lifecycle states (`Idle`, `Monitoring`, `Signaling`, `RiskChecking`, `Quoting`, `Executing`, `Settled`, `Broadcasting`, `Paused`) with legal transition guards and internal-event builders.
- `packages/agent-runtime/src/api-client.ts` adds the HTTP client used by the runtime to POST internal events into `apps/api`.
- `packages/agent-runtime/src/index.ts` now implements `AgentRuntime` with a busy guard, price/balance monitoring, snapshot hashing, 0G signal orchestration, async TEE event posting, risk checks, and typed early exits for HOLD and risk-blocked ticks.

### Verification

- `bun --filter @prima/agent-runtime typecheck` passed after the initial implementation and again after the WETH balance correction.
- `bun --filter '*' typecheck` passed across all workspaces before closeout.
- GSD structure checks passed for:
  - `packages/agent-runtime/src/fsm.ts` containing `RiskChecking` and `Settled`
  - `packages/agent-runtime/src/index.ts` containing `busy` and `recordHold`

## Task Commits

Each task landed in its own implementation commit, with one targeted fix before closeout:

1. **Task 1: Add runtime types and FSM module** - `239eab4` (`feat(agent-runtime)`)
2. **Task 2: Add apps/api event client and runtime skeleton** - `d4fa87f` (`feat(agent-runtime)`)
3. **Runtime correction: use WETH balance in monitor snapshot** - `2416c9b` (`fix(agent-runtime)`)

## Files Created/Modified

- `packages/agent-runtime/src/types.ts` - Runtime dependency and result contracts
- `packages/agent-runtime/src/fsm.ts` - Strict Phase 1 lifecycle machine and event helpers
- `packages/agent-runtime/src/api-client.ts` - Internal event POST client
- `packages/agent-runtime/package.json` - Runtime package dependencies now include `@prima/risk-engine` and `viem`
- `packages/agent-runtime/src/index.ts` - Busy-guard runtime skeleton with monitor, signal, risk gate, and durable early exits

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Monitor initially read native ETH instead of WETH**
- **Found during:** Post-implementation review before plan closeout
- **Issue:** The risk gate consumes tradeable balances for the USDC/WETH pair, but the initial runtime monitor used `getBalance()` for native ETH, which would understate or misstate sell capacity.
- **Fix:** Switched the runtime monitor to read `balanceOf()` from the WETH contract and keep USDC/WETH balances aligned with the pair being traded.
- **Files modified:** `packages/agent-runtime/src/index.ts`
- **Verification:** `bun --filter @prima/agent-runtime typecheck` and `bun --filter '*' typecheck`
- **Committed in:** `2416c9b`

## Issues Encountered

- The runtime package needed a fresh workspace install after adding the `@prima/risk-engine` dependency edge so TypeScript could resolve the new cross-package import cleanly.
- Strict `noUncheckedIndexedAccess` required RSI computation to guard price-history indexing explicitly.

## Next Phase Readiness

- `01-06` can now extend the runtime at the `Quoting` stage instead of inventing a second orchestration path.
- `01-07` can wire a real `AgentRuntime` instance into `apps/agent-cycle` once settlement persistence is finished.
- The API event pipeline is already in place for monitor, signal, risk, and TEE-verification events.

## Self-Check: PASSED

- Summary artifact added for native GSD completion
- Task commits `239eab4`, `d4fa87f`, and `2416c9b` exist in git history
- `packages/agent-runtime/src/fsm.ts` exists on disk
- `packages/agent-runtime/src/api-client.ts` exists on disk
- `packages/agent-runtime/src/index.ts` contains the busy guard and HOLD/risk-blocked early-return path

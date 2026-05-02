# Roadmap: Prima

**Created:** 2026-04-30
**Granularity:** standard
**Total Phases:** 7 (Phase 0 through Phase 6)
**v1 Coverage:** 53/53 requirements ✓
**UI Position:** LAST (Phase 6) — explicit user requirement

## Phases

- [x] **Phase 0: Scaffold + Sponsor Spikes** — De-risk Bun/0G compatibility, prove every sponsor adapter in isolation, pre-create per-agent KeeperHub workflows
- [ ] **Phase 1: Single Agent End-to-End** — implementation complete; manual sponsor-backed validation still required before sign-off
- [ ] **Phase 2: Second Agent + Cross-Agent Learning (InMemoryBus)** — `prima-scalper` runs in parallel, peer learnings flow over LearningBus interface, trust scoring active
- [ ] **Phase 3: Self-Reflection Loop** — Hourly reflection mutates strategy params via constrained schema, history appended to 0G Storage
- [ ] **Phase 4: AXL Integration (LearningBus Swap)** — Real Gensyn AXL daemons replace InMemoryBus with zero agent-runtime code change
- [ ] **Phase 5: Audit API + Failure Flows** — `GET /trades/:id/audit` returns 8-section provenance; HOLD + 5+ failure flows produce identical audit fidelity
- [ ] **Phase 6: UI Dashboard** — Vite+React+Privy dashboard reads HTTP+WS from API, audit modal with verify links to 0G/Etherscan/KeeperHub

## Phase Details

### Phase 0: Scaffold + Sponsor Spikes

**Goal**: Prove the runtime + sponsor SDK compatibility story works under Bun, and pre-create the KeeperHub workflows + Turnkey wallets so demo-day "Activate Agent" is unpause-only.

**Depends on**: Nothing (first phase)

**Requirements**: ACCT-03, EXEC-06

**Success Criteria** (what must be TRUE):
1. Bun monorepo skeleton (`apps/api`, `apps/agent-cycle`, `apps/agent-scalper`, `packages/{shared,adapters,agent-runtime,learning-bus}`) compiles and runs under Bun 1.3.12.
2. A throwaway smoke script under Bun successfully (a) makes one 0G Compute inference call with TEE attestation verified via `processResponse(chatID)`, (b) writes one 0G Storage file + reads it back via Merkle root, (c) sets/gets one 0G KV value — OR the Node sidecar fallback for `agent-runtime` is committed and working with Hono staying on Bun.
3. Two per-agent KeeperHub workflows (`wf-trade-prima-cycle`, `wf-trade-prima-scalper`) plus reflection workflows (`wf-reflect-prima-cycle`, `wf-reflect-prima-scalper`) are created via REST API; their workflow IDs and Turnkey wallet addresses are persisted in `config/agents.json`.
4. Both Turnkey-secured agent wallets are funded with Sepolia ETH (gas) and test USDC (capital) on Sepolia testnet; balances readable via viem RPC call.
5. `FEEDBACK.md` exists at repo root with the KeeperHub bounty submission template populated and ready to receive incremental notes.

**Plans**: 8 plans across 6 waves
- [x] 00-01-PLAN.md — Bun monorepo skeleton + workspaces + tsconfig + Sepolia contracts + Zod agents schema (Wave 1, EXEC-06)
- [x] 00-02-PLAN.md — 0G Compute + Storage spikes under Bun + og-sidecar Node fallback scaffold (Wave 2, EXEC-06)
- [x] 00-03-PLAN.md — KeeperHub REST spike with auth-header negotiation + workflow create/trigger smoke (Wave 2, EXEC-06)
- [x] 00-04-PLAN.md — Per-agent KeeperHub workflow + Turnkey wallet provisioning, writes config/agents.json (Wave 3, ACCT-03 + EXEC-06)
- [x] 00-05-PLAN.md — viem balance reader + verify-phase-0.sh + manual wallet funding checkpoint (Wave 4, ACCT-03)
- [x] 00-07-PLAN.md — Fix walletId removal + POST /api/workflows/create + EOA wallet generation (Wave 5, gap closure)
- [x] 00-08-PLAN.md — Complete 00-05 checkpoint — EOA wallets funded, balance check passed (Wave 6, gap closure)
- [x] 00-06-PLAN.md — FEEDBACK.md template + tools/axl/README.md placeholder (Wave 1, EXEC-06)

---

### Phase 1: Single Agent End-to-End

**Goal**: One agent (`prima-cycle`) completes a full real-sponsor trade loop end-to-end on Sepolia: monitor market → 0G inference (TEE-verified) → risk gate → Uniswap quote → KeeperHub execute → settle → 0G Storage trade record → SQLite audit row. The single-agent flow is the foundation every later phase extends.

**Depends on**: Phase 0

**Requirements**: ACCT-01, ACCT-02, ACCT-04, ACCT-05, AGNT-01, AGNT-03, AGNT-04, AGNT-05, AGNT-06, AGNT-07, AGNT-08, DECN-01, DECN-02, DECN-03, DECN-04, DECN-05, DECN-06, RISK-01, RISK-02, RISK-03, EXEC-01, EXEC-02, EXEC-03, EXEC-04, EXEC-05, AUDT-01, AUDT-03

**Success Criteria** (what must be TRUE):
1. One real Sepolia USDC/WETH swap settles end-to-end and produces a single SQLite `audit_rows` row with all 8 audit-chain refs populated: `decision_id` (with `chat_id` + `storage_root`), `quote_id`, `execution_run_id` (with `tx_hash`), `trade_id` (with `storage_root`), and the AXL broadcast slot pre-allocated (status `pending`).
2. The agent's FSM observably traverses the full state path on a successful trade — `Idle → Monitoring → Signaling → RiskChecking → Quoting → Executing → Settled` — with each transition persisted to SQLite (`agents.status` + `events` row).
3. A HOLD decision from 0G produces an `audit_rows` row with `outcome='hold'` and the same decision/proof refs as a settled trade (no quote/execution refs) — proving the agent is actively evaluating, not idle (AGNT-06).
4. Risk validator rejects at least three adversarial inputs in dev — malformed signal, sub-threshold confidence, oversized position — each producing a `risk_blocked` audit row with the failing rule named (RISK-02 / RISK-03).
5. The 0G Compute adapter is gated by a token-bucket limiter (≤30 req/min sustained, ≤5 burst, ≤5 concurrent) and a 429 returns the cached previous decision marked `inference_rate_limited` rather than aborting the tick (DECN-06).
6. Re-instantiating from `config/agents.json` produces the same agent identity (handle, wallet address, workflow IDs); the personality system prompt loads from `prompts/cycle.md` and is included in the 0G prompt body (AGNT-07, AGNT-08).

**Plans**: 7 plans across 4 waves
- [x] 01-01-PLAN.md — Shared schemas + RiskEngine + cycle prompt (Wave 1, AGNT-07/08 + DECN-03 + RISK-01/02/03)
- [x] 01-02-PLAN.md — API SQLite schema + internal events + activate/pause routes (Wave 1, AGNT-04 + AUDT-01)
- [x] 01-03-PLAN.md — 0G Compute/Storage adapters + token-bucket limiter (Wave 2, DECN-01/02/04/05/06)
- [x] 01-04-PLAN.md — Uniswap + KeeperHub adapters (Wave 2, EXEC-01/02/03/04/05)
- [x] 01-05-PLAN.md — AgentRuntime FSM + monitor heartbeat + HOLD/risk-block flows (Wave 3, AGNT-01/03/05/06 + DECN-01 + RISK-01/02/03)
- [x] 01-06-PLAN.md — Settlement + trade record + audit-row persistence (Wave 3, EXEC-01/02/03/04/05 + AUDT-01/03)
- [x] 01-07-PLAN.md — app wiring + seed + Phase 1 verification contract (Wave 4, ACCT-01/02/04/05 + AGNT-01/04/06 + DECN-06 + AUDT-01)

---

### Phase 2: Second Agent + Cross-Agent Learning (InMemoryBus)

**Goal**: Stand up `prima-scalper` as a second Bun process and validate divergent decisions on the same pair. Peer learnings flow over the `LearningBus` interface (InMemoryBus impl, with a `LocalBusBridge` HTTP shim through the API for cross-process), influencing the receiver's next decision. Trust scoring updates per-peer per-topic.

**Depends on**: Phase 1

**Requirements**: AGNT-02, LEARN-01, LEARN-02, LEARN-04, LEARN-05, LEARN-06, LEARN-07, LEARN-08, LEARN-10

**Success Criteria** (what must be TRUE):
1. Two Bun agent processes run in parallel with distinct Turnkey-secured trading wallets and distinct AXL identities; on the same market snapshot (same 10s tick), `prima-cycle` and `prima-scalper` reach observably different decisions (e.g., HOLD vs BUY) due to divergent strategy params and prompts.
2. The `LearningBus` interface is finalised (`publish`, `poll/subscribe`, `topology`, `start/stop`) and the `InMemoryBus` implementation passes a manual round-trip: `prima-cycle.publish({topic:'regime.high_vol',...})` → `prima-scalper`'s next `Inbox` tick drains and processes the message.
3. A peer learning observably changes the receiver's next decision: a published `regime.high_vol` from `prima-cycle` enters `prima-scalper`'s next 0G prompt as context and produces a measurable shift in the response (verifiable via decision storage root and reasoning text).
4. `LEARN-10` invariant holds: AXL/InMemoryBus broadcast failure is wrapped in try/catch, queued to the `learnings_sent` outbox in SQLite with status `queued`, and never blocks or aborts a trade — verified by killing the bus mid-tick and confirming the trade still settles.
5. Trust score updates: when `prima-scalper` acts on a `prima-cycle` learning and the resulting trade settles profitably, the per-peer-per-topic integer in `0G KV agent:prima-scalper:peers` increments by +1; loss decrements by -1 (LEARN-08 — simple ±1 attribution per spec).

**Plans**: TBD

---

### Phase 3: Self-Reflection Loop

**Goal**: Each agent runs an hourly self-reflection job that critiques recent trade history + peer learnings via 0G Compute, proposes ONE strategy mutation as a JSON patch validated against a schema-whitelisted mutable_fields surface, applies it to 0G KV, and appends the diff to a strategy history log on 0G Storage. Self-evolution is the differentiator beyond a "signal bot."

**Depends on**: Phase 2

**Requirements**: REFL-01, REFL-02, REFL-03, REFL-04, REFL-05, REFL-06, REFL-07

**Success Criteria** (what must be TRUE):
1. Hourly reflection job (Bun cron) runs per agent, pulls last N trades from 0G Storage and inbound learnings from `learnings_received` archive, calls 0G Compute with the strict reflection prompt, and emits a `reflection_complete` event with a `mutation_diff` payload (REFL-01, REFL-02, REFL-03).
2. Strategy mutation is validated against the strategy schema's `mutable_fields` whitelist with per-field range bounds and per-mutation magnitude cap; an out-of-bound or free-form mutation is rejected with `reason: "out_of_bounds"` logged and zero strategy state changes (REFL-04).
3. A validated mutation observably changes the 0G KV strategy at `agent:{handle}:strategy` between the pre-reflection and post-reflection read; the change is appended as a JSON diff entry to the `strategy_history.log` file on 0G Storage with the new file's Merkle root linked from the agent's reflection feed (REFL-05).
4. Reflection text (the LLM's full critique) is uploaded to 0G Storage as an encrypted file at `agent:{handle}:reflections:{ts}.md`; the Merkle root is persisted to SQLite and visible from the agent's reflection feed (REFL-06).
5. Reflection optionally produces a peer-relevant learning (e.g., `meta.strategy_mutation` or `anti_pattern.over_trading`) that is queued to the broadcaster outbox; verified by tailing `learnings_sent` rows after a reflection run (REFL-07).

**Plans**: TBD

---

### Phase 4: AXL Integration (LearningBus Swap)

**Goal**: Replace `InMemoryBus` with the real `AXLBus` HTTP wrapper around two Gensyn AXL daemons (one per agent, distinct ports 9002 and 9012). The agent runtime code does not change — only the adapter binding. Validates the load-bearing AXL sponsor integration with zero refactor cost.

**Depends on**: Phase 3

**Requirements**: LEARN-03, LEARN-09

**Success Criteria** (what must be TRUE):
1. Two AXL daemons run on the same machine on distinct ports (`9002` for `prima-cycle`, `9012` for `prima-scalper`), each with its own ed25519 key; peer key exchange happens at startup via `node-config.json` and `topology()` resolves both peers (LEARN-09).
2. The same Phase 2 cross-agent learning demo flows over real AXL: `prima-cycle.publish({topic:'regime.high_vol',...})` is routed through `localhost:9002/send` → libp2p mesh → `localhost:9012/recv` → `prima-scalper`'s Inbox loop. The Phase 2 success criterion #3 still holds with `LEARNING_BUS_IMPL=axl` env var flipped.
3. Zero changes to `agent-runtime` code between InMemoryBus and AXLBus — verified by `git diff packages/agent-runtime/` showing no lines changed for the swap, only `apps/agent-*/src/index.ts` adapter wiring updated (LEARN-03).
4. AXL daemon outage simulation (kill the daemon mid-trade) confirms the trade path is unaffected: the Broadcaster queues the learning to the SQLite outbox with status `queued`, and on daemon recovery the outbox drains automatically — same LEARN-10 invariant as Phase 2 but now over real AXL.

**Plans**: TBD

---

### Phase 5: Audit API + Failure Flows

**Goal**: Make the audit-as-join queryable end-to-end. `GET /trades/:id/audit` returns the 8-section provenance JSON in one query. Every failure mode (AI failed, 0G storage failed, quote failed, risk failed, KeeperHub failed, tx failed, AXL broadcast failed) produces an audit row with the same fidelity as a successful trade — no silent failures. The activity feed event stream emits one event per state transition.

**Depends on**: Phase 4

**Requirements**: RISK-04, EXEC-07, AUDT-02, AUDT-04, AUDT-05

**Success Criteria** (what must be TRUE):
1. `GET /trades/:id/audit` returns a JSON document with all 8 sections populated from a single SQLite join: Market Context → AI Decision (with `chat_id`, `storage_root`, `tee_verified`) → 0G Proof → Risk Checks (array with rule names) → Quote → Execution (with `run_id`, `tx_hash`, `gas_used`, `retry_count`) → Settlement (positions + P&L) → Broadcast (with AXL event ID + status) (AUDT-02).
2. At least 5 distinct failure-stage flows are demonstrably recorded with `audit_rows.outcome` correctly marking the failed stage (`tee_failed`, `risk_blocked`, `quote_failed`, `execution_failed`, `storage_pending`, `broadcast_failed`); each is independently fetchable via `GET /trades/:id/audit` and renders all available preceding stages (AUDT-04, EXEC-07).
3. Risk check pass/fail is broadcast as a real-time event over the WebSocket fan-out (`risk_passed` / `risk_blocked` event types from architecture spec); a connected WS client observes the event within 100ms of the FSM transition (RISK-04).
4. The `events` table emits exactly one event per state transition (`monitor_tick`, `signal_received`, `tee_verified`, `risk_passed`/`risk_blocked`, `quote_received`, `execution_started`, `execution_settled`, `trade_recorded`, `learning_broadcast`); each event references a `trade_id` (or `decision_id` for pre-trade events) that joins back to the audit chain (AUDT-05).
5. Demo-mode toggle is wired: a single env flag freezes auto-mutation, locks the 0G model to the priority-list head, and bumps gas oracle estimates — proven by toggling the flag and observing reflection cron skips its mutation step.

**Plans**: TBD

---

### Phase 6: UI Dashboard

**Goal**: Vite + React + Tailwind frontend with Privy email login, a two-agent dashboard, real-time activity feed, recent trades table, and the hero feature — the audit modal with 8 sections and verify links to 0G Storage / Etherscan / KeeperHub. UI is the LAST phase per explicit user requirement; backend correctness is validated end-to-end via the Phase 5 audit API before any UI work begins.

**Depends on**: Phase 5

**Requirements**: UI-01, UI-02, UI-03, UI-04, UI-05, UI-06, UI-07, UI-08

**Success Criteria** (what must be TRUE):
1. User signs in via Privy email login (no seed phrase exposure), the session persists across browser refresh, and the operator's Privy embedded wallet is the control identity — distinct from the agents' KeeperHub Turnkey trading wallets (UI-01).
2. The dashboard renders both agents side-by-side with name, animated live status pill, wallet address (Etherscan link), current capital, current position, and P&L; values update on every WebSocket event without page refresh (UI-02).
3. The activity feed streams every state transition in real-time over a single WebSocket connection to `apps/api`; each entry shows the agent badge, timestamp, and a human-readable summary; the feed reconnects with exponential backoff if the WS drops (UI-03).
4. The recent trades table lists the last 50 trades per agent with timestamp, signal, asset pair, amount, confidence, execution status, tx hash, and P&L impact; clicking any row opens the audit modal which displays the 8-section provenance from `GET /trades/:id/audit` with working verify links to 0G Storage (download proof file by Merkle root), Etherscan (Sepolia tx hash), and the KeeperHub run page (UI-04, UI-05).
5. The operator can activate or pause each agent from a dashboard button (`POST /api/agents/:handle/activate|pause`) and the FSM reflects the change on the next tick; the dev-mode synthetic vol-event trigger button fires a deterministic high-vol scenario without live market dependency; a simple AXL message-flow indicator shows which agent broadcast which topic to which receiver (UI-06, UI-07, UI-08).

**Plans**: TBD

---

## Progress

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 0. Scaffold + Sponsor Spikes | 8/8 | Complete | Waves 1-6 done |
| 1. Single Agent End-to-End | 7/7 | Implementation complete; manual gate pending | All 01 plans implemented; sponsor/manual validation still red |
| 2. Second Agent + Cross-Agent Learning (InMemoryBus) | 0/0 | Not started | - |
| 3. Self-Reflection Loop | 0/0 | Not started | - |
| 4. AXL Integration (LearningBus Swap) | 0/0 | Not started | - |
| 5. Audit API + Failure Flows | 0/0 | Not started | - |
| 6. UI Dashboard | 0/0 | Not started | - |

## Coverage Summary

- **Total v1 requirements:** 53
- **Mapped to phases:** 53 (100%)
- **Orphans:** 0

### Coverage by Category

| Category | Count | Phases |
|----------|-------|--------|
| ACCT (Account & Onboarding) | 5 | Phase 0 (1) + Phase 1 (4) |
| AGNT (Agent Lifecycle) | 8 | Phase 1 (7) + Phase 2 (1) |
| DECN (Decision-Making) | 6 | Phase 1 (6) |
| RISK (Risk Validation) | 4 | Phase 1 (3) + Phase 5 (1) |
| EXEC (Execution) | 7 | Phase 0 (1) + Phase 1 (5) + Phase 5 (1) |
| AUDT (Audit Trail) | 5 | Phase 1 (2) + Phase 5 (3) |
| REFL (Self-Reflection) | 7 | Phase 3 (7) |
| LEARN (Cross-Agent Learning) | 10 | Phase 2 (8) + Phase 4 (2) |
| UI (Dashboard) | 8 | Phase 6 (8) |

## Hard Constraint Validation

| Constraint | Verified |
|------------|----------|
| UI is the LAST phase | ✓ Phase 6 |
| Phase 0 includes sponsor SDK spikes before agent runtime work | ✓ ACCT-03, EXEC-06 in Phase 0 |
| Adapter interfaces with Mocks before runtime | ✓ Phase 1 build order: shared types → adapters+Mocks → RiskEngine → AgentRuntime |
| LearningBus interface before second agent | ✓ LEARN-01 sequenced before AGNT-02 within Phase 2 |
| RiskEngine (pure) before any execution path | ✓ RISK-01/02/03 sequenced before EXEC-01..05 within Phase 1 |
| Single agent end-to-end before multi-agent | ✓ AGNT-01 in Phase 1, AGNT-02 in Phase 2 |
| InMemoryBus (Phase 2) before AXLBus (Phase 4) | ✓ LEARN-02 in Phase 2, LEARN-03 in Phase 4 |
| Reflection (Phase 3) after multi-agent (Phase 2) | ✓ Phase 3 depends on Phase 2 |
| Audit API completeness + failure flows before UI | ✓ Phase 5 (AUDT-02/04/05, EXEC-07) before Phase 6 |
| AXL is async post-trade learning only — never on synchronous trade path | ✓ LEARN-10 invariant explicit in Phase 2 success criteria; broadcaster decoupled per architecture |

---
*Roadmap created: 2026-04-30 from REQUIREMENTS.md (53 v1) + research SUMMARY.md proposed structure*
*Next: clear the Phase 1 manual validation gate, then review/sign off the phase before starting Phase 2*

# Requirements: Prima

**Defined:** 2026-04-30
**Core Value:** Anyone can open a trade row and understand exactly what the agent saw, what it decided, why, whether it followed risk rules, what quote it received, how execution happened, where it settled, and how the result was broadcast — every link verifiable end-to-end.

## v1 Requirements

Requirements for hackathon MVP. Each maps to exactly one roadmap phase.

### Account & Onboarding (ACCT)

- [ ] **ACCT-01**: System provisions one operator account with a control identity (operator wallet address)
- [ ] **ACCT-02**: System provisions one prime broker account named `eth-momentum` owning two agents
- [ ] **ACCT-03**: Each agent gets a dedicated KeeperHub Turnkey-secured wallet on Sepolia
- [ ] **ACCT-04**: Agent wallet address and balances (USDC, WETH) are readable by the API
- [ ] **ACCT-05**: User can fund an agent wallet with test USDC from a Sepolia faucet (manual transfer; system reads the balance)

### Agent Lifecycle (AGNT)

- [ ] **AGNT-01**: System runs `prima-cycle` (conservative, swing-based, larger positions, slower turnover) as a single Bun process with its trading wallet, strategy, and AXL identity
- [ ] **AGNT-02**: System runs `prima-scalper` (aggressive, rapid open/close on USDC/WETH) as a separate Bun process with distinct trading wallet and AXL identity
- [ ] **AGNT-03**: Each agent transitions through a defined state machine: Idle → Monitoring → Signaling → RiskChecking → Quoting → Executing → Settled → Broadcasting → Monitoring
- [ ] **AGNT-04**: Operator can activate or pause an agent via API; state transitions reflect immediately
- [ ] **AGNT-05**: Each agent reads market state (ETH/USDC price, RSI, momentum) and own wallet balances on a 10-second heartbeat
- [ ] **AGNT-06**: HOLD flow records the same audit fidelity as a successful trade — proves the agent is actively evaluating, not idle
- [ ] **AGNT-07**: Each agent has a personality system prompt loaded from a markdown template (`prompts/cycle.md`, `prompts/scalper.md`)
- [ ] **AGNT-08**: Agents are declaratively registered in `config/agents.json`; runtime instantiates one process per entry

### Decision-Making — 0G Compute (DECN)

- [ ] **DECN-01**: Each Signaling tick builds a market snapshot (price, RSI, momentum, balances, active strategy, peer learnings) hashed for audit
- [ ] **DECN-02**: Agent calls 0G Compute (qwen3.6-plus by default; model discovered at runtime via `broker.inference.listService()`) with strategy + market snapshot
- [ ] **DECN-03**: 0G response is parsed defensively into a structured decision: `{signal: BUY|SELL|HOLD, confidence: 0..1, reasoning: string}`
- [ ] **DECN-04**: TEE attestation is verified via `processResponse(chatID)` and stored alongside the decision; verification runs out-of-band of the trade-path latency
- [ ] **DECN-05**: Decision proof (prompt + response + attestation) is uploaded to 0G Storage as an encrypted file; Merkle root captured as `decisionProofRef`
- [ ] **DECN-06**: 0G Compute calls are gated by a global token-bucket rate limiter (≤30 req/min sustained, ≤5 burst, ≤5 concurrent)

### Risk Validation (RISK)

- [ ] **RISK-01**: A pure-function risk validator gates every AI decision before execution ("AI suggests, Prima validates, KeeperHub executes")
- [ ] **RISK-02**: Validator rejects malformed signals, low-confidence signals (below per-agent threshold), oversized trades, insufficient balance, paused agents, disallowed asset pairs
- [ ] **RISK-03**: Each rejection produces a structured RiskCheck record with reason; persisted to SQLite for the audit chain
- [ ] **RISK-04**: Risk check pass/fail is broadcast as an event to the WebSocket fan-out for live UI display

### Execution — Uniswap + KeeperHub (EXEC)

- [ ] **EXEC-01**: Agent requests a Uniswap v3 quote on the Sepolia USDC/WETH 0.05% fee-tier pool with route, expected output, gas estimate, price impact, and swap calldata
- [ ] **EXEC-02**: Quote is persisted to SQLite as part of the audit chain
- [ ] **EXEC-03**: Agent triggers a per-agent KeeperHub workflow with the prepared swap payload via REST API (TS wrapper around `https://app.keeperhub.com/api`)
- [ ] **EXEC-04**: KeeperHub handles transaction simulation, submission, retries, and gas optimization; returns `{executionId, txHash, status, gasUsed, retryCount, logs}`
- [ ] **EXEC-05**: Agent confirms Sepolia tx settlement and updates positions, NAV, and P&L in 0G KV
- [ ] **EXEC-06**: Per-agent KeeperHub workflows are pre-created in Phase 0 (`wf-trade-{handle}`, `wf-reflect-{handle}`); Activate is unpause-only at runtime
- [ ] **EXEC-07**: Failure flows are first-class: AI failed, 0G storage failed, quote failed, risk failed, KeeperHub failed, tx failed, AXL broadcast failed — each produces an audit row marking the failed stage

### Audit Trail (AUDT)

- [ ] **AUDT-01**: Every trade attempt — successful, HOLD, or failure — produces a single row in SQLite with foreign keys to: market snapshot, AI decision, 0G proof ref, risk checks array, Uniswap quote, KeeperHub run ID, Sepolia tx hash, AXL event ID, P&L impact
- [ ] **AUDT-02**: API endpoint `GET /trades/:id/audit` returns the 8-section provenance JSON: Market Context → AI Decision → 0G Proof → Risk Checks → Quote → Execution → Settlement → Broadcast
- [ ] **AUDT-03**: Trade-record file (decision + reasoning + TEE attestation + tx hash + fill) is uploaded to 0G Storage encrypted; Merkle root stored in SQLite
- [ ] **AUDT-04**: Failed trades produce a complete audit row with the failure stage marked (no silent failures)
- [ ] **AUDT-05**: Activity feed event stream emits one event per state transition (Monitoring/Signaling/RiskChecking/Quoting/Executing/Settled/Broadcasting); each event references the trade ID

### Self-Reflection (REFL)

- [ ] **REFL-01**: Each agent runs a reflection job hourly (Bun cron in MVP; can be moved to KeeperHub cron post-MVP)
- [ ] **REFL-02**: Reflection pulls last N trades from 0G Storage and inbound learnings from the LearningBus archive
- [ ] **REFL-03**: Reflection calls 0G Compute with a strict prompt: "Given history and peer signals, identify what worked. Propose ONE strategy mutation as JSON patch against the schema below."
- [ ] **REFL-04**: Returned mutation patch is validated against the strategy schema's `mutable_fields` whitelist with per-field range bounds and per-mutation magnitude cap; rejects free-form code or out-of-bound values
- [ ] **REFL-05**: Validated mutation is applied to 0G KV strategy and appended as a diff entry to `strategy_history.log` on 0G Storage
- [ ] **REFL-06**: Reflection text (the full critique) is stored as an encrypted file on 0G Storage; Merkle root linked from the agent's reflection feed
- [ ] **REFL-07**: Optional: reflection produces a learning emitted to the broadcast queue if a meaningful peer-relevant insight is identified

### Cross-Agent Learning (LEARN)

- [ ] **LEARN-01**: A `LearningBus` interface defines `publish(topic, learning)`, `poll() / subscribe(topicGlob, handler)`, `topology()`, `start/stop()`
- [ ] **LEARN-02**: `InMemoryBus` implementation runs in-process for Phases 1-3 (single process or `LocalBusBridge` HTTP shim through the API for cross-process)
- [ ] **LEARN-03**: `AXLBus` implementation wraps the AXL daemon HTTP API on `localhost:9002` / `localhost:9012` (Phase 4); agent-runtime code is unchanged when swapping
- [ ] **LEARN-04**: Learning schema has 5 fields (MVP): `topic`, `asset`, `observation`, `confidence`, `evidenceHash` (Merkle root of supporting trade or reflection)
- [ ] **LEARN-05**: Topics follow a dotted enum: `regime.*`, `signal.*`, `anti_pattern.*`, `correlation.*`, `meta.*`
- [ ] **LEARN-06**: Each agent has a hardcoded subscription map (e.g., `prima-scalper` listens for `regime.*` from `prima-cycle`)
- [ ] **LEARN-07**: Receiving a relevant learning influences the agent's next decision via inclusion in the market snapshot context for 0G inference
- [ ] **LEARN-08**: Per-peer trust score is a single integer per topic, bumped ±1 when an acted-on signal results in profit (+1) or loss (-1); persisted in 0G KV at `agent:{handle}:peers`
- [ ] **LEARN-09**: AXL daemons run on distinct ports (`9002`, `9012`) on the same machine; peer key exchange happens at startup
- [ ] **LEARN-10**: AXL outage does not block trade execution — the broadcaster loop is decoupled from the trade path

### Dashboard / UI (UI)

- [ ] **UI-01**: User can sign in via Privy email login (no seed phrase exposure); session persists across browser refresh
- [ ] **UI-02**: Dashboard displays both agents side by side: name, status pill (live, animated), wallet address, current capital, current position, P&L
- [ ] **UI-03**: Activity feed streams every state transition and event in real-time via WebSocket; each entry shows agent badge, timestamp, human-readable summary
- [ ] **UI-04**: Recent trades table lists last 50 trades per agent with timestamp, signal, asset pair, amount, confidence, execution status, tx hash, P&L impact; each row is clickable
- [ ] **UI-05**: Audit modal opens from any trade row and displays the 8-section provenance with verify links to 0G Storage / Etherscan / KeeperHub run page
- [ ] **UI-06**: Operator can activate / pause each agent from the dashboard with a single button
- [ ] **UI-07**: Synthetic vol-event trigger button is available in dev mode for demo (no live market dependency)
- [ ] **UI-08**: A simple AXL message flow indicator (which agent broadcast, which agent received, what topic) is visible — does not need to be a full mesh visualization for MVP

## v2 Requirements

Deferred to post-hackathon.

### Marketplace & Multi-Operator

- **MKT-01**: Multi-operator support with permissioned strategy uploads
- **MKT-02**: ERC-7857 iNFT minting for each agent (strategy + reflection log become the iNFT's intelligence)
- **MKT-03**: ENS subnames per agent (e.g., `prima-cycle.fund.eth`)
- **MKT-04**: Performance fee accrual contract
- **MKT-05**: x402 published agent execution workflow (pay-per-call agent income)

### Capability Expansion

- **CAP-01**: Multi-pair trading beyond USDC/WETH
- **CAP-02**: Multi-chain trading
- **CAP-03**: Mainnet deployment with capped TVL
- **CAP-04**: Multi-strategy library beyond Momentum + RSI
- **CAP-05**: Additional specialty agents (memecoins, NFTs, tokenized stocks/commodities)
- **CAP-06**: Backtesting dashboard
- **CAP-07**: Mobile-native app
- **CAP-08**: Vault contract for LP deposits + per-agent allocation
- **CAP-09**: Conversational chatbox over the audit trail

### Cross-Agent Network

- **NET-01**: Retrospective P&L attribution for trust-score updates (vs the simple ±1 in MVP)
- **NET-02**: Topic glob discovery via AXL `/topology` for dynamic subscription
- **NET-03**: Multi-machine AXL deployment with reliable peer discovery

## Out of Scope

Explicitly excluded from MVP. Documented to prevent scope creep.

| Feature | Reason |
|---------|--------|
| Synchronous peer voting / quorum on the trade path | Adds latency; AXL is for async post-trade learning sharing only |
| Pi (terminal coding harness) as agent runtime | Not the right tool — Pi is for developers, not embedded runtimes |
| KYC / compliance / custody workflows | Testnet only; not relevant for hackathon |
| Real-time chat with the agent | Audit modal already answers "why did this trade happen" |
| Production-grade portfolio management | Hackathon-quality is the bar |
| Complex fund contracts | Per-agent KeeperHub Turnkey wallets are sufficient |
| Mobile-native frontend | Web responsive only |
| OAuth login (Google, GitHub) | Privy email is sufficient |
| Real trading for non-crypto specialties | Architecture supports it; not in MVP demo |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| ACCT-01 | Phase 1 | Pending |
| ACCT-02 | Phase 1 | Pending |
| ACCT-03 | Phase 0 | Pending |
| ACCT-04 | Phase 1 | Pending |
| ACCT-05 | Phase 1 | Pending |
| AGNT-01 | Phase 1 | Pending |
| AGNT-02 | Phase 2 | Pending |
| AGNT-03 | Phase 1 | Pending |
| AGNT-04 | Phase 1 | Pending |
| AGNT-05 | Phase 1 | Pending |
| AGNT-06 | Phase 1 | Pending |
| AGNT-07 | Phase 1 | Pending |
| AGNT-08 | Phase 1 | Pending |
| DECN-01 | Phase 1 | Pending |
| DECN-02 | Phase 1 | Pending |
| DECN-03 | Phase 1 | Pending |
| DECN-04 | Phase 1 | Pending |
| DECN-05 | Phase 1 | Pending |
| DECN-06 | Phase 1 | Pending |
| RISK-01 | Phase 1 | Pending |
| RISK-02 | Phase 1 | Pending |
| RISK-03 | Phase 1 | Pending |
| RISK-04 | Phase 5 | Pending |
| EXEC-01 | Phase 1 | Pending |
| EXEC-02 | Phase 1 | Pending |
| EXEC-03 | Phase 1 | Pending |
| EXEC-04 | Phase 1 | Pending |
| EXEC-05 | Phase 1 | Pending |
| EXEC-06 | Phase 0 | Pending |
| EXEC-07 | Phase 5 | Pending |
| AUDT-01 | Phase 1 | Pending |
| AUDT-02 | Phase 5 | Pending |
| AUDT-03 | Phase 1 | Pending |
| AUDT-04 | Phase 5 | Pending |
| AUDT-05 | Phase 5 | Pending |
| REFL-01 | Phase 3 | Pending |
| REFL-02 | Phase 3 | Pending |
| REFL-03 | Phase 3 | Pending |
| REFL-04 | Phase 3 | Pending |
| REFL-05 | Phase 3 | Pending |
| REFL-06 | Phase 3 | Pending |
| REFL-07 | Phase 3 | Pending |
| LEARN-01 | Phase 2 | Pending |
| LEARN-02 | Phase 2 | Pending |
| LEARN-03 | Phase 4 | Pending |
| LEARN-04 | Phase 2 | Pending |
| LEARN-05 | Phase 2 | Pending |
| LEARN-06 | Phase 2 | Pending |
| LEARN-07 | Phase 2 | Pending |
| LEARN-08 | Phase 2 | Pending |
| LEARN-09 | Phase 4 | Pending |
| LEARN-10 | Phase 2 | Pending |
| UI-01 | Phase 6 | Pending |
| UI-02 | Phase 6 | Pending |
| UI-03 | Phase 6 | Pending |
| UI-04 | Phase 6 | Pending |
| UI-05 | Phase 6 | Pending |
| UI-06 | Phase 6 | Pending |
| UI-07 | Phase 6 | Pending |
| UI-08 | Phase 6 | Pending |

**Coverage:**
- v1 requirements: 53 total
- Mapped to phases: 53
- Unmapped: 0 ✓

---
*Requirements defined: 2026-04-30*
*Last updated: 2026-04-30 after initial definition*

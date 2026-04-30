# Architecture Research

**Domain:** Multi-agent autonomous trading system with verifiable inference, P2P learning, and reliable onchain execution
**Researched:** 2026-04-30
**Confidence:** HIGH for stack patterns and process topology; MEDIUM for sponsor SDK specifics (verified via docs but the surface is young); HIGH for orchestration patterns

---

## TL;DR — Architectural Verdict

1. **Process topology:** Three Bun processes — `apps/api` (Hono server + dashboard backend + AXL fan-out), `apps/agent-cycle` (one process per agent), `apps/agent-scalper` (one process per agent). Plus two AXL daemons as separate native binaries on `:9002` / `:9012`. Total terminals at demo time: **5** (API, agent-cycle, agent-scalper, axld-cycle, axld-scalper). Optionally a 6th for `apps/web` (Vite dev server).
2. **Per-agent runtime:** seven cooperating async loops in one process, all driven by `setInterval` / `setTimeout`, sharing a single in-process event bus. No worker threads. State machine persists to SQLite on every transition.
3. **State partitioning:**
   - **SQLite** (server-side, in `apps/api`): all dashboard reads, audit rows, trade events stream, accounts, agents registry, peer learning archive. The "hot read" surface for the UI.
   - **0G KV** (mutable, agent-owned): live strategy params, positions snapshot, peer trust scores. The "live agent state" surface.
   - **0G Storage files** (immutable, encrypted): trade record JSON, reflection markdown, decision payloads with TEE attestation. The "audit truth" surface — Merkle roots are the citation tokens stored back into SQLite as foreign references.
4. **LearningBus interface first.** Everything cross-agent must go through it. Ship `InMemoryBus` in Phase 2; swap `AXLBus` in Phase 4 with zero agent code changes.
5. **Adapter layer is the load-bearing abstraction.** `OGCompute`, `OGStorage`, `KeeperHub`, `Uniswap`, `LearningBus`, `RiskEngine` — each a class with a `Mock*` peer for offline dev. Build them before any agent loop runs.

---

## Standard Architecture

### System Overview — Three Processes, Three Layers

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│  HOST MACHINE (hackathon laptop)                                                 │
│                                                                                  │
│  ┌────────────────────────────────────────────────────────────────────────────┐  │
│  │  apps/web  (Vite, port 5173)        ← deferred to last phase                │  │
│  │  React + Tailwind + Privy/Dynamic                                           │  │
│  └─────────┬───────────────────────────────────────────┬──────────────────────┘  │
│            │  HTTP /api/*                               │  WS /ws                 │
│  ┌─────────▼───────────────────────────────────────────▼──────────────────────┐  │
│  │  apps/api  (Bun + Hono, port 3000)                                          │  │
│  │  ─ REST handlers (/api/agents, /api/trades, /api/audit/:id)                 │  │
│  │  ─ WS fan-out (every connected client subscribes)                           │  │
│  │  ─ /internal/events POST  ← agent processes push events here                │  │
│  │  ─ SQLite via bun:sqlite (./data/prima.db)                                  │  │
│  └─────────▲────────────────────────────────────────────▲─────────────────────┘  │
│            │  HTTP POST /internal/events                │                        │
│            │                                            │                        │
│  ┌─────────┴────────────────────┐    ┌──────────────────┴─────────────────────┐  │
│  │  apps/agent-cycle  (Bun)     │    │  apps/agent-scalper  (Bun)             │  │
│  │  ─ AgentRuntime instance     │    │  ─ AgentRuntime instance               │  │
│  │  ─ 7 loops (Monitor/Signal/  │    │  ─ 7 loops (same shape)                │  │
│  │    Risk/Executor/Reflector/  │    │                                        │  │
│  │    Inbox/Broadcaster)        │    │                                        │  │
│  │  ─ State machine in SQLite   │    │  ─ State machine in SQLite             │  │
│  │  ─ Adapter clients           │    │  ─ Adapter clients                     │  │
│  └────┬─────────────┬────────┬──┘    └──────┬─────────────┬─────────┬─────────┘  │
│       │             │        │              │             │         │            │
│       │  HTTP       │ HTTP   │ HTTP→9002    │  HTTP       │ HTTP    │ HTTP→9012  │
│       ▼             ▼        ▼              ▼             ▼         ▼            │
│  ┌──────────┐  ┌──────────┐  ┌───────────┐  ┌──────────┐  ┌─────┐  ┌───────────┐ │
│  │ 0G       │  │ KeeperHub│  │ axld-cycle│  │ same →   │  │ →   │  │axld-scalpr│ │
│  │ Compute  │  │  (cloud) │  │  :9002    │◄─┤ shared   │  │     │  │  :9012    │ │
│  │ + Storage│  │          │  │           │  │ adapters │  │     │  │           │ │
│  └──────────┘  └──────────┘  └─────┬─────┘  └──────────┘  └─────┘  └─────┬─────┘ │
│                                    │                                     │       │
│                                    └──────── encrypted P2P ──────────────┘       │
│                                          (libp2p mesh via AXL)                   │
└──────────────────────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility | Implementation |
|-----------|----------------|---------------|
| **apps/api** | HTTP/WS surface for dashboard. Owns SQLite. Fans out events to UI. Single source of truth for cached audit rows. | Bun + Hono + `bun:sqlite` + Hono WebSocket helper. ~600 LOC. |
| **apps/agent-{handle}** | One process per agent. Runs the seven loops. Persists state machine. Talks to all sponsor adapters. | Bun standalone entry, imports `packages/agent-runtime`. |
| **packages/agent-runtime** | The `AgentRuntime` class. Pure orchestration — no I/O specifics, only adapter calls. | Plain TS. Reusable across N agents. |
| **packages/adapters** | All sponsor SDK wrappers. Mockable. Versioned interfaces. | Each adapter exports a class + an interface + a Mock. |
| **packages/learning-bus** | The `LearningBus` interface + `InMemoryBus` + `AXLBus` impls. | Two files behind one interface. |
| **packages/risk-engine** | Pure validator: `(decision, account, market) → RiskResult`. Zero I/O. | Pure functions. Trivially testable manually. |
| **packages/shared** | Types, schemas (Zod), constants, ABIs. | Imported by every package. |
| **axld-{handle}** | AXL daemon binary. Native Gensyn process. | External — installed via Gensyn instructions, configured to listen on a specific port. |
| **0G Compute** | TEE-attested LLM inference. `processResponse(chatID)` for verification. | External HTTP API. Adapter wraps it. |
| **0G Storage** | File mode (encrypted, Merkle-rooted) and KV mode (mutable). | External SDK + KvClient. Adapter wraps both. |
| **KeeperHub** | Workflow create/trigger/status. Owns Turnkey wallets. | External MCP/REST. Adapter wraps it. |

---

## Process Topology Decision

### Recommendation: Process-per-agent

| Concern | Single-process multi-agent | Process-per-agent (recommended) |
|---------|----------------------------|---------------------------------|
| Memory | One Bun process, ~80MB | Two Bun processes, ~160MB |
| Crash isolation | One agent crashes, both die | One agent crashes, the other lives. Critical for demo |
| Per-agent env vars | Possible but messy | Trivial — different `.env` files |
| AXL daemon mapping | Both agents share one daemon (not how AXL is meant to work) | Each agent's adapter points at its own daemon (`:9002` vs `:9012`) |
| Logging | Interleaved logs, hard to read on a laptop | Each terminal is one agent's story |
| Demo legibility | "I have one terminal that does everything" — invisible | Five tiles in a tmux pane — looks like a real fund |
| Scale-out path | Need to refactor to N processes anyway | Already there |
| Terminals at demo time | 3 (api, agent-host, web) | 5–6 (api, agent-cycle, agent-scalper, axld-cycle, axld-scalper, web) |

**Five terminals is fine for a hackathon demo.** Use `tmux` or `concurrently` with named tabs; the multiplicity is the point — it visibly proves multi-agent.

**The AXL daemon model strongly biases toward process-per-agent.** Each agent has its own peer ID and topology view; pointing one agent at one daemon and another agent at the same daemon would conflate identities. Per [Gensyn AXL docs](https://docs.gensyn.ai/tech/agent-exchange-layer), "multiple daemons can run on the same machine, as long as they use different ports." Confidence: HIGH.

### Why API server is its own process (not embedded)

- The API process owns SQLite. Co-locating it with an agent would couple the agent's lifecycle to the dashboard's lifecycle.
- Multiple agents need to write events to the dashboard. The API process is a natural fan-out point.
- During development, you frequently restart agents to iterate. You do not want to drop UI/WS connections every time.
- Hono with Bun's built-in WS helper is a single-file server. There is no reason to merge it into an agent.

### Why two agents are not workers/threads

Bun supports `Worker` threads, but the agents talk to *external* services (HTTP to 0G, HTTP to KeeperHub, HTTP to AXL daemon). They are I/O-bound, not CPU-bound. Workers add IPC complexity for zero throughput benefit. Stick to two child processes spawned via the package.json scripts.

---

## Component Boundaries Inside an Agent Runtime

### The Seven Loops (recommended in-process orchestration pattern)

Each loop is a method on `AgentRuntime`, scheduled by `setInterval`. They share state through (a) the agent's in-memory `state` object and (b) a tiny in-process EventEmitter (`AgentEventBus`). Everything else flows through adapters.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                          AgentRuntime (one per process)                     │
│                                                                             │
│   tick()                       (every 10s)                                  │
│   ┌──────────────────────────────────────────────────────────────────────┐  │
│   │ 1. Monitor      → reads market + balances, emits MarketSnapshot       │  │
│   │ 2. Inbox        → drain LearningBus, score, update peer trust         │  │
│   │ 3. Signal       → if Monitor + Inbox produced fresh data → 0G call    │  │
│   │ 4. Risk         → pure validator. Gate. No side effects               │  │
│   │ 5. Executor     → KeeperHub workflow trigger; only runs if Risk PASS  │  │
│   │ 6. Broadcaster  → drain outbox of pending learnings → publish         │  │
│   └──────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│   reflectTick()                (every 1h)                                   │
│   ┌──────────────────────────────────────────────────────────────────────┐  │
│   │ 7. Reflector    → pull trade history → 0G inference → mutate strat   │  │
│   └──────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│   In-memory state                                                           │
│   ┌──────────────────────────────────────────────────────────────────────┐  │
│   │  marketSnapshot   (from Monitor, freshness: 10s)                     │  │
│   │  peerInbox        (from Inbox, freshness: 30s)                       │  │
│   │  pendingDecision  (from Signal — passes through Risk → Executor)     │  │
│   │  outbox           (from Executor — drained by Broadcaster)           │  │
│   │  fsm              (state machine: Idle/Monitoring/Signaling/...)     │  │
│   └──────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│   Adapters (injected via constructor — never imported as singletons)        │
│   ┌──────────────────────────────────────────────────────────────────────┐  │
│   │  ogCompute, ogStorage, keeperHub, uniswap, learningBus, risk         │  │
│   │  apiClient (POSTs internal events to apps/api)                       │  │
│   └──────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Loop Coordination Pattern: Single Tick, No Concurrency Inside an Agent

Run all seven loops cooperatively on one event loop. **Do not** parallelise loops within a single agent — the agent is a state machine, and concurrent state mutations are the most common cause of trade-loop bugs.

The `tick()` runs Monitor → Inbox → Signal → Risk → Executor → Broadcaster sequentially. If any step fails, the FSM transitions to a failure state, the failure is logged to the audit row, and the next tick starts cleanly. There is **no overlap** between the trade loop and the reflection loop — `reflectTick` acquires a `mutex` flag to skip if a `tick()` is in flight.

```typescript
// Pseudo-code shape
class AgentRuntime {
  private busy = false;

  async tick() {
    if (this.busy) return;            // hard skip if previous tick still running
    this.busy = true;
    try {
      const market = await this.monitor();          // step 1
      this.absorbInbox();                            // step 2 (sync, drains buffer)
      const decision = await this.signal(market);   // step 3
      if (decision.action === 'HOLD') {
        await this.recordHold(decision);
        return;
      }
      const risk = this.riskEngine.check(decision, this.account, market);  // step 4 (pure)
      if (!risk.ok) {
        await this.recordRiskFail(decision, risk);
        return;
      }
      const trade = await this.execute(decision, risk);  // step 5
      this.broadcaster.queue(this.makeLearning(trade));  // step 6 (queues, doesn't send)
    } catch (e) {
      await this.recordFailure(e);
    } finally {
      this.busy = false;
    }
  }

  // Broadcaster has its own slow cadence
  async broadcastTick() { /* drain outbox */ }
  async reflectTick()   { /* hourly self-eval */ }
}
```

This pattern is **identical** for both agents — the difference is only the strategy params and the system prompt. That is what makes "multi-agent ready" actually true.

### Why Inbox runs before Signal

Peer learnings should influence the next decision, not the current one. The `Inbox` step at the top of each tick drains buffered learnings into a structured `peerSignals` field, which is then passed into the `Signal` step's prompt. This is the only place AXL touches the trade path — and it is one-directional read.

### Why Broadcaster is a separate cadence

Broadcasting after every trade would (a) spam peers, (b) couple the trade latency to AXL availability. Instead, the Executor *queues* a learning into `outbox`. A separate `broadcastTick()` runs every 60s and drains the outbox. If AXL is down, learnings accumulate and flush on recovery. **The trade path is never blocked on AXL.**

---

## Detailed Data Flow Per Trade

### Sequence (numbered, with state stores annotated)

```
 ┌─────────┐
 │ Monitor │  every 10s
 └────┬────┘
      │
   1. Read ETH/USDC price + balances + account state
      ─ Source: Uniswap quoter (price), public RPC (balances), SQLite (account row)
      ─ Output: MarketSnapshot in memory
      │
      ▼
   2. Drain Inbox: read peer learnings buffered since last tick
      ─ Source: LearningBus.poll() → returns Learning[]
      ─ Side-effect: update per-peer trust scores in 0G KV
      ─ KV key: agent:{handle}:peers
      │
      ▼
 ┌────────┐
 │ Signal │  (uses MarketSnapshot + peer learnings)
 └────┬───┘
      │
   3. Build prompt = system_prompt + strategy_params + MarketSnapshot + recent_peer_learnings
      ─ Read strategy from 0G KV: agent:{handle}:strategy
      │
   4. Call 0G Compute inference
      ─ ogCompute.chat({ model: 'qwen3.6-plus', messages, signal_schema })
      ─ Returns: { signal, confidence, reasoning, chatID }
      │
   5. Verify TEE attestation
      ─ ogCompute.processResponse(providerAddress, content, chatID)
      ─ If verification fails → abort, log to FSM as 'tee_verify_failed'
      │
   6. Persist decision proof
      ─ Upload to 0G Storage (file mode, AES-256 encrypted):
        path: agent:{handle}:decisions:{ts}.json
      ─ Returns: Merkle root → store in SQLite (decisions table)
      │
      ▼
 ┌──────┐
 │ Risk │  (pure function — no I/O)
 └───┬──┘
      │
   7. Validate: confidence > min, position size <= cap, balance ok, agent active
      ─ Inputs: decision + account_row + MarketSnapshot
      ─ Output: { ok: bool, reason?: string }
      │
      ─ If signal === 'HOLD' or risk.ok === false:
        • Insert audit_row in SQLite with status='hold' or 'risk_blocked'
        • POST /internal/events to apps/api → broadcasts via WS → done
        • return (no trade)
      │
      ▼
 ┌────────┐
 │Executor│
 └───┬────┘
      │
   8. Get Uniswap quote
      ─ uniswap.getQuote({ tokenIn, tokenOut, amountIn })
      ─ Returns: { amountOut, route, calldata, priceImpact }
      ─ Persist quote → SQLite (quotes table) and as part of the trade row
      │
   9. Trigger KeeperHub workflow
      ─ keeperHub.triggerWorkflow(workflowId, { calldata, gasOptions })
      ─ Returns: { runId } (async — workflow runs server-side)
      ─ FSM: 'executing'
      │
  10. Poll workflow status (or receive webhook to apps/api)
      ─ keeperHub.getRun(runId) → { status, txHash, gasUsed, retries, logs }
      ─ Continue until status is 'completed' or 'failed'
      │
  11. Confirm onchain settlement
      ─ Read final balances via RPC
      ─ Compute fill, P&L, position delta
      ─ FSM: 'settled'
      │
  12. Build immutable trade record
      ─ Compose trade.v1 schema: { decision, reasoning, tee_attestation, execution, fill }
      ─ Upload to 0G Storage (file, encrypted): agent:{handle}:trades:{ts}.json
      ─ Returns: trade Merkle root
      │
  13. Update mutable position snapshot
      ─ Write to 0G KV: agent:{handle}:positions
      ─ Append NAV point: agent:{handle}:nav
      │
  14. Insert audit row in SQLite
      ─ Single row with all FK references: decision_root, quote_id, run_id,
        trade_root, tx_hash. This is what powers the audit modal.
      │
  15. POST event to apps/api
      ─ POST /internal/events { type: 'trade_settled', agent, trade_id, ... }
      ─ apps/api updates its cache + broadcasts via WS
      │
      ▼
 ┌────────────┐
 │Broadcaster │  (separate cadence — every 60s)
 └─────┬──────┘
      │
  16. Compose learning.v1 message
      ─ topic, observation, evidence: { trade_root, decision_root }
      ─ Push to LearningBus.publish(learning)
      │
  17. LearningBus implementation routes:
      ─ InMemoryBus → in-process EventEmitter (dev mode)
      ─ AXLBus → POST localhost:9002/send → libp2p mesh → peer's /recv
      │
  18. Peer's Inbox loop picks up the learning on its next tick
      ─ (closes the loop back to step 2 on the other agent)
```

### State Store Per Step

| Step | Read | Write |
|------|------|-------|
| 1. Monitor | Uniswap RPC, account balance RPC, SQLite (account) | — |
| 2. Inbox drain | LearningBus | 0G KV (peer trust scores) |
| 3. Signal prompt build | 0G KV (strategy) | — |
| 4. Inference | 0G Compute | — |
| 5. TEE verify | 0G Compute | — |
| 6. Decision proof | — | **0G Storage (file)**, SQLite (decisions row → root) |
| 7. Risk | SQLite (account) | — |
| 8. Quote | Uniswap | SQLite (quotes row) |
| 9. Trigger | KeeperHub | SQLite (run_id) |
| 10. Status | KeeperHub | SQLite (run status) |
| 11. Settle | RPC | SQLite (fill, P&L) |
| 12. Trade record | — | **0G Storage (file)**, SQLite (trades row → root) |
| 13. Positions | — | **0G KV** (positions, nav) |
| 14. Audit row | — | SQLite (audit_rows — the joined view) |
| 15. Event | — | apps/api (HTTP) → WS clients |
| 16–18. Learning | 0G Storage (Merkle roots as evidence) | LearningBus → peers |

---

## State Storage — Concrete Schema

### SQLite (apps/api)  — the dashboard's read-optimised cache + audit join table

```sql
-- accounts: one per fund operator
CREATE TABLE accounts (
  id            TEXT PRIMARY KEY,        -- uuid
  owner_address TEXT NOT NULL,           -- Privy/Dynamic-managed control wallet
  email         TEXT,
  created_at    INTEGER NOT NULL
);

-- agents: registry, links to KeeperHub workflow + AXL peer
CREATE TABLE agents (
  handle           TEXT PRIMARY KEY,     -- 'prima-cycle', 'prima-scalper'
  account_id       TEXT NOT NULL REFERENCES accounts(id),
  specialty        TEXT NOT NULL,        -- 'crypto-majors'
  style            TEXT NOT NULL,        -- 'cycle' | 'scalper'
  trading_wallet   TEXT NOT NULL,        -- KeeperHub Turnkey address
  keeperhub_workflow_id TEXT NOT NULL,
  axl_peer_id      TEXT,                 -- populated when agent comes online
  axl_port         INTEGER NOT NULL,     -- 9002 for cycle, 9012 for scalper
  status           TEXT NOT NULL,        -- 'idle' | 'monitoring' | 'paused'
  active           INTEGER NOT NULL DEFAULT 0
);

-- decisions: every 0G inference call (BUY / SELL / HOLD), one row per Signal step
CREATE TABLE decisions (
  id              TEXT PRIMARY KEY,
  agent_handle    TEXT NOT NULL REFERENCES agents(handle),
  ts              INTEGER NOT NULL,
  signal          TEXT NOT NULL,          -- 'BUY' | 'SELL' | 'HOLD'
  confidence      REAL NOT NULL,
  reasoning       TEXT NOT NULL,          -- short snippet for the audit row
  chat_id         TEXT NOT NULL,          -- 0G chat_id for verifiability
  tee_verified    INTEGER NOT NULL,       -- 0 or 1
  storage_root    TEXT NOT NULL           -- 0G Storage Merkle root of the full decision blob
);

-- quotes: Uniswap quotes (one per attempted trade)
CREATE TABLE quotes (
  id              TEXT PRIMARY KEY,
  decision_id     TEXT NOT NULL REFERENCES decisions(id),
  amount_in       TEXT NOT NULL,
  amount_out      TEXT NOT NULL,
  route           TEXT NOT NULL,          -- JSON
  price_impact    REAL,
  calldata        TEXT NOT NULL,          -- hex
  ts              INTEGER NOT NULL
);

-- executions: KeeperHub workflow runs
CREATE TABLE executions (
  run_id          TEXT PRIMARY KEY,
  decision_id     TEXT NOT NULL REFERENCES decisions(id),
  workflow_id     TEXT NOT NULL,
  status          TEXT NOT NULL,          -- 'pending' | 'running' | 'completed' | 'failed'
  tx_hash         TEXT,
  gas_used        TEXT,
  retry_count     INTEGER DEFAULT 0,
  logs            TEXT,                   -- JSON array
  started_at      INTEGER NOT NULL,
  finished_at     INTEGER
);

-- trades: settled trades (foreign key target for Trade History view)
CREATE TABLE trades (
  id              TEXT PRIMARY KEY,
  agent_handle    TEXT NOT NULL REFERENCES agents(handle),
  decision_id     TEXT NOT NULL REFERENCES decisions(id),
  execution_run_id TEXT NOT NULL REFERENCES executions(run_id),
  storage_root    TEXT NOT NULL,          -- 0G Storage Merkle root of trade.v1
  fill_amount     TEXT NOT NULL,
  pnl_delta       TEXT,
  ts              INTEGER NOT NULL
);

-- audit_rows: the denormalised join used by the audit modal — one per "trade attempt"
CREATE TABLE audit_rows (
  id              TEXT PRIMARY KEY,
  agent_handle    TEXT NOT NULL,
  outcome         TEXT NOT NULL,          -- 'settled' | 'hold' | 'risk_blocked' | 'execution_failed' | 'tee_failed'
  decision_id     TEXT,
  quote_id        TEXT,
  execution_run_id TEXT,
  trade_id        TEXT,
  axl_broadcast_status TEXT,              -- 'pending' | 'sent' | 'failed'
  axl_broadcast_id TEXT,
  ts              INTEGER NOT NULL
);

-- learnings_received: archive of incoming AXL messages (for trust scoring + audit)
CREATE TABLE learnings_received (
  id              TEXT PRIMARY KEY,
  agent_handle    TEXT NOT NULL,         -- the *receiver*
  from_peer       TEXT NOT NULL,
  topic           TEXT NOT NULL,
  payload         TEXT NOT NULL,          -- raw JSON
  acted_on        INTEGER DEFAULT 0,     -- did this affect a subsequent decision?
  pnl_attribution TEXT,                   -- if acted_on, what was the outcome?
  ts              INTEGER NOT NULL
);

-- learnings_sent: outbox + sent log
CREATE TABLE learnings_sent (
  id              TEXT PRIMARY KEY,
  agent_handle    TEXT NOT NULL,         -- the *sender*
  topic           TEXT NOT NULL,
  payload         TEXT NOT NULL,
  status          TEXT NOT NULL,         -- 'queued' | 'sent' | 'failed'
  evidence_trade_id TEXT,
  ts              INTEGER NOT NULL
);

-- events: append-only stream that drives the WebSocket fan-out
CREATE TABLE events (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_handle    TEXT,
  type            TEXT NOT NULL,         -- 'agent_activated', 'signal_received', 'risk_passed', ...
  payload         TEXT NOT NULL,         -- JSON
  ts              INTEGER NOT NULL
);
```

### 0G KV — agent-owned mutable state

| Key pattern | Type | Mutable | Updated by |
|-------------|------|---------|------------|
| `agent:{handle}:strategy` | JSON | Yes | Reflector loop only |
| `agent:{handle}:positions` | JSON | Yes | Executor (after settle) |
| `agent:{handle}:nav` | JSON array (append) | Yes | Executor (after settle) |
| `agent:{handle}:peers` | JSON map of peer_id → trust score per topic | Yes | Inbox loop (after retroactive P&L attribution) |
| `agent:{handle}:strategy_history` | append-only log of strategy diffs | Yes (append) | Reflector loop |

### 0G Storage (file mode, encrypted) — immutable evidence

| Path | Content | Schema |
|------|---------|--------|
| `agent:{handle}:decisions:{ts}.json` | Full decision blob — input prompt + 0G response + chat_id + TEE attestation | `decision.v1` |
| `agent:{handle}:trades:{ts}.json` | Full trade blob — decision ref + quote + execution result + fill | `trade.v1` |
| `agent:{handle}:reflections:{ts}.md` | Reflection text — the LLM's written critique | markdown |

These files' Merkle roots become the citation tokens stored back into SQLite. The audit modal reads from SQLite for snappy UX, but every field has a "verify on 0G" button that fetches the original from 0G Storage and re-displays the canonical version.

### State Partitioning Rationale

- **SQLite is the read engine.** The dashboard cannot afford 0G round-trips per page load. Every audit field shown in the UI is replicated into SQLite at write time. 0G is the truth; SQLite is the cache.
- **0G KV is the agent's working memory.** It is also where peer trust scores live, because they need to survive process restarts and (post-hackathon) be visible across nodes.
- **0G Storage files are the immutable evidence.** Anyone can re-derive any audit row from the files alone. SQLite can be wiped and rebuilt from 0G if needed.

This three-tier storage is a deliberate architectural choice: **SQLite is replaceable, 0G is canonical.** It keeps the demo snappy without sacrificing verifiability.

---

## Adapter Layer — Interface-Driven Sponsor Integration

### Design rule: every external dependency lives behind a TypeScript interface with a Mock peer.

This rule is what makes the agent runtime testable manually, swappable between dev and prod, and resistant to sponsor SDK churn during the hackathon week.

### Recommended directory layout

```
packages/adapters/src/
├── og-compute.ts           # OGComputeAdapter (interface + RealOGCompute + MockOGCompute)
├── og-storage.ts           # OGStorageAdapter (file + KV under one roof)
├── keeper-hub.ts           # KeeperHubAdapter (workflow + Turnkey wallet read)
├── uniswap.ts              # UniswapAdapter (quote + swap calldata)
├── risk-engine.ts          # RiskEngine (pure)
└── index.ts                # exports

packages/learning-bus/src/
├── interface.ts            # LearningBus interface + Learning type
├── in-memory-bus.ts        # InMemoryBus (EventEmitter)
├── axl-bus.ts              # AXLBus (HTTP client to localhost:9002)
└── index.ts
```

### Interface signatures

```typescript
// og-compute.ts
export interface OGComputeAdapter {
  chat(req: {
    model: 'qwen3.6-plus' | string;
    messages: ChatMessage[];
    response_schema?: object;       // for structured output
  }): Promise<{
    content: string;
    chatID: string;                  // for processResponse verification
    providerAddress: string;
  }>;

  processResponse(
    providerAddress: string,
    content: string,
    chatID: string
  ): Promise<{ valid: boolean; signature?: string }>;
}

// og-storage.ts
export interface OGStorageAdapter {
  uploadFile(blob: Uint8Array, opts: { encrypt: boolean }): Promise<{ rootHash: string; tx: string }>;
  downloadFile(rootHash: string, opts: { decrypt: boolean }): Promise<Uint8Array>;

  kvSet(streamId: string, key: string, value: string): Promise<{ tx: string }>;
  kvGet(streamId: string, key: string): Promise<string | null>;
}

// keeper-hub.ts
export interface KeeperHubAdapter {
  createWorkflow(spec: WorkflowSpec): Promise<{ workflowId: string }>;       // one-time, at provisioning
  triggerWorkflow(workflowId: string, input: TriggerInput): Promise<{ runId: string }>;
  getRunStatus(runId: string): Promise<RunStatus>;
  getOrgWallet(): Promise<{ address: `0x${string}` }>;                       // Turnkey wallet for the agent
}

// uniswap.ts
export interface UniswapAdapter {
  getQuote(req: QuoteRequest): Promise<{
    amountOut: bigint;
    route: string;
    priceImpact: number;
    calldata: `0x${string}`;
    to: `0x${string}`;
    value: bigint;
  }>;
}

// risk-engine.ts  (pure — not async, no Promise)
export interface RiskEngine {
  check(decision: Decision, account: AccountRow, market: MarketSnapshot): RiskResult;
}
type RiskResult = { ok: true } | { ok: false; reason: string; rule: string };

// learning-bus.ts
export interface LearningBus {
  publish(learning: Learning): Promise<void>;
  poll(): Promise<Learning[]>;             // drain buffered messages since last poll
  topology(): Promise<{ peers: PeerInfo[] }>;
  start(): Promise<void>;                   // wire up — for AXLBus, this checks daemon health
  stop(): Promise<void>;
}
```

### Resistance to sponsor API churn

Each adapter has **three** files: the interface, the real implementation, and the mock. When a sponsor SDK breaks (and it will, mid-hackathon), only the real implementation changes. The interface — and therefore every consumer — stays still.

The `Mock*` impls are not test scaffolding; they are first-class development modes. `MockOGCompute` returns deterministic decisions based on the prompt's `marketSnapshot.rsi`, so the agent can be developed end-to-end without spending 0G credits. `MockKeeperHub` simulates a workflow run with a 2-second delay and emits a fake `txHash`. The pattern: **every adapter constructor takes a `mode: 'real' | 'mock'` and the entry script chooses based on `process.env.PRIMA_MODE`.**

### Why RiskEngine is pure (no I/O)

Risk is the most safety-critical component. A pure function makes it (a) trivially auditable by reading the code, (b) impossible to silently fail because a network call timed out, (c) deterministic for replay. Every input it needs (account row, market snapshot) is fetched by the runtime in earlier steps and passed in. **The Risk gate must never depend on a network call.**

---

## Event Bus / WebSocket Fan-Out

### Recommended pattern: HTTP POST `/internal/events` from agent → API server → WS broadcast

```
┌─────────────────┐                    ┌────────────┐                  ┌──────────┐
│  AgentRuntime   │  POST              │  apps/api  │  bun WS publish  │  Browser │
│ (agent-cycle)   ├───────────────────▶│            ├─────────────────▶│   tab    │
│                 │  /internal/events  │  (Hono)    │   subscribe      │          │
└─────────────────┘                    │            │                  └──────────┘
                                       │  ┌──────┐  │
                                       │  │SQLite│  │
                                       │  │events│  │
                                       │  │table │  │
                                       │  └──────┘  │
┌─────────────────┐  POST              │            │                  ┌──────────┐
│  AgentRuntime   ├───────────────────▶│            ├─────────────────▶│  another │
│ (agent-scalper) │  /internal/events  │            │                  │   tab    │
└─────────────────┘                    └────────────┘                  └──────────┘
```

**Why HTTP POST instead of a shared WebSocket from agents to API:**
- HTTP is stateless. Agents don't care if the API is up — they fire-and-forget. If the API is down for 3s during a restart, agents do not block.
- Bun's `fetch` retries trivially. The `apiClient.emit(event)` helper wraps this with a 1-second timeout + retry-once-then-drop policy.
- WS would require maintaining N persistent connections from each agent to the API; not worth the complexity for a 5–10 events/min stream.
- The same `/internal/events` endpoint is reusable when scaling out — agents on remote machines simply need the API URL.

**Server-side fan-out:** Hono with Bun's `Bun.serve()` WebSocket support. One topic per agent (`prima-cycle`, `prima-scalper`) plus one global topic. Bun's native pub-sub API does the fan-out without a per-connection iteration.

```typescript
// apps/api — pseudo-code
app.post('/internal/events', async (c) => {
  const ev = await c.req.json();
  db.run('INSERT INTO events ...', ev);                     // persist
  bunServer.publish(`agent:${ev.agent_handle}`, JSON.stringify(ev));  // fan out
  bunServer.publish(`global`, JSON.stringify(ev));
  return c.json({ ok: true });
});

app.get('/ws',
  upgradeWebSocket(() => ({
    onOpen(ws) { ws.subscribe('global'); },
    onMessage(_, ws) { /* allow client to filter-subscribe */ }
  }))
);
```

**Internal events to emit:**

| Event type | When | Payload (key fields) |
|-----------|------|----------------------|
| `agent_activated` | Agent goes from idle → monitoring | `{ agent, ts }` |
| `monitor_tick` | Each Monitor read (optional, throttled) | `{ agent, snapshot }` |
| `inbox_received` | Inbox drains a peer learning | `{ agent, from, topic }` |
| `signal_received` | After 0G inference returns | `{ agent, signal, confidence, decision_id }` |
| `tee_verified` | After processResponse succeeds | `{ agent, decision_id }` |
| `risk_passed` / `risk_blocked` | After Risk gate | `{ agent, decision_id, reason? }` |
| `quote_received` | After Uniswap quote | `{ agent, quote_id, amount_out }` |
| `execution_started` | KeeperHub run created | `{ agent, run_id }` |
| `execution_settled` | Workflow `completed` | `{ agent, run_id, tx_hash }` |
| `trade_recorded` | After 0G Storage upload | `{ agent, trade_id, storage_root }` |
| `position_updated` | After 0G KV write | `{ agent, positions, nav }` |
| `learning_broadcast` | Broadcaster sends a learning | `{ agent, topic, peers_count }` |
| `reflection_complete` | Reflector finishes | `{ agent, mutation_diff }` |
| `failure` | Any catch block | `{ agent, stage, error }` |

The activity feed in the dashboard subscribes to `global`; agent detail pages subscribe to `agent:{handle}`.

---

## Recommended Project Structure (Bun monorepo)

```
agentic-hedge-fund/
├── package.json                # root workspaces config
├── tsconfig.base.json          # shared TS config
├── apps/
│   ├── api/                    # Hono server + dashboard backend
│   │   ├── src/
│   │   │   ├── index.ts        # Bun.serve entry, Hono app
│   │   │   ├── db.ts           # bun:sqlite + migrations
│   │   │   ├── ws.ts           # WS upgrade + pub-sub
│   │   │   ├── routes/
│   │   │   │   ├── agents.ts
│   │   │   │   ├── trades.ts
│   │   │   │   ├── audit.ts
│   │   │   │   └── internal-events.ts
│   │   │   └── migrations/
│   │   │       └── 001_initial.sql
│   │   └── package.json
│   ├── agent-cycle/            # one process — prima-cycle agent
│   │   ├── src/index.ts        # composes adapters + AgentRuntime, .start()
│   │   ├── .env.example        # AXL_PORT=9002, AGENT_HANDLE=prima-cycle
│   │   └── package.json
│   ├── agent-scalper/          # one process — prima-scalper agent
│   │   ├── src/index.ts        # same shape, different config
│   │   ├── .env.example        # AXL_PORT=9012, AGENT_HANDLE=prima-scalper
│   │   └── package.json
│   └── web/                    # Vite + React (last phase)
│       ├── src/
│       │   ├── main.tsx
│       │   ├── App.tsx
│       │   ├── api/            # fetch helpers, WS hook
│       │   ├── pages/
│       │   │   ├── Overview.tsx
│       │   │   ├── ActivityFeed.tsx
│       │   │   ├── TradeHistory.tsx
│       │   │   └── AgentDetail.tsx
│       │   └── components/
│       │       └── AuditModal.tsx
│       ├── vite.config.ts
│       └── package.json
├── packages/
│   ├── shared/                 # types + Zod schemas + constants + ABIs
│   │   ├── src/
│   │   │   ├── types.ts        # MarketSnapshot, Decision, Trade, Learning
│   │   │   ├── schemas.ts      # Zod
│   │   │   ├── constants.ts    # USDC + WETH addresses on Sepolia
│   │   │   └── abis/
│   │   └── package.json
│   ├── adapters/               # all sponsor SDK wrappers
│   │   ├── src/
│   │   │   ├── og-compute.ts
│   │   │   ├── og-storage.ts
│   │   │   ├── keeper-hub.ts
│   │   │   ├── uniswap.ts
│   │   │   ├── risk-engine.ts
│   │   │   └── index.ts
│   │   └── package.json
│   ├── agent-runtime/          # the AgentRuntime class + loops
│   │   ├── src/
│   │   │   ├── runtime.ts      # AgentRuntime
│   │   │   ├── loops/
│   │   │   │   ├── monitor.ts
│   │   │   │   ├── signal.ts
│   │   │   │   ├── executor.ts
│   │   │   │   ├── reflector.ts
│   │   │   │   ├── inbox.ts
│   │   │   │   └── broadcaster.ts
│   │   │   ├── fsm.ts          # state machine
│   │   │   ├── api-client.ts   # POST /internal/events
│   │   │   └── index.ts
│   │   └── package.json
│   └── learning-bus/           # LearningBus interface + impls
│       ├── src/
│       │   ├── interface.ts
│       │   ├── in-memory-bus.ts
│       │   ├── axl-bus.ts
│       │   └── index.ts
│       └── package.json
├── config/
│   ├── agents.json             # static identity config
│   └── prompts/
│       ├── cycle.md            # personality / system prompt
│       └── scalper.md
├── data/                       # gitignored — SQLite db lives here
│   └── prima.db
├── scripts/
│   ├── dev.sh                  # tmux startup — API + 2 agents + 2 axl daemons
│   └── seed.sh                 # populate accounts/agents in SQLite
└── README.md
```

### Structure rationale

- **`apps/` is process boundary.** Each subfolder is its own runnable Bun process. The number of folders here equals the number of terminals you open.
- **`packages/` is library boundary.** Code shared between processes — runtime, adapters, types — lives here. Workspace dependencies (`"workspace:*"`).
- **`config/` is data, not code.** Agent identities and prompts are JSON/MD so they can be modified without touching TS — important for the "multi-agent ready" claim.
- **`scripts/dev.sh` boots everything.** Single command for the demo: `bun run dev` opens 5 named tmux panes.
- **Adapters and runtime are separate packages** so the runtime never imports a sponsor SDK directly. This forces the interface boundary to be honest.

---

## Build Order — Adapters → Bus → Runtime → Agents → API → UI

This ordering is **derived from dependency direction**, not from feature priority. You cannot test the runtime without the adapters. You cannot ship a second agent without the bus interface. You cannot run a UI without the API.

### Phase ordering implications for the roadmap

**Phase 1 — Plumbing & Single-Agent Single-Sponsor Slice**
- `packages/shared` (types + schemas) — must exist first
- `packages/adapters` interfaces and **mock** implementations for all six adapters
- `packages/risk-engine` — pure, build it now
- `packages/agent-runtime` core scaffold (FSM only, loops empty)
- `apps/api` skeleton: Hono + SQLite + `/internal/events`
- One agent runs end-to-end with all-mock adapters → produces an audit row visible via `curl`

**Phase 2 — Real adapters one at a time**
- Real `OGComputeAdapter` (chat + processResponse) — agent now makes real decisions
- Real `OGStorageAdapter` (file + KV) — decisions and trades persist
- Real `UniswapAdapter` — quotes are real
- Real `KeeperHubAdapter` — execution is real
- `RiskEngine` already pure — no change needed
- LearningBus is still `InMemoryBus` (single agent, no peers yet)
- One agent now does the full real-trade flow

**Phase 3 — Second agent + InMemoryBus**
- `LearningBus` interface formalised; `InMemoryBus` impl already exists
- Spawn `apps/agent-scalper` as second process
- Both agents publish/poll over `InMemoryBus` — but this only works if both agents share a process. **For the cross-process case, you need a tiny in-memory hub server.**
- Recommendation: use a `LocalBusBridge` that runs in `apps/api` and exposes `POST /internal/bus/publish` + `GET /internal/bus/poll/:peer`. `InMemoryBus` becomes `LocalBus` (HTTP client to the bridge). This is genuinely faster to build than wiring two AXL daemons mid-flight, and the interface stays identical.

**Phase 4 — Swap in AXLBus**
- Install Gensyn AXL daemons (one per agent, ports 9002 + 9012)
- Implement `AXLBus` against the daemon HTTP endpoints
- Flip `LEARNING_BUS_IMPL=axl` env var → both agents now talk over real libp2p P2P
- **Zero changes to runtime code.** This is the payoff of the interface.

**Phase 5 — Reflection loop**
- `Reflector` loop activated on hourly cron
- Mutates strategy in 0G KV, appends to strategy_history
- Emits `reflection_complete` event

**Phase 6 — UI**
- `apps/web` Vite + React + Tailwind
- WS connection + REST fetches + audit modal
- Privy/Dynamic email login

### Why adapters first, runtime second, agents third

If you build the runtime against a `MockKeeperHub` first, you have a working mental model. When you replace it with the real adapter, the runtime does not change — only the bytes on the wire. This is also why the Mock impls are not throwaway: they remain the dev-mode default forever, and the demo flips a switch.

### Critical dependency: LearningBus interface before second agent

The biggest mistake would be to spawn the second agent before formalising the bus. You would end up with two agents talking via shared memory or via a hand-rolled HTTP endpoint that you then need to refactor when AXL arrives. **The bus interface is a Phase 1 deliverable.** The implementation can be in-process; the *signature* must be stable.

### Critical dependency: RiskEngine before any execution

Until `RiskEngine.check()` exists, the Executor must refuse to run. This is enforced by the runtime: `if (!this.risk) throw new Error('Risk engine missing')`. **Build Risk before Execute. There is no demo without it.**

---

## UI Architecture (Phase 6 — but plan now)

### Endpoints Hono needs to expose

```
GET  /api/agents                      → list of agents with status, balances, P&L
GET  /api/agents/:handle              → detail (strategy + recent trades + reflection)
POST /api/agents/:handle/activate     → flip active=true (writes to SQLite)
POST /api/agents/:handle/pause        → flip active=false
GET  /api/trades                      → paginated trade rows for history view
GET  /api/audit/:audit_row_id         → full audit chain for the modal
GET  /api/events                      → SSE/JSON stream of recent events (initial fill)
GET  /api/positions/:handle           → positions snapshot
GET  /api/learnings                   → recent AXL learnings sent + received
GET  /api/storage/proof/:root         → proxy 0G Storage download (verify button)
POST /api/auth/privy                  → Privy login callback (UI phase)
```

### WebSocket event types

The same set as `/internal/events` above, gated by topic:
- Subscribe to `global` → all events
- Subscribe to `agent:{handle}` → just that agent

Browser-side, a single `useWS()` hook with topic filter; events update local Zustand/React Query state.

### Privy / Dynamic integration

Privy email login produces an embedded smart wallet. For Prima:
- The **operator's** identity = Privy email + embedded wallet (control wallet, signs dashboard actions).
- The **agent's** trading wallet = KeeperHub Turnkey (separate, owned by the agent's KeeperHub org).
- The bridge: when the operator clicks "Activate Agent," the API writes `agents.active=true` and POSTs to KeeperHub to enable the agent's workflow. The operator's wallet never touches the trading wallet.

This separation means the user never sees a seed phrase, and the agent's keys are protected by Turnkey hardware.

---

## Failure Modes Architecture

### State machine state persists in SQLite — agents resume cleanly after crash

The agent FSM transitions are logged to `agents.status` plus an `audit_rows.outcome` column in SQLite. On boot, `AgentRuntime.resume()` reads the latest audit row for this agent. If it is `pending_settlement` (the runtime crashed mid-execute), the executor's `recoverInflight()` polls KeeperHub for the run_id and reconciles before starting fresh ticks.

### Partial trade detection

Three places where a trade can be "stuck":
1. **0G inference returned but TEE verify failed** → mark decision as `tee_failed`, do not execute. Resume cleanly.
2. **KeeperHub workflow triggered but no settlement yet** → the run_id is in SQLite. On boot, poll status. If `running`, wait. If `failed`, mark audit row as `execution_failed`. If `completed`, hydrate the trade record and continue from step 12.
3. **Trade settled but 0G Storage upload failed** → SQLite has the on-chain truth. Retry upload on next tick. The audit row marks `storage_pending` until the Merkle root lands.

The pattern: **SQLite + 0G run-state IDs are the durable resume points.** No in-memory queue. No PID files.

### KeeperHub unavailable

The agent retries once with exponential backoff (1s → 2s → 4s, max 3 attempts), then marks the audit row `execution_failed` and continues monitoring. The UI shows the failure as part of the audit trail. No silent stalls.

### 0G Compute rate-limited (30 req/min)

The `OGComputeAdapter` has a token bucket. If a Signal step would exceed budget, the agent emits `signal_skipped` and reuses the previous market snapshot decision (HOLD by default). Logged as a normal HOLD with reason `inference_rate_limited`.

### AXL daemon down

`AXLBus.publish` writes to the `learnings_sent` outbox in SQLite with status `queued`. The Broadcaster retries on its next tick. **The trade path is never blocked.** If AXL stays down for the entire demo, learnings still appear in the local SQLite — and the dashboard shows them with status `pending broadcast`.

---

## Architectural Patterns

### Pattern 1: Adapter + Mock-by-default

**What:** Every external dependency lives behind a TypeScript interface, with a real impl, a mock impl, and a `mode` flag in the constructor. The agent runtime never imports a sponsor SDK directly.

**When to use:** Any time a dependency's API can change, fail, or cost money to call. (For Prima: every single sponsor.)

**Trade-offs:**
- Pro: hackathon iteration speed; offline development; resilience to SDK churn.
- Con: a layer of indirection on every call. For 6 adapters that is acceptable; for 60 it would not be.

```typescript
class OGComputeAdapter {
  static create(env: Env): OGComputeAdapter {
    return env.PRIMA_MODE === 'mock'
      ? new MockOGCompute()
      : new RealOGCompute(env.OG_API_KEY, env.OG_PROVIDER);
  }
}
```

### Pattern 2: Single-tick Sequential State Machine

**What:** The trade loop runs all phases sequentially in one event-loop tick. No internal concurrency. State transitions are logged. A `busy` flag prevents reentry.

**When to use:** When state correctness matters more than throughput. Trading, billing, settlement — anywhere a duplicated action causes loss.

**Trade-offs:**
- Pro: easy to reason about; trivially auditable; resume-safe.
- Con: an agent makes at most one decision per tick (10s). Fine for this domain — markets do not move faster than the agent can think.

### Pattern 3: Append-only event stream → derived dashboards

**What:** Every interesting transition emits an event. Events are persisted to `events` table and broadcast over WS. The dashboard derives all live views from the event stream + summary tables.

**When to use:** Any system where users want a real-time activity feed. Avoids cache invalidation complexity.

**Trade-offs:**
- Pro: linear, replayable, debuggable. Reconstructing what happened is trivial.
- Con: you have two sources of truth (events table + summary tables). Discipline required to keep them aligned (always update them in the same SQLite transaction).

### Pattern 4: Three-tier storage (SQLite + 0G KV + 0G Storage)

**What:** SQLite for read-fast cache, 0G KV for mutable agent state, 0G Storage for immutable evidence. Each layer has a clear write owner.

**When to use:** When the system needs both UI snappiness and verifiable audit. Most "auditable AI" systems pick one and lose the other; tiering is the way out.

**Trade-offs:**
- Pro: dashboard is fast; 0G is canonical; layers are independently rebuildable.
- Con: three places to write means three places to fail. Mitigated by always writing to SQLite first (which is local and atomic), then to 0G (which is networked and may retry).

### Pattern 5: Interface-first Bus Swap

**What:** Cross-agent communication has one interface (`LearningBus`), and the implementation is an env-var flag. `InMemoryBus` for dev, `AXLBus` for demo.

**When to use:** Any time you depend on infrastructure you cannot run locally early in the project. Defer the integration; ship the interface.

**Trade-offs:**
- Pro: unblocks 90% of the work without the hard dependency.
- Con: if the interface is wrong, the swap will be painful. Bias toward making the interface mirror the real protocol's shape — for AXL, that means modelling `publish` + `poll` (not `subscribe` callbacks), because AXL's `/recv` is pull-based.

---

## Scaling Considerations

| Scale | Architecture Adjustments |
|-------|--------------------------|
| 2 agents on one laptop (MVP) | Current design — five processes locally. |
| 4–6 agents on one VM | Same design. Add a `dev.sh` that spawns N agent processes from the agents.json registry. AXL daemons one per agent on incrementing ports. Memory: ~80MB × N. |
| N agents on N machines | Each VM runs one agent + one AXL daemon + one local-API-replica. The AXL daemons form a real libp2p mesh. The dashboard `apps/api` becomes the single read-side aggregator with agents POSTing `/internal/events` over WAN. SQLite stays in apps/api — at this scale, it is still fine for the dashboard read path. |
| 100+ agents | Replace SQLite with Postgres for the dashboard backend. Replace `/internal/events` POST with a queue (Redis Streams / NATS). The agent runtime itself does not change — adapters absorb the swap. AXL handles 100s of peers natively. |

### First bottleneck: `/internal/events` HTTP POST

At ~5 events per agent per minute, two agents produce 10 events/min — trivial. At 100 agents producing 100 events/min each, it is 10K events/min — still trivial for Hono on Bun, but the SQLite event-table inserts become contended. The fix is batched inserts on the API side, not architectural.

### Second bottleneck: 0G Storage upload latency

Each trade uploads a file (decision blob + trade blob = 2 uploads). If 0G upload takes ~3s, and the agent ticks every 10s, that's 30% of a tick spent on uploads. **Solution: push the upload to a Promise that the next tick observes, not block on it.** The Merkle root is the only thing the audit row needs; the file body can land asynchronously. This is already handled by the "write SQLite first, then 0G" rule.

---

## Anti-Patterns

### Anti-Pattern 1: AXL on the trade path

**What people do:** Wait for peer ack / quorum before deciding.

**Why it's wrong:** Adds variable latency. Creates groupthink. Single peer outage stalls the trade. None of these are properties you want in autonomous trading.

**Do this instead:** AXL is async post-trade only. Agents read peer learnings *between* ticks (via the Inbox loop), never *during* a decision.

### Anti-Pattern 2: Letting the AI execute directly

**What people do:** Wire the LLM output straight into a swap call.

**Why it's wrong:** No risk gate. Hallucinated parameters. Broken JSON. Confidence > 100%. Position size 10000x balance.

**Do this instead:** **AI suggests. Prima validates. KeeperHub executes.** The `RiskEngine` is the unbreakable gate. Every adversarial input the LLM can produce must be rejected by the engine.

### Anti-Pattern 3: One process for everything

**What people do:** Single Bun script that runs API + both agents + spawns daemons.

**Why it's wrong:** A crash in one agent kills the dashboard. AXL daemon identities collide. Logs interleave. Restart-iterate cycle takes the whole system down.

**Do this instead:** Process-per-agent + API as a separate process. Five terminals. `concurrently` or `tmux` for orchestration.

### Anti-Pattern 4: Direct sponsor SDK imports in the runtime

**What people do:** `import { ZGCompute } from '@0g/sdk'` inside `signal.ts`.

**Why it's wrong:** The runtime now knows the SDK shape. SDK update breaks the runtime. Cannot mock for offline dev. Cannot swap providers.

**Do this instead:** Adapters package is the only place sponsor SDKs are imported. Runtime imports `OGComputeAdapter` interface, never the concrete SDK.

### Anti-Pattern 5: Storing trade state only in 0G

**What people do:** Skip SQLite, treat 0G as both truth and read source.

**Why it's wrong:** Every dashboard render makes 0G round-trips. Audit modal opens take 5–10s. UI feels broken.

**Do this instead:** Three-tier storage. SQLite for reads, 0G for canonical truth. Replicate the displayed fields into SQLite at write time.

### Anti-Pattern 6: WebSocket from agents to API

**What people do:** Open a persistent WS from each agent to the API server.

**Why it's wrong:** Connection state to manage. Reconnect logic in the agent. Backpressure. None of this is needed for ~10 events/min.

**Do this instead:** HTTP POST `/internal/events`. Stateless. Trivial retry. No reconnect.

### Anti-Pattern 7: Building UI before backend is settled

**What people do:** Start the React app in week 1.

**Why it's wrong:** UI requires stable API contracts. Backend churn during week 1 means three UI rewrites. UI is also the part most likely to be cosmetic-tweaked at the last moment.

**Do this instead:** UI is Phase 6. Agent runtime + adapters + audit chain validated end-to-end via curl/Postman first. UI gets one clean week of focused build.

---

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| **0G Compute** | HTTPS via TypeScript SDK; `broker.inference.chat()` + `broker.inference.processResponse(provider, content, chatID)`. Returns `chatID` from `ZG-Res-Key` header. | Rate limit ~30 req/min. Token bucket in adapter. Batch reflections. Verified via [docs.0g.ai/build-with-0g/compute-network](https://docs.0g.ai/build-with-0g/compute-network/inference). |
| **0G Storage (file)** | TypeScript SDK: `indexer.upload(file, rpc, signer, { encryption: { type: 'aes256', key } })` returns `{ tx, rootHash }`. `indexer.downloadToBlob(rootHash, { proof: true, decryption: { symmetricKey } })`. | Encrypt client-side. Store roots in SQLite. Verified via [docs.0g.ai/developer-hub/building-on-0g/storage/sdk](https://docs.0g.ai/developer-hub/building-on-0g/storage/sdk). |
| **0G Storage (KV)** | `Batcher` for set: `batcher.streamDataBuilder.set(streamId, key, value); await batcher.exec()`. `KvClient.getValue(streamId, base64Key)` for reads. | KV is mutable. Confirmed by docs. |
| **KeeperHub** | MCP server (preferred) or REST. Workflow primitives: create, trigger, getRun. Turnkey wallet read via `getOrgWallet()`. | Per-agent workflow created at provisioning. Webhook-callable for trigger. Confidence: MEDIUM (docs.keeperhub.com unreachable from WebFetch but search results confirm MCP + Turnkey pattern). |
| **Gensyn AXL** | HTTP to `localhost:9002` (cycle) and `localhost:9012` (scalper). `POST /send`, `GET /recv`, `GET /topology`, `POST /mcp/{peer_id}/{service}`, `GET/POST /a2a/{peer_id}`. Pull-based receive. | Multi-daemon supported via distinct `api_port` + `tcp_port`. Verified via [docs.gensyn.ai/tech/agent-exchange-layer](https://docs.gensyn.ai/tech/agent-exchange-layer). |
| **Uniswap (Sepolia)** | Quoter contract via `viem`. SwapRouter calldata via `@uniswap/sdk-core` + `@uniswap/v3-sdk`. | Pre-test the USDC/WETH route — Sepolia liquidity is thin. Mitigation in PRD. |
| **Sepolia RPC** | `viem` public client. Free public RPC for reads; Alchemy for reliability. | Used for balance reads only — KeeperHub handles the actual tx submission. |
| **Privy / Dynamic** | React SDK in `apps/web`. Email login → embedded wallet. | UI phase only. Operator's control wallet, NOT the agent's trading wallet. |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| `apps/agent-*` ↔ `apps/api` | HTTP POST `/internal/events` | Stateless. Fire-and-forget retry-once-then-drop. |
| `apps/web` ↔ `apps/api` | HTTP REST + WebSocket | REST for fetches, WS for activity feed |
| `apps/agent-cycle` ↔ `apps/agent-scalper` | Through `LearningBus` (InMemoryBus → AXLBus) | Never direct. Always through the bus |
| `agent-runtime` ↔ adapters | Constructor injection | Adapters never imported as singletons |
| `agent-runtime` ↔ `risk-engine` | Pure function call | Synchronous, no I/O |
| `apps/api` ↔ SQLite | `bun:sqlite` (in-process) | Single-writer model — only API process writes |

---

## Quality Gate Self-Check

- [x] Components clearly defined with boundaries — see Component Responsibilities table
- [x] Data flow direction explicit (numbered sequence diagram) — 18 numbered steps
- [x] Build order implications explicitly noted (which adapter first, etc.) — see Build Order section
- [x] Process topology decision recommended with reasoning — process-per-agent, with table
- [x] State partitioning between SQLite / 0G KV / 0G Storage spelled out — see State Storage section
- [x] LearningBus interface signature included — see Adapter Layer / Interface signatures

---

## Sources

### HIGH Confidence

- [Gensyn AXL — Agent Exchange Layer](https://docs.gensyn.ai/tech/agent-exchange-layer) — daemon endpoints, multi-port multi-daemon support, pull-based `/recv`, `localhost:9002` default
- [0G Storage SDK](https://docs.0g.ai/developer-hub/building-on-0g/storage/sdk) — `indexer.upload`, `indexer.downloadToBlob`, AES-256 encryption, `Batcher` for KV, `KvClient.getValue`
- [Bun WebSocket docs](https://bun.com/docs/runtime/http/websockets) — pub-sub via `Bun.serve()`
- [Hono WebSocket helper](https://hono.dev/docs/helpers/websocket) — `upgradeWebSocket` adapter for Bun
- [bhvr — Bun + Hono + Vite + React monorepo template](https://github.com/stevedylandev/bhvr) — exact stack reference

### MEDIUM Confidence (verified across multiple sources, but no single canonical doc)

- [0G Compute inference SDK signatures](https://docs.0g.ai/developer-hub/building-on-0g/compute-network/sdk) — `broker.inference.processResponse(providerAddress, content, chatID)`. The chatID comes from `ZG-Res-Key` response header.
- 0G TEE attestation flow — confirmed via [globenewswire announcement March 2026](https://www.globenewswire.com/news-release/2026/03/06/3250768/0/en/0G-Introduces-Sealed-Inference-Cryptographically-Private-AI-Where-Every-Response-Is-Verified-Inside-a-Hardware-Enclave.html) and [0G Inference Provider docs](https://docs.0g.ai/build-with-0g/compute-network/provider)
- KeeperHub MCP server + Turnkey wallet model — [KeeperHub Overview](https://docs.keeperhub.com/) and [KeeperHub OpenAgents prize page](https://ethglobal.com/events/openagents/prizes/keeperhub). Direct doc fetch was 403; pattern confirmed via search results.

### From PROJECT.md / Helix PRD / Prima PRD

- Project commits, sponsor stack assignments, agent matrix, two-agent reasoning, three-tier storage philosophy, risk gate principle ("AI suggests, Prima validates, KeeperHub executes")
- Helix PRD §7 — five-loop runtime structure (extended here to seven for the cleaner Inbox/Broadcaster split)
- Prima PRD §8 — agent state flow (Idle → Monitoring → Signaling → Risk → Quoting → Executing → Settled → Broadcasting → Monitoring)

### LOW Confidence (flagged for validation during Phase 1)

- Exact KeeperHub workflow API surface (REST endpoints vs MCP tool names) — needs hands-on once API keys are issued
- Whether 0G inference's response schema enforcement is strict JSON-mode or best-effort — needs first call to confirm
- Whether AXL daemon needs a registration step on startup or auto-bootstraps — needs first install

---

*Architecture research for: Prima — autonomous AI trading agent system*
*Researched: 2026-04-30*

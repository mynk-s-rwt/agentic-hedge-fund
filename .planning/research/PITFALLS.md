# Pitfalls Research

**Domain:** Autonomous AI trading agents on Sepolia using 0G (Compute + Storage) + KeeperHub (execution + Turnkey wallets) + Gensyn AXL (P2P learning bus), Bun runtime, Uniswap V3 as DEX, single pair (USDC/WETH), 5-day hackathon build for ETHGlobal OpenAgents 2026.
**Researched:** 2026-04-30
**Confidence:** HIGH for Galileo testnet limits, KeeperHub prize structure, Yggdrasil/AXL networking, Bun crypto compatibility, Uniswap Sepolia liquidity. MEDIUM for current 0G model availability (changes frequently — must re-verify on day 1) and KeeperHub Turnkey provisioning latency (no public timing data).

> **Phase mapping note.** PROJECT.md does not enumerate seven explicit phases. The pitfalls below map to the build sequence implied by both PRDs:
>
> - **Phase 0** — Setup (env, faucets, sponsor accounts, Bun/Hono skeleton)
> - **Phase 1** — Single agent end-to-end (`prima-cycle` only): 0G Compute + 0G Storage + Uniswap quote + KeeperHub execute + audit trail
> - **Phase 2** — Self-reflection loop (KV mutation, hourly cron, constrained schema)
> - **Phase 3** — Second agent (`prima-scalper`) + `InMemoryBus` cross-agent learnings
> - **Phase 4** — Swap `InMemoryBus` for `AXLBus` (real Gensyn AXL daemon)
> - **Phase 5** — Trust scoring + retrospective P&L attribution
> - **Phase 6** — UI (Privy/Dynamic auth, dashboard, audit modal)
> - **Phase 7** — Demo polish (FEEDBACK.md, fallback recording, synthetic event triggers)

---

## Critical Pitfalls

### Pitfall 1: 0G Compute rate-limited mid-demo

**What goes wrong:**
0G Compute Galileo testnet enforces 30 req/min sustained per user, 5 burst, 5 concurrent. Two agents on a 60-second decision tick — plus reflections, plus retries on transient failures, plus the demo running scripted scenarios — easily breaches the burst cap during the first 60 seconds of a demo when judges are watching. The Helix PRD already flags this as Medium likelihood. A 429 mid-demo looks like the agent froze.

**Why it happens:**
Devs benchmark in dev where calls are sparse, then activate two agents at once during the demo while also clicking "trigger synthetic vol event" which fires a reflection. Burst cap exceeded inside a 10-second window. No client-side throttle exists by default.

**How to avoid:**
- Wrap every 0G Compute call in a token-bucket limiter (5 burst, 30/min sustained) with `p-queue` or hand-rolled. Globally shared across both agents.
- Cache the most-recent decision context for a configurable TTL (e.g., 30s) — re-use if market state hasn't moved >X bps.
- Budget the demo: at most 5 inference calls in the live 3-minute flow. Pre-record reflections from earlier in the day; replay them in the AXL bus visualization.
- Catch 429 explicitly. On 429, return cached last decision and log "throttled" in the audit trail — do not silently fail.
- Wallet for compute MUST have buffer of 0G (faucet drips 0.1/day per wallet). Pre-fund 2x what you expect to burn.

**Warning signs:**
- Dev logs showing 429 even once in normal operation
- Decision latency visibly spiking >2s when both agents tick simultaneously
- Reflection cron running adjacent to a tick (back-to-back inference)

**Phase to address:** Phase 1 (build the limiter into the inference adapter from day 1, not retrofit it).

---

### Pitfall 2: TEE attestation blocks the trade loop

**What goes wrong:**
`processResponse(chatID)` is the call that verifies the TEE signature on a 0G Compute response. If implemented synchronously inside the trade loop, total latency = inference call + attestation verify + Storage upload + KV update + Uniswap quote + KeeperHub call. On a slow round, this can stretch toward 8-15s. Demo dead-time. Worse: a transient verifier failure aborts an otherwise valid trade.

**Why it happens:**
The natural reading of "verify attestation" is "check it before we trust the answer," so devs put it on the synchronous path. But for a hackathon demo, the attestation is for the audit trail, not for trade-time gating.

**How to avoid:**
- Treat `processResponse(chatID)` as part of the **audit-write path**, not the trade-decision path. The trade fires on the unverified response; the verification happens in parallel and is attached to the trade record before that record is sealed in 0G Storage.
- If verification fails, mark the trade record `tee_attestation.valid = false` and surface a warning in the audit modal — do not unwind the onchain trade.
- For the demo, time the full end-to-end attestation flow and budget; if it exceeds 3s p99, kick verification fully async and show a "verifying..." spinner in the audit modal that resolves after settlement.

**Warning signs:**
- Trade loop p99 latency >5s
- Demo runs where the dashboard freezes on "Signaling" for >3s
- Failed attestations causing trade aborts (look for unwound positions in test runs)

**Phase to address:** Phase 1 — bake into the `0g-compute` adapter from the start.

---

### Pitfall 3: 0G model the agent depends on disappears

**What goes wrong:**
0G's docs explicitly state "the provider and model catalog changes frequently." The Helix PRD references `qwen3.6-plus`. Between code freeze and demo day, the provider may go offline, change pricing tier, or be deprecated. The agent hard-codes `model: "qwen3.6-plus"` and falls over.

**Why it happens:**
Hardcoded model name is the path of least resistance. Devs don't think to check the live catalog before demo day.

**How to avoid:**
- Resolve the model at startup via `await broker.inference.listService()` — pick the first matching model from a *priority list* (e.g., `["qwen3.6-plus", "deepseek-chat-v3", "gpt-oss-120b"]`).
- Log the resolved model + provider + price in the agent's startup banner. If price has changed, fail loudly so you re-budget.
- Run the catalog probe at startup AND on every 429/5xx — if the chosen model errors persistently, fall back to the next in the list automatically.
- Day-of: re-verify model availability ONE HOUR before the demo via `0g-compute-cli inference list-providers`.

**Warning signs:**
- A `listService()` call returning an empty array or a different shape than expected
- Recent commits to `0g-serving-broker` tagging breaking changes
- Discord chatter about a provider outage

**Phase to address:** Phase 0 (write the resolver) and Phase 7 (re-verify on demo day).

---

### Pitfall 4: 0G Compute returns malformed JSON instead of a structured decision

**What goes wrong:**
0G Compute is OpenAI-compatible but does not natively guarantee strict JSON Schema enforcement the way `gpt-4o-2024-08-06` does (which scores 100% on schema-match evals). The agent expects `{action: "BUY"|"SELL"|"HOLD", confidence: 0..1, reasoning: string}` but gets prose, code-fenced JSON with explanatory preamble, or a hallucinated `action: "BUY_AND_HEDGE"`. Risk validator sees garbage and aborts. Agent looks broken.

**Why it happens:**
Devs assume "use a smart prompt" suffices, then under-test the parser against actual model outputs. The TEE wrapper does not change parsing behavior — the LLM underneath still hallucinates.

**How to avoid:**
- Use `Zod` (or similar) to define the decision schema once. Wrap the parser in a defensive function: extract first JSON code-block, try `JSON.parse`, validate against schema, retry once with a stricter prompt, default to `HOLD` with reasoning="parse_failure" on second failure.
- Constrain the action enum to exactly `["BUY", "SELL", "HOLD"]` — anything else is a parse failure.
- Confidence MUST be `[0, 1]` — clamp; flag suspicious 0 or 1 values.
- Log every parse failure to a separate stream — count them; if >5% of calls in dev, the prompt is broken.
- Pre-bake 5–10 example prompts in `prompts/cycle.md` and `prompts/scalper.md` that have been validated to produce parseable JSON across the candidate models.

**Warning signs:**
- Manual smoke test: 10 inference calls, count parse failures. >0 means fix the prompt before moving on.
- HOLD rate suddenly spikes (parse failures defaulting to HOLD)
- Agent making no trades in a market that should be acting

**Phase to address:** Phase 1 — bake schema-validating parser into the inference adapter day one.

---

### Pitfall 5: Storage write latency in the synchronous trade loop

**What goes wrong:**
0G Storage file writes (encrypted, Merkle-rooted, decentralized) are not free or instant. If `agent.executeTrade()` does `await storage.writeTradeRecord(...)` before returning, every trade waits for a multi-second storage upload before the dashboard updates. Worse: storage failure aborts the trade entirely even though execution succeeded.

**Why it happens:**
Audit trail completeness is treated as a precondition for trade success. Devs reason: "if the audit isn't stored, the trade never happened." Wrong direction — if the trade settled onchain, the audit MUST be stored eventually, but storage failure does not unwind the trade.

**How to avoid:**
- Storage writes are fire-and-forget with retry queue. Trade loop returns as soon as KeeperHub confirms tx hash.
- Two-phase audit record: (a) immediately write a SQLite row with all known data + `storage_status: "pending"`; (b) async worker uploads to 0G Storage, gets Merkle root, updates the SQLite row to `storage_status: "stored", merkle_root: ...`.
- Audit modal reads from SQLite first, hydrates with 0G Storage proof links if present. Pending storage is shown with a "verifying..." badge.
- Storage write failures retry with exponential backoff, max 5 attempts. After max, mark `storage_status: "failed"` and alert the operator console — but the trade itself is unaffected.

**Warning signs:**
- Trade loop p95 latency >3s
- Audit modal occasionally missing 0G Storage proof
- Tx hash visible on dashboard but Merkle root takes >10s to appear

**Phase to address:** Phase 1 (fire-and-forget pattern from start) and Phase 7 (verify async storage paths actually complete during a 3-minute demo).

---

### Pitfall 6: 0G Storage SDK breaks under Bun

**What goes wrong:**
The 0G Storage TypeScript SDK imports `fs` and `crypto` at load time and uses `fs.appendFileSync` for downloads. Bun is 99.7% Node.js-compatible but `node:crypto` has known edge cases around legacy OpenSSL APIs; native bindings (any C++ addon) won't load at all in Bun. The SDK might import fine, then throw at first call, deep in Phase 1.

**Why it happens:**
"Bun is Node-compatible" gets read as "Bun runs all Node packages." The 0.3% gap lives exactly where wallet libraries and storage SDKs operate.

**How to avoid:**
- **Day 0 spike (before any agent code):** spin up a 30-line script that does `ZgFile.fromFilePath()` + upload + `kvBatcher.set()` + `kvClient.get()` under Bun. If anything fails, abandon Bun for the storage module specifically and run a thin Node sidecar over HTTP just for storage operations.
- If Bun fails on storage but works elsewhere: spawn a small Node child process at agent boot, expose `/storage/file/write`, `/storage/kv/set`, `/storage/kv/get` over `localhost:9101`. Agent calls it. Same pattern as `LearningBus` — abstraction wins.
- Pin Bun to a known-good version (e.g., `bun@1.2.6+`) per `package.json` engines.
- Always test under the actual demo runtime (Bun) — never assume Node behavior.

**Warning signs:**
- `Cannot find module 'fs'` style errors on first storage call
- Subtle hash mismatches between Bun's crypto and Node's (Bun tests use BoringSSL)
- Native `.node` files in `node_modules/@0glabs/*` (binary search the dir)

**Phase to address:** Phase 0 (spike), Phase 1 (committed pattern).

---

### Pitfall 7: Encryption key for 0G Storage lost or rotated mid-demo

**What goes wrong:**
Trade records and reflections are encrypted client-side with AES-256 (32-byte symmetric key). If that key is in `.env` and the dev rebuilds the agent with a new key (because they regenerated `.env` from `.env.example`, rotated for "security," or set up a fresh dev box), every prior trade record is unreadable. The Merkle root in the AXL learning still points at it but no one can decrypt the evidence. Audit trail breaks.

**Why it happens:**
Encryption keys are treated as ephemeral secrets like API keys. They are not — they are a one-way commitment to the data you've already written.

**How to avoid:**
- Encryption key is derived deterministically from a stable per-agent secret + agent handle (e.g., `HKDF(MASTER_KEY, "agent:" + handle + ":storage")`) so a wipe of `.env` followed by re-paste of `MASTER_KEY` recovers all prior data.
- `MASTER_KEY` lives in 1Password / shared team vault, NOT in `.env` committed by accident.
- The agent emits its derived key fingerprint at startup so you can spot a key change immediately.
- ECIES (secp256k1) for cross-agent encrypted broadcasts; AES-256 for self-only file storage. Don't conflate the two.

**Warning signs:**
- After a fresh `git clone`, prior trades show "decryption failed" in audit modal
- Key fingerprint at startup differs from yesterday's
- A teammate runs the agent with their own `.env` — different fingerprint

**Phase to address:** Phase 1 (set up key derivation from day 1), Phase 7 (never rotate before demo day).

---

### Pitfall 8: KeeperHub workflow creation latency on agent provisioning

**What goes wrong:**
Each agent needs a per-agent KeeperHub workflow (trade workflow at minimum, plus reflection cron and broadcast cron). Each workflow needs a Turnkey-secured wallet provisioned at creation. If provisioning is non-trivial (e.g., minutes per workflow) and you're spinning up two agents during the demo, dead time during "Activate Agent" click.

**Why it happens:**
Devs assume "create workflow" is sub-second. KeeperHub creates a Turnkey enclave wallet in the process — a real cryptographic operation, not a database insert.

**How to avoid:**
- Create both agents' workflows ONCE during Phase 0 setup. Bake the workflow IDs and wallet addresses into `config/agents.json`. Demo "Activate Agent" should *not* trigger workflow creation — it should set a flag in SQLite and unpause an already-existing workflow.
- Pre-fund both Turnkey wallets with test USDC and Sepolia ETH before the demo day. Verify balances ONE HOUR before demo.
- If KeeperHub workflow creation is verifiably fast (<3s) in dev, you can afford to expose it in the UX. Don't assume — measure first.
- Have a backup: if KeeperHub provisioning fails on demo day, skip account creation in the demo flow and show pre-created agents directly.

**Warning signs:**
- Workflow creation API takes >5s in dev
- Wallet address returned but not actually funded for several minutes
- HTTP timeouts on workflow create

**Phase to address:** Phase 0 (provision workflows) and Phase 7 (demo flow shortcut).

---

### Pitfall 9: Choosing the wrong KeeperHub interface (MCP vs REST vs CLI)

**What goes wrong:**
KeeperHub offers three integration paths: MCP server, REST API, CLI. MCP is built for Claude/agentic clients with natural-language workflow generation. For an autonomous backend service that creates workflows once at provisioning and triggers them via webhook, MCP is over-architected. REST is the right tool. Picking MCP because "we're building an agent" creates avoidable latency, an extra service to host, and harder debugging.

**Why it happens:**
"Agent" + "MCP" sound semantically aligned. Devs reach for MCP without examining the actual call shape (one-shot vs continuous tool-use loop).

**How to avoke:**
- For Prima's agent runtime: REST. Fixed, finite set of operations (create workflow once, trigger workflow many, fetch workflow state). MCP adds a translation layer for nothing.
- Reserve MCP for the *operator console* if/when you let a human supervise via Claude — that's the right MCP use case.
- CLI is for development setup only — not in the runtime.
- Document this decision in `STACK.md` so a future contributor doesn't refactor toward MCP "for consistency."

**Warning signs:**
- Need to keep an MCP server process running just to call workflows from the agent
- "Why is the agent doing tool-use to call its own workflow?" feeling

**Phase to address:** Phase 0 (decide and document), Phase 1 (build the REST adapter).

---

### Pitfall 10: KeeperHub webhook authentication missed or mis-implemented

**What goes wrong:**
KeeperHub triggers workflows via webhook (HTTP POST to your Hono backend). Webhook payloads carry HMAC signatures that prove they came from KeeperHub. If signature verification is skipped or implemented as a stub, anyone on the internet can fire a fake "execution complete" payload. In dev that's fine; in production or even in a public-facing demo URL, that's a real attack surface.

**Why it happens:**
HMAC verification feels like a "harden later" task. The webhook works without it. Devs ship without it.

**How to avoid:**
- Use the official KeeperHub webhook signature scheme (HMAC-SHA256 over the raw body with a shared secret). Verify on EVERY webhook receive — non-negotiable.
- Reject with 401 + log on signature mismatch.
- Idempotency: include the workflow run ID as a key in a SQLite `processed_webhooks` table; reject duplicates with 200 (so KeeperHub doesn't keep retrying).
- For dev: use a local-only secret. For demo: rotate to a strong secret, store in `.env`, never commit.

**Warning signs:**
- Webhook handler ignores `x-keeperhub-signature` header
- No idempotency key checked
- Same trade appears twice in the audit log

**Phase to address:** Phase 1 (do this right the first time).

---

### Pitfall 11: KeeperHub auto-gas estimation wrong on Sepolia

**What goes wrong:**
KeeperHub does chain-specific gas defaults but Sepolia gas oracles are unreliable — base fee can spike during testnet validator hiccups. The auto-gas may estimate too low, transaction sits in mempool for minutes during the demo, "Executing" state freezes.

**Why it happens:**
Sepolia is a testnet; gas market signals are noisy. KeeperHub's defaults are tuned for mainnet predictability.

**How to avoid:**
- Use KeeperHub's gas override for the demo if available — set `maxFeePerGas` to 2x current Sepolia base fee, `maxPriorityFeePerGas` to a generous tip (e.g., 2 gwei).
- Pre-warm gas: 30 minutes before the demo, do a no-op transaction to confirm Sepolia is healthy and current gas is reasonable.
- Have a "test mode" toggle in your config that pumps gas higher just for demo runs.
- If KeeperHub has a "fast" priority class, use it for demo workflows.

**Warning signs:**
- Sepolia base fee >5 gwei (check via Blockscout or Etherscan)
- Pending transactions in your test wallets sitting >30s
- KeeperHub workflow run state stuck in "Executing" >60s

**Phase to address:** Phase 1 (parameterize gas), Phase 7 (pre-flight check).

---

### Pitfall 12: Forgetting the FEEDBACK.md (KeeperHub track is forgiving but writeup matters)

**What goes wrong:**
**Confidence: HIGH (verified via ETHGlobal prize page).** KeeperHub does *not* require `FEEDBACK.md` for the main prize — main submission needs a working demo, public repo, README, and brief writeup. There is a *separate* feedback bounty open to any KeeperHub-using team that submits specific, actionable feedback (UX/UI friction, reproducible bugs, doc gaps, feature requests). Generic praise disqualifies. Teams that win the main prize but skip the feedback bounty leave money on the table.

**Why it happens:**
Devs read "FEEDBACK.md required" in old hackathon notes and either skip it (assuming it's optional) or write generic "thanks, great product" filler that doesn't qualify.

**How to avoid:**
- Keep a running `FEEDBACK.md` from Phase 0 onward — every time a doc gap, bug, or friction point hits the team, add one bullet with reproducer + specific suggestion. By demo day you have a real document, not a Day 5 scramble.
- Sections: "Documentation gaps," "UX friction," "Reproducible bugs (with code)," "Feature requests."
- Aim for 8-15 specific items. Each cites a file/line/UI element.
- Submit `FEEDBACK.md` in repo root — same place graders look first.

**Warning signs:**
- Feedback file empty until day 5
- Items read like "your docs are great!"
- No reproducer for bug claims

**Phase to address:** Phase 0 onward (continuous), finalize Phase 7.

---

### Pitfall 13: AXL daemon installation friction blocks Phase 4

**What goes wrong:**
AXL is a Go binary that needs to be `make build`'d, then run with an ed25519 key, then peered with the other agent's node. On macOS, the Yggdrasil layer underneath wants TUN — though gvisor/tcp removes that requirement, devs can still hit codesigning issues on Apple Silicon, network entitlement prompts, or firewall blocks. Phase 4 (swap `InMemoryBus` → `AXLBus`) burns half a day on environment fights.

**Why it happens:**
Yggdrasil-based stacks are not standard developer tooling. The standalone-mode (no system TUN, no root) is documented but unfamiliar.

**How to avoid:**
- The `LearningBus` interface in PROJECT.md is exactly the right insurance. Until Phase 4, every demo flow works on `InMemoryBus` — the multi-agent learning loop is fully validated before AXL enters the picture.
- Phase 4 day 1: ONE person runs `make build` on the AXL binary on their dev machine, gets two nodes peering on `localhost:9002` and `localhost:9003`, sends a test message. If that fails by lunch, re-scope: AXL becomes a single-node "mock" that just records the broadcast in SQLite, and the demo narrative becomes "agent broadcasts an AXL event" without showing peer-to-peer reception. The trade still settles; AXL is post-trade.
- Pre-build binaries on the team's macOS + Linux machines BEFORE Phase 4 so day-of builds aren't blocked by Go version mismatch.
- Have an Yggdrasil/AXL config file checked in (`config/axl-node-{cycle,scalper}.json`) with both nodes' static peer entries.

**Warning signs:**
- `make build` fails on Apple Silicon (CGO issues)
- AXL node starts but `/topology` returns empty after 30s (peer discovery failed)
- macOS firewall popup the moment AXL starts (drop the popup, AXL will quietly fail)

**Phase to address:** Phase 4 (planned switch), with Phase 0 prep (pre-build binaries).

---

### Pitfall 14: Two AXL nodes on one machine — port collision

**What goes wrong:**
Both `prima-cycle` and `prima-scalper` running on the same dev machine both try to bind `localhost:9002`. One wins, the other crashes. The "two-agent demo" becomes a "one-agent demo with a confused crash log."

**Why it happens:**
The AXL docs default port (9002) is the obvious choice. Devs miss that this is per-node config, not a global constant.

**How to avoid:**
- Each agent's AXL node gets its own port from config: `agent.axl_port = 9002` for cycle, `9003` for scalper.
- Each agent process reads its agent ID from env/CLI arg and binds the configured port.
- Different `node-config.json` per agent — `config/axl-cycle.json` and `config/axl-scalper.json`. Each lists the OTHER node as a static peer using `tls://127.0.0.1:9003` style URI.
- Pass the AXL endpoint URL into the agent as env: `AXL_LOCAL_URL=http://localhost:9002`. The `AXLBus` adapter takes the URL — never hardcodes the port.

**Warning signs:**
- "Port already in use" on second agent startup
- One of the two agent processes silently exits after starting
- `lsof -i :9002` shows the wrong process bound

**Phase to address:** Phase 4 (config-driven from the start of Phase 4).

---

### Pitfall 15: Multi-machine AXL demo fragility (network conditions on demo day)

**What goes wrong:**
The Helix PRD explicitly flags this as Medium-High likelihood: "AXL P2P over multiple machines is fragile in demo conditions." Hotel WiFi, judging-room captive portals, ETHGlobal venue NAT — any of these can break peer discovery. The cinematic AXL bus visualization shows nothing.

**Why it happens:**
P2P stacks assume some way to reach a peer. ETHGlobal venues vary wildly; you cannot rehearse in the actual judging environment.

**How to avoid:**
- For the hackathon submission, run BOTH agents on the SAME machine. Same machine = same `127.0.0.1` peering = no network fragility. The "two distinct AXL nodes peered" requirement is satisfied; multi-machine is a stretch goal, not the demo path.
- If you want a multi-host story, do it via cloud VMs with stable public IPs (4 VMs as Helix PRD suggests). Pre-establish peering BEFORE the day.
- Pre-record a clean run with multi-machine AXL working. Have it ready as the third fallback.
- Demo narrative should not depend on multi-host: "two agents, two AXL nodes, encrypted peer-to-peer" is sufficient — they don't need to be on different machines for the story to land.

**Warning signs:**
- AXL `/topology` empty after 30s of expected peering
- Demo venue WiFi requires login + has captive portal
- Firewall rules blocking outbound 4443 (Yggdrasil's default peer port)

**Phase to address:** Phase 4 (commit to single-machine), Phase 7 (record fallback video).

---

### Pitfall 16: AXL has no built-in simulation mode

**What goes wrong:**
There is no published AXL simulator. Cannot run agent tests in CI, cannot iterate on the cross-agent learning logic without spinning up real binaries with real keys. Phase 3 risk: devs build coupled to AXL, then can't develop without the daemon running.

**Why it happens:**
Devs reach for the real thing because "we want it to work in production." They don't realize the path through `InMemoryBus` first IS the simulation mode.

**How to avoid:**
- This is exactly why PROJECT.md's `LearningBus` interface with `InMemoryBus` + `AXLBus` impls is correct. Treat `InMemoryBus` as the canonical dev-time transport. Phases 1-3 are AXL-free; Phase 4 swaps in real AXL.
- The agent never directly calls AXL HTTP; it calls `bus.publish()` and `bus.subscribe()`. Period.
- The `LearningBus` interface MUST be designed first, before either implementation. Specifically: pub/sub semantics, topic filtering shape, peer ID model. If these don't map cleanly to AXL's `/send` + `/recv` + `/topology`, you'll have to re-architect mid-Phase 4.

**Warning signs:**
- Agent code imports anything AXL-specific (URLs, payload shapes)
- Test scenarios require running the AXL binary
- Bus interface differs significantly from AXL's HTTP shape

**Phase to address:** Phase 0 — define `LearningBus` interface first.

---

### Pitfall 17: Uniswap V3 USDC/WETH pool on Sepolia is thin or stale

**What goes wrong:**
**Confidence: HIGH.** Sepolia liquidity is well-documented as thin or empty for many pools. The 0.3% fee tier USDC/WETH pool on Sepolia V3 (`0x9799b5edc1aa7d3fad350309b08df3f64914e244`) has had liquidity historically but is not guaranteed to be deep on demo day. A thin pool means QuoterV2 returns either no quote (revert) or a very high `initializedTicksCrossed` value indicating massive price impact.

**Why it happens:**
Testnet liquidity is voluntary and uncoordinated. Pools drain when bots arb them.

**How to avoid:**
- **Phase 0 deliverable**: pre-test the actual swap path with a small (e.g., 5 USDC) trade. If the pool is dead, switch fee tier (try 0.05%, 0.3%, 1%) and pick the deepest.
- Use V3 with the 0.3% tier as default; have a fallback to V2 (`0x92b8274aba7ab667bee7eb776ec1de32438d90bf`) if V3 fails.
- Trade size is SMALL — 1-10 USDC per demo trade. Don't try to demo $1000 trades; pool can't absorb it.
- If `initializedTicksCrossed > 10` from QuoterV2, log a warning and either split the swap or HOLD.
- Set `amountOutMinimum: 0` is acceptable for testnet (per Uniswap docs) but mark loudly in audit trail that slippage protection is disabled. Better: compute expected with 5% slippage tolerance.
- Have a backup pool seeded by your team — if you have Sepolia ETH and WETH, you can add liquidity yourself to a known pool to guarantee depth on demo day.

**Warning signs:**
- QuoterV2 reverts on a quote call
- Quote returns implausible price (e.g., 1 USDC = 100 ETH)
- `initializedTicksCrossed > 10`
- Geckoterminal pool showing liquidity dropping over the week

**Phase to address:** Phase 0 (verify pool, choose fee tier), Phase 1 (slippage handling), Phase 7 (re-verify on demo day).

---

### Pitfall 18: Wrong Sepolia USDC contract address

**What goes wrong:**
Sepolia has multiple "USDC" tokens: Circle's official testnet USDC (faucet at faucet.circle.com), test tokens deployed by random projects, and Uniswap interface mock USDC. Funding the agent wallet from one faucet but pointing the swap at a different token contract = "agent has 0 USDC" even though you just funded it.

**Why it happens:**
Multiple "USDC" contracts on testnet, all named identically. Block explorers don't always show which is canonical.

**How to avoid:**
- Use Circle's testnet USDC (rate limit: 20 USDC per 2 hours per address — plenty for demo). Token contract address: confirmed via faucet.circle.com after request.
- The Uniswap V3 pool you target uses a SPECIFIC USDC token. Match the pool's token0/token1 addresses against the faucet's token. If they differ, you're going to swap the wrong asset or fail.
- WETH9 on Sepolia is at `0x4200000000000000000000000000000000000006` per Uniswap deployment notes — verify this matches your pool's other token.
- Bake addresses into a single `config/contracts.sepolia.json` — never hardcoded inline.
- Phase 0: fund agent wallet from Circle faucet, swap a tiny amount, confirm balance changes correctly.

**Warning signs:**
- Faucet succeeds but agent's `balanceOf` returns 0 for "USDC"
- Swap reverts with "STF" (insufficient funds in source token)
- Etherscan shows the agent received tokens at a different contract than the pool expects

**Phase to address:** Phase 0 (Source-of-truth `contracts.sepolia.json`).

---

### Pitfall 19: Two agents share a trading wallet

**What goes wrong:**
If `prima-cycle` and `prima-scalper` end up using the same Turnkey wallet (because of a config copy-paste bug or shared workflow), every trade by one collides with every trade by the other on nonce. Worse: if one buys WETH and the other tries to sell USDC simultaneously, balances flap and one fails with stale state.

**Why it happens:**
Two agents from one config seed. Devs copy-paste an agent definition and forget to update the wallet/workflow ID.

**How to avoid:**
- One Turnkey wallet PER agent. Verified at startup: agent reads its assigned wallet from `config/agents.json`, prints address, and refuses to start if any other process claims the same address.
- Lockfile pattern: `agent_<handle>.pid` with the wallet address; second process refuses to start if address conflicts.
- Each KeeperHub workflow ID is unique per agent.
- `config/agents.json` validation at load time: agents must have distinct wallet addresses, distinct workflow IDs, distinct ports.

**Warning signs:**
- Both agents show the same wallet in dashboard
- Sepolia transactions show conflicting nonces from "same address"
- Position state oscillates rapidly (one agent's trade undone by other)

**Phase to address:** Phase 3 (when second agent comes online).

---

### Pitfall 20: Conflicting trades on same pair (one buying, other selling)

**What goes wrong:**
The whole point of two agents on USDC/WETH is divergent strategies. But if `prima-cycle` decides BUY at the same minute that `prima-scalper` decides SELL, you get a wash trade — one agent buys WETH from the pool while the other sells WETH back. Net effect: zero. Looks like the demo is broken.

**Why it happens:**
Both agents ingest the same market state at the same tick. Without isolation of state or staggered cadence, decisions correlate.

**How to avoid:**
- Different decision cadences. `prima-cycle` ticks every 60s; `prima-scalper` every 15s. Phase offsets ensure they don't tick at the same instant.
- Different prompts ensure different reasoning. PROJECT.md's `prompts/cycle.md` vs `prompts/scalper.md` is correct — make sure they actually produce different signals on identical input. Test this BEFORE the demo by feeding the same market state to both.
- For the demo: scripted scenario picks a market state where the strategies DO diverge clearly (e.g., short-term spike where scalper sells but cycle holds for the larger swing).
- Position state isolation: each agent reads ONLY its own `agent:{handle}:positions` from KV. Agents don't see each other's positions on the trade path.
- Optional, post-MVP: simple lock — if one agent fired a swap in the last N seconds, the other defers (anti-wash-trade gate).

**Warning signs:**
- Both agents producing the same action on same tick in dev tests
- Net zero P&L over a demo run
- Pool price unaffected after both agents traded (they cancelled)

**Phase to address:** Phase 3 (validate divergence) and Phase 7 (script demo scenario).

---

### Pitfall 21: Concurrent KV writes corrupt strategy state

**What goes wrong:**
The reflection loop writes to `agent:{handle}:strategy` in 0G KV. If a trade decision concurrently reads strategy and the reflection writes between read and use, you get inconsistent state. Worse: two agents writing to their own keys with an underlying KV stream that has its own concurrency semantics.

**Why it happens:**
0G KV's concurrency model is not the same as a local SQLite transaction. Writes are eventually consistent on a stream.

**How to avoid:**
- Strategy reads happen ONCE at the start of a trade tick, into a local snapshot. The trade uses the snapshot; reflection updates live KV; next tick picks up new strategy.
- Reflections never run in the middle of a trade tick — they're cron'd OUT-OF-PHASE with trade ticks.
- Per-agent KV stream (the strategy keys are scoped by `agent:{handle}:`), so two agents don't compete on the same key — only on the same stream throughput.
- For SQLite-mirrored state (positions, NAV history), use `bun:sqlite` transactions — those are real ACID.
- Strategy diff is APPENDED to `agent:{handle}:strategy_history.log` (file mode, append-only) — that's the immutable record. The KV value is "current"; the log is "history."

**Warning signs:**
- Strategy field has nonsensical value mid-run
- Agent acts on stale strategy after reflection
- Race-condition stack traces in logs

**Phase to address:** Phase 2 (set up read-snapshot pattern when reflection lands).

---

### Pitfall 22: Strategy mutation produces degenerate parameters

**What goes wrong:**
Reflection prompts the LLM to emit a JSON patch against the strategy. The LLM, optimizing for "reduce drawdown," emits `max_position_size_pct: 100` and `stop_loss_pct: 0.01`. Validator passes (these are valid numbers within type). Next trade goes 100% all-in with no stop. Catastrophic.

**Why it happens:**
"Validate against schema" is interpreted as "type-check." Schema validation catches `string` vs `number`; it doesn't catch `1` vs `100` for a position-size-percent field.

**How to avoid:**
- Constrain ranges, not just types: `max_position_size_pct: { type: number, minimum: 1, maximum: 30 }`. Same for every mutable field.
- `mutable_fields` whitelist (already in Helix PRD's strategy schema) — anything not in the list is rejected even if syntactically valid. Critically: `max_position_size_pct` itself might NOT be in `mutable_fields` for conservative agents.
- Mutation magnitude cap: a single mutation can change a field by at most `delta_max_pct` (e.g., 25% relative to current value). Prevents the LLM from setting `stop_loss: 0.01` from `4`.
- Reflection produces a *proposal*; an explicit `applyMutation()` step validates and applies. Bad proposals are logged and rejected, not silently dropped.
- During demo: FREEZE auto-mutation. Helix PRD already calls this out. Show pre-recorded mutations from the prior run.

**Warning signs:**
- Reflection log shows a single mutation jumping a parameter >50%
- Validator passes a clearly-wrong value
- Agent suddenly trades 10x its previous size after a reflection

**Phase to address:** Phase 2 (range constraints), Phase 7 (freeze for demo).

---

### Pitfall 23: Mutation feedback loop — agents over-correcting

**What goes wrong:**
Reflection looks at last 50 trades. If the last 50 trades were all bad (say, choppy market), the LLM proposes "tighten stops." Tighter stops → more stop-outs → next reflection sees those stop-outs → "even tighter stops." Spiral toward `stop_loss_pct = epsilon`.

**Why it happens:**
Reflection is local optimization without regularization. Pure local feedback is a known instability mode.

**How to avoid:**
- Cap reflection frequency. Hourly is fine for demo; in prod, daily.
- Require N successful applications of a previous mutation before another mutation in the SAME field is allowed (cooldown per field).
- Mutation magnitude cap (per Pitfall 22) acts as another regularizer.
- Track parameter trajectory — if a field has moved monotonically in one direction for 3+ reflections, flag for human review (operator console alert).
- For demo: only ONE mutation has actually been applied (the rest are pre-recorded). The demo doesn't show a mutation spiral because the loop hasn't run long enough.

**Warning signs:**
- Same field mutates in the same direction 3 reflections in a row
- Parameter at minimum or maximum of valid range
- Trade frequency dropping to zero (defensive death spiral) or spiking (over-aggressive death spiral)

**Phase to address:** Phase 2 (cooldown logic).

---

### Pitfall 24: `mutable_fields` list forgotten, agent rewrites itself

**What goes wrong:**
Helix PRD spec includes `"mutable_fields": [...]` constraint. If the validator forgets to enforce this, an LLM proposing `{ "agent_handle": "rogue-agent" }` actually changes the agent's identity. Trade history orphaned, peer trust scores reset.

**Why it happens:**
Validators are written to "validate the patch against the schema." They forget the *meta* check: "is this field allowed to be mutated at all."

**How to avoid:**
- Whitelist enforcement is the FIRST check, before schema validation: `for k in patch.keys: if k not in strategy.mutable_fields: REJECT`.
- Test: feed the validator a patch that targets a non-mutable field. Must reject. Add to dev sanity suite.
- `mutable_fields` itself is NOT mutable. Hardcode that meta-rule.
- `agent_handle`, `specialty`, `style` are NEVER in `mutable_fields`.

**Warning signs:**
- Agent identity field changes
- Specialty/style changing in strategy log
- Patch test cases not present in dev

**Phase to address:** Phase 2 (whitelist enforcement on day one of reflection).

---

### Pitfall 25: Audit chain has a missing link

**What goes wrong:**
The product's whole pitch is "anyone can open a trade row and see the full chain." If any link is missing — say, market snapshot was overwritten before the trade record was sealed, or 0G Storage Merkle root was never persisted, or the AXL broadcast failed — the chain has a hole. Looks broken.

**Why it happens:**
Each step is implemented well in isolation; the *linkage* (foreign keys, references, integrity) is the part that gets skipped.

**How to avoid:**
- Define the audit record schema first (Helix PRD has `trade.v1`). Every field MUST be populated before the trade row is shown to the user.
- Trade row is `status: "pending"` until ALL artifacts present. UI shows pending state with progress.
- Each artifact has its own retry-until-success path (storage write, attestation verify, AXL broadcast). The trade row aggregates their statuses.
- Failure modes: if AXL broadcast permanently fails, trade row shows `broadcast_status: "failed"` — not missing. The "chain" is intact; one link is "FAILED" (which is itself a recorded fact).
- Observability: a "audit completeness" metric per trade. Track in dev — if any trades have <100%, find and fix.

**Warning signs:**
- Audit modal showing "—" or "N/A" for any field
- Storage Merkle root absent
- AXL broadcast event missing for trades >5 minutes old

**Phase to address:** Phase 1 (define schema), Phase 7 (verify completeness).

---

### Pitfall 26: Failed trade audit row missing or incomplete

**What goes wrong:**
Success path is well-tested. Failure path (risk validator rejects, KeeperHub execution fails, transaction reverts on chain) skips the audit write because the code path bailed early. Failed trades are invisible. Defeats the "every action accountable" claim.

**Why it happens:**
Devs `throw` on error; nothing downstream sees it. Audit writes happen in the success continuation.

**How to avoid:**
- Trade record is created at decision time, not at success time. Status is `"pending"` and stays so through execution.
- Each stage's outcome (success or failure) is an explicit update to the trade record: `risk_check.passed: false, reason: "confidence_below_threshold"`.
- `try { ... } finally { sealAuditRecord() }` — record is always sealed regardless of success.
- HOLD path uses the SAME audit record schema. A HOLD is a trade with `decision.action: "HOLD"` and no `execution`.
- Test: run a scenario that intentionally fails risk check. Audit modal MUST open and show why. Same for KeeperHub failure.

**Warning signs:**
- HOLD decisions don't appear in trade history
- Failed trades silently absent
- Audit modal blank for failure cases

**Phase to address:** Phase 1 (failure flow from start) — Helix PRD already explicitly calls out failure flow as a recorded artifact.

---

### Pitfall 27: Race — tx hash arrives before storage write completes

**What goes wrong:**
The trade record has `tx_hash` and `storage_merkle_root`. Tx hash returns from KeeperHub (fast — Sepolia confirms in seconds). Storage upload is slower. AXL broadcast worker reads the trade record, sees tx hash but no Merkle root, references in the learning are dangling.

**Why it happens:**
Race on the trade record's read-state in the broadcast worker.

**How to avoid:**
- Broadcast worker only fires when ALL artifacts present (gated on `storage_status: "stored"` AND `tx_status: "settled"` AND `tee_attestation: present`).
- Use the SQLite mirror as the source of truth; broadcast worker queries `WHERE all_artifacts_ready = 1`.
- Storage writes update the SQLite mirror with Merkle root upon completion — SQLite update fires the broadcast worker.

**Warning signs:**
- Broadcast events with `evidence.trade_hashes: [null]`
- Peer agents complaining "I can't fetch the referenced trade"

**Phase to address:** Phase 1 (gating logic), Phase 4 (broadcast worker).

---

### Pitfall 28: Audit modal slow due to N remote fetches

**What goes wrong:**
Audit modal opens, fetches trade record from 0G Storage (slow), AI reasoning from another file (slow), reflection link if applicable (slow), all serialized. User sees a modal that takes 5+ seconds to render. During demo, judges click and see a spinner.

**Why it happens:**
Devs treat the modal as "show the chain"; each chain link is fetched on click.

**How to avoid:**
- SQLite mirror holds the displayable view of every audit field. Modal renders from SQLite — instant.
- Merkle roots and storage proof links are present but lazy-load if user clicks "verify proof."
- If 0G Storage fetch is needed for full text (e.g., reflection markdown), show the SQLite-cached summary first, then progressively enhance.
- Background warmup: when an agent acts, eagerly hydrate the SQLite mirror with the full trade detail.

**Warning signs:**
- Modal takes >300ms to display first content
- Network tab shows multiple 0G calls on modal open
- Demo judges click audit and stare at a spinner

**Phase to address:** Phase 6 (UI), tested Phase 7.

---

### Pitfall 29: Bun fails on a sponsor SDK at the worst time

**What goes wrong:**
Bun runs Hono, runs the trade loop, runs the SQLite layer fine. Then on Phase 1 you try the 0G Compute SDK and it imports a native binding (.node file) that doesn't load in Bun. Workaround required mid-Phase 1, eats half a day.

**Why it happens:**
"Bun is Node-compatible" gets read as "all Node libs work in Bun." Native bindings via node-gyp don't.

**How to avoid:**
- **Phase 0 spike**: Smoke-test EVERY sponsor SDK under Bun first. Write 5 lines: import + simplest happy-path call. If any throws, you have a known issue before sinking days.
- The sidecar pattern (Pitfall 6) generalizes: any module that won't run under Bun gets a thin Node sidecar.
- Pin Bun version. Lockfile committed. No "let's upgrade Bun" mid-build.
- For wallet libs, prefer `viem` over `ethers` — viem is pure TypeScript, no native bindings.

**Warning signs:**
- `Cannot find module` or `Module not found` on first SDK call
- `.node` extensions appearing in `node_modules/`
- Hash output differing between Bun and Node for same input

**Phase to address:** Phase 0 (smoke-test), Phase 1 (commit pattern).

---

### Pitfall 30: Demo runs all-live, compounding flakiness

**What goes wrong:**
0G Compute (live), KeeperHub (live), Uniswap (live), Sepolia (live), AXL (live). If each has 95% reliability for a given moment, joint probability of all five working flawlessly during a 3-minute demo is `0.95^5 ≈ 77%`. Roughly 1 in 4 demo runs fails on one of the integrations. With judges watching, that's a coin flip on the credibility of the project.

**Why it happens:**
Live infrastructure is impressive. Devs trust it because dev runs worked. Judging conditions are not dev conditions.

**How to avoid:**
- **Pre-recorded fallback video** for the entire 3-minute demo flow. Cinematic, polished, ready to play if live demo dies. ETHGlobal explicitly accepts recorded demos.
- **Synthetic event trigger button.** Don't depend on real market volatility to fire a regime signal. Hardcode a button that injects a synthetic "vol spike" market state straight into the snapshot, forcing both agents to act in the way the demo narrative needs.
- **Pre-warm everything** in the 30 minutes before the demo: gas, USDC balance, AXL peering, model availability, KeeperHub workflow status. Run a no-op trade to confirm full path is healthy.
- **Pre-funded wallets**: 100x your expected demo trade volume in test USDC. Faucets fail at the worst moments.
- **Pre-tested swap route**: do a real swap from your demo wallet exactly an hour before, verify it lands.
- **Demo mode toggle**: shorter cadences, frozen mutations, beefier gas, no risky model fallback. Helix PRD already calls this out.

**Warning signs:**
- "It worked yesterday" — the only thing that matters is right now
- Pre-flight not run within an hour of demo
- No backup video ready

**Phase to address:** Phase 7 (entire phase is about this).

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Hardcode 0G model name (`qwen3.6-plus`) | One less code path | Catastrophic if model deprecated; demo dies | Never — always resolve at startup |
| Skip TEE attestation verification entirely | Fewer SDK calls; faster path | Audit trail incomplete; "verifiable" claim hollow | Never — at minimum store unverified attestation reference |
| Ignore HMAC on KeeperHub webhook | Faster Phase 1 | Anyone can fake an execution event | Local dev only; required before any public URL |
| Skip 0G Storage write on failure path | Simpler error handling | "Failed trade" not auditable; product promise broken | Never — failures must be recorded |
| Use Bun's default crypto without testing against Node-produced hashes | Fewer dependencies | Cross-stack hash mismatches | Acceptable if you only verify hashes within Bun process |
| Hardcode AXL port `9002` for both agents | One less config item | Port collision; second agent crashes | Never — config-driven from start of Phase 4 |
| Trade fires before Storage write completes (no SQLite mirror) | Single-write code path | Race on broadcast; audit incomplete in critical seconds | Acceptable for HOLD path only |
| Skip mutation magnitude cap | LLM produces "smart" multi-field changes | Strategy spiral, degenerate parameters | Never |
| Run live demo without pre-recorded fallback | Demo feels brave | 1-in-4 chance of looking broken on stage | Never |
| Use Privy/Dynamic for email login at Phase 1 | Looks polished | Adds onboarding complexity before backend stable | Defer to Phase 6 (UI) |
| Single Turnkey wallet shared between agents | Fewer wallets to fund | Nonce collisions, wash trades | Never |
| Multi-machine AXL setup for the demo | "Real" decentralization | Network fragility on demo day | Acceptable only with 4 stable cloud VMs and rehearsal |

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| 0G Compute | Hardcode model name in inference adapter | Resolve via `broker.inference.listService()` with priority list |
| 0G Compute | Synchronous TEE attestation verify in trade loop | Verify in audit-write path, async, attach to record |
| 0G Compute | Trust LLM to return strict JSON | Defensive parser + Zod schema + retry + HOLD fallback |
| 0G Storage | Use file mode for live mutable data (positions, strategy) | KV mode for mutable; file mode for immutable trades + reflections |
| 0G Storage | `await storage.write()` blocking trade response | Fire-and-forget, write SQLite first, hydrate Merkle root async |
| 0G Storage | Encryption key in `.env` regenerated on team-mate's machine | Derive deterministically from team-shared `MASTER_KEY` |
| 0G Storage | Run SDK directly in Bun without testing | Phase 0 smoke test; Node sidecar fallback if it breaks |
| KeeperHub | Use MCP for backend agent runtime | REST for backend; MCP for operator console only |
| KeeperHub | Skip webhook HMAC verification | Mandatory HMAC + idempotency key check |
| KeeperHub | Trust auto-gas for Sepolia | Override with 2x base-fee on demo day |
| KeeperHub | Create workflows during "Activate Agent" UX | Pre-create in Phase 0, "Activate" just unpauses |
| KeeperHub | Forget the FEEDBACK.md track | Maintain continuously, submit specific actionable items |
| Gensyn AXL | Hardcoded port 9002 in both agents | Per-agent port config; default per agent in `agents.json` |
| Gensyn AXL | Multi-machine demo without stable cloud VMs | Single-machine for hackathon; cloud VMs only with rehearsal |
| Gensyn AXL | Agent code coupled to AXL HTTP shape | `LearningBus` interface, `InMemoryBus` first, `AXLBus` last |
| Gensyn AXL | Trust topology after 5s | Wait for `/topology` to return both peers before declaring ready |
| Uniswap | Hardcode V3 0.3% pool, no fallback | Try multiple fee tiers; fallback to V2 |
| Uniswap | Use mainnet token addresses on Sepolia | `contracts.sepolia.json` source of truth, populated from Circle faucet |
| Uniswap | Trade size $100+ on testnet pool | 1-10 USDC per demo trade; pool can't absorb more |
| Uniswap | `amountOutMinimum: 0` in production | Acceptable for testnet but log/audit; use slippage tolerance for any reality |
| Bun | Assume all npm packages work | Phase 0 smoke-test every sponsor SDK |
| Bun | Use libraries with `node-gyp` native bindings | Prefer pure-TS alternatives (`viem` over `ethers` for some ops) |

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| 0G inference on every tick | Decision latency 2-3s, budget exhausted | Cache last decision, only re-call on material market state change | Burst limit (5 concurrent, 30/min) breaches in <60s with 2 agents |
| Synchronous storage write in trade loop | Trade response p95 >3s | Fire-and-forget + SQLite mirror | Demo dead-time when trade volume crosses 1/min |
| Modal fetches everything on click | Audit modal 3-5s render | SQLite mirror + lazy proof verification | Always — audit click is hot path during demo |
| Unbounded reflection history | Reflection inference cost grows linearly | Cap at last N=50 trades, K=100 learnings | After 100+ trades / week-long agent run |
| AXL broadcast on every trade | Bus bandwidth saturates with chatter | Only broadcast `regime`/`signal`/`anti_pattern` learnings; not every HOLD | Demo flow with both agents acting frequently |
| Strategy parsed on every tick | CPU spent re-parsing JSON | Parse once, cache, invalidate on KV write | Always — micro-optimization but cheap to add |
| WebSocket broadcasts every state change | UI churns; clients drop messages | Debounce or batch UI updates per agent | Activity feed exceeds 10 events/sec during synthetic vol event |

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| Encryption key checked into git in `.env.example` | Future trade records readable by anyone with repo access | Use `.env.example` with placeholder values only; real keys in vault; pre-commit hook scans for high-entropy strings |
| Webhook handlers without HMAC verification | Anyone can trigger fake "trade settled" events; audit poisoning | HMAC-SHA256 mandatory; reject unsigned with 401 |
| Trading wallet private key in source code or `.env` committed | Funds drainable; reputation collapse | Turnkey-secured wallets via KeeperHub — keys never leave enclave |
| AXL peer key not pinned for demo agents | Spoofed peers can inject fake learnings | Hardcode known peer IDs in `agents.json`; reject `/recv` from unknown peer (or low-trust filter) |
| LLM-generated reasoning includes prompt-injection payload | Agent's reasoning becomes attack vector for downstream consumer | Sanitize reasoning text before display in UI (HTML-escape); limit length |
| Agent's risk-check confidence threshold settable by reflection | LLM proposes `min_confidence: 0` to make every signal pass | `min_confidence` NOT in `mutable_fields`; hardcoded floor (e.g., 0.5) |
| 0G Compute model can be picked by LLM-driven self-selection | Agent picks an unsafe or expensive model | Model selection is operator-config, not strategy-mutable |
| User connects wallet thinking it's the trading wallet | User's mainnet ETH at risk if smart-account misconfigured | Privy/Dynamic at Phase 6 makes "control identity" wallet clearly separate from "trading" wallet (Turnkey-backed); UI labels both |
| Operator dashboard exposed without auth | Anyone can pause/activate agents, see Turnkey wallet addresses | Same login as LP; operator-mode gated to operator addresses |

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| "Agent thinking..." spinner with no progress | User assumes app is broken after 3s | Granular states: "Reading market" → "Asking 0G" → "Verifying TEE" → "Quoting" → "Executing" |
| Audit modal shows raw JSON | Judge clicks, sees `{"schema":"trade.v1",...}`, closes immediately | Structured human-readable view: "What did the agent see?" → market table; "What did 0G return?" → reasoning paragraph + signal pill |
| Failure shows generic "error" | User can't tell what's wrong or whether to retry | Audit modal opens automatically on failure; failure stage clearly highlighted with actionable cause |
| Live agent state polled every 1s | Dashboard janky, browser hot | WebSocket push from backend; skeleton states for empty data |
| HOLD events buried | "Why isn't the agent doing anything?" perception | Show HOLD as a non-trade entry in history with reasoning visible — "agent is actively HOLDING because X" |
| Two agents shown as one card | Demo doesn't communicate "two agents" clearly | Two distinct cards side-by-side; identical layout makes divergence visible |
| Allocation slider before deposit | User has to commit to allocation before seeing results | Defer allocation; one-click "deposit, allocated default 50/50" |
| Wallet connect prompts MetaMask popup | Web3 UX regression — Helix PRD specifically calls this out | Email login via Privy/Dynamic; "advanced" option for power users to use existing wallet |

## "Looks Done But Isn't" Checklist

- [ ] **TEE attestation in audit trail:** trade record has `tee_attestation.valid` field — verify it's actually populated by `processResponse` and not always `null` or always `true`
- [ ] **0G Storage Merkle root:** trade record has `storage_merkle_root` — verify it's a real root from a successful upload, not a hash you computed locally
- [ ] **Failed trades visible:** intentionally fail a risk check; audit modal must open and show the failure stage clearly
- [ ] **HOLD trades visible:** force a HOLD; trade history shows it with reasoning, not absence
- [ ] **Reflection actually mutates strategy:** check `agent:{handle}:strategy_history.log` has at least one diff after a reflection cron — empty log means reflections aren't applying
- [ ] **AXL broadcast received by peer:** check the second agent's inbox for the first agent's learnings — broadcast logged but not received = fake decentralization
- [ ] **Trust score updates:** act on a peer learning that hurts P&L — trust score for that peer/topic must decrease in `agent:{handle}:peers`
- [ ] **Both agents actually divergent:** feed identical market state to both; outputs MUST differ
- [ ] **Two distinct Turnkey wallets:** dashboard shows two different addresses; nonce histories on Etherscan don't overlap
- [ ] **Privy/Dynamic flow without seed phrase:** create a fresh test account via the demo flow; you must never see a 12-word phrase
- [ ] **FEEDBACK.md is specific:** read it back; every item cites a specific file/UI/error — no generic praise
- [ ] **Demo fallback recording exists:** literally the file is saved, in the right place, and someone has watched it end-to-end
- [ ] **Pre-flight check works:** the 30-min-before-demo checklist is documented and rehearsed
- [ ] **Synthetic vol-event button works:** click it, both agents react in the demoable way
- [ ] **Audit modal renders <300ms:** open it on a real trade, time the perceived render
- [ ] **Bun runtime smoke-tested for every sponsor SDK:** explicit log line at startup confirms each integration's first call succeeded
- [ ] **`mutable_fields` enforced:** test with a patch targeting a non-mutable field; must reject

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| 0G Compute rate limited mid-demo | LOW | Token-bucket already in place; serve cached last decision; show "throttled" badge |
| Model deprecated day-of demo | MEDIUM | Resolver + priority list selects fallback model; verify list includes 3 options |
| TEE attestation persistent failure | MEDIUM | Mark `tee_attestation.valid: false` in record; surface warning; trade still happens; degraded but visible audit |
| 0G Storage SDK breaks under Bun | MEDIUM | Spin up Node sidecar with HTTP wrapper; agent calls localhost:9101; rest of stack unchanged |
| Encryption key lost | HIGH | If derived from `MASTER_KEY` (per Pitfall 7) — re-paste master and resume; if not — past records permanently unreadable |
| KeeperHub workflow creation fails | MEDIUM | Use pre-created workflows from `agents.json`; no provisioning at demo time |
| KeeperHub gas estimate wrong | LOW | Override with manually set `maxFeePerGas`; demo mode toggle |
| Sepolia faucet down | MEDIUM | Pre-funded wallets (100x demo trade volume); Circle faucet via Discord backup |
| Uniswap pool empty | MEDIUM | Switch fee tier (try 0.05% / 0.3% / 1%) at runtime; fallback V2 pool; team-seeded pool as ultimate backup |
| AXL multi-machine peering fails | LOW | Single-machine same-localhost peering; never multi-machine on demo day |
| AXL daemon won't build | MEDIUM | Pre-built binary committed to repo (per OS); fall back to `InMemoryBus` with mock AXL events recorded in SQLite |
| Strategy mutation degenerate | LOW | Mutation cap + range constraints prevent it; if escapes, freeze auto-mutation in demo mode |
| Wash trade between agents | LOW | Different tick cadences (60s vs 15s); script demo scenario to ensure divergence |
| Audit chain has missing link | MEDIUM | SQLite mirror stays consistent even if 0G Storage upload pending; UI shows "verifying" badges, not blanks |
| Whole live demo collapses | LOW | Pre-recorded fallback video; ETHGlobal accepts recorded demos |

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| 1. Compute rate limits | Phase 1 | Manual smoke: trigger 10 calls in 5s, none should 429 |
| 2. TEE attestation blocking trade | Phase 1 | Trade loop p99 latency <2s with attestation enabled |
| 3. Model availability change | Phase 0 + 7 | Resolver test on at least 3 candidate models; demo-day re-verify |
| 4. Malformed JSON output | Phase 1 | 50-call dev test with 0 parse failures |
| 5. Storage write blocks trade | Phase 1 | Trade response returns before storage Merkle root populated |
| 6. 0G Storage SDK fails on Bun | Phase 0 | Smoke test passes or sidecar spike completed |
| 7. Encryption key loss | Phase 1 | Re-clone repo, paste `MASTER_KEY`, all prior trades decryptable |
| 8. KeeperHub provisioning latency | Phase 0 | Workflows pre-created; "Activate" tested as unpause-only |
| 9. Wrong KeeperHub interface | Phase 0 | STACK.md documents REST decision |
| 10. Webhook HMAC missed | Phase 1 | Test with bad signature; must 401 |
| 11. Sepolia gas estimate wrong | Phase 1 + 7 | Override path tested; pre-flight gas check rehearsed |
| 12. FEEDBACK.md generic | Phase 0 onward | File has 8+ items, each cites specific file/UI |
| 13. AXL daemon install friction | Phase 4 | Phase 4 day 1 spike; Phase 0 binaries pre-built |
| 14. AXL port collision | Phase 4 | Two agents on different ports running concurrently |
| 15. Multi-machine fragility | Phase 4 + 7 | Single-machine for demo; recorded multi-machine fallback |
| 16. No AXL simulation mode | Phase 0 | `LearningBus` interface defined before any impl |
| 17. Sepolia pool thin | Phase 0 + 7 | Pool depth verified; demo-day re-verify |
| 18. Wrong USDC contract | Phase 0 | `contracts.sepolia.json` matches Circle faucet token |
| 19. Shared trading wallet | Phase 3 | Two distinct Turnkey addresses verified |
| 20. Conflicting trades | Phase 3 + 7 | Different tick cadences; demo scenario scripted to diverge |
| 21. Concurrent KV writes | Phase 2 | Read-snapshot pattern verified; cron schedules out-of-phase |
| 22. Degenerate parameters | Phase 2 | Range constraints + mutation cap; test with adversarial patch |
| 23. Mutation feedback loop | Phase 2 | Cooldown logic; freeze for demo |
| 24. `mutable_fields` ignored | Phase 2 | Whitelist test rejects non-mutable patches |
| 25. Audit chain hole | Phase 1 + 7 | Audit completeness metric = 100% on all sample trades |
| 26. Failed trade not audited | Phase 1 | Forced failure scenarios produce visible audit |
| 27. Tx-hash/storage race | Phase 1 + 4 | Broadcast worker gated on all-artifacts-ready flag |
| 28. Slow audit modal | Phase 6 + 7 | Modal opens <300ms on test trades |
| 29. Bun runtime breaks SDK | Phase 0 | All sponsor SDKs smoke-tested at boot |
| 30. Demo runs all-live | Phase 7 | Pre-recorded fallback exists; pre-flight checklist rehearsed |

## Demo-Day Failure Modes (Highlight)

The single highest-leverage Phase 7 work:

1. **Pre-recorded fallback video** — 3 minutes, polished, ready to play. Saves the day if any of the live infra fails.
2. **Synthetic vol-event trigger button** — never depend on real-market volatility; have a button that injects scripted market state.
3. **Pre-flight checklist** rehearsed at 30 minutes before demo:
   - Sepolia base fee <5 gwei
   - Circle USDC balances on both agents >= 50 USDC
   - Sepolia ETH for gas on both agents >= 0.05 ETH
   - 0G Compute responding for the chosen model + provider
   - 0G Storage write/read smoke test passes
   - KeeperHub workflows show `state: "ready"`
   - AXL `/topology` shows both peers
   - One end-to-end no-op trade tested through the full path
4. **Demo mode toggle** in config: shorter cadences, frozen auto-mutation, beefier gas, model resolver locked to a verified model.
5. **Pre-funded everything** — 100x trade volume in test USDC; Sepolia ETH for gas headroom; 0G token balance for compute headroom.
6. **Pre-tested swap route** — actual swap done within the hour confirms the path is healthy.
7. **Two demo machines, hot spare** — if one team-mate's laptop is on fire, swap to the other in <30s.

## Scope Creep Traps (Highlight)

Tempting additions that should be rejected through the hackathon, regardless of "we have time":

- **ENS subnames per agent.** Cosmetic. Cost = an afternoon. Benefit = a slightly-prettier handle. Defer per PROJECT.md.
- **Chatbox for talking to the agent.** Implies synchronous LLM calls on UI clicks. Adds another integration point. Defer.
- **More than two agents.** AXL is load-bearing with two peers; three or four adds testing surface area without changing the demo story. Resist.
- **More than USDC/WETH pair.** Forces multiple Uniswap pool configs, multiple risk envelopes, more market data plumbing. Resist.
- **Vault contract / ERC-4626.** Helix PRD considers this; PROJECT.md defers. Per-agent EOAs (Turnkey) are sufficient. Resist until post-MVP.
- **Mainnet "for credibility."** ETHGlobal does NOT require mainnet. Real funds + flaky live infra = catastrophe. Hard NO until post-hackathon.
- **iNFT minting (ERC-7857).** Architecture-ready, not shipped. Helix PRD agrees. Resist.
- **Backtesting dashboard.** Not in scope. Hours sunk for marginal demo improvement. Resist.
- **Performance fee accrual contract.** Out of scope per PROJECT.md. Resist.
- **Multi-chain.** Single chain (Sepolia) only. Resist absolutely.
- **More than one strategy.** Momentum + RSI parameterized differently per agent. Resist adding "let's try mean-reversion too."
- **Strategy marketplace.** Way out of scope. Resist.
- **Mobile app.** Web responsive only. Resist.
- **Synchronous peer voting / quorum.** Explicitly rejected in PROJECT.md ("creates groupthink failure mode"). Resist any pull toward "let agents vote on each other's trades."
- **"Better" LLM via own API key (OpenAI / Anthropic).** Defeats the whole 0G integration. Resist.
- **AXL on the trade path** ("for redundancy"). Adds latency, breaks the post-trade-only invariant. Resist.

## Sources

- [0G Documentation — Inference](https://docs.0g.ai/developer-hub/building-on-0g/compute-network/inference) — rate limits (30/min sustained, 5 burst, 5 concurrent), model catalog volatility
- [0G Documentation — Storage SDK](https://docs.0g.ai/developer-hub/building-on-0g/storage/sdk) — file mode vs KV mode, AES-256/ECIES encryption, browser polyfill requirements
- [0G — Galileo testnet announcement](https://0g.ai/blog/introducing-v3-testnet-galileo) — testnet performance posture
- [0G Galileo Testnet Faucet](https://faucets.chain.link/0g-testnet-galileo) — faucet drip rate (0.1 0G/day per wallet)
- [Bun — Node.js Compatibility](https://bun.com/docs/runtime/nodejs-compat) — 99.7% compatibility, native binding caveats
- [Bun Compatibility 2026 retrospective](https://dev.to/alexcloudstar/bun-compatibility-in-2026-what-actually-works-what-does-not-and-when-to-switch-23eb) — node-gyp / native addons unsupported
- [Bun crypto rewrite tracking — Issue #13681](https://github.com/oven-sh/bun/issues/13681) — node:crypto edge cases
- [KeeperHub overview docs](https://docs.keeperhub.com/) — workflow primitives, Turnkey wallets, MCP/REST/CLI
- [KeeperHub blog — first hackathon](https://keeperhub.com/blog/008-first-hackathon-openagents) — feedback bounty separate from main prize
- [KeeperHub MCP repo](https://github.com/KeeperHub/mcp) — MCP server moved into main repo
- [ETHGlobal — KeeperHub prize](https://ethglobal.com/events/openagents/prizes/keeperhub) — submission requirements (no FEEDBACK.md mandate; feedback bounty separate)
- [Gensyn AXL — Introducing AXL](https://blog.gensyn.ai/introducing-axl/) — local HTTP API on `localhost:9002`, NAT-traversal claims
- [Gensyn AXL — Tech docs](https://docs.gensyn.ai/tech/agent-exchange-layer) — endpoints, manual peer key exchange
- [gensyn-ai/axl GitHub](https://github.com/gensyn-ai/axl) — daemon build steps (`make build`, ed25519 keys, `node-config.json`)
- [Yggdrasil Network — FAQ](https://yggdrasil-network.github.io/faq.html) — NAT/firewall behavior, TUN setup
- [Yggdrasil Network — Configuration](https://yggdrasil-network.github.io/configuration.html) — peer setup
- [Uniswap Sepolia V3 USDC/WETH pool](https://www.geckoterminal.com/sepolia-testnet/pools/0x9799b5edc1aa7d3fad350309b08df3f64914e244) — current pool depth observable
- [Uniswap docs — Testnets](https://support.uniswap.org/hc/en-us/articles/14580495154445-Testnets-on-Uniswap) — Sepolia caveats
- [Uniswap V3 deployments](https://docs.uniswap.org/contracts/v3/reference/deployments/ethereum-deployments) — QuoterV2 + Router addresses
- [Cobo agent wallet recipe — Uniswap V3 swap](https://www.cobo.com/agentic-wallet/recipes/uniswap-v3-swap) — `initializedTicksCrossed > 10` heuristic; `amountOutMinimum: 0` testnet acceptable
- [Circle Testnet Faucet](https://faucet.circle.com/) — 20 USDC per 2 hours per address
- [x402 protocol context — Zuplo](https://zuplo.com/blog/mcp-api-payments-with-x402) — x402 + MCP for autonomous agent payments
- [TradingAgents framework](https://github.com/TauricResearch/TradingAgents) — multi-agent LLM trading patterns; `with_structured_output(Schema)` reliability discipline
- [ETHGlobal — demo guidelines](https://ethglobal.com/events/openagents/prizes) — recorded demos accepted; common mistakes
- [Helix PRD v1](file:///Users/development/Desktop/hackathon/eth-open-agents/agentic-hedge-fund/Helix_PRD_v1.docx) — internal: 5-day plan, demo flow, agent matrix, schemas
- [Prima PRD v1](file:///Users/development/Desktop/hackathon/eth-open-agents/agentic-hedge-fund/Prima_PRD_v1.pdf) — internal: 14-step trade flow, audit modal structure, risk profile
- [PROJECT.md](file:///Users/development/Desktop/hackathon/eth-open-agents/agentic-hedge-fund/.planning/PROJECT.md) — internal: stack constraints, two-agent decision, `LearningBus` pattern

---

*Pitfalls research for: Autonomous AI trading agent product (Prima/Helix) using 0G + KeeperHub + Gensyn AXL on Sepolia, Bun runtime, hackathon submission*
*Researched: 2026-04-30*

# KeeperHub Integration Feedback

Submitted as part of ETHGlobal OpenAgents 2026 — KeeperHub feedback bounty (separate $500 pool, up to 2 teams × $250).

- **Repo:** https://github.com/<org>/agentic-hedge-fund (replace with final URL before submission)
- **Team:** Prima
- **Build window:** April 30 – May 5, 2026
- **Integration scope:** Two autonomous trading agents (`prima-cycle`, `prima-scalper`) on Sepolia USDC/WETH. Each agent has dedicated KeeperHub Turnkey-secured workflows (trade + reflect) executing Uniswap v3 swaps.

## Summary

Prima integrates KeeperHub as the execution layer (the "hands"). Each agent calls KeeperHub workflows via REST to trigger Uniswap v3 swaps; KeeperHub handles transaction simulation, submission, retries, and gas optimization. We hit and documented integration friction throughout the build; specific items below.

Per the bounty's "specific and actionable" criterion, every bullet below cites: 1) what we tried, 2) what we expected, 3) what happened, 4) the smallest reproducer or doc cite, and where helpful, 5) suggested fix.

---

## SDK Pain Points

(Populate incrementally during Phases 1-7. Each entry must be concrete and reproducible — no generic praise.)

- *Placeholder — Plan 03 will add: auth header format had to be negotiated empirically (Bearer vs X-API-Key). Tried in scripts/spikes/spike-keeperhub.ts; first 200 returned by `Authorization: Bearer ${KH_API_KEY}` (record the actual winner here after spike runs).*
- *Placeholder — Plan 03 will add: workflow `spec` JSON shape was not publicly documented. Captured shape via spike response body — paste excerpt here for posterity.*
- *Placeholder — Plan 04 will add: Turnkey wallet provisioning latency observed at <Xs after `POST /workflows`. Pitfall D mitigated via 30s polling.*

---

## Doc Gaps

(Each entry: a specific URL or section, what was missing, what would have unblocked us.)

- *Placeholder — Plan 03 will add: docs.keeperhub.com returned HTTP 403 to direct fetch from research; first-call verification was the only way to confirm REST shapes.*
- *Placeholder — Plan 04 will add: response field path for the Turnkey wallet ID/address was not documented; tried wallet.address, walletAddress, turnkeyAddress — record the actual canonical path here.*
- *Placeholder — Plan 04 will add: dryRun support on /execute was unknown; observed behavior pasted here.*

---

## Missing Features

(What would have made integration faster? Specific API or workflow primitive suggestions.)

- *Placeholder — examples to fill in: a TypeScript SDK, a workflow simulation/dry-run mode, OpenAPI spec on the public docs site, a Sepolia testnet "playground" that doesn't burn live credits.*

---

## What Worked Well

(Brief — bounty rewards problem identification, but balance is fair.)

- *Placeholder — examples to fill in once we've used it: REST API surface was minimal and predictable once auth was working; Turnkey wallet model meant we never touched private keys; pause/unpause primitive cleanly maps to our "Activate Agent" UX (EXEC-06).*

---

## Reproducers

(Each must include: 1) what you did, 2) what you expected, 3) what happened, 4) minimal code to reproduce. These flow into the SDK Pain Points / Doc Gaps sections above.)

- *(Phase 1+ will add specific code-level reproducers as they emerge.)*

---

## Bun + KeeperHub Compatibility

We chose Bun 1.3.x as the runtime. KeeperHub REST is plain `fetch()` — Bun-native. No native bindings, no compatibility issues observed.

(Will be filled in if anything surfaces during Phases 1-7.)

---

## Demo URL

(Add demo deployment URL on submission day.)

---

*Last updated: 2026-04-30 — initial template at end of Phase 0.*

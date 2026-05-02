---
phase: 00-scaffold-sponsor-spikes
plan: "07"
subsystem: provisioning
tags: [gap-closure, keeperhub, agents, eoa-wallets, workflow-ids]
dependency_graph:
  requires: ["00-04"]
  provides: ["00-08"]
  affects: ["config/agents.json", "packages/shared/src/schemas/agents.ts", "scripts/provision-agents.ts"]
tech_stack:
  added: ["viem/accounts (generatePrivateKey, privateKeyToAccount)"]
  patterns: ["EOA key generation", "KeeperHub REST API", "Zod schema validation"]
key_files:
  created: []
  modified:
    - packages/shared/src/schemas/agents.ts
    - scripts/provision-agents.ts
    - config/agents.json
    - .env.example
    - .env
decisions:
  - "EOA wallets generated locally via viem — KeeperHub has one shared org wallet per account"
  - "keeperHubWalletAddress stores org wallet from GET /api/user/wallet (field: walletAddress in response)"
  - "POST /api/workflows/create requires nodes:[] and edges:[] in body (undocumented requirement)"
metrics:
  duration: "~3 minutes"
  completed: "2026-05-02"
  tasks_completed: 3
  files_changed: 5
---

# Phase 00 Plan 07: Fix KeeperHub API Mismatches Summary

**One-liner:** Closed Gaps 1–3 from provisioning execution: walletId removed, /workflows/create endpoint fixed with nodes/edges, per-agent EOA wallets generated via viem, real KeeperHub workflow IDs in config.

## Gap Fix Status

### Gap 1 — walletId removed: FIXED ✓
- `walletId` field removed from `AgentSchema` in `packages/shared/src/schemas/agents.ts`
- `keeperHubWalletAddress` added (shared org wallet address, 0x-prefixed EVM address)
- All references to `walletId` removed from `scripts/provision-agents.ts` (comments only remain documenting the fix)

### Gap 2 — Wrong workflow endpoint: FIXED ✓
- Changed `POST /api/workflows` → `POST /api/workflows/create`
- Additional Rule 1 fix: API also requires `nodes: []` and `edges: []` in the request body (undocumented — discovered from 400 response `{"error":"Name, nodes, and edges are required"}`)

### Gap 3 — One shared KeeperHub org wallet: FIXED ✓
- Per-agent EOA wallets generated locally via `viem/accounts` `generatePrivateKey()` / `privateKeyToAccount()`
- Private keys written to `.env` as `AGENT_CYCLE_PRIVATE_KEY` and `AGENT_SCALPER_PRIVATE_KEY`
- KeeperHub org wallet fetched from `GET /api/user/wallet`
- Additional Rule 1 fix: Response uses `walletAddress` field (not `address`) — updated `getOrgWallet()` to check both

## Final config/agents.json

```json
{
  "prima-cycle": {
    "handle": "prima-cycle",
    "style": "cycle",
    "walletAddress": "0x5Ee4bA16c00D342b1b1e3168FA3e25e363E1C427",
    "keeperHubWalletAddress": "0xaffac0599e1f31ab3e2d78ecc8861b91bc70f66c",
    "tradeWorkflowId": "8c5ynm9ch8wyz9eijb66a",
    "reflectWorkflowId": "9xvvmszd7r4sj4fwf8ag8",
    "axlPort": 9002,
    "subscriptions": []
  },
  "prima-scalper": {
    "handle": "prima-scalper",
    "style": "scalper",
    "walletAddress": "0x6316F56fcA4BeCC668Deb031bE919d17284Cbc73",
    "keeperHubWalletAddress": "0xaffac0599e1f31ab3e2d78ecc8861b91bc70f66c",
    "tradeWorkflowId": "uhba6vvwtv4ocm3zxp2dh",
    "reflectWorkflowId": "ign1jbh0d5wp2x7f6m0ik",
    "axlPort": 9012,
    "subscriptions": []
  }
}
```

**Workflow IDs:** REAL (not placeholder) — created via POST /api/workflows/create ✓
**walletId field:** ABSENT on both agents ✓

## EOA Wallet Addresses (NOT private keys)

| Agent | EOA Address (walletAddress) | KeeperHub Org Wallet (keeperHubWalletAddress) |
|-------|-----------------------------|-----------------------------------------------|
| prima-cycle | `0x5Ee4bA16c00D342b1b1e3168FA3e25e363E1C427` | `0xaffac0599e1f31ab3e2d78ecc8861b91bc70f66c` |
| prima-scalper | `0x6316F56fcA4BeCC668Deb031bE919d17284Cbc73` | `0xaffac0599e1f31ab3e2d78ecc8861b91bc70f66c` |

## .env Keys Written

- `AGENT_CYCLE_PRIVATE_KEY` ✓ (appended to .env)
- `AGENT_SCALPER_PRIVATE_KEY` ✓ (appended to .env)
- `.env.example` updated with both keys documented ✓

## Typecheck

`bun --filter '*' typecheck`: **exit 0** across 9 workspaces:
- @prima/shared ✓
- @prima/adapters ✓
- @prima/learning-bus ✓
- @prima/api ✓
- @prima/og-sidecar ✓
- @prima/agent-runtime ✓
- @prima/agent-cycle ✓
- @prima/agent-scalper ✓
- @prima/scripts ✓

## Commits

| Task | Hash | Message |
|------|------|---------|
| Task 1 — Fix AgentSchema | `2e3b762` | fix(00-07): remove walletId from AgentSchema, add keeperHubWalletAddress |
| Task 2 — Rewrite provision-agents.ts | `d260ac4` | fix(00-07): rewrite provision-agents.ts with gap 1-3 fixes |
| Task 3 — .env.example + provisioning | `ec04493` | fix(00-07): update .env.example, run provisioning — real workflow IDs and EOA wallets |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] GET /api/user/wallet response uses `walletAddress` field, not `address`**
- **Found during:** Task 3 — first provisioning run
- **Issue:** API response: `{"walletAddress":"0xaffac0599e1f31ab3e2d78ecc8861b91bc70f66c",...}` — `getOrgWallet()` only checked `data['address']` and `data.wallet.address`
- **Fix:** Added `data['walletAddress']` as a fallback in the address extraction chain
- **Files modified:** `scripts/provision-agents.ts`
- **Commit:** `ec04493`

**2. [Rule 1 - Bug] POST /api/workflows/create requires `nodes` and `edges` in request body**
- **Found during:** Task 3 — first provisioning run
- **Issue:** API returned 400 `{"error":"Name, nodes, and edges are required"}` with spec-only body
- **Fix:** Added `nodes: []` and `edges: []` to the createWorkflow request body (KeeperHub creates default trigger+action nodes for empty arrays)
- **Files modified:** `scripts/provision-agents.ts`
- **Commit:** `ec04493`

## Open Items for Plan 00-08

Plan 00-08 (check-balances) will use these EOA wallet addresses:
- `prima-cycle.walletAddress`: `0x5Ee4bA16c00D342b1b1e3168FA3e25e363E1C427`
- `prima-scalper.walletAddress`: `0x6316F56fcA4BeCC668Deb031bE919d17284Cbc73`
- `keeperHubWalletAddress` (shared): `0xaffac0599e1f31ab3e2d78ecc8861b91bc70f66c`

Both EOA addresses are newly generated and unfunded on Sepolia — balance check will correctly show 0 ETH (testnet faucet needed before execution).

## Threat Surface Scan

No new trust boundaries introduced beyond what the plan's threat model already covers. The Rule 1 fix (additional field names checked in response parsing) does not expand attack surface.

## Self-Check

### Files Exist

| File | Status |
|------|--------|
| packages/shared/src/schemas/agents.ts | FOUND ✓ |
| scripts/provision-agents.ts | FOUND ✓ |
| config/agents.json | FOUND ✓ |
| .env.example | FOUND ✓ |
| .env | FOUND ✓ |

### Commits Exist

| Hash | Status |
|------|--------|
| 2e3b762 | FOUND ✓ |
| d260ac4 | FOUND ✓ |
| ec04493 | FOUND ✓ |

## Self-Check: PASSED

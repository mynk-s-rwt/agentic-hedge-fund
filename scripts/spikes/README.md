# Phase 0 Sponsor SDK Spikes

Each spike is a one-shot Bun script that proves a sponsor SDK runs under Bun
and exercises one happy-path call. Spikes are disposable — Phase 1 replaces
them with proper adapters in `packages/adapters/`.

## Pre-requisites

1. `bun install` at repo root must have completed.
2. `.env` must be populated. See `.env.example` for required vars.
3. The 0G broker private key must be funded via the 0G testnet faucet
   (https://faucet.0g.ai) — pre-fund 2x expected burn per Pitfall #1.
4. The `STORAGE_KEY` env var must be a 32-byte hex string (64 hex chars).
   Phase 0 uses a throwaway; Phase 1 derives it deterministically.

## Run order

```bash
mkdir -p logs

# 1. 0G Compute (TEE attestation smoke — proves processResponse works)
bun run spike:compute 2>&1 | tee logs/spike-compute.log

# 2. 0G Storage (file upload + KV round trip)
bun run spike:storage 2>&1 | tee logs/spike-storage.log

# 3. KeeperHub (workflow create + trigger — see Plan 03)
bun run spike:keeperhub 2>&1 | tee logs/spike-keeperhub.log
```

## Expected output (Compute)

```
[OK] broker initialized
[OK] ledger added (3 OG)
[OK] provider acknowledged
[OK] funds transferred to provider
[OK] request headers obtained
[OK] response: "OK"
[OK] chatId: chatcmpl-XXXX...
[OK] tee_verified: true
[OK] spike-0g-compute completed successfully
```

The verifier (Nyquist Validation) greps for `[OK] tee_verified: true` —
this is the success gate for Compute SDK Bun-compatibility.

## Expected output (Storage — see Plan 02 Task 2)

Four `[OK]` markers — one each for: file uploaded, file downloaded, KV set, KV get.

## Failure → Sidecar fallback

If either spike crashes under Bun with `Cannot find module 'fs'`-style errors,
`segfault`, `node-gyp`, `.node`, `.so`, `.dylib`, or `.dll` mentions:

1. Run `find node_modules -name '*.node'` to confirm native bindings.
2. Build the Node sidecar at `apps/og-sidecar/` (Plan 02 Task 3 — pre-scaffolded).
3. Document the failure mode and decision in `FEEDBACK.md` (Plan 06 owns the file).

## Pitfall reminders

- **Pitfall A** (Compute): `processResponse(providerAddress, chatId, content)`
  arg order. Wrong order = silent TEE failure on every call.
- **Pitfall B** (Storage): use `@0gfoundation/0g-ts-sdk@^1.2.8`,
  NOT `@0glabs/0g-ts-sdk@0.3.x` (deprecated labs scope).
- **Pitfall C** (Bun + native bindings): if any sponsor SDK pulls a `.node`
  binary, fall back to Node sidecar — do NOT proceed to Phase 1 with the
  question unresolved.
- **Pitfall G** (FEEDBACK.md): every spike-time pain point gets a specific,
  reproducible bullet in FEEDBACK.md. No generic praise; bounty is rejected
  on filler content.

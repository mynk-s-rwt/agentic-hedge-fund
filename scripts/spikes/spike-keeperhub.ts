// KeeperHub REST spike — proves the API surface works under Bun fetch.
//
// Resolves three unknowns from RESEARCH.md Open Questions:
//   #1 Auth header format (try Bearer; fallback X-API-Key; log winner)
//   #2 Workflow spec shape (capture full JSON response for Phase 1 adapter)
//   #3 Whether dryRun is supported on /execute (try; fall back to no-arg trigger)
//
// Pitfall D: after workflow creation, Turnkey wallet provisioning is async.
// Poll up to 30s for wallet.address to become non-null.
//
// Disposable. Phase 1 builds packages/adapters/keeperhub.ts as the real adapter.

const KH_BASE = process.env.KH_BASE_URL ?? 'https://app.keeperhub.com/api';
const KH_KEY = process.env.KH_API_KEY;

if (!KH_KEY) {
  console.error('[FAIL] KH_API_KEY missing in env');
  process.exit(1);
}

type AuthFormat = 'bearer' | 'x-api-key';

function buildHeaders(format: AuthFormat): HeadersInit {
  return format === 'bearer'
    ? { Authorization: `Bearer ${KH_KEY}`, 'Content-Type': 'application/json' }
    : { 'X-API-Key': `${KH_KEY}`, 'Content-Type': 'application/json' };
}

/** Negotiate auth format by hitting a benign GET endpoint. Returns the working format. */
async function negotiateAuth(): Promise<AuthFormat> {
  const probeUrl = `${KH_BASE}/chains`;
  for (const fmt of ['bearer', 'x-api-key'] as const) {
    try {
      const res = await fetch(probeUrl, { headers: buildHeaders(fmt) });
      console.log(`[INFO] auth probe ${fmt}: ${res.status}`);
      if (res.status === 200 || res.status === 404) {
        // 200 = endpoint exists + auth worked. 404 = endpoint name wrong but auth worked.
        // Either way, NOT 401/403 — auth format is right.
        return fmt;
      }
      if (res.status === 401 || res.status === 403) continue;
      console.log(`[INFO] ambiguous status ${res.status}, trying next format`);
    } catch (e) {
      console.log(`[INFO] probe ${fmt} threw:`, (e as Error).message);
    }
  }
  console.error(
    '[FAIL] neither Bearer nor X-API-Key auth format worked. Verify KH_API_KEY value and KeeperHub account status.',
  );
  process.exit(1);
}

async function main() {
  console.log('[INFO] Bun version:', Bun.version);
  console.log('[INFO] KH_BASE:', KH_BASE);

  const auth = await negotiateAuth();
  console.log(`[OK] auth_format_winner: ${auth}`);
  const headers = buildHeaders(auth);

  // === 1. Create a throwaway workflow on Sepolia, paused per EXEC-06 ===
  const workflowName = `spike-test-${Date.now()}`;
  const createBody = {
    name: workflowName,
    chain: 'sepolia',
    paused: true,
    description: 'Phase 0 spike — disposable workflow; safe to delete',
    spec: {},
  };
  console.log('[INFO] creating workflow:', workflowName);
  const createRes = await fetch(`${KH_BASE}/workflows`, {
    method: 'POST',
    headers,
    body: JSON.stringify(createBody),
  });
  const createText = await createRes.text();
  console.log(`[INFO] create status: ${createRes.status}`);
  console.log('[INFO] create response body:', createText);
  if (!createRes.ok) {
    console.error(`[FAIL] workflow create returned ${createRes.status}`);
    process.exit(1);
  }
  let created: any;
  try {
    created = JSON.parse(createText);
  } catch {
    console.error('[FAIL] could not parse create response as JSON');
    process.exit(1);
  }
  const workflowId = created.id ?? created.workflowId ?? created.workflow?.id;
  if (!workflowId) {
    console.error('[FAIL] workflow id missing from create response — capture above body shape for Phase 1 adapter');
    process.exit(1);
  }
  console.log(`[OK] workflow_created: ${workflowId}`);

  // === 2. Poll for Turnkey wallet (Pitfall D — async wallet provisioning) ===
  let walletAddress: string | undefined =
    created.wallet?.address ?? created.walletAddress ?? created.turnkeyAddress;
  const walletDeadline = Date.now() + 30_000;
  while (!walletAddress && Date.now() < walletDeadline) {
    await new Promise((r) => setTimeout(r, 2_000));
    const wfRes = await fetch(`${KH_BASE}/workflows/${workflowId}`, { headers });
    if (wfRes.ok) {
      const wf = await wfRes.json();
      walletAddress = wf.wallet?.address ?? wf.walletAddress ?? wf.turnkeyAddress;
      console.log(`[INFO] poll wallet: ${walletAddress ?? 'still null'}`);
    }
  }
  if (walletAddress) {
    console.log(`[OK] turnkey_wallet: ${walletAddress}`);
  } else {
    console.log('[WARN] wallet still null after 30s — possible Pitfall D; check KeeperHub dashboard');
  }

  // === 3. Trigger the workflow ===
  let execRes = await fetch(`${KH_BASE}/workflows/${workflowId}/execute`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ input: { dryRun: true } }),
  });
  let execBody = await execRes.text();
  console.log(`[INFO] execute (dryRun) status: ${execRes.status}`);
  console.log('[INFO] execute response body:', execBody);
  if (execRes.status === 422 || execRes.status === 400) {
    console.log('[INFO] dryRun unsupported; retrying without input');
    execRes = await fetch(`${KH_BASE}/workflows/${workflowId}/execute`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    execBody = await execRes.text();
    console.log(`[INFO] execute (no-arg) status: ${execRes.status}`);
    console.log('[INFO] execute response body:', execBody);
  }
  if (!execRes.ok) {
    console.error(`[FAIL] execute returned ${execRes.status}`);
  } else {
    let execution: any;
    try {
      execution = JSON.parse(execBody);
    } catch {
      execution = {};
    }
    const runId = execution.id ?? execution.runId ?? execution.executionId;
    console.log(`[OK] workflow_triggered: ${runId ?? 'unknown'}`);

    // === 4. Poll execution status up to 60s ===
    if (runId) {
      const deadline = Date.now() + 60_000;
      let last: any;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 2_000));
        const pollRes = await fetch(`${KH_BASE}/workflows/${workflowId}/executions/${runId}`, { headers });
        if (!pollRes.ok) {
          console.log('[INFO] poll status:', pollRes.status);
          continue;
        }
        last = await pollRes.json();
        const status = last.status ?? 'unknown';
        const txHash = last.txHash ?? last.tx_hash ?? last.transactionHash;
        console.log(`[INFO] status: ${status} txHash: ${txHash ?? 'null'}`);
        if (status === 'settled' || status === 'success' || status === 'failed' || status === 'completed') {
          if (txHash) console.log(`[OK] tx_hash: ${txHash}`);
          break;
        }
      }
      console.log('[INFO] final execution snapshot:', JSON.stringify(last ?? {}, null, 2));
    }
  }

  console.log('[OK] spike-keeperhub completed (some non-fatal warnings may have been logged)');
}

main().catch((e) => {
  console.error('[FAIL]', e);
  process.exit(1);
});

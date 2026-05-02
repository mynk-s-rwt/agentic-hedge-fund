import agentsConfig from '../../../config/agents.json';

import { AgentsConfigSchema } from '@prima/shared';

import { db, nowTs } from './db';
import { runMigrations } from './migrate';

export function runSeed() {
  runMigrations();
  const insertAccount = db.prepare(`
    INSERT OR IGNORE INTO accounts (id, owner_address, email, created_at)
    VALUES (?, ?, ?, ?)
  `);
  const upsertAgent = db.prepare(`
    INSERT INTO agents (
      handle,
      account_id,
      specialty,
      style,
      wallet_address,
      keeperhub_wallet_address,
      keeperhub_workflow_id,
      reflect_workflow_id,
      axl_port,
      status,
      active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(handle) DO UPDATE SET
      account_id = excluded.account_id,
      specialty = excluded.specialty,
      style = excluded.style,
      wallet_address = excluded.wallet_address,
      keeperhub_wallet_address = excluded.keeperhub_wallet_address,
      keeperhub_workflow_id = excluded.keeperhub_workflow_id,
      reflect_workflow_id = excluded.reflect_workflow_id,
      axl_port = excluded.axl_port
  `);

  const parsed = AgentsConfigSchema.parse(agentsConfig);
  const cycle = parsed['prima-cycle'];
  if (!cycle) {
    throw new Error('Missing prima-cycle config in config/agents.json');
  }

  const createdAt = nowTs();
  const operatorWallet = process.env.OPERATOR_WALLET_ADDRESS ?? cycle.walletAddress;

  insertAccount.run('operator', operatorWallet, 'operator@prima.local', createdAt);
  insertAccount.run('eth-momentum', cycle.walletAddress, 'eth-momentum', createdAt);

  upsertAgent.run(
    cycle.handle,
    'eth-momentum',
    'eth-momentum',
    cycle.style,
    cycle.walletAddress,
    cycle.keeperHubWalletAddress,
    cycle.tradeWorkflowId,
    cycle.reflectWorkflowId,
    cycle.axlPort,
    'paused',
    0,
  );

  return {
    operatorAccountId: 'operator',
    brokerAccountId: 'eth-momentum',
    agentHandle: cycle.handle,
  };
}

if (import.meta.main) {
  const result = runSeed();
  console.log(JSON.stringify({ ok: true, seeded: result }, null, 2));
}

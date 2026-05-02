import { db } from './db';

export function runMigrations() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      owner_address TEXT NOT NULL,
      email TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agents (
      handle TEXT PRIMARY KEY,
      account_id TEXT REFERENCES accounts(id),
      specialty TEXT,
      style TEXT NOT NULL,
      wallet_address TEXT NOT NULL,
      keeperhub_wallet_address TEXT NOT NULL,
      keeperhub_workflow_id TEXT NOT NULL,
      reflect_workflow_id TEXT,
      axl_peer_id TEXT,
      axl_port INTEGER NOT NULL,
      status TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS decisions (
      id TEXT PRIMARY KEY,
      agent_handle TEXT NOT NULL REFERENCES agents(handle),
      ts INTEGER NOT NULL,
      signal TEXT NOT NULL,
      confidence REAL NOT NULL,
      reasoning TEXT NOT NULL,
      chat_id TEXT,
      tee_verified INTEGER NOT NULL DEFAULT 0,
      storage_root TEXT
    );

    CREATE TABLE IF NOT EXISTS quotes (
      id TEXT PRIMARY KEY,
      decision_id TEXT NOT NULL REFERENCES decisions(id),
      amount_in TEXT NOT NULL,
      amount_out TEXT NOT NULL,
      route TEXT NOT NULL,
      price_impact REAL,
      calldata TEXT NOT NULL,
      ts INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS executions (
      run_id TEXT PRIMARY KEY,
      decision_id TEXT NOT NULL REFERENCES decisions(id),
      workflow_id TEXT NOT NULL,
      status TEXT NOT NULL,
      tx_hash TEXT,
      gas_used TEXT,
      retry_count INTEGER NOT NULL DEFAULT 0,
      logs TEXT,
      started_at INTEGER NOT NULL,
      finished_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS trades (
      id TEXT PRIMARY KEY,
      agent_handle TEXT NOT NULL REFERENCES agents(handle),
      decision_id TEXT NOT NULL REFERENCES decisions(id),
      execution_run_id TEXT NOT NULL REFERENCES executions(run_id),
      storage_root TEXT NOT NULL,
      fill_amount TEXT NOT NULL,
      pnl_delta TEXT,
      ts INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_rows (
      id TEXT PRIMARY KEY,
      agent_handle TEXT NOT NULL,
      outcome TEXT NOT NULL,
      decision_id TEXT,
      quote_id TEXT,
      execution_run_id TEXT,
      trade_id TEXT,
      axl_broadcast_status TEXT,
      axl_broadcast_id TEXT,
      ts INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_handle TEXT,
      type TEXT NOT NULL,
      payload TEXT NOT NULL,
      ts INTEGER NOT NULL
    );
  `);
}

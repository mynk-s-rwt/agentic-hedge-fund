import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { Database } from 'bun:sqlite';

const dbPath = resolve(process.env.PRIMA_DB_PATH ?? './data/prima.db');
mkdirSync(dirname(dbPath), { recursive: true });

export const db = new Database(dbPath);

db.exec('PRAGMA foreign_keys = ON;');

export function nowTs() {
  return Date.now();
}

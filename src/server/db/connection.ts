import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Resolve the SQLite location. On ephemeral hosts (e.g. Render) the container
// filesystem is wiped on every deploy/restart, so point this at a mounted
// persistent disk to keep data — including the migrated historical DB:
//   DASHBOARD_DB_PATH=/var/data/dashboard.db   (absolute file path — takes priority)
//   DATA_DIR=/var/data                         (directory; file is dashboard.db)
// Falls back to the repo-local data/dashboard.db for local development.
function resolveDbPath(): string {
  const explicit = process.env.DASHBOARD_DB_PATH?.trim();
  if (explicit) return path.resolve(explicit);
  const dir = process.env.DATA_DIR?.trim();
  if (dir) return path.resolve(dir, 'dashboard.db');
  return path.resolve(__dirname, '../../../data/dashboard.db');
}

const dbPath = resolveDbPath();

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

console.log(`[db] using SQLite at ${dbPath}`);

const sqlite = new Database(dbPath);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

export const db = drizzle(sqlite, { schema });
export { sqlite };

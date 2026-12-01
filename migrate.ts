import 'dotenv/config';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { up as initialSchema } from './migrations/001-initial-schema.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = path.resolve(__dirname, 'data');
const dbPath = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.resolve(dataDir, 'dolku-track.db');

fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

const migrations: Array<{ id: string; up: (database: Database.Database) => void }> = [
  { id: '001-initial-schema', up: initialSchema },
];

const apply = db.transaction(() => {
  for (const migration of migrations) {
    const applied = db.prepare('SELECT 1 FROM schema_migrations WHERE id = ?').get(migration.id);
    if (applied) continue;
    migration.up(db);
    db.prepare('INSERT INTO schema_migrations (id) VALUES (?)').run(migration.id);
  }
});

apply();
db.close();
console.log(`Dolku Track database migrated: ${dbPath}`);

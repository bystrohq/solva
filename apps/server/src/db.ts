/**
 * SQLite local (better-sqlite3). Archivo en `.deska-local/` (gitignoreado).
 *
 * No importar este módulo desde `app.ts`: abre el archivo al importarse y los
 * tests unitarios no lo necesitan. Los repositorios de Orq 2 lo importan.
 *
 * Migraciones: por ahora `CREATE TABLE IF NOT EXISTS` idempotente. Cuando haya
 * cambios de esquema, pasar a `user_version` + migraciones numeradas.
 */
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { env } from './env.js'

const dbPath = resolve(process.cwd(), env.DATABASE_PATH)
mkdirSync(dirname(dbPath), { recursive: true })

export const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')
db.pragma('busy_timeout = 5000')

db.exec(`
  CREATE TABLE IF NOT EXISTS rooms (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    created_at  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS items (
    id          TEXT PRIMARY KEY,
    room_id     TEXT NOT NULL,
    name        TEXT NOT NULL,
    brand       TEXT,
    model       TEXT,
    condition   TEXT NOT NULL DEFAULT 'used',
    quantity    INTEGER NOT NULL DEFAULT 1,
    status      TEXT NOT NULL DEFAULT 'draft',
    price       REAL,
    ml_item_id  TEXT,
    bbox_json   TEXT,
    notes       TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_items_room ON items(room_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_items_ml ON items(ml_item_id) WHERE ml_item_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS evaluations (
    id              TEXT PRIMARY KEY,
    item_id         TEXT NOT NULL,
    suggested_price REAL NOT NULL,
    currency        TEXT NOT NULL,
    payload_json    TEXT NOT NULL,
    created_at      TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS questions (
    id            TEXT PRIMARY KEY,
    item_id       TEXT NOT NULL,
    ml_question_id TEXT,
    text          TEXT NOT NULL,
    asker         TEXT,
    status        TEXT NOT NULL DEFAULT 'pending',
    draft         TEXT,
    answer        TEXT,
    block_reasons TEXT NOT NULL DEFAULT '[]',
    received_at   TEXT NOT NULL,
    answered_at   TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_questions_item ON questions(item_id);

  CREATE TABLE IF NOT EXISTS ml_connections (
    id                TEXT PRIMARY KEY,
    site_id           TEXT NOT NULL,
    nickname          TEXT,
    access_token_enc  TEXT,
    refresh_token_enc TEXT,
    expires_at        TEXT,
    scopes            TEXT NOT NULL DEFAULT '[]',
    updated_at        TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ml_oauth_states (
    state         TEXT PRIMARY KEY,
    code_verifier TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    used          INTEGER NOT NULL DEFAULT 0
  );
`)

export type Db = typeof db

/**
 * Local SQLite database (better-sqlite3).
 *
 * Supports `:memory:` for isolated unit/integration tests and a file path under
 * `.deska-local/` for dev/demo. Calling `createDatabase` is explicit so importing
 * this module does not touch the filesystem during tests.
 */
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { env } from './env.js'

export type SqliteDatabase = Database.Database

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS rooms (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    image_url   TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS items (
    id                  TEXT PRIMARY KEY,
    room_id             TEXT NOT NULL,
    name                TEXT NOT NULL,
    description         TEXT,
    brand               TEXT,
    model               TEXT,
    condition           TEXT NOT NULL DEFAULT 'used',
    quantity            INTEGER NOT NULL DEFAULT 1,
    status              TEXT NOT NULL DEFAULT 'draft',
    price               REAL,
    ml_item_id          TEXT,
    ml_permalink        TEXT,
    image_url           TEXT,
    ml_picture_ids_json TEXT,
    bbox_json           TEXT,
    notes               TEXT,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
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
  CREATE INDEX IF NOT EXISTS idx_evaluations_item ON evaluations(item_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS questions (
    id             TEXT PRIMARY KEY,
    item_id        TEXT NOT NULL,
    ml_question_id TEXT,
    text           TEXT NOT NULL,
    asker          TEXT,
    status         TEXT NOT NULL DEFAULT 'pending',
    draft          TEXT,
    answer         TEXT,
    block_reasons  TEXT NOT NULL DEFAULT '[]',
    received_at    TEXT NOT NULL,
    answered_at    TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_questions_item ON questions(item_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_questions_ml ON questions(ml_question_id) WHERE ml_question_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS policies (
    id                    TEXT PRIMARY KEY,
    item_id               TEXT UNIQUE,
    floor_price           REAL NOT NULL,
    target_price          REAL NOT NULL,
    max_auto_discount_pct REAL NOT NULL DEFAULT 15,
    min_margin_pct        REAL NOT NULL DEFAULT 20,
    auto_reply            INTEGER NOT NULL DEFAULT 0,
    tone                  TEXT NOT NULL DEFAULT 'friendly',
    blocked_terms_json    TEXT NOT NULL DEFAULT '[]',
    updated_at            TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ml_connections (
    id                TEXT PRIMARY KEY,
    site_id           TEXT NOT NULL,
    user_id           TEXT,
    nickname          TEXT,
    access_token_enc  TEXT,
    refresh_token_enc TEXT,
    expires_at        TEXT,
    scopes            TEXT NOT NULL DEFAULT '[]',
    last_sync_at      TEXT,
    updated_at        TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ml_oauth_states (
    state         TEXT PRIMARY KEY,
    code_verifier TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    used          INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS webhook_events (
    event_id    TEXT PRIMARY KEY,
    topic       TEXT NOT NULL,
    resource    TEXT NOT NULL,
    received_at TEXT NOT NULL
  );
`

export function createDatabase(databasePath: string = env.DATABASE_PATH): SqliteDatabase {
  const isMemory = databasePath === ':memory:'
  const resolved = isMemory ? ':memory:' : resolve(process.cwd(), databasePath)
  if (!isMemory) {
    mkdirSync(dirname(resolved), { recursive: true })
  }

  const database = new Database(resolved)
  if (!isMemory) {
    database.pragma('journal_mode = WAL')
  }
  database.pragma('foreign_keys = ON')
  database.pragma('busy_timeout = 5000')
  database.exec(SCHEMA_SQL)

  // Additive column migrations for pre-existing local SQLite files
  ensureColumn(database, 'rooms', 'image_url', 'TEXT')
  ensureColumn(database, 'rooms', 'updated_at', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(database, 'items', 'description', 'TEXT')
  ensureColumn(database, 'items', 'ml_permalink', 'TEXT')
  ensureColumn(database, 'items', 'image_url', 'TEXT')
  ensureColumn(database, 'items', 'ml_picture_ids_json', 'TEXT')
  ensureColumn(database, 'ml_connections', 'user_id', 'TEXT')
  ensureColumn(database, 'ml_connections', 'last_sync_at', 'TEXT')

  return database
}

function ensureColumn(database: SqliteDatabase, table: string, column: string, definition: string) {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
  if (!columns.some((col) => col.name === column)) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

let singletonDb: SqliteDatabase | null = null

export function getDb(): SqliteDatabase {
  if (!singletonDb) {
    singletonDb = createDatabase(env.DATABASE_PATH)
  }
  return singletonDb
}

export type Db = SqliteDatabase

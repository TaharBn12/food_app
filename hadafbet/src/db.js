import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password TEXT NOT NULL,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  wagered INTEGER NOT NULL DEFAULT 0,
  referral_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  code_customized INTEGER NOT NULL DEFAULT 0,
  referred_by INTEGER REFERENCES users(id),
  referral_status TEXT NOT NULL DEFAULT 'none' CHECK (referral_status IN ('none','pending','qualified','review')),
  signup_ip TEXT,
  last_refill_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS users_referred_by ON users(referred_by);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  ref TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS transactions_user ON transactions(user_id, id);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  sport TEXT NOT NULL,
  league TEXT NOT NULL,
  home TEXT NOT NULL,
  away TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('upcoming','live','finished','cancelled')),
  home_score INTEGER,
  away_score INTEGER,
  minute INTEGER,
  detail TEXT,
  markets TEXT NOT NULL DEFAULT '{}',
  odds_at INTEGER NOT NULL DEFAULT 0,
  finished_at INTEGER,
  meta TEXT
);
CREATE INDEX IF NOT EXISTS matches_status ON matches(status, starts_at);

CREATE TABLE IF NOT EXISTS odds_history (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  minute INTEGER,
  home_score INTEGER,
  away_score INTEGER,
  home REAL, draw REAL, away REAL
);
CREATE INDEX IF NOT EXISTS odds_history_match ON odds_history(match_id, at);

CREATE TABLE IF NOT EXISTS bets (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  request_id TEXT NOT NULL,
  stake INTEGER NOT NULL,
  odds REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','won','lost','void')),
  payout INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  settled_at INTEGER,
  UNIQUE (user_id, request_id)
);
CREATE TABLE IF NOT EXISTS bet_selections (
  id INTEGER PRIMARY KEY,
  bet_id INTEGER NOT NULL REFERENCES bets(id),
  match_id TEXT NOT NULL REFERENCES matches(id),
  market TEXT NOT NULL,
  selection TEXT NOT NULL,
  line REAL,
  odds REAL NOT NULL,
  result TEXT NOT NULL DEFAULT 'open' CHECK (result IN ('open','won','lost','void'))
);
CREATE INDEX IF NOT EXISTS selections_match ON bet_selections(match_id, result);
CREATE INDEX IF NOT EXISTS selections_bet ON bet_selections(bet_id);

CREATE TABLE IF NOT EXISTS game_rounds (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  game TEXT NOT NULL,
  stake INTEGER NOT NULL,
  payout INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS game_rounds_user ON game_rounds(user_id, id);

CREATE TABLE IF NOT EXISTS referral_clicks (
  user_id INTEGER NOT NULL REFERENCES users(id),
  visitor TEXT NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY (user_id, visitor, day)
);
CREATE TABLE IF NOT EXISTS commissions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  source_user_id INTEGER REFERENCES users(id),
  level INTEGER NOT NULL,
  kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  claimed_at INTEGER,
  UNIQUE (user_id, kind, source_id)
);
CREATE INDEX IF NOT EXISTS commissions_user ON commissions(user_id, claimed_at);

`;

export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const raw = new DatabaseSync(path);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  raw.exec(SCHEMA);

  const cache = new Map();
  const prepare = (sql) => {
    if (!cache.has(sql)) cache.set(sql, raw.prepare(sql));
    return cache.get(sql);
  };
  let depth = 0;
  return {
    get: (sql, ...args) => prepare(sql).get(...args),
    all: (sql, ...args) => prepare(sql).all(...args),
    run: (sql, ...args) => prepare(sql).run(...args),
    /** Synchronous transaction; nested calls join the outer one. */
    tx(fn) {
      if (depth > 0) return fn();
      raw.exec('BEGIN IMMEDIATE');
      depth++;
      try {
        const result = fn();
        raw.exec('COMMIT');
        return result;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      } finally {
        depth--;
      }
    },
    close: () => raw.close(),
  };
}

/** Saves a gzipped JSON snapshot of every table into backups/. Needs DATABASE_URL. */
import { mkdir, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { openDb } from '../src/db.js';
import { config } from '../src/config.js';

const TABLES = [
  'users', 'settings', 'messages', 'notifications', 'tickets', 'promo_codes', 'promo_redemptions',
  'logins', 'email_tokens', 'sessions', 'transactions', 'matches', 'odds_history', 'bets',
  'bet_selections', 'game_rounds', 'crash_bets', 'deposits', 'referral_clicks', 'commissions',
];

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to back up the server database.');
const db = await openDb(config.database);
try {
  const snapshot = { at: new Date().toISOString(), tables: {} };
  for (const table of TABLES) snapshot.tables[table] = await db.all(`SELECT * FROM ${table}`);
  const dir = process.env.BACKUP_DIR || 'backups';
  const name = `hadafbet-${new Date().toISOString().slice(0, 10)}.json.gz`;
  await mkdir(dir, { recursive: true });
  await writeFile(`${dir}/${name}`, gzipSync(JSON.stringify(snapshot)));
  console.log(`Backup written: ${dir}/${name} (${TABLES.length} tables, ${snapshot.tables.users.length} users)`);
} finally {
  await db.close();
}

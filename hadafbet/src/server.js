import { config } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { createProvider } from './providers/index.js';

if (process.env.RENDER && !process.env.DATABASE_URL) throw new Error('Set DATABASE_URL: files on this host are erased on every restart.');
const db = await openDb(config.database);
const app = createApp(db);
app.provider = createProvider(app.matches);
await app.matches.load();
await app.site.load();
await app.matches.retireOthers(app.provider.name);
async function tidy() {
  await app.betting.sweep();
  await app.matches.prune();
}
await tidy();
setInterval(() => tidy().catch((error) => console.error('cleanup failed:', error.message)), 3_600_000).unref();

app.server.listen(config.port, '0.0.0.0', () => {
  console.log(`HadafBet on http://localhost:${config.port} (provider: ${app.provider.name})`);
  app.provider.start();
  app.crash.start().catch((error) => console.error('crash game did not start:', error.message));
  if (!app.mail.enabled) console.log('Mail is off: set BREVO_API_KEY and MAIL_FROM to confirm emails and recover passwords');
});

function shutdown() {
  app.provider.stop();
  app.crash.stop();
  app.closeStreams();
  app.server.close(async () => { await db.close(); process.exit(0); });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

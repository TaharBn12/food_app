import { config } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { createProvider } from './providers/index.js';

const db = openDb(config.dbPath);
const app = createApp(db);
app.provider = createProvider(app.matches);
app.matches.retireOthers(app.provider.name);
app.matches.prune();
setInterval(() => app.matches.prune(), 3_600_000).unref();

app.server.listen(config.port, '0.0.0.0', () => {
  console.log(`HadafBet on http://localhost:${config.port} (provider: ${app.provider.name})`);
  app.provider.start();
});

function shutdown() {
  app.provider.stop();
  app.closeStreams();
  app.server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

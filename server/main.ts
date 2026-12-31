import { LiveFeed, buildApp, getStats } from './app.ts';
import { Store } from './db.ts';
import { Fleet } from './fleet.ts';
import { readPage } from './ledger.ts';
import { Reader } from './reader.ts';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env first.');

const store = new Store(url);
await store.migrate();
const fleet = new Fleet();
const feed = new LiveFeed();
const reader = new Reader({ store, fleet, readPage, onLeft: (ship) => feed.send('left', ship) });
await reader.load();

const app = await buildApp({ store, fleet, reader, feed });
const port = Number(process.env.PORT ?? 8787);
await app.listen({ port, host: '0.0.0.0' });
console.log(`Navo is listening on ${port} with ${fleet.size} ships in memory`);
reader.start();

// Also keeps idle connections open through proxies.
const beat = setInterval(() => {
  getStats({ store, fleet, reader }).then(
    (stats) => feed.send('stats', stats),
    (e) => console.error('stats failed:', e.message),
  );
}, 10_000);

let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  clearInterval(beat);
  reader.halt();
  feed.end();
  await app.close();
  await store.close();
  process.exit(0);
}
process.on('SIGTERM', close);
process.on('SIGINT', close);

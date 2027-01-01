import { LiveFeed, buildApp, getStats } from './app.ts';
import { Captains } from './captains.ts';
import { Store } from './db.ts';
import { Fleet } from './fleet.ts';
import { pastVoyages, readPage, stakesOf } from './ledger.ts';
import { pi } from './pi.ts';
import { Reader } from './reader.ts';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env first.');

const store = new Store(url);
await store.waitUntilUp();
await store.migrate();
const fleet = new Fleet();
const feed = new LiveFeed();
const reader = new Reader({ store, fleet, readPage, onLeft: (ship) => feed.send('left', ship) });
await reader.load();

const captains = new Captains({ store, fleet, pi, ledger: { stakesOf, pastVoyages } });
const app = await buildApp({
  store,
  fleet,
  reader,
  feed,
  captains,
  validationKey: process.env.PI_VALIDATION_KEY?.trim(),
  onRailway: !!process.env.RAILWAY_ENVIRONMENT_ID,
});
const port = Number(process.env.PORT ?? 8787);
await app.listen({ port, host: '0.0.0.0' });
console.log(`Navo is listening on ${port} with ${fleet.size} ships in memory`);
reader.start();

const sendStats = () => {
  getStats({ store, fleet, reader }).then(
    (stats) => feed.send('stats', stats),
    (e) => console.error('stats failed:', e.message),
  );
};
// Also keeps idle connections open through proxies.
const beat = setInterval(sendStats, 10_000);

let watched = Date.now() / 1000;
const harbour = setInterval(() => {
  const now = Date.now() / 1000;
  const home = fleet.cameHome(watched, now);
  watched = now;
  if (!home.length) return;
  for (const ship of home.toReversed()) feed.send('home', ship);
  fleet.refresh();
  sendStats();
}, 2000);

let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  clearInterval(beat);
  clearInterval(harbour);
  reader.halt();
  feed.end();
  await app.close();
  await store.close();
  process.exit(0);
}
process.on('SIGTERM', close);
process.on('SIGINT', close);

// Needs the local test database: see "Run it" in README.md.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import type { ShipDetail } from '../shared/api.ts';
import { LiveFeed, buildApp } from '../server/app.ts';
import { Store } from '../server/db.ts';
import { Fleet } from '../server/fleet.ts';
import type { LedgerShip, ReadPage } from '../server/ledger.ts';
import { Reader } from '../server/reader.ts';

const store = new Store(process.env.TEST_DATABASE_URL ?? 'postgres://navo:navo@127.0.0.1:5433/navo_test');
const now = () => Math.floor(Date.now() / 1000);

let ledger: LedgerShip[] = [];
let failAt = -1;
const PAGE = 2;
/** A small pretend ledger. The cursor is the ledger id of the last ship read. */
const readPage: ReadPage = async (cursor) => {
  const from = cursor ? ledger.filter((s) => s.ledgerId <= cursor).length : 0;
  if (failAt >= 0 && from >= failAt) throw new Error('ledger is down');
  const ships = ledger.slice(from, from + PAGE);
  return { ships, cursor: ships.at(-1)?.ledgerId ?? cursor, more: ships.length === PAGE };
};
const stake = (n: number, over: Partial<LedgerShip> = {}): LedgerShip => ({
  ledgerId: `LEDGER${String(n).padStart(4, '0')}`,
  wallet: `GWALLET${n}`,
  amount: '50.5000000',
  departedAt: now() - 60,
  homeAt: now() + 30 * 86_400,
  ...over,
});

function setup() {
  const fleet = new Fleet();
  const announced: ShipDetail[] = [];
  const reader = new Reader({ store, fleet, readPage, pageGapMs: 0, onLeft: (s) => announced.push(s) });
  return { fleet, announced, reader };
}

before(() => store.migrate());
beforeEach(async () => {
  ledger = [];
  failAt = -1;
  await store.pool.query('truncate ships, reader_state');
});
after(() => store.close());

test('the first read is quiet, then each new stake is announced once', async () => {
  const { fleet, announced, reader } = setup();
  ledger = [1, 2, 3, 4, 5].map((n) => stake(n));
  await reader.catchUp();
  assert.equal(fleet.size, 5);
  assert.equal(announced.length, 0);
  assert.equal(reader.ready, true);

  ledger.push(stake(6));
  await reader.catchUp();
  await reader.catchUp();
  assert.equal(fleet.size, 6);
  assert.equal(announced.length, 1);
  assert.equal(announced[0]!.amount, '50.5');
});

test('after an outage, old stakes join without being called new', async () => {
  const { fleet, announced, reader } = setup();
  await reader.catchUp();
  ledger = [stake(1, { departedAt: now() - 7200 }), stake(2)];
  await reader.catchUp();
  assert.equal(fleet.size, 2);
  assert.equal(announced.length, 1);
});

test('a read that dies half way carries on where it stopped', async () => {
  const first = setup();
  ledger = [1, 2, 3, 4, 5].map((n) => stake(n));
  failAt = 4;
  await assert.rejects(first.reader.catchUp(), /ledger is down/);
  assert.equal(first.reader.ready, false);

  failAt = -1;
  const second = setup();
  await second.reader.load();
  assert.equal(second.fleet.size, 4);
  await second.reader.catchUp();
  assert.equal(second.fleet.size, 5);
});

test('only a ship that was home and is gone from the ledger counts as collected', async () => {
  const { fleet, reader } = setup();
  const home = { departedAt: now() - 9000, homeAt: now() - 5000 };
  ledger = [stake(1, home), stake(2, home), stake(3)];
  await reader.catchUp();
  await store.pool.query('update ships set last_checked = last_checked - 100');

  ledger = [ledger[1]!]; // 1 was collected; 3 vanished although it is still locked, which cannot be a collection
  assert.equal(await reader.sweep(), 1);
  assert.equal(fleet.size, 2);
  const { rows } = await store.pool.query('select ledger_id from ships where collected_at is not null');
  assert.deepEqual(rows, [{ ledger_id: 'LEDGER0001' }]);
});

test('a sweep that fails marks nothing', async () => {
  const { fleet, reader } = setup();
  const home = { departedAt: now() - 9000, homeAt: now() - 5000 };
  ledger = [1, 2, 3, 4, 5].map((n) => stake(n, home));
  await reader.catchUp();
  await store.pool.query('update ships set last_checked = last_checked - 100');
  failAt = 2;
  await assert.rejects(reader.sweep());
  assert.equal(fleet.size, 5);
});

test('nothing public ever carries a wallet or a ledger id', async () => {
  const { fleet, reader } = setup();
  ledger = [
    stake(1),
    stake(2, { homeAt: 9_000_000_000_000 }),
    stake(3, { amount: '7000000.0000000' }),
    stake(4, { homeAt: now() - 5, departedAt: now() - 90_000 }),
  ];
  await reader.catchUp();
  const app = await buildApp({ store, fleet, reader, feed: new LiveFeed() });
  const get = async (url: string) => {
    const res = await app.inject(url);
    assert.equal(res.statusCode, 200, url);
    return res.body;
  };
  const recent = await get('/api/recent');
  const bodies = [recent, await get('/api/ships?order=left'), await get('/api/ships?order=home'), await get('/api/sea/overview')];
  const { recent: ships, stats, home } = JSON.parse(recent);
  assert.deepEqual(Object.keys(home[0]).sort(), ['at', 'c', 'key', 's', 'voyage'], 'a homecoming has no amount and no id');
  assert.deepEqual([stats.shipsAtSea, stats.inHarbour, stats.leftToday], [3, 1, 3]);
  for (const s of ships) bodies.push(await get(`/api/ships/${s.id}`));
  let onTiles = 0;
  for (let col = 0; col < 5; col += 1) {
    for (let row = 0; row < 37; row += 1) {
      const body = await get(`/api/sea/tiles/${col}/${row}`);
      onTiles += JSON.parse(body).length;
      bodies.push(body);
    }
  }
  assert.equal(onTiles, 3);
  for (const body of bodies) assert.doesNotMatch(body, /GWALLET|LEDGER|wallet|ledger/i);
  assert.equal((await app.inject('/api/ships/LEDGER0001')).statusCode, 404);
  assert.equal((await app.inject('/api/sea/tiles/99/0')).statusCode, 400);
  await app.close();
});

test('each ship comes home once, in the moment its lock ends', async () => {
  const { fleet, reader } = setup();
  const t = now();
  ledger = [stake(1, { homeAt: t + 10, departedAt: t - 90 }), stake(2, { homeAt: t + 12 }), stake(3)];
  await reader.catchUp();
  assert.equal(fleet.cameHome(t, t + 9).length, 0);
  assert.deepEqual(fleet.cameHome(t + 9, t + 10).map((s) => s.voyage), [100]);
  assert.equal(fleet.cameHome(t + 10, t + 12).length, 1);
  assert.equal(fleet.cameHome(t + 12, t + 60).length, 0);
});

test('the list pages through every ship once, soonest home first', async () => {
  const { fleet, reader } = setup();
  ledger = Array.from({ length: 95 }, (_, i) => stake(i + 1, { homeAt: now() + 1000 + ((i * 37) % 95) * 60 }));
  await reader.catchUp();
  const seen: ShipDetail[] = [];
  let after: string | null = null;
  do {
    const page = fleet.page('home', after, 40);
    seen.push(...page.ships);
    after = page.next;
  } while (after);
  assert.equal(new Set(seen.map((s) => s.id)).size, 95);
  assert.ok(seen.every((s, i) => i === 0 || s.h >= seen[i - 1]!.h));
});

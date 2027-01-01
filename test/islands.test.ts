// Docking at islands. Needs the local test database: see "Run it" in README.md.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import type { IslandCount, IslandRecord, Me, ShipDetail } from '../shared/api.ts';
import { ISLANDS, STAGES, stageOf } from '../shared/islands.ts';
import { LiveFeed, buildApp } from '../server/app.ts';
import { Captains } from '../server/captains.ts';
import { Store } from '../server/db.ts';
import { Fleet } from '../server/fleet.ts';
import type { LedgerShip } from '../server/ledger.ts';

// Its own database, because test files run side by side.
const store = new Store(process.env.TEST_ISLANDS_DATABASE_URL ?? 'postgres://navo:navo@127.0.0.1:5433/navo_test_islands');
const now = () => Math.floor(Date.now() / 1000);
const WALLETS: Record<string, string> = { ada: `G${'A'.repeat(55)}`, ben: `G${'B'.repeat(55)}`, ben2: `G${'B'.repeat(55)}` };

const stake = (n: number, wallet: string, days: number): LedgerShip => ({
  ledgerId: `LEDGER${n}`, wallet, amount: '1234.5670000', departedAt: now() - 40 * 86_400, homeAt: now() + days * 86_400,
});

async function setup() {
  const fleet = new Fleet();
  const stakes = [stake(1, WALLETS.ada!, 30), stake(2, WALLETS.ada!, 90), stake(3, WALLETS.ben!, 60), stake(4, WALLETS.ada!, -3)];
  fleet.add(await store.saveShips(stakes, now()));
  const captains = new Captains({
    store,
    fleet,
    pi: {
      user: async (token) => ({ uid: `u-${token}`, username: `${token}-name` }),
      wallets: async (token) => ({ addresses: WALLETS[token] ? [WALLETS[token]] : [], access: 'granted' }),
    },
    ledger: { stakesOf: async (w) => stakes.filter((s) => s.wallet === w), pastVoyages: async () => [] },
  });
  const app = await buildApp({ store, fleet, reader: { ready: true, readAt: now() }, captains, feed: new LiveFeed() });
  const signIn = async (who: string) => ({ authorization: `Bearer ${(await captains.signIn(who)).session}` });
  const me = async (as: Record<string, string>) => (await app.inject({ url: '/api/me', headers: as })).json<Me>();
  const dock = (as: Record<string, string>, ship: string, island: string | null) => app.inject({ method: 'PUT', url: `/api/me/ships/${ship}/island`, headers: as, payload: { island } });
  const island = async (id: string) => (await app.inject(`/api/islands/${id}`)).json<IslandRecord>();
  const captainsAt = async (id: string) => (await app.inject('/api/islands')).json<IslandCount[]>().find((i) => i.id === id)!.captains;
  const ship = async (id: string) => (await app.inject(`/api/ships/${id}`)).json<ShipDetail>();
  const note = (as: Record<string, string>, about: string, words: string) => app.inject({ method: 'POST', url: '/api/me/notes', headers: as, payload: { about, words } });
  return { app, captains, fleet, signIn, me, dock, island, captainsAt, ship, note };
}
/** As if this much time had passed since every docking. */
const wait = (seconds: number) => store.pool.query('update dockings set docked_at = docked_at - $1', [seconds]);

before(() => store.migrate());
beforeEach(() => store.pool.query('truncate ships, reader_state, captains, wallets, sessions, purchases, flags, dockings, visits, notes cascade'));
after(() => store.close());

test('the list of islands is sound, and growth starts with the first captain', () => {
  assert.equal(new Set(ISLANDS.map((i) => i.id)).size, ISLANDS.length);
  assert.deepEqual(ISLANDS.map((i) => i.name), ISLANDS.map((i) => i.name).toSorted((a, b) => a.localeCompare(b, 'en')), 'A to Z, so no app is put first');
  assert.deepEqual([0, 1, 10, 11, 50, 51, 200, 201, 500, 501].map((n) => STAGES[stageOf(n)]!.name),
    ['Beach', 'Settlement', 'Settlement', 'Village', 'Village', 'Town', 'Town', 'City', 'City', 'Metropolis']);
});

test('docking shows as the captain\'s choice, without amount, day or wallet', async () => {
  const { app, signIn, me, dock, island, ship, captainsAt } = await setup();
  const ada = await signIn('ada');
  const mine = (await me(ada)).ships.find((s) => s.status === 'at-sea')!;
  const done = await dock(ada, mine.id, 'fruity-pi');
  assert.equal(done.statusCode, 200);
  assert.equal(done.json<Me>().ships.find((s) => s.id === mine.id)!.island, 'fruity-pi');
  assert.deepEqual(done.json<Me>().islands.first, ['fruity-pi']);
  assert.equal((await ship(mine.id)).island, 'fruity-pi');
  assert.equal(await captainsAt('fruity-pi'), 1);
  const page = await island('fruity-pi');
  assert.equal(page.first!.captain, undefined, 'nameless until they say so');
  assert.equal(page.first!.ship!.id, mine.id);
  for (const secret of ['1234', WALLETS.ada!, 'LEDGER', 'ada-name', String(mine.h), String(mine.departedAt)]) {
    assert.ok(!JSON.stringify(page).includes(secret), `${secret} is on the island page`);
  }
  await app.inject({ method: 'PATCH', url: '/api/me', headers: ada, payload: { showName: true } });
  assert.equal((await island('fruity-pi')).first!.captain, 'ada-name');
});

test('an island counts captains, not ships', async () => {
  const { signIn, me, dock, island, captainsAt } = await setup();
  const ada = await signIn('ada');
  for (const s of (await me(ada)).ships) assert.equal((await dock(ada, s.id, 'bnpi')).statusCode, 200, `a ${s.status} ship`);
  assert.equal(await captainsAt('bnpi'), 1);
  assert.equal((await island('bnpi')).lately.length, 1, 'one line each, so a captain\'s ships are not listed together');
  const ben = await signIn('ben');
  await dock(ben, (await me(ben)).ships[0]!.id, 'bnpi');
  assert.equal(await captainsAt('bnpi'), 2);
});

test('only your own ship can dock, only at a real island, and only signed in', async () => {
  const { signIn, me, dock, app, captainsAt, fleet } = await setup();
  const ada = await signIn('ada');
  const wild = fleet.page('home', null, 40).ships.find((s) => !s.claimed)!;
  assert.equal((await dock(ada, wild.id, 'bnpi')).statusCode, 404, 'a ship nobody claimed');
  const ben = await signIn('ben');
  const bens = (await me(ben)).ships[0]!;
  assert.equal((await dock(ada, bens.id, 'bnpi')).statusCode, 404, 'someone else\'s ship');
  assert.equal((await dock(ben, bens.id, 'atlantis')).statusCode, 400);
  assert.equal((await dock({}, bens.id, 'bnpi')).statusCode, 401);
  assert.equal((await app.inject('/api/islands/atlantis')).statusCode, 404);
  await store.pool.query('update ships set collected_at = $1 where public_id = $2', [now(), bens.id]);
  assert.equal((await dock(ben, bens.id, 'bnpi')).statusCode, 404, 'a collected stake');
  assert.equal(await captainsAt('bnpi'), 0);
});

test('a slip can be put right within the hour, then a ship moves once in 30 days', async () => {
  const { signIn, me, dock, island, captainsAt, ship } = await setup();
  const ada = await signIn('ada');
  const { id } = (await me(ada)).ships[0]!;
  const mine = async () => (await me(ada)).ships.find((s) => s.id === id)!;
  await dock(ada, id, 'bnpi');
  assert.equal((await dock(ada, id, 'map-of-pi')).statusCode, 200);
  assert.equal((await island('bnpi')).first, null, 'a slip leaves no trace');
  assert.equal((await mine()).stuckUntil, undefined);

  await wait(2 * 3600);
  assert.ok((await mine()).stuckUntil! > now() + 29 * 86_400);
  const refused = await dock(ada, id, 'bnpi');
  assert.equal(refused.statusCode, 409);
  assert.match(refused.json().error, /30 days/);
  // Leaving is always allowed, and is no way around the wait. Coming back is fine.
  assert.equal((await dock(ada, id, null)).statusCode, 200);
  assert.equal(await captainsAt('map-of-pi'), 0);
  assert.equal((await mine()).island, undefined);
  assert.equal((await ship(id)).island, undefined, 'nor for anyone else');
  assert.equal((await dock(ada, id, 'bnpi')).statusCode, 409);
  assert.equal((await dock(ada, id, 'map-of-pi')).statusCode, 200);

  await wait(30 * 86_400);
  assert.equal((await dock(ada, id, 'bnpi')).statusCode, 200);
  assert.deepEqual([await captainsAt('bnpi'), await captainsAt('map-of-pi')], [1, 0]);
  assert.equal((await store.pool.query('select * from dockings')).rowCount, 2, 'the history is kept');
  assert.deepEqual((await me(ada)).islands.first, ['bnpi', 'map-of-pi']);
});

test('first to dock stays true after that captain leaves, without saying who', async () => {
  const { app, signIn, me, dock, island, captainsAt } = await setup();
  const ada = await signIn('ada');
  await app.inject({ method: 'PATCH', url: '/api/me', headers: ada, payload: { showName: true } });
  await dock(ada, (await me(ada)).ships[0]!.id, 'bnpi');
  const ben = await signIn('ben');
  await dock(ben, (await me(ben)).ships[0]!.id, 'bnpi');
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/me', headers: ada })).statusCode, 204);
  const page = await island('bnpi');
  assert.deepEqual([page.captains, page.lately.length, await captainsAt('bnpi')], [1, 1, 1]);
  assert.deepEqual(Object.keys(page.first!).toSorted(), ['at', 'gone']);
  assert.deepEqual((await me(ben)).islands.first, [], 'second is still second');
  assert.deepEqual((await store.pool.query('select captain_id, ship_id from dockings order by id limit 1')).rows, [{ captain_id: null, ship_id: null }]);
});

test('a wallet that changes hands does not bring the old captain\'s choice along', async () => {
  const { signIn, me, dock, ship, captainsAt, island } = await setup();
  const ben = await signIn('ben');
  await dock(ben, (await me(ben)).ships[0]!.id, 'bnpi');
  const other = await signIn('ben2');
  const [same] = (await me(other)).ships;
  assert.equal(same!.island, undefined);
  assert.equal((await ship(same!.id)).island, undefined);
  assert.equal(await captainsAt('bnpi'), 0);
  assert.equal((await island('bnpi')).first!.ship, undefined, 'the old docking no longer points at the ship');
  assert.equal((await dock(other, same!.id, 'map-of-pi')).statusCode, 200, 'the new captain chooses freely');
});

test('islands a captain has looked at are kept, once each', async () => {
  const { app, signIn, me } = await setup();
  const ada = await signIn('ada');
  const visit = (island: string, headers = ada) => app.inject({ method: 'PUT', url: `/api/me/visits/${island}`, headers });
  for (const i of ['bnpi', 'bnpi', 'map-of-pi']) assert.equal((await visit(i)).statusCode, 204);
  assert.equal((await visit('atlantis')).statusCode, 400);
  assert.equal((await visit('bnpi', {} as typeof ada)).statusCode, 401);
  assert.deepEqual((await me(ada)).islands.visited, ['bnpi', 'map-of-pi']);
});

test('notes reach us, a few a day, and lose their name when the captain leaves', async () => {
  const { app, signIn, note } = await setup();
  const ada = await signIn('ada');
  assert.equal((await note(ada, 'a-missing-app', ' Please add my favourite ')).statusCode, 204);
  assert.equal((await note(ada, 'a-missing-app', '   ')).statusCode, 400);
  assert.equal((await note(ada, 'elsewhere', 'x')).statusCode, 400);
  assert.equal((await note({}, 'bnpi', 'x')).statusCode, 401);
  for (let i = 0; i < 4; i += 1) await note(ada, 'bnpi', 'This is not right');
  assert.equal((await note(ada, 'bnpi', 'one more')).statusCode, 409);
  await app.inject({ method: 'DELETE', url: '/api/me', headers: ada });
  const { rows } = await store.pool.query('select captain_id, about, words from notes order by id');
  assert.equal(rows.length, 5);
  assert.deepEqual(rows[0], { captain_id: null, about: 'a-missing-app', words: 'Please add my favourite' });
});

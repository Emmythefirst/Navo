// Needs the local test database: see "Run it" in README.md.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import type { Me, ShipDetail } from '../shared/api.ts';
import { LiveFeed, buildApp, withContact } from '../server/app.ts';
import { Captains } from '../server/captains.ts';
import { Store } from '../server/db.ts';
import { Fleet } from '../server/fleet.ts';
import type { LedgerShip, PastVoyage, ReadPage } from '../server/ledger.ts';
import { NotSignedIn, type PiWallets } from '../server/pi.ts';
import { Reader } from '../server/reader.ts';

const url = process.env.TEST_DATABASE_URL ?? 'postgres://navo:navo@127.0.0.1:5433/navo_test';
const store = new Store(url);
const now = () => Math.floor(Date.now() / 1000);

let ledger: LedgerShip[] = [];
let failAt = -1;
/** Who each pretend Pi sign-in token belongs to. */
let people: Record<string, { uid: string; username: string } & PiWallets> = {};
let past: PastVoyage[] = [];
const person = (uid: string, username: string, ...addresses: string[]) => ({ uid, username, addresses, access: 'granted' as const });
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

function setup(db = store) {
  const fleet = new Fleet();
  const announced: ShipDetail[] = [];
  const reader = new Reader({ store: db, fleet, readPage, pageGapMs: 0, onLeft: (s) => announced.push(s) });
  const captains = new Captains({
    store: db,
    fleet,
    pi: {
      user: async (token) => {
        if (!people[token]) throw new NotSignedIn('no');
        return people[token];
      },
      wallets: async (token) => people[token]!,
    },
    ledger: {
      stakesOf: async (w) => ledger.filter((s) => s.wallet === w),
      pastVoyages: async (w) => past.filter((s) => s.wallet === w),
    },
  });
  return { fleet, announced, reader, captains };
}

before(() => store.migrate());
beforeEach(async () => {
  ledger = [];
  failAt = -1;
  people = {};
  past = [];
  await store.pool.query('truncate ships, reader_state, captains, wallets, sessions cascade');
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

test('two servers at once, as during an update, both stay right', async () => {
  const old = setup();
  ledger = [stake(1, { wallet: 'GMINE', amount: '1234.5670000' }), stake(2, { homeAt: now() - 50, departedAt: now() - 900 })];
  people = { mine: person('u1', 'ada', 'GMINE') };
  await old.reader.catchUp();
  const other = new Store(url);
  const fresh = setup(other);
  await fresh.reader.load();
  const amounts = () => fresh.fleet.page('left', null, 40).ships.map((s) => s.amount).sort();

  // While both run, the old one reads a new stake, sees one collected and lets a captain claim.
  ledger.push(stake(3, { amount: '77.0000000' }));
  await old.reader.catchUp();
  await old.captains.signIn('mine');
  await store.pool.query('update ships set last_checked = last_checked - 100');
  ledger = ledger.filter((s) => s.ledgerId !== 'LEDGER0002');
  await old.reader.sweep();

  await fresh.reader.catchUp();
  assert.deepEqual(amounts(), ['77', null], 'the new stake is there and the claimed amount is hidden');
  assert.equal(fresh.fleet.size, 2, 'the collected ship is gone');
  assert.equal(await other.changedElsewhere(), false);

  // A server alone never needs to read everything again because of its own changes.
  await old.reader.catchUp();
  ledger.push(stake(4));
  await old.reader.catchUp();
  await old.captains.settled();
  assert.equal(await store.changedElsewhere(), false);
  await other.close();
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
  const { fleet, reader, captains } = setup();
  ledger = [
    stake(1),
    stake(2, { homeAt: 9_000_000_000_000 }),
    stake(3, { amount: '7000000.0000000' }),
    stake(4, { homeAt: now() - 5, departedAt: now() - 90_000 }),
  ];
  await reader.catchUp();
  const app = await buildApp({ store, fleet, reader, captains, feed: new LiveFeed() });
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

// ---- claiming ----

const MAY = Date.UTC(2031, 4, 17, 13, 45, 12) / 1000; // a home time that is easy to spot
const JULY = Date.UTC(2026, 6, 9, 8, 3, 21) / 1000;

async function claimed(names: { show?: boolean } = {}) {
  const parts = setup();
  ledger = [
    stake(1, { wallet: 'GMINE', amount: '1234.5670000', departedAt: JULY, homeAt: MAY }),
    stake(2, { wallet: 'GMINE', amount: '50.0000000', departedAt: now() - 90_000, homeAt: now() - 4000 }),
    stake(3, { wallet: 'GOTHER' }),
  ];
  await parts.reader.catchUp();
  people.token = person('uid-1', 'ada', 'GMINE');
  const before = parts.fleet.page('home', null, 40).ships;
  const signedIn = await parts.captains.signIn('token');
  await parts.captains.settled();
  const app = await buildApp({ store, fleet: parts.fleet, reader: parts.reader, captains: parts.captains, feed: new LiveFeed() });
  const as = { authorization: `Bearer ${signedIn.session}` };
  if (names.show) await app.inject({ method: 'PATCH', url: '/api/me', headers: as, payload: { showName: true } });
  return { ...parts, app, as, before, me: signedIn.me };
}

async function everythingPublic(app: Awaited<ReturnType<typeof buildApp>>, fleet: Fleet) {
  const urls = ['/api/recent', '/api/ships?order=left', '/api/ships?order=home'];
  for (const s of fleet.page('home', null, 40).ships) urls.push(`/api/ships/${s.id}`);
  for (let col = 0; col < 5; col += 1) for (let row = 0; row < 37; row += 1) urls.push(`/api/sea/tiles/${col}/${row}`);
  return (await Promise.all(urls.map(async (u) => (await app.inject(u)).body))).join('\n');
}

test('a captain sees their own ships exactly, and nobody else\'s', async () => {
  const { me, app } = await claimed();
  assert.equal(me.username, 'ada');
  assert.deepEqual(me.ships.map((s) => [s.amount, s.status]), [['50', 'home'], ['1234.567', 'at-sea']]);
  assert.equal(me.ships[1]!.h, MAY);
  assert.deepEqual(me.wallets, ['GMIN...MINE']);
  await app.close();
});

test('once claimed, a ship shows class and month only, everywhere', async () => {
  const { app, fleet } = await claimed({ show: true });
  const all = await everythingPublic(app, fleet);
  for (const secret of ['1234', '1235', String(MAY), String(JULY), 'GMINE', 'GMIN...']) assert.ok(!all.includes(secret), `${secret} leaked`);
  const ship = fleet.page('home', null, 40).ships.find((s) => s.claimed && s.c === 3)!;
  assert.equal(ship.amount, null);
  assert.equal(ship.captain, 'ada');
  assert.equal(ship.departedAt, Date.UTC(2026, 6) / 1000);
  assert.ok(ship.h >= Date.UTC(2031, 5) / 1000 - 1 && ship.h < Date.UTC(2031, 5, 3) / 1000, 'sits just after the month it comes home in');
  await app.close();
});

test('claiming gives a ship a new id, so an old sighting leads nowhere', async () => {
  const { app, before, me } = await claimed();
  const old = before.find((s) => s.amount === '1234.567')!;
  assert.ok(!me.ships.some((s) => s.id === old.id));
  assert.equal((await app.inject(`/api/ships/${old.id}`)).statusCode, 404);
  await app.close();
});

test('the lookout finds a ship of the kind asked for, and never a claimed one', async () => {
  const { reader, captains, fleet } = setup();
  ledger = [
    stake(1, { amount: '5.0000000', wallet: 'GMINE' }),
    stake(2, { amount: '250000.0000000' }),
    stake(3, { amount: '250000.0000000', homeAt: now() + 50 * 366 * 86_400 }),
    stake(4, { amount: '40.0000000', homeAt: now() - 10 }),
  ];
  people = { mine: person('u1', 'ada', 'GMINE') };
  await reader.catchUp();
  const app = await buildApp({ store, fleet, reader, captains, feed: new LiveFeed() });
  const spot = async (what: string) => (await app.inject(`/api/ships/spot?what=${what}`));
  assert.equal((await spot('0')).json().amount, '5');
  assert.equal((await spot('5')).json().ghost, undefined);
  assert.equal((await spot('ghost')).json().ghost, 1);
  assert.equal((await spot('1')).statusCode, 404, 'a ship already home is not at sea');
  assert.equal((await spot('biggest')).statusCode, 400);
  await captains.signIn('mine');
  assert.equal((await spot('0')).statusCode, 404, 'claimed ships are left alone');
  await app.close();
});

test('sign-ins are limited per visitor, and a made-up address does not get around it', async () => {
  const tries = async (onRailway: boolean, headers: (i: number) => Record<string, string>) => {
    const { reader, captains, fleet } = setup();
    const app = await buildApp({ store, fleet, reader, captains, feed: new LiveFeed(), onRailway });
    const codes: number[] = [];
    for (let i = 0; i < 12; i += 1) codes.push((await app.inject({ method: 'POST', url: '/api/sign-in', headers: headers(i), payload: { accessToken: 'x' } })).statusCode);
    await app.close();
    return codes.filter((c) => c === 429).length;
  };
  assert.equal(await tries(false, (i) => ({ 'x-forwarded-for': `10.0.0.${i}`, 'x-real-ip': `10.0.0.${i}` })), 2);
  assert.equal(await tries(true, (i) => ({ 'x-forwarded-for': `10.0.0.${i}`, 'x-real-ip': '9.9.9.9' })), 2);
  assert.equal(await tries(true, (i) => ({ 'x-real-ip': `10.0.0.${i}` })), 0, 'different visitors do not share a limit');
});

test('the Pi validation key is served only once it is set', async () => {
  const { reader, captains, fleet } = setup();
  const parts = { store, fleet, reader, captains, feed: new LiveFeed() };
  const without = await buildApp(parts);
  assert.equal((await without.inject('/validation-key.txt')).statusCode, 404);
  const app = await buildApp({ ...parts, validationKey: 'abc123' });
  const res = await app.inject('/validation-key.txt');
  assert.deepEqual([res.statusCode, res.body], [200, 'abc123']);
  assert.match(String(res.headers['content-type']), /^text\/plain/);
  await without.close();
  await app.close();
});

test('a captain stays unnamed until they choose otherwise, and can change their mind', async () => {
  const { app, as, fleet } = await claimed();
  assert.ok(!(await everythingPublic(app, fleet)).includes('ada'));
  await app.inject({ method: 'PATCH', url: '/api/me', headers: as, payload: { showName: true } });
  assert.ok((await everythingPublic(app, fleet)).includes('"captain":"ada"'));
  await app.inject({ method: 'PATCH', url: '/api/me', headers: as, payload: { showName: false } });
  assert.ok(!(await everythingPublic(app, fleet)).includes('ada'));
  await app.close();
});

test('a claimed wallet\'s next stake is not announced and is theirs at once', async () => {
  const { app, as, reader, announced, fleet } = await claimed();
  ledger.push(stake(4, { wallet: 'GMINE', amount: '77.0000000' }), stake(5, { wallet: 'GOTHER' }));
  await reader.catchUp();
  assert.deepEqual(announced.map((s) => s.amount), ['50.5']);
  const me = (await app.inject({ url: '/api/me', headers: as })).json<Me>();
  assert.ok(me.ships.some((s) => s.amount === '77'));
  assert.ok(!(await everythingPublic(app, fleet)).includes('"77"'));
  await app.close();
});

test('claimed ships are never announced as home', async () => {
  const { app, fleet } = await claimed();
  assert.equal(fleet.cameHome(0, 1e12).filter((s) => s.c === 3).length, 0);
  await app.close();
});

test('forgetting a captain removes every trace and gives their ships new ids', async () => {
  const { app, as, me, fleet } = await claimed({ show: true });
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/me', headers: as })).statusCode, 204);
  assert.equal((await app.inject({ url: '/api/me', headers: as })).statusCode, 401);
  for (const table of ['captains', 'wallets', 'sessions']) {
    assert.equal((await store.pool.query(`select count(*) as n from ${table}`)).rows[0].n, 0, table);
  }
  assert.ok(!(await everythingPublic(app, fleet)).includes('ada'));
  for (const s of me.ships) assert.equal((await app.inject(`/api/ships/${s.id}`)).statusCode, 404);
  assert.equal(fleet.size, 3);
  await app.close();
});

test('the ledger is asked on the spot: a stake collected a minute ago is not called waiting', async () => {
  const { captains, reader } = setup();
  ledger = [stake(1, { wallet: 'GMINE', departedAt: now() - 90_000, homeAt: now() - 4000 })];
  await reader.catchUp();
  ledger = [];
  people.token = person('uid-1', 'ada', 'GMINE');
  const { me } = await captains.signIn('token');
  assert.equal(me.ships[0]!.status, 'collected');
});

test('voyages from before we were watching are found, with the day each was collected', async () => {
  const { captains } = setup();
  past = [{ ...stake(9, { wallet: 'GMINE', departedAt: JULY, homeAt: JULY + 86_400 }), collectedAt: JULY + 90_000 }];
  people.token = person('uid-1', 'ada', 'GMINE');
  const { session } = await captains.signIn('token');
  await captains.settled();
  const me = (await captains.me((await captains.whoIs(session))!))!;
  assert.equal(me.historyRead, true);
  assert.deepEqual(me.ships.map((s) => [s.status, s.collectedAt]), [['collected', JULY + 90_000]]);
});

test('the same person under a new Pi uid is still the same captain', async () => {
  const { captains } = await claimed({ show: true });
  people.again = person('uid-2', 'ada', 'GMINE');
  const { me } = await captains.signIn('again');
  assert.equal(me.showName, true);
  assert.equal(me.ships.length, 2);
  assert.equal((await store.pool.query('select count(*) as n from captains')).rows[0].n, 1);
});

test('a wallet proved by someone else moves to them, without the old name', async () => {
  const { captains, fleet, app, as } = await claimed({ show: true });
  people.bob = person('uid-3', 'bob', 'GMINE');
  const { me } = await captains.signIn('bob');
  assert.equal(me.ships.length, 2);
  assert.equal((await app.inject({ url: '/api/me', headers: as })).json<Me>().ships.length, 0);
  assert.ok(!(await everythingPublic(app, fleet)).includes('ada'));
  await app.close();
});

test('no wallet from Pi is explained, and a bad token or session gets nowhere', async () => {
  const { captains, fleet, reader } = setup();
  people.token = { uid: 'uid-1', username: 'ada', addresses: [], access: 'app-not-approved' };
  assert.equal((await captains.signIn('token')).me.walletAccess, 'app-not-approved');
  const app = await buildApp({ store, fleet, reader, captains, feed: new LiveFeed() });
  assert.equal((await app.inject({ method: 'POST', url: '/api/sign-in', payload: { accessToken: 'made-up' } })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/sign-in', payload: {} })).statusCode, 400);
  assert.equal((await app.inject('/api/me')).statusCode, 401);
  assert.equal((await app.inject({ url: '/api/me', headers: { authorization: `Bearer ${'x'.repeat(43)}` } })).statusCode, 401);
  await app.close();
});

test('a slow ledger does not keep a captain waiting, and its answer still arrives', async () => {
  const { fleet, reader } = setup();
  ledger = [stake(1)];
  await reader.catchUp();
  let answer = (_: LedgerShip[]) => {};
  const captains = new Captains({
    store,
    fleet,
    patienceMs: 50,
    pi: { user: async () => ({ uid: 'u-slow', username: 'slow' }), wallets: async () => ({ addresses: [stake(1).wallet], access: 'granted' }) },
    ledger: { stakesOf: () => new Promise<LedgerShip[]>((done) => (answer = done)), pastVoyages: async () => [] },
  });
  const begun = Date.now();
  const { me, session } = await captains.signIn('slow');
  assert.ok(Date.now() - begun < 2000);
  assert.equal(me.ships.length, 1, 'the ship we already knew');
  assert.equal(me.historyRead, false, 'so the phone asks again');
  answer([stake(1), { ...stake(2), wallet: stake(1).wallet }]);
  await captains.settled();
  const later = (await captains.me((await captains.whoIs(session))!))!;
  assert.deepEqual([later.ships.length, later.historyRead], [2, true]);
});

test('the privacy page carries our address, and a mistyped one stops the start', () => {
  const page = 'Ask us. <!--contact-->';
  assert.match(withContact(page, 'hello@navo.example'), /mailto:hello@navo\.example/);
  assert.match(withContact(page), /github\.com/);
  assert.throws(() => withContact(page, '"><script>@x.y'), /CONTACT_EMAIL/);
});

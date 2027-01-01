// Buying a flag, against a pretend Pi that keeps its own record of each payment.
// Needs the local test database: see "Run it" in README.md.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import type { Me } from '../shared/api.ts';
import { LiveFeed, buildApp } from '../server/app.ts';
import { Captains } from '../server/captains.ts';
import { Store } from '../server/db.ts';
import { Fleet } from '../server/fleet.ts';
import type { LedgerShip } from '../server/ledger.ts';
import type { PiPayment, PiPayments } from '../server/pi.ts';
import { Purchases } from '../server/purchases.ts';

// Its own database, because test files run side by side.
const store = new Store(process.env.TEST_PAYMENTS_DATABASE_URL ?? 'postgres://navo:navo@127.0.0.1:5433/navo_test_payments');
const now = () => Math.floor(Date.now() / 1000);
const ADA = `G${'A'.repeat(55)}`;
const BEN = `G${'B'.repeat(55)}`;
const TX = 'f'.repeat(64);

const stake = (n: number, wallet: string, days: number): LedgerShip => ({
  ledgerId: `LEDGER${n}`, wallet, amount: '50.0000000', departedAt: now() - 5000, homeAt: now() + days * 86_400,
});

let records: Record<string, PiPayment>;
let calls: string[];
let trouble: Partial<Record<'get' | 'approve' | 'complete', boolean>>;
const open = (id: string, over: Partial<PiPayment> = {}) => {
  records[id] = {
    uid: 'u-ada', amount: 1, item: 'flag:K', direction: 'user_to_app', network: 'Pi Testnet', from: ADA,
    txid: null, verified: false, approved: false, completed: false, cancelled: false, ...over,
  };
};
const payments: PiPayments = {
  get: async (id) => {
    if (trouble.get || !records[id]) throw new Error('Pi answered 404');
    return { ...records[id] };
  },
  approve: async (id) => {
    calls.push(`approve ${id}`);
    if (trouble.approve) throw new Error('Pi answered 500');
    records[id]!.approved = true;
    return { ...records[id]! };
  },
  complete: async (id, txid) => {
    calls.push(`complete ${id}`);
    const r = records[id]!;
    // Pi refuses a transaction that is not on its ledger, which is how a cheating phone is caught.
    if (trouble.complete || r.completed || txid !== r.txid) throw new Error('Pi answered 400');
    Object.assign(r, { completed: true, verified: true });
    return { ...r };
  },
};
/** The buyer confirms in Pi's own window and the money moves. */
const pay = (id: string) => Object.assign(records[id]!, { txid: TX, verified: true });

async function setup({ wallet = true } = {}) {
  const fleet = new Fleet();
  const stakes = [stake(1, ADA, 30), stake(2, ADA, 90), stake(3, BEN, 60)];
  fleet.add(await store.saveShips(stakes, now()));
  const captains = new Captains({
    store,
    fleet,
    pi: {
      user: async (token) => ({ uid: `u-${token}`, username: token }),
      wallets: async (token) => (wallet && token !== 'shy' ? { addresses: [token === 'ada' ? ADA : BEN], access: 'granted' } : { addresses: [], access: 'app-not-approved' }),
    },
    ledger: { stakesOf: async (w) => stakes.filter((s) => s.wallet === w), pastVoyages: async () => [] },
    shop: { price: 1, testPi: true },
  });
  const purchases = new Purchases({ store, captains, payments, price: 1 });
  const app = await buildApp({ store, fleet, reader: { ready: true, readAt: now() }, captains, purchases, feed: new LiveFeed() });
  const signIn = async (who: string) => ({ authorization: `Bearer ${(await captains.signIn(who)).session}` });
  const ada = await signIn('ada');
  const me = async (as = ada) => (await app.inject({ url: '/api/me', headers: as })).json<Me>();
  const approve = (id: string, headers: Record<string, string> = ada) => app.inject({ method: 'POST', url: `/api/payments/${id}/approve`, headers });
  const settle = async (id: string, txid?: string) => app.inject({ method: 'POST', url: `/api/payments/${id}/settle`, payload: txid ? { txid } : {} });
  const fly = (flag: number, ship: string | null, headers = ada) => app.inject({ method: 'PUT', url: `/api/me/flags/${flag}`, headers, payload: { ship } });
  const publicFlags = () => fleet.page('home', null, 40).ships.map((s) => s.f ?? '-').join('');
  return { app, captains, purchases, fleet, signIn, ada, me, approve, settle, fly, publicFlags };
}

before(() => store.migrate());
beforeEach(async () => {
  records = {};
  calls = [];
  trouble = {};
  await store.pool.query('truncate ships, reader_state, captains, wallets, sessions, purchases, flags cascade');
});
after(() => store.close());

test('a flag is bought, and flies from the ship that is home soonest', async () => {
  const { approve, settle, me, publicFlags } = await setup();
  open('pay-001');
  assert.equal((await approve('pay-001')).statusCode, 204);
  assert.deepEqual((await me()).flags, [], 'nothing is handed over before it is paid for');
  pay('pay-001');
  assert.deepEqual((await settle('pay-001', TX)).json(), { status: 'paid' });
  const mine = await me();
  assert.equal(mine.flags[0]!.letter, 'K');
  assert.equal(mine.flags[0]!.ship, mine.ships[0]!.id);
  assert.equal(mine.ships[0]!.f, 'K');
  assert.deepEqual([...publicFlags()].sort(), ['-', '-', 'K']);
  assert.deepEqual(calls, ['approve pay-001', 'complete pay-001']);
});

test('doing any step again changes nothing', async () => {
  const { approve, settle, me, purchases } = await setup();
  open('pay-001');
  await approve('pay-001');
  await approve('pay-001');
  pay('pay-001');
  const all = await Promise.all([settle('pay-001', TX), settle('pay-001', TX), purchases.settle('pay-001')]);
  assert.equal(all.filter((r) => typeof r === 'string' || r.json().status === 'paid').length, 3);
  await settle('pay-001', TX);
  assert.equal((await me()).flags.length, 1);
  assert.deepEqual(calls, ['approve pay-001', 'complete pay-001']);
});

test('a phone that lies gets nothing', async () => {
  const { approve, settle, me, signIn, app } = await setup();
  open('unpaid-1');
  await approve('unpaid-1');
  assert.equal((await settle('unpaid-1', 'a'.repeat(64))).statusCode, 502, 'a made-up transaction');
  assert.equal((await settle('unpaid-1')).json().status, 'waiting');
  open('cheap-01', { amount: 0.01 });
  assert.equal((await approve('cheap-01')).statusCode, 409);
  open('strange1', { item: 'flag:KK' });
  assert.equal((await approve('strange1')).statusCode, 409);
  open('strange2', { item: 'flag:toString' });
  assert.equal((await approve('strange2')).statusCode, 409);
  open('outward1', { direction: 'app_to_user' });
  assert.equal((await approve('outward1')).statusCode, 409);
  open('others-1');
  assert.equal((await approve('others-1', await signIn('ben'))).statusCode, 409, 'someone else\'s payment');
  assert.equal((await approve('others-1', {})).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/payments/..%2F..%2Fme/approve' })).statusCode, 400);
  // Paid without ever being approved here, at the wrong price.
  open('cheap-02', { amount: 0.01, txid: TX, verified: true });
  assert.equal((await settle('cheap-02')).statusCode, 409);
  assert.deepEqual((await me()).flags, []);
  assert.deepEqual(calls.filter((c) => c.startsWith('approve')), ['approve unpaid-1']);
});

test('if the phone goes quiet after paying, the flag still arrives', async () => {
  const { approve, me, purchases } = await setup();
  open('pay-001');
  await approve('pay-001');
  pay('pay-001');
  trouble.complete = true;
  await store.pool.query('update purchases set created_at = created_at - 120');
  await purchases.finishOpen();
  assert.deepEqual((await me()).flags, [], 'not before Pi accepts it');
  trouble.complete = false;
  await purchases.finishOpen();
  assert.equal((await me()).flags.length, 1);
});

test('if we stop right after Pi completes a payment, the flag is not lost', async () => {
  const { approve, settle, me } = await setup();
  open('pay-001');
  await approve('pay-001');
  pay('pay-001');
  records['pay-001']!.completed = true; // Pi heard us, but our own record was never saved
  assert.equal((await settle('pay-001')).json().status, 'paid');
  assert.equal((await me()).flags.length, 1);
  assert.deepEqual(calls, ['approve pay-001']);
});

test('a cancelled payment is closed and never delivered', async () => {
  const { approve, settle, me } = await setup();
  open('pay-001');
  await approve('pay-001');
  records['pay-001']!.cancelled = true;
  assert.equal((await settle('pay-001')).json().status, 'cancelled');
  assert.deepEqual((await me()).flags, []);
});

test('a flag moves between the captain\'s own ships only, one to a ship', async () => {
  const { approve, settle, me, fly, signIn, publicFlags } = await setup();
  for (const [id, item] of [['pay-001', 'flag:K'], ['pay-002', 'flag:Z']] as const) {
    open(id, { item });
    await approve(id);
    pay(id);
    await settle(id, TX);
  }
  const start = await me();
  assert.deepEqual(start.ships.map((s) => s.f), ['K', 'Z'], 'the second goes to the next ship');
  const [k, z] = start.flags;
  await fly(k!.id, start.ships[1]!.id);
  const moved = await me();
  assert.deepEqual(moved.ships.map((s) => s.f), [undefined, 'K']);
  assert.equal(moved.flags[1]!.ship, null, 'the flag that was there is put away, not lost');
  await fly(k!.id, null);
  assert.equal(publicFlags(), '---');

  const ben = await signIn('ben');
  const bens = (await me(ben)).ships[0]!.id;
  assert.equal((await fly(z!.id, bens)).statusCode, 404, 'not on someone else\'s ship');
  assert.equal((await fly(z!.id, bens, ben)).statusCode, 404, 'not someone else\'s flag');
});

test('a flag changes nothing else about a ship', async () => {
  const { approve, settle, fleet } = await setup();
  const plain = () => fleet.page('home', null, 40).ships.map(({ f: _f, ...rest }) => rest);
  const before = plain();
  open('pay-001');
  await approve('pay-001');
  pay('pay-001');
  await settle('pay-001', TX);
  assert.deepEqual(plain(), before);
});

test('paying proves the wallet when Pi will not name it, but only once Pi has seen the money move', async () => {
  const { approve, settle, me, publicFlags } = await setup({ wallet: false });
  assert.deepEqual((await me()).ships, []);
  open('pay-001');
  await approve('pay-001');
  await settle('pay-001');
  assert.deepEqual((await me()).ships, [], 'an unpaid payment proves nothing');
  pay('pay-001');
  await settle('pay-001', TX);
  const mine = await me();
  assert.equal(mine.ships.length, 2);
  assert.equal(mine.ships[0]!.f, 'K');
  assert.ok(publicFlags().includes('K'));
});

test('a wallet that changes hands comes without the old captain\'s flag, and can fly a new one', async () => {
  const { approve, settle, me, signIn, publicFlags } = await setup();
  for (const id of ['pay-001', 'pay-002']) {
    open(id);
    await approve(id);
    pay(id);
    await settle(id, TX);
  }
  assert.equal(publicFlags(), 'K-K');
  // The same wallet, now shown to belong to someone Pi would not name it for.
  const shy = await signIn('shy');
  open('pay-003', { uid: 'u-shy', item: 'flag:Z' });
  await approve('pay-003', shy);
  pay('pay-003');
  assert.equal((await settle('pay-003', TX)).statusCode, 200);
  assert.deepEqual((await me(shy)).ships.map((s) => s.f), ['Z', undefined]);
  assert.deepEqual((await me()).flags.map((f) => f.ship), [null, null], 'the old captain keeps both flags, put away');
});

test('if we stop half way through proving a wallet, the next try finishes it', async () => {
  const { approve, settle, me, captains } = await setup({ wallet: false });
  open('pay-001');
  await approve('pay-001');
  pay('pay-001');
  const claim = captains.claim;
  captains.claim = async () => { throw new Error('the server stopped'); };
  assert.equal((await settle('pay-001', TX)).statusCode >= 500, true);
  captains.claim = claim;
  await settle('pay-001', TX);
  const mine = await me();
  assert.deepEqual([mine.ships.length, mine.ships[0]?.f, mine.flags.length], [2, 'K', 1]);
});

test('releasing your ships takes the flag down and keeps only a bare receipt', async () => {
  const { approve, settle, captains, purchases, app, ada, publicFlags } = await setup();
  open('pay-001');
  await approve('pay-001');
  pay('pay-001');
  await settle('pay-001', TX);
  await app.inject({ method: 'DELETE', url: '/api/me', headers: ada });
  assert.equal(publicFlags(), '---');
  const { rows } = await store.pool.query('select captain_id, txid, status from purchases');
  assert.deepEqual(rows, [{ captain_id: null, txid: null, status: 'paid' }]);
  await captains.signIn('ada');
  assert.equal(await purchases.settle('pay-001'), 'paid');
  assert.equal((await store.pool.query('select * from flags')).rowCount, 0, 'the same payment cannot be used twice');
});

test('the privacy page tells the truth: after leaving, nothing stored names the person', async () => {
  const { app, approve, settle, ada, me } = await setup();
  await app.inject({ method: 'PATCH', url: '/api/me', headers: ada, payload: { showName: true } });
  open('pay-001');
  await approve('pay-001');
  pay('pay-001');
  await settle('pay-001', TX);
  await app.inject({ method: 'PUT', url: `/api/me/ships/${(await me()).ships[0]!.id}/island`, headers: ada, payload: { island: 'bnpi' } });
  await app.inject({ method: 'PUT', url: '/api/me/visits/bnpi', headers: ada });
  await app.inject({ method: 'POST', url: '/api/me/notes', headers: ada, payload: { about: 'bnpi', words: 'hello' } });

  const everything = async () => {
    const { rows } = await store.pool.query("select tablename from pg_tables where schemaname = 'public'");
    const out: Record<string, unknown[]> = {};
    for (const { tablename: t } of rows) out[t] = (await store.pool.query(`select to_jsonb(t) as row from ${t} t`)).rows.map((r) => r.row);
    return out;
  };
  const before = await everything();
  const id = (before.captains as { id: number }[])[0]!.id;
  for (const t of ['captains', 'wallets', 'sessions', 'flags', 'visits', 'purchases', 'dockings', 'notes']) assert.equal(before[t]!.length, 1, t);

  await app.inject({ method: 'DELETE', url: '/api/me', headers: ada });
  const { ships, ...rest } = await everything();
  for (const t of ['captains', 'wallets', 'sessions', 'flags', 'visits']) assert.deepEqual(rest[t], [], t);
  for (const secret of ['u-ada', '"ada"', ADA, TX]) assert.ok(!JSON.stringify(rest).includes(secret), secret);
  for (const t of ['purchases', 'dockings', 'notes']) assert.equal((rest[t] as { captain_id: null }[])[0]!.captain_id, null, t);
  assert.ok((ships as { captain_id: number | null }[]).every((s) => s.captain_id !== id));
});

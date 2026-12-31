import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { type LedgerRecord, MARKER, getJson, toShip } from '../server/ledger.ts';

const record = (over: Partial<LedgerRecord> = {}): LedgerRecord => ({
  id: '00aa',
  asset: 'native',
  amount: '50.0000000',
  paging_token: '1-00aa',
  last_modified_time: '2026-12-31T10:21:39Z',
  claimants: [
    { destination: 'GSTAKER', predicate: { not: { abs_before_epoch: '1807352489' } } },
    { destination: MARKER, predicate: { not: { unconditional: true } } },
  ],
  ...over,
});

test('a directory stake becomes a ship', () => {
  assert.deepEqual(toShip(record()), {
    ledgerId: '00aa',
    wallet: 'GSTAKER',
    amount: '50.0000000',
    departedAt: Date.parse('2026-12-31T10:21:39Z') / 1000,
    homeAt: 1807352489,
  });
});

test('anything else is ignored', () => {
  assert.equal(toShip(record({ asset: 'OTHER:G' })), null);
  assert.equal(toShip(record({ claimants: record().claimants.slice(0, 1) })), null);
  const noDate = record();
  noDate.claimants[0]!.predicate = {};
  assert.equal(toShip(noDate), null);
});

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));
const answers = (...codes: number[]) => {
  let calls = 0;
  globalThis.fetch = (async () => new Response('{"ok":1}', { status: codes[calls++] })) as typeof fetch;
  return () => calls;
};

test('waits and retries when the ledger says slow down', async () => {
  const calls = answers(429, 503, 200);
  assert.deepEqual(await getJson('http://x', 6, 1), { ok: 1 });
  assert.equal(calls(), 3);
});

test('does not retry a request that is simply wrong', async () => {
  const calls = answers(400, 200);
  await assert.rejects(getJson('http://x', 6, 1), /HTTP 400/);
  assert.equal(calls(), 1);
});

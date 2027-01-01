import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { NotSignedIn, pi, piPayments } from '../server/pi.ts';

const A = `G${'A'.repeat(55)}`;
const B = `G${'B'.repeat(55)}`;
const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));
const answers = (by: Record<string, [number, unknown]>) => {
  const seen: string[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    seen.push(`${path} ${(init.headers as Record<string, string>).Authorization}`);
    const [status, body] = by[path]!;
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return seen;
};
const OFF: [number, unknown] = [403, { error: 'unauthorized_app' }];

test('asks Pi with the user\'s own token', async () => {
  const seen = answers({ '/v2/me': [200, { uid: 'u1', username: 'ada' }] });
  assert.deepEqual(await pi.user('tok'), { uid: 'u1', username: 'ada' });
  assert.deepEqual(seen, ['/v2/me Bearer tok']);
});

test('a token Pi rejects is not a sign-in', async () => {
  answers({ '/v2/me': [401, {}] });
  await assert.rejects(pi.user('fake'), NotSignedIn);
});

test('either wallet call is enough, and repeats are merged', async () => {
  answers({ '/v2/user_wallets': [200, { wallets: [{ public_key: A }, { public_key: B }] }], '/v2/user_migrated_wallets': [200, { wallets: [{ public_key: A }] }] });
  assert.deepEqual(await pi.wallets('t'), { addresses: [A, B], access: 'granted' });
  answers({ '/v2/user_wallets': OFF, '/v2/user_migrated_wallets': [200, { wallets: [{ public_key: A }] }] });
  assert.deepEqual((await pi.wallets('t')).addresses, [A]);
});

test('says why there is no wallet, and ignores anything that is not an address', async () => {
  answers({ '/v2/user_wallets': OFF, '/v2/user_migrated_wallets': OFF });
  assert.equal((await pi.wallets('t')).access, 'app-not-approved');
  const scope: [number, unknown] = [403, { error: 'missing_wallet_address_scope' }];
  answers({ '/v2/user_wallets': scope, '/v2/user_migrated_wallets': scope });
  assert.equal((await pi.wallets('t')).access, 'no-permission');
  answers({ '/v2/user_wallets': [200, { wallets: [] }], '/v2/user_migrated_wallets': [200, { wallets: [{ public_key: 'hello' }] }] });
  assert.equal((await pi.wallets('t')).access, 'none-found');
});

test('a fault at Pi is not mistaken for having no wallet', async () => {
  answers({ '/v2/user_wallets': [500, {}], '/v2/user_migrated_wallets': [500, {}] });
  await assert.rejects(pi.wallets('t'));
});

test('a payment is read with the app\'s own key, and its fields are taken from Pi', async () => {
  const seen = answers({
    '/v2/payments/p1': [200, {
      identifier: 'p1', user_uid: 'u1', amount: 1, metadata: { item: 'flag:K' }, from_address: A, direction: 'user_to_app', network: 'Pi Testnet',
      status: { developer_approved: true, transaction_verified: true, developer_completed: false, cancelled: false, user_cancelled: false },
      transaction: { txid: 'abc', verified: true, _link: 'x' },
    }],
    '/v2/payments/p1/complete': [400, { error: 'no' }],
  });
  const pay = piPayments('secret');
  assert.deepEqual(await pay.get('p1'), {
    uid: 'u1', amount: 1, item: 'flag:K', direction: 'user_to_app', network: 'Pi Testnet', from: A, txid: 'abc',
    verified: true, approved: true, completed: false, cancelled: false,
  });
  await assert.rejects(pay.complete('p1', 'abc'), /400/);
  assert.deepEqual(seen, ['/v2/payments/p1 Key secret', '/v2/payments/p1/complete Key secret']);
});

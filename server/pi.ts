// Talks to Pi's Platform API with a user's own sign-in token.
import type { Me } from '../shared/api.ts';

const API = process.env.PI_API_URL ?? 'https://api.minepi.com';

/** The sign-in token is not valid, or has expired. */
export class NotSignedIn extends Error {}

export interface PiUser {
  uid: string;
  username: string;
}
export interface PiWallets {
  addresses: string[];
  access: Me['walletAccess'];
}

async function ask(path: string, token: string) {
  const res = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, body };
}

export const pi = {
  async user(token: string): Promise<PiUser> {
    const { status, body } = await ask('/v2/me', token);
    if (status === 401 || status === 403) throw new NotSignedIn('Pi does not recognise this sign-in.');
    if (status !== 200 || typeof body.uid !== 'string') throw new Error(`Pi answered ${status} to /v2/me`);
    return { uid: body.uid, username: typeof body.username === 'string' ? body.username : 'captain' };
  },

  /**
   * The wallets Pi says belong to this user. We ask Pi ourselves, with the calls Pi's SDK makes,
   * because an address sent by the phone could be anyone's.
   */
  async wallets(token: string): Promise<PiWallets> {
    const addresses = new Set<string>();
    const refusals = new Set<unknown>();
    const answers = await Promise.allSettled([ask('/v2/user_wallets', token), ask('/v2/user_migrated_wallets', token)]);
    for (const a of answers) {
      if (a.status === 'rejected') continue;
      const { status, body } = a.value;
      if (status !== 200) {
        refusals.add(body.error ?? status);
        continue;
      }
      for (const w of Array.isArray(body.wallets) ? body.wallets : []) {
        if (typeof w?.public_key === 'string' && /^G[A-Z2-7]{55}$/.test(w.public_key)) addresses.add(w.public_key);
      }
    }
    if (addresses.size) return { addresses: [...addresses], access: 'granted' };
    if (answers.every((a) => a.status === 'rejected')) throw new Error('Pi did not answer about wallets');
    const access = refusals.has('unauthorized_app')
      ? 'app-not-approved'
      : refusals.has('missing_wallet_address_scope')
        ? 'no-permission'
        : 'none-found';
    if (refusals.size) console.warn('Pi gave no wallets:', [...refusals].join(', '));
    // Any other refusal is a fault, not proof that this person has no wallet.
    if (refusals.size && access === 'none-found') throw new Error('Pi could not say which wallets are theirs');
    return { addresses: [], access };
  },
};
export type Pi = typeof pi;

/** The parts of Pi's payment record that we use. */
export interface PiPayment {
  uid: string;
  amount: number;
  item: unknown;
  direction: string;
  network: string;
  from: string | null;
  txid: string | null;
  /** Pi has found the transaction on the ledger, and it matches */
  verified: boolean;
  approved: boolean;
  completed: boolean;
  cancelled: boolean;
}

/** Payments are ours to approve and complete, so these calls use the app's own key, never a user's token. */
export function piPayments(key: string) {
  const call = async (method: 'GET' | 'POST', id: string, step = '', body?: unknown): Promise<PiPayment> => {
    const res = await fetch(`${API}/v2/payments/${encodeURIComponent(id)}${step}`, {
      method,
      headers: { Authorization: `Key ${key}`, ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    const p = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new Error(`Pi answered ${res.status} to ${method} payment${step}${p?.error ? ` (${p.error})` : ''}`);
    return {
      uid: String(p.user_uid),
      amount: Number(p.amount),
      item: p.metadata?.item,
      direction: String(p.direction),
      network: String(p.network ?? ''),
      from: /^G[A-Z2-7]{55}$/.test(p.from_address) ? p.from_address : null,
      txid: typeof p.transaction?.txid === 'string' ? p.transaction.txid : null,
      verified: p.transaction?.verified === true || p.status?.transaction_verified === true,
      approved: p.status?.developer_approved === true,
      completed: p.status?.developer_completed === true,
      cancelled: p.status?.cancelled === true || p.status?.user_cancelled === true,
    };
  };
  return {
    get: (id: string) => call('GET', id),
    approve: (id: string) => call('POST', id, '/approve'),
    complete: (id: string, txid: string) => call('POST', id, '/complete', { txid }),
  };
}
export type PiPayments = ReturnType<typeof piPayments>;

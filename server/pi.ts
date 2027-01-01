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

import type { Me, Settled, SignedIn } from '../../shared/api.ts';
import { FLAG_NAMES, type Letter, flagItem } from '../../shared/flags.ts';

const SDK = 'https://sdk.minepi.com/pi-sdk.js';
const KEY = 'navo-session';
const sandbox = import.meta.env.VITE_PI_SANDBOX === 'true';

/** The little of Pi's payment record that the phone needs. The server asks Pi for the rest. */
interface OpenPayment {
  identifier: string;
  transaction?: { txid: string } | null;
}
interface PiSdk {
  init(options: { version: string; sandbox?: boolean }): Promise<void> | void;
  authenticate(scopes: string[], onIncompletePayment: (payment: OpenPayment) => void): Promise<{ accessToken: string }>;
  createPayment(
    payment: { amount: number; memo: string; metadata: { item: string } },
    on: {
      onReadyForServerApproval: (id: string) => void;
      onReadyForServerCompletion: (id: string, txid: string) => void;
      onCancel: (id: string) => void;
      onError: (error: Error, payment?: OpenPayment) => void;
    },
  ): void;
}
declare global {
  interface Window {
    Pi?: PiSdk;
  }
}

/** Pi sign-in only works inside Pi Browser. Anywhere else it would wait for ever. */
export const canSignIn = sandbox || /PiBrowser/i.test(navigator.userAgent);

/** A problem with words that are safe to show. */
class Shown extends Error {}

let sdk: Promise<PiSdk> | null = null;
/** Pi's script is over a megabyte, so it is fetched only when someone goes to sign in. */
export function loadPi(): Promise<PiSdk> {
  sdk ??= new Promise<PiSdk>((done, fail) => {
    const script = document.createElement('script');
    script.src = SDK;
    script.onload = async () => {
      try {
        if (!window.Pi) throw new Error('no Pi object');
        await window.Pi.init({ version: '2.0', ...(sandbox ? { sandbox } : {}) });
        done(window.Pi);
      } catch (e) {
        fail(e);
      }
    };
    script.onerror = () => fail(new Error('script did not load'));
    document.head.append(script);
  }).catch((e) => {
    sdk = null; // let the next tap try again
    console.error('Pi sign-in did not load:', e);
    throw new Shown("Pi's sign-in did not load. Check your connection and try again.");
  });
  return sdk;
}

export interface MeState {
  status: 'out' | 'checking' | 'signing-in' | 'in';
  me: Me | null;
  error: string | null;
  /** true from signing in until the captain moves on, so the first meeting can be special */
  fresh: boolean;
  /** how far a purchase has got */
  buying: 'opening' | 'paying' | 'finishing' | null;
  /** how the last purchase ended */
  sale: { good: boolean; words: string } | null;
}

class Captain {
  state: MeState = { status: 'out', me: null, error: null, fresh: false, buying: null, sale: null };
  private readonly watchers = new Set<() => void>();
  private session: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  subscribe = (w: () => void) => {
    this.watchers.add(w);
    return () => void this.watchers.delete(w);
  };

  private set(change: Partial<MeState>) {
    this.state = { ...this.state, ...change };
    for (const w of this.watchers) w();
  }

  private remember(session: string | null) {
    this.session = session;
    // Pi Browser may refuse or forget this. Then the captain simply signs in again.
    try {
      if (session) localStorage.setItem(KEY, session);
      else localStorage.removeItem(KEY);
    } catch {}
  }

  async resume() {
    try {
      this.session = localStorage.getItem(KEY);
    } catch {}
    if (!this.session) return;
    this.set({ status: 'checking' });
    await this.reload();
  }

  async signIn() {
    if (this.state.status === 'signing-in') return;
    this.set({ status: 'signing-in', error: null });
    try {
      const pi = await loadPi();
      const { accessToken } = await pi.authenticate(['username', 'wallet_address'], (p) => void (this.loose = p)).catch((e) => {
        console.error('Pi sign-in stopped:', e);
        throw new Shown('Sign-in stopped before it finished. Try again, and allow Navo to see your wallet address.');
      });
      const res = await fetch('/api/sign-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Shown(body.error ?? 'Navo could not sign you in. Try again in a moment.');
      const { session, me } = body as SignedIn;
      this.remember(session);
      this.set({ status: 'in', me, fresh: true });
      void this.tidy();
      this.waitForHistory();
    } catch (e) {
      this.set({ status: 'out', error: e instanceof Shown ? e.message : 'Navo could not be reached. Check your connection and try again.' });
    }
  }

  private async call(method: string, path: string, body?: unknown) {
    const res = await fetch(path, {
      method,
      headers: { Authorization: `Bearer ${this.session}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (res.status === 401) {
      this.remember(null);
      this.set({ status: 'out', me: null });
    }
    if (res.status === 409) throw new Shown((await res.json()).error);
    if (!res.ok) throw new Error(`${method} ${path} answered ${res.status}`);
    return res.status === 204 ? null : ((await res.json()) as Me);
  }

  async reload() {
    try {
      this.set({ me: await this.call('GET', '/api/me'), status: 'in', error: null });
      this.waitForHistory();
    } catch {
      if (this.session) this.set({ status: this.state.me ? 'in' : 'out', error: 'Your ships did not load. Check your connection.' });
    }
  }

  /** They are looking at their ships. Brings the newest, and counts as a visit. */
  async look() {
    if (!this.session) return;
    try {
      this.set({ me: await this.call('PUT', '/api/me/seen'), status: 'in' });
      this.waitForHistory();
    } catch {} // what is on the screen stays, and the next look counts
  }

  private waitForHistory() {
    if (this.timer) clearTimeout(this.timer);
    if (this.state.me && !this.state.me.historyRead) this.timer = setTimeout(() => void this.reload(), 2500);
  }

  async showName(show: boolean) {
    const before = this.state.me!;
    this.set({ me: { ...before, showName: show }, error: null });
    try {
      this.set({ me: await this.call('PATCH', '/api/me', { showName: show }) });
    } catch {
      if (this.session) this.set({ me: before, error: 'That change was not saved. Try again.' });
    }
  }

  // ---- buying a flag ----

  /** A payment from an earlier visit that Pi says was never finished. */
  private loose: OpenPayment | null = null;

  private async tidy() {
    const open = this.loose;
    this.loose = null;
    if (open && (await this.settle(open.identifier, open.transaction?.txid, 2)) === 'paid') {
      this.set({ sale: { good: true, words: 'Your last payment is finished, and your flag is here.' } });
      await this.reload();
    }
  }

  private async post(path: string, body: unknown = {}) {
    const res = await fetch(path, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.session}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const answer = res.status === 204 ? {} : await res.json().catch(() => ({}));
    if (res.status === 409 || res.status === 429) throw new Shown(answer.error);
    if (!res.ok) throw new Error(`${path} answered ${res.status}`);
    return answer;
  }

  /** Safe to repeat: the server hands a flag over once per payment. */
  private async settle(id: string, txid: string | undefined, tries: number): Promise<Settled> {
    for (let i = 1; ; i += 1) {
      try {
        const { status } = (await this.post(`/api/payments/${id}/settle`, txid ? { txid } : {})) as { status: Settled };
        if (status !== 'waiting' || i >= tries) return status;
      } catch (e) {
        console.error('finishing a payment failed:', e);
        if (i >= tries) return 'waiting';
      }
      await new Promise((done) => setTimeout(done, 1500 * i));
    }
  }

  async buy(letter: Letter) {
    const shop = this.state.me?.shop;
    if (!shop || this.state.buying) return;
    this.set({ buying: 'opening', sale: null });
    try {
      const pi = await loadPi();
      // Permission to ask for payments is requested here, and not a moment earlier.
      await pi.authenticate(['username', 'payments'], (p) => void (this.loose = p)).catch((e) => {
        console.error('Pi payment permission stopped:', e);
        throw new Shown('Pi did not open the payment. Nothing was paid.');
      });
      await this.tidy();
      const end = await new Promise<Settled>((done, fail) => {
        pi.createPayment(
          { amount: shop.price, memo: `Flag ${letter} (${FLAG_NAMES[letter]}) for your Navo ship`, metadata: { item: flagItem(letter) } },
          {
            onReadyForServerApproval: (id) => {
              this.set({ buying: 'paying' });
              this.post(`/api/payments/${id}/approve`).catch((e) => {
                console.error('approving failed:', e);
                fail(e instanceof Shown ? e : new Shown('Navo could not confirm this payment in time. Nothing was paid. Close the Pi window and try again.'));
              });
            },
            onReadyForServerCompletion: (id, txid) => {
              this.set({ buying: 'finishing' });
              void this.settle(id, txid, 5).then(done);
            },
            onCancel: (id) => {
              void this.settle(id, undefined, 1);
              done('cancelled');
            },
            onError: (error, payment) => {
              console.error('Pi payment failed:', error);
              if (payment?.transaction?.txid) void this.settle(payment.identifier, payment.transaction.txid, 5).then(done);
              else fail(new Shown('Pi could not make this payment. Nothing was paid.'));
            },
          },
        );
      });
      if (end === 'waiting') setTimeout(() => void this.reload(), 90_000);
      else if (end === 'paid') await this.reload();
      this.set({
        buying: null,
        sale: {
          paid: { good: true, words: `${letter} is up. Fair winds, captain.` },
          waiting: { good: true, words: 'You have paid, and Pi is still confirming it. Your flag goes up by itself in a few minutes. Please do not pay again.' },
          cancelled: { good: true, words: 'You stopped the payment. Nothing was paid.' },
        }[end],
      });
    } catch (e) {
      this.set({ buying: null, sale: { good: false, words: e instanceof Shown ? e.message : 'Something went wrong before the payment. Nothing was paid. Try again.' } });
    }
  }

  // ---- islands ----

  /** Null when it worked, or what to tell the captain. */
  async dock(ship: string, island: string | null): Promise<string | null> {
    try {
      this.set({ me: await this.call('PUT', `/api/me/ships/${ship}/island`, { island }) });
      return null;
    } catch (e) {
      return e instanceof Shown ? e.message : 'Your ship did not move. Check your connection and try again.';
    }
  }

  async visit(island: string) {
    const { me } = this.state;
    if (!me || me.islands.visited.includes(island)) return;
    await this.call('PUT', `/api/me/visits/${island}`).then(
      () => this.state.me && this.set({ me: { ...this.state.me, islands: { ...this.state.me.islands, visited: [...this.state.me.islands.visited, island] } } }),
      () => {}, // it counts next time
    );
  }

  /** Null when it was sent, or what to tell the captain. */
  async note(about: string, words: string): Promise<string | null> {
    try {
      await this.post('/api/me/notes', { about, words });
      return null;
    } catch (e) {
      return e instanceof Shown ? e.message : 'That was not sent. Check your connection and try again.';
    }
  }

  async fly(flag: number, ship: string | null) {
    try {
      this.set({ me: await this.call('PUT', `/api/me/flags/${flag}`, { ship }), sale: null });
    } catch {
      if (this.session) this.set({ sale: { good: false, words: 'The flag did not move. Try again.' } });
    }
  }

  async signOut() {
    await this.call('DELETE', '/api/session').catch(() => {});
    this.remember(null);
    this.set({ status: 'out', me: null, error: null, fresh: false, sale: null });
  }

  async forget() {
    try {
      await this.call('DELETE', '/api/me');
      this.remember(null);
      this.set({ status: 'out', me: null, error: null, fresh: false, sale: null });
    } catch {
      if (this.session) this.set({ error: 'Your ships were not released. Try again.' });
    }
  }

  met() {
    if (this.state.fresh) this.set({ fresh: false });
  }
}

export const captain = new Captain();

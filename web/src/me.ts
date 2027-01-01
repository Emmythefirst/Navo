import type { Me, SignedIn } from '../../shared/api.ts';

const SDK = 'https://sdk.minepi.com/pi-sdk.js';
const KEY = 'navo-session';
const sandbox = import.meta.env.VITE_PI_SANDBOX === 'true';

interface PiSdk {
  init(options: { version: string; sandbox?: boolean }): Promise<void> | void;
  authenticate(scopes: string[], onIncompletePayment: () => void): Promise<{ accessToken: string }>;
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
}

class Captain {
  state: MeState = { status: 'out', me: null, error: null, fresh: false };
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
      const { accessToken } = await pi.authenticate(['username', 'wallet_address'], () => {}).catch((e) => {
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

  async signOut() {
    await this.call('DELETE', '/api/session').catch(() => {});
    this.remember(null);
    this.set({ status: 'out', me: null, error: null, fresh: false });
  }

  async forget() {
    try {
      await this.call('DELETE', '/api/me');
      this.remember(null);
      this.set({ status: 'out', me: null, error: null, fresh: false });
    } catch {
      if (this.session) this.set({ error: 'Your ships were not released. Try again.' });
    }
  }

  met() {
    if (this.state.fresh) this.set({ fresh: false });
  }
}

export const captain = new Captain();

import { createHash, randomBytes } from 'node:crypto';
import type { Me, SignedIn } from '../shared/api.ts';
import { ISLANDS, stageOf } from '../shared/islands.ts';
import type { CaptainRow, Store } from './db.ts';
import { type Fleet, reveal } from './fleet.ts';
import type { pastVoyages, stakesOf } from './ledger.ts';
import type { Pi } from './pi.ts';

const SESSION_DAYS = 30;
/** Coming back sooner than this is still the same visit. */
const SAME_VISIT = 3600;
const seconds = () => Math.floor(Date.now() / 1000);
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const shorten = (address: string) => `${address.slice(0, 4)}...${address.slice(-4)}`;

interface Parts {
  store: Store;
  fleet: Fleet;
  pi: Pi;
  ledger: { stakesOf: typeof stakesOf; pastVoyages: typeof pastVoyages };
  /** how long a sign-in waits for the ledger before showing what we already have */
  patienceMs?: number;
  /** set when this server can take payments */
  shop?: Me['shop'];
}

/** Everything about people: proving who they are, and showing them their own ships. */
export class Captains {
  private readonly p: Parts;
  /** wallets whose older voyages are being read right now */
  private readonly reading = new Map<string, Promise<void>>();
  /** why Pi gave us no wallet, per captain, until they next sign in */
  private readonly access = new Map<number, Me['walletAccess']>();

  constructor(parts: Parts) {
    this.p = parts;
  }

  async signIn(piToken: string): Promise<SignedIn> {
    const { store, pi } = this.p;
    const user = await pi.user(piToken);
    const { addresses, access } = await pi.wallets(piToken);
    const captain = await store.captainFor(user.uid, user.username, addresses);
    this.access.set(captain.id, access);

    for (const address of addresses) await this.claim(captain.id, address, 'pi');

    const session = randomBytes(32).toString('base64url');
    await store.startSession(captain.id, hash(session), seconds() + SESSION_DAYS * 86_400);
    return { session, me: (await this.me(captain.id))! };
  }

  /** Call only with an address this person has proved is theirs. */
  async claim(captainId: number, address: string, provenBy: 'pi' | 'payment') {
    this.p.fleet.remove(await this.p.store.claimWallet(captainId, address, provenBy));
    await this.reload(address);
    // We hold nearly every ship already, so a slow ledger must not keep a captain from theirs.
    // Its answer joins them when it comes: the phone keeps asking until `historyRead` is true.
    const asked = this.refresh(address)
      .catch((e) => console.error('reading a captain\'s stakes failed:', e.message))
      .then(() => this.reload(address))
      .catch((e) => console.error('showing a captain\'s stakes failed:', e.message));
    void this.readPast(address, asked);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([asked, new Promise((done) => (timer = setTimeout(done, this.p.patienceMs ?? 4000)))]);
    clearTimeout(timer);
  }

  /** Puts all of a captain's ships on the public sea as they should now look. */
  async reloadShips(captainId: number) {
    for (const w of await this.p.store.walletsOf(captainId)) await this.reload(w.address);
  }

  async fly(captainId: number, flagId: number, shipId: string | null): Promise<boolean> {
    const done = await this.p.store.flyFlag(captainId, flagId, shipId);
    if (done) await this.reloadShips(captainId);
    return done;
  }

  /** Asks the ledger about this wallet now, instead of waiting for the next sweep. */
  private async refresh(address: string) {
    const { store, fleet, ledger } = this.p;
    const now = seconds();
    const stakes = await ledger.stakesOf(address);
    if (stakes.length) await store.saveShips(stakes, now);
    fleet.remove(await store.markCollectedFor(address, stakes.map((s) => s.ledgerId), now));
  }

  /** Puts a wallet's ships on the public sea as they should now look. */
  private async reload(address: string) {
    const rows = await this.p.store.shipsOfWallet(address);
    this.p.fleet.add(rows.filter((r) => r.collected_at === null));
  }

  private readPast(address: string, after: Promise<void>): Promise<void> {
    const busy = this.reading.get(address);
    if (busy) return busy;
    const { store, ledger } = this.p;
    const work = (async () => {
      try {
        await after;
        const voyages = await ledger.pastVoyages(address);
        if (voyages.length) await store.savePast(voyages, seconds());
        await store.setHistoryRead(address, seconds());
      } catch (e) {
        console.error('reading old voyages failed:', e instanceof Error ? e.message : e);
      } finally {
        this.reading.delete(address);
      }
    })();
    this.reading.set(address, work);
    return work;
  }

  /** For tests, and for a tidy shutdown. */
  async settled() {
    await Promise.all(this.reading.values());
  }

  whoIs(session: string) {
    return this.p.store.sessionCaptain(hash(session));
  }

  signOut(session: string) {
    return this.p.store.endSession(hash(session));
  }

  async me(captainId: number): Promise<Me | null> {
    const { store } = this.p;
    const captain = await store.captain(captainId);
    if (!captain) return null;
    const wallets = await store.walletsOf(captainId);
    return {
      username: captain.username,
      showName: captain.show_name,
      wallets: wallets.map((w) => shorten(w.address)),
      walletAccess: wallets.length ? 'granted' : (this.access.get(captainId) ?? 'none-found'),
      ships: (await store.shipsOfCaptain(captainId)).map((r) => reveal(r)),
      historyRead: wallets.every((w) => !this.reading.has(w.address)),
      flags: await store.flagsOf(captainId),
      islands: await store.islandRecord(captainId),
      away: await this.away(captain),
      shop: this.p.shop ?? null,
    };
  }

  /** Call when a captain is looking at their ships. */
  looked(captainId: number) {
    return this.p.store.looked(captainId, seconds(), SAME_VISIT);
  }

  private async away({ id, seen_at, seen_before }: CaptainRow): Promise<Me['away']> {
    const since = seen_at !== null && seen_at < seconds() - SAME_VISIT ? seen_at : seen_before;
    if (since === null) return null;
    const news = new Map((await this.p.store.islandNews(id, since)).map((n) => [n.island, n]));
    return {
      since,
      islands: ISLANDS.flatMap((i) => {
        const n = news.get(i.id);
        if (!n?.more) return [];
        const stage = stageOf(n.captains);
        return [{ id: i.id, more: n.more, ...(stage > stageOf(n.before) ? { stage } : {}) }];
      }),
    };
  }

  async setShowName(captainId: number, show: boolean) {
    await this.p.store.setShowName(captainId, show);
    await this.reloadShips(captainId);
  }

  async forget(captainId: number) {
    const { store, fleet } = this.p;
    const wallets = await store.walletsOf(captainId);
    fleet.remove(await store.forgetCaptain(captainId));
    for (const w of wallets) await this.reload(w.address);
    this.access.delete(captainId);
  }
}

import type { ShipDetail } from '../shared/api.ts';
import type { Store } from './db.ts';
import type { Fleet } from './fleet.ts';
import type { ReadPage } from './ledger.ts';

const seconds = () => Math.floor(Date.now() / 1000);
/** After downtime, older ships join the sea quietly instead of being announced as new. */
const NEWS_AGE = 15 * 60;

interface Options {
  store: Store;
  fleet: Fleet;
  readPage: ReadPage;
  onLeft: (ship: ShipDetail) => void;
  pollMs?: number;
  /** pause between pages of a long read, to stay well under the ledger's rate limit */
  pageGapMs?: number;
  sweepEverySeconds?: number;
}

/** Keeps our copy of the stakes in step with the ledger. */
export class Reader {
  ready = false;
  readAt = 0;
  private readonly o: Required<Options>;
  private readonly stop = new AbortController();

  constructor(options: Options) {
    this.o = { pollMs: 5000, pageGapMs: 200, sweepEverySeconds: 6 * 3600, ...options };
  }

  async load() {
    this.o.fleet.replace(await this.o.store.onLedger());
    this.ready = (await this.o.store.getState('ready')) === 'yes';
  }

  start() {
    void this.loop('new stakes', this.o.pollMs, () => this.catchUp());
    void this.loop('collected stakes', 60_000, () => this.sweepIfDue());
  }

  halt() {
    this.stop.abort();
  }

  private pause(ms: number) {
    return new Promise<void>((done) => {
      if (this.stop.signal.aborted) return done();
      const finish = () => {
        clearTimeout(timer);
        this.stop.signal.removeEventListener('abort', finish);
        done();
      };
      const timer = setTimeout(finish, ms);
      this.stop.signal.addEventListener('abort', finish);
    });
  }

  private async loop(what: string, gap: number, work: () => Promise<unknown>) {
    while (!this.stop.signal.aborted) {
      try {
        await work();
      } catch (e) {
        console.error(`reading ${what} failed, will retry:`, e instanceof Error ? e.message : e);
      }
      await this.pause(gap);
    }
  }

  /** Reads everything after the saved cursor. The first ever run reads the whole ledger. */
  async catchUp() {
    const { store, fleet, readPage, onLeft } = this.o;
    if (await store.changedElsewhere()) fleet.replace(await store.onLedger());
    let cursor = (await store.getState('cursor')) ?? '';
    for (;;) {
      const page = await readPage(cursor);
      this.readAt = seconds();
      if (page.cursor !== cursor) {
        cursor = page.cursor;
        const fresh = fleet.add(await store.saveShips(page.ships, seconds(), cursor));
        if (this.ready) {
          // A claimed wallet's new stake joins quietly: announcing it would give away the exact moment.
          for (const ship of fresh) if (!ship.claimed && ship.departedAt > seconds() - NEWS_AGE) onLeft(ship);
        }
      }
      if (!page.more) break;
      if (this.stop.signal.aborted) return;
      await this.pause(this.o.pageGapMs);
    }
    if (!this.ready) {
      this.ready = true;
      await store.setState('ready', 'yes');
      // That first read met every ship on the ledger, so it counts as a sweep too.
      await store.setState('swept_at', String(seconds()));
      console.log(`first full read done: ${fleet.size} ships`);
    }
  }

  private async sweepIfDue() {
    const last = Number((await this.o.store.getState('swept_at')) ?? 0);
    if (this.ready && seconds() - last >= this.o.sweepEverySeconds) await this.sweep();
  }

  /** Collected stakes vanish from the ledger without notice, so walk all of it and see who is missing. */
  async sweep(): Promise<number> {
    const { store, fleet, readPage } = this.o;
    const startedAt = seconds();
    let cursor = '';
    for (;;) {
      const page = await readPage(cursor);
      fleet.add(await store.saveShips(page.ships, seconds()));
      cursor = page.cursor;
      if (!page.more) break;
      await this.pause(this.o.pageGapMs * 3);
      // A half-finished walk proves nothing about the ships it did not reach.
      if (this.stop.signal.aborted) return 0;
    }
    const gone = await store.markCollected(startedAt);
    fleet.remove(gone);
    await store.setState('swept_at', String(startedAt));
    console.log(`sweep done: ${gone.length} collected`);
    return gone.length;
  }
}

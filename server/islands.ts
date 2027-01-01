import { ISLANDS, MOVE_EVERY, SECOND_THOUGHTS, islandOf } from '../shared/islands.ts';
import type { Docked, IslandCount, IslandRecord } from '../shared/api.ts';
import type { Captains } from './captains.ts';
import type { DockingRow, Store } from './db.ts';
import { publish } from './fleet.ts';
import { Refused } from './purchases.ts';

const NOTES_A_DAY = 5;
const seconds = () => Math.floor(Date.now() / 1000);

/** What a docking shows in public. The ship goes through the same door as every other ship. */
const show = ({ docked_at, captain_id, captain, ship }: DockingRow): Docked => ({
  at: docked_at,
  ...(captain ? { captain } : {}),
  ...(captain_id === null ? { gone: 1 as const } : {}),
  ...(ship ? { ship: publish(ship) } : {}),
});

/** Where captains say their ships belong. Their choice, never a fact from the ledger. */
export class Islands {
  private readonly store: Store;
  private readonly captains: Captains;

  constructor({ store, captains }: { store: Store; captains: Captains }) {
    this.store = store;
    this.captains = captains;
  }

  async all(): Promise<IslandCount[]> {
    const counts = new Map((await this.store.islandCounts()).map((r) => [r.island, r]));
    return ISLANDS.map(({ id }) => ({ id, captains: counts.get(id)?.captains ?? 0, firstAt: counts.get(id)?.first_at ?? null }));
  }

  async one(id: string): Promise<IslandRecord | null> {
    if (!islandOf(id)) return null;
    const [counts, first, lately] = await Promise.all([this.all(), this.store.firstDocking(id), this.store.lateDockings(id, 8)]);
    return { ...counts.find((c) => c.id === id)!, first: first && show(first), lately: lately.map(show) };
  }

  /** False if the ship is not this captain's, or is no longer on the ledger. */
  async dock(captainId: number, shipId: string, island: string | null): Promise<boolean> {
    const done = await this.store.dock(captainId, shipId, island, seconds(), SECOND_THOUGHTS, MOVE_EVERY);
    if (typeof done === 'number') throw new Refused('A ship can move to another island once every 30 days. This one has to wait.');
    if (done) await this.captains.reloadShips(captainId);
    return done;
  }

  async note(captainId: number, about: string, words: string) {
    if (!(await this.store.addNote(captainId, about, words, NOTES_A_DAY))) throw new Refused('You have sent a lot today. Please send the rest tomorrow.');
  }
}

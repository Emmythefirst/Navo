import { TILE, WORLD_W, classOf, isGhost, secondsToY, sizeOf } from '../shared/world.ts';
import type { Homecoming, SeaShip, ShipDetail, ShipPage, Stats } from '../shared/api.ts';
import type { ShipRow } from './db.ts';

const EDGE = 60;

/** A fixed spot across the sea for each ship, spread evenly by its random public id. */
export function laneOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  return EDGE + ((Math.imul(h, 2246822519) >>> 0) % (WORLD_W - 2 * EDGE));
}

const trimAmount = (amount: string) => (amount.includes('.') ? amount.replace(/\.?0+$/, '') : amount);

/**
 * The only place a stored ship becomes public. When claiming arrives, a claimed ship must lose
 * its exact amount and dates here, and its place on the sea with them.
 */
export function publish(row: ShipRow, now = Date.now() / 1000): ShipDetail {
  const pi = Number(row.amount);
  return {
    id: row.public_id,
    x: laneOf(row.public_id),
    c: classOf(pi),
    s: sizeOf(pi),
    h: row.home_at,
    ...(isGhost(row.departed_at, row.home_at) ? { ghost: 1 as const } : {}),
    amount: trimAmount(row.amount),
    departedAt: row.departed_at,
    status: row.collected_at ? 'collected' : row.home_at <= now ? 'home' : 'at-sea',
  };
}

export const onTheSea = ({ id, x, c, s, h, ghost }: ShipDetail): SeaShip => ({
  id, x, c, s, h, ...(ghost ? { ghost } : {}),
});

const comingHome = ({ x, c, s, h, ghost, departedAt }: ShipDetail): Homecoming => ({
  key: `${h}-${x}`, c, s, at: h, voyage: h - departedAt, ...(ghost ? { ghost } : {}),
});

interface Chart {
  at: number;
  tiles: Map<string, SeaShip[]>;
  overview: Buffer;
  byLeft: ShipDetail[];
  byHome: ShipDetail[];
  counts: Pick<Stats, 'shipsAtSea' | 'piAtSea' | 'homeToday' | 'inHarbour'>;
}

/** Every ship still on the ledger, held in memory so that drawing the sea never waits on the database. */
export class Fleet {
  private ships = new Map<string, ShipDetail>();
  private chart: Chart | null = null;

  get size() {
    return this.ships.size;
  }

  add(rows: ShipRow[]): ShipDetail[] {
    const added = rows.map((r) => publish(r));
    for (const ship of added) this.ships.set(ship.id, ship);
    if (added.length) this.chart = null;
    return added;
  }

  remove(ids: string[]) {
    for (const id of ids) this.ships.delete(id);
    if (ids.length) this.chart = null;
  }

  /** Redrawn when a ship arrives or leaves, and every 30 seconds because every ship drifts home. */
  private read(now = Date.now() / 1000): Chart {
    if (this.chart && now - this.chart.at < 30) return this.chart;
    const atSea: { ship: ShipDetail; y: number }[] = [];
    let piAtSea = 0;
    let homeToday = 0;
    for (const ship of this.ships.values()) {
      if (ship.h <= now) continue;
      atSea.push({ ship, y: secondsToY(ship.h - now) });
      piAtSea += Number(ship.amount);
      if (ship.h <= now + 86_400) homeToday += 1;
    }
    atSea.sort((a, b) => a.y - b.y);

    const tiles = new Map<string, SeaShip[]>();
    for (const { ship, y } of atSea) {
      const key = `${Math.floor(ship.x / TILE)}.${Math.floor(y / TILE)}`;
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, (tile = []));
      tile.push(onTheSea(ship));
    }

    const byHome = atSea.map((s) => s.ship);
    this.chart = {
      at: now,
      tiles,
      overview: packOverview(atSea.map(({ ship, y }) => ({ x: ship.x, y, c: ship.c, ghost: !!ship.ghost }))),
      byHome: byHome.toSorted((a, b) => a.h - b.h || (a.id < b.id ? -1 : 1)),
      byLeft: byHome.toSorted((a, b) => b.departedAt - a.departedAt || (a.id < b.id ? -1 : 1)),
      counts: { shipsAtSea: atSea.length, piAtSea: Math.round(piAtSea), homeToday, inHarbour: this.ships.size - atSea.length },
    };
    return this.chart;
  }

  counts() {
    return this.read().counts;
  }

  tile(col: number, row: number): SeaShip[] {
    return this.read().tiles.get(`${col}.${row}`) ?? [];
  }

  overview(): Buffer {
    return this.read().overview;
  }

  recent(count: number): ShipDetail[] {
    return this.read().byLeft.slice(0, count);
  }

  /** Ships whose lock ended after `since` and by `until`, newest first. */
  cameHome(since: number, until: number): Homecoming[] {
    const home: ShipDetail[] = [];
    for (const ship of this.ships.values()) if (ship.h > since && ship.h <= until) home.push(ship);
    return home.sort((a, b) => b.h - a.h).map(comingHome);
  }

  /** Redraw now instead of at the next half minute, so the harbour total moves as a ship docks. */
  refresh() {
    this.chart = null;
  }

  /** `after` is the id of the last ship already shown. */
  page(order: 'left' | 'home', after: string | null, limit: number): ShipPage {
    const chart = this.read();
    const all = order === 'left' ? chart.byLeft : chart.byHome;
    const start = after ? all.findIndex((s) => s.id === after) + 1 : 0;
    // The last ship shown may have come home since: start again from the top rather than fail.
    const ships = all.slice(start, start + limit);
    return { ships, next: start + limit < all.length ? ships.at(-1)!.id : null };
  }
}

/**
 * Every ship at sea as about 3 bytes, so a phone can show all of them at once.
 * Layout: count (u32), then per ship u16 = x (12 bits) | class (3 bits) | ghost (1 bit),
 * then the steps in y between ships as bytes, where 255 means "255 and keep adding".
 */
export function packOverview(ships: { x: number; y: number; c: number; ghost: boolean }[]): Buffer {
  const steps: number[] = [];
  const head = Buffer.alloc(4 + ships.length * 2);
  head.writeUInt32LE(ships.length, 0);
  let last = 0;
  ships.forEach((s, i) => {
    head.writeUInt16LE(s.x | (s.c << 12) | (s.ghost ? 0x8000 : 0), 4 + i * 2);
    let step = Math.round(s.y) - last;
    last += step;
    while (step >= 255) {
      steps.push(255);
      step -= 255;
    }
    steps.push(step);
  });
  return Buffer.concat([head, Buffer.from(steps)]);
}

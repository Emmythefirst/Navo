import { randomBytes } from 'node:crypto';
import pg from 'pg';
import type { LedgerShip } from './ledger.ts';

// Epoch seconds fit in a JS number; some unlock dates are too far away for a Postgres timestamp.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

const SCHEMA = `
create table if not exists ships (
  id           bigserial primary key,
  public_id    text not null unique,
  ledger_id    text not null unique,
  wallet       text not null,
  amount       numeric(20,7) not null,
  departed_at  bigint not null,
  home_at      bigint not null,
  first_seen   bigint not null default extract(epoch from now())::bigint,
  last_checked bigint not null default extract(epoch from now())::bigint,
  -- When we noticed it was gone from the ledger, not the exact moment it was collected.
  collected_at bigint
);
create index if not exists ships_wallet on ships (wallet);
create index if not exists ships_departed on ships (departed_at);
create table if not exists reader_state (key text primary key, value text not null);
`;

export interface ShipRow {
  public_id: string;
  amount: string;
  departed_at: number;
  home_at: number;
  collected_at: number | null;
}
const COLUMNS = 'public_id, amount, departed_at, home_at, collected_at';

const publicId = () => randomBytes(9).toString('base64url');

export class Store {
  readonly pool: pg.Pool;

  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url, max: 5 });
    this.pool.on('error', (e) => console.error('database connection lost:', e.message));
  }

  async migrate() {
    await this.pool.query(SCHEMA);
  }

  async getState(key: string): Promise<string | null> {
    const { rows } = await this.pool.query('select value from reader_state where key = $1', [key]);
    return rows[0]?.value ?? null;
  }

  async setState(key: string, value: string, db: pg.Pool | pg.PoolClient = this.pool) {
    await db.query(
      'insert into reader_state values ($1, $2) on conflict (key) do update set value = excluded.value',
      [key, value],
    );
  }

  /** Saves a page and, if given, its cursor together, so a crash can never skip ships. Returns only new ones. */
  async saveShips(ships: LedgerShip[], checkedAt: number, cursor?: string): Promise<ShipRow[]> {
    const db = await this.pool.connect();
    try {
      await db.query('begin');
      const { rows } = await db.query(
        `insert into ships (public_id, ledger_id, wallet, amount, departed_at, home_at, last_checked)
         select p, l, w, a, d, h, $7 from
           unnest($1::text[], $2::text[], $3::text[], $4::numeric[], $5::bigint[], $6::bigint[]) as t(p, l, w, a, d, h)
         on conflict (ledger_id) do update set last_checked = excluded.last_checked, collected_at = null
         returning ${COLUMNS}, (xmax = 0) as is_new`,
        [
          ships.map(publicId),
          ships.map((s) => s.ledgerId),
          ships.map((s) => s.wallet),
          ships.map((s) => s.amount),
          ships.map((s) => s.departedAt),
          ships.map((s) => s.homeAt),
          checkedAt,
        ],
      );
      if (cursor) await this.setState('cursor', cursor, db);
      await db.query('commit');
      return rows.filter((r) => r.is_new);
    } catch (e) {
      await db.query('rollback').catch(() => {});
      throw e;
    } finally {
      db.release();
    }
  }

  /**
   * After a complete walk of the ledger, a ship the walk did not meet is no longer there.
   * A stake cannot be collected before it unlocks, so only ships already home can be marked.
   */
  async markCollected(walkStartedAt: number): Promise<string[]> {
    const { rows } = await this.pool.query(
      `update ships set collected_at = $1
       where collected_at is null and last_checked < $1 and home_at <= $1 returning public_id`,
      [walkStartedAt],
    );
    return rows.map((r) => r.public_id);
  }

  async onLedger(): Promise<ShipRow[]> {
    const { rows } = await this.pool.query(`select ${COLUMNS} from ships where collected_at is null`);
    return rows;
  }

  async find(id: string): Promise<ShipRow | null> {
    const { rows } = await this.pool.query(`select ${COLUMNS} from ships where public_id = $1`, [id]);
    return rows[0] ?? null;
  }

  async leftSince(since: number): Promise<number> {
    const { rows } = await this.pool.query('select count(*) as n from ships where departed_at > $1', [since]);
    return rows[0].n;
  }

  close() {
    return this.pool.end();
  }
}

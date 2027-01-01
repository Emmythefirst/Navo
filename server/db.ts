import { randomBytes } from 'node:crypto';
import pg from 'pg';
import type { Letter } from '../shared/flags.ts';
import type { LedgerShip, PastVoyage } from './ledger.ts';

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

create table if not exists captains (
  id         bigserial primary key,
  pi_uid     text not null unique,
  username   text not null,
  show_name  boolean not null default false,
  created_at bigint not null default extract(epoch from now())::bigint
);
create table if not exists wallets (
  address    text primary key,
  captain_id bigint not null references captains on delete cascade,
  proven_by  text not null,
  proven_at  bigint not null default extract(epoch from now())::bigint,
  history_at bigint
);
create table if not exists sessions (
  token_hash text primary key,
  captain_id bigint not null references captains on delete cascade,
  expires_at bigint not null
);
alter table ships add column if not exists captain_id bigint references captains on delete set null;
create table if not exists purchases (
  payment_id text primary key,
  captain_id bigint references captains on delete set null,
  letter     text not null,
  amount     numeric(20,7) not null,
  network    text not null,
  status     text not null default 'approved' check (status in ('approved', 'paid', 'cancelled')),
  txid       text,
  created_at bigint not null default extract(epoch from now())::bigint,
  paid_at    bigint
);
create table if not exists flags (
  id         bigserial primary key,
  captain_id bigint not null references captains on delete cascade,
  payment_id text not null unique references purchases,
  letter     text not null,
  ship_id    bigint unique references ships
);
-- Which island a captain says a ship belongs to. Old rows are the history.
create table if not exists dockings (
  id         bigserial primary key,
  island     text not null,
  captain_id bigint references captains on delete set null,
  ship_id    bigint references ships,
  docked_at  bigint not null,
  ended_at   bigint
);
create unique index if not exists dockings_ship on dockings (ship_id) where ended_at is null;
create index if not exists dockings_island on dockings (island);
create table if not exists visits (
  captain_id bigint not null references captains on delete cascade,
  island     text not null,
  primary key (captain_id, island)
);
-- Apps people miss and things they say are wrong, for us to read.
create table if not exists notes (
  id         bigserial primary key,
  captain_id bigint references captains on delete set null,
  about      text not null,
  words      text not null,
  created_at bigint not null default extract(epoch from now())::bigint
);
-- The last time a captain looked at their ships, and the last time before this visit.
alter table captains add column if not exists seen_at bigint;
alter table captains add column if not exists seen_before bigint;
create index if not exists ships_captain on ships (captain_id) where captain_id is not null;
`;

export interface ShipRow {
  public_id: string;
  amount: string;
  departed_at: number;
  home_at: number;
  collected_at: number | null;
  /** set once someone has proved the ship is theirs */
  captain_id: number | null;
  /** only if that captain chose to be named */
  captain: string | null;
  flag: Letter | null;
  /** the island its captain last docked it at, and when; `left_at` once it has left again */
  island: string | null;
  docked_at: number | null;
  left_at: number | null;
}
export interface DockingRow {
  docked_at: number;
  /** null once that captain has left Navo */
  captain_id: number | null;
  captain: string | null;
  ship: ShipRow | null;
}
const SELECT = `select s.public_id, s.amount, s.departed_at, s.home_at, s.collected_at, s.captain_id,
  case when c.show_name then c.username end as captain, f.letter as flag,
  d.island, d.docked_at, d.ended_at as left_at
  from ships s left join captains c on c.id = s.captain_id
  left join flags f on f.ship_id = s.id and f.captain_id = s.captain_id
  left join (select distinct on (ship_id, captain_id) * from dockings order by ship_id, captain_id, id desc) d
    on d.ship_id = s.id and d.captain_id = s.captain_id`;
/** A new random public id, made by the database. */
const NEW_ID = `left(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), 20)`;

export interface CaptainRow {
  id: number;
  pi_uid: string;
  username: string;
  show_name: boolean;
  seen_at: number | null;
  seen_before: number | null;
}
export interface PurchaseRow {
  captain_id: number | null;
  amount: string;
  status: 'approved' | 'paid' | 'cancelled';
}
interface Sale {
  paymentId: string;
  captainId: number;
  letter: Letter;
  amount: number;
  network: string;
}
export interface WalletRow {
  address: string;
  history_at: number | null;
}

const publicId = () => randomBytes(9).toString('base64url');

export class Store {
  readonly pool: pg.Pool;

  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url, max: 5 });
    this.pool.on('error', (e) => console.error('database connection lost:', e.message));
  }

  async migrate() {
    // One at a time, in case two servers start together.
    await this.together(async (db) => {
      await db.query('select pg_advisory_xact_lock(7286)');
      await db.query(SCHEMA);
    });
  }

  /** A hosted database can take a little longer to start than the app does. */
  async waitUntilUp(tries = 30, gapMs = 2000) {
    for (let i = 1; ; i += 1) {
      try {
        await this.pool.query('select 1');
        return;
      } catch (e) {
        if (i === tries) throw e;
        console.error('the database is not answering yet:', e instanceof Error ? e.message : e);
        await new Promise((done) => setTimeout(done, gapMs));
      }
    }
  }

  /** All of it is saved, or none of it. */
  private async together<T>(work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
    const db = await this.pool.connect();
    try {
      await db.query('begin');
      const result = await work(db);
      await db.query('commit');
      return result;
    } catch (e) {
      await db.query('rollback').catch(() => {});
      throw e;
    } finally {
      db.release();
    }
  }

  // ---- two servers at once ----
  //
  // During an update the old and the new server run side by side, each with its own copy of the
  // ships in memory. Every change to a ship is counted in the database. A server that finds more
  // changes than it made itself knows that its copy is out of date.

  private known = 0;

  async changes(): Promise<number> {
    return Number((await this.getState('changes')) ?? 0);
  }
  /** True when another server has changed ships since we last read them all. */
  async changedElsewhere(): Promise<boolean> {
    return (await this.changes()) !== this.known;
  }
  private async changing<T>(work: (db: pg.PoolClient) => Promise<{ result: T; changed: boolean }>): Promise<T> {
    let count = 0;
    const result = await this.together(async (db) => {
      const done = await work(db);
      if (done.changed) {
        const { rows } = await db.query(
          `insert into reader_state values ('changes', '1')
           on conflict (key) do update set value = (reader_state.value::bigint + 1)::text returning value`,
        );
        count = Number(rows[0].value);
      }
      return done.result;
    });
    // If someone else's change came in between, leave the gap: it makes us read everything again.
    if (count === this.known + 1) this.known = count;
    return result;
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
    return this.changing(async (db) => {
      const { rows } = await db.query(
        `insert into ships (public_id, ledger_id, wallet, amount, departed_at, home_at, last_checked, captain_id)
         select p, l, w, a, d, h, $7, (select captain_id from wallets where address = w) from
           unnest($1::text[], $2::text[], $3::text[], $4::numeric[], $5::bigint[], $6::bigint[]) as t(p, l, w, a, d, h)
         on conflict (ledger_id) do update set last_checked = excluded.last_checked, collected_at = null
         returning id, (xmax = 0) as is_new`,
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
      const fresh = rows.filter((r) => r.is_new).map((r) => r.id);
      const added = fresh.length ? await db.query(`${SELECT} where s.id = any($1)`, [fresh]) : { rows: [] };
      return { result: added.rows, changed: fresh.length > 0 };
    });
  }

  /**
   * After a complete walk of the ledger, a ship the walk did not meet is no longer there.
   * A stake cannot be collected before it unlocks, so only ships already home can be marked.
   */
  async markCollected(walkStartedAt: number): Promise<string[]> {
    return this.changing(async (db) => {
      const { rows } = await db.query(
        `update ships set collected_at = $1
         where collected_at is null and last_checked < $1 and home_at <= $1 returning public_id`,
        [walkStartedAt],
      );
      return { result: rows.map((r) => r.public_id), changed: rows.length > 0 };
    });
  }

  /** Every ship still on the ledger, and from here on `changedElsewhere` is measured against this reading. */
  async onLedger(): Promise<ShipRow[]> {
    // Counted first: a change made while the ships are being read then shows up as one we have not seen.
    const count = await this.changes();
    const { rows } = await this.pool.query(`${SELECT} where s.collected_at is null`);
    this.known = count;
    return rows;
  }

  async find(id: string): Promise<ShipRow | null> {
    const { rows } = await this.pool.query(`${SELECT} where s.public_id = $1`, [id]);
    return rows[0] ?? null;
  }

  async leftSince(since: number): Promise<number> {
    const { rows } = await this.pool.query('select count(*) as n from ships where departed_at > $1', [since]);
    return rows[0].n;
  }

  // ---- captains ----

  /**
   * Finds or makes the captain for a Pi sign-in. Pi gives a person a new uid if they ever revoke
   * the app, so someone who proves the same wallet under the same name is the same captain.
   */
  async captainFor(uid: string, username: string, addresses: string[]): Promise<CaptainRow> {
    const known = await this.pool.query('update captains set username = $2 where pi_uid = $1 returning *', [uid, username]);
    if (known.rows[0]) return known.rows[0];
    const returning = await this.pool.query(
      `update captains set pi_uid = $1 where id = (
         select c.id from captains c join wallets w on w.captain_id = c.id
         where c.username = $2 and w.address = any($3) limit 1) returning *`,
      [uid, username, addresses],
    );
    if (returning.rows[0]) return returning.rows[0];
    const { rows } = await this.pool.query(
      `insert into captains (pi_uid, username) values ($1, $2)
       on conflict (pi_uid) do update set username = excluded.username returning *`,
      [uid, username],
    );
    return rows[0];
  }

  async captain(id: number): Promise<CaptainRow | null> {
    return (await this.pool.query('select * from captains where id = $1', [id])).rows[0] ?? null;
  }

  async setShowName(id: number, show: boolean) {
    await this.changing(async (db) => {
      await db.query('update captains set show_name = $2 where id = $1', [id, show]);
      return { result: null, changed: true };
    });
  }

  /** After `gap` seconds away it is a new visit, and the last one becomes the one to compare with. */
  async looked(id: number, now: number, gap: number) {
    await this.pool.query(
      'update captains set seen_before = case when seen_at < $2::bigint - $3::bigint then seen_at else seen_before end, seen_at = $2 where id = $1',
      [id, now, gap],
    );
  }

  async walletsOf(captainId: number): Promise<WalletRow[]> {
    return (await this.pool.query('select address, history_at from wallets where captain_id = $1 order by address', [captainId])).rows;
  }

  async setHistoryRead(address: string, at: number) {
    await this.pool.query('update wallets set history_at = $2 where address = $1', [address, at]);
  }

  /**
   * Gives a wallet's ships to the captain who proved it is theirs. Every ship gets a new public id,
   * so nothing already shown about it, such as its exact amount, can be tied to the captain.
   * Returns the ids that no longer exist.
   */
  async claimWallet(captainId: number, address: string, provenBy: string): Promise<string[]> {
    return this.swapIds(async (db) => {
      await db.query(
        `insert into wallets (address, captain_id, proven_by) values ($1, $2, $3)
         on conflict (address) do update set captain_id = excluded.captain_id, proven_by = excluded.proven_by, proven_at = excluded.proven_at`,
        [address, captainId, provenBy],
      );
      // Another captain's flag comes down and stays theirs, put away.
      await db.query(
        'update flags f set ship_id = null from ships s where s.id = f.ship_id and s.wallet = $1 and f.captain_id <> $2',
        [address, captainId],
      );
      // The same for where they said it belonged.
      await db.query(
        `update dockings d set ended_at = extract(epoch from now()) from ships s
         where s.id = d.ship_id and s.wallet = $1 and d.captain_id <> $2 and d.ended_at is null`,
        [address, captainId],
      );
      return { where: 'wallet = $1 and captain_id is distinct from $2', values: [address, captainId], captainId };
    });
  }

  /** Forgets a captain completely. Their ships go back to having no captain, under new ids again. */
  async forgetCaptain(captainId: number): Promise<string[]> {
    const old = await this.swapIds(async (db) => {
      // That someone docked first stays true. Who, and with which ship, does not stay.
      await db.query('update dockings set ship_id = null, ended_at = coalesce(ended_at, extract(epoch from now())) where captain_id = $1', [captainId]);
      await db.query('update notes set captain_id = null where captain_id = $1', [captainId]);
      return { where: 'captain_id = $1', values: [captainId], captainId: null };
    });
    // The receipt stays, so that a payment can never be used twice, but nothing that leads to a person.
    await this.pool.query('update purchases set txid = null where captain_id = $1', [captainId]);
    await this.pool.query('delete from captains where id = $1', [captainId]);
    return old;
  }

  private async swapIds(
    plan: (db: pg.PoolClient) => Promise<{ where: string; values: unknown[]; captainId: number | null }>,
  ): Promise<string[]> {
    return this.changing(async (db) => {
      const { where, values, captainId } = await plan(db);
      const { rows } = await db.query(`select id, public_id from ships where ${where} for update`, values);
      await db.query(`update ships set captain_id = $1, public_id = ${NEW_ID} where id = any($2)`, [captainId, rows.map((r) => r.id)]);
      return { result: rows.map((r) => r.public_id), changed: rows.length > 0 };
    });
  }

  async shipsOfWallet(address: string): Promise<ShipRow[]> {
    return (await this.pool.query(`${SELECT} where s.wallet = $1`, [address])).rows;
  }

  async shipsOfCaptain(captainId: number): Promise<ShipRow[]> {
    return (await this.pool.query(`${SELECT} where s.captain_id = $1 order by s.home_at`, [captainId])).rows;
  }

  /** `onLedger` must be every stake the ledger still holds for this wallet. */
  async markCollectedFor(address: string, onLedger: string[], now: number): Promise<string[]> {
    return this.changing(async (db) => {
      const { rows } = await db.query(
        `update ships set collected_at = $3 where wallet = $1 and collected_at is null and home_at <= $3
         and not (ledger_id = any($2)) returning public_id`,
        [address, onLedger, now],
      );
      return { result: rows.map((r) => r.public_id), changed: rows.length > 0 };
    });
  }

  /** Adds voyages from before we were watching, with the exact moment each was collected. */
  async savePast(voyages: PastVoyage[], now: number): Promise<void> {
    await this.pool.query(
      `insert into ships (public_id, ledger_id, wallet, amount, departed_at, home_at, last_checked, collected_at, captain_id)
       select p, l, w, a, d, h, $8, c, (select captain_id from wallets where address = w) from
         unnest($1::text[], $2::text[], $3::text[], $4::numeric[], $5::bigint[], $6::bigint[], $7::bigint[]) as t(p, l, w, a, d, h, c)
       on conflict (ledger_id) do update set collected_at = excluded.collected_at`,
      [
        voyages.map(publicId),
        voyages.map((v) => v.ledgerId),
        voyages.map((v) => v.wallet),
        voyages.map((v) => v.amount),
        voyages.map((v) => v.departedAt),
        voyages.map((v) => v.homeAt),
        voyages.map((v) => v.collectedAt),
        now,
      ],
    );
  }

  // ---- flags ----

  async captainByUid(uid: string): Promise<CaptainRow | null> {
    return (await this.pool.query('select * from captains where pi_uid = $1', [uid])).rows[0] ?? null;
  }

  async purchase(paymentId: string): Promise<PurchaseRow | null> {
    return (await this.pool.query('select captain_id, amount, status from purchases where payment_id = $1', [paymentId])).rows[0] ?? null;
  }

  async startPurchase({ paymentId, captainId, letter, amount, network }: Sale) {
    await this.pool.query(
      `insert into purchases (payment_id, captain_id, letter, amount, network) values ($1, $2, $3, $4, $5)
       on conflict (payment_id) do nothing`,
      [paymentId, captainId, letter, amount, network],
    );
  }

  async cancelPurchase(paymentId: string) {
    await this.pool.query(`update purchases set status = 'cancelled' where payment_id = $1 and status = 'approved'`, [paymentId]);
  }

  async openPurchases(since: number): Promise<string[]> {
    const { rows } = await this.pool.query(
      `select payment_id from purchases where status = 'approved' and created_at > $1
       and created_at < extract(epoch from now()) - 60 order by created_at desc limit 50`,
      [since],
    );
    return rows.map((r) => r.payment_id);
  }

  /** One payment gives one flag, however often this is called. False if it had already been given. */
  async deliverFlag({ paymentId, captainId, letter, amount, network, txid }: Sale & { txid: string | null }): Promise<boolean> {
    const isNew = await this.changing(async (db) => {
      const { rowCount } = await db.query(
        `insert into purchases (payment_id, captain_id, letter, amount, network, status, txid, paid_at)
         values ($1, $2, $3, $4, $5, 'paid', $6, extract(epoch from now())::bigint)
         on conflict (payment_id) do update set status = 'paid', txid = excluded.txid, paid_at = excluded.paid_at
         where purchases.status <> 'paid'`,
        [paymentId, captainId, letter, amount, network, txid],
      );
      if (rowCount) await db.query('insert into flags (captain_id, payment_id, letter) values ($1, $2, $3)', [captainId, paymentId, letter]);
      return { result: !!rowCount, changed: !!rowCount };
    });
    if (isNew) await this.flyNewFlag(paymentId);
    return isNew;
  }

  /** A new flag goes up on the captain's next ship home that has none yet. */
  async flyNewFlag(paymentId: string) {
    await this.changing(async (db) => {
      const { rowCount } = await db.query(
        `update flags f set ship_id = (
           select s.id from ships s where s.captain_id = f.captain_id and s.collected_at is null
           and s.home_at > extract(epoch from now()) and not exists (select 1 from flags o where o.ship_id = s.id)
           order by s.home_at limit 1)
         where payment_id = $1 and ship_id is null`,
        [paymentId],
      );
      return { result: null, changed: !!rowCount };
    });
  }

  async flagsOf(captainId: number): Promise<{ id: number; letter: Letter; ship: string | null }[]> {
    const { rows } = await this.pool.query(
      `select f.id, f.letter, s.public_id as ship from flags f
       left join ships s on s.id = f.ship_id and s.captain_id = f.captain_id and s.collected_at is null and s.home_at > extract(epoch from now())
       where f.captain_id = $1 order by f.id`,
      [captainId],
    );
    return rows;
  }

  /** Moves a flag to one of the captain's own ships at sea, or puts it away. False if either is not theirs. */
  async flyFlag(captainId: number, flagId: number, shipId: string | null): Promise<boolean> {
    return this.changing(async (db) => {
      const ship = shipId === null ? null : (await db.query(
        `select id from ships where public_id = $1 and captain_id = $2 and collected_at is null and home_at > extract(epoch from now()) for update`,
        [shipId, captainId],
      )).rows[0]?.id;
      if (ship === undefined) return { result: false, changed: false };
      const mine = await db.query('select 1 from flags where id = $1 and captain_id = $2 for update', [flagId, captainId]);
      if (!mine.rowCount) return { result: false, changed: false };
      // One flag to a ship: whatever flew there comes down first.
      if (ship !== null) await db.query('update flags set ship_id = null where ship_id = $1', [ship]);
      await db.query('update flags set ship_id = $2 where id = $1', [flagId, ship]);
      return { result: true, changed: true };
    });
  }

  // ---- islands ----

  /**
   * Docks a ship, or sends it off again when `island` is null. True when done, false if the ship is
   * not theirs or is gone from the ledger, or the time from which it may move.
   */
  async dock(captainId: number, shipId: string, island: string | null, now: number, slip: number, every: number): Promise<boolean | number> {
    return this.changing<boolean | number>(async (db) => {
      const ship = (await db.query('select id from ships where public_id = $1 and captain_id = $2 and collected_at is null for update', [shipId, captainId])).rows[0];
      if (!ship) return { result: false, changed: false };
      const last = (await db.query('select id, island, docked_at, ended_at from dockings where ship_id = $1 and captain_id = $2 order by id desc limit 1', [ship.id, captainId])).rows[0];
      const same = last?.island === island;
      if (same && last.ended_at === null) return { result: true, changed: false };

      const justNow = last && now - last.docked_at < slip;
      if (island !== null && !same && last && !justNow && now < last.docked_at + every) return { result: last.docked_at + every, changed: false };

      if (same) await db.query('update dockings set ended_at = null where id = $1', [last.id]);
      else {
        // A slip leaves no trace. Anything older is history.
        if (justNow) await db.query('delete from dockings where id = $1', [last.id]);
        else if (last) await db.query('update dockings set ended_at = $2 where id = $1 and ended_at is null', [last.id, now]);
        if (island !== null) await db.query('insert into dockings (island, captain_id, ship_id, docked_at) values ($1, $2, $3, $4)', [island, captainId, ship.id, now]);
      }
      return { result: true, changed: true };
    });
  }

  /** Captains, not ships: ten ships of one captain count once. */
  async islandCounts(): Promise<{ island: string; captains: number; first_at: number }[]> {
    const { rows } = await this.pool.query(
      `select island, count(distinct captain_id) filter (where ended_at is null) as captains, min(docked_at) as first_at from dockings group by island`,
    );
    return rows;
  }

  async firstDocking(island: string): Promise<DockingRow | null> {
    return (await this.dockings('select * from dockings where island = $1 order by id limit 1', [island]))[0] ?? null;
  }

  /** Newest first, one for each captain who is docked there now. */
  async lateDockings(island: string, most: number): Promise<DockingRow[]> {
    return this.dockings(
      `select * from (select distinct on (captain_id) * from dockings where island = $1 and ended_at is null order by captain_id, id desc) t
       order by id desc limit $2`,
      [island, most],
    );
  }

  private async dockings(which: string, values: unknown[]): Promise<DockingRow[]> {
    const { rows } = await this.pool.query(
      `select d.docked_at, d.captain_id, case when c.show_name then c.username end as captain, s.public_id
       from (${which}) d left join captains c on c.id = d.captain_id
       left join ships s on s.id = d.ship_id and s.captain_id = d.captain_id order by d.id desc`,
      values,
    );
    const ships = (await this.pool.query(`${SELECT} where s.public_id = any($1)`, [rows.map((r) => r.public_id)])).rows as ShipRow[];
    return rows.map(({ public_id, ...d }) => ({ ...d, ship: ships.find((s) => s.public_id === public_id) ?? null }));
  }

  /** Islands where this captain was the very first, and islands they have looked at. */
  async islandRecord(captainId: number): Promise<{ first: string[]; visited: string[] }> {
    const first = await this.pool.query(
      'select island from (select distinct on (island) island, captain_id from dockings order by island, id) t where captain_id = $1 order by island',
      [captainId],
    );
    const visited = await this.pool.query('select island from visits where captain_id = $1 order by island', [captainId]);
    return { first: first.rows.map((r) => r.island), visited: visited.rows.map((r) => r.island) };
  }

  /** For each island where this captain was already docked at `since`: how many captains then, now, and new to it. */
  async islandNews(captainId: number, since: number): Promise<{ island: string; before: number; captains: number; more: number }[]> {
    const { rows } = await this.pool.query(
      `select island, count(*) filter (where there) as before, count(*) filter (where here) as captains,
         count(*) filter (where here and not there) as more
       from (select island, captain_id, bool_or(ended_at is null) as here,
               bool_or(docked_at <= $2 and (ended_at is null or ended_at > $2)) as there
             from dockings where captain_id is not null group by island, captain_id) t
       where island in (select island from dockings where captain_id = $1 and ended_at is null and docked_at <= $2)
       group by island`,
      [captainId, since],
    );
    return rows;
  }

  async visit(captainId: number, island: string) {
    await this.pool.query('insert into visits values ($1, $2) on conflict do nothing', [captainId, island]);
  }

  async addNote(captainId: number, about: string, words: string, mostADay: number): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `insert into notes (captain_id, about, words) select $1, $2, $3
       where (select count(*) from notes where captain_id = $1 and created_at > extract(epoch from now()) - 86400) < $4`,
      [captainId, about, words, mostADay],
    );
    return !!rowCount;
  }

  // ---- sessions: only a hash is stored, so a leaked table cannot sign anyone in ----

  async startSession(captainId: number, tokenHash: string, expiresAt: number) {
    await this.pool.query('delete from sessions where expires_at < extract(epoch from now())');
    await this.pool.query('insert into sessions values ($1, $2, $3)', [tokenHash, captainId, expiresAt]);
  }

  async sessionCaptain(tokenHash: string): Promise<number | null> {
    const { rows } = await this.pool.query(
      'select captain_id from sessions where token_hash = $1 and expires_at > extract(epoch from now())',
      [tokenHash],
    );
    return rows[0]?.captain_id ?? null;
  }

  async endSession(tokenHash: string) {
    await this.pool.query('delete from sessions where token_hash = $1', [tokenHash]);
  }

  close() {
    return this.pool.end();
  }
}

import type { Letter } from './flags.ts';

// Everything the server is allowed to say about a ship. There is no wallet and no ledger id here.
export interface SeaShip {
  id: string;
  x: number;
  /** index into SHIP_CLASSES */
  c: number;
  /** compressed size, see sizeOf */
  s: number;
  /** home time, epoch seconds */
  h: number;
  ghost?: 1;
  /** the letter of the flag its captain flies */
  f?: Letter;
  /** Someone has proved this ship is theirs, so its amount and exact dates are private. */
  claimed?: 1;
}

export interface ShipDetail extends SeaShip {
  /** Text, because the ledger has 7 decimal places. Null once claimed. */
  amount: string | null;
  /** For a claimed ship only the month is true. The same goes for `h`. */
  departedAt: number;
  /** The captain's username, if they chose to show it. */
  captain?: string;
  /** The captain's choice, never a fact: the ledger does not say which app a stake backed. */
  island?: string;
  status: 'at-sea' | 'home' | 'collected';
}

export interface Stats {
  shipsAtSea: number;
  piAtSea: number;
  leftToday: number;
  homeToday: number;
  inHarbour: number;
  /** false until the first full read of the ledger is done */
  ready: boolean;
  /** when the ledger was last read successfully, epoch seconds */
  readAt: number;
}

/**
 * A ship that has just come home. No amount and no ship id: in public the harbour is totals only,
 * because a list of finished stakes that nobody has collected yet would help scammers.
 */
export interface Homecoming {
  key: string;
  c: number;
  s: number;
  ghost?: 1;
  at: number;
  /** seconds at sea */
  voyage: number;
}

export interface LiveSnapshot {
  now: number;
  stats: Stats;
  /** newest first */
  recent: ShipDetail[];
  /** newest first */
  home: Homecoming[];
}

export interface ShipPage {
  ships: ShipDetail[];
  next: string | null;
}

/** A ship as its own captain sees it: exact. */
export interface OwnShip extends SeaShip {
  amount: string;
  departedAt: number;
  status: 'at-sea' | 'home' | 'collected';
  /** epoch seconds, or null if not collected */
  collectedAt: number | null;
  island?: string;
  /** it cannot move to another island before this */
  stuckUntil?: number;
}

export interface Me {
  username: string;
  showName: boolean;
  /** shortened, such as GABC...WXYZ */
  wallets: string[];
  /** Why there are no wallets, if Pi would not give us any. */
  walletAccess: 'granted' | 'no-permission' | 'app-not-approved' | 'none-found';
  ships: OwnShip[];
  /** false while older voyages are still being read from the ledger */
  historyRead: boolean;
  flags: OwnFlag[];
  /** islands where they were the first to dock, and islands they have looked at */
  islands: { first: string[]; visited: string[] };
  /** What changed while they were away. Null on a first visit. */
  away: Away | null;
  /** Null when this server cannot take payments. */
  shop: { price: number; testPi: boolean } | null;
}

export interface Away {
  /** when they last looked at their ships, before this visit */
  since: number;
  /** islands their ships were already at, where other captains have docked since */
  islands: { id: string; more: number; /** index into STAGES, only if it grew */ stage?: number }[];
}

export interface OwnFlag {
  id: number;
  letter: Letter;
  /** the ship it flies from, or null while it is put away */
  ship: string | null;
}

export interface IslandCount {
  id: string;
  /** captains with a real ship docked there now. Never an amount of Pi. */
  captains: number;
  /** when the first captain ever docked */
  firstAt: number | null;
}
/** One captain's ship at an island. Without a name, the captain prefers not to be named. */
export interface Docked {
  at: number;
  captain?: string;
  /** that captain has since left Navo */
  gone?: 1;
  ship?: ShipDetail;
}
export interface IslandRecord extends IslandCount {
  first: Docked | null;
  /** newest first, one for each captain */
  lately: Docked[];
}

/** Where a payment has got to. */
export type Settled = 'paid' | 'waiting' | 'cancelled';

export interface SignedIn {
  session: string;
  me: Me;
}

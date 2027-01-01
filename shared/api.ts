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
  /** Null when this server cannot take payments. */
  shop: { price: number; testPi: boolean } | null;
}

export interface OwnFlag {
  id: number;
  letter: Letter;
  /** the ship it flies from, or null while it is put away */
  ship: string | null;
}

/** Where a payment has got to. */
export type Settled = 'paid' | 'waiting' | 'cancelled';

export interface SignedIn {
  session: string;
  me: Me;
}

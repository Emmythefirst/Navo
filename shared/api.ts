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
}

export interface ShipDetail extends SeaShip {
  /** Text, because the ledger has 7 decimal places. */
  amount: string;
  departedAt: number;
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

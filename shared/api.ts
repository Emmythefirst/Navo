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

export interface LiveSnapshot {
  now: number;
  stats: Stats;
  /** newest first */
  recent: ShipDetail[];
}

export interface ShipPage {
  ships: ShipDetail[];
  next: string | null;
}

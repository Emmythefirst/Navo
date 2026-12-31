// The map of the sea, shared by server and app.
//
// Distance from the harbour is time: the nearer a ship is, the sooner it is home.
// y = 0 is the harbour wall and y grows out to sea. Each stretch of water is as tall as the
// number of ships usually in it, so the sea is evenly busy (counts from the ledger walk of
// 31 December 2026).
export const DAY = 86_400;
export const YEAR = 365.25 * DAY;

export const WORLD_W = 4000;
export const TILE = 800;

// [seconds until home, y]
const MARKS: [number, number][] = [
  [0, 0],
  [DAY, 700],
  [7 * DAY, 2700],
  [30 * DAY, 7000],
  [90 * DAY, 12500],
  [180 * DAY, 16000],
  [365 * DAY, 22500],
  [3 * YEAR, 26000],
  [10 * YEAR, 27500],
  [100 * YEAR, 28300],
];
// Beyond 100 years the numbers stop meaning anything, so those ships share the last water.
const FAR_EDGE = 28_700;
export const WORLD_H = 28_900;

export const SCALE_MARKS = [
  { y: 0, label: 'Home' },
  { y: 700, label: '1 day' },
  { y: 2700, label: '7 days' },
  { y: 7000, label: '30 days' },
  { y: 12500, label: '90 days' },
  { y: 16000, label: '6 months' },
  { y: 22500, label: '1 year' },
  { y: 26000, label: '3 years' },
  { y: 27500, label: '10 years' },
  { y: 28300, label: '100 years' },
];

export function secondsToY(seconds: number): number {
  if (seconds <= 0) return 0;
  for (let i = 1; i < MARKS.length; i += 1) {
    const [t1, y1] = MARKS[i]!;
    if (seconds <= t1) {
      const [t0, y0] = MARKS[i - 1]!;
      return y0 + ((seconds - t0) / (t1 - t0)) * (y1 - y0);
    }
  }
  const beyond = Math.log10(seconds / (100 * YEAR)) / 4; // 100 years to a million years
  return 28_300 + Math.min(1, beyond) * (FAR_EDGE - 28_300);
}

export const SHIP_CLASSES = ['Skiff', 'Sloop', 'Brig', 'Galleon', 'Flagship', 'Whale'] as const;
export type ShipClass = (typeof SHIP_CLASSES)[number];

/** 0 to 5, an index into SHIP_CLASSES. */
export function classOf(pi: number): number {
  if (pi < 10) return 0;
  if (pi < 100) return 1;
  if (pi < 1000) return 2;
  if (pi < 10_000) return 3;
  if (pi < 100_000) return 4;
  return 5;
}

/** Compressed size, 0 to 70: ten times log10 of the stake. The largest stake is 7,000,000 Pi. */
export const sizeOf = (pi: number) => Math.round(10 * Math.log10(Math.min(1e7, Math.max(1, pi))));

/** Locked for more than ten years from the day it left: a ghost ship. Never give it a countdown. */
export const isGhost = (departedAt: number, homeAt: number) => homeAt - departedAt > 10 * YEAR;

/** The reverse of secondsToY, for saying how far from home a place on the sea is. */
export function yToSeconds(y: number): number {
  if (y <= 0) return 0;
  for (let i = 1; i < MARKS.length; i += 1) {
    const [t1, y1] = MARKS[i]!;
    if (y <= y1) {
      const [t0, y0] = MARKS[i - 1]!;
      return t0 + ((y - y0) / (y1 - y0)) * (t1 - t0);
    }
  }
  return 100 * YEAR + 1;
}

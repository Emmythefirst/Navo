import type { Letter } from '../../shared/flags.ts';

// Drawn from the International Code of Signals, in a 36 by 36 square with the pole on the left.
const W = '#fdfeff';
const R = '#e4432f';
const B = '#1f55b5';
const Y = '#ffd23d';
const K = '#0a2140';

const box = (x: number, y: number, w: number, h: number, c: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
const all = (c: string) => box(0, 0, 36, 36, c);
const shape = (d: string, c: string) => `<path d="${d}" fill="${c}"/>`;
const rows = (...c: string[]) => c.map((v, i) => box(0, (i * 36) / c.length, 36, 36 / c.length + 0.2, v)).join('');
const columns = (...c: string[]) => c.map((v, i) => box((i * 36) / c.length, 0, 36 / c.length + 0.2, 36, v)).join('');
const quarters = (a: string, b: string, c: string, d: string) => box(0, 0, 18, 18, a) + box(18, 0, 18, 18, b) + box(0, 18, 18, 18, c) + box(18, 18, 18, 18, d);
const diagonals = (c: string) => `<path d="M0 0L36 36M36 0L0 36" stroke="${c}" stroke-width="8"/>`;

const FLAGS: Record<Letter, string> = {
  A: box(0, 0, 18, 36, W) + shape('M18 0H36L26 18L36 36H18z', B),
  B: shape('M0 0H36L26 18L36 36H0z', R),
  C: rows(B, W, R, W, B),
  D: rows(Y, B, B, Y),
  E: rows(B, R),
  F: all(W) + shape('M18 0L36 18L18 36L0 18z', R),
  G: columns(Y, B, Y, B, Y, B),
  H: columns(W, R),
  I: all(Y) + `<circle cx="18" cy="18" r="9" fill="${K}"/>`,
  J: rows(B, W, B),
  K: columns(Y, B),
  L: quarters(Y, K, K, Y),
  M: all(B) + diagonals(W),
  N: all(W) + [0, 1, 2, 3].flatMap((y) => [0, 1, 2, 3].filter((x) => (x + y) % 2 === 0).map((x) => box(x * 9, y * 9, 9, 9, B))).join(''),
  O: all(Y) + shape('M0 0H36V36z', R),
  P: all(B) + box(12, 12, 12, 12, W),
  Q: all(Y),
  R: all(R) + box(14.5, 0, 7, 36, Y) + box(0, 14.5, 36, 7, Y),
  S: all(W) + box(12, 12, 12, 12, B),
  T: columns(R, W, B),
  U: quarters(R, W, W, R),
  V: all(W) + diagonals(R),
  W: all(B) + box(6.5, 6.5, 23, 23, W) + box(13, 13, 10, 10, R),
  X: all(W) + box(14, 0, 8, 36, B) + box(0, 14, 36, 8, B),
  Y: all(Y) + [1, 3, 5, 7, 9].map((i) => shape(`M${i * 7.2} 0h7.2L0 ${(i + 1) * 7.2}v-7.2z`, R)).join(''),
  Z: shape('M0 0H36L18 18z', Y) + shape('M36 0V36L18 18z', B) + shape('M36 36H0L18 18z', R) + shape('M0 36V0L18 18z', K),
};
// A pale edge, or the blue ones vanish against the sea.
const edge = (letter: Letter) =>
  `<path d="M0 0H36${letter === 'A' || letter === 'B' ? 'L26 18' : ''}L36 36H0z" transform="translate(3 2)" stroke="${W}" stroke-width="3" stroke-linejoin="round" fill="none"/>`;
const cloth = (letter: Letter) => `${edge(letter)}<svg x="3" y="2" width="36" height="36" viewBox="0 0 36 36">${FLAGS[letter]}</svg>`;

/** A flag on its own, for choosing. */
export const flagSvg = (letter: Letter) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" width="72" height="72">${FLAGS[letter]}</svg>`;

/** A flag on its short pole. The foot of the pole goes on top of a mast. */
export const POLE = { w: 41, h: 46 };
export const poleSvg = (letter: Letter) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${POLE.w} ${POLE.h}" width="${POLE.w}" height="${POLE.h}">${cloth(letter)}<rect x="0.800" width="2.600" height="${POLE.h}" rx="1.300" fill="${K}"/></svg>`;
export const poleInner = (letter: Letter) => poleSvg(letter).replace(/^<svg[^>]*>|<\/svg>$/g, '');

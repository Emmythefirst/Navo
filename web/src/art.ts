import type { Letter } from '../../shared/flags.ts';
import { POLE, poleInner } from './flags.ts';

// Navo's own ship drawings: flat shapes in the colours of signal flags.
export interface Art {
  w: number;
  h: number;
  /** where the water meets the hull, as a share of the height */
  waterline: number;
  svg: string;
}

const LIVE = {
  sail: '#fdfeff', shade: '#cbdcee', mast: '#0a2140', ink: '#0a2140',
  red: '#e4432f', wine: '#97202f', mint: '#8fe3cb', white: '#fdfeff', foam: '#e3f1ff', skin: '#0d2a55', belly: '#7fa3cf',
};
const GHOST: typeof LIVE = {
  sail: '#dbeaf4', shade: '#a9c3d6', mast: '#8fabc0', ink: '#7391a8',
  red: '#8fabc0', wine: '#7f9db3', mint: '#8fabc0', white: '#c6d9e6', foam: '#a9c3d6', skin: '#7391a8', belly: '#a9c3d6',
};

type Draw = (p: typeof LIVE) => string;
const fill = (d: string, c: string) => `<path d="${d}" fill="${c}"/>`;
const line = (d: string, c: string, w = 2) =>
  `<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
const foam = (x0: number, x1: number, y: number, c: string) => {
  const step = (x1 - x0) / 5;
  let d = `M${x0} ${y}`;
  for (let i = 0; i < 5; i += 1) d += ` q${step / 2} ${i % 2 ? 5 : -4} ${step} 0`;
  return line(d, c, 3);
};
/** A square sail filled by wind blowing towards the bow, on the right. */
const square = (x: number, y: number, w: number, h: number, p: typeof LIVE) =>
  fill(`M${x} ${y} h${w} q${w * 0.32} ${h / 2} 0 ${h} h${-w} q${w * 0.26} ${-h / 2} 0 ${-h}z`, p.sail) +
  fill(`M${x} ${y} h${w * 0.3} q${w * 0.28} ${h / 2} 0 ${h} h${-w * 0.3} q${w * 0.26} ${-h / 2} 0 ${-h}z`, p.shade);

const skiff: Draw = (p) =>
  line('M36 48 L46 6', p.mast, 2.5) +
  fill('M46 5 L72 42 L36 45z', p.sail) + fill('M46 5 L50 44 L36 45z', p.shade) +
  fill('M2 42 Q42 58 86 38 L76 54 Q44 64 14 55z', p.red) +
  fill('M6 46.5 Q42 60 82 43.5 L79 48.5 Q44 63 10 51z', p.white) +
  foam(10, 80, 57, p.foam);

const sloop: Draw = (p) =>
  line('M50 72 V6', p.mast, 3) +
  fill('M47 10 Q30 40 14 64 L47 66z', p.sail) + fill('M47 10 Q40 42 36 65.4 L47 66z', p.shade) +
  fill('M54 14 Q80 40 90 64 L54 66z', p.sail) + fill('M54 14 Q60 42 62 65.7 L54 66z', p.shade) +
  fill('M6 70 H98 Q92 88 78 90 H22 Q10 86 6 70z', p.mint) + fill('M7 74 H96.500 L94.500 78 H9z', p.ink) +
  foam(12, 92, 88, p.foam);

const brig: Draw = (p) =>
  line('M104 84 L128 70', p.mast, 3) + line('M42 86 V8 M82 86 V4', p.mast, 3.5) +
  fill('M88 22 L124 70 L94 76z', p.shade) +
  square(27, 14, 26, 22, p) + square(23, 40, 34, 30, p) + square(67, 10, 27, 23, p) + square(62, 37, 36, 32, p) +
  fill('M8 76 L26 82 H106 L118 78 Q112 104 96 106 H28 Q12 102 8 76z', p.white) +
  fill('M10.500 85 H115.500 L114 91 H12z', p.ink) +
  fill('M15 97 H109 Q104 105 96 106 H28 Q19 104 15 97z', p.red) +
  foam(16, 110, 104, p.foam);

const galleon: Draw = (p) =>
  line('M132 102 L162 84', p.mast, 3.500) + line('M38 96 V24 M76 100 V6 M114 100 V16', p.mast, 4) +
  fill('M120 32 L158 85 L124 92z', p.shade) +
  fill('M34 34 Q22 60 14 78 L36 80z', p.sail) +
  square(59, 12, 30, 24, p) + square(54, 40, 40, 40, p) + square(99, 22, 27, 22, p) + square(94, 48, 36, 34, p) +
  fill('M76 6 L58 10 L76 15z', p.red) +
  fill('M4 70 H40 L46 90 H120 L128 84 H146 Q140 122 120 126 H36 Q12 122 4 70z', p.red) +
  fill('M6.500 80 H43 L45 86 H8z M11 104 H143 L141 110 H13z', p.white) +
  [54, 72, 90, 108].map((x) => `<rect x="${x}" y="95" width="7" height="6" fill="${p.ink}"/>`).join('') +
  foam(18, 136, 124, p.foam);

const flagship: Draw = (p) =>
  line('M168 124 L206 100', p.mast, 4) + line('M46 116 V22 M98 120 V4 M148 120 V14', p.mast, 5) +
  fill('M156 34 L202 101 L160 110z', p.shade) +
  square(34, 30, 24, 22, p) + square(29, 56, 34, 36, p) +
  square(81, 10, 32, 22, p) + square(75, 36, 44, 27, p) + square(70, 67, 54, 36, p) +
  square(132, 20, 30, 21, p) + square(127, 45, 40, 26, p) + square(123, 75, 47, 31, p) +
  fill('M98 3 L72 9 L98 15z M46 21 L28 26 L46 31z M148 13 L128 18 L148 23z', p.red) +
  fill('M4 84 H48 L54 108 H156 L164 100 H186 Q180 148 156 154 H46 Q14 150 4 84z', p.wine) +
  fill('M6.500 96 H51 L53 103 H8.500z M13 126 H179.500 L177 133 H16z', p.white) +
  [62, 82, 102, 122, 142].map((x) => `<rect x="${x}" y="114" width="9" height="7" fill="${p.white}"/>`).join('') +
  [18, 32].map((x) => `<rect x="${x}" y="108" width="8" height="8" fill="${p.white}"/>`).join('') +
  foam(22, 174, 152, p.foam);

const whale: Draw = (p) =>
  line('M150 34 Q148 14 134 10 M150 34 Q152 12 168 9 M150 34 V8', p.foam, 5) +
  fill('M30 82 Q22 58 2 52 Q14 40 32 50 Q36 34 54 30 Q56 54 44 82z', p.skin) +
  fill('M34 98 Q50 44 128 38 Q198 36 214 82 Q216 92 208 98z', p.skin) +
  fill('M120 98 Q168 92 213 80 Q216 92 208 98z', p.belly) +
  line('M136 95 Q172 90 208 84', p.skin, 1.500) +
  `<circle cx="180" cy="70" r="3.500" fill="${p.white}"/>` +
  foam(16, 218, 98, p.foam);

const SHEETS: [number, number, number, Draw][] = [
  [88, 64, 57, skiff],
  [104, 94, 88, sloop],
  [132, 110, 104, brig],
  [166, 130, 124, galleon],
  [210, 158, 152, flagship],
  [222, 104, 98, whale],
];

const make = (palette: typeof LIVE) =>
  SHEETS.map(([w, h, water, draw]): Art => ({
    w,
    h,
    waterline: water / h,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${draw(palette)}</svg>`,
  }));

/** A whale seen through the water. */
export const WHALE_BELOW: Art = {
  w: 222,
  h: 70,
  waterline: 0.5,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 222 70" width="222" height="70"><path d="M36 35 Q24 30 6 10 Q34 12 48 28 Q90 4 150 8 Q206 14 216 35 Q206 56 150 62 Q90 66 48 42 Q34 58 6 60 Q24 40 36 35z" fill="#061737"/></svg>`,
};

export const SHIPS = make(LIVE);
export const GHOSTS = make(GHOST);
/** Where a flag's pole stands on each ship, and how tall pole and flag are, as drawn. */
export const MASTS = [
  { x: 46, y: 8, h: 34 },
  { x: 50, y: 8, h: 38 },
  { x: 82, y: 6, h: 42 },
  { x: 76, y: 8, h: 50 },
  { x: 98, y: 6, h: 60 },
  { x: 104, y: 44, h: 72 },
];
export function artFor(c: number, ghost?: number, flag?: Letter): Art {
  const art = (ghost ? GHOSTS : SHIPS)[c]!;
  if (!flag) return art;
  const { x, y, h } = MASTS[c]!;
  const above = Math.max(0, h - y);
  const inner = art.svg.replace(/^<svg[^>]*>|<\/svg>$/g, '');
  const size = h / POLE.h;
  return {
    w: art.w,
    h: art.h + above,
    waterline: (art.waterline * art.h + above) / (art.h + above),
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${-above} ${art.w} ${art.h + above}" width="${art.w}" height="${art.h + above}">${inner}<g transform="translate(${x - 2 * size} ${y - h}) scale(${size})">${poleInner(flag)}</g></svg>`,
  };
}
export const dataUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

// ---- the harbour ----

const SKY = '#bcd4f2';
const GRASS = '#93d2b9';
const PATH = '#e6eef7';
/** Where buildings stand, measured down from the top of the quay wall. */
const GROUND = 158;
export const LAND = GRASS;

const ground = (w: number, top: number, h: number) =>
  `<rect y="${top + 26}" width="${w}" height="${h - top - 26}" fill="${GRASS}"/>` +
  `<rect y="${top + 26}" width="${w}" height="50" fill="#ccd6e2"/><rect y="${top + 26}" width="${w}" height="9" fill="#f6faff"/>` +
  `<rect y="${top + 35}" width="${w}" height="13" fill="#8d9db4"/><rect y="${top + GROUND - 3}" width="${w}" height="15" fill="${PATH}"/>`;
const tree = (x: number, base: number, size: number) =>
  `<rect x="${x - 2}" y="${base - size}" width="4" height="${size}" fill="#6b4f3d"/>` +
  `<circle cx="${x}" cy="${base - size * 1.1}" r="${size * 0.62}" fill="#2c8a73"/>` +
  `<circle cx="${x - size * 0.2}" cy="${base - size * 1.25}" r="${size * 0.34}" fill="#3fa58b"/>`;

/** One stretch of harbour, repeated along the shore. The top edge is the quay wall. */
export const HARBOUR: Art = (() => {
  const w = 800;
  const h = 220;
  const house = (x: number, bw: number, bh: number, wall: string, roof: string, door: string) => {
    const y = GROUND - bh;
    let out = `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" fill="${wall}"/>`;
    out += fill(`M${x - 4} ${y} L${x + bw / 2} ${y - 20} L${x + bw + 4} ${y}z`, roof);
    out += `<rect x="${x + bw / 2 - 7}" y="${GROUND - 22}" width="14" height="22" fill="${door}"/>`;
    for (let i = 10; i < bw - 12; i += 20) out += `<rect x="${x + i}" y="${y + 9}" width="9" height="10" fill="${door}"/>`;
    return out;
  };
  const crane = (x: number) =>
    line(`M${x} ${GROUND} V78 M${x} 84 L${x + 58} 66 M${x} 78 L${x + 30} 74 M${x + 54} 67 V98`, '#e4432f', 4);
  const pier = (x: number) => `<rect x="${x}" y="0" width="16" height="34" fill="#8d6b52"/>`;
  return {
    w,
    h,
    waterline: 0,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${ground(w, 0, h)}
${[98, 196, 270, 372, 492, 566, 660].map((x, i) => tree(x, 152, 22 + (i % 3) * 6)).join('')}
${house(24, 66, 40, '#fdfeff', '#2a5fc4', '#0a2140')}${house(104, 88, 54, '#e4432f', '#0a2140', '#fdfeff')}${house(206, 54, 34, SKY, '#e4432f', '#0a2140')}${crane(300)}${house(388, 92, 46, '#2a5fc4', '#0a2140', '#fdfeff')}${house(500, 60, 58, '#fdfeff', '#e4432f', '#0a2140')}${house(576, 72, 36, SKY, '#2a5fc4', '#0a2140')}${crane(678)}${house(742, 46, 44, '#fdfeff', '#0a2140', '#e4432f')}
${[40, 150, 236, 330, 452, 548, 640, 716].map((x, i) => tree(x, 206 + (i % 2) * 8, 16 + (i % 3) * 4)).join('')}
${pier(150)}${pier(350)}${pier(550)}${pier(750)}</svg>`,
  };
})();

/**
 * The middle of the harbour, where each building opens something: a boathouse, the harbour office,
 * a news stand and a lighthouse. Each stands at the x of its place in places.ts.
 */
export const TOWN_ABOVE = 110;
export const TOWN: Art = (() => {
  const w = 604;
  const h = TOWN_ABOVE + 220;
  const b = TOWN_ABOVE + GROUND;
  const ink = LIVE.ink;
  const red = LIVE.red;
  const white = LIVE.white;
  const boathouse = (x: number) =>
    fill(`M${x - 44} ${b} V${b - 46} L${x} ${b - 90} L${x + 44} ${b - 46} V${b}z`, red) +
    line(`M${x - 50} ${b - 41} L${x} ${b - 91} L${x + 50} ${b - 41}`, ink, 7) +
    fill(`M${x - 29} ${b} V${b - 30} Q${x - 29} ${b - 56} ${x} ${b - 56} Q${x + 29} ${b - 56} ${x + 29} ${b - 30} V${b}z`, ink) +
    fill(`M${x - 20} ${b - 20} H${x + 20} Q${x + 15} ${b - 3} ${x} ${b - 2} Q${x - 15} ${b - 3} ${x - 20} ${b - 20}z`, white) +
    fill(`M${x - 18} ${b - 14} H${x + 18} L${x + 16} ${b - 10} H${x - 16}z`, red) +
    line(`M${x} ${b - 21} V${b - 44}`, white, 3);
  const office = (x: number) =>
    `<rect x="${x - 54}" y="${b - 62}" width="108" height="62" fill="${white}"/>` +
    fill(`M${x - 60} ${b - 60} L${x - 46} ${b - 84} H${x + 46} L${x + 60} ${b - 60}z`, '#2a5fc4') +
    `<rect x="${x - 17}" y="${b - 112}" width="34" height="54" fill="${white}"/>` +
    fill(`M${x - 22} ${b - 110} L${x} ${b - 138} L${x + 22} ${b - 110}z`, '#2a5fc4') +
    `<circle cx="${x}" cy="${b - 92}" r="11" fill="${ink}"/>` + line(`M${x} ${b - 92} V${b - 99} M${x} ${b - 92} H${x + 5}`, white, 2.5) +
    [-44, -26, 14, 32].map((d) => `<rect x="${x + d}" y="${b - 48}" width="12" height="16" fill="#2a5fc4"/>`).join('') +
    `<path d="M${x - 11} ${b} V${b - 24} a11 11 0 0 1 22 0 V${b}z" fill="${red}"/><rect x="${x - 54}" y="${b - 5}" width="108" height="5" fill="#cbdcee"/>`;
  const stand = (x: number) => {
    let out = `<rect x="${x - 40}" y="${b - 58}" width="80" height="58" fill="${SKY}"/><rect x="${x - 31}" y="${b - 38}" width="62" height="20" fill="${ink}"/>`;
    out += [-26, -10, 6].map((d, i) => `<rect x="${x + d}" y="${b - 34}" width="13" height="16" fill="${i === 1 ? LIVE.mint : white}"/>`).join('');
    out += `<rect x="${x - 36}" y="${b - 18}" width="72" height="5" fill="${white}"/>`;
    for (let i = 0; i < 6; i += 1) {
      const sx = x - 48 + i * 16;
      out += `<path d="M${sx} ${b - 62} h16 v14 a8 8 0 0 1 -16 0z" fill="${i % 2 ? white : red}"/>`;
    }
    out += `<rect x="${x - 48}" y="${b - 68}" width="96" height="8" fill="${ink}"/>` + line(`M${x} ${b - 68} V${b - 112}`, ink, 3);
    return out + fill(`M${x} ${b - 112} h28 l-8 8 l8 8 h-28z`, '#2a5fc4') + fill(`M${x} ${b - 94} h22 v12 h-22z`, white) + fill(`M${x} ${b - 94} h11 v12 h-11z`, red);
  };
  const lighthouse = (x: number) => {
    const at = (t: number) => 15 + 11 * t; // half the width, from top to bottom
    const y = (t: number) => b - 118 + 118 * t;
    const band = (t0: number, t1: number, c: string) =>
      fill(`M${x - at(t0)} ${y(t0)} H${x + at(t0)} L${x + at(t1)} ${y(t1)} H${x - at(t1)}z`, c);
    return band(0, 1, white) + band(0.16, 0.38, red) + band(0.6, 0.82, red) +
      `<rect x="${x - 21}" y="${b - 124}" width="42" height="7" fill="${ink}"/><rect x="${x - 11}" y="${b - 142}" width="22" height="18" fill="#fff6c9"/>` +
      line(`M${x - 11} ${b - 142} V${b - 124} M${x + 11} ${b - 142} V${b - 124} M${x} ${b - 142} V${b - 124}`, ink, 2.5) +
      fill(`M${x - 16} ${b - 141} Q${x} ${b - 160} ${x + 16} ${b - 141}z`, red) +
      `<path d="M${x - 8} ${b} V${b - 15} a8 8 0 0 1 16 0 V${b}z" fill="${ink}"/>`;
  };
  return {
    w,
    h,
    waterline: 0,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${ground(w, TOWN_ABOVE, h)}
${tree(24, b - 8, 26)}${tree(158, b - 8, 30)}${tree(302, b - 8, 26)}${tree(446, b - 8, 30)}${tree(574, b - 8, 24)}
${boathouse(86)}${office(230)}${stand(374)}${lighthouse(518)}</svg>`,
  };
})();

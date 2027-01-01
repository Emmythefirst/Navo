// The islands, drawn like the ships: flat shapes in signal-flag colours. Each has a landmark of its
// own, so an empty beach is already somewhere, and houses that go up as captains dock.
import { stageOf } from '../../shared/islands.ts';

const INK = '#0a2140';
const RED = '#e4432f';
const BLUE = '#2a5fc4';
const WHITE = '#fdfeff';
const MINT = '#8fe3cb';
const YELLOW = '#ffd23d';
const SAND = '#f2d99b';
const WET = '#dcbd78';
const GRASS = '#6fbf9f';
const LEAF = '#2c8a73';
const LIGHT = '#3fa58b';
const ROCK = '#8d9db4';
const PALE = '#ccd6e2';
const WOOD = '#8d6b52';

const fill = (d: string, c: string) => `<path d="${d}" fill="${c}"/>`;
const line = (d: string, c: string, w = 3) => `<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (x: number, y: number, r: number, c: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const box = (x: number, y: number, w: number, h: number, c: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;

/** The picture is this big, and the landmark stands on the grass at GROUND. */
export const ISLAND = { w: 260, h: 190 };
const GROUND = 130;

const palm = (x: number, y: number, h: number, lean = 8) => {
  const tx = x + lean;
  const ty = y - h;
  const frond = (dx: number, dy: number) => `M${tx} ${ty} Q${tx + dx * 0.55} ${ty + dy - 10} ${tx + dx} ${ty + dy}`;
  return line(`M${x} ${y} Q${x + lean * 0.1} ${y - h * 0.6} ${tx} ${ty}`, WOOD, 4) +
    line([frond(-20, 6), frond(20, 6), frond(-15, -6), frond(15, -6), frond(-10, 15), frond(11, 15)].join(' '), LEAF, 5) + dot(tx - 2, ty + 3, 2.5, WOOD) + dot(tx + 3, ty + 4, 2.5, WOOD);
};
const bush = (x: number, y: number, r: number) => dot(x - r * 0.7, y - r * 0.5, r * 0.7, LEAF) + dot(x + r * 0.7, y - r * 0.5, r * 0.7, LEAF) + dot(x, y - r * 0.9, r * 0.85, LIGHT);
const hill = (x: number, w: number, h: number, c = GRASS) => fill(`M${x - w / 2} ${GROUND} Q${x - w * 0.34} ${GROUND - h} ${x} ${GROUND - h} Q${x + w * 0.34} ${GROUND - h} ${x + w / 2} ${GROUND}z`, c);
const star = (x: number, y: number, r: number, c: string) => fill(`M${x} ${y - r} L${x + r * 0.28} ${y - r * 0.28} L${x + r} ${y} L${x + r * 0.28} ${y + r * 0.28} L${x} ${y + r} L${x - r * 0.28} ${y + r * 0.28} L${x - r} ${y} L${x - r * 0.28} ${y - r * 0.28}z`, c);

const LANDMARKS: Record<string, string> = {
  // a bell tent and someone's luggage
  bnpi:
    hill(96, 130, 26) + palm(50, 128, 58, -10) +
    fill(`M82 ${GROUND} Q96 100 124 66 Q152 100 166 ${GROUND}z`, WHITE) + fill(`M124 66 Q134 100 138 ${GROUND} H166 Q152 100 124 66z`, PALE) + fill(`M113 ${GROUND} L124 92 L135 ${GROUND}z`, INK) +
    line('M124 66 V54', INK, 3) + fill('M124 54 h16 l-5 5 l5 5 h-16z', RED) +
    box(174, 114, 22, 16, RED) + box(174, 120, 22, 3, WHITE) + line('M181 114 v-5 h8 v5', INK, 2.5),
  // a campfire to talk around
  'care-for-pi':
    hill(130, 190, 22) + bush(62, 124, 14) + bush(206, 124, 12) +
    fill('M96 30 h60 a14 14 0 0 1 14 14 v14 a14 14 0 0 1 -14 14 h-20 l-10 14 l-4 -14 h-26 a14 14 0 0 1 -14 -14 v-14 a14 14 0 0 1 14 -14z', WHITE) + dot(108, 51, 4, BLUE) + dot(126, 51, 4, BLUE) + dot(144, 51, 4, BLUE) +
    fill('M126 92 Q144 108 138 122 H114 Q108 108 120 104 Q124 100 126 92z', RED) + fill('M126 108 Q134 115 131 122 H121 Q118 115 126 108z', YELLOW) +
    line('M108 127 L144 121 M108 121 L144 127', WOOD, 5) + line('M72 128 H94 M158 128 H180', WOOD, 8),
  // dice, as big as boulders
  'cidi-games':
    hill(130, 200, 24) + palm(206, 128, 50) +
    box(78, 84, 46, 46, WHITE) + box(114, 84, 10, 46, PALE) + dot(89, 96, 4, INK) + dot(105, 96, 4, INK) + dot(97, 107, 4, INK) + dot(89, 118, 4, INK) + dot(105, 118, 4, INK) +
    `<g transform="rotate(-9 146 110)">${box(130, 94, 36, 36, RED)}${box(159, 94, 7, 36, '#b8301f')}${dot(138, 103, 3.5, WHITE)}${dot(151, 121, 3.5, WHITE)}</g>` +
    `<g transform="rotate(8 102 64)">${box(88, 50, 32, 32, BLUE)}${box(113, 50, 7, 32, '#1d468f')}${dot(95, 57, 3.2, WHITE)}${dot(101, 66, 3.2, WHITE)}${dot(107, 75, 3.2, WHITE)}</g>`,
  // a crescent moon, standing in the grass
  'destiny-tarot':
    hill(130, 180, 20) + fill('M148 36 A48 48 0 1 0 172 112 A38 38 0 1 1 148 36z', YELLOW) + star(158, 72, 13, WHITE) + star(192, 48, 8, WHITE) + star(66, 54, 7, WHITE) +
    fill('M62 130 L66 108 L72 104 L78 110 L82 130z M186 130 L190 112 L197 108 L204 130z', ROCK) + bush(216, 128, 9),
  // a sleeping dragon around a small volcano
  'dragon-island-legends':
    fill(`M78 ${GROUND} L112 62 H134 L168 ${GROUND}z`, ROCK) + fill('M108 70 L112 62 H134 L139 72 Q132 84 127 74 Q121 92 116 76z', RED) + dot(120, 48, 7, PALE) + dot(132, 38, 10, PALE) +
    line(`M34 124 Q44 104 62 116 Q84 134 110 116 Q138 98 164 116 Q188 132 202 108 Q208 92 200 80`, LEAF, 17) +
    [[56, 104], [102, 112], [124, 102], [148, 101], [172, 113]].map(([x, y]) => fill(`M${x! - 7} ${y! + 3} L${x} ${y! - 11} L${x! + 7} ${y! + 3}z`, YELLOW)).join('') +
    fill('M190 86 Q188 64 206 62 L232 72 Q236 82 226 84 L206 90z', LEAF) + fill('M198 66 L190 50 L207 61z M206 63 L204 47 L215 63z', YELLOW) + dot(213, 71, 3, INK) + line('M228 76 h1', INK, 2.5),
  // trees with fruit far too big for them
  'fruity-pi':
    hill(130, 196, 26) +
    line(`M78 128 V82 M134 126 V70 M190 128 V90`, WOOD, 6) + dot(78, 74, 24, LEAF) + dot(134, 58, 29, LIGHT) + dot(190, 82, 21, LEAF) +
    dot(68, 80, 9, RED) + dot(86, 66, 9, RED) + dot(122, 52, 11, YELLOW) + dot(146, 66, 11, YELLOW) + dot(140, 40, 9, YELLOW) + dot(182, 78, 8, '#f58a2c') + dot(198, 90, 8, '#f58a2c') +
    dot(108, 122, 8, RED) + dot(164, 123, 9, YELLOW) + line('M108 114 q2 -4 5 -5 M164 114 q2 -4 5 -5', LEAF, 2.5),
  // X marks the spot
  'map-of-pi':
    hill(112, 176, 62) + hill(190, 90, 30, LIGHT) + palm(208, 124, 46) +
    `<path d="M50 122 Q84 108 78 94 Q74 80 104 84 Q134 90 128 104" stroke="${WHITE}" stroke-width="4" stroke-dasharray="8 7" fill="none" stroke-linecap="round"/>` +
    line('M134 104 l16 14 M150 104 l-16 14', RED, 7) +
    line('M112 68 V34', INK, 4) + fill('M112 34 h30 l8 7 l-8 7 h-30z', WHITE) + fill('M112 50 h-26 l-7 6 l7 6 h26z', RED),
  // a hill that is having a nap
  'pet-for-pi':
    fill('M66 90 L70 54 L96 74z M134 74 L160 54 L164 90z', GRASS) + fill('M73 78 L75 64 L86 73z M144 73 L155 64 L157 78z', '#f0a79c') +
    fill(`M50 ${GROUND} Q52 68 115 68 Q178 68 180 ${GROUND}z`, GRASS) + line('M178 128 Q214 130 214 104 Q214 88 202 90', GRASS, 15) +
    line('M84 99 q8 7 16 0 M130 99 q8 7 16 0', INK, 3.5) + fill('M109 105 h12 l-6 7z', '#f0a79c') + line('M115 112 q-6 7 -11 2 M115 112 q6 7 11 2', INK, 2.5) +
    line('M70 106 L52 103 M70 112 L53 114 M160 106 L178 103 M160 112 L177 114', INK, 2),
  // stones balanced with care
  'reputa-score':
    hill(130, 190, 22) + bush(66, 126, 12) + palm(208, 128, 48) +
    `<ellipse cx="128" cy="119" rx="42" ry="14" fill="${ROCK}"/><ellipse cx="124" cy="96" rx="32" ry="12" fill="${PALE}"/><ellipse cx="131" cy="76" rx="25" ry="10" fill="${ROCK}"/><ellipse cx="127" cy="59" rx="18" ry="8" fill="${WHITE}"/><ellipse cx="129" cy="45" rx="11" ry="6.500" fill="${BLUE}"/>` +
    line('M129 38 V20', INK, 3) + fill('M129 20 h18 v12 h-18z', MINT),
  // a slice of something, washed ashore
  'slice-of-pi':
    hill(130, 196, 20) + palm(52, 128, 50, -8) +
    fill('M70 66 A62 62 0 0 0 194 66z', LEAF) + fill('M76 66 A56 56 0 0 0 188 66z', WHITE) + fill('M82 66 A50 50 0 0 0 182 66z', RED) +
    [[102, 78], [122, 76], [142, 76], [162, 78], [112, 93], [132, 92], [152, 93], [132, 107]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="2.500" ry="4" fill="${INK}"/>`).join('') +
    bush(88, 128, 9) + bush(180, 128, 10),
  // a balloon, ready to go
  thepitogo:
    hill(110, 170, 26) + palm(56, 126, 54, -9) + bush(196, 126, 13) +
    dot(146, 48, 34, YELLOW) + fill('M134 16.500 Q116 48 138 80 H154 Q176 48 158 16.500 Q146 12 134 16.500z', RED) + fill('M143 14 Q136 48 143 82 H149 Q156 48 149 14z', WHITE) +
    fill('M128 77 H164 L155 92 H137z', BLUE) + line('M138 92 V106 M154 92 V106', INK, 2) + box(134, 105, 24, 16, WOOD) + line('M134 120 L112 128 M158 120 L176 128', INK, 2),
  // a winners' stand, cut from the rock
  'world-of-pi':
    hill(130, 206, 22) + palm(38, 130, 44, -6) +
    fill(`M62 ${GROUND} L66 92 H106 V70 H152 V102 H194 L198 ${GROUND}z`, ROCK) + box(66, 92, 40, 8, WHITE) + box(106, 70, 46, 8, YELLOW) + box(152, 102, 42, 8, '#f0a79c') +
    line('M129 70 V26', INK, 3.500) + fill('M129 27 h34 l-9 9 l9 9 h-34z', BLUE) + bush(206, 128, 10),
};

// ---- what captains build ----

const WALLS = [WHITE, RED, WHITE, BLUE, MINT, WHITE, YELLOW];
const ROOFS = [RED, INK, BLUE, WHITE, INK, INK, RED];
/** From the middle outwards, so the first house stands by the landing stage. */
const FRONT = [132, 102, 162, 72, 190, 118, 148, 88, 176, 58];
const BEHIND = [146, 92, 176, 118, 66, 196, 132, 80, 160, 106, 184, 54];

const house = (x: number, y: number, i: number, tall: number) => {
  const wall = WALLS[i % 7]!;
  const roof = ROOFS[i % 7]!;
  const w = 20;
  const h = 15 + tall * 11;
  const pane = wall === WHITE || wall === MINT || wall === YELLOW ? BLUE : WHITE;
  let out = box(x - w / 2, y - h, w, h, wall) + fill(`M${x - w / 2 - 3} ${y - h} L${x} ${y - h - 11} L${x + w / 2 + 3} ${y - h}z`, roof) + box(x - 3, y - 9, 6, 9, INK);
  for (let k = 0; k < tall; k += 1) out += box(x - 6.5, y - h + 4 + k * 11, 4.5, 5, pane) + box(x + 2, y - h + 4 + k * 11, 4.5, 5, pane);
  return out;
};
const tower = (x: number, y: number, i: number, floors: number) => {
  const wall = [BLUE, WHITE, INK, RED, WHITE, MINT][i % 6]!;
  const pane = wall === WHITE || wall === MINT ? BLUE : '#fff6c9';
  const h = floors * 9 + 6;
  let out = box(x - 10, y - h, 20, h, wall) + box(x - 12, y - h - 3, 24, 4, INK);
  for (let f = 0; f < floors; f += 1) out += box(x - 7, y - h + 4 + f * 9, 4, 5, pane) + box(x - 1.500, y - h + 4 + f * 9, 4, 5, pane) + box(x + 4, y - h + 4 + f * 9, 3, 5, pane);
  return i % 3 === 0 ? out + line(`M${x} ${y - h} v-10`, INK, 2) + dot(x, y - h - 11, 2.5, RED) : out;
};

/** Everything built so far, back row first. The newest house comes last, so it can be seen going up. */
function built(captains: number): string[] {
  const stage = stageOf(captains);
  const front = Math.min(FRONT.length, captains);
  const behind = stage < 2 ? 0 : Math.min(BEHIND.length, 2 + Math.floor((captains - 11) / (stage === 2 ? 8 : 20)) + (stage > 2 ? 5 : 0));
  const back = Array.from({ length: behind }, (_, i) =>
    stage < 4 ? house(BEHIND[i]!, 130, i + 3, stage === 3 ? 2 + (i % 2) : 1) : tower(BEHIND[i]!, 130, i, (stage === 5 ? 7 : 4) + ((i * 5) % 4)));
  return [...back, ...Array.from({ length: front }, (_, i) => house(FRONT[i]!, 142 + (i % 2) * 3, i, stage >= 3 ? 1 + (i % 2) : 0))];
}

/** `fresh` marks the newest house, which then rises out of the ground. */
export function islandSvg(id: string, captains: number, fresh = false): string {
  const homes = built(captains);
  const last = homes.pop();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ISLAND.w} ${ISLAND.h}" width="${ISLAND.w}" height="${ISLAND.h}">` +
    `<ellipse cx="130" cy="153" rx="126" ry="27" fill="#ffffff" opacity="0.28"/>` +
    fill('M12 150 Q24 128 78 124 H182 Q238 128 248 150 Q232 174 130 175 Q28 174 12 150z', WET) + fill('M14 147 Q26 127 78 123 H182 Q236 127 246 147 Q230 168 130 169 Q30 168 14 147z', SAND) +
    fill('M30 138 Q40 123 84 122 H178 Q222 123 230 138 Q214 152 130 153 Q46 152 30 138z', GRASS) +
    (LANDMARKS[id] ?? '') + homes.join('') + (last ? (fresh ? `<g class="rising">${last}</g>` : last) : '') +
    (captains > 0 ? box(124, 156, 14, 25, WOOD) + line('M124 161 h14 M124 167 h14 M124 173 h14', '#6b4f3d', 1.500) : '') + '</svg>';
}

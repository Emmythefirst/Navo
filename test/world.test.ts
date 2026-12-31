import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packOverview } from '../server/fleet.ts';
import { unpackOverview } from '../shared/overview.ts';
import { DAY, SCALE_MARKS, WORLD_H, YEAR, classOf, isGhost, secondsToY, sizeOf } from '../shared/world.ts';

test('ships that are home sooner are always nearer the harbour', () => {
  let last = -1;
  for (const t of [0, 60, DAY, 8 * DAY, 31 * DAY, 100 * DAY, 200 * DAY, YEAR, 4 * YEAR, 50 * YEAR, 1e3 * YEAR, 4e5 * YEAR]) {
    const y = secondsToY(t);
    assert.ok(y > last || t === 0, `${t} is further out`);
    assert.ok(y <= WORLD_H);
    last = y;
  }
  assert.equal(secondsToY(-5), 0);
});

test('the scale printed on the water matches where ships are drawn', () => {
  const times = [0, DAY, 7 * DAY, 30 * DAY, 90 * DAY, 180 * DAY, 365 * DAY, 3 * YEAR, 10 * YEAR, 100 * YEAR];
  assert.deepEqual(SCALE_MARKS.map((m) => m.y), times.map((t) => Math.round(secondsToY(t))));
});

test('ship classes follow the briefing', () => {
  assert.deepEqual([0.5, 9.99, 10, 99, 100, 1000, 10_000, 99_999, 100_000, 7e6].map(classOf), [0, 0, 1, 1, 2, 3, 4, 4, 5, 5]);
  assert.equal(sizeOf(0.0000001), 0);
  assert.equal(sizeOf(7_000_000), 68);
});

test('only voyages of more than ten years are ghosts', () => {
  assert.equal(isGhost(0, 10 * YEAR), false);
  assert.equal(isGhost(0, 10 * YEAR + 1), true);
});

test('the overview survives packing, including wide gaps', () => {
  const ships = [
    { x: 60, y: 0, c: 0, ghost: false },
    { x: 3940, y: 255, c: 5, ghost: false },
    { x: 1, y: 255, c: 3, ghost: true },
    { x: 2000, y: 28_700, c: 1, ghost: true },
  ];
  const buf = packOverview(ships);
  const out = unpackOverview(new Uint8Array(buf).buffer);
  assert.equal(out.count, 4);
  assert.deepEqual([...out.x], [60, 3940, 1, 2000]);
  assert.deepEqual([...out.y], [0, 255, 255, 28_700]);
  assert.deepEqual([...out.c], [0, 5, 3, 1]);
  assert.deepEqual([...out.ghost], [0, 0, 1, 1]);
});

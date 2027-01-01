// The words on the "Since you were last here" card.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Me, OwnShip } from '../shared/api.ts';
import { newsFor } from '../web/src/since.ts';

const DAY = 86_400;
const NOW = Date.UTC(2027, 0, 10, 12) / 1000;
const ship = (id: string, left: number, home: number, more: Partial<OwnShip> = {}): OwnShip => ({
  id, x: 0, c: 1, s: 15, h: NOW + home * DAY, amount: '50', departedAt: NOW + left * DAY, status: home > 0 ? 'at-sea' : 'home', collectedAt: null, ...more,
});
const words = (away: number | null, ships: OwnShip[], islands: NonNullable<Me['away']>['islands'] = []) =>
  newsFor({ ships, away: away === null ? null : { since: NOW - away * DAY, islands } } as Me, NOW).map((n) => n.words);

test('a first visit, or nothing new, has no card', () => {
  assert.deepEqual(words(null, [ship('a', -30, 41)]), []);
  assert.deepEqual(words(0.2, [ship('a', -30, 41)]), [], 'a few hours closer is not news');
  assert.deepEqual(words(6, [ship('a', -90, -20), ship('b', -90, -3, { status: 'collected' })]), [], 'home before the last visit, or collected');
  assert.deepEqual(words(6, []), []);
});

test('a ship that came home is told first, then new ships, then the one still on its way', () => {
  assert.deepEqual(words(6, [ship('a', -30, 41), ship('b', -40, -2, { c: 2 }), ship('c', -1, 90, { c: 0 })], [{ id: 'map-of-pi', more: 2 }]), [
    'Your brig came home on 8 Jan 2027.',
    'Your new skiff set sail on 9 Jan 2027.',
    'Your next ship home is 6 days closer, with 41 days to go.',
    '2 more captains docked at Map of Pi.',
  ]);
  assert.deepEqual(words(6, [ship('a', -40, -1), ship('b', -40, -2)]), ['2 of your ships came home.']);
});

test('the nearest ship counts down, and a ghost ship never does', () => {
  assert.deepEqual(words(6, [ship('a', -30, 41)]), ['Your sloop is 6 days closer, with 41 days to go.']);
  assert.deepEqual(words(6, [ship('a', -30, 90_000, { ghost: 1 })]), []);
});

test('an island says when it has grown', () => {
  assert.deepEqual(words(1, [], [{ id: 'bnpi', more: 1, stage: 2 }]), ['Another captain docked at BNPi. It is a village now.']);
});

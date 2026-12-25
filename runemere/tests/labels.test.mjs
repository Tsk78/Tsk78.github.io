import test from 'node:test';
import assert from 'node:assert/strict';
import { clearSpot } from '../js/story/guidance.js';

const view = { W: 390, H: 844 };
const hero = { hero: true, x0: 150, y0: 400, x1: 260, y1: 640 };

test('a free spot is kept as asked', () => {
  assert.deepEqual(clearSpot([[200, 300]], 120, 15, [hero], view), [200, 300]);
});
test('a label over the hat moves to the next spot', () => {
  assert.deepEqual(clearSpot([[200, 410], [200, 380]], 120, 15, [hero], view), [200, 380]);
});
test('off the edge counts as taken', () => {
  assert.equal(clearSpot([[40, 300], [360, 300]], 120, 15, [], view), null);
});
test('no clear place: nothing is said', () => {
  assert.equal(clearSpot([[200, 500], [200, 640]], 120, 15, [hero], view), null);
});

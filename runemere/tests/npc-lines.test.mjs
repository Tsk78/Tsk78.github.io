import test from 'node:test';
import assert from 'node:assert/strict';
import { linesFor, FLAVOUR } from '../js/life/npc-lines.js';

const projects = [{ slug: 'a', title: 'Alpha' }, { slug: 'b', title: 'Beta' }, { slug: 'c', title: 'Gamma' }];
const stops = [{ id: 'B', name: 'Hearthstead' }, { id: 'D', name: 'Chronicle Tower' }];
const s = (opened = [], lit = [], beacon = false) => ({ projects, stops, opened: new Set(opened), lit: new Set(lit), beacon });

test('the Tinker counts the dark lamps and names the next', () => {
  assert.equal(linesFor('tinker', s())[0], 'Three lamps still dark. Alpha is next.');
  assert.equal(linesFor('tinker', s(['a', 'c']))[0], 'One lamp still dark: Beta.');
  assert.equal(linesFor('tinker', s(['a', 'b', 'c']))[0], 'Every lamp on the Row is lit.');
});
test('the Scrivener knows whether the Chronicle was read', () => {
  assert.notEqual(linesFor('scrivener', s())[0], linesFor('scrivener', s([], ['D']))[0]);
});
test('the Ferrywoman names the next dark landmark, then the beacon', () => {
  assert.match(linesFor('ferrywoman', s([], ['B']))[0], /Chronicle Tower/);
  assert.match(linesFor('ferrywoman', s([], ['B', 'D']))[0], /beacon waits/);
  assert.match(linesFor('ferrywoman', s([], ['B', 'D'], true))[0], /burning/);
});
test('every line is short', () => {
  for (const n of Object.keys(FLAVOUR)) for (const st of [s(), s(['a']), s(['a', 'b', 'c'], ['B', 'D'], true)]) for (const l of linesFor(n, st)) assert.ok(l.length <= 48, l);
});

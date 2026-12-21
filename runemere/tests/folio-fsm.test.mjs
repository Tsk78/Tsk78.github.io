// Folio's state machine (runemere/js/life/folio-fsm.js): node --test runemere/tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { FolioFSM, Speech, TIMING } from '../js/life/folio-fsm.js';

const run = (fsm, seconds, v = {}, dt = 0.1) => { const acts = []; for (let t = 0; t < seconds; t += dt) acts.push(...fsm.tick(dt, v)); return acts; };

test('intro ends in idle', () => {
  const f = new FolioFSM();
  f.send('introStart'); assert.equal(f.state, 'intro');
  f.send('introEnd'); assert.equal(f.state, 'idle');
});

test('travel, arrive, present, then idle when no panel opens', () => {
  const f = new FolioFSM();
  f.send('travel'); assert.equal(f.state, 'lead');
  f.send('arrive'); assert.equal(f.state, 'present');
  run(f, TIMING.presentHold + 0.2, { panelOpen: false });
  assert.equal(f.state, 'idle');
});

test('a panel holds Folio in read until it closes', () => {
  const f = new FolioFSM();
  f.send('travel'); f.send('arrive'); f.send('panelOpen');
  assert.equal(f.state, 'read');
  run(f, 30, { panelOpen: true, visitorIdle: 30 });
  assert.equal(f.state, 'read');
  f.send('panelClose'); assert.equal(f.state, 'idle');
});

test('idle visitor: wait after 8 s, hints at 20 s and 45 s, then silence', () => {
  const f = new FolioFSM();
  let idle = 0;
  const acts = [];
  for (let t = 0; t < 80; t += 0.1) { idle += 0.1; acts.push(...f.tick(0.1, { visitorIdle: idle, worldIdle: Math.min(idle, 60) })); }
  assert.equal(f.state, 'wait');
  assert.equal(acts.filter((a) => a.type === 'speak').length, 2);
  assert.equal(acts.filter((a) => a.type === 'point').length, 2);
});

test('lagging behind in free roam also triggers wait', () => {
  const f = new FolioFSM();
  f.tick(0.1, { lag: 20 });
  assert.equal(f.state, 'wait');
});

test('hush keeps the pointing but drops the speech', () => {
  const f = new FolioFSM({ hush: true });
  f.enter('wait');
  const acts = run(f, 50, { visitorIdle: 50, worldIdle: 50 });
  assert.equal(acts.filter((a) => a.type === 'speak').length, 0);
  assert.equal(acts.filter((a) => a.type === 'point').length, 2);
});

test('90 s of world idle puts Folio to sleep; input wakes it with a chime', () => {
  const f = new FolioFSM();
  run(f, 91, { visitorIdle: 91, worldIdle: 91 });
  assert.equal(f.state, 'sleep');
  const acts = f.send('input');
  assert.equal(f.state, 'idle');
  assert.ok(acts.some((a) => a.type === 'chime' && a.name === 'ah'));
});

test('celebrate lasts 2 s and returns to the previous state', () => {
  const f = new FolioFSM();
  f.send('travel'); f.send('arrive'); f.send('panelOpen');
  const acts = f.send('celebrate');
  assert.equal(f.state, 'celebrate');
  assert.ok(acts.some((a) => a.type === 'confetti'));
  run(f, TIMING.celebrate + 0.1, { panelOpen: true });
  assert.equal(f.state, 'read');
});

test('tuck ignores travel and panels until resume', () => {
  const f = new FolioFSM();
  f.send('tuck');
  f.send('travel'); f.send('panelOpen');
  assert.equal(f.state, 'tuck');
  f.send('resume'); assert.equal(f.state, 'idle');
});

test('speech: 12-word cap, 6 s gap, no repeats, duration 2.5 s + 60 ms/char', () => {
  const s = new Speech({ hint: ['a', 'b'] }, { rand: () => 0 });
  const one = s.say('one two three four five six seven eight nine ten eleven twelve thirteen', 0);
  assert.equal(one.text.split(' ').length, 12);
  assert.equal(s.say('hint', 3), null);                 // rate-limited
  const a = s.say('hint', 7), b = s.say('hint', 14);
  assert.notEqual(a.text, b.text);
  assert.equal(s.say('hint', 21), null);                // bag exhausted
  assert.equal(a.duration, 2.5 + 0.06 * a.text.length);
});

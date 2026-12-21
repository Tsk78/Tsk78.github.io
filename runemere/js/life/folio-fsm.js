// Folio's behaviour states (plan §5.3) as a pure state machine: no three.js,
// no DOM, so it can be unit-tested in Node (runemere/tests/folio-fsm.test.mjs).
//
// The machine takes events (send) and a per-frame tick with what it needs to
// know about the visitor; it returns actions for the visual layer and the
// story module to carry out (speak a line, point the lantern, chime).

export const STATES = ['intro', 'idle', 'lead', 'wait', 'present', 'read', 'sleep', 'celebrate', 'tuck'];

// event -> (state) -> next state. '*' is any state. Missing = ignored.
export const TRANSITIONS = {
  introStart: { '*': 'intro' },
  introEnd: { intro: 'idle' },
  travel: { '*': 'lead', tuck: null },
  arrive: { lead: 'present' },
  panelOpen: { '*': 'read', tuck: null },
  panelClose: { read: 'idle' },
  celebrate: { '*': 'celebrate', tuck: null },
  tuck: { '*': 'tuck' },
  resume: { tuck: 'idle' },
  input: { sleep: 'idle', wait: 'idle' },
};

export const TIMING = {
  presentHold: 2.5,     // present -> idle when no panel opens
  waitAfterIdle: 8,     // the visitor idle this long at a stop -> wait
  waitLag: 15,          // or this far behind (m)
  hint1: 20, hint2: 45, // wait: lantern raised with a line at 20 s, one more at 45 s, then silence
  sleepAfter: 90,       // world idle -> sleep
  celebrate: 2,
  glance: [6, 10],      // idle: glance at the camera every 6-10 s
};

export class FolioFSM {
  constructor({ hush = false, rand = Math.random } = {}) {
    this.state = 'idle'; this.prev = 'idle'; this.t = 0;
    this.hush = hush; this.rand = rand;
    this.hints = 0; this.nextGlance = this.glanceGap();
    this.log = [];
  }
  glanceGap() { return TIMING.glance[0] + this.rand() * (TIMING.glance[1] - TIMING.glance[0]); }

  // returns the actions caused by the change
  send(event, data = {}) {
    const row = TRANSITIONS[event];
    const acts = [];
    if (event === 'input') acts.push(...this.wakeActs());
    if (!row) return acts;
    let next = row[this.state];
    if (next === undefined) next = row['*'];
    if (next === null || next === undefined) return acts;
    return acts.concat(this.enter(next, data));
  }

  wakeActs() { return this.state === 'sleep' ? [{ type: 'chime', name: 'ah' }] : []; }

  enter(next, data = {}) {
    const acts = [];
    if (next === 'celebrate' && this.state !== 'celebrate') this.prev = this.state === 'lead' ? 'idle' : this.state;
    const from = this.state;
    this.state = next; this.t = 0;
    if (next === 'wait') this.hints = 0;
    if (next === 'idle') this.nextGlance = this.glanceGap();
    this.log.push(`${from}>${next}`);
    acts.push({ type: 'state', from, to: next, data });
    if (next === 'celebrate') acts.push({ type: 'confetti' });
    if (next === 'present') acts.push({ type: 'gesture', at: data.landmark || null });
    return acts;
  }

  // v: { lag (m behind, free roam), visitorIdle (s since input), worldIdle (s), panelOpen }
  tick(dt, v = {}) {
    this.t += dt;
    const acts = [];
    const s = this.state;
    if ((s === 'idle' || s === 'wait' || s === 'present') && (v.worldIdle ?? 0) >= TIMING.sleepAfter) return this.enter('sleep');
    if (s === 'present' && this.t >= TIMING.presentHold && !v.panelOpen) return this.enter('idle');
    if (s === 'celebrate' && this.t >= TIMING.celebrate) return this.enter(this.prev === 'celebrate' ? 'idle' : this.prev);
    if (s === 'idle') {
      if ((v.lag ?? 0) > TIMING.waitLag || (v.visitorIdle ?? 0) >= TIMING.waitAfterIdle) return this.enter('wait');
      if (this.t >= this.nextGlance) { this.nextGlance = this.t + this.glanceGap(); acts.push({ type: 'glance' }); }
    }
    if (s === 'wait') {
      if (this.hints === 0 && this.t >= TIMING.hint1) { this.hints = 1; acts.push({ type: 'point' }); if (!this.hush) acts.push({ type: 'speak', bag: 'hint' }); }
      else if (this.hints === 1 && this.t >= TIMING.hint2) { this.hints = 2; acts.push({ type: 'point' }); if (!this.hush) acts.push({ type: 'speak', bag: 'hint' }); }
    }
    return acts;
  }
}

// Speech: at most 12 words, auto-dismiss after 2.5 s + 60 ms per character,
// at most one line every 6 s, no repeats within a session (shuffle bags).
export class Speech {
  constructor(lines = {}, { gap = 6, rand = Math.random } = {}) { this.lines = lines; this.gap = gap; this.rand = rand; this.bags = {}; this.last = -Infinity; this.used = new Set(); }
  durationFor(text) { return 2.5 + 0.06 * text.length; }
  pick(bag) {
    const all = (this.lines[bag] || []).filter((l) => !this.used.has(l));
    if (!all.length) return null;
    const l = all[Math.floor(this.rand() * all.length)];
    this.used.add(l); return l;
  }
  // returns { text, duration } or null when rate-limited / exhausted
  say(textOrBag, now) {
    if (now - this.last < this.gap) return null;
    const text = this.lines[textOrBag] ? this.pick(textOrBag) : textOrBag;
    if (!text) return null;
    const words = text.split(/\s+/);
    const clipped = words.length > 12 ? `${words.slice(0, 12).join(' ')}…` : text;
    this.last = now;
    return { text: clipped, duration: this.durationFor(clipped) };
  }
}

export const DEFAULT_LINES = {
  greet: ['A Reader! The vale hasn\'t been read in ages.'],
  hint: ['The workshops are this way.', 'This way, Reader. The lamp is waiting.', 'Follow the lit stones.', 'There is more to read over here.', 'The next lantern is still dark.'],
  arrive: ['Here. Read this one closely.', 'This is where the Wright worked.', 'Mind the ink, it\'s still wet.'],
  wake: ['Ah! You\'re back.', 'Mm? Oh, still here. Good.'],
  celebrate: ['You found it!', 'Oh, well done!'],
};

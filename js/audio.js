import { SHARED, onBridge, riverX, RIVER_HW, POND, buildGraph, distToRoad } from './world.js';

// The valley's sound. Off by default; the HUD speaker button turns it on
// (which is also the user gesture browsers need before audio can start).
//
//   music   a slow drone on D with sparse koto-like plucks in the in scale
//           (D Eb G A Bb), synthesised, so it never loops or clicks
//   bed     rain, the river by distance, water lapping at the banks, crickets
//           at night and birds by day (filtered noise and oscillators)
//   foley   sampled (Kenney, CC0; assets/audio/CREDITS.txt): footsteps on
//           grass, stone and the wooden bridge, the katana (the 'slash'
//           window event), drips where the heron strikes, wing flutter
//
// The music and bed duck while a project card is open. Creatures in js/life.js
// announce themselves with 'life' window events, voiced here by distance.

const KEY = 'tsk78-sound';
const FOLEY = 'assets/audio/foley';
const SCALE = [146.83, 155.56, 196.0, 220.0, 233.08];   // D3 Eb3 G3 A3 Bb3: the in scale
// the fort's courtyard is paved (stone footsteps) as well as the roads
const COURT = { x0: -6.4, x1: 6.4, z0: -17.2, z1: -10.1 };

export class Ambience {
  constructor() {
    this.ctx = null;
    this.on = false;
    try { this.wanted = localStorage.getItem(KEY) === 'on'; } catch { this.wanted = false; }
    this.stepT = 0; this.birdT = 3; this.cricketT = 0; this.pluckT = 4; this.dripT = 2; this.foot = 0;
    this.graph = null; this.sprite = null; this.map = null;
    window.__audio = this;   // for tests
    addEventListener('slash', (e) => this.slash(e.detail));
    addEventListener('life', (e) => this.life(e.detail || {}));
    // duck the music and the bed while a project card is open
    const panel = document.getElementById('panel');
    if (panel) new MutationObserver(() => this.duck(panel.classList.contains('open'))).observe(panel, { attributes: true, attributeFilter: ['class'] });
  }

  // build the graph lazily, inside a click
  start() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = 0; this.master.connect(ctx.destination);
    // a gentle limiter so stacked sounds never clip
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.3;
    this.out = comp; comp.connect(this.master);
    this.bus = {};
    for (const k of ['music', 'bed', 'sfx']) { const g = ctx.createGain(); g.connect(comp); this.bus[k] = g; }
    this.bus.music.gain.value = 0.9;
    // a small generated room (decaying noise) for the plucks, chime and katana ring
    this.verb = ctx.createConvolver();
    this.verb.buffer = this.impulse(2.6, 2.2);
    const wet = ctx.createGain(); wet.gain.value = 0.32;
    this.verb.connect(wet).connect(comp);

    // one long buffer of white noise, shared by every noise source
    const len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    const loop = (type, freq, q, to = this.bus.bed) => {
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(to); src.start(0, Math.random() * 2.5);
      return g;
    };
    this.rain = loop('highpass', 1800, 0.4);      // hiss of drops
    this.rainLow = loop('lowpass', 500, 0.5);     // body of the downpour
    this.river = loop('bandpass', 420, 0.7);      // running water
    // water lapping at the bank: low noise swelling on a slow, uneven beat
    this.lap = loop('lowpass', 320, 0.9);
    this.lapHi = loop('bandpass', 1100, 1.4);

    // the drone: D2 and A2, a little detuned, through a slowly breathing filter
    const drone = ctx.createGain(); drone.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.6;
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain();
    lfo.frequency.value = 0.045; lfoG.gain.value = 260; lfo.connect(lfoG).connect(lp.frequency); lfo.start();
    for (const [f, type, v] of [[73.42, 'sine', 0.5], [73.6, 'triangle', 0.28], [110.0, 'sine', 0.22], [146.83, 'sine', 0.08]]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.value = v;
      o.connect(g).connect(lp); o.start();
    }
    lp.connect(drone).connect(this.bus.music);
    const send = ctx.createGain(); send.gain.value = 0.5; drone.connect(send).connect(this.verb);
    this.drone = drone;
    this.plucks = SCALE.flatMap((f) => [f, f * 2]).map((f) => this.pluckBuffer(f));
    this.loadFoley();
  }

  // a decaying stereo noise burst: the impulse response of a soft room
  impulse(sec, decay) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
    return b;
  }

  // a plucked string (Karplus-Strong), rendered once per note
  pluckBuffer(freq) {
    const ctx = this.ctx, sr = ctx.sampleRate, n = Math.floor(sr * 2.4), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    const p = Math.max(2, Math.round(sr / freq)), ring = new Float32Array(p);
    for (let i = 0; i < p; i++) ring[i] = Math.random() * 2 - 1;
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const j = i % p, v = 0.5 * (ring[j] + ring[(j + 1) % p]) * 0.996;
      ring[j] = v; prev = prev * 0.3 + v * 0.7;   // a little extra damping: wood, not steel
      d[i] = prev * Math.min(1, i / 40);
    }
    return b;
  }

  async loadFoley() {
    try {
      const webm = new Audio().canPlayType('audio/webm; codecs=opus');
      const ext = webm ? 'webm' : 'm4a';
      const [map, data] = await Promise.all([fetch(`${FOLEY}.json`).then((r) => r.json()), fetch(`${FOLEY}.${ext}`).then((r) => r.arrayBuffer())]);
      this.sprite = await new Promise((res, rej) => this.ctx.decodeAudioData(data, res, rej));
      this.map = map;
    } catch (e) { console.warn('foley', e); }   // the synthesised fallbacks stay in use
  }

  setOn(v) {
    this.wanted = v;
    try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* storage blocked */ }
    if (v) this.start();
    if (!this.ctx) return;
    if (v && this.ctx.state === 'suspended') this.ctx.resume();
    this.on = v;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(v ? 0.8 : 0, t, 0.25);
    if (v) { this.drone.gain.cancelScheduledValues(t); this.drone.gain.setValueAtTime(this.drone.gain.value, t); this.drone.gain.linearRampToValueAtTime(0.16, t + 6); }
  }

  duck(open) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.bus.music.gain.setTargetAtTime(open ? 0.3 : 0.9, t, open ? 0.15 : 0.8);
    this.bus.bed.gain.setTargetAtTime(open ? 0.55 : 1, t, open ? 0.15 : 0.8);
    if (!open && this.on) this.tone(392, 0.5, 0.025, 'sine', 0.5);   // a soft falling note as the card closes
  }

  // one clip from the foley sprite: name is a group (grass, stone, wood, draw,
  // swish, cut, ring, drip, cloth); returns false when the sprite isn't in yet
  clip(name, { vol = 0.5, rate = 1, maxDur = 0, pan = 0, verb = 0, filter = 0, when = 0 } = {}) {
    if (!this.sprite || !this.map || !this.map[name]) return false;
    const ctx = this.ctx, list = this.map[name];
    const [off, dur] = list[Math.floor(Math.random() * list.length)];
    const t = ctx.currentTime + when, len = maxDur ? Math.min(dur, maxDur) : dur;
    const src = ctx.createBufferSource(); src.buffer = this.sprite; src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.setTargetAtTime(0, t + len / rate * 0.8, 0.03);
    let node = src;
    if (filter) { const f = ctx.createBiquadFilter(); f.type = filter > 0 ? 'lowpass' : 'highpass'; f.frequency.value = Math.abs(filter); node = node.connect(f); }
    node = node.connect(g);
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; node = node.connect(p); }
    node.connect(this.bus.sfx);
    if (verb) { const s = ctx.createGain(); s.gain.value = verb; g.connect(s).connect(this.verb); }
    src.start(t, off, len / rate + 0.05);
    return true;
  }

  // short filtered-noise burst: the fallback footsteps, splashes, snorts
  burst(freq, dur, vol, type = 'lowpass', to = this.bus.sfx) {
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(to);
    src.start(t, Math.random() * 2, dur + 0.05);
  }

  tone(freq, dur, vol, type = 'sine', glide = 0, when = 0, to = this.bus.sfx, verb = 0) {
    const ctx = this.ctx, t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(freq * glide, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(to); o.start(t); o.stop(t + dur + 0.05);
    if (verb) { const s = ctx.createGain(); s.gain.value = verb; g.connect(s).connect(this.verb); }
  }

  pluck(i, vol, when = 0) {
    const ctx = this.ctx, t = ctx.currentTime + when;
    const src = ctx.createBufferSource(); src.buffer = this.plucks[i % this.plucks.length];
    const g = ctx.createGain(); g.gain.value = vol;
    const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    let n = src.connect(g);
    if (p) { p.pan.value = (Math.random() - 0.5) * 0.7; n = n.connect(p); }
    n.connect(this.bus.music);
    const s = ctx.createGain(); s.gain.value = 0.8; g.connect(s).connect(this.verb);
    src.start(t);
  }

  thunder(dist) {
    if (!this.on) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.4 + dist * 0.05;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 140;
    const g = ctx.createGain(), v = Math.max(0.25, 1 - dist / 30) * 0.9;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.08);
    g.gain.setTargetAtTime(v * 0.5, t + 0.3, 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    src.connect(f).connect(g).connect(this.bus.bed); src.start(t, 0, 3.4);
  }

  // the controls, in cloth, wood and cord: each under 350 ms, never the only
  // sign of anything, and silent unless the sound is on. The clips are the CC0
  // foley already loaded; the low knock and the cord are made here.
  ui(kind) {
    if (!this.on || !this.ctx) return;
    if (kind === 'book') this.clip('cloth', { vol: 0.24, rate: 1.15, maxDur: 0.3, filter: -500 });          // the book falls open
    else if (kind === 'close') this.clip('cloth', { vol: 0.2, rate: 0.85, maxDur: 0.2, filter: 900 });      // the satchel's flap
    else if (kind === 'stamp') {                                                                              // wood on wood
      this.burst(170, 0.12, 0.34);
      this.clip('wood', { vol: 0.24, rate: 0.85, maxDur: 0.2, filter: 1400 });
    } else if (kind === 'road') {                                                                             // a cord drawn, then let go
      this.clip('draw', { vol: 0.12, rate: 0.95, maxDur: 0.24, filter: 1600 });
      const t = this.ctx.currentTime + 0.05, src = this.ctx.createBufferSource(), g = this.ctx.createGain();
      src.buffer = this.plucks[0]; g.gain.setValueAtTime(0.2, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.23);
      src.connect(g).connect(this.bus.sfx); src.start(t); src.stop(t + 0.24);
    }
  }

  // a card opens: a quiet three-note chime and a rustle of paper-cloth
  chime() {
    if (!this.on) return;
    [880, 1318.5, 1760].forEach((f, i) => this.tone(f, 1.2, 0.02, 'sine', 0, i * 0.07, this.bus.sfx, 0.4));
    this.clip('cloth', { vol: 0.18, rate: 1.1, filter: -900 });
  }

  // the katana: a draw scrape, the swish of the cut and a ring off the blade
  slash(detail = {}) {
    if (!this.on || !this.ctx) return;
    const r = 0.94 + Math.random() * 0.12;
    if (!this.clip('swish', { vol: 0.55, rate: r * 1.1, verb: 0.15 })) this.burst(2600, 0.18, 0.2, 'bandpass');
    this.clip('cut', { vol: 0.32, rate: r, when: 0.05, maxDur: 0.4, filter: -1200 });
    this.clip('ring', { vol: 0.16, rate: 1.3 * r, when: 0.07, verb: 0.5 });
    if (detail && detail.hit) this.clip('cut', { vol: 0.45, rate: 0.85, when: 0.08 });
  }

  // creatures from js/life.js, louder the nearer they are to him
  life({ kind, x = 0, z = 0 }) {
    if (!this.on || !this.ctx) return;
    const K = SHARED.uKnight.value, d = Math.hypot(x - K.x, z - K.z), near = Math.max(0, 1 - d / 26);
    if (near <= 0.02) return;
    const pan = Math.max(-0.8, Math.min(0.8, (x - K.x) / 12));
    if (kind === 'flutter' || kind === 'heron') {
      const n = kind === 'heron' ? 3 : 5;
      for (let i = 0; i < n; i++) this.clip('cloth', { vol: 0.12 * near, rate: kind === 'heron' ? 0.7 : 2.2, maxDur: 0.12, pan, filter: kind === 'heron' ? 900 : -1500, when: i * (kind === 'heron' ? 0.32 : 0.06) });
    } else if (kind === 'strike') this.clip('drip', { vol: 0.35 * near, rate: 0.8, pan, verb: 0.2 });
    else if (kind === 'crows') {   // two or three hoarse caws
      const n = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < n; i++) this.caw(i * 0.42 + Math.random() * 0.1, 0.05);
    } else if (kind === 'bats') for (let i = 0; i < 3; i++) this.tone(6800 + Math.random() * 900, 0.03, 0.006, 'sine', 0.8, i * 0.09);
    else if (kind === 'snort' || kind === 'horse') { this.burst(260, 0.35, 0.16 * near, 'lowpass'); this.burst(900, 0.25, 0.05 * near, 'bandpass'); }
  }

  caw(when, vol) {
    const ctx = this.ctx, t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(380, t + 0.22);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1300; f.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
    o.connect(f).connect(g).connect(this.bus.bed); o.start(t); o.stop(t + 0.3);
    const s = ctx.createGain(); s.gain.value = 0.6; g.connect(s).connect(this.verb);
  }

  // what is under his feet: the bridge's boards, the roads and the fort's
  // paving, or grass
  surface(x, z, bridge) {
    if (bridge || onBridge(x, z)) return 'wood';
    if (x > COURT.x0 && x < COURT.x1 && z > COURT.z0 && z < COURT.z1) return 'stone';
    if (!this.graph) this.graph = buildGraph();
    return distToRoad(this.graph, x, z) < 0.9 ? 'stone' : 'grass';
  }

  footstep(running, bridge) {
    const K = SHARED.uKnight.value, s = this.surface(K.x, K.z, bridge);
    this.foot = 1 - this.foot;
    const pan = (this.foot ? 0.12 : -0.12);
    const rate = 0.9 + Math.random() * 0.16;
    const vol = (running ? 1.25 : 1) * { grass: 0.32, stone: 0.3, wood: 0.38 }[s];
    if (this.clip(s, { vol, rate, maxDur: s === 'grass' ? 0.32 : 0, pan, filter: s === 'grass' ? 3800 : 0 })) return;
    if (s === 'wood') this.burst(380, 0.09, 0.22, 'bandpass');       // hollow timber
    else this.burst(900 + Math.random() * 300, 0.07, 0.12);           // gravel and grass
  }

  // s: { riverDist, night, rain, moving, running, onBridge }
  update(dt, s) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime;
    const K = SHARED.uKnight.value;
    const near = Math.max(0, 1 - s.riverDist / 14);
    this.river.gain.setTargetAtTime(0.05 + 0.3 * near * near, t, 0.3);
    this.rain.gain.setTargetAtTime(0.11 * s.rain, t, 0.5);
    this.rainLow.gain.setTargetAtTime(0.16 * s.rain, t, 0.5);
    // lapping: close to the river's edge or the pond's shore
    const pondD = Math.max(0, Math.hypot(K.x - POND.x, K.z - POND.z) - POND.r);
    const edge = Math.min(s.riverDist, K.z > POND.z ? Math.max(0, Math.abs(K.x - riverX(K.z)) - RIVER_HW) : 99, pondD);
    const lapK = Math.max(0, 1 - edge / 6);
    const swell = 0.5 + 0.5 * Math.sin(t * 1.7) * Math.sin(t * 0.63 + 1.3);
    this.lap.gain.setTargetAtTime(lapK * (0.05 + 0.16 * swell), t, 0.12);
    this.lapHi.gain.setTargetAtTime(lapK * 0.03 * swell, t, 0.12);
    if (lapK > 0.2 && (this.dripT -= dt) <= 0) {   // a plip against the stones now and then
      this.dripT = 0.9 + Math.random() * 2.2;
      this.clip('drip', { vol: 0.12 * lapK, rate: 0.7 + Math.random() * 0.5, pan: (Math.random() - 0.5) * 0.8, filter: 2200, verb: 0.2 });
    }

    if (s.moving) {
      this.stepT -= dt;
      if (this.stepT <= 0) { this.stepT = s.running ? 0.29 : 0.43; this.footstep(s.running, s.onBridge); }
    } else this.stepT = 0.05;

    // music: a pluck from the in scale every few seconds, sparser and lower at night
    if ((this.pluckT -= dt) <= 0) {
      const night = s.night > 0.5;
      this.pluckT = (night ? 4.5 : 3) + Math.random() * 5;
      const i = Math.floor(Math.random() * (night ? 5 : 10));
      this.pluck(i, 0.11);
      if (Math.random() < 0.35) this.pluck(i + (Math.random() < 0.5 ? 2 : 3), 0.07, 0.24 + Math.random() * 0.2);   // now and then a second note answers
    }

    if (s.night > 0.5) {                                            // crickets
      this.cricketT -= dt;
      if (this.cricketT <= 0) {
        this.cricketT = 0.6 + Math.random() * 1.6;
        const f = 4200 + Math.random() * 600;
        for (let i = 0; i < 3; i++) this.tone(f, 0.04, 0.012 * s.night, 'square', 0, i * 0.07, this.bus.bed);
      }
    } else {                                                        // birds
      this.birdT -= dt;
      if (this.birdT <= 0) {
        this.birdT = 2.5 + Math.random() * 6;
        const f = 2400 + Math.random() * 1400;
        const n = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) this.tone(f * (1 + i * 0.06), 0.09, 0.02, 'sine', 1.35, i * 0.12, this.bus.bed);
      }
    }
  }
}

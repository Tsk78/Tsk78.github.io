import * as THREE from 'three';

// Ambience and stingers (plan §1.3 sound direction), made in Web Audio from
// noise and oscillators, so nothing is downloaded. MUTED BY DEFAULT: no
// AudioContext exists until setMuted(false) is called, which must happen
// inside a user gesture (the toggle). The real stems (§1.3 music, Opus files)
// can replace the placeholder drone later through the same setStems() hook.
//
//   const sound = createSound(ctx)
//   sound.setMuted(false)            from a click / key handler
//   sound.toggle()                   returns the new muted state
//   sound.addSource({ type, position })   positional beds: 'falls', 'lake',
//                                    'mill', 'forge', 'ravens', 'lantern'
//   sound.stinger(name, degree)      'lit' (harp + rune chime, degree 0-4 per
//                                    landmark), 'project' (quill 120 ms),
//                                    'close' (page turn), 'cloth' (map),
//                                    'stamp' (landmark lit), 'cord' (travel), 'egg' (hand-bell),
//                                    'ah' (wake chime), 'chime', 'bell'
//   sound.setStems(n)                0..5 lit landmarks -> drone layers
//   sound.update(dt)                 follows ctx.env (rain, night) and wind gusts
//
// Bed: wind (two layers, swelling with gusts), crickets at night (stop when
// glyph rain starts), rain hiss, an owl every 45-90 s, plus the positional
// sources. Falls: -6 dB at 30 m, silent past 160 m. Tab hidden: fades out in
// 300 ms. ctx.events: listens to 'wind:gust', 'weather', 'runes:wake',
// 'magic:ignite', 'magic:confetti', 'folio:chime', 'step'.

const D_DORIAN = [146.83, 164.81, 174.61, 196.0, 220.0, 246.94, 261.63, 293.66];   // D3 Dorian

export function createSound(ctx, opts = {}) {
  const s = { muted: true, ac: null, sources: [], stems: 0, owlT: 50, ctx };
  const listeners = [];
  const on = (ev, fn) => { if (ctx.events) listeners.push(ctx.events.on(ev, fn)); };

  function build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    const ac = s.ac = new AC();
    s.master = ac.createGain(); s.master.gain.value = 0; s.master.connect(ac.destination);
    s.bus = ac.createGain(); s.bus.gain.value = opts.volume ?? 0.8; s.bus.connect(s.master);
    // shared noise buffers: white and pink
    const len = ac.sampleRate * 4;
    const white = ac.createBuffer(1, len, ac.sampleRate), pink = ac.createBuffer(1, len, ac.sampleRate);
    const w = white.getChannelData(0), p = pink.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0;
    for (let i = 0; i < len; i++) {
      const x = Math.random() * 2 - 1; w[i] = x;
      b0 = 0.99886 * b0 + x * 0.0555179; b1 = 0.99332 * b1 + x * 0.0750759; b2 = 0.969 * b2 + x * 0.153852;
      b3 = 0.8665 * b3 + x * 0.3104856; b4 = 0.55 * b4 + x * 0.5329522; b5 = -0.7616 * b5 - x * 0.016898;
      p[i] = (b0 + b1 + b2 + b3 + b4 + b5 + x * 0.5362) * 0.11;
    }
    s.white = white; s.pink = pink;
    const loop = (buf, type, freq, q, dest = s.bus) => {
      const src = ac.createBufferSource(); src.buffer = buf; src.loop = true; src.loopStart = Math.random();
      const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ac.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(dest); src.start(0, Math.random() * 3);
      return { src, f, g };
    };
    s.wind1 = loop(pink, 'lowpass', 380, 0.6);
    s.wind2 = loop(white, 'bandpass', 900, 0.9);
    s.rain = loop(white, 'highpass', 2200, 0.4);
    s.rainLow = loop(pink, 'lowpass', 600, 0.5);
    // crickets: a high sine, chopped by a fast square LFO, gated in bursts
    const cr = ac.createOscillator(); cr.frequency.value = 4400;
    const crAm = ac.createGain(); crAm.gain.value = 0;
    const lfo = ac.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 28;
    const lfoG = ac.createGain(); lfoG.gain.value = 0.5; lfo.connect(lfoG).connect(crAm.gain);
    s.crickets = ac.createGain(); s.crickets.gain.value = 0;
    cr.connect(crAm).connect(s.crickets).connect(s.bus); cr.start(); lfo.start();
    s.crickAm = crAm;
    // placeholder music: a D drone that gains layers as landmarks are lit
    s.drone = ac.createGain(); s.drone.gain.value = 0; s.drone.connect(s.bus);
    s.droneLayers = [73.42, 110, 146.83, 220, 293.66].map((f, i) => {
      const o = ac.createOscillator(); o.type = i < 2 ? 'sawtooth' : 'sine'; o.frequency.value = f; o.detune.value = (Math.random() - 0.5) * 6;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
      const g = ac.createGain(); g.gain.value = 0;
      o.connect(lp).connect(g).connect(s.drone); o.start();
      return g;
    });
    for (const src of s.sources) attach(src);
    return true;
  }

  // ------------------------------------------------------ positional beds
  const KIND = {
    falls: { buf: 'pink', type: 'lowpass', f: 1400, q: 0.3, vol: 0.55, ref: 30, max: 160 },
    lake: { buf: 'pink', type: 'bandpass', f: 320, q: 1.2, vol: 0.25, ref: 12, max: 60, lap: 0.25 },
    mill: { buf: 'white', type: 'bandpass', f: 220, q: 6, vol: 0.2, ref: 8, max: 50, lap: 0.6 },
    forge: { ting: true, vol: 0.25, ref: 10, max: 70 },
    ravens: { caw: true, vol: 0.2, ref: 15, max: 120 },
    lantern: { buf: 'white', type: 'bandpass', f: 5200, q: 2, vol: 0.06, ref: 3, max: 12, hiss: true },
  };
  function attach(src) {
    const ac = s.ac, k = KIND[src.type] || KIND.lake;
    src.k = k;
    src.pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
    src.g = ac.createGain(); src.g.gain.value = 0;
    if (src.pan) src.g.connect(src.pan).connect(s.bus); else src.g.connect(s.bus);
    if (k.buf) {
      const n = ac.createBufferSource(); n.buffer = s[k.buf]; n.loop = true;
      const f = ac.createBiquadFilter(); f.type = k.type; f.frequency.value = k.f; f.Q.value = k.q;
      n.connect(f).connect(src.g); n.start(0, Math.random() * 3);
      src.f = f;
    }
    src.timer = 1 + Math.random() * 3;
  }
  s.addSource = ({ type = 'lake', position }) => {
    const src = { type, position: position.clone() };
    s.sources.push(src);
    if (s.ac) attach(src);
    return src;
  };

  // ------------------------------------------------------------- one-shots
  const env = (g, t, a, peak, d) => { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
  const tone = (freq, { type = 'sine', t = 0, a = 0.005, d = 1.2, vol = 0.2, dest = null, detune = 0 } = {}) => {
    const ac = s.ac, t0 = ac.currentTime + t;
    const o = ac.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = detune;
    const g = ac.createGain(); env(g, t0, a, vol, d);
    o.connect(g).connect(dest || s.bus); o.start(t0); o.stop(t0 + a + d + 0.05);
    return o;
  };
  const noise = ({ t = 0, d = 0.12, vol = 0.2, type = 'bandpass', f = 3000, q = 1, sweep = null, dest = null } = {}) => {
    const ac = s.ac, t0 = ac.currentTime + t;
    const n = ac.createBufferSource(); n.buffer = s.white;
    const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    if (sweep) fl.frequency.exponentialRampToValueAtTime(sweep, t0 + d);
    const g = ac.createGain(); env(g, t0, 0.004, vol, d);
    n.connect(fl).connect(g).connect(dest || s.bus); n.start(t0, Math.random() * 3, d + 0.05);
  };
  const pluck = (freq, t, vol = 0.18) => { tone(freq, { t, d: 1.6, vol, type: 'triangle' }); tone(freq * 2, { t, d: 0.7, vol: vol * 0.3 }); };
  const STING = {
    lit(degree = 0) {   // harp arpeggio + rune chime; each landmark a chord degree
      const root = [0, 3, 4, 1, 5][degree % 5];
      [0, 2, 4, 7].forEach((st, i) => pluck(D_DORIAN[(root + st) % 8] * (root + st >= 8 ? 2 : 1), i * 0.11));
      tone(D_DORIAN[(root + 4) % 8] * 4, { t: 0.5, d: 2.4, vol: 0.06 }); tone(D_DORIAN[(root + 4) % 8] * 6.01, { t: 0.5, d: 1.8, vol: 0.03 });
    },
    project() { for (let i = 0; i < 3; i++) noise({ t: i * 0.035, d: 0.04, vol: 0.12, f: 3800 + i * 600, q: 3 }); },   // quill scratch, ~120 ms
    close() { noise({ d: 0.3, vol: 0.09, type: 'bandpass', f: 1200, q: 0.7, sweep: 400 }); },                          // page turn
    cloth() { noise({ d: 0.26, vol: 0.09, type: 'lowpass', f: 1500, q: 0.4, sweep: 500 }); },                          // the map unrolled
    stamp() { tone(118, { d: 0.14, vol: 0.14 }); noise({ d: 0.06, vol: 0.1, type: 'lowpass', f: 1100 }); },            // wood on wood: a landmark lit
    cord() { noise({ d: 0.2, vol: 0.05, type: 'bandpass', f: 900, q: 0.8, sweep: 1700 }); tone(D_DORIAN[0], { t: 0.04, d: 0.2, vol: 0.09, type: 'triangle' }); },   // the road: a cord let go
    egg() { [0, 0.5].forEach((t) => { tone(880, { t, d: 2.2, vol: 0.12 }); tone(880 * 2.76, { t, d: 1.2, vol: 0.05 }); tone(880 * 5.4, { t, d: 0.6, vol: 0.025 }); }); },   // hand-bell
    bell() { tone(196, { d: 4, vol: 0.18 }); tone(196 * 2.4, { d: 2.5, vol: 0.06 }); tone(196 * 3.9, { d: 1.4, vol: 0.03 }); },
    ah() { tone(587.33, { a: 0.08, d: 1.2, vol: 0.06 }); tone(880, { t: 0.06, a: 0.08, d: 1.4, vol: 0.05 }); },
    chime() { tone(D_DORIAN[4] * 4, { d: 1.6, vol: 0.05 }); tone(D_DORIAN[6] * 4, { t: 0.08, d: 1.4, vol: 0.04 }); },
    step() { noise({ d: 0.07, vol: 0.035, type: 'lowpass', f: 700 }); },
    hop() { tone(180, { d: 0.12, vol: 0.05, type: 'sine' }); },
    owl() { [0, 0.55, 0.9].forEach((t, i) => { const o = tone(i === 1 ? 330 : 360, { t, a: 0.06, d: i === 0 ? 0.5 : 0.35, vol: 0.07 }); o.frequency.exponentialRampToValueAtTime(i === 1 ? 300 : 320, s.ac.currentTime + t + 0.4); }); },
    gust(amp = 2) { const t = s.ac.currentTime; for (const l of [s.wind1, s.wind2]) { l.g.gain.cancelScheduledValues(t); l.g.gain.setTargetAtTime(0.05 + 0.05 * amp, t, 0.8); l.g.gain.setTargetAtTime(0.05, t + 2.4, 1.2); } },
    ting() { tone(1760 + Math.random() * 300, { d: 0.6, vol: 0.05 }); tone(4400, { d: 0.2, vol: 0.02 }); },
    caw() { const o = tone(520, { type: 'sawtooth', a: 0.01, d: 0.22, vol: 0.03 }); o.frequency.exponentialRampToValueAtTime(380, s.ac.currentTime + 0.2); },
  };
  s.stinger = (name, arg) => { if (!s.ac || s.muted) return; try { STING[name]?.(arg); } catch (e) { console.warn('[sound]', e); } };

  // ------------------------------------------------------------- controls
  s.setMuted = (m) => {
    s.muted = !!m;
    if (!s.muted && !s.ac && !build()) { s.muted = true; return s.muted; }
    if (!s.ac) return s.muted;
    if (!s.muted && s.ac.state === 'suspended') s.ac.resume();
    const t = s.ac.currentTime;
    s.master.gain.cancelScheduledValues(t);
    s.master.gain.setTargetAtTime(s.muted || document.hidden ? 0 : 1, t, 0.25);
    ctx.events?.emit('sound', { muted: s.muted });
    return s.muted;
  };
  s.toggle = () => s.setMuted(!s.muted);
  s.setStems = (n) => { s.stems = Math.max(0, Math.min(5, n)); };
  const onVis = () => { if (!s.ac) return; const t = s.ac.currentTime; s.master.gain.cancelScheduledValues(t); s.master.gain.setTargetAtTime(document.hidden || s.muted ? 0 : 1, t, 0.1); };   // ~300 ms fade
  document.addEventListener('visibilitychange', onVis);

  on('wind:gust', ({ amp }) => s.stinger('gust', amp));
  on('runes:wake', () => s.stinger('chime'));
  on('magic:confetti', () => s.stinger('chime'));
  on('folio:chime', ({ name }) => s.stinger(name === 'ah' ? 'ah' : 'chime'));
  on('step', () => opts.steps && s.stinger('step'));

  // ---------------------------------------------------------------- update
  const v = new THREE.Vector3(), right = new THREE.Vector3();
  s.update = (dt) => {
    if (!s.ac || s.muted) return;
    const t = s.ac.currentTime, e = ctx.env || {};
    const rain = e.rain || 0, night = e.night ?? 1;
    s.rain.g.gain.setTargetAtTime(0.09 * rain, t, 0.5); s.rainLow.g.gain.setTargetAtTime(0.14 * rain, t, 0.5);
    s.crickets.gain.setTargetAtTime(rain > 0.2 ? 0 : 0.018 * night, t, 0.6);   // crickets stop when the rain starts
    s.crickAm.gain.setTargetAtTime(Math.sin(t * 2.1) > 0.2 ? 0.5 : 0, t, 0.02);
    const breeze = 0.04 + 0.02 * Math.sin(t * 0.13);
    if (s.wind1.g.gain.value < 0.02) { s.wind1.g.gain.setTargetAtTime(breeze, t, 1); s.wind2.g.gain.setTargetAtTime(breeze * 0.5, t, 1); }
    s.drone.gain.setTargetAtTime(0.05, t, 1);
    s.droneLayers.forEach((g, i) => g.gain.setTargetAtTime(i <= s.stems ? (i < 2 ? 0.05 : 0.03) : 0, t, 2));
    if (night > 0.5 && (s.owlT -= dt) <= 0) { s.owlT = 45 + Math.random() * 45; STING.owl(); }
    // positional sources: distance gain and pan from the camera
    const cam = ctx.camera;
    right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    for (const src of s.sources) {
      const k = src.k; if (!k) continue;
      const d = cam.position.distanceTo(src.position);
      let g = Math.min(1, k.ref / 2 / Math.max(d, k.ref / 2)) * (1 - THREE.MathUtils.smoothstep(d, k.max * 0.75, k.max));   // -6 dB at ref
      if (k.lap) g *= 0.6 + 0.4 * Math.sin(t * (1.1 + k.lap) + d);
      if (src.type === 'lantern') g *= rain > 0.2 ? 1 : 0.15;   // lanterns hiss in the rain
      src.g.gain.setTargetAtTime(g * k.vol, t, 0.3);
      if (src.pan) src.pan.pan.setTargetAtTime(THREE.MathUtils.clamp(v.subVectors(src.position, cam.position).normalize().dot(right), -0.9, 0.9), t, 0.3);
      if ((k.ting || k.caw) && g > 0.02 && (src.timer -= dt) <= 0) {
        src.timer = k.ting ? 1.2 + Math.random() * 2.5 : 4 + Math.random() * 8;
        const save = s.bus; s.bus = src.g; STING[k.ting ? 'ting' : 'caw'](); s.bus = save;
      }
    }
  };
  s.dispose = () => { listeners.forEach((off) => off()); document.removeEventListener('visibilitychange', onVis); s.ac?.close(); s.ac = null; };
  return s;
}

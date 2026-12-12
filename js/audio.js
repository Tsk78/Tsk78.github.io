// Ambient sound, made in the browser (no audio files): rain, the river by
// distance, crickets at night, birds by day, footsteps and a chime when a card
// opens. Off by default; the HUD speaker button turns it on (which is also the
// user gesture browsers require before audio can start).

const KEY = 'tsk78-sound';

export class Ambience {
  constructor() {
    this.ctx = null;
    this.on = false;
    try { this.wanted = localStorage.getItem(KEY) === 'on'; } catch { this.wanted = false; }
    this.stepT = 0; this.birdT = 3; this.cricketT = 0;
  }

  // build the graph lazily, inside a click
  start() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = 0; this.master.connect(ctx.destination);

    // one long buffer of white noise, shared by every noise source
    const len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    const loop = (type, freq, q) => {
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master); src.start();
      return g;
    };
    this.rain = loop('highpass', 1800, 0.4);      // hiss of drops
    this.rainLow = loop('lowpass', 500, 0.5);     // body of the downpour
    this.river = loop('bandpass', 420, 0.7);      // running water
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
  }

  // short filtered-noise burst: footsteps, splashes
  burst(freq, dur, vol, type = 'lowpass') {
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 2, dur + 0.05);
  }

  tone(freq, dur, vol, type = 'sine', glide = 0, when = 0) {
    const ctx = this.ctx, t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(freq * glide, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }

  thunder(dist) {
    if (!this.on) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.4 + dist * 0.05;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 140;
    const g = ctx.createGain(), v = Math.max(0.25, 1 - dist / 30) * 0.9;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.08);
    g.gain.setTargetAtTime(v * 0.5, t + 0.3, 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    src.connect(f).connect(g).connect(this.master); src.start(t, 0, 3.4);
  }

  chime() {
    if (!this.on) return;
    [880, 1318.5, 1760].forEach((f, i) => this.tone(f, 1.4, 0.06, 'sine', 0, i * 0.07));
  }

  // s: { riverDist, night, rain, moving, running, onBridge }
  update(dt, s) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime;
    const near = Math.max(0, 1 - s.riverDist / 14);
    this.river.gain.setTargetAtTime(0.05 + 0.32 * near * near, t, 0.3);
    this.rain.gain.setTargetAtTime(0.11 * s.rain, t, 0.5);
    this.rainLow.gain.setTargetAtTime(0.16 * s.rain, t, 0.5);

    if (s.moving) {
      this.stepT -= dt;
      if (this.stepT <= 0) {
        this.stepT = s.running ? 0.29 : 0.43;
        if (s.onBridge) this.burst(380, 0.09, 0.22, 'bandpass');     // hollow timber
        else this.burst(900 + Math.random() * 300, 0.07, 0.12);      // gravel and grass
      }
    } else this.stepT = 0.05;

    if (s.night > 0.5) {                                            // crickets
      this.cricketT -= dt;
      if (this.cricketT <= 0) {
        this.cricketT = 0.6 + Math.random() * 1.6;
        const f = 4200 + Math.random() * 600;
        for (let i = 0; i < 3; i++) this.tone(f, 0.04, 0.012 * s.night, 'square', 0, i * 0.07);
      }
    } else {                                                        // birds
      this.birdT -= dt;
      if (this.birdT <= 0) {
        this.birdT = 2.5 + Math.random() * 6;
        const f = 2400 + Math.random() * 1400;
        const n = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) this.tone(f * (1 + i * 0.06), 0.09, 0.02, 'sine', 1.35, i * 0.12);
      }
    }
  }
}

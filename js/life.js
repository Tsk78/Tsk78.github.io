import * as THREE from 'three';
import { CONFIG } from './config.js';
import { rawUniforms, surfaceGlyphs } from './ascii.js';
import { SHARED, heightAt, inWater, riverX, RIVER_HW, POND, addRipple, onBridge, BRIDGE } from './world.js';
import { lin, mixed } from './palette.js';

// Ambient life for the valley, in the world's glyph language: falling maple
// leaves near the trees, a flock of crows (bats at night) crossing the view,
// sparrows that land near him and scatter when he comes close, a grey heron
// fishing in the pond shallows, dragonflies over the water by day, and a grey
// horse grazing on the river bank. Phones get the leaves and one flock only.
//
// Everything but the horse is one instanced draw of camera-facing atlas glyphs
// in the glyph-effect scene (drawn after the ASCII composite, depth-tested by
// hand against the scene, like the rain and petals). The horse is a skinned,
// CC0 model (assets/life/horse.glb) printed with surface glyphs.
//
// Each creature is a small state machine. Decisions tick at 10 Hz; motion is
// integrated every frame. Creatures announce what they do with a window
// 'life' event ({ kind, x, z }) that js/audio.js can voice.
//
//   const life = createLife({ scene, fx, camera, knight, world, loader, ascii });
//   (it runs itself on requestAnimationFrame; life.dispose() stops it)

const TICK = 0.1;
const rnd = (() => { let s = 97531; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
const range = (a, b) => a + (b - a) * rnd();
// the ground, or the bridge's boards where it crosses the river
const groundY = (x, z) => (onBridge(x, z, -0.3) ? BRIDGE.deck(BRIDGE.local(x, z).s) : heightAt(x, z));
const emit = (kind, x, z) => dispatchEvent(new CustomEvent('life', { detail: { kind, x, z } }));

// ------------------------------------------------------------------ atlas
// Characters in IBM Plex Mono (the site's glyph face), then a few stroke
// drawings for wings, which no font has: a bird with wings up, level and
// down, and a bat's ragged wings open and folded.
const CHARS = '\\/|-_^v<>()o.,*x%&@=~\'`:;+e';
const STROKES = {
  b0: [[[0.04, 0.34], [0.24, 0.24], [0.5, 0.6], [0.76, 0.24], [0.96, 0.34]]],
  b1: [[[0.02, 0.52], [0.26, 0.45], [0.5, 0.6], [0.74, 0.45], [0.98, 0.52]]],
  b2: [[[0.06, 0.84], [0.26, 0.62], [0.5, 0.56], [0.74, 0.62], [0.94, 0.84]]],
  bat0: [[[0.02, 0.3], [0.14, 0.5], [0.24, 0.4], [0.34, 0.56], [0.5, 0.5], [0.66, 0.56], [0.76, 0.4], [0.86, 0.5], [0.98, 0.3]]],
  bat1: [[[0.12, 0.8], [0.26, 0.58], [0.4, 0.6], [0.5, 0.48], [0.6, 0.6], [0.74, 0.58], [0.88, 0.8]]],
};
const NAMES = [...CHARS, ...Object.keys(STROKES)];
const GI = Object.fromEntries(NAMES.map((c, i) => [c, i]));
const N_ATLAS = NAMES.length;

function atlas() {
  const s = 64, c = document.createElement('canvas');
  c.width = N_ATLAS * s; c.height = s;
  const g = c.getContext('2d');
  const font = `700 ${s * 0.9}px "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace`;
  const draw = () => {
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font;
    [...CHARS].forEach((ch, i) => g.fillText(ch, i * s + s / 2, s / 2 + s * 0.04));
    g.lineWidth = s * 0.085; g.lineCap = 'round'; g.lineJoin = 'round';
    Object.values(STROKES).forEach((st, k) => {
      const ox = (CHARS.length + k) * s;
      for (const line of st) { g.beginPath(); line.forEach(([u, v], j) => (j ? g.lineTo : g.moveTo).call(g, ox + u * s, v * s)); g.stroke(); }
    });
  };
  draw();
  const t = new THREE.CanvasTexture(c);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace;
  if (document.fonts && document.fonts.load) document.fonts.load(font).then(() => { draw(); t.needsUpdate = true; }).catch(() => {});
  return t;
}

// ------------------------------------------------------------ glyph sprites
// One instanced quad per glyph: world position, size (m), spin, glyph index,
// colour (linear, HDR allowed) and alpha. Written from the CPU each frame.
class Sprites {
  constructor(max, manualDepth) {
    this.max = max; this.n = 0;
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
    const attr = (k) => new THREE.InstancedBufferAttribute(new Float32Array(max * k), k).setUsage(THREE.DynamicDrawUsage);
    this.p = attr(4); this.c = attr(4);
    g.setAttribute('iP', this.p); g.setAttribute('iC', this.c);
    g.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { tA: { value: atlas() }, uN: { value: N_ATLAS }, tSceneDepth: rawUniforms.tSceneDepth, uScreen: rawUniforms.uScreen,
        uManual: { value: manualDepth ? 1 : 0 }, uFogColor: SHARED.uFogColor, uFogDensity: SHARED.uFogDensity },
      vertexShader: /* glsl */`
        attribute vec4 iP; attribute vec4 iC; varying vec2 vUv; varying vec4 vC; varying float vG; varying float vD;
        void main() {
          // iP.w packs glyph index (integer part) and spin (fraction of a turn)
          float gi = floor(iP.w); float a = fract(iP.w) * 6.2831853;
          float size = floor(iC.w) / 1000.0;
          vUv = uv; vG = gi; vC = vec4(iC.rgb, fract(iC.w) * 1.0001);
          vec4 mv = modelViewMatrix * vec4(iP.xyz, 1.0);
          float c = cos(a), s = sin(a);
          mv.xy += vec2(position.x * c - position.y * s, position.x * s + position.y * c) * size;
          vD = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tA, tSceneDepth; uniform float uN, uManual, uFogDensity; uniform vec2 uScreen; uniform vec3 uFogColor;
        varying vec2 vUv; varying vec4 vC; varying float vG; varying float vD;
        void main() {
          if (uManual > 0.5 && gl_FragCoord.z > texture2D(tSceneDepth, gl_FragCoord.xy / uScreen).x + 2e-5) discard;
          float g = texture2D(tA, vec2((vG + clamp(vUv.x, 0.0, 1.0)) / uN, vUv.y)).r;
          float a = g * vC.a;
          if (a < 0.04) discard;
          float f = 1.0 - exp(-uFogDensity * uFogDensity * vD * vD);
          gl_FragColor = vec4(mix(vC.rgb, uFogColor, clamp(f, 0.0, 1.0)), a);
        }`,
      transparent: true, depthWrite: false, depthTest: !manualDepth,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.userData.raw = true; this.mesh.userData.glyphFx = true;
  }
  begin() { this.n = 0; }
  // size in metres, spin in turns, col a THREE.Color (k scales it), alpha 0..1
  push(x, y, z, ch, size, col, k = 1, alpha = 1, spin = 0) {
    if (this.n >= this.max) return;
    const i = this.n++ * 4, p = this.p.array, c = this.c.array;
    p[i] = x; p[i + 1] = y; p[i + 2] = z; p[i + 3] = (GI[ch] ?? 0) + (((spin % 1) + 1) % 1) * 0.999;
    c[i] = col.r * k; c[i + 1] = col.g * k; c[i + 2] = col.b * k;
    c[i + 3] = Math.round(Math.max(0.01, size) * 1000) + Math.min(0.999, Math.max(0, alpha));
  }
  end() {
    this.mesh.geometry.instanceCount = this.n;
    this.p.needsUpdate = true; this.c.needsUpdate = true;
  }
}

// colours (palette roles: bone carries forms, ash the muted greys, haze the
// cool shadow, amber/ember/vermilion the warm accents, teal the water)
const COL = {
  crow: mixed('ash', 'haze', 0.35), bat: mixed('haze', 'moon', 0.45), sparrow: mixed('ash', 'amber', 0.18),
  heron: mixed('ash', 'moon', 0.3), heronHi: lin('bone'), beak: mixed('amber', 'ash', 0.35), leg: mixed('ash', 'haze', 0.5),
  fly: lin('teal'), wing: mixed('bone', 'teal', 0.3),
  leaves: [lin('ember'), lin('amber'), mixed('vermilion', 'ember', 0.5), mixed('amber', 'gold', 0.4)],
};

// ------------------------------------------------------------ the camera frame
const V = () => new THREE.Vector3();
const cam = { pos: V(), fwd: V(), right: V(), up: V(), tanV: 0.3, tanH: 0.5 };
function readCamera(camera) {
  camera.updateMatrixWorld();
  const e = camera.matrixWorld.elements;
  cam.pos.set(e[12], e[13], e[14]);
  cam.right.set(e[0], e[1], e[2]).normalize();
  cam.up.set(e[4], e[5], e[6]).normalize();
  cam.fwd.set(-e[8], -e[9], -e[10]).normalize();
  cam.tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  cam.tanH = cam.tanV * camera.aspect;
}
// the sight line through screen position sx, sy (-1..1), as a unit vector
const ray = (sx, sy, out) => out.copy(cam.fwd).addScaledVector(cam.right, sx * cam.tanH).addScaledVector(cam.up, sy * cam.tanV).normalize();
const onScreen = (p, m = 1) => {
  const v = V().subVectors(p, cam.pos), d = v.dot(cam.fwd);
  if (d < 0.5) return false;
  return Math.abs(v.dot(cam.right)) < cam.tanH * d * m && Math.abs(v.dot(cam.up)) < cam.tanV * d * m;
};

// ------------------------------------------------------------------ leaves
// Maple leaves let go of the crowns near him, flutter down with a spin, rest
// on the grass a while, or float off on the water.
function leaves(world, count) {
  const crowns = (world.canopies || []).filter((c) => c && c.c);
  const L = Array.from({ length: count }, () => ({ st: 'off', t: rnd() * 6, x: 0, y: 0, z: 0, ph: rnd() * 6.28, spin: rnd(), col: COL.leaves[Math.floor(rnd() * 4)], ch: rnd() < 0.6 ? '*' : rnd() < 0.5 ? '%' : '&' }));
  const spawn = (l, K) => {
    const near = crowns.filter((c) => Math.hypot(c.c.x - K.x, c.c.z - K.z) < 24);
    if (!near.length) { l.t = 2; return; }
    const c = near[Math.floor(rnd() * near.length)];
    const a = rnd() * 6.28, r = Math.sqrt(rnd()) * c.r;
    l.x = c.c.x + Math.cos(a) * r; l.z = c.c.z + Math.sin(a) * r; l.y = c.c.y + (rnd() - 0.6) * c.r * 0.8;
    l.st = 'fall'; l.t = 0; l.v = 0.45 + rnd() * 0.35;
  };
  return {
    tick(K) { for (const l of L) if (l.st === 'off' && (l.t -= TICK) <= 0) spawn(l, K); },
    frame(S, dt, t, lightK) {
      for (const l of L) {
        if (l.st === 'off') continue;
        l.t += dt;
        if (l.st === 'fall') {
          l.x += (Math.sin(t * 1.4 + l.ph) * 0.55 + 0.25) * dt; l.z += (Math.cos(t * 1.1 + l.ph) * 0.35 + 0.1) * dt;
          l.y -= l.v * (0.7 + 0.5 * Math.abs(Math.sin(t * 2.2 + l.ph))) * dt;   // flutters: slows as it tips
          l.spin += dt * 0.8;
          const wet = inWater(l.x, l.z, -0.2) && !onBridge(l.x, l.z);
          const gy = wet ? -0.26 : heightAt(l.x, l.z) + 0.03;
          if (l.y <= gy) { l.y = gy; l.st = wet ? 'float' : 'rest'; l.t = 0; if (wet) addRipple(l.x, l.z, 0.6); }
        } else if (l.st === 'float') {
          const sp = 0.8, slope = riverX(l.z + 0.5) - riverX(l.z - 0.5);
          if (Math.hypot(l.x - POND.x, l.z - POND.z) < POND.r) { l.z += 0.12 * dt; } else { l.z += sp * dt; l.x += slope * sp * dt; }
          l.spin += dt * 0.05;
          if (l.t > 14) l.st = 'off';
        } else if (l.t > 5) { l.st = 'off'; l.t = 1 + rnd() * 3; continue; }
        const fade = l.st === 'rest' ? Math.max(0, 1 - (l.t - 3.5) / 1.5) : l.st === 'float' ? Math.max(0, 1 - (l.t - 11) / 3) : Math.min(1, l.t * 2);
        S.push(l.x, l.y, l.z, l.ch, 0.16, l.col, 1.05 * lightK, 0.95 * fade, l.spin);
      }
    },
  };
}

// ------------------------------------------------------------------- flock
// Birds overhead, one scene at a time with an irregular wait between, never
// the same scene twice running (one V crossing every few seconds got dull):
//   v       a loose V of crows on a curved line across the view
//   kite    one bird circling high on a thermal ahead of him, then away
//   murmur  a far cloud of starlings folding and turning (day and dusk)
//   perch   a crow flies in and lands on a tree crown near him, flicks its
//           head, and leaves when he comes close
//   startle (any time) crows burst up from a crown he runs past
// At night: a few bats jinking (through the moon when it is in view), or one
// bat looping over him. Phones get the V, the kite and the bats.
function flock(phone, moon, world) {
  const F = { st: 'wait', t: range(4, 8), kind: '', last: '', u: 0, dur: 1, birds: [], bats: false, A: V(), B: V(), C: V(), c: V(), r: 1, s0: 0, cool: 0 };
  const _p = V(), _m = V(), _q = V(), along = V(), side = V();
  let K = null, speed = 0;
  const crowns = () => (world && world.canopies || []).filter((c) => c && c.c);
  // a point along the sight line through (sx, sy), h metres over his feet (or `far` out)
  const aim = (sx, sy, h, far = 18, lo = 9, hi = 26) => {
    ray(sx, sy, _m);
    const d = _m.y < -0.02 ? THREE.MathUtils.clamp((cam.pos.y - (K.y + h)) / -_m.y, lo, hi) : far;
    return _p.copy(cam.pos).addScaledVector(_m, d);
  };
  const crossing = (night) => {
    F.bats = night > 0.6;
    let sx = range(-0.3, 0.3), sy = range(0.3, 0.8), d = 0;
    if (F.bats && moon) {   // through the moon if it is on screen
      const v = _m.subVectors(moon.position, cam.pos), dd = v.dot(cam.fwd);
      if (dd > 1) { const mx = v.dot(cam.right) / (cam.tanH * dd), my = v.dot(cam.up) / (cam.tanV * dd); if (Math.abs(mx) < 0.9 && Math.abs(my) < 0.95) { sx = mx; sy = my; d = range(14, 20); } }
    }
    if (d) _p.copy(cam.pos).addScaledVector(ray(sx, sy, _m), d); else aim(sx, sy, range(5, 9));
    d = _p.distanceTo(cam.pos);
    const dir = rnd() < 0.5 ? -1 : 1, w = cam.tanH * d * 1.35;
    F.A.copy(_p).addScaledVector(cam.right, -dir * w).addScaledVector(cam.up, range(-1, 1) * d * 0.06);
    F.B.copy(_p).addScaledVector(cam.right, dir * w).addScaledVector(cam.up, range(-1, 1) * d * 0.06);
    // bow the line: up or down through the middle, and towards or away from him
    F.C.lerpVectors(F.A, F.B, 0.5).addScaledVector(cam.up, range(-0.12, 0.22) * d).addScaledVector(cam.fwd, range(-0.25, 0.25) * d);
    F.dur = F.A.distanceTo(F.B) / (F.bats ? 6.5 : range(7, 10));
    const n = F.bats ? 3 + Math.floor(rnd() * 3) : (phone ? 4 : 5) + Math.floor(rnd() * 4);
    F.birds = Array.from({ length: n }, (_, k) => {
      const sd = k % 2 ? 1 : -1, rank = Math.ceil(k / 2);
      return { back: rank * 0.9 + rnd() * 0.4, side: sd * rank * (0.7 + rnd() * 0.3), dy: (rnd() - 0.5) * 0.6, fp: rnd(), rate: range(2.6, 3.4) * (F.bats ? 2.4 : 1), j: rnd() * 6, w: range(0.3, 0.7) };
    });
    emit(F.bats ? 'bats' : 'crows', _p.x, _p.z);
  };
  const kite = (night) => {
    F.bats = night > 0.6;
    aim(range(-0.4, 0.4), range(0.1, 0.4), F.bats ? range(4, 6) : range(11, 16), 22, 10, 30);
    F.c.copy(_p); F.r = F.bats ? range(2.5, 4) : range(5, 8); F.s0 = rnd() * 6.28;
    F.dur = F.bats ? range(9, 13) : range(14, 20);
    F.birds = [{ fp: rnd(), rate: F.bats ? 7 : 2.4, j: rnd() * 6, dir: rnd() < 0.5 ? -1 : 1 }];
    if (!F.bats) emit('kite', _p.x, _p.z);
  };
  const murmur = () => {
    aim(range(-0.5, 0.5), range(0.35, 0.7), range(16, 24), 40, 28, 46);
    const dir = rnd() < 0.5 ? -1 : 1, d = _p.distanceTo(cam.pos), w = cam.tanH * d * 0.9;
    F.A.copy(_p).addScaledVector(cam.right, -dir * w); F.B.copy(_p).addScaledVector(cam.right, dir * w * 0.6).addScaledVector(cam.up, range(-0.05, 0.1) * d);
    F.dur = range(14, 20); F.r = range(3.5, 5.5);
    F.birds = Array.from({ length: 22 + Math.floor(rnd() * 10) }, () => ({ a: rnd() * 6.28, b: rnd() * 6.28, rr: Math.sqrt(rnd()), fp: rnd(), rate: range(5, 7), j: rnd() * 6 }));
  };
  // a crown in view, 7-22 m from him, for the crow to sit on
  const perchSpot = () => {
    const ok = crowns().filter((c) => { const d = Math.hypot(c.c.x - K.x, c.c.z - K.z); return d > 7 && d < 22 && onScreen(_q.set(c.c.x, c.c.y + c.r, c.c.z), 0.8); });
    return ok.length ? ok[Math.floor(rnd() * ok.length)] : null;
  };
  const perch = (c) => {
    F.c.set(c.c.x + range(-0.3, 0.3) * c.r, c.c.y + c.r * 0.85, c.c.z + range(-0.3, 0.3) * c.r);
    // in from the side of the view, a little higher than the crown
    const dir = rnd() < 0.5 ? -1 : 1, d = F.c.distanceTo(cam.pos);
    F.A.copy(F.c).addScaledVector(cam.right, dir * cam.tanH * d * 1.3).addScaledVector(cam.up, range(1, 3));
    F.dur = range(14, 26); F.u = 0;
    F.birds = [{ ph: 'in', t: 0, fly: F.A.distanceTo(F.c) / 6.5, face: -dir, fp: rnd(), rate: 3, j: rnd() * 6, look: 0 }];
  };
  const startle = (c) => {
    F.c.set(c.c.x, c.c.y + c.r * 0.6, c.c.z); F.dur = 3.2;
    F.birds = Array.from({ length: 6 + Math.floor(rnd() * 5) }, () => ({ dx: range(-1, 1), dz: range(-1, 1), up: range(2.5, 4.5), sp: range(3, 6), fp: rnd(), rate: range(4.5, 6), j: rnd() * 6, t0: rnd() * 0.5 }));
    emit('crows', c.c.x, c.c.z);
  };
  const begin = (kind, night) => {
    F.kind = kind; F.last = kind; F.u = 0; F.st = 'fly';
    if (kind === 'v') crossing(night); else if (kind === 'kite') kite(night); else if (kind === 'murmur') murmur();
  };
  const choose = (night) => {
    if (night > 0.6) return rnd() < 0.65 ? 'v' : 'kite';
    const opts = phone ? ['v', 'kite'] : ['v', 'kite', 'murmur', 'perch'];
    const pick = opts.filter((o) => o !== F.last && !(o === 'murmur' && night > 0.3));
    return pick[Math.floor(rnd() * pick.length)];
  };
  const bird = (S, x, y, z, ch, sz, lightK) => S.push(x, y, z, ch, sz, F.bats ? COL.bat : COL.crow, (F.bats ? 0.75 : 0.85) * lightK, 0.95);
  const wing = (b, t, glideIf = 0.4) => {
    const ph = (t * b.rate + b.fp) % 1;
    if (F.bats) return ph < 0.5 ? 'bat0' : 'bat1';
    return Math.sin(t * 0.9 + b.j) > glideIf ? 'b1' : ['b0', 'b1', 'b2', 'b1'][Math.floor(ph * 4)];
  };
  return {
    tick(k, night, sp) {
      K = k; speed = sp || 0; F.cool = Math.max(0, F.cool - TICK);
      // he runs past a crown: whatever is up there takes off
      if (!phone && night < 0.6 && speed > 3.2 && F.cool <= 0 && (F.st === 'wait' || F.kind === 'perch')) {
        const c = crowns().find((q) => Math.hypot(q.c.x - K.x, q.c.z - K.z) < q.r + 4 && onScreen(_q.copy(q.c)));
        if (c) { F.kind = 'startle'; F.u = 0; F.st = 'fly'; F.cool = 25; startle(c); return; }
      }
      if (F.st !== 'wait' || (F.t -= TICK) > 0) return;
      let kind = choose(night);
      if (kind === 'perch') { const c = perchSpot(); if (c) { F.kind = 'perch'; F.last = 'perch'; F.st = 'fly'; perch(c); return; } kind = 'v'; }
      begin(kind, night);
    },
    frame(S, dt, t, lightK) {
      if (F.st !== 'fly' || !K) return;
      F.u += dt / F.dur;
      const done = () => { F.st = 'wait'; F.t = range(9, 22); };
      if (F.kind === 'v') {
        if (F.u >= 1) return done();
        const u = F.u, iu = 1 - u;
        _p.set(0, 0, 0).addScaledVector(F.A, iu * iu).addScaledVector(F.C, 2 * u * iu).addScaledVector(F.B, u * u);
        along.set(0, 0, 0).addScaledVector(F.A, -2 * iu).addScaledVector(F.C, 2 * (iu - u)).addScaledVector(F.B, 2 * u).normalize();
        side.crossVectors(along, cam.fwd).normalize();
        for (const b of F.birds) {
          const weave = Math.sin(t * b.w + b.j) * 0.35;   // the V breathes: each bird drifts in its slot
          const x = _p.x - along.x * b.back + side.x * (b.side + weave), z = _p.z - along.z * b.back + side.z * (b.side + weave);
          let y = _p.y - along.y * b.back + side.y * b.side + b.dy + Math.sin(t * 0.7 + b.j) * 0.15;
          let jx = 0;
          if (F.bats) { y += Math.sin(t * 5 + b.j) * 0.5; jx = Math.sin(t * 3.3 + b.j * 2) * 0.6; }
          bird(S, x + cam.right.x * jx, y, z + cam.right.z * jx, wing(b, t), F.bats ? 0.42 : 0.55, lightK);
        }
      } else if (F.kind === 'kite') {
        const b = F.birds[0];
        // circles, rising, then the last fifth slides off down-wind
        const out = Math.max(0, (F.u - 0.8) / 0.2);
        if (F.u >= 1) return done();
        const a = F.s0 + b.dir * t * (F.bats ? 1.6 : 0.42);
        const x = F.c.x + Math.cos(a) * F.r + out * out * 30, z = F.c.z + Math.sin(a) * F.r * 0.8, y = F.c.y + F.u * (F.bats ? 0.5 : 3) + Math.sin(a * 2) * 0.3 + out * 4;
        bird(S, x, y, z, F.bats ? wing(b, t) : (Math.sin(t * 0.5 + b.j) > -0.7 ? 'b1' : wing(b, t, 2)), F.bats ? 0.42 : 0.7, lightK);
      } else if (F.kind === 'murmur') {
        if (F.u >= 1) return done();
        const fade = Math.min(1, F.u * 6, (1 - F.u) * 6);
        _p.lerpVectors(F.A, F.B, F.u);
        // a cloud that stretches, folds and turns as one
        const rot = t * 0.35, sx = 1.4 + Math.sin(t * 0.5) * 0.8, sy = 0.5 + Math.sin(t * 0.37 + 1) * 0.3, sz = 1 + Math.cos(t * 0.43) * 0.5;
        for (const b of F.birds) {
          const a = b.a + Math.sin(t * 0.6 + b.j) * 0.6, e = b.b + t * 0.25;
          let lx = Math.cos(a) * Math.cos(e) * b.rr * F.r * sx, ly = Math.sin(e) * b.rr * F.r * sy, lz = Math.sin(a) * Math.cos(e) * b.rr * F.r * sz;
          const cx = lx * Math.cos(rot) - lz * Math.sin(rot); lz = lx * Math.sin(rot) + lz * Math.cos(rot); lx = cx;
          const ph = (t * b.rate + b.fp) % 1;
          S.push(_p.x + lx, _p.y + ly + Math.sin(lx * 0.4 + t) * 0.6, _p.z + lz, ['b0', 'b1', 'b2', 'b1'][Math.floor(ph * 4)], 0.3, COL.crow, 0.7 * lightK * fade, 0.95);
        }
      } else if (F.kind === 'perch') {
        const b = F.birds[0]; b.t += dt;
        const dk = Math.hypot(F.c.x - K.x, F.c.z - K.z);
        if (b.ph === 'in') {
          const u = Math.min(1, b.t / b.fly), e = 1 - (1 - u) * (1 - u);
          _p.lerpVectors(F.A, F.c, e); _p.y += Math.sin(u * Math.PI) * 0.8;
          bird(S, _p.x, _p.y, _p.z, u > 0.8 ? 'b0' : wing(b, t, 2), 0.55, lightK);
          if (u >= 1) { b.ph = 'sit'; b.t = 0; emit('crows', F.c.x, F.c.z); }
        } else if (b.ph === 'sit') {
          if (b.t > F.dur || dk < 6 || speed > 3.2) { b.ph = 'off'; b.t = 0; F.A.copy(F.c).add(_q.set(range(-1, 1), 0, range(-1, 1)).normalize().multiplyScalar(18)).setY(F.c.y + 7); emit('crows', F.c.x, F.c.z); }
          // sits: a body and a beak that turns now and then, a hop now and then
          if (rnd() < dt * 0.5) b.face = -b.face;
          const hop = Math.max(0, Math.sin(b.t * 3.1)) > 0.995 ? 0.08 : 0;
          const fx = cam.right.x * b.face * 0.12, fz = cam.right.z * b.face * 0.12;
          S.push(F.c.x, F.c.y + 0.12 + hop, F.c.z, '@', 0.26, COL.crow, 0.9 * lightK, 0.95);
          S.push(F.c.x + fx, F.c.y + 0.16 + hop, F.c.z + fz, b.face > 0 ? '>' : '<', 0.14, COL.beak, 0.9 * lightK, 0.95);
        } else {
          const u = Math.min(1, b.t / 2.6);
          _p.lerpVectors(F.c, F.A, u * u);
          bird(S, _p.x, _p.y, _p.z, wing(b, t, 2), 0.55, lightK);
          if (u >= 1) return done();
        }
      } else if (F.kind === 'startle') {
        if (F.u >= 1) return done();
        const T = F.u * F.dur;
        for (const b of F.birds) {
          const tt = Math.max(0, T - b.t0); if (tt <= 0) continue;
          const x = F.c.x + b.dx * b.sp * tt, z = F.c.z + b.dz * b.sp * tt, y = F.c.y + b.up * tt - 0.15 * tt * tt;
          bird(S, x, y, z, wing(b, t, 2), 0.5, lightK * Math.min(1, (1 - F.u) * 4));
        }
      }
    },
  };
}

// ---------------------------------------------------------------- sparrows
// Small birds that drop in a few metres from him (in view), peck and hop,
// and scatter when he comes close or breaks into a run. At night the same
// little flight hunts moths instead: two bats jinking over the grass.
function sparrows(n) {
  const B = Array.from({ length: n }, (_, i) => ({ st: 'away', t: 1 + i * 1.3 + rnd() * 2, p: V(), from: V(), to: V(), u: 0, dur: 1, hop: 0, peck: 0, fp: rnd(), face: 1, ph: rnd() * 6 }));
  const _q = V();
  const pickLanding = (K, out, hunt = false) => {
    for (let k = 0; k < 24; k++) {
      // a sight line through the lower half of the frame, down to the ground
      ray(range(-0.65, 0.65), range(-0.65, 0.1), _q);
      if (_q.y > -0.05) continue;
      let h = K.y;
      for (let j = 0; j < 3; j++) { const s = (cam.pos.y - h) / -_q.y; out.copy(cam.pos).addScaledVector(_q, s); h = heightAt(out.x, out.z); }
      out.y = h;
      const dk = Math.hypot(out.x - K.x, out.z - K.z);
      if (dk < 2.8 || dk > 12) continue;
      if (hunt) return true;   // bats hunt over anything, water included
      if (onBridge(out.x, out.z, -0.3)) { out.y = groundY(out.x, out.z); return true; }   // on the bridge's boards
      if (!inWater(out.x, out.z, 0.6) && !onBridge(out.x, out.z, 0.5)) return true;
    }
    return false;
  };
  return {
    tick(K, night, kSpeed) {
      for (const b of B) {
        const dk = Math.hypot(b.p.x - K.x, b.p.z - K.z);
        if (night > 0.6 && b.st !== 'away' && b.st !== 'flee' && b.st !== 'hunt') { b.st = 'flee'; }
        if (b.st === 'away' && (b.t -= TICK) <= 0) {
          if (night > 0.6) {   // bats: hunt over the grass ahead of him
            if (!pickLanding(K, b.to, true)) { b.t = 1; continue; }
            b.p.copy(b.to).add(_q.set(range(-3, 3), 6, range(-3, 3))); b.st = 'hunt'; b.t = range(8, 14);
            continue;
          }
          if (!pickLanding(K, b.to)) { b.t = 1; continue; }
          b.from.copy(b.to).addScaledVector(cam.right, (rnd() < 0.5 ? -1 : 1) * range(5, 8)).add(_q.set(0, range(3, 5), 0));
          b.p.copy(b.from); b.u = 0; b.dur = b.from.distanceTo(b.to) / 5; b.st = 'in';
          b.face = Math.sign((b.to.x - b.from.x) * cam.right.x + (b.to.z - b.from.z) * cam.right.z) || 1;
        } else if (b.st === 'peck') {
          b.t -= TICK;
          if (dk < 2.4 || (kSpeed > 2.6 && dk < 5) || b.t <= 0) {
            b.st = 'flee'; b.u = 0; b.from.copy(b.p);
            const ax = b.p.x - K.x, az = b.p.z - K.z, l = Math.hypot(ax, az) || 1;
            b.to.set(b.p.x + (ax / l) * 9, b.p.y + 6, b.p.z + (az / l) * 9);
            b.dur = 1.6; b.face = Math.sign(ax * cam.right.x + az * cam.right.z) || 1;
            emit('flutter', b.p.x, b.p.z);
          } else if (b.hop <= 0 && rnd() < 0.12) {   // hop a little way
            b.hop = 0.22; b.from.copy(b.p);
            const a = rnd() * 6.28; b.to.set(b.p.x + Math.cos(a) * 0.3, 0, b.p.z + Math.sin(a) * 0.3); b.to.y = groundY(b.to.x, b.to.z);
            if (Math.abs(Math.cos(a) * cam.right.x + Math.sin(a) * cam.right.z) > 0.3) b.face = Math.sign(Math.cos(a) * cam.right.x + Math.sin(a) * cam.right.z);
          } else if (b.peck <= 0 && rnd() < 0.25) b.peck = 0.3;
        } else if (b.st === 'hunt' && ((b.t -= TICK) <= 0 || night < 0.5)) { b.st = 'away'; b.t = range(2, 4); }
      }
    },
    frame(S, dt, t, lightK) {
      for (const b of B) {
        if (b.st === 'away') continue;
        let ch = 'o', sz = 0.2, flying = false;
        if (b.st === 'in' || b.st === 'flee') {
          b.u += dt / b.dur;
          const u = Math.min(1, b.u), e = b.st === 'in' ? 1 - (1 - u) * (1 - u) : u * u;
          b.p.lerpVectors(b.from, b.to, e);
          if (b.st === 'in') b.p.y += Math.sin(u * Math.PI) * 0.6;
          flying = true;
          if (b.u >= 1) {
            if (b.st === 'in') { b.st = 'peck'; b.t = range(7, 14); b.p.copy(b.to); emit('land', b.p.x, b.p.z); }
            else { b.st = 'away'; b.t = range(2, 5); continue; }
          }
        } else if (b.st === 'hunt') {
          b.p.x += Math.sin(t * 2.1 + b.ph) * 3.2 * dt + Math.cos(t * 3.7 + b.ph * 2) * 1.5 * dt;
          b.p.z += Math.cos(t * 1.7 + b.ph) * 3.2 * dt;
          b.p.y += (heightAt(b.p.x, b.p.z) + 2.4 + Math.sin(t * 4 + b.ph) * 0.8 - b.p.y) * Math.min(1, dt * 2);
          const ph = (t * 7 + b.fp) % 1;
          S.push(b.p.x, b.p.y, b.p.z, ph < 0.5 ? 'bat0' : 'bat1', 0.3, COL.bat, 0.8 * lightK, 0.9);
          continue;
        } else {
          if (b.hop > 0) { b.hop -= dt; const u = 1 - Math.max(0, b.hop) / 0.22; b.p.lerpVectors(b.from, b.to, u); b.p.y += Math.sin(u * Math.PI) * 0.12; }
          if (b.peck > 0) b.peck -= dt;
        }
        if (flying) {
          const ph = (t * 9 + b.fp) % 1;
          S.push(b.p.x, b.p.y + 0.15, b.p.z, ['b0', 'b1', 'b2', 'b1'][Math.floor(ph * 4)], 0.3, COL.sparrow, 0.9 * lightK, 0.95);
        } else {
          // body, head and tail: 'o' with a dot head that dips to peck
          const r = cam.right, f = b.face, y = b.p.y + 0.09;
          S.push(b.p.x, y, b.p.z, ch, sz, COL.sparrow, 0.9 * lightK, 0.95);
          const hy = b.peck > 0 ? -0.07 : 0.06;
          S.push(b.p.x + r.x * f * 0.09, y + hy, b.p.z + r.z * f * 0.09, '.', 0.2, COL.sparrow, 1.0 * lightK, 0.95);
          S.push(b.p.x - r.x * f * 0.1, y + 0.03, b.p.z - r.z * f * 0.1, f > 0 ? '/' : '\\', 0.12, COL.sparrow, 0.8 * lightK, 0.9);
        }
      }
    },
  };
}

// ------------------------------------------------------------------- heron
// A grey heron in the pond shallows: stands, stalks a few steps, strikes at a
// fish (a ripple where the beak goes in), and lifts off to the far shore when
// he comes within reach, gliding back later.
function heron() {
  const spots = [150, 130, 112, 170].map((deg) => { const a = THREE.MathUtils.degToRad(deg), r = POND.r - 1.1; return new THREE.Vector3(POND.x + Math.cos(a) * r, -0.42, POND.z + Math.sin(a) * r); });
  const far = [new THREE.Vector3(POND.x + 2.6, -0.42, POND.z + 1.6), new THREE.Vector3(POND.x + 1.8, -0.42, POND.z + 2.8)];
  const H = { st: 'stand', t: 3, p: spots[0].clone(), from: V(), to: V(), u: 0, dur: 1, face: 1, dir: V(1, 0, 0), strikeT: 0, alert: 0, home: 0 };
  const faceTo = (x, z) => { H.dir.set(x - H.p.x, 0, z - H.p.z).normalize(); };
  return {
    tick(K) {
      const dk = Math.hypot(H.p.x - K.x, H.p.z - K.z);
      H.alert = dk < 3.6 ? 1 : 0;
      if ((H.st === 'stand' || H.st === 'stalk') && dk < 2.6) {
        const list = [...spots, ...far].filter((s) => Math.hypot(s.x - K.x, s.z - K.z) > 5);
        const to = list[Math.floor(rnd() * list.length)] || far[0];
        H.st = 'fly'; H.from.copy(H.p); H.to.copy(to); H.u = 0; H.dur = Math.max(1.5, H.p.distanceTo(to) / 3.2); faceTo(to.x, to.z);
        emit('heron', H.p.x, H.p.z); return;
      }
      if (H.st === 'stand' && (H.t -= TICK) <= 0) {
        const r = rnd();
        if (r < 0.35 && !H.alert) { H.st = 'strike'; H.strikeT = 0; }
        else if (r < 0.8) {
          const s = spots[Math.floor(rnd() * spots.length)];
          if (Math.hypot(s.x - K.x, s.z - K.z) < 3) { H.t = 1.5; return; }
          H.st = 'stalk'; H.from.copy(H.p); H.to.copy(s); H.u = 0; H.dur = Math.max(1, H.p.distanceTo(s) / 0.35); faceTo(s.x, s.z);
        } else { H.t = range(2, 4); faceTo(H.p.x + range(-1, 1), H.p.z + range(-1, 1)); }
      }
    },
    frame(S, dt, t, lightK) {
      const fx = H.dir.x * cam.right.x + H.dir.z * cam.right.z;
      if (Math.abs(fx) > 0.2) H.face += (Math.sign(fx) - H.face) * Math.min(1, dt * 6);
      const f = H.face >= 0 ? 1 : -1, r = cam.right;
      let neck = H.alert ? 0.12 : 0, lean = 0, beakDown = 0, legs = true, wings = null;
      if (H.st === 'stalk') {
        H.u += dt / H.dur;
        const step = Math.floor(H.u * H.dur * 1.6) % 2;   // slow, deliberate steps
        H.p.lerpVectors(H.from, H.to, Math.min(1, H.u)); lean = 0.04; neck -= 0.06;
        if (step) H.p.y += 0.01;
        if (H.u >= 1) { H.st = 'stand'; H.t = range(3, 6); }
      } else if (H.st === 'strike') {
        H.strikeT += dt;
        const k = H.strikeT < 0.6 ? H.strikeT / 0.6 : H.strikeT < 0.85 ? 1 : Math.max(0, 1 - (H.strikeT - 0.85) / 0.8);
        beakDown = H.strikeT < 0.45 ? -0.2 * (H.strikeT / 0.45) : k;   // draws back, then darts
        if (H.strikeT >= 0.6 && !H.splashed) { H.splashed = true; addRipple(H.p.x + H.dir.x * 0.5, H.p.z + H.dir.z * 0.5, 1.2); emit('strike', H.p.x, H.p.z); }
        if (H.strikeT > 1.8) { H.st = 'stand'; H.t = range(3, 7); H.splashed = false; }
      } else if (H.st === 'fly') {
        H.u += dt / H.dur;
        const u = Math.min(1, H.u);
        H.p.lerpVectors(H.from, H.to, u); H.p.y += Math.sin(u * Math.PI) * 2.2 + 0.3 * Math.min(1, u * 8) * Math.min(1, (1 - u) * 8);
        legs = false; wings = ['b0', 'b1', 'b2', 'b1'][Math.floor((t * 2.2) % 1 * 4)];
        if (H.u >= 1) { H.st = 'stand'; H.t = range(4, 8); H.p.copy(H.to); }
      } else if (H.alert) neck += 0.04 * Math.sin(t * 2);
      const x = H.p.x, y = H.p.y, z = H.p.z;
      const P = (dx, dy, ch, sz, col, k, a = 0.95) => S.push(x + r.x * f * dx, y + dy, z + r.z * f * dx, ch, sz, col, k * lightK, a);
      const mir = (ch) => (f > 0 ? ch : ({ '/': '\\', '\\': '/', '<': '>', '>': '<', '(': ')', ')': '(' }[ch] || ch));
      if (wings) {   // in flight: broad slow wings, neck folded, legs trailing
        P(0, 0.55, wings, 1.1, COL.heron, 0.95);
        P(0.3, 0.6, mir('<'), 0.22, COL.heronHi, 0.9);
        P(-0.45, 0.52, '-', 0.3, COL.leg, 0.8);
        return;
      }
      if (legs) { P(0, 0.12, '|', 0.26, COL.leg, 0.75); P(0.03, 0.32, '|', 0.24, COL.leg, 0.75); }
      P(-0.02 + lean, 0.52, '@', 0.34, COL.heron, 0.95);
      P(-0.22 + lean, 0.47, mir('/'), 0.2, COL.heron, 0.8);
      if (beakDown > 0.05) {   // the dart: neck and beak go forward and down to the water
        const d = beakDown;
        P(0.18 + 0.16 * d, 0.66 - 0.18 * d, mir('\\'), 0.24, COL.heron, 0.95);
        P(0.3 + 0.2 * d, 0.68 - 0.36 * d, 'o', 0.13, COL.heronHi, 1.0);
        P(0.42 + 0.22 * d, 0.64 - 0.44 * d, mir('\\'), 0.16, COL.beak, 0.95);
      } else {
        const pull = Math.min(0, beakDown) ;
        P(0.12 + pull * 0.3, 0.74 + neck, mir(')'), 0.26, COL.heron, 0.95);
        P(0.15 + pull * 0.5, 0.92 + neck, 'o', 0.13, COL.heronHi, 1.0);
        P(0.29 + pull * 0.5, 0.91 + neck, '-', 0.17, COL.beak, 0.95);
        P(0.05 + pull * 0.5, 0.96 + neck, mir('`'), 0.1, COL.heronHi, 0.7);   // the black crest
      }
    },
  };
}

// --------------------------------------------------------------- dragonflies
// By day and into the dusk, over the water nearest him: hover, dart, hover.
function dragonflies(n) {
  const D = Array.from({ length: n }, () => ({ p: V(), to: V(), from: V(), st: 'off', t: rnd(), u: 0 }));
  const _w = V();
  const water = (K, out) => {   // a point over the water near him
    for (let k = 0; k < 10; k++) {
      const a = rnd() * 6.28, d = range(1.5, 9);
      const x = K.x + Math.cos(a) * d, z = K.z + Math.sin(a) * d;
      if (inWater(x, z, -0.4) && !onBridge(x, z, 0.4)) { out.set(x, range(0.15, 0.9), z); return true; }
    }
    // the nearest river point
    const z = K.z, x = riverX(z);
    if (Math.abs(K.x - x) < 10 && z > POND.z) { out.set(x + range(-1, 1), range(0.2, 0.8), z + range(-2, 2)); return true; }
    if (Math.hypot(K.x - POND.x, K.z - POND.z) < 14) { out.set(POND.x + range(-2.5, 2.5), range(0.2, 0.8), POND.z + range(-2.5, 2.5)); return true; }
    return false;
  };
  return {
    tick(K, night) {
      for (const d of D) {
        if (night > 0.55) { d.st = 'off'; continue; }   // day and dusk: they hunt into the evening
        if (d.st === 'off') { if (water(K, d.p)) { d.st = 'hover'; d.t = range(0.4, 1.5); } continue; }
        if (Math.hypot(d.p.x - K.x, d.p.z - K.z) > 16) { d.st = 'off'; continue; }
        if (d.st === 'hover' && (d.t -= TICK) <= 0) {
          d.from.copy(d.p);
          if (!water(K, _w) || _w.distanceTo(d.p) > 4) _w.copy(d.p).add(V().set(range(-1.2, 1.2), range(-0.2, 0.3), range(-1.2, 1.2)));
          d.to.copy(_w); d.to.y = Math.max(0.15, Math.min(1.1, d.to.y)); d.u = 0; d.st = 'dart';
        }
      }
    },
    frame(S, dt, t, lightK) {
      for (const d of D) {
        if (d.st === 'off') continue;
        if (d.st === 'dart') {
          d.u += dt / 0.22;
          const u = Math.min(1, d.u), e = u * u * (3 - 2 * u);
          d.p.lerpVectors(d.from, d.to, e);
          if (d.u >= 1) { d.st = 'hover'; d.t = range(0.6, 2.2); }
        }
        const jx = Math.sin(t * 13 + d.u * 7) * 0.02, jy = Math.sin(t * 17) * 0.02;
        const y = d.p.y + (heightAt(d.p.x, d.p.z) < -0.2 ? -0.25 : 0);
        S.push(d.p.x + jx, y + jy, d.p.z, '-', 0.2, COL.fly, 1.2 * lightK, 0.95);
        S.push(d.p.x + jx, y + jy + 0.04, d.p.z, Math.sin(t * 60) > 0 ? 'x' : '+', 0.16, COL.wing, 0.8 * lightK, 0.55);
      }
    },
  };
}

// ------------------------------------------------------------------- horse
// A grey horse in the open meadow across the river from the market, by the
// bridge. Grazes (shifting its weight now and then), lifts its head when he
// comes within 5 m and walks off to another spot when he comes within 3 m.
// (The banks right by the market are the hall, its stalls and trees: spots
// there put the horse under the hall. These are mapped against the obstacles:
// two clearings east of the river, the first used if it has room.)
const GRAZE = [
  [{ x: 17.2, z: 4.0 }, { x: 19.4, z: 5.2 }, { x: 20.2, z: 3.4 }, { x: 18.6, z: 6.6 }],
  [{ x: 20.0, z: -4.0 }, { x: 21.0, z: -5.6 }, { x: 19.6, z: -2.6 }],
];
const HORSE_H = +(new URLSearchParams(location.search).get('horseh') || 1.5);   // m, ground to ears (?horseh= to try others; the knight is 1.86)
function horse(scene, loader, world) {
  // graze spots clear of buildings, trees and rocks
  const clear = (s) => !inWater(s.x, s.z, 0.8) && !(world.obstacles || []).some((o) => Math.hypot(o.x - s.x, o.z - s.z) < o.r + 1.4);
  const SPOTS = GRAZE.map((g) => g.filter(clear)).find((g) => g.length >= 2);
  if (!SPOTS) return null;   // nowhere open enough: no horse rather than one inside a building
  const H = { ready: false, st: 'graze', t: 4, pos: new THREE.Vector2(SPOTS[1].x, SPOTS[1].z), yaw: 0.4, to: null, act: {}, cur: null };
  loader.loadAsync('assets/life/horse.glb').then((g) => {
    const root = g.scene;
    // precise: the skinned mesh's posed vertices (the loose box of a skinned
    // model can come out short, which scaled the horse up to a giant)
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root, true);
    const s = HORSE_H / Math.max(0.01, box.max.y - box.min.y);   // to the ears, as tall as his shoulder
    root.scale.setScalar(s);
    root.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      for (const x of [].concat(m.material)) {
        const n = (x.name || '').toLowerCase();
        // drawn like the rest of the valley: a dark coat that the glyphs write
        // over in bone (a flat light-grey coat read as an untextured model
        // next to the inked buildings), ink mane and hooves, ash socks and blaze
        x.color.copy(n.includes('hoof') || n.includes('hooves') || n.includes('eye_black') || n.includes('hair') ? lin('ink') : n.includes('muzzle') ? mixed('ink', 'ash', 0.25) : n.includes('light') ? mixed('ash', 'bone', 0.25) : mixed('ink', 'ash', 0.42));
        x.roughness = 0.9; x.metalness = 0; x.flatShading = false;
        x.userData.sgKind = 0;   // the landmarks' vocabulary (kind 3 is the hero's armour plates)
        surfaceGlyphs(x, CONFIG.look2.glyph.landmark * 0.75, 1.0, m);
      }
    });
    H.group = new THREE.Group(); H.group.add(root); scene.add(H.group);
    H.mixer = new THREE.AnimationMixer(root);
    for (const c of g.animations) H.act[c.name] = H.mixer.clipAction(c);
    H.walkSpeed = 1.1 * HORSE_H / 1.75;   // m/s at which the walk clip's hooves stay put (scaled to this size)
    play('Eating', 0);
    H.ready = true;
  }).catch((e) => console.warn('horse', e));
  function play(name, fade = 0.5) {
    const a = H.act[name];
    if (!a || H.cur === a) return;
    a.reset().play();
    if (H.cur) H.cur.crossFadeTo(a, fade, false); else a.setEffectiveWeight(1);
    H.cur = a;
  }
  return {
    tick(K) {
      if (!H.ready) return;
      const dk = Math.hypot(K.x - H.pos.x, K.z - H.pos.y);
      if (H.st !== 'walk' && dk < 3) {
        const spots = SPOTS.filter((s) => Math.hypot(s.x - K.x, s.z - K.z) > 5.5);
        const s = spots.sort((a, b) => Math.hypot(a.x - H.pos.x, a.z - H.pos.y) - Math.hypot(b.x - H.pos.x, b.z - H.pos.y))[0];
        if (s) { H.to = new THREE.Vector2(s.x + range(-0.6, 0.6), s.z + range(-0.6, 0.6)); H.st = 'walk'; play('Walk', 0.4); emit('horse', H.pos.x, H.pos.y); }
        return;
      }
      if (H.st === 'graze' && dk < 5) { H.st = 'alert'; play('Idle', 0.6); emit('snort', H.pos.x, H.pos.y); return; }
      if (H.st === 'alert' && dk > 6.5) { H.st = 'graze'; play('Eating', 0.8); H.t = range(6, 12); return; }
      if (H.st === 'graze' && (H.t -= TICK) <= 0) { H.st = 'shift'; H.t = range(2.5, 4); play('Idle', 0.7); }
      else if (H.st === 'shift' && (H.t -= TICK) <= 0) { H.st = 'graze'; H.t = range(7, 14); play('Eating', 0.7); }
    },
    frame(dt, K) {
      if (!H.ready) return;
      let wantYaw = H.yaw;
      if (H.st === 'walk' && H.to) {
        const dx = H.to.x - H.pos.x, dz = H.to.y - H.pos.y, d = Math.hypot(dx, dz);
        wantYaw = Math.atan2(dx, dz);
        const step = Math.min(d, H.walkSpeed * dt * Math.max(0, Math.cos(wantYaw - H.yaw)));
        H.pos.x += (dx / (d || 1)) * step; H.pos.y += (dz / (d || 1)) * step;
        if (d < 0.15) { H.st = 'graze'; H.t = range(6, 12); play('Eating', 0.6); }
      } else if (H.st === 'alert') wantYaw = Math.atan2(K.x - H.pos.x, K.z - H.pos.y);
      let dy = wantYaw - H.yaw; dy -= Math.round(dy / (Math.PI * 2)) * Math.PI * 2;
      H.yaw += dy * Math.min(1, dt * (H.st === 'alert' ? 1.2 : 2));
      H.group.position.set(H.pos.x, heightAt(H.pos.x, H.pos.y) - 0.02, H.pos.y);
      H.group.rotation.y = H.yaw;
      H.mixer.update(dt);
    },
    spots: SPOTS,
    get state() { return H.st; },
    get pos() { return H.pos; },
  };
}

// ------------------------------------------------------------------- setup
export function createLife({ scene, fx, camera, knight, world, loader, ascii }) {
  const phone = CONFIG.mobile;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const manual = fx !== scene;
  const S = new Sprites(phone ? 160 : 420, manual);
  fx.add(S.mesh);
  const parts = { leaves: leaves(world, phone ? 22 : 46), flock: flock(phone, world.env && world.env.moonMesh, world) };
  if (!phone) Object.assign(parts, { sparrows: sparrows(3), heron: heron(), dragonflies: dragonflies(4) });
  const H = !phone && loader && !new URLSearchParams(location.search).has('nohorse') ? horse(scene, loader, world) : null;
  let acc = 0, last = performance.now(), t = 0, raf = 0;
  const K = V(), seen = {};
  // one step of the simulation; watch: note which creatures are on screen
  function step(dt, watch, view = null) {
    t += dt;
    if (view) { K.copy(view.k); readCamera(view.cam); } else { K.copy(knight.group.position); readCamera(camera); }
    // how deep into the night: 0 by day and at dusk (the sun just under the
    // horizon), 1 once it is well down; crows and sparrows give way to bats
    const night = THREE.MathUtils.smoothstep(-SHARED.uSunDir.value.y, 0.15, 0.35);
    const lightK = 0.75 + 0.25 * Math.min(1.5, SHARED.uLight.value);
    acc += dt;
    while (acc >= TICK) {
      acc -= TICK;
      for (const [k, p] of Object.entries(parts)) { if (still && (k === 'flock' || k === 'leaves')) continue; p.tick(K, night, knight.speed || 0); }
      if (H) H.tick(K);
    }
    S.begin();
    for (const [k, p] of Object.entries(parts)) {
      if (still && (k === 'flock' || k === 'leaves')) continue;
      const n0 = S.n;
      p.frame(S, still ? dt * 0.4 : dt, t, lightK);
      if (watch) {
        let on = 0; const a = S.p.array, q = V();
        for (let i = n0; i < S.n; i++) if (onScreen(q.set(a[i * 4], a[i * 4 + 1], a[i * 4 + 2]))) on++;
        if (on) { const w = seen[k] || (seen[k] = { frames: 0, maxGlyphs: 0 }); w.frames++; w.maxGlyphs = Math.max(w.maxGlyphs, on); }
      }
    }
    S.end();
    if (H) {
      H.frame(dt, K);
      if (watch && H.pos && onScreen(V().set(H.pos.x, heightAt(H.pos.x, H.pos.y) + 1, H.pos.y))) { const w = seen.horse || (seen.horse = { frames: 0, states: [] }); w.frames++; if (!w.states.includes(H.state)) w.states.push(H.state); }
    }
  }
  function loop(now) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
    step(dt, false);
  }
  raf = requestAnimationFrame(loop);
  const api = {
    sprites: S, parts, horse: H,
    census() { const r = (v) => [+v.x.toFixed(1), +v.y.toFixed(1), +v.z.toFixed(1)]; return { glyphs: S.n, night: +THREE.MathUtils.smoothstep(-SHARED.uSunDir.value.y, 0.15, 0.35).toFixed(2), sunY: +SHARED.uSunDir.value.y.toFixed(3), horse: H ? H.state : null, spots: H ? H.spots.map((s) => [+s.x.toFixed(1), s.z]) : null, cam: r(cam.pos), fwd: r(cam.fwd) }; },
    // for tests on slow machines: run the creatures for sec seconds (no
    // rendering) from where the camera is now, and report which of them were
    // on screen and for how many of the 30 Hz steps
    // opts.at: [x, z] stands him there and opts.yaw / pitch / dist put a chase
    // camera behind him (degrees, metres), so every stop can be checked from
    // every side without waiting for the real camera
    advance(sec, opts = null) {
      for (const k in seen) delete seen[k];
      let view = null;
      if (opts && opts.at) {
        const [x, z] = opts.at, y = heightAt(x, z), yaw = THREE.MathUtils.degToRad(opts.yaw || 0), pitch = THREE.MathUtils.degToRad(opts.pitch ?? 34), d = opts.dist ?? 6.3;
        const c = camera.clone();
        c.position.set(x - Math.sin(yaw) * Math.cos(pitch) * d, y + 1.0 + Math.sin(pitch) * d, z - Math.cos(yaw) * Math.cos(pitch) * d);
        c.lookAt(x, y + 1.0, z); c.updateMatrixWorld();
        view = { k: new THREE.Vector3(x, y, z), cam: c };
      }
      for (let i = 0; i < sec * 30; i++) step(1 / 30, true, view);
      return { steps: sec * 30, ...JSON.parse(JSON.stringify(seen)) };
    },
    dispose() { cancelAnimationFrame(raf); S.mesh.removeFromParent(); },
  };
  if (ascii) ascii.lastCheck = 0;   // the horse joins the mask at the next check
  return api;
}

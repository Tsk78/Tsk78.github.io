import * as THREE from 'three';
import { GlyphSprites, PAL, G, gi, RUNE_IDX, DIGIT_IDX, rng, clamp, smooth } from './glyphs.js';
import { makeCtx } from './context.js';

// Reactive magic (plan §5.2): the world answers the visitor.
//
//   const magic = createMagic(ctx)
//   magic.wisp.setTarget(hitPoint | null)       the cursor's lantern wisp
//   magic.runes.add({ id, position, ... })      rune rings and lines
//   magic.wake(anchor)                           wake runes (id, anchor or point)
//   magic.confetti(pos, opts)                    gold/white digit confetti
//   magic.runeBurst(pos, opts)                   60 gold runes (landmark read)
//   magic.ignite({ position, light })            landmark read: light + burst
//   magic.ripple(x, z, opts)                     '0 1 2 3' rings on water
//   magic.trail                                  sword / brush text-string trail
//   magic.footsteps                              glyph sparks behind the player
//   magic.emit(spec)                             raw access to the spark pool
//   magic.update(dt) / magic.dispose()
//
// Events on ctx.events: 'runes:wake' {id}, 'magic:ignite' {position},
// 'magic:confetti', 'magic:ripple' {x, z}, 'step' {position, foot}.

const V = () => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export function createMagic(rawCtx, opts = {}) {
  const ctx = makeCtx(rawCtx);
  const rm = ctx.reducedMotion, rnd = rng(101);
  const out = { ctx };
  const sys = [];

  // ------------------------------------------------------------ spark pool
  // one shared pool for short-lived glyphs: confetti, bursts, footsteps,
  // celebration puffs. Particles: p, v, age, life, g, col, k, size, grav,
  // drag, spin, rot, flick (digit flicker), fade-in.
  const maxSparks = Math.max(120, ctx.count(opts.sparks ?? 900));
  const SP = new GlyphSprites({ max: maxSparks, name: 'sparks', minPx: 3 });
  ctx.layer.add(SP.mesh); sys.push(SP);
  const sparks = [];
  out.emit = (s) => {
    if (sparks.length >= maxSparks) sparks.shift();
    sparks.push(Object.assign({ age: 0, life: 1, size: 0.12, k: 2, grav: 0, drag: 0.5, spin: 0, rot: 0, flick: 0, col: PAL.gold, g: G['*'], v: V() }, s, { p: s.p.clone(), v: (s.v || V()).clone() }));
  };
  const updSparks = (dt) => {
    SP.begin();
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.age += dt;
      if (s.age >= s.life) { sparks.splice(i, 1); continue; }
      s.v.y -= s.grav * dt; s.v.multiplyScalar(Math.max(0, 1 - s.drag * dt));
      s.p.addScaledVector(s.v, dt); s.rot += s.spin * dt;
      if (s.flick && Math.random() < dt * s.flick) s.g = DIGIT_IDX[Math.floor(Math.random() * 10)];   // digits keep counting
      const u = s.age / s.life;
      const a = smooth(0, 0.06, u) * (1 - smooth(0.55, 1, u));
      SP.push(s.p.x, s.p.y, s.p.z, s.size, s.col, s.k, a, s.g, s.rot);
    }
    SP.end();
  };

  // --------------------------------------------------------------- confetti
  // gold and white digits radiating from a point, falling and still counting
  // (the clip's gold spark burst at 15.5 s, plan §5.2 "content opens")
  out.confetti = (pos, { count = 70, speed = 4.2, up = 3.2, white = 0.35, size = 0.16 } = {}) => {
    const n = rm ? Math.ceil(count * 0.2) : count;
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283, e = (rnd() - 0.3) * 1.3, sp = speed * (0.4 + rnd() * 0.8);
      const v = V().set(Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + up * (0.5 + rnd()), Math.sin(a) * Math.cos(e) * sp);
      const w = rnd() < white;
      out.emit({ p: pos, v, life: 1.4 + rnd() * 1.2, grav: 4.5, drag: 1.4, size: size * (0.6 + rnd() * 0.7), col: w ? PAL.white : PAL.gold, k: w ? 2.2 : 2.8,
        g: rnd() < 0.85 ? DIGIT_IDX[Math.floor(rnd() * 10)] : (rnd() < 0.5 ? G['*'] : G['·']), spin: (rnd() - 0.5) * 8, flick: 6 });
    }
    ctx.events.emit('magic:confetti', { position: pos.clone() });
  };

  // -------------------------------------------------------------- runeBurst
  // a ring of gold runes thrown outward and up, slowing, then drifting
  out.runeBurst = (pos, { count = 60, radius = 1, speed = 3, color = PAL.gold } = {}) => {
    const n = rm ? Math.ceil(count * 0.2) : count;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rnd() * 0.2, sp = speed * (0.6 + rnd() * 0.6);
      const p = V().set(pos.x + Math.cos(a) * radius * 0.3, pos.y + rnd() * 0.4, pos.z + Math.sin(a) * radius * 0.3);
      out.emit({ p, v: V().set(Math.cos(a) * sp, 1.2 + rnd() * 1.8, Math.sin(a) * sp), life: 1.2 + rnd() * 0.8, drag: 2.6, grav: -0.4, size: 0.2 + rnd() * 0.12, col: color, k: 3.0, g: RUNE_IDX[Math.floor(rnd() * RUNE_IDX.length)] });
    }
  };

  // ----------------------------------------------------------------- ignite
  // landmark read (§1.3 local lights, §5.2): the ember light rises to amber
  // over 1.2 s with a rune burst. light: a THREE.PointLight (optional).
  const ignites = [];
  out.ignite = ({ position, light = null, duration = 1.2, intensity = null, burst = true }) => {
    if (light) {
      const target = intensity ?? (light.userData.litIntensity ?? Math.max(light.intensity, 6));
      ignites.push({ light, t: 0, d: rm ? 0.3 : duration, from: light.intensity, to: target, c0: light.color.clone(), c1: PAL.amber.clone() });
    }
    if (burst) out.runeBurst(position);
    ctx.events.emit('magic:ignite', { position: position.clone() });
  };
  // set a light to its unlit ember state (§1.3: ember red #5a1a10, 0.05)
  out.ember = (light, emberIntensity = 0.05) => { light.userData.litIntensity ??= light.intensity; light.color.copy(PAL.ember); light.intensity = emberIntensity; };

  // ----------------------------------------------------------------- ripple
  // rings of digits on water: one ring that counts 0, 1, 2, 3 as it spreads
  // at 1.5 m/s (cursor over water; clicking the falls river). kind 'rain'
  // draws a small 'o' instead.
  const RP = new GlyphSprites({ max: Math.max(80, ctx.count(700)), orient: 'ground', name: 'ripples' });
  ctx.layer.add(RP.mesh); sys.push(RP);
  const rings = [];
  out.ripple = (x, z, { y = null, speed = 1.5, life = 1.8, kind = 'digits', strength = 1 } = {}) => {
    const w = ctx.waterAt(x, z);
    const yy = y ?? (w ? w.y : ctx.heightAt(x, z)) + 0.03;
    if (rings.length > 60) rings.shift();
    rings.push({ x, z, y: yy, age: 0, speed, life, kind, strength });
    if (kind === 'digits') { ctx.events.emit('magic:ripple', { x, z }); ctx.koi?.attract(x, z); }
  };
  const updRipples = (dt) => {
    RP.begin();
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.age += dt;
      if (r.age >= r.life) { rings.splice(i, 1); continue; }
      const u = r.age / r.life, a = (1 - u) * smooth(0, 0.08, u) * r.strength;
      if (r.kind === 'rain') { RP.push(r.x, r.y, r.z, 0.06 + u * 0.22, PAL.stone, 0.7, a, G.ring); continue; }
      const rad = 0.15 + r.speed * r.age;
      const digit = DIGIT_IDX[Math.min(3, Math.floor(u * 4))];
      const n = Math.min(40, Math.max(8, Math.round(rad * 2 * Math.PI / 0.2)));
      for (let k = 0; k < n; k++) {
        const ang = (k / n) * 6.283;
        RP.push(r.x + Math.cos(ang) * rad, r.y, r.z + Math.sin(ang) * rad, 0.22, PAL.tealGlow, 1.7, a, digit, -ang + Math.PI / 2);
      }
    }
    RP.end();
  };

  // ------------------------------------------------------------------ runes
  // anchors that hold dormant runes (faint ember) and wake when the player
  // passes within wakeRadius or wake(anchor) is called: they brighten to
  // rune-gold, lift and turn, throw a few sparks, then settle to a steady
  // "lit" glow once the player has gone (lit anchors stay lit, §1.3).
  // shape: 'ring' (lying round the anchor), 'arc' (standing arch over it),
  // 'line' (a carved line facing dir), 'halo' (camera-facing ring).
  const RS = new GlyphSprites({ max: Math.max(60, ctx.count(800)), name: 'runes', minPx: 3 });
  ctx.layer.add(RS.mesh); sys.push(RS);
  const anchors = new Map();
  const runes = {
    add({ id = `rune${anchors.size}`, position, radius = 1.2, count = 14, shape = 'ring', text = null, dir = null, wakeRadius = 4, sleepRadius = 9, size = 0.24, autoWake = true, lit = false } = {}) {
      const G0 = text ? gi(text) : Array.from({ length: count }, () => RUNE_IDX[Math.floor(rnd() * RUNE_IDX.length)]);
      const a = { id, position: position.clone(), radius, shape, glyphs: G0, dir: (dir || V().set(1, 0, 0)).clone().normalize(), wakeRadius, sleepRadius, size, autoWake, awake: 0, target: 0, lit, ph: rnd() * 6, near: false, swap: 0 };
      anchors.set(id, a); return a;
    },
    remove(id) { anchors.delete(id); },
    get: (id) => anchors.get(id),
    list: () => [...anchors.values()],
  };
  out.runes = runes;
  const findAnchor = (x) => {
    if (typeof x === 'string') return anchors.get(x);
    if (x && anchors.has(x.id) && anchors.get(x.id) === x) return x;
    const p = x && (x.position || x);
    if (!p || p.x === undefined) return null;
    let best = null, bd = Infinity;
    for (const a of anchors.values()) { const d = a.position.distanceTo(p); if (d < bd) { bd = d; best = a; } }
    return bd < 6 ? best : null;
  };
  out.wake = (anchor, { stay = false } = {}) => {
    const a = findAnchor(anchor);
    if (!a) return null;
    if (a.target < 1) {
      a.target = 1; a.wokeAt = 0; if (stay) a.lit = true;
      for (let i = 0; i < (rm ? 3 : 10); i++) {
        const ang = rnd() * 6.28;
        out.emit({ p: V().set(a.position.x + Math.cos(ang) * a.radius, a.position.y + 0.1, a.position.z + Math.sin(ang) * a.radius), v: V().set(0, 0.8 + rnd(), 0), life: 0.9, size: 0.1, k: 2.4, g: G['·'], drag: 1 });
      }
      ctx.events.emit('runes:wake', { id: a.id, position: a.position.clone() });
    }
    return a;
  };
  out.sleep = (anchor) => { const a = findAnchor(anchor); if (a) a.target = 0; };
  const tmp = V(), right = V();
  const updRunes = (dt, now) => {
    RS.begin();
    const pl = ctx.player.position;
    right.set(1, 0, 0).applyQuaternion(ctx.camera.quaternion);
    for (const a of anchors.values()) {
      const d = Math.hypot(pl.x - a.position.x, pl.z - a.position.z);
      if (a.autoWake && d < a.wakeRadius && a.target < 1) out.wake(a);
      if (a.target > 0 && !a.lit && d > a.sleepRadius) a.target = 0;
      const rate = rm ? 4 : a.target > a.awake ? 1.7 : 0.35;
      a.awake += clamp(a.target - a.awake, -rate * dt, rate * dt);
      // dormant: faint ember; awake: rune-gold, blooming; lit: steady gold
      const base = a.lit ? 0.75 : 0.18;
      const k = base + a.awake * (2.8 - base);
      const col = a.awake > 0.05 || a.lit ? PAL.gold : PAL.ember;
      const n = a.glyphs.length;
      const spin = rm ? 0 : now * 0.15 * a.awake;
      const lift = a.awake * 0.25;
      for (let i = 0; i < n; i++) {
        const u = n > 1 ? i / n : 0, flick = 0.85 + 0.15 * Math.sin(now * 3 + i * 1.7 + a.ph);
        let x, y, z;
        if (a.shape === 'ring') { const ang = u * 6.283 + spin; x = a.position.x + Math.cos(ang) * a.radius; z = a.position.z + Math.sin(ang) * a.radius; y = a.position.y + 0.05 + lift + Math.sin(now * 1.4 + i) * 0.04 * a.awake; }
        else if (a.shape === 'arc') { const ang = Math.PI * (0.1 + 0.8 * (i + 0.5) / n); x = a.position.x + a.dir.x * Math.cos(ang) * a.radius; z = a.position.z + a.dir.z * Math.cos(ang) * a.radius; y = a.position.y + Math.sin(ang) * a.radius + lift * 0.5; }
        else if (a.shape === 'halo') { const ang = u * 6.283 + spin; tmp.copy(right).multiplyScalar(Math.cos(ang) * a.radius); x = a.position.x + tmp.x; z = a.position.z + tmp.z; y = a.position.y + Math.sin(ang) * a.radius + tmp.y; }
        else { const o = (i - (n - 1) / 2) * a.size * 0.75; x = a.position.x + a.dir.x * o; z = a.position.z + a.dir.z * o; y = a.position.y + lift; }
        // while waking, glyphs flip between runes and the anchor's text
        let g = a.glyphs[i];
        if (a.awake > 0.2 && a.awake < 0.9 && !rm && Math.sin(now * 20 + i * 3) > 0.6) g = RUNE_IDX[(i * 7 + Math.floor(now * 8)) % RUNE_IDX.length];
        RS.push(x, y, z, a.size, col, k * flick, 1, g);
      }
    }
    RS.end();
  };

  // -------------------------------------------------------------- footsteps
  // every ~0.75 m of travel on the ground, a few faint glyph sparks rise from
  // alternate feet; over water they make a ripple instead
  const steps = { enabled: true, stride: 0.75, last: null, dist: 0, foot: 1 };
  out.footsteps = steps;
  const fwd = V(), side = V();
  const updSteps = () => {
    const p = ctx.player.position;
    if (!steps.last) { steps.last = p.clone(); return; }
    const dx = p.x - steps.last.x, dz = p.z - steps.last.z, d = Math.hypot(dx, dz);
    if (d > 5) { steps.last.copy(p); return; }      // teleport: no trail
    steps.dist += d; steps.last.copy(p);
    if (!steps.enabled || steps.dist < steps.stride || d < 1e-4) return;
    steps.dist = 0; steps.foot = -steps.foot;
    fwd.set(dx, 0, dz).normalize(); side.set(-fwd.z, 0, fwd.x);
    const fx = p.x + side.x * 0.12 * steps.foot, fz = p.z + side.z * 0.12 * steps.foot;
    const w = ctx.waterAt(fx, fz);
    if (w) { out.ripple(fx, fz, { kind: 'rain', life: 0.9, strength: 0.8 }); return; }
    const y = ctx.heightAt(fx, fz) + 0.03;
    const n = rm ? 1 : 3;
    for (let i = 0; i < n; i++) {
      out.emit({ p: V().set(fx + (rnd() - 0.5) * 0.12, y, fz + (rnd() - 0.5) * 0.12), v: V().set((rnd() - 0.5) * 0.3, 0.35 + rnd() * 0.5, (rnd() - 0.5) * 0.3),
        life: 0.8 + rnd() * 0.6, drag: 1.5, size: 0.07 + rnd() * 0.04, col: rnd() < 0.6 ? PAL.gold : PAL.bone, k: 1.1 + rnd() * 0.6, g: [G['.'], G['·'], G["'"], G['*']][Math.floor(rnd() * 4)] });
    }
    ctx.events.emit('step', { position: V().set(fx, y, fz), foot: steps.foot });
  };

  // ------------------------------------------------------------------ trail
  // The sword / brush trail: a ribbon of glyphs from a text string laid along
  // the stroke (the clip's ':)(=V=:)(=V=' behind the blade), blue-white and
  // brightest at the head, fading in 0.45 s.
  //   trail.start({ style: 'sword' | 'brush', text })
  //   trail.point(vec3)      once per frame with the blade tip / brush point
  //   trail.end()
  //   trail.slash(from, to, { arc, duration })   a whole synthetic stroke
  const TS = new GlyphSprites({ max: 600, name: 'trail', minPx: 4 });
  ctx.layer.add(TS.mesh); sys.push(TS);
  const strokes = [];
  let cur = null;
  const STYLES = {
    sword: { text: ':)(=V=', col0: PAL.slash, col1: PAL.white, k: 3.2, life: 0.45, spacing: 0.11, size: 0.16 },
    brush: { text: '~-=≡-~', col0: PAL.tealGlow, col1: PAL.bone, k: 2.0, life: 0.9, spacing: 0.1, size: 0.15 },
  };
  const trail = {
    start({ style = 'sword', text = null } = {}) { const st = Object.assign({}, STYLES[style] || STYLES.sword); if (text) st.text = text; cur = { st, P: [], acc: 0, glyphs: gi(st.text), gi: 0 }; strokes.push(cur); return cur; },
    point(p) {
      if (!cur) trail.start();
      const s = cur;
      if (!s.prev) { s.prev = p.clone(); s.P.push({ p: p.clone(), t: 0, g: s.glyphs[0] }); return; }
      let from = s.prev.clone(), d = from.distanceTo(p);
      // lay glyphs at even spacing along the segment
      while (d > 1e-6 && s.acc + d >= s.st.spacing && s.P.length < 400) {
        const need = s.st.spacing - s.acc, q = from.clone().lerp(p, need / d);
        s.gi = (s.gi + 1) % s.glyphs.length;
        s.P.push({ p: q, t: 0, g: s.glyphs[s.gi] });
        if (!rm && Math.random() < 0.25) out.emit({ p: q, v: V().set((Math.random() - 0.5) * 1.2, (Math.random() - 0.2) * 1.2, (Math.random() - 0.5) * 1.2), life: 0.5, size: 0.07, col: s.st.col0, k: 2.4, g: G['·'] });
        d -= need; from = q; s.acc = 0;
      }
      s.acc += d; s.prev.copy(p);
    },
    end() { if (cur) cur.done = true; cur = null; },
    slash(from, to, { arc = 0.6, duration = 0.22, style = 'sword' } = {}) {
      const s = trail.start({ style }); s.auto = { from: from.clone(), to: to.clone(), arc, d: duration, t: 0 }; cur = null; return s;
    },
  };
  out.trail = trail;
  const mid = V();
  const updTrail = (dt) => {
    TS.begin();
    for (let i = strokes.length - 1; i >= 0; i--) {
      const s = strokes[i];
      if (s.auto) {   // synthetic slash: sweep along an arc bowed upward
        const A = s.auto; A.t = Math.min(A.d, A.t + dt);
        const steps = 6;
        for (let k = 1; k <= steps; k++) {
          const u = clamp((A.t - dt + (dt * k) / steps) / A.d, 0, 1);
          mid.copy(A.from).lerp(A.to, u); mid.y += Math.sin(u * Math.PI) * A.arc;
          const save = cur; cur = s; trail.point(mid); cur = save;
        }
        if (A.t >= A.d) { s.done = true; delete s.auto; }
      }
      for (const q of s.P) q.t += dt;
      while (s.P.length && s.P[0].t > s.st.life) s.P.shift();
      if (s.done && !s.P.length) { strokes.splice(i, 1); continue; }
      const n = s.P.length;
      s.P.forEach((q, j) => {
        const u = q.t / s.st.life, head = n > 1 ? j / (n - 1) : 1;
        const col = tmpC.copy(s.st.col0).lerp(s.st.col1, head * head);
        TS.push(q.p.x, q.p.y, q.p.z, s.st.size * (0.7 + 0.3 * head), col, s.st.k * (0.5 + head), 1 - u, q.g);
      });
    }
    TS.end();
  };
  const tmpC = new THREE.Color();

  // ------------------------------------------------------------------- wisp
  // The visitor's lantern wisp follows the cursor's ray hit with a 120 ms lag:
  // an amber point light (range 4 m) plus a small glyph flame. Its position is
  // also published as uniforms.uWisp (xyz, radius) so surface shaders can swap
  // glyphs to runes within 2 m and grass can part round it.
  const WS = new GlyphSprites({ max: 16, name: 'wisp' });
  ctx.layer.add(WS.mesh); sys.push(WS);
  const wisp = {
    position: V(), target: V(), active: false, has: false,
    light: new THREE.PointLight(PAL.amber, 0, 4, 2),
    uniform: { value: new THREE.Vector4(0, -999, 0, 2) },
    setTarget(p) {
      if (!p) { wisp.has = false; return; }
      if (!wisp.has && !wisp.active) wisp.position.copy(p);
      wisp.target.copy(p); wisp.has = true;
    },
    intensity: 0,
  };
  wisp.light.name = 'wisp';
  if (opts.wispLight !== false) ctx.scene.add(wisp.light);
  out.wisp = wisp; ctx.wisp = wisp;
  const updWisp = (dt, now) => {
    wisp.intensity += ((wisp.has ? 1 : 0) - wisp.intensity) * Math.min(1, dt * 5);
    wisp.active = wisp.intensity > 0.05;
    wisp.position.lerp(wisp.target, 1 - Math.exp(-dt / 0.12));
    wisp.light.position.copy(wisp.position).y += 0.5;
    wisp.light.intensity = (opts.wispIntensity ?? 3) * wisp.intensity;
    wisp.uniform.value.set(wisp.position.x, wisp.active ? wisp.position.y : -999, wisp.position.z, 2);
    WS.begin();
    if (wisp.active) {
      const p = wisp.position, y = p.y + 0.45 + Math.sin(now * 2.2) * 0.05;
      WS.push(p.x, y, p.z, 0.2, PAL.amberBloom, 3.2 * wisp.intensity, 1, G['*'], now * 0.8);
      for (let i = 0; i < 5; i++) {
        const a = now * 1.6 + i * 1.257, r = 0.22 + 0.05 * Math.sin(now * 3 + i);
        WS.push(p.x + Math.cos(a) * r, y + Math.sin(now * 2 + i) * 0.12, p.z + Math.sin(a) * r, 0.07, PAL.amber, 2.2 * wisp.intensity, 1, G['·']);
      }
    }
    WS.end();
  };

  // ----------------------------------------------------------------- update
  let now = 0;
  out.update = (dt) => {
    now += dt;
    updWisp(dt, now); updSteps(); updRunes(dt, now); updRipples(dt); updTrail(dt);
    for (let i = ignites.length - 1; i >= 0; i--) {
      const g = ignites[i]; g.t += dt;
      const u = smooth(0, 1, g.t / g.d);
      g.light.intensity = g.from + (g.to - g.from) * u; g.light.color.copy(g.c0).lerp(g.c1, u);
      if (g.t >= g.d) ignites.splice(i, 1);
    }
    updSparks(dt);
  };
  out.dispose = () => { sys.forEach((s) => s.dispose()); wisp.light.removeFromParent(); };
  return out;
}

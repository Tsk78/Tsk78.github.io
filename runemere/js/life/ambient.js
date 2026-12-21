import * as THREE from 'three';
import { GlyphSprites, PAL, G, gi, rng, curl, noise3, clamp, smooth } from './glyphs.js';
import { makeCtx } from './context.js';

// Ambient life (plan §5.1): fireflies and lantern moths, drifting motes,
// falling maple leaves that float off down the water, chimney smoke, birds and
// ravens, koi, falls mist and (for stand-in scenes) glyph grass in the wind.
// Every system is one GlyphSprites draw call.
//
//   const amb = createAmbient(ctx, { fireflies: true, koi: true, ... })
//   amb.fireflies.addZone(pos, radius, count)  denser patches (A and E)
//   amb.moths.addLantern(pos)                  6 moths per lit lantern
//   amb.leaves.addTree(pos, crownRadius, crownHeight)
//   amb.smoke.addChimney(pos)                  returns { sparks: bool }
//   amb.koi.addPond({ center, rx, rz, y, count }) / amb.koi.attract(x, z)
//   amb.birds.addRoost(points) / amb.birds.burst(origin, dirs)
//   amb.mist.addSource(pos, radius)
//   amb.grass.addField({ x, z, w, d, count })   stand-in grass only
//   amb.update(dt) / amb.dispose()

const V = () => new THREE.Vector3();
const _w = { x: 0, z: 0, s: 0 };

// --------------------------------------------------------------- fireflies
// White '·' motes on curl-noise drift in a box that follows the player, plus
// optional denser zones. They wink, gather toward the lantern wisp within 6 m,
// and settle to the grass when the world idles.
function fireflies(ctx, opts) {
  const n = ctx.count(opts.count ?? 400);   // 400 desktop, ~150 on the medium tier
  const R = opts.radius ?? 26, rnd = rng(11);
  const S = new GlyphSprites({ max: n + 400, name: 'fireflies', minPx: 2.5 });
  ctx.layer.add(S.mesh);
  const P = [];
  const spawnIn = (p, c, r) => {
    const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r;
    p.x = c.x + Math.cos(a) * d; p.z = c.z + Math.sin(a) * d;
    p.h = 0.25 + rnd() * rnd() * 2.6; p.y = ctx.heightAt(p.x, p.z) + p.h;
  };
  for (let i = 0; i < n; i++) { const p = { ph: rnd() * 100, sp: 0.6 + rnd() * 0.8, star: rnd() < 0.12 }; spawnIn(p, ctx.player.position, R); P.push(p); }
  const zones = [];
  const c = V();
  return {
    S, P,
    addZone(pos, radius = 12, count = 60) {
      const z = { pos: pos.clone(), radius, P: [] };
      for (let i = 0; i < ctx.count(count); i++) { const p = { ph: rnd() * 100, sp: 0.5 + rnd() * 0.7, star: rnd() < 0.2 }; spawnIn(p, pos, radius); z.P.push(p); }
      zones.push(z); return z;
    },
    update(dt, now) {
      const env = ctx.env, pl = ctx.player.position, wisp = ctx.wisp;
      const vis = env.night * (1 - 0.6 * env.rain);
      S.begin();
      if (vis < 0.02) { S.end(); return; }
      const settle = env.dim;   // idle: drift down into the grass
      const step = (p, cx, cz, r) => {
        curl(p.x * 0.18, p.y * 0.25 + now * 0.05, p.z * 0.18 + now * 0.03, c);
        p.x += c.x * p.sp * dt * 1.2; p.z += c.z * p.sp * dt * 1.2; p.h += c.y * p.sp * dt * 0.8;
        if (wisp && wisp.active) {   // gather toward the cursor wisp within 6 m
          const dx = wisp.position.x - p.x, dz = wisp.position.z - p.z, d = Math.hypot(dx, dz);
          if (d < 6 && d > 0.6) { const k = (1 - d / 6) * dt * 1.6; p.x += dx * k / d * 1.5; p.z += dz * k / d * 1.5; p.h += (wisp.position.y + 0.3 - p.y) * k * 0.5; }
        }
        p.h = clamp(p.h - settle * dt * 0.4, 0.12, 3.2);
        // wrap around the centre so the box follows the player
        const dx = p.x - cx, dz = p.z - cz;
        if (dx * dx + dz * dz > r * r) { p.x = cx - dx * 0.96; p.z = cz - dz * 0.96; }
        p.y = ctx.heightAt(p.x, p.z) + p.h;
        const blink = Math.pow(Math.max(0, Math.sin(now * (0.9 + p.sp * 0.6) + p.ph * 3.0)), 3) * (1 - settle * 0.7);
        if (blink < 0.04) return;
        const k = (p.star ? 2.6 : 2.1) * blink * vis;   // > 1.1 so they bloom a little
        const cd = ctx.camera.position.distanceTo(c.set(p.x, p.y, p.z));
        if (cd < 1.5) return;   // no giant motes on the lens
        S.push(p.x, p.y, p.z, p.star ? 0.2 : 0.17, p.star ? PAL.bone : PAL.white, k, smooth(1.5, 4, cd), p.star ? G['*'] : G['·']);
      };
      for (const p of P) step(p, pl.x, pl.z, R);
      for (const z of zones) for (const p of z.P) step(p, z.pos.x, z.pos.z, z.radius);
      S.end();
    },
  };
}

// ------------------------------------------------------------------- moths
function moths(ctx) {
  const S = new GlyphSprites({ max: 6 * 24, name: 'moths' }), rnd = rng(23);
  ctx.layer.add(S.mesh);
  const L = [];
  return {
    S,
    addLantern(pos, { count = 6, lit = true } = {}) {
      const l = { pos: pos.clone(), lit, M: Array.from({ length: ctx.reducedMotion ? 2 : count }, () => ({ r: 0.25 + rnd() * 0.35, w: (rnd() < 0.5 ? -1 : 1) * (2 + rnd() * 3), ph: rnd() * 6.28, y: (rnd() - 0.5) * 0.4 })) };
      L.push(l); return l;
    },
    update(dt, now) {
      S.begin();
      for (const l of L) {
        if (!l.lit) continue;
        for (const m of l.M) {
          const a = m.ph + now * m.w, j = Math.sin(now * 13 + m.ph * 7) * 0.05;
          const x = l.pos.x + Math.cos(a) * (m.r + j), z = l.pos.z + Math.sin(a) * (m.r + j), y = l.pos.y + m.y + Math.sin(now * 3.1 + m.ph) * 0.12;
          const flap = Math.sin(now * 40 + m.ph) > 0;
          S.push(x, y, z, 0.07, PAL.amberBloom, 1.0, 1, flap ? G.bird0 : G.bird2);
        }
      }
      S.end();
    },
  };
}

// ------------------------------------------------------------------- motes
// dim dust and spores in the air around the player; visible day and night
function motes(ctx, opts) {
  const n = ctx.count(opts.count ?? 160), R = 18, rnd = rng(31);
  const S = new GlyphSprites({ max: n, name: 'motes', minPx: 2 });
  ctx.layer.add(S.mesh);
  const P = Array.from({ length: n }, () => ({ x: (rnd() - 0.5) * 2 * R, y: rnd() * 6, z: (rnd() - 0.5) * 2 * R, ph: rnd() * 9 }));
  return {
    S,
    update(dt, now) {
      const pl = ctx.player.position;
      S.begin();
      for (const p of P) {
        ctx.wind.at(p.x + pl.x, p.z + pl.z, _w);
        p.x += (_w.x * 0.35 + Math.sin(now * 0.3 + p.ph) * 0.08) * dt; p.z += (_w.z * 0.35 + Math.cos(now * 0.27 + p.ph) * 0.08) * dt;
        p.y += (Math.sin(now * 0.4 + p.ph * 2) * 0.05 - 0.02) * dt;
        if (p.x > R) p.x -= 2 * R; if (p.x < -R) p.x += 2 * R; if (p.z > R) p.z -= 2 * R; if (p.z < -R) p.z += 2 * R;
        if (p.y < 0) p.y += 6; if (p.y > 6) p.y -= 6;
        const x = pl.x + p.x, z = pl.z + p.z, y = ctx.heightAt(x, z) + 0.2 + p.y;
        const edge = 1 - smooth(R * 0.7, R, Math.max(Math.abs(p.x), Math.abs(p.z)));
        S.push(x, y, z, 0.06, PAL.bone, (0.25 + 0.35 * ctx.env.light) * edge, 1, G['·']);
      }
      S.end();
    },
  };
}

// ------------------------------------------------------------------ leaves
// Orange maple glyphs fall from registered crowns with a flutter, land on
// water and ride its flow (waterAt vx, vz), or settle on grass and fade.
function leaves(ctx, opts) {
  const n = ctx.count(opts.count ?? 60), rnd = rng(41);
  const S = new GlyphSprites({ max: n, name: 'leaves' });
  ctx.layer.add(S.mesh);
  const trees = [], P = [];
  const GL = gi('*^v%<>');
  const spawn = (p, fresh) => {
    if (!trees.length) { p.state = -1; return; }
    const t = trees[Math.floor(rnd() * trees.length)];
    const a = rnd() * 6.28, d = Math.sqrt(rnd()) * t.r;
    p.x = t.pos.x + Math.cos(a) * d; p.z = t.pos.z + Math.sin(a) * d; p.y = t.pos.y + t.h * (0.3 + rnd() * 0.7);
    p.state = 0; p.age = 0; p.life = 14 + rnd() * 16; p.spin = rnd() * 6.28; p.ph = rnd() * 6.28; p.g = GL[Math.floor(rnd() * GL.length)];
    p.tint = rnd();
    if (fresh) p.y -= rnd() * t.h;
  };
  for (let i = 0; i < n; i++) P.push({ state: -1 });
  return {
    S,
    addTree(pos, r = 2.5, h = 5) { trees.push({ pos: pos.clone(), r, h }); for (const p of P) if (p.state === -1) spawn(p, true); },
    update(dt, now) {
      S.begin();
      for (const p of P) {
        if (p.state === -1) continue;
        p.age += dt;
        if (p.state === 0) {   // falling with a flutter, pushed by the wind
          ctx.wind.at(p.x, p.z, _w);
          p.x += (_w.x * 0.6 + Math.sin(now * 1.7 + p.ph) * 0.45) * dt;
          p.z += (_w.z * 0.6 + Math.cos(now * 1.3 + p.ph) * 0.3) * dt;
          p.y -= (0.55 + Math.sin(now * 2.3 + p.ph) * 0.2) * dt;
          p.spin += dt * 2.6;
          const w = ctx.waterAt(p.x, p.z), gy = w ? w.y : ctx.heightAt(p.x, p.z);
          if (p.y <= gy + 0.02) {
            p.y = gy + 0.02; p.state = w ? 1 : 2; p.age = Math.max(p.age, p.life - (w ? 25 : 6));
            if (w) ctx.events.emit('leaf:landed', { x: p.x, z: p.z });
          }
        } else if (p.state === 1) {   // on the water: flow with the river, spin slowly
          const w = ctx.waterAt(p.x, p.z);
          if (!w) { p.state = 2; p.age = p.life - 3; } else {
            p.x += (w.vx + Math.sin(now * 0.7 + p.ph) * 0.05) * dt; p.z += (w.vz + Math.cos(now * 0.6 + p.ph) * 0.05) * dt;
            p.y = w.y + 0.04 + Math.sin(now * 2 + p.ph) * 0.01; p.spin += dt * 0.3;
            if (w.lake) p.age += dt * 2;   // despawn sooner once on the still lake
          }
        }
        const fade = Math.min(1, (p.life - p.age) / 3);
        if (fade <= 0) { spawn(p, false); continue; }
        const col = p.tint < 0.7 ? PAL.maple : PAL.red;
        S.push(p.x, p.y, p.z, 0.14, col, 0.9 + 0.5 * ctx.env.light, fade, p.g, p.spin);
      }
      S.end();
    },
  };
}

// ------------------------------------------------------------------- smoke
// Glyph puffs rise from chimneys, drift with the wind, grow and thin out.
// chimney.sparks = true mixes in gold sparks (§5.2: a project read for 8 s).
function smoke(ctx, opts) {
  const per = Math.max(8, ctx.count(opts.count ?? 48)), rnd = rng(53);
  const S = new GlyphSprites({ max: per * 8, name: 'smoke' });
  ctx.layer.add(S.mesh);
  const CH = [], GL = gi('()~so.,:');
  return {
    S,
    addChimney(pos, { rate = 7, sparks = false } = {}) {
      const ch = { pos: pos.clone(), rate, sparks, acc: 0, P: [] };
      // prewarm so the column is already standing
      for (let i = 0; i < per; i++) ch.P.push({ age: (i / per) * 7, life: 7, x: 0, y: 0, z: 0, g: GL[i % GL.length], ph: rnd() * 6, spark: false, warm: true });
      CH.push(ch); return ch;
    },
    update(dt, now) {
      S.begin();
      for (const ch of CH) {
        ch.acc += dt * ch.rate;
        for (const p of ch.P) {
          p.age += dt;
          if (p.age >= p.life && ch.acc >= 1) {
            ch.acc -= 1;
            p.age = 0; p.life = p.spark ? 1.6 : 6 + rnd() * 3; p.x = ch.pos.x + (rnd() - 0.5) * 0.15; p.y = ch.pos.y; p.z = ch.pos.z + (rnd() - 0.5) * 0.15;
            p.spark = ch.sparks && rnd() < 0.35; p.g = p.spark ? (rnd() < 0.5 ? G['*'] : G['.']) : GL[Math.floor(rnd() * GL.length)]; p.ph = rnd() * 6; p.warm = false;
          }
          if (p.age >= p.life) continue;
          if (p.warm) {   // prewarmed puffs place themselves along the column once
            p.warm = false; ctx.wind.at(ch.pos.x, ch.pos.z, _w);
            p.x = ch.pos.x + _w.x * p.age * 0.45; p.y = ch.pos.y + p.age * 0.55; p.z = ch.pos.z + _w.z * p.age * 0.45;
          }
          const u = p.age / p.life;
          ctx.wind.at(p.x, p.z, _w);
          const lift = p.spark ? 1.6 : 0.55 * (1 - u * 0.4);
          p.x += (_w.x * 0.5 * u + Math.sin(now * 0.8 + p.ph) * 0.06) * dt; p.z += (_w.z * 0.5 * u + Math.cos(now * 0.7 + p.ph) * 0.06) * dt; p.y += lift * dt;
          const a = smooth(0, 0.08, u) * (1 - smooth(0.45, 1, u));
          if (p.spark) S.push(p.x, p.y, p.z, 0.09, PAL.gold, 2.4, a, p.g);
          else S.push(p.x, p.y, p.z, 0.2 + u * 0.45, PAL.smoke, 0.22 + 0.35 * ctx.env.light, a, p.g, Math.sin(p.ph + now * 0.2) * 0.4);
        }
      }
      S.end();
    },
  };
}

// ------------------------------------------------------------------- birds
// Flocks wheel in wide loops (more at dawn, env.birds), each bird one flapping
// glyph. Roosts hold perched ravens that hop and preen; burst() sends them out
// in a fan (the beacon ending, §2.6) and they return to the roost later.
function birds(ctx, opts) {
  const nF = Math.max(1, ctx.count(opts.flocks ?? 3)), rnd = rng(61);
  const S = new GlyphSprites({ max: nF * 9 + 48, name: 'birds', minPx: 6 });
  ctx.layer.add(S.mesh);
  const centre = opts.center ? opts.center.clone() : null;
  const F = Array.from({ length: nF }, (_, i) => ({
    r: 30 + rnd() * 40, h: 22 + rnd() * 18, w: (rnd() < 0.5 ? -1 : 1) * (0.05 + rnd() * 0.05), ph: rnd() * 6.28, off: V().set((rnd() - 0.5) * 60, 0, (rnd() - 0.5) * 60),
    B: Array.from({ length: 5 + Math.floor(rnd() * 5) }, (_, k) => ({ dx: (rnd() - 0.5) * 4 - k * 0.4, dy: (rnd() - 0.5) * 1.5, dz: (rnd() - 0.5) * 4, fp: rnd() * 6 })),
    gate: (i + 0.5) / nF,
  }));
  const roosts = [], flying = [];
  const FLAP = [G.bird0, G.bird1, G.bird2, G.bird1];
  return {
    S,
    addRoost(points) { const r = points.map((p) => ({ home: p.clone(), pos: p.clone(), hop: rnd() * 5, ph: rnd() * 6, away: false })); roosts.push(...r); return r; },
    // dirs: array of Vector3 directions (social links fan, §2.6); default all round
    burst(origin, dirs = null) {
      const src = roosts.length ? roosts : Array.from({ length: 24 }, () => ({ home: origin.clone(), pos: origin.clone(), ph: rnd() * 6, ghost: true }));
      src.forEach((b, i) => {
        const d = dirs && dirs.length ? dirs[i % dirs.length].clone() : V().set(Math.cos(i * 2.4), 0, Math.sin(i * 2.4));
        d.y = 0; d.normalize().applyAxisAngle(V().set(0, 1, 0), (rnd() - 0.5) * 0.5);
        b.away = true;
        flying.push({ b, p: (b.ghost ? origin : b.pos).clone(), v: d.multiplyScalar(7 + rnd() * 4).add(V().set(0, 3 + rnd() * 3, 0)), age: 0, life: 7 + rnd() * 3, fp: rnd() * 6 });
      });
      ctx.events.emit('birds:burst', { origin });
    },
    update(dt, now) {
      S.begin();
      const c = centre || ctx.player.position;
      const share = clamp(ctx.env.birds, 0, 1) * (1 - 0.7 * ctx.env.rain);
      for (const f of F) {
        if (f.gate > share) continue;
        const a = f.ph + now * f.w;
        const fx = c.x + f.off.x + Math.cos(a) * f.r, fz = c.z + f.off.z + Math.sin(a) * f.r, fy = (centre ? centre.y : ctx.heightAt(fx, fz)) + f.h + Math.sin(now * 0.3 + f.ph) * 2;
        const tx = -Math.sin(a) * Math.sign(f.w), tz = Math.cos(a) * Math.sign(f.w);
        for (const b of f.B) {
          const flap = FLAP[Math.floor((now * 6 + b.fp) % 4)];
          S.push(fx + tx * b.dx + tz * b.dz, fy + b.dy, fz + tz * b.dx - tx * b.dz, 0.55, PAL.bone, 0.35 + 0.5 * ctx.env.light, 1, flap);
        }
      }
      for (const r of roosts) {   // perched: hop now and then, preen
        if (r.away) continue;
        r.hop -= dt;
        let y = 0;
        if (r.hop < 0) { y = Math.sin(-r.hop / 0.35 * Math.PI) * 0.18; if (r.hop < -0.35) r.hop = 2 + rnd() * 6; }
        S.push(r.home.x, r.home.y + 0.12 + y, r.home.z, 0.32, PAL.fog2, 0.5 + 0.4 * ctx.env.light, 1, Math.sin(now * 0.7 + r.ph) > 0.97 ? G.bird0 : G['^']);
      }
      for (let i = flying.length - 1; i >= 0; i--) {
        const q = flying[i];
        q.age += dt; q.p.addScaledVector(q.v, dt); q.v.y -= dt * 0.6;
        const fade = 1 - smooth(q.life - 1.5, q.life, q.age);
        if (q.age > q.life) { q.b.away = false; flying.splice(i, 1); continue; }
        S.push(q.p.x, q.p.y, q.p.z, 0.5, PAL.bone, 0.9, fade, FLAP[Math.floor((now * 9 + q.fp) % 4)]);
      }
      S.end();
    },
  };
}

// --------------------------------------------------------------------- koi
// Boids in a pond ellipse (separation 1.2 m, cohesion 0.3), drifting toward
// an attract point (the cursor's water hit, ripples) within 10 m and rising
// toward it. Each koi is a chain of '0 8 o' scale glyphs lying in the water,
// red-and-white patched like the clip's kohaku, with a swimming body wave.
function koi(ctx) {
  const S = new GlyphSprites({ max: 14 * 34, orient: 'ground', name: 'koi' }), rnd = rng(71);
  ctx.layer.add(S.mesh);
  const ponds = [], K = [];
  const SEG = 8, PROF = [1, 3, 3, 3, 3, 2, 1, 1];   // glyph columns per segment, head to tail
  const fwd = V(), side = V();
  return {
    S, K,
    addPond({ center, rx = 6, rz = 6, y = 0, count = 6, depth = 0.35 }) {
      const pond = { center: center.clone(), rx, rz, y, depth, attract: null, attractT: 0 };
      ponds.push(pond);
      const n = ctx.reducedMotion ? Math.max(1, Math.round(count * 0.5)) : count;
      for (let i = 0; i < n; i++) {
        const a = rnd() * 6.28, d = Math.sqrt(rnd()) * 0.7;
        const k = {
          pond, p: V().set(center.x + Math.cos(a) * rx * d, 0, center.z + Math.sin(a) * rz * d), v: V().set(Math.cos(a + 1.6), 0, Math.sin(a + 1.6)).multiplyScalar(0.4),
          len: 0.75 + rnd() * 0.35, ph: rnd() * 6.28, z: 0.5 + rnd() * 0.5,
          // patch pattern: true = red scale glyph (kohaku); some fish are mostly white
          pat: Array.from({ length: SEG * 3 }, () => rnd() < (i % 3 === 2 ? 0.25 : 0.6)), gold: i % 5 === 4,
        };
        K.push(k);
      }
      return pond;
    },
    attract(x, z, seconds = 4) { for (const p of ponds) { const dx = (x - p.center.x) / p.rx, dz = (z - p.center.z) / p.rz; if (dx * dx + dz * dz < 1.6) { p.attract = V().set(x, 0, z); p.attractT = seconds; } } },
    update(dt, now) {
      S.begin();
      for (const p of ponds) if (p.attractT > 0 && (p.attractT -= dt) <= 0) p.attract = null;
      for (const k of K) {
        const pd = k.pond;
        const acc = V();
        // boids: separation, cohesion, alignment
        let cx = 0, cz = 0, cn = 0;
        for (const o of K) {
          if (o === k || o.pond !== pd) continue;
          const dx = k.p.x - o.p.x, dz = k.p.z - o.p.z, d = Math.hypot(dx, dz);
          if (d < 1.2 && d > 1e-3) { acc.x += dx / d * (1.2 - d) * 1.6; acc.z += dz / d * (1.2 - d) * 1.6; }
          if (d < 4) { cx += o.p.x; cz += o.p.z; cn++; acc.x += o.v.x * 0.08; acc.z += o.v.z * 0.08; }
        }
        if (cn) { acc.x += (cx / cn - k.p.x) * 0.3 * 0.3; acc.z += (cz / cn - k.p.z) * 0.3 * 0.3; }
        // wander
        acc.x += noise3(k.ph, now * 0.15, 0) * 0.5; acc.z += noise3(0, now * 0.15, k.ph) * 0.5;
        // stay inside the pond ellipse
        const ex = (k.p.x - pd.center.x) / pd.rx, ez = (k.p.z - pd.center.z) / pd.rz, e = Math.hypot(ex, ez);
        if (e > 0.72) { acc.x -= ex / e * (e - 0.72) * 6; acc.z -= ez / e * (e - 0.72) * 6; }
        let rise = 0;
        if (pd.attract) {
          const dx = pd.attract.x - k.p.x, dz = pd.attract.z - k.p.z, d = Math.hypot(dx, dz);
          if (d < 10 && d > 0.5) { acc.x += dx / d * 1.4; acc.z += dz / d * 1.4; rise = 1 - d / 10; }
        }
        k.v.addScaledVector(acc, dt);
        const sp = Math.hypot(k.v.x, k.v.z), maxS = pd.attract ? 1.2 : 0.55, minS = 0.18;
        if (sp > maxS) k.v.multiplyScalar(maxS / sp); else if (sp < minS && sp > 0) k.v.multiplyScalar(minS / sp);
        k.p.addScaledVector(k.v, dt);
        k.z += ((pd.attract ? 0.1 : 0.55 + 0.35 * Math.sin(now * 0.2 + k.ph)) - k.z) * Math.min(1, dt * (rise ? 2 : 0.4));
        // draw
        fwd.set(k.v.x, 0, k.v.z).normalize(); side.set(-fwd.z, 0, fwd.x);
        const heading = Math.atan2(-fwd.z, fwd.x) - Math.PI / 2;   // glyph 'up' along the body
        const sw = now * (2.5 + sp * 6) + k.ph, gs = 0.105 * k.len;
        const vis = (1 - k.z * 0.75) * (0.55 + 0.45 * Math.max(ctx.env.light, 0.5));
        // drawn just above the surface (the water writes depth); depth reads as dimming
        const y = pd.y + 0.03;
        for (let s = 0; s < SEG; s++) {
          const u = s / (SEG - 1), wave = Math.sin(sw - u * 3.2) * 0.12 * u * u * k.len;
          const bx = k.p.x - fwd.x * u * k.len + side.x * wave, bz = k.p.z - fwd.z * u * k.len + side.z * wave;
          const cols = PROF[s];
          for (let c = 0; c < cols; c++) {
            const o = (c - (cols - 1) / 2) * gs * 0.8;
            const red = k.pat[s * 3 + c] && s < SEG - 1;
            let g = s === 0 ? G['@'] : s === SEG - 1 ? G['<'] : (s + c) % 2 ? G['0'] : G['8'];
            if (s === SEG - 1) g = G['v'];
            const col = k.gold ? PAL.gold : red ? PAL.red : PAL.bone;
            S.push(bx + side.x * o, y, bz + side.z * o, gs * (s === SEG - 1 ? 1.5 : 1.15), col, (red ? 1.25 : 0.85) * (k.gold ? 1.1 : 1), vis, g, heading + (s === SEG - 1 ? Math.PI : 0));
          }
          if (s === 2) for (const sd of [-1, 1]) {   // pectoral fins
            const fo = sd * gs * 2.1 + sd * Math.sin(sw * 1.3) * 0.02;
            S.push(bx + side.x * fo, y, bz + side.z * fo, gs * 1.1, PAL.bone, 0.55, vis * 0.8, G['~'], heading + sd * 0.6);
          }
        }
      }
      S.end();
    },
  };
}

// -------------------------------------------------------------------- mist
// tiny '·' spray around waterfalls (always on within 40 m of the falls)
function mist(ctx, opts) {
  const per = ctx.count(opts.count ?? 260), rnd = rng(83);
  const S = new GlyphSprites({ max: per * 2, name: 'mist', minPx: 1.5 });
  ctx.layer.add(S.mesh);
  const SRC = [];
  return {
    S,
    addSource(pos, radius = 4, height = 3) { SRC.push({ pos: pos.clone(), radius, height, P: Array.from({ length: per }, () => ({ a: rnd() * 6.28, r: Math.sqrt(rnd()), ph: rnd(), sp: 0.3 + rnd() * 0.5 })) }); },
    // how deep a point is in falls mist (0..1): for fog boosts
    amountAt(p) { let m = 0; for (const s of SRC) m = Math.max(m, 1 - smooth(s.radius, 40, p.distanceTo(s.pos))); return m; },
    update(dt, now) {
      S.begin();
      for (const s of SRC) for (const p of s.P) {
        const t = (now * p.sp * 0.25 + p.ph) % 1;
        const r = s.radius * (0.3 + p.r * 0.7) * (0.6 + t * 0.6), a = p.a + t * 0.6;
        ctx.wind.at(s.pos.x, s.pos.z, _w);
        const x = s.pos.x + Math.cos(a) * r + _w.x * t * 1.5, z = s.pos.z + Math.sin(a) * r + _w.z * t * 1.5, y = s.pos.y + t * s.height * (0.5 + p.r);
        S.push(x, y, z, 0.07, PAL.stone, 1.2 * (1 - t) * smooth(0, 0.1, t), 1, G['·']);
      }
      S.end();
    },
  };
}

// ------------------------------------------------------------------- grass
// Stand-in glyph grass for the harness (the world's grass is r0's): one blade
// glyph '| / \ ! i' per blade, leaning with the wind field and gusts, parting
// round the wisp (radius 1.5 m). Tips catch the light.
function grass(ctx, opts) {
  const rnd = rng(97), fields = [];
  const S = new GlyphSprites({ max: Math.max(64, ctx.count(opts.count ?? 4000)), orient: 'upright', name: 'grass', blending: 'add' });
  ctx.layer.add(S.mesh);
  const GL = gi('||!i|:');
  return {
    S,
    addField({ x = 0, z = 0, w = 20, d = 20, count = 2000, avoid = null }) {
      const B = [];
      for (let i = 0; i < ctx.count(count); i++) {
        const bx = x + (rnd() - 0.5) * w, bz = z + (rnd() - 0.5) * d;
        if (avoid && avoid(bx, bz)) continue;
        if (ctx.waterAt(bx, bz)) continue;
        B.push({ x: bx, z: bz, y: ctx.heightAt(bx, bz), h: 0.25 + rnd() * rnd() * 0.55, g: GL[Math.floor(rnd() * GL.length)], ph: rnd() * 6, t: rnd() });
      }
      fields.push(B); return B;
    },
    update(dt, now) {
      S.begin();
      const wisp = ctx.wisp, cam = ctx.camera.position;
      const light = 0.25 + 0.6 * ctx.env.light;
      for (const B of fields) for (const b of B) {
        const dx = b.x - cam.x, dz = b.z - cam.z;
        if (dx * dx + dz * dz > 50 * 50) continue;
        ctx.wind.at(b.x, b.z, _w);
        // lean: wind across the camera's right axis tilts the glyph
        let lean = (_w.x * ctx.cameraRight.x + _w.z * ctx.cameraRight.z) * 0.35 + Math.sin(now * 1.3 + b.ph) * 0.05 * (0.4 + _w.s);
        if (wisp && wisp.active) {
          const wx = b.x - wisp.position.x, wz = b.z - wisp.position.z, wd = Math.hypot(wx, wz);
          if (wd < 1.5) lean += ((wx * ctx.cameraRight.x + wz * ctx.cameraRight.z) / (wd + 0.2)) * (1 - wd / 1.5) * 0.9;
        }
        const g = Math.abs(lean) > 0.25 ? (lean > 0 ? G['/'] : G['\\']) : b.g;
        // dense and dark; only some tips catch the light (plan §0.2)
        const tip = b.t > 0.8;
        const k = light * (tip ? 0.75 : 0.3 + 0.2 * b.t);
        const fade = Math.min(1, (dx * dx + dz * dz) / 9);   // thin out right under the lens
        S.push(b.x, b.y, b.z, b.h, tip ? PAL.grassTip : PAL.grass, k, fade, g, -lean * 0.6);
      }
      S.end();
    },
  };
}

// ------------------------------------------------------------------ facade
const SYSTEMS = { fireflies, moths, motes, leaves, smoke, birds, koi, mist, grass };

export function createAmbient(rawCtx, opts = {}) {
  const ctx = makeCtx(rawCtx);
  ctx.cameraRight = ctx.cameraRight || V();
  const out = {}, list = [];
  for (const [k, make] of Object.entries(SYSTEMS)) {
    const o = opts[k];
    if (o === false) continue;
    out[k] = make(ctx, typeof o === 'object' ? o : {});
    list.push(out[k]);
  }
  let now = 0;
  out.update = (dt) => {
    now += dt;
    ctx.cameraRight.set(1, 0, 0).applyQuaternion(ctx.camera.quaternion); ctx.cameraRight.y = 0; ctx.cameraRight.normalize();
    for (const s of list) s.update(dt, now);
  };
  out.dispose = () => { for (const s of list) s.S.dispose(); };
  out.ctx = ctx;
  return out;
}

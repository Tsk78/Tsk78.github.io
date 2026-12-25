import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GlyphSprites, G, rng, smooth } from './glyphs.js';
import { lin, mixed } from '../../../js/palette.js';

// Creatures of the vale (plan §5.1) that the ambient module does not draw:
//   palfrey  the white horse in a red-and-navy caparison grazing in the
//            Hearthstead paddock (the main site's CC0 horse, ../assets/life/
//            horse.glb, printed with surface glyphs). Grazes, shifts its
//            weight, lifts its head and watches the reader inside 15 m, walks
//            off to another graze spot inside 5 m. Desktop only.
//   heron    in the Mere shallows near plan (200, 130). Stands, stalks, strikes
//            at the koi every 60-120 s, flies off when the reader comes within
//            12 m and returns 40 s later. Glyph sprites (cheap everywhere).
//   deer     a doe and her fawn in the Moonring meadow at dusk and dawn.
//            Graze, look up, wander; bound off into the dark when the reader
//            runs at them (or walks inside 7 m), and come back later.
//   ravens   24 at Beacon Keep, on the plan's schedule: perched on the
//            battlements through the night (hops, preening, one short sortie
//            now and then), the first birds wheel over the keep at moonset
//            (t >= 0.75), most are aloft at dawn, and they burst out in a fan
//            when the beacon is lit (story:beacon).
//
//   const cr = createCreatures(RM, life);
//   cr.update(dt); cr.census(); cr.dispose();

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;
const angTo = (a, b) => { let d = b - a; d -= Math.round(d / TAU) * TAU; return d; };
const MIRROR = { '/': '\\', '\\': '/', '<': '>', '>': '<', '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', 'd': 'b', 'b': 'd', 'p': 'q', 'q': 'p' };

const COL = {
  heron: mixed('ash', 'moon', 0.35), heronHi: lin('bone'), beak: mixed('amber', 'ash', 0.35), leg: mixed('ash', 'haze', 0.5),
  doe: mixed('dusk', 'ash', 0.45), doeDark: mixed('dusk', 'haze', 0.55), tail: lin('bone'), fawnSpot: mixed('bone', 'dusk', 0.2),
  raven: mixed('haze', 'moon', 0.25), ravenEye: lin('amber'),
};

export function createCreatures(RM, life, opts = {}) {
  const ctx = life.ctx;
  const mobile = RM.mobile;
  const rnd = rng(4242);
  const range = (a, b) => a + (b - a) * rnd();
  const planW = (x, y) => RM.coords.toWorld(x, y);                // ground height
  const water = (X, Z) => RM.terrain.waterAt(X, Z);                 // number or null
  const ground = (X, Z) => RM.terrain.heightAt(X, Z);
  const player = RM.player;
  const S = new GlyphSprites({ max: 420, name: 'creatures', minPx: 3 });
  ctx.layer.add(S.mesh);
  const camRight = V();
  // census: what moved this frame, and where
  const moving = new Map();
  const mark = (name, p) => { moving.set(name, p); };
  const out = { sprites: S };

  // a figure drawn from glyph parts on a camera-facing plane through p,
  // mirrored to face its heading (+1 = toward camera right)
  function figure(p, face, light) {
    const r = camRight;
    return (dx, dy, ch, size, col, k = 1, a = 0.95) => {
      const g = face > 0 ? ch : (MIRROR[ch] || ch);
      S.push(p.x + r.x * face * dx, p.y + dy, p.z + r.z * face * dx, size, col, k * light, a, G[g] ?? G['?']);
    };
  }
  const faceOf = (dir) => ((dir.x * camRight.x + dir.z * camRight.z) >= 0 ? 1 : -1);

  // ---------------------------------------------------------------- heron
  out.heron = (() => {
    // shallows: under water by less than 0.7 m, near plan (200, 130)
    const c = planW(200, 130);
    const shallow = (X, Z) => { const w = water(X, Z); return w !== null && w - ground(X, Z) < 0.7 && w - ground(X, Z) > 0.08; };
    const find = (cx, cz, r0, r1, n) => {
      const list = [];
      for (let k = 0; k < 400 && list.length < n; k++) {
        const a = rnd() * TAU, d = range(r0, r1), X = cx + Math.cos(a) * d, Z = cz + Math.sin(a) * d;
        if (shallow(X, Z) && list.every((q) => Math.hypot(q.x - X, q.z - Z) > 2.5)) list.push(V(X, water(X, Z), Z));
      }
      return list;
    };
    const spots = find(c.x, c.z, 0, 16, 5);
    const far = find(c.x, c.z, 28, 46, 3);
    if (!spots.length) return null;
    const H = { st: 'stand', t: 3, p: spots[0].clone(), from: V(), to: V(), u: 0, dur: 1, dir: V(1, 0, 0), strikeIn: range(20, 40), strikeT: 0, away: 0, face: 1, splashed: false };
    const faceTo = (x, z) => { H.dir.set(x - H.p.x, 0, z - H.p.z).normalize(); };
    const fly = (to) => { H.st = 'fly'; H.from.copy(H.p); H.to.copy(to); H.u = 0; H.dur = Math.max(2, H.p.distanceTo(to) / 6); faceTo(to.x, to.z); };
    return {
      H, spots, far,
      update(dt, now, light) {
        const K = player.position, dk = Math.hypot(H.p.x - K.x, H.p.z - K.z);
        // flies off if the reader passes within 12 m; returns 40 s later
        if ((H.st === 'stand' || H.st === 'stalk' || H.st === 'strike') && dk < 12) {
          const list = (far.length ? far : spots).filter((s) => Math.hypot(s.x - K.x, s.z - K.z) > 20);
          fly(list[Math.floor(rnd() * list.length)] || far[0] || spots[0]); H.away = 40; H.returning = true;
        }
        if (H.st === 'stand' && H.returning && (H.away -= dt) <= 0) {
          const home = spots.filter((s) => Math.hypot(s.x - K.x, s.z - K.z) > 14);
          if (home.length) { fly(home[Math.floor(rnd() * home.length)]); H.returning = false; } else H.away = 5;
        }
        if (H.st === 'stand' && !H.returning) {
          H.strikeIn -= dt;
          if (H.strikeIn <= 0) { H.st = 'strike'; H.strikeT = 0; H.strikeIn = range(60, 120); }
          else if ((H.t -= dt) <= 0) {
            if (rnd() < 0.6) {
              const s = spots[Math.floor(rnd() * spots.length)];
              H.st = 'stalk'; H.from.copy(H.p); H.to.copy(s); H.u = 0; H.dur = Math.max(1.5, H.p.distanceTo(s) / 0.35); faceTo(s.x, s.z);
            } else { H.t = range(3, 6); faceTo(H.p.x + range(-1, 1), H.p.z + range(-1, 1)); }
          }
        }
        let neck = 0, lean = 0, beak = 0, legs = true, wings = null;
        if (H.st === 'stalk') {
          H.u += dt / H.dur;
          H.p.lerpVectors(H.from, H.to, Math.min(1, H.u)); lean = 0.04; neck = -0.06;
          if (Math.floor(H.u * H.dur * 1.6) % 2) H.p.y += 0.01;
          if (H.u >= 1) { H.st = 'stand'; H.t = range(5, 12); }
          mark('heron', H.p);
        } else if (H.st === 'strike') {
          H.strikeT += dt;
          const k = H.strikeT < 0.6 ? H.strikeT / 0.6 : H.strikeT < 0.85 ? 1 : Math.max(0, 1 - (H.strikeT - 0.85) / 0.8);
          beak = H.strikeT < 0.45 ? -0.2 * (H.strikeT / 0.45) : k;
          if (H.strikeT >= 0.6 && !H.splashed) {
            H.splashed = true;
            const sx = H.p.x + H.dir.x * 0.6, sz = H.p.z + H.dir.z * 0.6;
            try { life.magic?.ripple(sx, sz, { strength: 0.6 }); life.ambient?.koi?.attract(sx, sz, 2); } catch (e) { /* optional */ }
          }
          if (H.strikeT > 1.8) { H.st = 'stand'; H.t = range(4, 8); H.splashed = false; }
          mark('heron', H.p);
        } else if (H.st === 'fly') {
          H.u += dt / H.dur;
          const u = Math.min(1, H.u);
          H.p.lerpVectors(H.from, H.to, u); H.p.y += Math.sin(u * Math.PI) * 6 + 0.4 * Math.min(1, u * 8) * Math.min(1, (1 - u) * 8);
          legs = false; wings = ['bird0', 'bird1', 'bird2', 'bird1'][Math.floor((now * 2.2) % 1 * 4)];
          if (H.u >= 1) { H.st = 'stand'; H.t = range(4, 8); H.p.copy(H.to); }
          mark('heron', H.p);
        } else {
          neck = 0.02 * Math.sin(now * 0.7);   // the slow sway of a standing heron
          if (Math.sin(now * 0.31) > 0.995) mark('heron', H.p);
        }
        // draw: about 1.1 m tall, feet in the water
        const fx = H.dir.x * camRight.x + H.dir.z * camRight.z;
        if (Math.abs(fx) > 0.2) H.face += (Math.sign(fx) - H.face) * Math.min(1, dt * 6);
        const P = figure(H.p, H.face >= 0 ? 1 : -1, light);
        const s = 1.3;
        if (wings) {
          P(0, 0.55 * s, wings, 1.3, COL.heron, 0.95);
          P(0.36, 0.62 * s, '<', 0.26, COL.heronHi, 0.9);
          P(-0.55, 0.52 * s, '-', 0.36, COL.leg, 0.8);
          return;
        }
        if (legs) { P(0, 0.12 * s, '|', 0.32, COL.leg, 0.75); P(0.04, 0.36 * s, '|', 0.3, COL.leg, 0.75); }
        P(-0.03 + lean, 0.56 * s, '@', 0.42, COL.heron, 0.95);
        P(-0.28 + lean, 0.5 * s, '/', 0.26, COL.heron, 0.8);
        if (beak > 0.05) {
          P(0.22 + 0.2 * beak, (0.7 - 0.2 * beak) * s, '\\', 0.3, COL.heron, 0.95);
          P(0.37 + 0.25 * beak, (0.72 - 0.4 * beak) * s, 'o', 0.16, COL.heronHi, 1);
          P(0.52 + 0.27 * beak, (0.68 - 0.5 * beak) * s, '\\', 0.2, COL.beak, 0.95);
        } else {
          const pull = Math.min(0, beak);
          P(0.15 + pull * 0.4, (0.8 + neck) * s, ')', 0.32, COL.heron, 0.95);
          P(0.19 + pull * 0.6, (1.0 + neck) * s, 'o', 0.16, COL.heronHi, 1);
          P(0.36 + pull * 0.6, (0.99 + neck) * s, '-', 0.22, COL.beak, 0.95);
          P(0.06 + pull * 0.6, (1.05 + neck) * s, '`', 0.13, COL.heronHi, 0.7);
        }
      },
      get state() { return H.st; },
      get position() { return H.p; },
    };
  })();

  // ----------------------------------------------------------------- deer
  out.deer = (() => {
    // the Moonring meadow: the open slope north-west of the stones, with the
    // dark of the ridge behind it to vanish into
    const centre = planW(opts.deerAt?.[0] ?? 396, opts.deerAt?.[1] ?? 252);
    const R = 9;
    const okAt = (X, Z) => RM.terrain.canStand(X, Z) && Math.hypot(X - centre.x, Z - centre.z) < R + 30;
    const pick = (cx, cz, r) => {
      for (let k = 0; k < 40; k++) { const a = rnd() * TAU, d = Math.sqrt(rnd()) * r, X = cx + Math.cos(a) * d, Z = cz + Math.sin(a) * d; if (okAt(X, Z)) return V(X, ground(X, Z), Z); }
      return V(cx, ground(cx, cz), cz);
    };
    const mk = (fawn) => ({ fawn, p: pick(centre.x, centre.z, R * 0.6), from: V(), to: V(), dir: V(1, 0, 0), st: 'graze', t: range(2, 6), u: 0, dur: 1, gait: 0, head: 0, face: 1, alpha: 1 });
    const doe = mk(false), fawn = mk(true);
    fawn.p.copy(doe.p).add(V(1.4, 0, 0.9)); fawn.p.y = ground(fawn.p.x, fawn.p.z);
    const D = [doe, fawn];
    let away = 0;
    const flee = (from) => {
      for (const d of D) {
        const dir = V(d.p.x - from.x, 0, d.p.z - from.z).normalize();
        dir.lerp(V(0.35, 0, -1).normalize(), 0.5).normalize();   // away, and up toward the ridge (north is -Z)
        d.from.copy(d.p); d.to.copy(d.p).addScaledVector(dir, 28 + (d.fawn ? 2 : 0)); d.to.y = ground(d.to.x, d.to.z);
        d.st = 'flee'; d.u = 0; d.dur = 28 / 6.5; d.dir.copy(dir);
      }
      away = range(30, 45);
    };
    return {
      D,
      update(dt, now, light) {
        // dusk and dawn only (t < 0.2 or t > 0.75)
        const t = RM.time.t;
        const vis = Math.max(1 - smooth(0.12, 0.25, t), smooth(0.72, 0.85, t));
        if (vis < 0.02 && doe.st !== 'flee') return;
        const K = player.position, sp = player.speed || 0;
        const dk = Math.hypot(doe.p.x - K.x, doe.p.z - K.z);
        if (doe.st !== 'flee' && doe.st !== 'gone' && (dk < 7 || (dk < 18 && sp > 3.5))) flee(K);
        if (doe.st === 'gone') {
          if ((away -= dt) <= 0 && dk > 22) {
            for (const d of D) { d.st = 'return'; d.from.copy(d.p); d.to.copy(pick(centre.x, centre.z, R * 0.6)); if (d.fawn) d.to.add(V(1.3, 0, 0.8)); d.u = 0; d.dur = d.from.distanceTo(d.to) / 1.1; d.dir.set(d.to.x - d.p.x, 0, d.to.z - d.p.z).normalize(); }
          }
          return;
        }
        for (const d of D) {
          if (d.st === 'flee') {
            d.u += dt / d.dur;
            const u = Math.min(1, d.u);
            d.p.lerpVectors(d.from, d.to, u); d.p.y = ground(d.p.x, d.p.z) + Math.abs(Math.sin(u * d.dur * 5.2)) * 0.45;
            d.gait = 2; d.alpha = 1 - smooth(0.6, 1, u);
            if (d.u >= 1) { d.st = 'gone'; }
          } else if (d.st === 'walk' || d.st === 'return') {
            d.u += dt / d.dur;
            d.p.lerpVectors(d.from, d.to, Math.min(1, d.u)); d.p.y = ground(d.p.x, d.p.z);
            d.gait = 1; d.alpha = d.st === 'return' ? smooth(0, 0.3, d.u) : 1;
            if (d.u >= 1) { d.st = 'graze'; d.t = range(4, 9); d.gait = 0; }
          } else if ((d.t -= dt) <= 0) {
            d.gait = 0; d.alpha = 1;
            if (d.fawn) {   // the fawn keeps near its mother
              const to = doe.p.clone().add(V(range(-1.6, 1.6), 0, range(-1.6, 1.6)));
              if (d.p.distanceTo(to) > 1.2) { d.st = 'walk'; d.from.copy(d.p); d.to.copy(to); d.u = 0; d.dur = d.from.distanceTo(to) / 0.9; d.dir.set(to.x - d.p.x, 0, to.z - d.p.z).normalize(); }
              else { d.st = d.st === 'graze' ? 'look' : 'graze'; d.t = range(2, 5); }
            } else {
              const r = rnd();
              if (r < 0.35) { const to = pick(centre.x, centre.z, R); d.st = 'walk'; d.from.copy(d.p); d.to.copy(to); d.u = 0; d.dur = Math.max(1, d.from.distanceTo(to) / 0.8); d.dir.set(to.x - d.p.x, 0, to.z - d.p.z).normalize(); }
              else { d.st = d.st === 'graze' ? 'look' : 'graze'; d.t = d.st === 'look' ? range(2, 4) : range(4, 9); if (d.st === 'look') d.dir.set(K.x - d.p.x, 0, K.z - d.p.z).normalize(); }
            }
          }
          d.head += ((d.st === 'graze' ? 1 : 0) - d.head) * Math.min(1, dt * 2.5);
          if (d.st !== 'graze' && d.st !== 'look') mark(d.fawn ? 'fawn' : 'doe', d.p);
          else if (Math.abs(d.head - (d.st === 'graze' ? 1 : 0)) > 0.05 || Math.sin(now * 1.3 + (d.fawn ? 2 : 0)) > 0.9) mark(d.fawn ? 'fawn' : 'doe', d.p);   // head and tail flicks
          this.draw(d, now, light * vis);
        }
      },
      draw(d, now, light) {
        const fx = d.dir.x * camRight.x + d.dir.z * camRight.z;
        if (Math.abs(fx) > 0.15) d.face += (Math.sign(fx) - d.face) * 0.2;
        const f = d.face >= 0 ? 1 : -1;
        const s = d.fawn ? 0.62 : 1;
        const P0 = figure(d.p, f, light);
        const P = (dx, dy, ch, size, col, k = 1) => P0(dx * s, dy * s, ch, size * s, col, k, 0.95 * d.alpha);
        const g = d.gait, ph = now * (g === 2 ? 9 : 4.5);
        // legs
        const legs = [[-0.48, 0], [-0.34, 1.6], [0.3, 3.1], [0.44, 4.7]];
        for (const [x, o] of legs) {
          const sw = g ? Math.sin(ph + o) : 0;
          P(x + sw * 0.06, 0.32, g === 2 ? (sw > 0 ? '/' : '\\') : (g && Math.abs(sw) > 0.5 ? (sw > 0 ? '/' : '\\') : '|'), 0.56, COL.doeDark, 0.9);
        }
        // body
        const bob = g === 1 ? Math.sin(ph * 2) * 0.02 : 0;
        P(-0.56, 0.86 + bob, '(', 0.52, COL.doe);
        P(-0.24, 0.9 + bob, '=', 0.52, COL.doe);
        P(0.08, 0.9 + bob, '=', 0.52, COL.doe);
        P(0.4, 0.86 + bob, ')', 0.52, COL.doe);
        if (d.fawn) { P(-0.22, 0.98, ':', 0.3, COL.fawnSpot, 0.8); P(0.1, 0.98, ':', 0.3, COL.fawnSpot, 0.8); }
        P(-0.66, 1.0 + bob + (Math.sin(now * 3 + s) > 0.8 ? 0.06 : 0), '`', 0.26, COL.tail, 1.1);   // the white tail flick
        // neck and head: up (look / walk) or down (graze)
        const h = d.head;
        const nx = 0.56 + 0.1 * h, ny = 1.18 - 0.42 * h;
        P(nx, ny, h > 0.5 ? '\\' : '/', 0.42, COL.doe);
        const hx = 0.72 + 0.12 * h, hy = 1.48 - 0.86 * h;
        P(hx, hy, '@', 0.26, COL.doe);
        P(hx + 0.14, hy - 0.03, '-', 0.18, COL.doeDark);
        P(hx - 0.04, hy + 0.18, 'v', 0.2, COL.doe, 0.9);   // ears
      },
      get state() { return doe.st; },
      get position() { return doe.p; },
    };
  })();

  // --------------------------------------------------------------- ravens
  out.ravens = (() => {
    const F = RM.landmarks.get('F');
    const keep = F ? F.position.clone() : planW(428, 124);
    const R = [];
    let top = keep.y + 26.2;
    const fallback = () => {
      // the battlement walk: 10 x 10 m, 26.2 m up
      const list = [];
      for (let i = 0; i < 24; i++) { const side = i % 4, u = ((i >> 2) / 6) * 9.6 - 4.8; const lx = side < 2 ? (side ? 5 : -5) : u, lz = side < 2 ? u : (side === 2 ? 5 : -5); list.push(V(keep.x + lx, top, keep.z + lz)); }
      return list;
    };
    const perches = () => {
      const man = F?.manifest?.extra?.ravenPerches;
      if (F?.real && F.modelRoot && man) {
        F.modelRoot.updateMatrixWorld(true);
        const list = man.map((p) => F.modelRoot.localToWorld(V(...p)));
        top = Math.max(...list.map((p) => p.y));
        while (list.length < 24) { const b = list[list.length % man.length]; list.push(b.clone().add(V(range(-0.6, 0.6), 0, range(-0.6, 0.6)))); }
        return list;
      }
      return fallback();
    };
    const home = perches();
    for (let i = 0; i < 24; i++) R.push({ i, home: home[i].clone(), p: home[i].clone(), st: 'perch', hop: range(1, 8), ph: rnd() * TAU, rank: rnd(), r: range(9, 22), h: range(4, 14), w: (rnd() < 0.5 ? -1 : 1) * range(0.25, 0.4), a: rnd() * TAU, u: 0, sortie: 0, v: V(), fp: rnd() * 4 });
    let burstT = 0, nextSortie = range(8, 18);
    const loop = (b, now, out) => out.set(keep.x + Math.cos(b.a) * b.r, top + b.h + Math.sin(now * 0.4 + b.ph) * 1.5, keep.z + Math.sin(b.a) * b.r);
    const tmp = V();
    return {
      R,
      // the model streams in after boot: move the perches onto it
      rehome() { const h = perches(); R.forEach((b, i) => { b.home.copy(h[i]); if (b.st === 'perch') b.p.copy(h[i]); }); },
      burst(dirs = null) {
        burstT = 9;
        R.forEach((b, i) => {
          const d = dirs && dirs.length ? dirs[i % dirs.length].clone() : V(Math.cos(i * 2.4), 0, Math.sin(i * 2.4));
          d.y = 0; d.normalize().applyAxisAngle(V(0, 1, 0), (rnd() - 0.5) * 0.6);
          b.st = 'burst'; b.v.copy(d).multiplyScalar(range(7, 11)).add(V(0, range(3, 6), 0)); b.u = 0;
        });
      },
      // share of the flock aloft by time of day: night roost, the first birds at
      // moonset, most of them up at dawn
      share(t) { return 0.02 + 0.33 * smooth(0.72, 0.8, t) + 0.35 * smooth(0.9, 1.0, t); },
      update(dt, now, light) {
        const share = this.share(RM.time.t);
        // night: now and then one raven takes a short turn round the keep
        if ((nextSortie -= dt) <= 0) { const b = R[Math.floor(rnd() * R.length)]; if (b.st === 'perch') { b.sortie = range(8, 14); b.st = 'up'; b.u = 0; b.a = Math.atan2(b.p.z - keep.z, b.p.x - keep.x); } nextSortie = range(12, 24); }
        if (burstT > 0) burstT -= dt;
        let up = 0;
        for (const b of R) {
          const want = b.rank < share || b.sortie > 0;
          if (b.sortie > 0) b.sortie -= dt;
          if (b.st === 'perch') {
            if (want && burstT <= 0) { b.st = 'up'; b.u = 0; b.a = Math.atan2(b.p.z - keep.z, b.p.x - keep.x); }
            b.hop -= dt;
            let y = 0;
            if (b.hop < 0) { y = Math.sin(-b.hop / 0.35 * Math.PI) * 0.22; if (b.hop < -0.35) b.hop = range(2, 7); mark('raven', b.p); }
            const preen = Math.sin(now * 0.7 + b.ph) > 0.97;
            if (preen) mark('raven', b.p);
            S.push(b.p.x, b.p.y + 0.2 + y, b.p.z, 0.55, COL.raven, 1.0 * light, 1, preen ? G.bird0 : G['^']);
            continue;
          }
          up++;
          mark('raven', b.p);
          if (b.st === 'burst') {
            b.u += dt; b.p.addScaledVector(b.v, dt); b.v.y -= dt * 0.5;
            if (b.u > 6) { b.st = 'circle'; b.a = Math.atan2(b.p.z - keep.z, b.p.x - keep.x); b.r = range(14, 26); }
          } else if (b.st === 'up') {
            b.u += dt / 2.2;
            loop(b, now, tmp); b.p.lerp(tmp, Math.min(1, dt * 1.6 + b.u * 0.2));
            b.a += b.w * dt;
            if (b.u >= 1) b.st = 'circle';
          } else if (b.st === 'circle') {
            b.a += b.w * dt;
            loop(b, now, tmp); b.p.lerp(tmp, Math.min(1, dt * 1.2));
            if (!want && burstT <= 0) { b.st = 'down'; b.u = 0; b.from = b.p.clone(); }
          } else if (b.st === 'down') {
            b.u += dt / 3;
            const u = Math.min(1, b.u), e = u * u * (3 - 2 * u);
            b.p.lerpVectors(b.from, b.home, e); b.p.y += Math.sin(u * Math.PI) * 2;
            if (b.u >= 1) { b.st = 'perch'; b.p.copy(b.home); b.hop = range(1, 4); }
          }
          const flap = [G.bird0, G.bird1, G.bird2, G.bird1][Math.floor((now * (b.st === 'circle' ? 5 : 8) + b.fp) % 4)];
          S.push(b.p.x, b.p.y, b.p.z, 0.8, COL.raven, 1.1 * light, 1, flap);
        }
        this.aloft = up;
      },
      aloft: 0,
      keep,
    };
  })();

  // ---------------------------------------------------------------- comet
  // Waystone Rise's wonder (§3.1): every 30 s at night a slow comet glyph
  // (*~~~) crosses the southern sky, seen best from the arrival
  out.comet = (() => {
    const A = planW(70, 60);
    let t = 12, run = -1;
    const from = V(), to = V(), p = V();
    return {
      fire() { t = 0; },
      update(dt, now, light) {
        if (RM.time.night < 0.3) { run = -1; return; }
        if (run < 0) { if ((t -= dt) <= 0) { run = 0; t = 30; const y = A.y + 70 + rnd() * 40; from.set(A.x - 260, y, A.z + 220); to.set(A.x + 260, y - 30, A.z + 260); } return; }
        run += dt / 7;
        if (run >= 1) { run = -1; return; }
        p.lerpVectors(from, to, run);
        const fade = Math.sin(run * Math.PI);
        const dir = V().subVectors(to, from).normalize();
        S.push(p.x, p.y, p.z, 4.2, lin('bone'), 2.2 * fade, 1, G['*']);
        for (let i = 1; i <= 5; i++) S.push(p.x - dir.x * i * 4.2, p.y - dir.y * i * 4.2, p.z - dir.z * i * 4.2, 3.6, lin('moon'), 1.4 * fade * (1 - i / 6), 1, G['~']);
        mark('comet', A);
      },
    };
  })();

  // -------------------------------------------------------------- palfrey
  out.palfrey = (() => {
    if (mobile || RM.params.has('nohorse') || opts.palfrey === false) return null;
    // the paddock south of the millrace, in the foreground left of K2
    const SPOTS0 = [[116, 163], [121, 160], [125, 164], [118, 157], [112, 160]];
    const H = { ready: false, st: 'graze', t: 4, pos: V(), yaw: 0.6, to: null, act: {}, cur: null, spots: [] };
    const sp = SPOTS0.map(([x, y]) => planW(x, y)).filter((p) => RM.terrain.canStand(p.x, p.z) && !water(p.x, p.z));
    H.spots = sp.length >= 2 ? sp : SPOTS0.map(([x, y]) => planW(x, y));
    H.pos.copy(H.spots[0]);
    const loader = new GLTFLoader();
    loader.loadAsync('../assets/life/horse.glb').then((g) => {
      const root = g.scene;
      // size it from its posed (skinned) bounds: about 2.15 m to the ear tips
      const mixer = new THREE.AnimationMixer(root);
      const idle = g.animations.find((c) => c.name === 'Idle');
      if (idle) { mixer.clipAction(idle).play(); mixer.update(0); }
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root, true);
      root.scale.multiplyScalar(2.15 / Math.max(0.01, box.max.y - box.min.y));
      mixer.stopAllAction(); mixer.uncacheRoot(root);
      root.traverse((m) => {
        if (!m.isMesh) return;
        m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.userData.fine = true;
        for (const x of [].concat(m.material)) {
          const n = (x.name || '').toLowerCase();
          // the white palfrey: bone coat, ash mane, ink hooves and eyes
          x.color.copy(n.includes('hoof') || n.includes('hooves') || n.includes('eye_black') ? lin('ink') : n.includes('hair') ? mixed('ash', 'moon', 0.3) : n.includes('muzzle') ? mixed('haze', 'ash', 0.4) : n.includes('light') ? lin('bone') : mixed('bone', 'ash', 0.25));
          x.roughness = 0.85; x.metalness = 0;
        }
      });
      H.group = new THREE.Group(); H.group.name = 'palfrey'; H.group.add(root);
      // the caparison: a vermilion cloth over the back with an indigo hem,
      // hung from the mid-back bone so it rides with the walk
      H.group.updateMatrixWorld(true);
      const bone = root.getObjectByName('Torso2') || root.getObjectByName('Torso');
      if (bone) {
        // built in the horse's frame (faces +Z, about 2.15 m to the ears; the
        // spine runs at y 1.2-1.4 from z -0.9 to 0.75)
        const red = new THREE.MeshStandardMaterial({ color: lin('vermilion'), roughness: 0.9, side: THREE.DoubleSide });
        const hemMat = new THREE.MeshStandardMaterial({ color: mixed('indigo', 'haze', 0.6), roughness: 0.9 });
        const L = 1.25, rad = 0.3, zc = -0.1, yc = 1.2, half = 1.9;
        const cap = new THREE.Group(); cap.name = 'caparison';
        const top = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, L, 16, 1, true, Math.PI - half, half * 2), red);
        top.rotation.x = Math.PI / 2;   // the open half-tube lies along the back
        cap.add(top);
        const ex = rad * Math.sin(half), ey = rad * Math.cos(half);   // where the tube's edge ends
        for (const sd of [-1, 1]) {
          const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.46, L), red);
          skirt.position.set(sd * (ex + 0.02), ey - 0.23, 0); skirt.rotation.z = sd * 0.08; cap.add(skirt);
          const hem = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, L * 1.01), hemMat);
          hem.position.set(sd * (ex + 0.04), ey - 0.44, 0); hem.rotation.z = sd * 0.08; cap.add(hem);
        }
        cap.position.set(0, yc, zc);
        H.group.add(cap);
        H.group.updateMatrixWorld(true);
        bone.attach(cap);
        cap.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.userData.fine = true; } });
      }
      RM.scene.add(H.group);
      RM.glyph.apply(H.group, { cell: 0.03, density: 0.9 });
      H.mixer = new THREE.AnimationMixer(root);
      for (const c of g.animations) H.act[c.name] = H.mixer.clipAction(c);
      H.walkSpeed = 1.25;
      play('Eating', 0);
      H.ready = true;
    }).catch((e) => console.warn('[life] palfrey', e));
    function play(name, fade = 0.5) {
      const a = H.act[name];
      if (!a || H.cur === a) return;
      a.reset().play();
      if (H.cur) H.cur.crossFadeTo(a, fade, false); else a.setEffectiveWeight(1);
      H.cur = a;
    }
    return {
      H,
      update(dt) {
        if (!H.ready) return;
        const K = player.position, dk = Math.hypot(K.x - H.pos.x, K.z - H.pos.z);
        if (H.st !== 'walk' && dk < 5) {
          const list = H.spots.filter((s) => Math.hypot(s.x - K.x, s.z - K.z) > 7).sort((a, b) => a.distanceTo(H.pos) - b.distanceTo(H.pos));
          if (list[0]) { H.to = list[0].clone().add(V(range(-0.6, 0.6), 0, range(-0.6, 0.6))); H.st = 'walk'; play('Walk', 0.4); }
        } else if (H.st === 'graze' && dk < 15) { H.st = 'alert'; play('Idle', 0.6); }
        else if (H.st === 'alert' && dk > 17) { H.st = 'graze'; play('Eating', 0.8); H.t = range(6, 12); }
        else if (H.st === 'graze' && (H.t -= dt) <= 0) { H.st = 'shift'; H.t = range(2.5, 4); play('Idle', 0.7); }
        else if (H.st === 'shift' && (H.t -= dt) <= 0) {
          // now and then walk a few metres to fresh grass (plan: walk 3 m)
          if (rnd() < 0.4) { const s = H.spots[Math.floor(rnd() * H.spots.length)]; H.to = s.clone(); H.st = 'walk'; play('Walk', 0.5); }
          else { H.st = 'graze'; H.t = range(7, 14); play('Eating', 0.7); }
        }
        let want = H.yaw;
        if (H.st === 'walk' && H.to) {
          const dx = H.to.x - H.pos.x, dz = H.to.z - H.pos.z, d = Math.hypot(dx, dz);
          want = Math.atan2(dx, dz);
          const step = Math.min(d, H.walkSpeed * dt * Math.max(0, Math.cos(angTo(H.yaw, want))));
          H.pos.x += (dx / (d || 1)) * step; H.pos.z += (dz / (d || 1)) * step;
          if (d < 0.15) { H.st = 'graze'; H.t = range(6, 12); play('Eating', 0.6); }
        } else if (H.st === 'alert') want = Math.atan2(K.x - H.pos.x, K.z - H.pos.z);
        H.yaw += angTo(H.yaw, want) * Math.min(1, dt * (H.st === 'alert' ? 1.2 : 2));
        H.group.position.set(H.pos.x, ground(H.pos.x, H.pos.z) - 0.02, H.pos.z);
        H.group.rotation.y = H.yaw;
        H.mixer.update(dt);
        mark('palfrey', H.pos);   // always animated (tail, breathing, grazing)
      },
      get state() { return H.st; },
      get position() { return H.pos; },
    };
  })();

  // ------------------------------------------------------------- wiring
  const onModel = (s) => { if (s?.id === 'F') out.ravens?.rehome(); };
  RM.on?.('modelLoaded', onModel);
  const onBeacon = () => {
    // fan out toward the west and south (the way the reader came), §2.6
    const dirs = [-2.6, -2.1, -1.6, -1.1, -0.6, 2.6].map((a) => V(Math.cos(a), 0, Math.sin(a)));
    out.ravens?.burst(dirs);
  };
  RM.on?.('story:beacon', onBeacon);

  let now = 0;
  out.update = (dt) => {
    now += dt;
    moving.clear();
    camRight.set(1, 0, 0).applyQuaternion(RM.camera.quaternion); camRight.y = 0; camRight.normalize();
    const light = 0.75 + 0.5 * (ctx.env.light ?? 0.3);
    S.begin();
    out.heron?.update(dt, now, light);
    out.deer?.update(dt, now, light);
    out.ravens?.update(dt, now, light);
    out.comet?.update(dt, now, light);
    S.end();
    out.palfrey?.update(dt);
  };
  out.moving = moving;
  out.dispose = () => {
    RM.off?.('story:beacon', onBeacon); RM.off?.('modelLoaded', onModel);
    S.dispose?.(); S.mesh.removeFromParent();
    if (out.palfrey?.H.group) out.palfrey.H.group.removeFromParent();
  };
  return out;
}

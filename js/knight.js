import { CONFIG } from './config.js';
import { hsv } from './color.js';
import { KS, pointAt, STONE, STONE_GRIP, STONE_TOP } from './world.js';

// Knight-local units: origin on the ground between the feet, +x = facing
// direction, y down. The whole figure is ~130 units tall before KS scaling.
const LEN = { thigh: 30, shin: 30, upper: 24, fore: 25 };
export const BACK_A = Math.PI / 2 + 0.28; // sword angle when sheathed on the back
const BACK_LOCAL = { x: -8, y: -58 };     // grip position on the back, torso frame
const BLADE = 78;                          // blade length

// Dusk steel: cool blue-grey plates with a warm sunset rim light, crimson cloth.
const C = {
  steel: hsv(222, 0.16, 0.64), steelHi: hsv(24, 0.32, 1), steelMid: hsv(226, 0.2, 0.5),
  steelD: hsv(230, 0.26, 0.38), steelDD: hsv(234, 0.3, 0.25), steelBack: hsv(232, 0.24, 0.32),
  cape: hsv(352, 0.8, 0.56), capeD: hsv(350, 0.82, 0.36), capeHi: hsv(5, 0.7, 0.72),
  plume: hsv(350, 0.72, 0.78), gold: hsv(38, 0.72, 0.88), goldD: hsv(32, 0.7, 0.55),
  leather: hsv(18, 0.45, 0.3), wrap: hsv(18, 0.35, 0.5),
  blade: hsv(210, 0.07, 0.98), bladeD: hsv(215, 0.12, 0.7), edge: hsv(28, 0.55, 1), visor: '#000',
};

// Outline pass: everything drawn black and fatter first, so parts separate.
let OUT = false;
const OW = 4.2;
const col = (c) => (OUT ? '#000' : c);

// Pose fields: hip offset, torso lean, foot targets (+ foot pitch), hand
// targets, head tilt, sword angle (in hand), cape gust.
export const STAND = {
  hx: 0, hy: -55.5, lean: 0.03,
  ffx: 7, ffy: 0, ffa: 0, fbx: -6, fby: 0, fba: 0,
  hfx: 10, hfy: -51, hbx: -5, hby: -51,
  head: 0, sw: BACK_A, cape: 0,
};

export function lerpPose(a, b, t) {
  const o = {};
  for (const k in a) o[k] = a[k] + ((b[k] ?? a[k]) - a[k]) * t;
  return o;
}

export function torsoPoint(p, lx, ly) {
  const c = Math.cos(p.lean), s = Math.sin(p.lean);
  return { x: p.hx + c * lx - s * ly, y: p.hy + s * lx + c * ly };
}
export function backGrip(p) { return torsoPoint(p, BACK_LOCAL.x, BACK_LOCAL.y); }

function ik(ax, ay, tx, ty, l1, l2, bend) {
  const dx = tx - ax, dy = ty - ay;
  let d = Math.hypot(dx, dy);
  const base = Math.atan2(dy, dx);
  d = Math.max(0.001, Math.min(d, l1 + l2 - 0.01));
  const c = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const a1 = Math.acos(Math.max(-1, Math.min(1, c)));
  const ja = base - bend * a1;
  return {
    j: { x: ax + Math.cos(ja) * l1, y: ay + Math.sin(ja) * l1 },
    e: { x: ax + Math.cos(base) * d, y: ay + Math.sin(base) * d },
  };
}

// Foot pitch pivots around the toe, so a raised heel lifts the ankle.
function ankleFor(fx, fy, pitch) {
  if (pitch > 0) return { x: fx + 9 - Math.cos(pitch) * 9, y: fy - Math.sin(pitch) * 9 };
  return { x: fx, y: fy };
}

export function skeleton(p) {
  const hip = { x: p.hx, y: p.hy };
  const shF = torsoPoint(p, 3, -41), shB = torsoPoint(p, -3, -41);
  const aF = ankleFor(p.ffx, p.ffy, p.ffa || 0), aB = ankleFor(p.fbx, p.fby, p.fba || 0);
  const legF = ik(hip.x + 2, hip.y, aF.x, aF.y, LEN.thigh, LEN.shin, 1);
  const legB = ik(hip.x - 2, hip.y, aB.x, aB.y, LEN.thigh, LEN.shin, 1);
  const armF = ik(shF.x, shF.y, p.hfx, p.hfy, LEN.upper, LEN.fore, -1);
  const armB = ik(shB.x, shB.y, p.hbx, p.hby, LEN.upper, LEN.fore, -1);
  return { hip, shF, shB, legF, legB, armF, armB, head: torsoPoint(p, 2, -58) };
}

// ------------------------------------------------------------ primitives
function seg(ctx, a, b, w, c) {
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
  ctx.lineWidth = w + (OUT ? OW : 0); ctx.strokeStyle = col(c); ctx.stroke();
}
function circ(ctx, x, y, r, c) { ctx.beginPath(); ctx.arc(x, y, r + (OUT ? OW / 2 : 0), 0, Math.PI * 2); ctx.fillStyle = col(c); ctx.fill(); }
function fillPath(ctx, c) {
  ctx.fillStyle = col(c); ctx.fill();
  if (OUT) { ctx.lineWidth = OW; ctx.strokeStyle = '#000'; ctx.stroke(); }
}
function polyP(ctx, pts, c) {
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath(); fillPath(ctx, c);
}
// Tapered plate between two joints; `lit` adds a rim-light edge on the +x side.
function plate(ctx, a, b, w1, w2, c, hi) {
  const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
  const nx = -dy / l, ny = dx / l;
  polyP(ctx, [
    { x: a.x + nx * w1 / 2, y: a.y + ny * w1 / 2 }, { x: b.x + nx * w2 / 2, y: b.y + ny * w2 / 2 },
    { x: b.x - nx * w2 / 2, y: b.y - ny * w2 / 2 }, { x: a.x - nx * w1 / 2, y: a.y - ny * w1 / 2 },
  ], c);
  if (hi && !OUT) {
    // the side whose normal points toward +x catches the light
    const s = nx > 0 ? 1 : -1;
    seg(ctx, { x: a.x + s * nx * (w1 / 2 - 1.2), y: a.y + s * ny * (w1 / 2 - 1.2) },
      { x: b.x + s * nx * (w2 / 2 - 1.2), y: b.y + s * ny * (w2 / 2 - 1.2) }, 1.4, hi);
  }
}

// ------------------------------------------------------------ sword
export function drawSword(ctx, gx, gy, a, bright = 0) {
  const dx = Math.cos(a), dy = Math.sin(a), nx = -dy, ny = dx;
  const P = (along, side) => ({ x: gx + dx * along + nx * side, y: gy + dy * along + ny * side });
  if (OUT) {
    polyP(ctx, [P(8, -3.6), P(BLADE, -2), P(BLADE + 9, 0), P(BLADE, 2), P(8, 3.6)], '#000');
    polyP(ctx, [P(4, -11), P(9, -12), P(9, 12), P(4, 11), P(-13, 3), P(-13, -3)], '#000');
    return;
  }
  // blade: two bevels plus a glowing edge
  polyP(ctx, [P(8, -3.6), P(BLADE, -2), P(BLADE + 9, 0), P(BLADE + 4, 0), P(8, 0)], bright ? hsv(45, 0.25, 1) : C.blade);
  polyP(ctx, [P(8, 0), P(BLADE + 4, 0), P(BLADE + 9, 0), P(BLADE, 2), P(8, 3.6)], bright ? hsv(45, 0.3, 0.92) : C.bladeD);
  seg(ctx, P(12, -3), P(BLADE, -1.7), 0.9, bright ? hsv(45, 0.6, 1) : C.edge);
  seg(ctx, P(14, 0), P(BLADE * 0.7, 0), 0.8, hsv(215, 0.15, 0.55));
  // ricasso + curved quillons
  polyP(ctx, [P(6, -4.2), P(11, -4.2), P(11, 4.2), P(6, 4.2)], C.bladeD);
  ctx.beginPath();
  const q1 = P(4, -9), q2 = P(4, 9), qc1 = P(3, -4), qc2 = P(3, 4), qt1 = P(8, -11), qt2 = P(8, 11);
  ctx.moveTo(qt1.x, qt1.y); ctx.quadraticCurveTo(q1.x, q1.y, qc1.x, qc1.y);
  const mid = P(3, 0); ctx.lineTo(mid.x, mid.y); ctx.lineTo(qc2.x, qc2.y);
  ctx.quadraticCurveTo(q2.x, q2.y, qt2.x, qt2.y);
  ctx.lineWidth = 3.2; ctx.strokeStyle = C.gold; ctx.stroke();
  // wrapped grip
  seg(ctx, P(-10, 0), P(3, 0), 3.8, C.leather);
  for (let i = -8; i < 2; i += 3) seg(ctx, P(i, -1.9), P(i + 1.5, 1.9), 1, C.wrap);
  const pm = P(-12, 0); circ(ctx, pm.x, pm.y, 3.4, C.gold); circ(ctx, pm.x - 0.8, pm.y - 0.8, 1.2, hsv(45, 0.3, 1));
}

function drawScabbard(ctx, p) {
  const g = backGrip(p), a = BACK_A + p.lean;
  const dx = Math.cos(a), dy = Math.sin(a);
  const at = (d) => ({ x: g.x + dx * d, y: g.y + dy * d });
  plate(ctx, at(7), at(BLADE + 6), 7.5, 5.5, C.leather);
  seg(ctx, at(7), at(12), 8.5, C.gold);
  seg(ctx, at(40), at(43), 7.4, C.goldD);
  seg(ctx, at(BLADE + 2), at(BLADE + 9), 5, C.gold);
}

// ------------------------------------------------------------ cape cloth
const CAPE_N = 9, CAPE_SEG = 8.5;
class Cape {
  constructor() { this.pts = null; }
  reset(ax, ay) {
    this.pts = Array.from({ length: CAPE_N }, (_, i) => ({ x: ax, y: ay + i * CAPE_SEG * KS, px: ax, py: ay + i * CAPE_SEG * KS }));
  }
  step(dt, anchor, ground, wind) {
    if (!this.pts) this.reset(anchor.x, anchor.y);
    const P = this.pts, segL = CAPE_SEG * KS;
    const g = 900 * KS, h = Math.min(dt, 1 / 30);
    for (let i = 1; i < CAPE_N; i++) {
      const q = P[i];
      const vx = (q.x - q.px) * 0.94, vy = (q.y - q.py) * 0.94;
      q.px = q.x; q.py = q.y;
      const k = i / (CAPE_N - 1);
      q.x += vx + wind.x * k * h * h;
      q.y += vy + (g + wind.y * k) * h * h;
    }
    P[0].x = P[0].px = anchor.x; P[0].y = P[0].py = anchor.y;
    for (let it = 0; it < 4; it++) {
      for (let i = 1; i < CAPE_N; i++) {
        const a = P[i - 1], b = P[i];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
        const diff = (d - segL) / d;
        if (i === 1) { b.x -= dx * diff; b.y -= dy * diff; }
        else { a.x += dx * diff * 0.5; a.y += dy * diff * 0.5; b.x -= dx * diff * 0.5; b.y -= dy * diff * 0.5; }
      }
      for (let i = 1; i < CAPE_N; i++) if (P[i].y > ground - 1) P[i].y = ground - 1;
    }
  }
}

// ------------------------------------------------------------ the knight
const smooth = (u) => u * u * (3 - 2 * u);

export class Knight {
  constructor(graph) {
    this.g = graph;
    this.e = 0; this.d = 0; this.v = 0; this.face = 1; this.faceAnim = 1; this.phase = 0; this.k = 0;
    this.target = { e: 0, d: 0 };
    const p = pointAt(graph.edges[0], 0); this.x = p.x; this.y = p.y;
    this.pose = { ...STAND };
    this.swordMode = 'back'; // 'stone' | 'hand' | 'sheathing' | 'back'
    this.stoneJitter = 0;
    this.glint = 0;
    this.cape = new Cape();
    this.gust = 0;
    this.lastX = this.x;
    this.velX = 0;
  }

  setTarget(e, d) { this.target = { e, d }; }

  costTo(node) {
    const te = this.g.edges[this.target.e], D = this.g.D;
    return Math.min(D[node][te.a] + this.target.d, D[node][te.b] + te.len - this.target.d);
  }

  // At a graph node: pick the best edge leaving it.
  bestFrom(node) {
    let best = this.e, bc = Infinity;
    for (const ei of this.g.adj[node]) {
      const e2 = this.g.edges[ei], startD = e2.a === node ? 0 : e2.len;
      const c = ei === this.target.e ? Math.abs(this.target.d - startD)
        : e2.len + this.costTo(e2.a === node ? e2.b : e2.a);
      if (c < bc) { bc = c; best = ei; }
    }
    return { best, bc };
  }

  // Path-following: shortest route along the road graph to the target.
  update(dt, t) {
    let E = this.g.edges[this.e];
    const onNode = this.d <= 0.001 ? E.a : this.d >= E.len - 0.001 ? E.b : -1;
    let dir, rem;
    if (onNode >= 0 && this.e !== this.target.e) {
      const { best, bc } = this.bestFrom(onNode);
      this.e = best; E = this.g.edges[best];
      this.d = E.a === onNode ? 0 : E.len;
      if (best !== this.target.e) { dir = E.a === onNode ? 1 : -1; rem = bc; }
    }
    if (dir === undefined) {
      if (this.e === this.target.e) { rem = Math.abs(this.target.d - this.d); dir = Math.sign(this.target.d - this.d); }
      else {
        const ca = this.d + this.costTo(E.a), cb = E.len - this.d + this.costTo(E.b);
        if (ca <= cb) { dir = -1; rem = ca; } else { dir = 1; rem = cb; }
      }
    }
    const vmax = CONFIG.speed, acc = 380, dec = 420;
    const vt = Math.min(vmax, Math.sqrt(2 * dec * rem));
    this.v = this.v < vt ? Math.min(vt, this.v + acc * dt) : vt;
    if (rem < 0.6) { this.v = 0; if (this.e === this.target.e) this.d = this.target.d; }
    let step = this.v * dt;
    if (this.e === this.target.e) step = Math.min(step, rem);
    const px = this.x;
    const nd = this.d + dir * step;
    if (nd <= 0 || nd >= E.len) this.d = nd <= 0 ? 0 : E.len;
    else if (step > 0) this.d = nd;
    const p = pointAt(this.g.edges[this.e], this.d);
    this.x = p.x; this.y = p.y;
    const dx = this.x - px;
    if (step > 0.01 && Math.abs(dx) > 0.35 * step) this.face = Math.sign(dx);

    // gait: speed factor eases in/out; phase advances with distance covered
    const kt = Math.min(1, this.v / vmax);
    this.k += (kt - this.k) * Math.min(1, dt * 7);
    const S = 4 + 18 * this.k;                 // half stride (local units)
    this.phase = (this.phase + (step / KS) * 0.6 / (2 * S)) % 1;
    if (this.k < 0.05) {
      // settle to a neutral double-support phase when standing
      const target = this.phase < 0.5 ? 0.05 : 0.55;
      this.phase += (target - this.phase) * Math.min(1, dt * 4);
    }
    this.pose = this.walkPose(t);
  }

  // A human-ish walk: 60% stance / 40% swing per leg, heel strike and toe-off,
  // pelvis bobbing twice per cycle, arms swinging opposite with a little lag.
  walkPose(t) {
    const k = this.k, ph = this.phase;
    const S = 4 + 18 * k, lift = 3 + 11 * k;
    const leg = (q) => {
      q = ((q % 1) + 1) % 1;
      if (q < 0.6) {
        const u = q / 0.6;
        let a = 0;
        if (u > 0.68) a = 0.55 * smooth((u - 0.68) / 0.32) * k;   // heel rises
        return { x: S - 2 * S * u, y: 0, a };
      }
      const u = (q - 0.6) / 0.4;
      const a = (0.55 * (1 - smooth(Math.min(1, u * 2.2))) - 0.18 * smooth(Math.max(0, u * 1.6 - 0.6))) * k;
      return { x: -S + 2 * S * smooth(u), y: -lift * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.08)), 0.9), a };
    };
    const lf = leg(ph), lb = leg(ph + 0.5);
    const bob = (1.4 + 1.6 * k) * k * Math.cos(4 * Math.PI * (ph - 0.3));
    const breathe = Math.sin(t * 1.9) * 0.7 * (1 - k);
    const sway = Math.sin(t * 0.6) * 0.8 * (1 - k);
    const lean = 0.03 + 0.1 * k + 0.015 * Math.sin(4 * Math.PI * ph) * k;
    const pose = {
      hx: 1.5 * k + sway, hy: -55.5 - bob + breathe, lean,
      ffx: lf.x + 3, ffy: lf.y, ffa: lf.a,
      fbx: lb.x - 3, fby: lb.y, fba: lb.a,
      hfx: 0, hfy: 0, hbx: 0, hby: 0,
      head: -0.04 * k + 0.02 * Math.sin(4 * Math.PI * ph) * k + Math.sin(t * 0.37) * 0.04 * (1 - k),
      sw: BACK_A, cape: 0,
    };
    // arms: pendulum around the shoulder, elbow bends more on the forward swing
    const A = 0.62 * k, lag = 0.45;
    const swing = (sgn, sx) => {
      const th = sgn * A * Math.cos(2 * Math.PI * ph - lag) + 0.08;
      const reach = 47 - 9 * Math.max(0, th / (A + 0.001)) * k - 2 * (1 - k);
      const sh = torsoPoint(pose, sx, -41);
      return { x: sh.x + Math.sin(th) * reach, y: sh.y + Math.cos(th) * reach };
    };
    const hf = swing(-1, 3), hb = swing(1, -3);
    pose.hfx = hf.x + 3 * (1 - k); pose.hfy = hf.y; pose.hbx = hb.x; pose.hby = hb.y;
    return pose;
  }

  // Secondary motion that runs in every mode: turning and the cape.
  animate(dt, t) {
    const target = this.face;
    const sp = dt / 0.16;
    if (this.faceAnim < target) this.faceAnim = Math.min(target, this.faceAnim + sp * 2);
    else if (this.faceAnim > target) this.faceAnim = Math.max(target, this.faceAnim - sp * 2);
    const vx = (this.x - this.lastX) / Math.max(dt, 1e-3);
    this.velX += (vx - this.velX) * Math.min(1, dt * 8);
    this.lastX = this.x;
    this.gust = Math.max(0, this.gust - dt * 1.5);

    const p = this.pose;
    const an = torsoPoint(p, -8, -45);
    const fa = this.faceAnim || 0.001;
    const anchor = { x: this.x + an.x * KS * fa, y: this.y + an.y * KS };
    const breeze = Math.sin(t * 1.3) * 120 + Math.sin(t * 3.1) * 60;
    const wind = {
      x: (-this.velX * 0.6 + (breeze - this.face * 140 * (1 + this.gust * 6))) * KS,
      y: -Math.abs(this.velX) * 1.2 * KS - this.gust * 900 * KS,
    };
    this.cape.step(dt, anchor, this.y, wind);
  }

  windGust(a = 1) { this.gust = Math.max(this.gust, a); }

  atNode() {
    if (this.v > 0) return -1;
    const E = this.g.edges[this.e];
    if (this.d < 2) return E.a;
    if (E.len - this.d < 2) return E.b;
    return -1;
  }

  toWorld(lx, ly) { return { x: this.x + lx * KS * this.face, y: this.y + ly * KS }; }

  swordTip() {
    const p = this.pose;
    if (this.swordMode === 'hand' || this.swordMode === 'sheathing') {
      const sk = skeleton(p);
      return this.toWorld(sk.armF.e.x + Math.cos(p.sw) * (BLADE + 9), sk.armF.e.y + Math.sin(p.sw) * (BLADE + 9));
    }
    return null;
  }

  drawStoneSword(ctx) {
    ctx.save(); ctx.translate(STONE.x, STONE.y); ctx.scale(STONE.face * KS, KS);
    ctx.beginPath(); ctx.rect(-200, -400, 400, 400 + STONE_TOP); ctx.clip();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    OUT = true; drawSword(ctx, STONE_GRIP.x, STONE_GRIP.y, Math.PI / 2 + this.stoneJitter);
    OUT = false; drawSword(ctx, STONE_GRIP.x, STONE_GRIP.y, Math.PI / 2 + this.stoneJitter);
    ctx.restore();
  }

  draw(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    const fa = Math.abs(this.faceAnim) < 0.12 ? 0.12 * Math.sign(this.faceAnim || 1) : this.faceAnim;
    ctx.scale(fa * KS, KS);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.ellipse(0, 1, 28, 5, 0, 0, Math.PI * 2); ctx.fillStyle = '#000'; ctx.fill();
    this.fa = fa;
    OUT = true; this.body(ctx);
    OUT = false; this.body(ctx);
    ctx.restore();
  }

  // cape chain in knight-local coordinates
  capeLocal() {
    if (!this.cape.pts) return null;
    return this.cape.pts.map((q) => ({ x: (q.x - this.x) / (KS * this.fa), y: (q.y - this.y) / KS }));
  }

  drawCape(ctx, p, t) {
    const pts = this.capeLocal();
    if (!pts) return;
    const n = pts.length, L = [], R = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l, ny = dx / l;
      const w = 5 + i * 1.3;
      L.push({ x: pts[i].x + nx * w, y: pts[i].y + ny * w });
      R.push({ x: pts[i].x - nx * w * 0.6, y: pts[i].y - ny * w * 0.6 });
    }
    // tattered hem: jagged tails
    const last = n - 1, tails = [];
    const tip = pts[last], prev = pts[last - 1];
    const tdx = tip.x - prev.x, tdy = tip.y - prev.y, tl = Math.hypot(tdx, tdy) || 1;
    for (let j = 0; j <= 6; j++) {
      const f = j / 6;
      const base = { x: R[last].x + (L[last].x - R[last].x) * f, y: R[last].y + (L[last].y - R[last].y) * f };
      const len = (j % 2 ? 2 : 9 + 5 * Math.sin(j * 2.3 + t * 3)) ;
      tails.push({ x: base.x + (tdx / tl) * len, y: base.y + (tdy / tl) * len });
    }
    const shape = [...L, ...tails.reverse(), ...R.slice().reverse()];
    polyP(ctx, shape, C.capeD);
    if (OUT) return;
    // a lit fold down the middle and a highlight on the outer edge
    ctx.beginPath();
    pts.forEach((q, i) => { const x = q.x + (L[i].x - q.x) * 0.35, y = q.y + (L[i].y - q.y) * 0.35; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.lineWidth = 3.5; ctx.strokeStyle = C.cape; ctx.stroke();
    ctx.beginPath();
    L.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.lineWidth = 1.4; ctx.strokeStyle = C.capeHi; ctx.stroke();
  }

  drawLeg(ctx, hip, leg, foot, pitch, back) {
    const st = back ? C.steelBack : C.steel, hi = back ? null : C.steelHi, d = back ? C.steelDD : C.steelD;
    plate(ctx, hip, leg.j, 12, 9, st, hi);                 // cuisse
    plate(ctx, leg.j, leg.e, 9, 7, back ? C.steelBack : C.steelMid, hi); // greave
    circ(ctx, leg.j.x, leg.j.y, 5, back ? C.steelDD : C.steel); // poleyn
    if (!back && !OUT) circ(ctx, leg.j.x + 1.2, leg.j.y - 1.2, 1.6, C.steelHi);
    // sabaton (pointed, pitched around the toe)
    const c = Math.cos(pitch), s = Math.sin(pitch);
    const F = (x, y) => ({ x: leg.e.x + x * c - y * s, y: leg.e.y + x * s + y * c });
    polyP(ctx, [F(-4, -4), F(4, -4), F(13, 0), F(13, 2), F(-4, 2)], d);
    if (!OUT && !back) seg(ctx, F(2, -3), F(10, -0.5), 1, C.steelMid);
  }

  drawArm(ctx, sh, arm, back) {
    const st = back ? C.steelBack : C.steel, hi = back ? null : C.steelHi;
    plate(ctx, sh, arm.j, 9, 7.5, st, hi);                       // rerebrace
    plate(ctx, arm.j, arm.e, 7.5, 6.5, back ? C.steelBack : C.steelMid, hi); // vambrace
    circ(ctx, arm.j.x, arm.j.y, 4.2, back ? C.steelDD : C.steel); // couter
    // gauntlet with cuff
    circ(ctx, arm.e.x, arm.e.y, 4.6, back ? C.steelDD : C.steelD);
    if (!OUT && !back) circ(ctx, arm.e.x + 1, arm.e.y - 1.2, 1.4, C.steelHi);
  }

  body(ctx) {
    const p = this.pose, k = skeleton(p), t = performance.now() / 1000;
    const hand = k.armF.e;

    // back layer: sword on back / being sheathed, scabbard over the blade
    if (this.swordMode === 'back') { const g = backGrip(p); drawSword(ctx, g.x, g.y, BACK_A + p.lean); }
    if (this.swordMode === 'sheathing') drawSword(ctx, hand.x, hand.y, p.sw);
    drawScabbard(ctx, p);
    this.drawCape(ctx, p, t);

    // far limbs
    this.drawArm(ctx, k.shB, k.armB, true);
    this.drawLeg(ctx, k.hip, k.legB, null, p.fba || 0, true);

    // tassets hang from the waist over the thighs
    polyP(ctx, [torsoPoint(p, -11, -11), torsoPoint(p, 11, -11), torsoPoint(p, 14, 6), torsoPoint(p, 1, 9), torsoPoint(p, -12, 5)], C.steelD);
    // cuirass with plackart and rim light
    const T = (x, y) => torsoPoint(p, x, y);
    polyP(ctx, [T(-11, -49), T(7, -50), T(14, -40), T(14, -26), T(10, -11), T(-10, -11), T(-13, -28)], C.steel);
    if (!OUT) {
      polyP(ctx, [T(-11, -49), T(-2, -49), T(-4, -12), T(-10, -11), T(-13, -28)], C.steelMid);
      polyP(ctx, [T(-9, -26), T(13, -27), T(10, -12), T(-9, -12)], C.steelMid);
      seg(ctx, T(-9, -26), T(13, -27), 1.2, C.steelDD);
      seg(ctx, T(13, -44), T(13.5, -29), 1.6, C.steelHi);
      seg(ctx, T(11, -24), T(9, -13), 1.4, C.steelHi);
      seg(ctx, T(4, -47), T(5, -30), 1, C.steelHi);
      // belt, buckle, baldric
      seg(ctx, T(-10, -11), T(11, -11), 3.2, C.leather);
      circ(ctx, T(9, -11).x, T(9, -11).y, 2, C.gold);
      seg(ctx, T(10, -46), T(-9, -13), 2.6, C.leather);
      // tasset lames
      seg(ctx, T(-11, -3), T(13, -1), 1, C.steelDD);
      seg(ctx, T(13, -1), T(13.5, 5), 1.2, C.steelHi);
    }

    // near leg
    this.drawLeg(ctx, k.hip, k.legF, null, p.ffa || 0, false);

    // mantle / scarf around the gorget
    polyP(ctx, [T(-12, -52), T(8, -54), T(12, -46), T(2, -42), T(-10, -40)], C.cape);
    if (!OUT) seg(ctx, T(-8, -50), T(9, -51), 1.2, C.capeHi);

    // helm: great helm with a jutting visor, slits and a flowing plume
    const ha = p.lean + p.head, hc = k.head;
    const H = (lx, ly) => ({ x: hc.x + lx * Math.cos(ha) - ly * Math.sin(ha), y: hc.y + lx * Math.sin(ha) + ly * Math.cos(ha) });
    // plume strands trail toward the cape's motion
    const cl = this.capeLocal();
    const drift = cl ? Math.max(-14, Math.min(14, (cl[3].x - cl[0].x) * 0.6)) : -8;
    for (let s = 0; s < 3; s++) {
      const a0 = H(-2 - s * 2, -13 + s), c1 = H(-14 - s * 3, -20 + s * 2);
      const e = { x: a0.x - 14 - s * 4 + drift * 0.6, y: a0.y + 10 + s * 5 + Math.sin(t * 4 + s) * 1.5 };
      ctx.beginPath(); ctx.moveTo(a0.x, a0.y); ctx.quadraticCurveTo(c1.x + drift * 0.3, c1.y, e.x, e.y);
      ctx.lineWidth = (3.2 - s * 0.6) + (OUT ? OW : 0); ctx.strokeStyle = col(s ? C.capeD : C.plume); ctx.stroke();
    }
    polyP(ctx, [H(-11, 6), H(-12, -4), H(-8, -11), H(0, -13.5), H(7, -11), H(11, -5), H(16, 0), H(11, 5), H(9, 11), H(-6, 12)], C.steel);
    if (!OUT) {
      polyP(ctx, [H(-11, 6), H(-12, -4), H(-8, -11), H(-3, -12.5), H(-4, 12), H(-6, 12)], C.steelMid);
      seg(ctx, H(-1, -13), H(8, -9), 1.4, C.steelHi);           // crest highlight
      seg(ctx, H(10, -4), H(15.5, 0), 1.4, C.steelHi);
      seg(ctx, H(3, -3.2), H(13, -1.6), 2.2, C.visor);          // eye slit
      for (let i = 0; i < 3; i++) seg(ctx, H(6 + i * 2.2, 3), H(6 + i * 2.2, 7.5), 1, C.visor); // breaths
      seg(ctx, H(-1, -12), H(-3, 11), 1, C.steelDD);            // visor hinge line
      circ(ctx, H(-2, 0).x, H(-2, 0).y, 1.3, C.gold);           // rivet
    }

    // pauldron (layered lames) and near arm, sword in hand under the fist
    if (this.swordMode === 'hand') drawSword(ctx, hand.x, hand.y, p.sw, this.glint);
    this.drawArm(ctx, k.shF, k.armF, false);
    // pauldron: three overlapping lames that follow the upper arm a little
    const sh = k.shF, ua = Math.atan2(k.armF.j.y - sh.y, k.armF.j.x - sh.x) - Math.PI / 2;
    const Pd = (x, y) => ({ x: sh.x + x * Math.cos(ua * 0.4) - y * Math.sin(ua * 0.4), y: sh.y + x * Math.sin(ua * 0.4) + y * Math.cos(ua * 0.4) });
    for (let i = 2; i >= 0; i--) {
      const y0 = -6 + i * 4.5, w = 10 - i * 1.2;
      polyP(ctx, [Pd(-w, y0 + 3), Pd(-w + 2, y0 - 2), Pd(0, y0 - 4), Pd(w - 2, y0 - 2), Pd(w, y0 + 3), Pd(0, y0 + 5)], i ? C.steelMid : C.steel);
      if (!OUT) seg(ctx, Pd(-w + 2, y0 - 1.6), Pd(w - 2, y0 - 1.6), 1.1, i ? C.steelD : C.steelHi);
    }
  }
}

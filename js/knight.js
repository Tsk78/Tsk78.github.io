import { CONFIG } from './config.js';
import { hsv } from './color.js';
import { KS, pointAt, STONE, STONE_GRIP, STONE_TOP } from './world.js';

// Knight-local units: origin at the feet, +x = facing direction, y down.
const LEN = { thigh: 30, shin: 30, upper: 24, fore: 25 };
export const BACK_A = Math.PI / 2 + 0.28; // sword angle when sheathed on the back
const BACK_LOCAL = { x: -8, y: -58 };   // grip position on the back, torso frame

const C = {
  armor: hsv(38, 0.08, 0.76), armorHi: hsv(40, 0.04, 1), armorD: hsv(38, 0.1, 0.5), armorDD: hsv(38, 0.1, 0.3),
  cape: hsv(355, 0.75, 0.42), plume: hsv(8, 0.8, 0.66), gold: hsv(42, 0.75, 0.82),
  leather: hsv(25, 0.5, 0.34), blade: hsv(200, 0.06, 1), fuller: hsv(200, 0.1, 0.6),
};
// Outline pass: everything drawn black and fatter first, so parts separate.
let OUT = false;
const OW = 4.5;
const col = (c) => (OUT ? '#000' : c);

// Default standing pose. Fields: hip offset, torso lean, foot & hand targets,
// head tilt, sword angle (in hand), cape sway.
export const STAND = {
  hx: 0, hy: -56, lean: 0,
  ffx: 6, ffy: 0, fbx: -6, fby: 0,
  hfx: 9, hfy: -52, hbx: -6, hby: -52,
  head: 0, sw: BACK_A, cape: 0,
};

export function lerpPose(a, b, t) {
  const o = {};
  for (const k in a) o[k] = a[k] + (b[k] - a[k]) * t;
  return o;
}

export function torsoPoint(p, lx, ly) {
  const c = Math.cos(p.lean), s = Math.sin(p.lean);
  // rt = (c, s), up = (s, -c); local ly negative = up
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

export function skeleton(p) {
  const hip = { x: p.hx, y: p.hy };
  const shF = torsoPoint(p, 3, -41), shB = torsoPoint(p, -3, -41);
  const legF = ik(hip.x + 2, hip.y, p.ffx, p.ffy, LEN.thigh, LEN.shin, 1);
  const legB = ik(hip.x - 2, hip.y, p.fbx, p.fby, LEN.thigh, LEN.shin, 1);
  const armF = ik(shF.x, shF.y, p.hfx, p.hfy, LEN.upper, LEN.fore, -1);
  const armB = ik(shB.x, shB.y, p.hbx, p.hby, LEN.upper, LEN.fore, -1);
  return { hip, shF, shB, legF, legB, armF, armB, head: torsoPoint(p, 2, -58) };
}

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

export function drawSword(ctx, gx, gy, a, bright = 0) {
  const dx = Math.cos(a), dy = Math.sin(a), nx = -dy, ny = dx;
  const P = (along, side) => ({ x: gx + dx * along + nx * side, y: gy + dy * along + ny * side });
  polyP(ctx, [P(7, -3.2), P(66, -2.4), P(74, 0), P(66, 2.4), P(7, 3.2)], bright ? hsv(48, 0.2, 1) : C.blade);
  if (OUT) return polyP(ctx, [P(6, -11), P(6, 11), P(-10, 3), P(-10, -3)], '#000');
  seg(ctx, P(10, 0), P(62, 0), 1.2, C.fuller);
  seg(ctx, P(6, -10), P(6, 10), 3.6, C.gold);
  seg(ctx, P(-7, 0), P(5, 0), 3.6, C.leather);
  const pm = P(-9, 0); circ(ctx, pm.x, pm.y, 3.4, C.gold);
}

function drawScabbard(ctx, p) {
  const g = backGrip(p), a = BACK_A + p.lean;
  const dx = Math.cos(a), dy = Math.sin(a);
  seg(ctx, { x: g.x + dx * 7, y: g.y + dy * 7 }, { x: g.x + dx * 74, y: g.y + dy * 74 }, 7.5, C.leather);
  seg(ctx, { x: g.x + dx * 7, y: g.y + dy * 7 }, { x: g.x + dx * 11, y: g.y + dy * 11 }, 8.5, C.gold);
  seg(ctx, { x: g.x + dx * 70, y: g.y + dy * 70 }, { x: g.x + dx * 76, y: g.y + dy * 76 }, 6, C.gold);
  // strap across the chest
  const s1 = torsoPoint(p, 9, -44), s2 = torsoPoint(p, -6, -8);
  seg(ctx, s1, s2, 3, C.leather);
}

export class Knight {
  constructor(graph) {
    this.g = graph;
    this.e = 0; this.d = 0; this.v = 0; this.face = 1; this.phase = 0;
    this.target = { e: 0, d: 0 };
    const p = pointAt(graph.edges[0], 0); this.x = p.x; this.y = p.y;
    this.pose = { ...STAND };
    this.swordMode = 'back'; // 'stone' | 'hand' | 'sheathing' | 'back'
    this.stoneJitter = 0;
    this.glint = 0;
  }

  setTarget(e, d) { this.target = { e, d }; }

  costTo(node) {
    const te = this.g.edges[this.target.e], D = this.g.D;
    return Math.min(D[node][te.a] + this.target.d, D[node][te.b] + te.len - this.target.d);
  }

  // Path-following: shortest route along the road graph to the target.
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

  update(dt, t) {
    // standing exactly on a node? choose the outgoing edge first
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
    const vmax = CONFIG.speed, acc = 520, dec = 650;
    const vt = Math.min(vmax, Math.sqrt(2 * dec * rem));
    this.v = this.v < vt ? Math.min(vt, this.v + acc * dt) : vt;
    if (rem < 0.6) { this.v = 0; if (this.e === this.target.e) this.d = this.target.d; }
    let step = this.v * dt;
    if (this.e === this.target.e) step = Math.min(step, rem);
    const px = this.x;
    const nd = this.d + dir * step;
    if (nd <= 0 || nd >= E.len) {
      // arrive on the node; the next frame picks the outgoing edge
      this.d = nd <= 0 ? 0 : E.len;
    } else if (step > 0) this.d = nd;
    const p = pointAt(this.g.edges[this.e], this.d);
    this.x = p.x; this.y = p.y;
    const dx = this.x - px;
    if (step > 0.01 && Math.abs(dx) > 0.3 * step) this.face = Math.sign(dx);
    this.phase += step * 0.12;
    this.pose = this.walkPose(t);
  }

  walkPose(t) {
    const k = Math.min(1, this.v / CONFIG.speed), ph = this.phase;
    const stride = 13 * k, lift = 8 * k;
    const breathe = Math.sin(t * 2.2) * 0.9 * (1 - k);
    return {
      hx: 0, hy: -56 - Math.abs(Math.cos(ph)) * 2.4 * k + breathe, lean: 0.1 * k,
      ffx: 4 + Math.sin(ph) * stride, ffy: -Math.max(0, Math.cos(ph)) * lift,
      fbx: -4 + Math.sin(ph + Math.PI) * stride, fby: -Math.max(0, Math.cos(ph + Math.PI)) * lift,
      hfx: 9 - Math.sin(ph) * 10 * k, hfy: -52 - Math.max(0, -Math.sin(ph)) * 4 * k,
      hbx: -5 + Math.sin(ph) * 10 * k, hby: -52 - Math.max(0, Math.sin(ph)) * 4 * k,
      head: 0, sw: BACK_A, cape: 0.12 * Math.sin(t * 1.7) + 0.55 * k,
    };
  }

  atNode() {
    if (this.v > 0) return -1;
    const E = this.g.edges[this.e];
    if (this.d < 2) return E.a;
    if (E.len - this.d < 2) return E.b;
    return -1;
  }

  // world position of a knight-local point
  toWorld(lx, ly) { return { x: this.x + lx * KS * this.face, y: this.y + ly * KS }; }

  swordTip() {
    const p = this.pose;
    if (this.swordMode === 'hand' || this.swordMode === 'sheathing') {
      const sk = skeleton(p);
      return this.toWorld(sk.armF.e.x + Math.cos(p.sw) * 74, sk.armF.e.y + Math.sin(p.sw) * 74);
    }
    return null;
  }

  drawStoneSword(ctx) {
    ctx.save(); ctx.translate(STONE.x, STONE.y); ctx.scale(STONE.face * KS, KS);
    ctx.beginPath(); ctx.rect(-200, -400, 400, 400 + STONE_TOP); ctx.clip();
    ctx.lineCap = 'round';
    OUT = true; drawSword(ctx, STONE_GRIP.x, STONE_GRIP.y, Math.PI / 2 + this.stoneJitter);
    OUT = false; drawSword(ctx, STONE_GRIP.x, STONE_GRIP.y, Math.PI / 2 + this.stoneJitter);
    ctx.restore();
  }

  draw(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y); ctx.scale(this.face * KS, KS);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // ground shadow (cuts the road chars, grounding the figure)
    ctx.beginPath(); ctx.ellipse(0, 1, 26, 5, 0, 0, Math.PI * 2); ctx.fillStyle = '#000'; ctx.fill();
    OUT = true; this.body(ctx);
    OUT = false; this.body(ctx);
    ctx.restore();
  }

  body(ctx) {
    const p = this.pose, k = skeleton(p);

    // back layer: sword on back / being sheathed, then scabbard over the blade
    const hand = k.armF.e;
    if (this.swordMode === 'back') { const g = backGrip(p); drawSword(ctx, g.x, g.y, BACK_A + p.lean); }
    if (this.swordMode === 'sheathing') drawSword(ctx, hand.x, hand.y, p.sw);
    drawScabbard(ctx, p);

    // cape
    const A = torsoPoint(p, 4, -46), B = torsoPoint(p, -9, -44);
    const sway = p.cape;
    ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y);
    ctx.quadraticCurveTo(B.x - 8 - sway * 10, -30, B.x - 12 - sway * 22, -14 + sway * 5);
    ctx.lineTo(A.x - 8 - sway * 12, -18 + sway * 3);
    ctx.quadraticCurveTo(A.x - 2, -34, A.x, A.y);
    fillPath(ctx, C.cape);

    // back limbs
    seg(ctx, k.hip, k.legB.j, 10, C.armorDD); seg(ctx, k.legB.j, k.legB.e, 9, C.armorDD);
    seg(ctx, k.legB.e, { x: k.legB.e.x + 8, y: k.legB.e.y }, 6, C.armorDD);
    seg(ctx, k.shB, k.armB.j, 8, C.armorDD); seg(ctx, k.armB.j, k.armB.e, 7, C.armorDD);
    circ(ctx, k.armB.e.x, k.armB.e.y, 4.5, C.armorDD);

    // torso
    polyP(ctx, [torsoPoint(p, -10, -47), torsoPoint(p, 11, -47), torsoPoint(p, 12, -30), torsoPoint(p, 9, -8), torsoPoint(p, -8, -8)], C.armor);
    seg(ctx, torsoPoint(p, 6, -42), torsoPoint(p, 7, -16), 2.5, C.armorHi);
    polyP(ctx, [torsoPoint(p, -10, -10), torsoPoint(p, 10, -10), torsoPoint(p, 12, 3), torsoPoint(p, -11, 3)], C.armorD);
    seg(ctx, torsoPoint(p, -9, -10), torsoPoint(p, 10, -10), 3.5, C.leather);
    const bk = torsoPoint(p, 8, -10); circ(ctx, bk.x, bk.y, 2.2, C.gold);
    drawScabbardStrap(ctx, p);

    // front leg
    seg(ctx, k.hip, k.legF.j, 10, C.armor); seg(ctx, k.legF.j, k.legF.e, 9, C.armor);
    circ(ctx, k.legF.j.x, k.legF.j.y, 4.5, C.armorHi);
    seg(ctx, k.legF.e, { x: k.legF.e.x + 9, y: k.legF.e.y }, 6, C.armorD);

    // head
    const ha = p.lean + p.head, hc = k.head;
    const R = (lx, ly) => ({ x: hc.x + lx * Math.cos(ha) - ly * Math.sin(ha), y: hc.y + lx * Math.sin(ha) + ly * Math.cos(ha) });
    const n1 = torsoPoint(p, 1, -48); circ(ctx, n1.x, n1.y, 6, C.armorD);
    const top = R(-2, -12), pl1 = R(-14, -14), pl2 = R(-24, -2);
    ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.quadraticCurveTo(pl1.x, pl1.y, pl2.x, pl2.y);
    ctx.lineWidth = 5 + (OUT ? OW : 0); ctx.strokeStyle = col(C.plume); ctx.stroke();
    circ(ctx, hc.x, hc.y, 11.5, C.armor);
    polyP(ctx, [R(-11, 0), R(11, -1), R(10, 9), R(-6, 11)], C.armor);
    seg(ctx, R(-1, -12), R(-1, 10), 1.6, C.armorHi);
    seg(ctx, R(2, -1), R(11, -1), 2.6, '#000');
    seg(ctx, R(6, 3), R(6, 7), 1.4, '#000');

    // sword in hand, front arm
    if (this.swordMode === 'hand') drawSword(ctx, hand.x, hand.y, p.sw, this.glint);
    seg(ctx, k.shF, k.armF.j, 8, C.armor); seg(ctx, k.armF.j, k.armF.e, 7, C.armor);
    circ(ctx, k.shF.x, k.shF.y, 8, C.armor);
    ctx.beginPath(); ctx.arc(k.shF.x, k.shF.y, 6, -2.6, -0.6); ctx.lineWidth = 2; ctx.strokeStyle = col(C.armorHi); ctx.stroke();
    circ(ctx, k.armF.e.x, k.armF.e.y, 4.5, C.armorD);
  }
}

function drawScabbardStrap(ctx, p) {
  const s1 = torsoPoint(p, 9, -44), s2 = torsoPoint(p, -7, -9);
  seg(ctx, s1, s2, 2.6, C.leather);
}

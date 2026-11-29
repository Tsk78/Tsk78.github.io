import { CONFIG } from './config.js';
import { hsv, rng } from './color.js';

export const KS = CONFIG.knightScale;

// Landmark art sits beside its road stop so the knight stands next to it.
export const LM = {
  tower: { x: 312, base: 490 },
  mast: { x: 364, base: 802 },
  stones: { x: 1142, base: 476 },
  bridge: { x: 1250, y: 500 },
  light: { x: 1540, base: 795 },
};

// ---------------------------------------------------------------- path graph
export const NODES = [
  { x: 655, y: 846 },  // 0 start (sword stone)
  { x: 800, y: 690 },  // 1 crossroads
  { x: 800, y: 428 },  // 2 castle gate  (about)
  { x: 560, y: 650 },  // 3 west fork
  { x: 1040, y: 650 }, // 4 east fork
  { x: 250, y: 505 },  // 5 key tower    (keyglance)
  { x: 300, y: 818 },  // 6 signal mast  (MVP)
  { x: 1080, y: 490 }, // 7 four stones  (4Fingers)
  { x: 1250, y: 503 }, // 8 bridge       (UniBridge)
  { x: 1470, y: 800 }, // 9 lighthouse   (WayFinder)
];
// [from, to, bend]
export const EDGES = [
  [0, 1, -28], [1, 2, 0], [1, 3, 25], [1, 4, -25],
  [3, 5, 40], [3, 6, -35], [4, 7, 20], [4, 8, -25], [8, 9, 40],
];

// Knight starts on node 0 facing left, toward the stone (knight-local origin).
export const STONE = { x: NODES[0].x, y: NODES[0].y, face: -1 };

export function buildGraph() {
  const edges = EDGES.map(([a, b, bend]) => {
    const A = NODES[a], B = NODES[b];
    const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy);
    const px = dy / len, py = -dx / len;
    const cx = (A.x + B.x) / 2 + px * bend * 2, cy = (A.y + B.y) / 2 + py * bend * 2;
    const n = Math.max(8, Math.ceil(len / 4));
    const pts = [], cum = [0];
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      pts.push({ x: u * u * A.x + 2 * u * t * cx + t * t * B.x, y: u * u * A.y + 2 * u * t * cy + t * t * B.y });
      if (i) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    }
    return { a, b, pts, cum, len: cum[n] };
  });
  const N = NODES.length;
  const D = Array.from({ length: N }, (_, i) => Array.from({ length: N }, (_, j) => (i === j ? 0 : Infinity)));
  const adj = Array.from({ length: N }, () => []);
  edges.forEach((e, i) => {
    D[e.a][e.b] = D[e.b][e.a] = Math.min(D[e.a][e.b], e.len);
    adj[e.a].push(i); adj[e.b].push(i);
  });
  for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++)
    if (D[i][k] + D[k][j] < D[i][j]) D[i][j] = D[i][k] + D[k][j];
  return { edges, D, adj };
}

export function pointAt(e, d) {
  const { pts, cum } = e;
  d = Math.max(0, Math.min(e.len, d));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= d) lo = mid; else hi = mid; }
  const seg = cum[hi] - cum[lo] || 1, t = (d - cum[lo]) / seg;
  return { x: pts[lo].x + (pts[hi].x - pts[lo].x) * t, y: pts[lo].y + (pts[hi].y - pts[lo].y) * t };
}

export function nearest(graph, x, y) {
  let best = null, bd = Infinity;
  graph.edges.forEach((e, ei) => {
    e.pts.forEach((p, j) => {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) { bd = d; best = { e: ei, d: e.cum[j], x: p.x, y: p.y }; }
    });
  });
  if (best) best.dist = Math.sqrt(bd);
  return best;
}

// A location on the graph that sits exactly on node n.
export function nodeLoc(graph, n) {
  const ei = graph.adj[n][0], e = graph.edges[ei];
  return { e: ei, d: e.a === n ? 0 : e.len };
}

// ------------------------------------------------------------- terrain bits
export function ridge(x) {
  return 288 - 34 * Math.sin(x * 0.004 + 1) - 18 * Math.sin(x * 0.011 + 2) - 8 * Math.sin(x * 0.03);
}
export function seaTop(x) { return Math.max(785, 920 - (x - 1330) * 0.6); }

const RIVER_PTS = [[1335, 300], [1285, 390], [1250, 505], [1262, 610], [1310, 720], [1362, 805], [1420, 890]];
function catmull(points, per = 10) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0[0], p1[0], p2[0], p3[0]), y: f(p0[1], p1[1], p2[1], p3[1]) });
    }
  }
  out.push({ x: points[points.length - 1][0], y: points[points.length - 1][1] });
  const cum = [0];
  for (let i = 1; i < out.length; i++) cum.push(cum[i - 1] + Math.hypot(out[i].x - out[i - 1].x, out[i].y - out[i - 1].y));
  return { pts: out, cum, len: cum[cum.length - 1] };
}
const RIVER = catmull(RIVER_PTS, 14);

const TREES = [
  [420, 405, 30],
  [1125, 380, 40], [1160, 396, 34], [1195, 372, 30],
  [90, 610, 44], [130, 632, 36], [60, 650, 32], [160, 600, 30],
  [600, 815, 28], [960, 800, 40], [995, 780, 34], [930, 820, 28],
  [410, 520, 34], [700, 540, 30], [900, 545, 34], [1380, 430, 36], [1420, 450, 30],
  [470, 880, 30], [1150, 850, 36], [1190, 870, 30], [30, 470, 30], [1580, 600, 34],
];

// ---------------------------------------------------------- draw helpers
function poly(ctx, pts, fill) {
  ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}
function rect(ctx, x, y, w, h, fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); }
function line(ctx, x1, y1, x2, y2, w, color) {
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
  ctx.lineWidth = w; ctx.strokeStyle = color; ctx.lineCap = 'round'; ctx.stroke();
}
function brick(ctx, x, y, w, h, fill, ln) {
  rect(ctx, x, y, w, h, fill);
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.strokeStyle = ln; ctx.lineWidth = 2; ctx.beginPath();
  for (let yy = y + 14, r = 0; yy < y + h; yy += 14, r++) {
    ctx.moveTo(x, yy); ctx.lineTo(x + w, yy);
    for (let xx = x + (r % 2 ? 14 : 0); xx < x + w; xx += 28) { ctx.moveTo(xx, yy - 14); ctx.lineTo(xx, yy); }
  }
  ctx.stroke(); ctx.restore();
}
function merlons(ctx, x, y, w, size, fill) {
  for (let xx = x; xx + size <= x + w + 0.1; xx += size * 2) rect(ctx, xx, y - size, size, size, fill);
}
function arch(ctx, x, y, w, h, fill) {
  ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x, y + w / 2);
  ctx.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); ctx.lineTo(x + w, y + h); ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
}
function ellipse(ctx, x, y, rx, ry, fill) {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
}

// Cherry trees (inspired by the dusk blossom mosaic): dark crooked trunk,
// three-tone blossom clusters lit from the sunset side.
export const CHERRIES = [[455, 400, 1.0], [70, 905, 1.55], [1578, 545, 1.05], [545, 838, 0.75]];
function cherry(ctx, x, y, s, seed) {
  const R = rng(seed);
  const trunk = hsv(330, 0.35, 0.26);
  const tops = [];
  const tx = x + 14 * s, ty = y - 78 * s;
  ctx.beginPath(); ctx.moveTo(x - 6 * s, y); ctx.quadraticCurveTo(x - 14 * s, y - 40 * s, tx, ty);
  ctx.lineWidth = 15 * s; ctx.strokeStyle = trunk; ctx.lineCap = 'round'; ctx.stroke();
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI * (0.12 + 0.76 * (i / 5)) + (R() - 0.5) * 0.3;
    const l = (48 + R() * 40) * s;
    const ex = tx + Math.cos(a) * l, ey = ty + Math.sin(a) * l * 0.7;
    const mx = tx + Math.cos(a) * l * 0.5 + (R() - 0.5) * 16 * s, my = ty + Math.sin(a) * l * 0.35 - 8 * s;
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.lineWidth = (7 - i * 0.6) * s; ctx.strokeStyle = trunk; ctx.stroke();
    tops.push([ex, ey], [mx, my]);
  }
  const blobs = tops.map(([bx, by]) => [bx + (R() - 0.5) * 14 * s, by - R() * 8 * s, (13 + R() * 12) * s]);
  for (const [bx, by, r] of blobs) ellipse(ctx, bx, by, r * 1.1, r * 0.95, hsv(336, 0.55, 0.48));
  for (const [bx, by, r] of blobs) ellipse(ctx, bx - r * 0.15, by - r * 0.22, r * 0.85, r * 0.7, hsv(342, 0.42, 0.7));
  for (const [bx, by, r] of blobs) {
    ellipse(ctx, bx - r * 0.35, by - r * 0.4, r * 0.5, r * 0.36, hsv(350, 0.28, 0.94));
    for (let k = 0; k < 3; k++) ellipse(ctx, bx + (R() - 0.3) * r * 1.6, by + (R() - 0.4) * r, 2.2 * s, 2.2 * s, hsv(355, 0.2, 1));
  }
}

function pine(ctx, x, y, h) {
  rect(ctx, x - 2.5, y - h * 0.2, 5, h * 0.2, hsv(25, 0.5, 0.3));
  const w = h * 0.42;
  for (let i = 0; i < 3; i++) {
    const by = y - h * 0.15 - i * h * 0.24, ty = by - h * 0.45;
    const ww = w * (1 - i * 0.22);
    poly(ctx, [x - ww, by, x + ww, by, x, ty], hsv(172, 0.42, 0.3));
    poly(ctx, [x, by, x + ww, by, x, ty], hsv(165, 0.35, 0.4));
  }
}

// ------------------------------------------------------------ static scene
export function drawStatic(ctx, info) {
  const R = rng(7);
  const COL = CONFIG.theme.mode === 'color';

  // colour mode only: dusk sky, sunset clouds and dark ground tiles
  if (COL) {
    const sky = ctx.createLinearGradient(0, -400, 0, 345);
    sky.addColorStop(0, hsv(240, 0.62, 0.11)); sky.addColorStop(0.5, hsv(258, 0.52, 0.17));
    sky.addColorStop(0.8, hsv(295, 0.45, 0.27)); sky.addColorStop(1, hsv(16, 0.65, 0.5));
    ctx.fillStyle = sky; ctx.fillRect(-1000, -400, 3600, 750);
    const CR = rng(21);
    for (let i = 0; i < 26; i++) {
      const cx = -900 + CR() * 3400, cy = 40 + CR() * 230, w = 80 + CR() * 160;
      for (let j = 0; j < 5; j++) {
        const ox = cx + (j - 2) * w * 0.22, oy = cy + Math.abs(j - 2) * 5;
        ellipse(ctx, ox, oy + 6, w * 0.2, 11, hsv(270, 0.4, 0.26));
        ellipse(ctx, ox - 4, oy, w * 0.17, 7, hsv(14 + cy * 0.04, 0.55, 0.58 + cy * 0.0012));
      }
    }
    const gr = ctx.createLinearGradient(0, 330, 0, 920);
    gr.addColorStop(0, hsv(275, 0.4, 0.17)); gr.addColorStop(1, hsv(250, 0.45, 0.1));
    ctx.fillStyle = gr; ctx.fillRect(-1000, 330, 3600, 700);
  }

  // mountains
  ctx.beginPath(); ctx.moveTo(-1000, 345);
  for (let x = -1000; x <= 2600; x += 12) ctx.lineTo(x, ridge(x));
  ctx.lineTo(2600, 345); ctx.closePath(); ctx.fillStyle = COL ? hsv(255, 0.42, 0.2) : hsv(230, 0.25, 0.04); ctx.fill();
  ctx.beginPath();
  for (let x = -1000; x <= 2600; x += 12) x === -1000 ? ctx.moveTo(x, ridge(x)) : ctx.lineTo(x, ridge(x));
  ctx.lineWidth = 4; ctx.strokeStyle = hsv(20, 0.5, 0.42); ctx.stroke();
  // snow caps on peaks
  for (let x = -1000; x <= 2600; x += 6) {
    const y = ridge(x);
    if (y < 248) rect(ctx, x, y, 6, (248 - y) * 0.5 + 3, hsv(220, 0.05, 0.45));
  }

  // moon (crescent)
  ctx.save(); ctx.beginPath(); ctx.rect(1300, 0, 300, 250); ctx.arc(1448, 94, 37, 0, Math.PI * 2);
  ctx.clip('evenodd'); ellipse(ctx, 1430, 105, 42, 42, hsv(40, 0.22, 0.96)); ctx.restore();

  // ground texture
  for (let i = 0; i < 140; i++) {
    const x = -900 + R() * 3400, y = 350 + R() * 560;
    const c = hsv(160 + R() * 160, 0.35, 0.18 + R() * 0.1);
    line(ctx, x, y, x - 2, y - 6, 1.6, c); line(ctx, x, y, x + 3, y - 5, 1.6, c);
  }

  // sea
  ctx.beginPath(); ctx.moveTo(1300, 940);
  for (let x = 1300; x <= 2600; x += 10) ctx.lineTo(x, seaTop(x));
  ctx.lineTo(2600, 940); ctx.closePath(); ctx.fillStyle = hsv(210, 0.6, 0.13); ctx.fill();
  ctx.beginPath();
  for (let x = 1330; x <= 2600; x += 10) x === 1330 ? ctx.moveTo(x, seaTop(x)) : ctx.lineTo(x, seaTop(x));
  ctx.lineWidth = 3; ctx.strokeStyle = hsv(205, 0.4, 0.5); ctx.stroke();

  // river
  ctx.beginPath(); RIVER.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.lineWidth = 34; ctx.strokeStyle = hsv(205, 0.4, 0.45); ctx.stroke();
  ctx.lineWidth = 26; ctx.strokeStyle = hsv(210, 0.6, 0.16); ctx.stroke();

  // trees (behind roads)
  TREES.forEach(([x, y, h]) => pine(ctx, x, y, h));
  CHERRIES.forEach(([x, y, s], i) => cherry(ctx, x, y, s, 40 + i));

  // roads
  const graph = buildGraph();
  for (const e of graph.edges) {
    ctx.beginPath(); e.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = 22; ctx.strokeStyle = hsv(22, 0.45, 0.36); ctx.stroke();
    ctx.lineWidth = 15; ctx.strokeStyle = hsv(285, 0.3, 0.12); ctx.stroke();
  }
  for (const e of graph.edges) {
    for (let d = 8; d < e.len - 4; d += 18) {
      const p = pointAt(e, d);
      info.dot(ctx, p.x, p.y, hsv(25, 0.45, 0.3));
    }
  }
  // plazas at the project stops
  for (const n of [2, 5, 6, 7, 8, 9]) {
    ellipse(ctx, NODES[n].x, NODES[n].y, 30, 13, hsv(34, 0.45, 0.44));
    ellipse(ctx, NODES[n].x, NODES[n].y, 24, 9, hsv(34, 0.45, 0.2));
  }

  castle(ctx);
  keyTower(ctx, LM.tower.x, LM.tower.base);
  signalMast(ctx, LM.mast.x, LM.mast.base);
  fourStones(ctx, LM.stones.x, LM.stones.base);
  bridge(ctx, LM.bridge.x, LM.bridge.y);
  lighthouse(ctx, LM.light.x, LM.light.base);
  signpost(ctx, 842, 700);
  swordStone(ctx);
}

function castle(ctx) {
  const st = hsv(238, 0.16, 0.55), st2 = hsv(242, 0.2, 0.42), ln = hsv(245, 0.25, 0.3);
  const roof = hsv(345, 0.5, 0.6), roofD = hsv(340, 0.55, 0.42), win = hsv(36, 0.8, 1);
  // keep
  brick(ctx, 730, 175, 140, 235, st2, ln);
  merlons(ctx, 730, 175, 140, 14, st2);
  // spire
  brick(ctx, 782, 108, 36, 70, st, ln);
  poly(ctx, [774, 108, 826, 108, 800, 46], roof);
  poly(ctx, [800, 108, 826, 108, 800, 46], roofD);
  line(ctx, 800, 46, 800, 18, 2.5, hsv(30, 0.2, 0.6));
  arch(ctx, 793, 128, 14, 22, win);
  arch(ctx, 758, 205, 14, 24, win); arch(ctx, 828, 205, 14, 24, win);
  // side towers
  for (const x0 of [582, 948]) {
    brick(ctx, x0, 222, 70, 188, st, ln);
    poly(ctx, [x0 - 9, 222, x0 + 79, 222, x0 + 35, 138], roof);
    poly(ctx, [x0 + 35, 222, x0 + 79, 222, x0 + 35, 138], roofD);
    line(ctx, x0 + 35, 138, x0 + 35, 112, 2.5, hsv(30, 0.2, 0.6));
    arch(ctx, x0 + 27, 258, 16, 26, win);
    arch(ctx, x0 + 29, 320, 12, 20, win);
  }
  // curtain wall
  brick(ctx, 652, 305, 296, 105, st, ln);
  merlons(ctx, 652, 305, 296, 12, st);
  for (const x of [688, 718, 875, 905]) rect(ctx, x, 335, 5, 24, '#000');
  // gate
  arch(ctx, 768, 346, 64, 64, hsv(32, 0.25, 0.3));
  arch(ctx, 774, 352, 52, 58, '#000');
  ctx.save(); ctx.beginPath(); ctx.rect(774, 352, 52, 58); ctx.clip();
  for (let x = 778; x < 826; x += 9) line(ctx, x, 352, x, 410, 1.6, hsv(32, 0.2, 0.42));
  for (let y = 362; y < 410; y += 10) line(ctx, 774, y, 826, y, 1.6, hsv(32, 0.2, 0.42));
  ctx.restore();
}

function keyTower(ctx, x, base) {
  ellipse(ctx, x, base, 46, 10, hsv(30, 0.2, 0.3));
  brick(ctx, x - 24, base - 150, 48, 150, hsv(260, 0.15, 0.5), hsv(260, 0.15, 0.32));
  rect(ctx, x - 31, base - 156, 62, 8, hsv(260, 0.15, 0.62));
  poly(ctx, [x - 36, base - 156, x + 36, base - 156, x, base - 228], hsv(265, 0.5, 0.58));
  poly(ctx, [x, base - 156, x + 36, base - 156, x, base - 228], hsv(265, 0.5, 0.4));
  arch(ctx, x - 9, base - 30, 18, 30, '#000');
  // little keycap blocks around the base: K E Y
  for (let i = 0; i < 3; i++) {
    const kx = x + 32 + i * 16, ky = base - 12;
    rect(ctx, kx, ky, 13, 12, hsv(42, 0.3, 0.55));
    rect(ctx, kx + 2, ky + 2, 9, 6, hsv(42, 0.3, 0.75));
  }
}

function signalMast(ctx, x, base) {
  const c = hsv(200, 0.1, 0.55);
  line(ctx, x - 30, base, x, base - 170, 4, c);
  line(ctx, x + 30, base, x, base - 170, 4, c);
  for (let i = 0; i < 6; i++) {
    const y1 = base - i * 26, y2 = base - (i + 1) * 26;
    const w1 = 30 * (1 - (i * 26) / 170), w2 = 30 * (1 - ((i + 1) * 26) / 170);
    line(ctx, x - w1, y1, x + w2, y2, 2, hsv(200, 0.1, 0.4));
    line(ctx, x + w1, y1, x - w2, y2, 2, hsv(200, 0.1, 0.4));
  }
  line(ctx, x, base - 170, x, base - 186, 3, c);
  // ESP32 box
  rect(ctx, x + 22, base - 22, 34, 22, hsv(150, 0.4, 0.4));
  rect(ctx, x + 27, base - 17, 16, 10, hsv(0, 0, 0.75));
  for (let i = 0; i < 5; i++) rect(ctx, x + 24 + i * 7, base - 26, 3, 4, hsv(45, 0.6, 0.7));
}

function fourStones(ctx, x, base) {
  ellipse(ctx, x, base + 2, 58, 11, hsv(30, 0.15, 0.3));
  const hs = [62, 84, 92, 70];
  hs.forEach((h, i) => {
    const sx = x - 47 + i * 25;
    ctx.beginPath(); ctx.moveTo(sx, base); ctx.lineTo(sx + 1, base - h + 8);
    ctx.quadraticCurveTo(sx + 9, base - h - 6, sx + 19, base - h + 6);
    ctx.lineTo(sx + 20, base); ctx.closePath(); ctx.fillStyle = hsv(30, 0.1, 0.52); ctx.fill();
    rect(ctx, sx + 13, base - h + 10, 7, h - 10, hsv(30, 0.1, 0.36));
  });
}

function bridge(ctx, x, y) {
  ctx.beginPath();
  ctx.rect(x - 56, y - 4, 112, 34);
  ctx.ellipse(x, y + 32, 38, 26, 0, 0, Math.PI * 2);
  ctx.fillStyle = hsv(32, 0.2, 0.5); ctx.fill('evenodd');
  rect(ctx, x - 58, y - 6, 116, 7, hsv(32, 0.2, 0.7));
  for (let px = x - 54; px <= x + 54; px += 12) rect(ctx, px, y - 18, 4, 13, hsv(32, 0.2, 0.62));
  line(ctx, x - 54, y - 17, x + 56, y - 17, 3, hsv(32, 0.2, 0.62));
  // banner posts
  rect(ctx, x - 62, y - 30, 6, 30, hsv(25, 0.4, 0.45));
  rect(ctx, x + 56, y - 30, 6, 30, hsv(25, 0.4, 0.45));
}

function lighthouse(ctx, x, base) {
  poly(ctx, [x - 46, base + 14, x - 32, base - 6, x - 6, base - 12, x + 30, base - 8, x + 50, base + 4, x + 58, base + 22, x - 50, base + 24], hsv(30, 0.15, 0.32));
  ctx.save();
  ctx.beginPath(); ctx.moveTo(x - 20, base); ctx.lineTo(x + 20, base); ctx.lineTo(x + 13, base - 150); ctx.lineTo(x - 13, base - 150); ctx.closePath();
  ctx.clip();
  for (let i = 0; i < 6; i++) rect(ctx, x - 22, base - (i + 1) * 25, 44, 25, i % 2 ? hsv(5, 0.6, 0.55) : hsv(40, 0.06, 0.85));
  rect(ctx, x + 4, base - 152, 18, 152, 'rgba(0,0,0,0.3)');
  ctx.restore();
  rect(ctx, x - 20, base - 156, 40, 6, hsv(30, 0.1, 0.45));
  for (let px = x - 18; px <= x + 16; px += 6) rect(ctx, px, base - 164, 2, 8, hsv(30, 0.1, 0.45));
  rect(ctx, x - 12, base - 178, 24, 22, hsv(30, 0.1, 0.3));
  poly(ctx, [x - 16, base - 178, x + 16, base - 178, x, base - 198], hsv(5, 0.5, 0.5));
  arch(ctx, x - 5, base - 24, 10, 24, '#000');
}

function signpost(ctx, x, y) {
  rect(ctx, x - 2, y - 44, 5, 44, hsv(25, 0.45, 0.42));
  poly(ctx, [x - 30, y - 40, x - 4, y - 44, x - 4, y - 32, x - 30, y - 30, x - 36, y - 36], hsv(30, 0.4, 0.58));
  poly(ctx, [x + 4, y - 28, x + 30, y - 30, x + 36, y - 24, x + 30, y - 18, x + 4, y - 18], hsv(30, 0.4, 0.58));
  poly(ctx, [x - 2, y - 54, x + 2, y - 60, x + 6, y - 54, x + 2, y - 44], hsv(30, 0.4, 0.58));
}

// Stone shape in knight-local units (knight stands at node 0, facing right).
export const STONE_POLY = [6, 0, 4, -14, 12, -32, 26, -42, 44, -41, 58, -30, 64, -12, 62, 0];
export const STONE_TOP = -40;
export const STONE_GRIP = { x: 34, y: -74 };
export function swordStone(ctx) {
  ctx.save(); ctx.translate(STONE.x, STONE.y); ctx.scale(STONE.face * KS, KS);
  poly(ctx, STONE_POLY, hsv(30, 0.1, 0.46));
  poly(ctx, [14, -31, 26, -41, 43, -40, 40, -30], hsv(30, 0.1, 0.66));
  poly(ctx, [40, -30, 43, -40, 58, -30, 56, -20], hsv(30, 0.1, 0.56));
  line(ctx, 22, -10, 30, -22, 1.6, hsv(30, 0.1, 0.25));
  line(ctx, 30, -22, 28, -30, 1.6, hsv(30, 0.1, 0.25));
  line(ctx, 48, -8, 44, -18, 1.6, hsv(30, 0.1, 0.25));
  line(ctx, 30, -41, 38, -41, 2.4, '#000');
  ctx.restore();
}

// ----------------------------------------------------------- dynamic scene
const STARS = (() => {
  const R = rng(99), out = [];
  while (out.length < 330) {
    const x = -900 + R() * 3400, y = -300 + R() * 630;
    if (y > ridge(x) - 8) continue;
    if (x > 570 && x < 1030 && y > 10) continue;
    if (Math.hypot(x - 1430, y - 105) < 60) continue;
    out.push({ x, y, p: R() * 6.28, s: 0.6 + R() * 2.2, b: R() < 0.12 ? 0.6 + R() * 0.3 : 0.14 + R() * 0.2 });
  }
  return out;
})();
const FIREFLIES = (() => {
  const R = rng(3), out = [];
  for (let i = 0; i < 34; i++) {
    const t = TREES[(R() * TREES.length) | 0];
    out.push({ x: t[0] + (R() - 0.5) * 120, y: t[1] - R() * 60, p: R() * 6.28, r: 10 + R() * 20 });
  }
  return out;
})();
const WAVES = (() => {
  const R = rng(11), out = [];
  while (out.length < 40) {
    const x = 1330 + R() * 1200, y = 790 + R() * 120;
    if (y < seaTop(x) + 8) continue;
    out.push({ x, y, p: R() * 6.28 });
  }
  return out;
})();

const PETALS = (() => {
  const R = rng(5), out = [];
  for (let i = 0; i < 60; i++) {
    const [cx, cy, s] = CHERRIES[i % CHERRIES.length];
    out.push({ x: cx + 14 * s + (R() - 0.3) * 120 * s, y: cy - 110 * s + R() * 40 * s, p: R() });
  }
  return out;
})();

function flag(ctx, px, py, t, len = 30, h = 14) {
  ctx.beginPath(); ctx.moveTo(px, py);
  const n = 8;
  for (let i = 1; i <= n; i++) {
    const k = i / n;
    ctx.lineTo(px + k * len, py + Math.sin(t * 5 - i * 0.7) * 3.5 * k);
  }
  for (let i = n; i >= 0; i--) {
    const k = i / n;
    ctx.lineTo(px + k * len, py + h - k * 2 + Math.sin(t * 5 - i * 0.7) * 3.5 * k);
  }
  ctx.closePath(); ctx.fillStyle = hsv(5, 0.75, 0.78); ctx.fill();
}

export function drawDynamic(ctx, info, t, state) {
  // stars
  for (const s of STARS) {
    const tw = 0.5 + 0.5 * Math.sin(t * s.s + s.p);
    const v = s.b * (0.35 + 0.65 * tw);
    if (v > 0.1) info.dot(ctx, s.x, s.y, hsv(45, 0.2, v));
  }
  // shooting star every ~9s
  const sp = (t % 9) / 9;
  if (sp < 0.09) {
    const k = sp / 0.09, x = -200 + k * 900, y = 40 + k * 140;
    for (let i = 0; i < 8; i++) info.dot(ctx, x - i * 9, y - i * 1.4, hsv(45, 0.2, 1 - i * 0.11));
  }
  // flags
  flag(ctx, 800, 18, t, 34, 16);
  flag(ctx, 617, 112, t + 1);
  flag(ctx, 983, 112, t + 2);
  // castle window flicker
  if (Math.sin(t * 7.3) + Math.sin(t * 3.1) > 1.6) rect(ctx, 793, 136, 14, 14, hsv(30, 0.7, 0.55));

  // river flow
  for (let k = 0; k < 40; k++) {
    const s = ((k / 40) * RIVER.len + t * 45) % RIVER.len;
    let j = 0; while (j < RIVER.cum.length - 2 && RIVER.cum[j + 1] < s) j++;
    const a = RIVER.pts[j], b = RIVER.pts[j + 1];
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    const off = ((k % 3) - 1) * 7;
    const x = a.x - (dy / l) * off, y = a.y + (dx / l) * off;
    line(ctx, x, y, x + (dx / l) * 10, y + (dy / l) * 10, 2.4, hsv(200, 0.3, 0.7));
  }
  // sea waves
  for (const w of WAVES) {
    const x = w.x + Math.sin(t * 0.6 + w.p) * 14, v = 0.35 + 0.3 * Math.sin(t * 1.3 + w.p);
    line(ctx, x - 9, w.y, x + 9, w.y, 2, hsv(200, 0.35, v));
  }

  // key tower: glowing window + orbiting keycaps
  const kv = 0.75 + 0.25 * Math.sin(t * 3 + Math.sin(t * 7));
  arch(ctx, LM.tower.x - 8, LM.tower.base - 110, 16, 24, hsv(45, 0.8, kv));
  for (let i = 0; i < 4; i++) {
    const a = t * 0.9 + (i * Math.PI) / 2;
    const x = LM.tower.x + Math.cos(a) * 52, y = LM.tower.base - 160 + Math.sin(a) * 14;
    if (Math.sin(a) < -0.2) continue; // behind the tower
    rect(ctx, x - 6, y - 5, 12, 10, hsv(42, 0.4, 0.85));
  }

  // signal mast: blinking light + wifi rings
  const mx = LM.mast.x, my = LM.mast.base - 186;
  if ((t * 1.6) % 1 < 0.5) ellipse(ctx, mx, my, 5, 5, hsv(0, 0.8, 1));
  for (let i = 0; i < 3; i++) {
    const k = ((t * 0.6 + i / 3) % 1);
    ctx.beginPath(); ctx.arc(mx, my, 14 + k * 70, -Math.PI * 0.85, -Math.PI * 0.15);
    ctx.lineWidth = 3; ctx.strokeStyle = hsv(180, 0.5, 0.9 * (1 - k)); ctx.stroke();
  }

  // four stones: runes pulse in sequence
  [62, 84, 92, 70].forEach((h, i) => {
    const v = 0.3 + 0.7 * Math.max(0, Math.sin(t * 2 - i * 0.9));
    const sx = LM.stones.x - 47 + i * 25 + 8;
    for (let j = 0; j < 3; j++) rect(ctx, sx, LM.stones.base - h + 18 + j * 15, 4, 8, hsv(45, 0.7, v));
  });

  // bridge banner
  const bv = 0.55 + 0.15 * Math.sin(t * 2);
  ctx.beginPath(); ctx.moveTo(1188, 470);
  for (let i = 0; i <= 10; i++) ctx.lineTo(1188 + i * 12.4, 470 + Math.sin(t * 3 + i * 0.6) * 2);
  ctx.lineWidth = 2; ctx.strokeStyle = hsv(5, 0.7, bv); ctx.stroke();

  // lighthouse lantern + rotating beam
  const lx = LM.light.x, ly = LM.light.base - 167;
  const th = t * 1.2;
  for (const sgn of [1, -1]) {
    const c = Math.cos(th) * sgn, front = Math.sin(th) * sgn > 0;
    const L = 300 * c, sp = 26 + 14 * Math.abs(Math.sin(th));
    ctx.beginPath(); ctx.moveTo(lx, ly - 4); ctx.lineTo(lx + L, ly - sp); ctx.lineTo(lx + L, ly + sp); ctx.lineTo(lx, ly + 4); ctx.closePath();
    const g = ctx.createLinearGradient(lx, ly, lx + L, ly);
    g.addColorStop(0, hsv(48, 0.5, front ? 0.75 : 0.4));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fill();
  }
  rect(ctx, lx - 9, ly - 8, 18, 16, hsv(48, 0.6, 0.9 + 0.1 * Math.sin(t * 9)));

  // cherry petals drifting down and sideways in the breeze
  for (const pt of PETALS) {
    const life = 7, u = ((t / life + pt.p) % 1);
    const x = pt.x - u * 170 + Math.sin(t * 1.7 + pt.p * 9) * 12;
    const y = pt.y + u * 230 + Math.sin(t * 2.3 + pt.p * 5) * 5;
    const v = 0.95 * Math.min(1, (1 - u) * 3, u * 8);
    if (v > 0.15) info.dot(ctx, x, y, hsv(348, 0.35, v));
  }

  // fireflies
  for (const f of FIREFLIES) {
    const v = Math.max(0, Math.sin(t * 1.7 + f.p * 3));
    if (v < 0.25) continue;
    info.dot(ctx, f.x + Math.cos(t * 0.5 + f.p) * f.r, f.y + Math.sin(t * 0.7 + f.p) * f.r * 0.5, hsv(70, 0.6, v * 0.9));
  }

  // landmark rings (hover / active)
  for (const n of state.rings) {
    const p = NODES[n.node], k = 0.5 + 0.5 * Math.sin(t * 5);
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 34 + k * 6, 14 + k * 2, 0, 0, Math.PI * 2);
    ctx.lineWidth = 3; ctx.strokeStyle = hsv(42, 0.6, n.strong ? 1 : 0.7); ctx.stroke();
  }
}

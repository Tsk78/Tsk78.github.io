// Terrain (plan §7.1-7.4): the height field from the map data in geo.js, the
// ground mesh (fine over the valley, coarse in the skirt), the Mere, the
// rivers and Silverstair Falls as glyph water, and the ground queries the
// rest of the world uses. Everything here is generated at boot from data, so
// tune the valley in geo.js.
import * as THREE from 'three';
import { WORLD, SKIRT, LAKE, ISLE, POOL, FALLS, RIVERS, HILLS, RIDGE, PATHS, segDist, lakeD, smooth, toWorld } from './geo.js';
import { rawMaterial, index as gIndex, RUNE0, RUNE_N } from './glyphs.js';
import { lin } from '../../js/palette.js';

const _n = new THREE.Vector3();
const g = (x, y, cx, cy, sx, sy, h) => h * Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const fbm = (x, y) => vnoise(x, y) * 0.55 + vnoise(x * 2.1 + 3.1, y * 2.1 - 1.7) * 0.3 + vnoise(x * 4.3 - 5, y * 4.3 + 2) * 0.15;

// --- the raw height (plan coordinates), before paths are cut in
// bounding boxes (padded by each one's reach) so far points skip the search
const bbox = (pts, pad) => [Math.min(...pts.map((p) => p[0])) - pad, Math.min(...pts.map((p) => p[1])) - pad, Math.max(...pts.map((p) => p[0])) + pad, Math.max(...pts.map((p) => p[1])) + pad];
const RIVER_LIST = Object.values(RIVERS).map((r) => ({ ...r, bb: bbox(r.pts, r.cw * 3) }));
function baseHeight(x, y) {
  let z = 5.0;
  z += RIDGE.h * smooth(RIDGE.y0, RIDGE.y1, y) + RIDGE.wobble * Math.sin(x / 37) * smooth(RIDGE.wobble0, RIDGE.wobble1, y);
  for (const [cx, cy, sx, sy, h] of HILLS) z += g(x, y, cx, cy, sx, sy, h);
  // gentle roll everywhere, stronger on the fells
  z += (fbm(x / 38, y / 38) - 0.5) * 3.0 + (fbm(x / 9, y / 9) - 0.5) * 0.8;
  // outside the valley the land climbs into fells, so no edge is ever seen
  const ox = Math.max(0, -x, x - WORLD.w), oy = Math.max(0, -y, y - WORLD.h);
  const out = Math.hypot(ox, oy);
  if (out > 0) z += out * 0.55 + (fbm(x / 21, y / 21) - 0.3) * out * 0.35;
  // river valleys: a broad trough and a narrow channel for the water
  for (const r of RIVER_LIST) {
    if (x < r.bb[0] || x > r.bb[2] || y < r.bb[1] || y > r.bb[3]) continue;
    const { d } = segDist(x, y, r.pts);
    z -= r.carve * Math.exp(-((d / r.cw) ** 2));
    z -= 1.4 * Math.exp(-((d / (r.hw * 1.25)) ** 2));
  }
  // the Mere's basin: shore at the ellipse, rings down to -9 m
  const ld = lakeD(x, y);
  if (ld < 1.35) {
    const shore = (ld - 1.0) * 9.0 - 0.5, blend = smooth(1.0, 1.35, ld);
    z = z * blend + Math.min(shore, z) * (1 - blend);
  }
  // the isle of the drowned bell
  const id = Math.hypot((x - ISLE.cx) / ISLE.rx, (y - ISLE.cy) / ISLE.ry);
  if (id < 1.8) z = Math.max(z, ISLE.top + 0.6 - id * id * 2.2 + (fbm(x / 3, y / 3) - 0.5) * 0.8);
  return padHeight(x, y, z);
}

// --- building pads: the ground under each landmark levelled to its plan z,
// so the models sit on the land instead of floating over dips or sinking into
// slopes. Footprints are the models' measured extents in their own frame
// (x across, z along facing, metres), padded by a metre; the edge blends back
// to the natural ground over a margin that grows with the height of the cut.
// Bridges, the jetty and the isle keep their own ground.
const PADS = [
  // plan x, y, z, facing, local x0, x1, z0, z1
  [70, 60, 11, 230, -3.9, 4.1, -1.1, 1.1],          // Waystone Arch
  [112, 182, 4, 300, -12.2, 11.6, -9.4, 13.3],      // Hearthstead
  [178, 230, 5, 270, -43.5, 33.8, -47.7, -4.6],     // Guild Row
  [330, 291, 13, 235, -9.2, 7, -7, 8.8],            // Chronicle Tower
  [410, 232, 22, 290, -14.7, 14.5, -14.1, 14.8],    // the Moonring
  [428, 124, 33, 180, -9.1, 5.9, -12.8, 6.9],       // Beacon Keep
  [205, 342, 58, 270, -31, 31, -12, 10],            // Inkhold
].map(([px, py, pz, f, x0, x1, z0, z1]) => {
  const yaw = (f + 90) * Math.PI / 180, R = Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1)) + 1 + 18;
  return { px, py, pz, c: Math.cos(yaw), s: Math.sin(yaw), x0: x0 - 1, x1: x1 + 1, z0: z0 - 1, z1: z1 + 1, R };
});
function padHeight(x, y, z) {
  for (const P of PADS) {
    const wx = x - P.px, wz = P.py - y;              // plan to the landmark's world-aligned offset
    if (wx * wx + wz * wz > P.R * P.R) continue;
    const lx = wx * P.c - wz * P.s, lz = wx * P.s + wz * P.c;   // into its own frame (inverse of rotation.y)
    const dx = Math.max(P.x0 - lx, 0, lx - P.x1), dz = Math.max(P.z0 - lz, 0, lz - P.z1);
    const d = Math.hypot(dx, dz);                    // 0 inside the footprint
    const margin = 4 + Math.abs(z - P.pz) * 0.9;
    if (d >= margin) continue;
    const k = 1 - smooth(0, margin, d);
    z += (P.pz - z) * k;
  }
  return z;
}

// --- paths: flatten the ground across each path to its centre-line height
// metres the bare earth runs past each side of a path's levelled bed (geo.js w);
// the walk tests (scenery/place.js pathGap) still measure from the bed's edge
export const PATH_VIS = 1.0;
const PATH_LIST = Object.values(PATHS).filter((p) => p.pts.length > 1);
const PATH_BB = new Map(PATH_LIST.map((p) => [p, bbox(p.pts, p.w / 2 + 6)]));
function pathInfo(x, y) {
  let best = { d: 1e9, p: null, i: 0, t: 0 };
  for (const p of PATH_LIST) {
    const bb = PATH_BB.get(p);
    if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue;
    const s = segDist(x, y, p.pts);
    if (s.d - p.w / 2 < best.d - (best.p ? best.p.w / 2 : 0)) best = { ...s, p };
  }
  return best;
}
// centre-line height along a path, smoothed (cached per path)
const centreCache = new Map();
function centreHeight(p, i, t) {
  if (!centreCache.has(p)) {
    // sample each segment's start; the centre line runs straight between samples
    const h = p.pts.map(([x, y]) => baseHeight(x, y));
    centreCache.set(p, h);
  }
  const h = centreCache.get(p);
  // keep paths above water: a path never dips below 0.6 m
  return Math.max(0.6, h[i] + (h[i + 1] - h[i]) * t);
}

// height and path amount in one go (the path search is the slow part)
export function planSample(x, y) {
  const z0 = baseHeight(x, y);
  const pi = pathInfo(x, y);
  if (!pi.p) return { h: z0, a: 0, kind: null };
  const half = pi.p.w / 2;
  const k = 1 - smooth(half + 0.4, half + 4.5, pi.d);
  // the bare strip: wider than the levelled bed (the reference's road is about
  // four of the reader wide), with soft, nearly straight edges
  const vh = half + PATH_VIS, rag = (vnoise(x * 0.35, y * 0.35) - 0.5) * 0.25;
  const a = 1 - smooth(vh - 0.35 + rag, vh + 0.35 + rag, pi.d);
  if (k <= 0) return { h: z0, a, kind: pi.p.kind };
  // the ground across the path pulled toward its centre-line height
  const along = centreHeight(pi.p, pi.i, pi.t);
  const zc = z0 * 0.35 + along * 0.65;
  return { h: z0 + (zc - z0) * k, a, kind: pi.p.kind };
}
export const planHeight = (x, y) => planSample(x, y).h;

// --- the path field: distance (m) past the bare strip's edge, every half metre
// over the valley (r), and the same with landmark thresholds and floors added
// (g: where no grass grows). The ground shader reads r for a smooth, straight
// edge (the 2-3 m mesh made it zig-zag); the grass and tufts read g.
const PF_RANGE = 4;   // encoded gap: -4..4 m in a byte
const BARE_PADS = [0, 1, 3, 5];   // the arch's threshold, Hearthstead, the Tower, the Keep (PADS order)
function buildPathField() {
  const step = 0.5, x0 = -12, y0 = -12, nx = Math.round((WORLD.w + 24) / step) + 1, ny = Math.round((WORLD.h + 24) / step) + 1;
  const path = new Float32Array(nx * ny).fill(PF_RANGE), bare = new Float32Array(nx * ny).fill(PF_RANGE);
  for (const p of PATH_LIST) {
    const vh = p.w / 2 + PATH_VIS, reach = vh + PF_RANGE;
    for (let s = 0; s + 1 < p.pts.length; s++) {
      const [ax, ay] = p.pts[s], [bx, by] = p.pts[s + 1], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - x0) / step)), i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + reach - x0) / step));
      const j0 = Math.max(0, Math.floor((Math.min(ay, by) - reach - y0) / step)), j1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by) + reach - y0) / step));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = x0 + i * step, y = y0 + j * step;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
        const gap = Math.hypot(x - ax - t * dx, y - ay - t * dy) - vh, k = j * nx + i;
        if (gap < path[k]) path[k] = gap;
      }
    }
  }
  bare.set(path);
  for (const pi of BARE_PADS) {
    const P = PADS[pi];
    for (let j = 0; j < ny; j++) {
      const y = y0 + j * step;
      if (Math.abs(y - P.py) > P.R) continue;
      for (let i = 0; i < nx; i++) {
        const x = x0 + i * step, wx = x - P.px, wz = P.py - y;
        if (wx * wx + wz * wz > P.R * P.R) continue;
        const lx = wx * P.c - wz * P.s, lz = wx * P.s + wz * P.c;
        const gap = Math.hypot(Math.max(P.x0 - lx, 0, lx - P.x1), Math.max(P.z0 - lz, 0, lz - P.z1)) - 0.6, k = j * nx + i;
        if (gap < bare[k]) bare[k] = gap;
      }
    }
  }
  const bytes = new Uint8Array(nx * ny * 2);
  for (let k = 0; k < nx * ny; k++) {
    bytes[k * 2] = Math.round(Math.max(0, Math.min(1, (path[k] + PF_RANGE) / (2 * PF_RANGE))) * 255);
    bytes[k * 2 + 1] = Math.round(Math.max(0, Math.min(1, (bare[k] + PF_RANGE) / (2 * PF_RANGE))) * 255);
  }
  const tex = new THREE.DataTexture(bytes, nx, ny, THREE.RGFormat, THREE.UnsignedByteType);
  tex.unpackAlignment = 1;
  tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.needsUpdate = true;
  // uv = (plan - rect.xy) / rect.zw lands on texel centres; gap = value * 2 * range - range
  const rect = new THREE.Vector4(x0 - step / 2, y0 - step / 2, nx * step, ny * step);
  const sample = (arr) => (x, y) => {
    const fx = Math.min(nx - 1.001, Math.max(0, (x - x0) / step)), fy = Math.min(ny - 1.001, Math.max(0, (y - y0) / step));
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j, k = j * nx + i;
    const a = arr[k], b = arr[k + 1], c = arr[k + nx], d = arr[k + nx + 1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
  return { tex, rect, range: PF_RANGE, pathGap: sample(path), bareGap: sample(bare) };
}

// ----------------------------------------------------------- river levels
// each river resampled every metre with a water level that only falls
// downstream, staying just under its banks and never below the Mere
function buildRiver(r, name) {
  const pts = [];
  for (let i = 0; i + 1 < r.pts.length; i++) {
    const [ax, ay] = r.pts[i], [bx, by] = r.pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
    for (let k = 0; k < n; k++) pts.push([ax + (bx - ax) * (k / n), ay + (by - ay) * (k / n)]);
  }
  pts.push(r.pts[r.pts.length - 1]);
  const S = [];
  let level = name === 'falls' ? POOL.level : name === 'outflow' ? LAKE.level : Infinity, dist = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    const [nx, ny] = pts[Math.min(i + 1, pts.length - 1)], [px, py] = pts[Math.max(i - 1, 0)];
    let tx = nx - px, ty = ny - py; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    const bank = Math.min(planHeight(x - ty * r.hw, y + tx * r.hw), planHeight(x + ty * r.hw, y - tx * r.hw), planHeight(x, y) + 1.2);
    level = Math.min(level, bank - 0.12);
    if (name !== 'head') level = Math.max(level, LAKE.level);
    if (i) dist += Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]);
    S.push({ x, y, tx, ty, level, dist });
  }
  return { name, ...r, S };
}

export class Terrain {
  constructor({ mobile = false } = {}) {
    this.mobile = mobile;
    this.rivers = Object.entries(RIVERS).map(([n, r]) => buildRiver(r, n));
    this.buildField();
    this.pf = buildPathField();
  }

  // a height field sampled every metre over the valley (and 4 m in the
  // skirt) for fast queries, plus the texture the grass shader reads
  buildField() {
    const step = 1, x0 = -SKIRT, y0 = -SKIRT, nx = Math.round((WORLD.w + 2 * SKIRT) / step) + 1, ny = Math.round((WORLD.h + 2 * SKIRT) / step) + 1;
    this.F = { step, x0, y0, nx, ny, h: new Float32Array(nx * ny), path: new Float32Array(nx * ny) };
    const F = this.F;
    for (let j = 0; j < ny; j++) {
      const y = y0 + j * step, inY = y >= -12 && y <= WORLD.h + 12;
      for (let i = 0; i < nx; i++) {
        const x = x0 + i * step;
        const inside = inY && x >= -12 && x <= WORLD.w + 12;
        // the skirt is sampled coarsely and filled in below
        if (!inside && (i % 4 || j % 4)) continue;
        if (inside) { const ps = planSample(x, y); F.h[j * nx + i] = ps.h; F.path[j * nx + i] = ps.a; }
        else F.h[j * nx + i] = baseHeight(x, y);
      }
    }
    // fill the skirt by bilinear interpolation of the 4 m samples
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + i * step, y = y0 + j * step;
      if (x >= -12 && x <= WORLD.w + 12 && y >= -12 && y <= WORLD.h + 12) continue;
      if (!(i % 4 || j % 4)) continue;
      const i0 = Math.min(nx - 5, i - (i % 4)), j0 = Math.min(ny - 5, j - (j % 4)), fx = (i - i0) / 4, fy = (j - j0) / 4;
      const a = F.h[j0 * nx + i0], b = F.h[j0 * nx + i0 + 4], c = F.h[(j0 + 4) * nx + i0], d = F.h[(j0 + 4) * nx + i0 + 4];
      F.h[j * nx + i] = a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    }
  }
  // plan-space bilinear lookups
  sampleF(arr, x, y) {
    const F = this.F;
    const fx = Math.min(F.nx - 1.001, Math.max(0, (x - F.x0) / F.step)), fy = Math.min(F.ny - 1.001, Math.max(0, (y - F.y0) / F.step));
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j, k = j * F.nx + i;
    const a = arr[k], b = arr[k + 1], c = arr[k + F.nx], d = arr[k + F.nx + 1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  }
  heightPlan(x, y) { return this.sampleF(this.F.h, x, y); }
  // world space (three.js X, Z)
  heightAt(X, Z) { return this.sampleF(this.F.h, X, -Z); }
  pathAt(X, Z) { return this.sampleF(this.F.path, X, -Z); }
  normalAt(X, Z, out = new THREE.Vector3()) {
    const e = 0.8;
    return out.set(this.heightAt(X - e, Z) - this.heightAt(X + e, Z), 2 * e, this.heightAt(X, Z - e) - this.heightAt(X, Z + e)).normalize();
  }
  // march a ray over the height field (and the water surface); returns the hit or null
  raycastRay(o, d, max = 900) {
    let t = 0, prevT = 0, step = 0.5;
    const p = new THREE.Vector3();
    const above = (q) => q.y - Math.max(this.heightAt(q.x, q.z), this.waterAt(q.x, q.z) ?? -1e9);
    let prev = above(p.copy(o));
    if (prev < 0) return null;
    while (t < max) {
      t += step; step = Math.min(4, step * 1.08);
      const a = above(p.copy(o).addScaledVector(d, t));
      if (a < 0) {
        // refine between prevT and t
        let lo = prevT, hi = t;
        for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (above(p.copy(o).addScaledVector(d, m)) < 0) hi = m; else lo = m; }
        return p.copy(o).addScaledVector(d, hi).clone();
      }
      prevT = t; prev = a;
    }
    return null;
  }
  // where feet stand: the ground, or a walkable deck (bridges, jetty) from the landmarks
  walkHeightAt(X, Z, y = null) {
    const g0 = this.heightAt(X, Z);
    const top = this.landmarks ? this.landmarks.walkTop(X, Z, y === null ? null : Math.max(y, g0)) : null;
    return top !== null && top > g0 ? top : g0;
  }
  // can the reader stand at (X, Z)? coming from height y (for decks)
  canStand(X, Z, y = null) {
    const x = X, py = -Z;
    if (x < 1 || x > WORLD.w - 1 || py < 1 || py > WORLD.h - 1) return false;
    const deck = this.landmarks ? this.landmarks.walkTop(X, Z, y) : null;
    const g0 = this.heightAt(X, Z);
    if (deck !== null && deck > g0 - 0.2) return !(this.landmarks && this.landmarks.blocked(X, deck, Z));
    const w = this.waterAt(X, Z);
    if (w !== null && w - g0 > 0.45) return false;
    if (this.normalAt(X, Z, _n).y < 0.7) return false;
    if (y !== null && g0 - y > 1.2) return false;
    if (this.landmarks && this.landmarks.blocked(X, g0, Z)) return false;
    return true;
  }
  // water surface at a world point, or null
  waterAt(X, Z) {
    const x = X, y = -Z, gnd = this.heightAt(X, Z);
    if (lakeD(x, y) < 1.15 && gnd < LAKE.level) return LAKE.level;
    if (Math.hypot(x - POOL.x, y - POOL.y) < POOL.r + 3 && gnd < POOL.level) return POOL.level;
    for (const r of this.rivers) {
      const s = segDist(x, y, r.pts);
      if (s.d > r.hw + 0.8) continue;
      // nearest resampled point for the level
      let best = null, bd = 1e9;
      for (const p of r.S) { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = p; } }
      if (best && gnd < best.level) return best.level;
    }
    return null;
  }

  // ------------------------------------------------------------ ground mesh
  buildGround(params) {
    const fine = this.mobile ? 3 : 2, coarse = 12;
    const axis = (max) => {
      const a = [];
      for (let v = -SKIRT; v < -16; v += coarse) a.push(v);
      for (let v = -16; v < max + 16; v += fine) a.push(v);
      for (let v = max + 16; v <= max + SKIRT; v += coarse) a.push(v);
      a.push(max + SKIRT);
      return a;
    };
    const xs = axis(WORLD.w), ys = axis(WORLD.h);
    const nx = xs.length, ny = ys.length;
    const pos = new Float32Array(nx * ny * 3), col = new Float32Array(nx * ny * 3), aPath = new Float32Array(nx * ny), uv = new Float32Array(nx * ny * 2);
    const c = new THREE.Color(), grass0 = new THREE.Color(0x4a5446), grass1 = new THREE.Color(0x76805f), heath = new THREE.Color(0x7a6650),
      rock = new THREE.Color(0x60656b), flag = new THREE.Color(0xc9bc9c), earth = new THREE.Color(0x8a7458), cobble = new THREE.Color(0xa49a8a),
      shore = new THREE.Color(0x2a3a3a), bed = new THREE.Color(0x0d1518);
    const n = new THREE.Vector3();
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = xs[i], y = ys[j];
      const h = this.heightPlan(x, y);
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = -y;
      uv[k * 2] = x; uv[k * 2 + 1] = y;
      this.normalAt(x, -y, n);
      const slope = 1 - n.y;
      const nz = fbm(x / 14, y / 14);
      c.copy(grass0).lerp(grass1, nz * 0.8);
      // heather on the waystone rise and the moonring knoll, pampas-tinted
      const heathK = Math.exp(-(((x - 70) / 40) ** 2 + ((y - 60) / 34) ** 2)) + Math.exp(-(((x - 410) / 30) ** 2 + ((y - 232) / 26) ** 2));
      c.lerp(heath, Math.min(0.7, heathK * 0.8 * (0.6 + nz)));
      c.lerp(rock, smooth(0.18, 0.42, slope + (nz - 0.5) * 0.12));
      const ld = lakeD(x, y);
      if (h < 0.6) c.lerp(shore, smooth(0.6, -0.4, h));
      if (h < -1) c.lerp(bed, smooth(-1, -4, h));
      const inside = x > -12 && x < WORLD.w + 12 && y > -12 && y < WORLD.h + 12;
      let pa = 0;
      if (inside) {
        pa = this.sampleF(this.F.path, x, y);
        if (pa > 0.01) { const p = pathInfo(x, y); c.lerp(p.p && p.p.kind === 'flag' ? flag : p.p && p.p.kind === 'cobble' ? cobble : earth, pa * 0.85); }
      }
      void ld;
      // the far skirt darkens into the void
      const out = Math.hypot(Math.max(0, -x, x - WORLD.w), Math.max(0, -y, y - WORLD.h));
      c.multiplyScalar(1 - smooth(10, 120, out) * 0.7);
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
      aPath[k] = pa;
    }
    const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
    let t = 0;
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, cc = a + nx, d = cc + 1;
      // y runs north, so Z runs south: wind triangles to face up
      idx[t++] = a; idx[t++] = b; idx[t++] = cc; idx[t++] = b; idx[t++] = d; idx[t++] = cc;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // no uv: surface glyphs then pick the plane each face points along (triplanar),
    // so cliffs get upright glyphs instead of smears
    void uv;
    geo.setAttribute('aPath', new THREE.BufferAttribute(aPath, 1));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    // check the winding faces up
    if (geo.attributes.normal.getY(Math.floor(nx * ny / 2)) < 0) { for (let q = 0; q < idx.length; q += 3) { const s = idx[q + 1]; idx[q + 1] = idx[q + 2]; idx[q + 2] = s; } geo.computeVertexNormals(); }
    geo.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    mat.name = 'ground';
    mat.userData.rmPath = this.pf;         // scenery/ground.js: the path's smooth edge and flecks
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'ground'; mesh.receiveShadow = true;
    mesh.userData.ground = true;           // the glyph composite draws it (and strokes the paths)
    this.ground = mesh;
    return mesh;
  }

  // ---------------------------------------------------------------- water
  buildWater() {
    const grp = new THREE.Group(); grp.name = 'water';
    // whitewater spots (world x, z, radius): Koi Bridge's piers, rapids on the
    // falls river, the mill wheel, the weir under the Weir Bridge
    const W = (x, y, r) => [x, -y, r];
    const spots = {
      falls: [W(285.6, 259.1, 0.7), W(282.4, 260.9, 0.7), W(297.5, 286, 1.0), W(290.5, 270.5, 0.8), W(293.2, 278, 0.6), W(279.5, 252, 0.7), W(272, 237, 0.6)],
      millrace: [W(107, 175, 1.6), W(104, 177, 0.8)],
      outflow: [W(361, 104.6, 1.4), W(363.5, 103, 1.4), W(358.5, 106.2, 1.2), W(365.8, 101.6, 1.2), W(334, 124.5, 0.8)],
    };
    // the Mere: an ellipse a little larger than the shore (the ground hides the rim)
    {
      const geo = new THREE.CircleGeometry(1, 96, 0, Math.PI * 2);
      geo.rotateX(-Math.PI / 2);
      geo.scale(LAKE.rx * 1.16, 1, LAKE.ry * 1.16);
      const m = new THREE.Mesh(geo, waterMaterial({ kind: 0, cell: 0.42, flow: 0.12, shore: [LAKE.cx, -LAKE.cy, LAKE.rx, LAKE.ry] }));
      m.position.set(LAKE.cx, LAKE.level, -LAKE.cy);
      grp.add(m);
    }
    // plunge pool
    {
      const geo = new THREE.CircleGeometry(POOL.r + 4, 40); geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, waterMaterial({ kind: 0, cell: 0.24, flow: 0.4, churn: 0.6, shore: [POOL.x, -POOL.y, 0, 0], foam: [FALLS.x, -FALLS.yFoot - 1, 6.5], koiAt: 0 }));
      m.position.set(POOL.x, POOL.level, -POOL.y);
      grp.add(m);
    }
    // rivers: ribbons with uv.x across (0-1) and uv.y the distance downstream (m)
    for (const r of this.rivers) {
      const v = [], uv = [], ix = [];
      const w = r.hw + 0.7;
      r.S.forEach((p, i) => {
        v.push(p.x - p.ty * w, p.level, -(p.y + p.tx * w), p.x + p.ty * w, p.level, -(p.y - p.tx * w));
        uv.push(0, p.dist, 1, p.dist);
        if (i) { const a = (i - 1) * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(ix); geo.computeVertexNormals();
      // koi hold in the current under Koi Bridge (distance downstream of the bridge)
      let koiAt = -1;
      if (r.name === 'falls') { let bd = 1e9; for (const p of r.S) { const d = Math.hypot(p.x - 284, p.y - 260); if (d < bd) { bd = d; koiAt = p.dist + 4; } } }
      const m = new THREE.Mesh(geo, waterMaterial({ kind: 1, cell: 0.13, flow: r.flow, width: w * 2, ww: spots[r.name], koiAt }));
      m.material.side = THREE.DoubleSide;
      m.position.y = 0.02;
      grp.add(m);
    }
    // Silverstair Falls: a curtain over the cliff face from the lip to the pool
    {
      const v = [], uv = [], ix = [], N = 40, hw = FALLS.width / 2;
      const lipY = FALLS.yLip, footY = FALLS.yFoot;
      let len = 0, prev = null;
      for (let k = 0; k <= N; k++) {
        const s = k / N, y = lipY + (footY - lipY) * s;
        let z = this.heightPlan(FALLS.x, y) + 0.9 + Math.sin(s * Math.PI) * 1.2;
        if (k === N) z = POOL.level;
        const p = [FALLS.x, y, z];
        if (prev) len += Math.hypot(p[1] - prev[1], p[2] - prev[2]);
        prev = p;
        const spread = 1 + s * 0.5;
        v.push(FALLS.x - hw * spread, z, -y, FALLS.x + hw * spread, z, -y);
        uv.push(0, len, 1, len);
        if (k) { const a = (k - 1) * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(ix); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, waterMaterial({ kind: 2, cell: 0.26, flow: 9.0, width: FALLS.width * 1.25, shore: [len, 0, 0, 0] }));
      m.material.side = THREE.DoubleSide;
      grp.add(m);
      this.fallsTop = new THREE.Vector3(FALLS.x, this.heightPlan(FALLS.x, lipY), -lipY);
    }
    grp.traverse((o) => { if (o.isMesh) { o.userData.raw = true; o.userData.water = false; o.receiveShadow = false; } });
    this.water = grp;
    return grp;
  }

  // ------------------------------------------------------- the grass texture
  // r: ground height, g: grass density (0 on paths, water, rock, landmarks)
  fieldTexture(blockers = []) {
    const step = 2, x0 = -8, y0 = -8, nx = Math.ceil((WORLD.w + 16) / step) + 1, ny = Math.ceil((WORLD.h + 16) / step) + 1;
    const data = new Float32Array(nx * ny * 4);
    const n = new THREE.Vector3();
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + i * step, y = y0 + j * step, k = (j * nx + i) * 4;
      const h = this.heightPlan(x, y);
      this.normalAt(x, -y, n);
      let d = 1 - smooth(0.12, 0.3, 1 - n.y);
      // bare across the whole strip and a margin past it, and on the landmark thresholds
      d *= smooth(0.2, 1.6, this.pf.bareGap(x, y));
      d *= smooth(0.15, 0.9, h);
      d *= 0.55 + 0.9 * fbm(x / 11 + 7, y / 11 - 3);
      for (const b of blockers) if (Math.hypot(x - b.x, y - b.y) < b.r) d = 0;
      data[k] = h; data[k + 1] = Math.max(0, Math.min(1, d)); data[k + 2] = 0; data[k + 3] = 1;
    }
    // half floats filter linearly everywhere (WebGL2), so blades sit on slopes
    const half = new Uint16Array(data.length);
    for (let q = 0; q < data.length; q++) half[q] = THREE.DataUtils.toHalfFloat(data[q]);
    const tex = new THREE.DataTexture(half, nx, ny, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return { tex, x0: x0 - step / 2, y0: y0 - step / 2, w: nx * step, h: ny * step, plants: this.plants(blockers), paths: this.pf };   // texel centres
  }

  // where the reeds grow (pampas and susuki along the river banks, round the
  // Mere's shore and the plunge pool) and the bamboo stands either side of the
  // falls: world [x, y, z, height] per stem plus [angle, seed], for grass.js
  plants(blockers = []) {
    let seed = 90127;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const n = new THREE.Vector3();
    const ok = (x, y, minH = 0.08) => {
      if (x < 2 || x > WORLD.w - 2 || y < 2 || y > WORLD.h - 2) return false;
      const h = this.heightPlan(x, y);
      const w = this.waterAt(x, -y);
      if (w !== null && w > h - minH) return false;
      if (this.pf.bareGap(x, y) < 0.6) return false;
      if (this.normalAt(x, -y, n).y < 0.82) return false;
      for (const b of blockers) if (Math.hypot(x - b.x, y - b.y) < b.r + 1) return false;
      return true;
    };
    const reeds = [], reedRnd = [], bamboo = [], bambooRnd = [];
    const clump = (out, rnd, cx, cy, k, spread, h0, h1) => {
      for (let i = 0; i < k; i++) {
        const a = rand() * 6.283, r = spread * Math.sqrt(rand());
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (!ok(x, y)) continue;
        out.push(x, this.heightPlan(x, y) - 0.03, -y, h0 + rand() * (h1 - h0));
        rnd.push(rand() * 6.283, rand());
      }
    };
    // river banks, just off the water's edge
    for (const r of this.rivers) {
      for (let i = 0; i < r.S.length; i += 2) {
        if (rand() > 0.34) continue;
        const p = r.S[i], side = rand() < 0.5 ? -1 : 1, off = r.hw + 0.5 + rand() * 1.4;
        clump(reeds, reedRnd, p.x - p.ty * off * side, p.y + p.tx * off * side, 3 + Math.floor(rand() * 4), 0.45, 1.0, 1.9);
      }
    }
    // the Mere's shore (the shallows ring) and round the plunge pool, leaving the cliff side open
    for (let k = 0; k < 150; k++) {
      const a = rand() * 6.283, d = 1.0 + rand() * 0.07;
      clump(reeds, reedRnd, LAKE.cx + Math.cos(a) * LAKE.rx * d, LAKE.cy + Math.sin(a) * LAKE.ry * d, 3 + Math.floor(rand() * 4), 0.5, 0.9, 1.7);
    }
    for (let k = 0; k < 24; k++) {
      const a = rand() * 6.283;
      if (Math.sin(a) > 0.3) continue;
      const r = POOL.r + 1 + rand() * 2;
      clump(reeds, reedRnd, POOL.x + Math.cos(a) * r, POOL.y + Math.sin(a) * r, 3 + Math.floor(rand() * 3), 0.4, 1.0, 1.6);
    }
    // bamboo either side of the falls: stands on whatever level ground lies
    // within about 30 m of the pool, south of the cliff, away from the river
    for (let k = 0, stands = 0; k < 900 && stands < 26; k++) {
      const x = POOL.x - 30 + rand() * 60, y = POOL.y - 26 + rand() * 30;
      if (Math.abs(x - POOL.x) < 6 || !ok(x, y)) continue;
      if (this.rivers.some((r) => segDist(x, y, r.pts).d < r.hw + 2.5)) continue;
      clump(bamboo, bambooRnd, x, y, 3 + Math.floor(rand() * 3), 0.8, 3.6, 6.2); stands++;
    }
    return { reeds, reedRnd, bamboo, bambooRnd };
  }
}

// ------------------------------------------------------- glyph water shader
// The luminous current (after the main site's river, pond and waterfall):
// kind 0: still water (the Mere, the plunge pool): dark, with upright teal
//         digits drifting, brighter in the shallows and on the moon's road;
//         whitewater where the falls land, koi circling in the pool
// kind 1: rivers: a lane of upright glyphs per column across the channel,
//         each streaming downstream at its own pace (fastest mid-channel),
//         digits counting up as they go (plan §1.3), threads of highlight
//         drifting with the current, dark eddies, whitewater o O 0 at piers,
//         rocks and the weir; koi holding in the current under Koi Bridge
// kind 2: the falls: columns of white-teal glyphs racing down at their own
//         pace with bright heads, over a veil of streaks; ragged, swaying sides
// Glyphs turn to stay upright on screen (snapped to quarter turns), so they
// read from anywhere the camera roams.
const GI = Object.fromEntries(['o', 'O', '0', '8', '.', '·', ':', '~', '-', '=', '|', "'", 'i', 'v'].map((c) => [c, gIndex(c)]));
const G = (c) => GI[c].toFixed(1);
const WATER_FRAG = /* glsl */`
  uniform float uKind, uCell, uFlow, uWidth, uChurn, uRune0, uRuneN, uKoiOn, uKoiAt, uWWOn;
  uniform vec3 uTeal, uDeep, uBone, uRed; uniform vec4 uShore; uniform vec3 uWW[12]; uniform vec3 uFoam;
  varying vec2 vUv; varying vec3 vW; varying float vDepth;
  float fbm(vec2 p) { return 0.55 * rmNoise(p) + 0.3 * rmNoise(p * 2.1 + 3.7) + 0.15 * rmNoise(p * 4.3 + 1.3); }
  // one glyph at f (0-1 in its cell, y down), mip from a smooth gradient length
  float wGlyph(float gi, vec2 f, float gl) {
    if (f.x < 0.0 || f.x > 1.0 || f.y < 0.0 || f.y > 1.0) return 0.0;
    vec2 d = vec2(gl / uGlyphCols, gl / uGlyphRows);
    return textureGrad(tGlyph, glyphUv(gi, f), vec2(d.x, 0.0), vec2(0.0, d.y)).r;
  }
  // the position in a cell turned so the glyph's top points up the screen;
  // gx, gy: screen derivatives of the (smooth) cell coordinate
  vec2 upright(vec2 f, vec2 gx, vec2 gy) {
    if (abs(gy.y) >= abs(gy.x)) return vec2(gx.x >= 0.0 ? f.x : 1.0 - f.x, gy.y >= 0.0 ? 1.0 - f.y : f.y);
    return vec2(gx.y >= 0.0 ? f.y : 1.0 - f.y, gy.x >= 0.0 ? 1.0 - f.x : f.x);
  }
  // a glyph scaled by s and nudged by o inside its cell
  float jGlyph(float gi, vec2 f, float gl, float s, vec2 o) { return wGlyph(gi, (f - 0.5 - o) / s + 0.5, gl / s); }
  // a koi: a long body printed with upright 8 0 o scales, heads toward its head;
  // p: the point relative to the fish's centre, hd: heading (unit), L: length, k: seed
  vec4 koi(vec2 p, vec2 hd, float L, float k, float gpx) {
    float u = dot(p, hd) / L * -1.0 + 0.5;                    // 0 head .. 1 tail
    if (u < -0.05 || u > 1.25) return vec4(0.0);
    vec2 nx = vec2(-hd.y, hd.x);
    float v = dot(p, nx) / L;
    v += sin(u * 4.0 - uTime * 5.0 * (0.8 + 0.4 * k)) * 0.07 * u * u;   // the body undulates, most at the tail
    float w = 0.34 * sqrt(clamp(u + 0.04, 0.0, 1.0)) * pow(clamp(1.0 - u, 0.0, 1.0), 1.25);
    w = max(w, u > 0.86 ? 0.22 * (u - 0.86) / 0.37 : 0.0);         // tail fin
    if (abs(v) > w) return vec4(0.0);
    vec2 kg = vec2(v * L / 0.11, u * L / 0.13);                     // cells about 11 x 13 cm on the body
    float kh = rmHash(floor(kg) + k * 9.1);
    float gi = kh < 0.4 ? ${G('8')} : kh < 0.75 ? ${G('0')} : ${G('o')};
    float a = wGlyph(gi, fract(kg), gpx / 0.11);                   // glyph y runs head to tail: upright toward the head
    float pat = step(0.5, rmNoise(vec2(u * 3.5, v * 14.0) + k * 11.0)) * step(0.2, k);
    vec3 c = mix(uBone * 1.1, uRed * 1.5, pat);
    return vec4(c * (0.55 + 0.45 * (1.0 - u)), max(a, 0.35));
  }
  void main() {
    RM_MASK_CLEAR
    float t = uTime;
    vec3 wx = dFdx(vW), wy = dFdy(vW);
    float mpp = sqrt(length(wx) * length(wy));
    // cells double in size with distance, so a glyph stays about uCamPx wide
    float lod = exp2(clamp(ceil(log2(uCamPx * mpp / uCell)), uKind < 0.5 ? -1.0 : 0.0, 4.0));
    vec3 col = vec3(0.0);
    if (uKind > 1.5) {
      // ---- the falls (uv.x across 0-1, uv.y metres down from the lip)
      vec2 cs = vec2(uCell, uCell * 1.4) * lod;
      vec2 gc = vec2(vUv.x * uWidth, vUv.y) / cs;
      vec2 gx = dFdx(gc), gy = dFdy(gc);                            // (before the discard)
      float x = vUv.x;
      float xe = x + (rmNoise(vec2(vUv.y * 0.35 - t * 0.9, 3.0)) - 0.5) * 0.14;
      float side = smoothstep(0.0, 0.2, xe) * smoothstep(1.0, 0.8, xe);
      if (side < 0.04) discard;                                     // ragged sides: the cliff shows through
      float sp = t * 1.7;
      float st = rmNoise(vec2(xe * 30.0, vUv.y * 0.18 - sp)) * 0.5 + rmNoise(vec2(xe * 64.0 + 5.0, vUv.y * 0.32 - sp * 1.4)) * 0.3
               + rmNoise(vec2(xe * 10.0 + 9.0, vUv.y * 0.1 - sp * 0.7)) * 0.4;
      st = smoothstep(0.3, 1.05, st);
      col = uDeep + mix(uBone, uTeal, 0.25) * side * (0.01 + 0.07 * st * st);
      // columns of falling white digits (and | : o), each at its own pace (6-9 m/s)
      float ci = floor(gc.x);
      vec2 g = vec2(gc.x, gc.y - rmHash(vec2(ci, 2.0)) * 20.0 - t * (6.0 + 3.0 * rmHash(vec2(ci, 5.0))) / cs.y);
      float hc = rmHash(floor(g) + lod * 3.7);
      float gi = hc < 0.62 ? floor(fract(hc * 41.7) * 10.0) : hc < 0.76 ? ${G('|')} : hc < 0.88 ? ${G(':')} : ${G('o')};
      float on = step(hc, 0.42 + 0.5 * side * (0.5 + 0.5 * st));
      float head = 0.7 + 0.6 * step(0.8, fract(g.y * 0.125 + rmHash(vec2(ci, 9.0))));   // brighter heads on each falling run
      float a = wGlyph(gi, upright(fract(g), gx, gy), sqrt(length(gx) * length(gy))) * on;
      col += mix(uBone, uTeal, 0.18) * 2.1 * head * side * a;
      // spray where it lands
      float foot = smoothstep(6.0, 0.0, uShore.x - vUv.y);
      col += mix(uBone, uTeal, 0.3) * side * foot * 0.2;
    } else if (uKind > 0.5) {
      // ---- rivers (uv.x across 0-1, uv.y metres downstream)
      float ac = vUv.x * uWidth;
      float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
      vec2 cs = vec2(uCell, uCell * 1.3) * lod;                  // across, along the flow
      float ln = floor(ac / cs.x);
      float lm = 1.0 - abs((ln + 0.5) * cs.x / uWidth - 0.5) * 2.0;     // the lane's distance from the banks (1 mid-channel)
      float spd = uFlow * (0.5 + 0.75 * lm) * (0.8 + 0.4 * rmHash(vec2(ln, 3.1 + lod)));
      vec2 gc = vec2(ac / cs.x, vUv.y / cs.y);                    // smooth cell coordinate (derivatives, orientation)
      vec2 g = vec2(gc.x, gc.y - t * spd / cs.y + rmHash(vec2(ln, 7.7 + lod)) * 31.0);
      vec2 gx = dFdx(gc), gy = dFdy(gc);
      float gl = sqrt(length(gx) * length(gy));
      vec2 c = floor(g);
      float hc = rmHash(c + vec2(lod * 13.1, ln * 0.37));
      // threads of highlight, long along the current, drifting with it
      float hl = fbm(vec2(ac * 1.1 + 0.4 * sin(vUv.y * 0.21), (vUv.y - t * uFlow * 0.9) * 0.16));
      float band = smoothstep(0.42, 0.72, hl) * edge;
      // slow dark eddies between the threads, so the current has black in it
      float eddy = smoothstep(0.22, 0.5, fbm(vec2(ac * 0.8 + 7.0, (vUv.y - t * uFlow * 0.7) * 0.3)));
      // whitewater: piers, rocks and the weir break the current, churn trailing downstream
      float ww = 0.0;
      for (int k = 0; k < 12; k++) {
        vec2 d = vW.xz - uWW[k].xy;
        ww = max(ww, 1.0 - smoothstep(uWW[k].z * 0.5, uWW[k].z + 0.6, length(d)));
      }
      ww *= uWWOn * (0.75 + 0.25 * sin(t * 7.0 + vUv.y * 5.0));
      float core = lm * lm;
      float dens = (0.34 + 0.34 * core + 0.5 * band) * mix(0.4, 1.0, eddy) * edge + ww * 0.9;
      float on = step(hc, dens);
      // digits counting up as they travel (rivers counting to the sea); the banks
      // carry . : ~ and the odd rune rides the brightest threads
      float k = floor(fract(hc * 53.17) * 10.0);
      float gi = mod(floor(hc * 10.0) + floor(vUv.y / cs.y), 10.0);
      if (lm < 0.4) gi = k < 3.0 ? ${G('.')} : k < 5.0 ? ${G(':')} : k < 7.0 ? ${G('~')} : gi;
      if (band > 0.6 && fract(hc * 71.3) < 0.08) gi = uRune0 + floor(fract(hc * 31.1) * uRuneN);
      float wwOn = step(fract(hc * 37.3), ww);
      gi = wwOn > 0.5 ? (k < 4.0 ? ${G('o')} : k < 7.0 ? ${G('O')} : ${G('0')}) : gi;     // whitewater: o O 0
      float sc = 0.85 + 0.15 * fract(hc * 17.3);
      vec2 off = (vec2(fract(hc * 7.1), fract(hc * 3.3)) - 0.5) * (1.0 - sc);
      vec2 f = upright(fract(g), gx, gy);
      float a = jGlyph(gi, f, gl, sc, off) * on;
      vec2 hq = (f - 0.5 - off) * vec2(1.0, 0.8);
      float halo = on * exp(-dot(hq, hq) * 9.0);                   // a soft glow under each glyph, so the current reads as light
      float tw = 0.7 + 0.3 * sin(t * (2.0 + 3.0 * fract(hc * 11.0)) + hc * 40.0);
      vec3 ink = uTeal * (0.45 + 1.0 * core + 1.4 * band * band) * tw;
      if (fract(hc * 91.7) < 0.06) ink = mix(ink, mix(uBone, uTeal, 0.3) * (0.9 + 0.8 * band), 0.8);   // bone-white foam specks
      ink = mix(ink, uBone * 1.3 * (0.8 + 0.4 * ww), wwOn);
      col = uDeep * 0.6 + uTeal * (0.004 + 0.018 * core + 0.035 * band * band) + uBone * ww * 0.04;
      col += ink * (a + halo * 0.2);
      col *= mix(0.3, 1.0, edge);
      // koi holding in the current under the bridge, heads upstream
      if (uKoiOn > 0.5) {
        for (int i = 0; i < 4; i++) {
          float fi = float(i), s = rmHash(vec2(fi, 4.2));
          vec2 ctr = vec2(uWidth * (0.3 + 0.4 * s) + sin(t * 0.4 + fi * 2.0) * 0.35, uKoiAt + (fi - 1.5) * 2.2 + sin(t * 0.23 + fi) * 0.6);
          vec4 kc = koi(vec2(ac, vUv.y) - ctr, vec2(0.0, -1.0), 1.1 + 0.4 * s, s, gl * cs.x);
          col = mix(col, kc.rgb * kc.a, step(0.01, kc.a) * 0.92);
        }
      }
    } else {
      // ---- still water (world xz)
      vec2 cs = vec2(uCell, uCell * 1.3) * lod;
      vec2 gc = vW.xz / cs;
      vec2 g = gc + vec2(t * 0.05, t * 0.02) * uFlow / cs;
      vec2 gx = dFdx(gc), gy = dFdy(gc);
      float gl = sqrt(length(gx) * length(gy));
      vec2 cid = floor(g);
      float h = rmHash(cid + lod * 13.0), h2 = rmHash(cid * 1.7 + 4.1);
      float gi = mod(floor(h * 10.0) + floor(t * 0.6 + h2 * 10.0), 10.0);
      // slow swells light a few cells; the shallows and the moon's road light more
      float swell = rmNoise(vW.xz * 0.05 + vec2(t * 0.03, -t * 0.02)) * 0.7 + rmNoise(vW.xz * 0.18 - t * 0.06) * 0.3;
      vec3 V = normalize(vW - cameraPosition);
      vec3 R = reflect(V, vec3(0.0, 1.0, 0.0));
      float md = max(dot(R, normalize(uMoonDir)), 0.0);
      float moon = pow(md, 220.0) * 2.0 + pow(md, 18.0) * 0.35;
      float shallow = uShore.z > 0.0 ? smoothstep(0.78, 1.02, length((vW.xz - uShore.xy) / uShore.zw)) : 0.0;
      // whitewater where the falls land
      float fk = uFoam.z > 0.0 ? 1.0 - smoothstep(uFoam.z * 0.25, uFoam.z, length(vW.xz - uFoam.xy)) : 0.0;
      float p = swell * 0.42 + shallow * 0.35 + moon * 0.9 + uChurn * 0.3;
      float on = step(h2, 0.06 + p * p * 1.1 + fk * 0.8);
      if (h > 0.9) gi = uRune0 + floor(h2 * uRuneN);              // the odd rune at the glow peak
      float wwOn = step(fract(h2 * 37.3), fk);
      if (wwOn > 0.5) gi = h < 0.4 ? ${G('o')} : h < 0.75 ? ${G('O')} : ${G('0')};
      vec2 f = upright(fract(g), gx, gy);
      float a = on * jGlyph(gi, f, gl, 0.9, vec2(0.0));
      float halo = on * exp(-dot(f - 0.5, f - 0.5) * 9.0);
      vec3 ink = mix(uTeal, mix(uTeal, uBone, 0.4), smoothstep(0.3, 0.9, p)) * (0.6 + 1.6 * p) + vec3(0.6, 0.7, 0.8) * moon * 0.6;
      ink = mix(ink, uBone * (1.0 + 0.4 * fk), wwOn);
      col = uDeep * 0.5 + uTeal * 0.008 + ink * (a + halo * 0.1) + uBone * fk * 0.05;
      // koi circling in the plunge pool, glyphs upright toward each head
      if (uKoiOn > 0.5) {
        vec2 pl = vW.xz - uShore.xy;
        for (int i = 0; i < 5; i++) {
          float fi = float(i), s = rmHash(vec2(fi, 4.2));
          float dir = mod(fi, 2.0) < 0.5 ? 1.0 : -1.0;
          float an = t * (0.1 + 0.05 * s) * dir + fi * 1.7;
          float rr = 2.0 + 3.0 * s + 0.4 * sin(t * 0.21 + fi);
          vec2 ctr = vec2(cos(an), sin(an)) * rr;
          vec2 hd = normalize(vec2(-sin(an), cos(an)) * dir);
          vec4 kc = koi(pl - ctr, hd, 1.1 + 0.4 * s, s, gl * cs.x);
          col = mix(col, kc.rgb * kc.a, step(0.01, kc.a) * 0.92);
        }
      }
    }
    col *= uLight;
    gl_FragColor = vec4(rmFog(col, vDepth), 1.0);
  }`;
function waterMaterial({ kind, cell, flow, width = 1, churn = 0, shore = [0, 0, 0, 0], ww = null, foam = [0, 0, 0], koiAt = -1 }) {
  const WW = Array.from({ length: 12 }, (_, k) => (ww && ww[k] ? new THREE.Vector3(...ww[k]) : new THREE.Vector3(1e5, 1e5, 0)));
  return rawMaterial({
    uniforms: { uKind: { value: kind }, uCell: { value: cell }, uFlow: { value: flow }, uWidth: { value: width }, uChurn: { value: churn }, uShore: { value: new THREE.Vector4(...shore) },
      uTeal: { value: lin('teal') }, uDeep: { value: lin('tealDeep') }, uBone: { value: lin('bone') }, uRed: { value: lin('vermilion') },
      uRune0: { value: RUNE0 }, uRuneN: { value: RUNE_N }, uWW: { value: WW }, uWWOn: { value: ww ? 1 : 0 }, uFoam: { value: new THREE.Vector3(...foam) },
      uKoiOn: { value: koiAt >= 0 ? 1 : 0 }, uKoiAt: { value: koiAt } },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vW; varying float vDepth;
      void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: WATER_FRAG,
  });
}

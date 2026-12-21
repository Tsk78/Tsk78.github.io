// Terrain (plan §7.1-7.4): the height field from the map data in geo.js, the
// ground mesh (fine over the valley, coarse in the skirt), the Mere, the
// rivers and Silverstair Falls as glyph water, and the ground queries the
// rest of the world uses. Everything here is generated at boot from data, so
// tune the valley in geo.js.
import * as THREE from 'three';
import { WORLD, SKIRT, LAKE, ISLE, POOL, FALLS, RIVERS, HILLS, RIDGE, PATHS, segDist, lakeD, smooth, toWorld } from './geo.js';
import { rawMaterial, index as gIndex, RUNE0, RUNE_N } from './glyphs.js';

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
  return z;
}

// --- paths: flatten the ground across each path to its centre-line height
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
  // ragged edges: grass eats into the flagstones
  const rag = (vnoise(x * 0.9, y * 0.9) - 0.5) * 0.9;
  const a = 1 - smooth(half - 0.5 + rag, half + 0.4 + rag, pi.d);
  if (k <= 0) return { h: z0, a, kind: pi.p.kind };
  // the ground across the path pulled toward its centre-line height
  const along = centreHeight(pi.p, pi.i, pi.t);
  const zc = z0 * 0.35 + along * 0.65;
  return { h: z0 + (zc - z0) * k, a, kind: pi.p.kind };
}
export const planHeight = (x, y) => planSample(x, y).h;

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
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'ground'; mesh.receiveShadow = true;
    mesh.userData.ground = true;           // the glyph composite draws it (and strokes the paths)
    this.ground = mesh;
    return mesh;
  }

  // ---------------------------------------------------------------- water
  buildWater() {
    const grp = new THREE.Group(); grp.name = 'water';
    const W = WATER_GLSL;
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
      const m = new THREE.Mesh(geo, waterMaterial({ kind: 0, cell: 0.3, flow: 0.4, churn: 1 }));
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
      const m = new THREE.Mesh(geo, waterMaterial({ kind: 1, cell: 0.15, flow: r.flow, width: w * 2 }));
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
      const m = new THREE.Mesh(geo, waterMaterial({ kind: 2, cell: 0.32, flow: 9.0, width: FALLS.width }));
      m.material.side = THREE.DoubleSide;
      grp.add(m);
      this.fallsTop = new THREE.Vector3(FALLS.x, this.heightPlan(FALLS.x, lipY), -lipY);
    }
    grp.traverse((o) => { if (o.isMesh) { o.userData.raw = true; o.userData.water = false; o.receiveShadow = false; } });
    this.water = grp;
    void W;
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
      d *= 1 - this.sampleF(this.F.path, x, y) * 0.95;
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
    return { tex, x0: x0 - step / 2, y0: y0 - step / 2, w: nx * step, h: ny * step };   // texel centres
  }
}

// ------------------------------------------------------- glyph water shader
// kind 0: still water (the Mere, the pool): black, mirror-like, sparse teal
//         digits drifting, brighter in the shallows and on the moon's path
// kind 1: rivers: teal digits flowing downstream and counting up (plan §1.3)
// kind 2: the falls: white-blue digits racing down
const WATER_GLSL = 0;
function waterMaterial({ kind, cell, flow, width = 1, churn = 0, shore = [0, 0, 0, 0] }) {
  return rawMaterial({
    uniforms: { uKind: { value: kind }, uCell: { value: cell }, uFlow: { value: flow }, uWidth: { value: width }, uChurn: { value: churn }, uShore: { value: new THREE.Vector4(...shore) },
      uTeal: { value: new THREE.Color(0x2f8f8a) }, uGlow: { value: new THREE.Color(0x5fe0d0) }, uRune0: { value: RUNE0 }, uRuneN: { value: RUNE_N } },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vW; varying float vDepth;
      void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`
      uniform float uKind, uCell, uFlow, uWidth, uChurn, uRune0, uRuneN; uniform vec3 uTeal, uGlow; uniform vec4 uShore;
      varying vec2 vUv; varying vec3 vW; varying float vDepth;
      void main() {
        RM_MASK_CLEAR
        // cell grid: world xz for still water, (across, along) for flowing water
        vec2 q = uKind < 0.5 ? vW.xz * vec2(1.0, 1.0) : vec2(vUv.x * uWidth, vUv.y);
        // cells double in size with distance so a glyph stays about uCamPx wide
        // (geometric mean of the two screen directions: at grazing angles the
        // depth direction alone would blow the cells up into long smears)
        float mpp = sqrt(length(dFdx(vW)) * length(dFdy(vW)));
        float lod = exp2(clamp(ceil(log2(uCamPx * mpp / uCell)), 0.0, 4.0));
        vec2 cs = vec2(uCell, uCell * 1.45) * lod;
        float t = uTime;
        vec2 gq = q / cs;
        if (uKind > 0.5) gq.y -= t * uFlow / cs.y;      // flow downstream
        else gq += vec2(t * 0.05, t * 0.02) * uFlow / cs;
        vec2 cid = floor(gq), f = fract(gq);
        f.y = uKind > 0.5 ? 1.0 - f.y : f.y;            // upright to a viewer looking upstream
        if (uKind > 1.5) f.x = 1.0 - f.x;                // the falls face the valley (south)
        float h = rmHash(cid + lod * 13.0), h2 = rmHash(cid * 1.7 + 4.1);
        // which digit: counts up as the water travels (rivers counting to the sea)
        float along = uKind > 0.5 ? floor(vUv.y / cs.y) : 0.0;
        float gi = mod(floor(h * 10.0) + along + floor(t * (uKind > 1.5 ? 6.0 : 0.6) + h2 * 10.0), 10.0);
        float a = 0.0; vec3 col;
        if (uKind < 0.5) {
          // still water: most cells empty; slow swells light a few
          float swell = rmNoise(vW.xz * 0.05 + vec2(t * 0.03, -t * 0.02)) * 0.7 + rmNoise(vW.xz * 0.18 - t * 0.06) * 0.3;
          float shoreLight = 0.0;
          // the moon's road on the water: cells toward the moon's reflection
          vec3 V = normalize(vW - cameraPosition);
          vec3 R = reflect(V, vec3(0.0, 1.0, 0.0));
          float moon = pow(max(dot(R, normalize(uMoonDir)), 0.0), 220.0) * 2.0 + pow(max(dot(R, normalize(uMoonDir)), 0.0), 18.0) * 0.35;
          float shallow = uShore.z > 0.0 ? smoothstep(0.78, 1.02, length((vW.xz - uShore.xy) / uShore.zw)) : 0.0;
          float p = swell * 0.42 + shallow * 0.35 + moon * 0.9 + uChurn * 0.5;
          float on = step(h2, 0.06 + p * p * 1.3);
          if (h > 0.9) gi = uRune0 + floor(h2 * uRuneN);    // the odd rune at the glow peak
          a = on * glyphG(gi, f, gq);
          col = mix(uTeal, uGlow, smoothstep(0.3, 0.9, p)) * (0.6 + 1.8 * p) + vec3(0.6, 0.7, 0.8) * moon * 0.6;
          col = col * a + uTeal * 0.012;
        } else if (uKind < 1.5) {
          // river: dense, bright in the middle of the stream, darker at the banks
          float across = abs(vUv.x - 0.5) * 2.0;
          float lane = smoothstep(1.0, 0.55, across);
          float pulse = rmNoise(vec2(vUv.x * 3.0, vUv.y * 0.15 - t * uFlow * 0.15));
          float p = lane * (0.45 + 0.75 * pulse);
          float on = step(h2, 0.15 + p * 0.85);
          a = on * glyphG(gi, f, gq);
          col = mix(uTeal, uGlow, smoothstep(0.35, 1.0, p)) * (0.45 + 1.5 * p) * a + uTeal * 0.03 * lane;
        } else {
          // falls: white water racing down, the edges thinning out
          float across = abs(vUv.x - 0.5) * 2.0;
          float side = smoothstep(1.0, 0.65, across);
          float on = step(h2, 0.25 + 0.65 * side);
          a = on * glyphG(gi, f, gq);
          col = mix(uGlow, vec3(0.92, 0.97, 1.0), 0.55 + 0.4 * h) * (0.6 + 0.9 * side) * a + vec3(0.25, 0.4, 0.45) * 0.08 * side;
        }
        col *= uLight;
        gl_FragColor = vec4(rmFog(col, vDepth), 1.0);
      }`,
  });
}

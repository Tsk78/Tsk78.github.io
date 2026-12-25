// Fast "what does this ray hit first" for the camera (main.js clearAlong and
// friends). Same answer as THREE.Raycaster's nearest hit, without testing every
// triangle: each geometry gets a small box tree the first time a ray comes near
// it, shared by all its copies. For solid meshes that don't deform.
import * as THREE from 'three';

const LEAF = 6;
const trees = new WeakMap();
function treeOf(g) {
  const pos = g.attributes.position, ix = g.index, made = trees.get(g);
  if (made && made.pos === pos && made.v === pos.version) return made;
  const start = g.drawRange.start, all = ix ? ix.count : pos.count;
  const n = Math.floor((Math.min(all, start + g.drawRange.count) - start) / 3);
  const P = new Float64Array(n * 9), C = new Float64Array(n * 3), order = new Uint32Array(n);
  for (let t = 0; t < n; t++) {
    order[t] = t;
    for (let c = 0; c < 3; c++) {
      const i = start + t * 3 + c, v = ix ? ix.getX(i) : i, o = t * 9 + c * 3;
      P[o] = pos.getX(v); P[o + 1] = pos.getY(v); P[o + 2] = pos.getZ(v);
    }
    for (let a = 0; a < 3; a++) C[t * 3 + a] = (P[t * 9 + a] + P[t * 9 + 3 + a] + P[t * 9 + 6 + a]) / 3;
  }
  // nodes: box (6 numbers), then either [right child, 0] or [first triangle, count];
  // a node's left child is the next one
  const box = [], link = [];
  const build = (s, e) => {
    const id = link.length / 2; link.push(0, 0);
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], m = b.slice();
    for (let i = s; i < e; i++) {
      const t = order[i];
      for (let c = 0; c < 9; c++) { const a = c % 3, q = P[t * 9 + c]; if (q < b[a]) b[a] = q; if (q > b[a + 3]) b[a + 3] = q; }
      for (let a = 0; a < 3; a++) { const q = C[t * 3 + a]; if (q < m[a]) m[a] = q; if (q > m[a + 3]) m[a + 3] = q; }
    }
    box.push(...b);
    const w = [m[3] - m[0], m[4] - m[1], m[5] - m[2]], ax = w[0] > w[1] ? (w[0] > w[2] ? 0 : 2) : (w[1] > w[2] ? 1 : 2);
    if (e - s <= LEAF || !(w[ax] > 0)) { link[id * 2] = s; link[id * 2 + 1] = e - s; return; }
    const cut = m[ax] + w[ax] / 2;
    let i = s, j = e - 1;
    while (i <= j) { if (C[order[i] * 3 + ax] < cut) i++; else { const q = order[i]; order[i] = order[j]; order[j--] = q; } }
    if (i === s || i === e) i = (s + e) >> 1;
    build(s, i); link[id * 2] = link.length / 2; build(i, e);
  };
  if (n) build(0, n);
  const tri = new Float64Array(n * 9);
  for (let i = 0; i < n; i++) tri.set(P.subarray(order[i] * 9, order[i] * 9 + 9), i * 9);
  const T = { pos, v: pos.version, n, tri, box: new Float64Array(box), link: new Uint32Array(link) };
  trees.set(g, T);
  return T;
}

// nearest hit in the tree between near and best, for a ray in the geometry's
// own space (d is not normalised, so t stays in world metres). side: the
// material's, as THREE.Ray.intersectTriangle culls.
const stack = new Uint32Array(128);
function cast(T, ox, oy, oz, dx, dy, dz, near, best, side) {
  if (!T.n) return best;
  const { tri, box, link } = T, ix = 1 / (dx || 1e-30), iy = 1 / (dy || 1e-30), iz = 1 / (dz || 1e-30);
  let sp = 0; stack[sp++] = 0;
  while (sp) {
    const id = stack[--sp], b = id * 6;
    const x0 = (box[b] - ox) * ix, x1 = (box[b + 3] - ox) * ix, y0 = (box[b + 1] - oy) * iy, y1 = (box[b + 4] - oy) * iy, z0 = (box[b + 2] - oz) * iz, z1 = (box[b + 5] - oz) * iz;
    let lo = near, hi = best;
    const nx = x0 < x1 ? x0 : x1, fx = x0 < x1 ? x1 : x0, ny = y0 < y1 ? y0 : y1, fy = y0 < y1 ? y1 : y0, nz = z0 < z1 ? z0 : z1, fz = z0 < z1 ? z1 : z0;
    if (nx > lo) lo = nx; if (ny > lo) lo = ny; if (nz > lo) lo = nz;
    if (fx < hi) hi = fx; if (fy < hi) hi = fy; if (fz < hi) hi = fz;
    if (lo > hi + 1e-9 + Math.abs(hi) * 1e-12) continue;
    const cnt = link[id * 2 + 1];
    if (!cnt) { stack[sp++] = link[id * 2]; stack[sp++] = id + 1; continue; }
    for (let i = link[id * 2], e = i + cnt; i < e; i++) {
      const p = i * 9, ax = tri[p], ay = tri[p + 1], az = tri[p + 2];
      const ux = tri[p + 3] - ax, uy = tri[p + 4] - ay, uz = tri[p + 5] - az, vx = tri[p + 6] - ax, vy = tri[p + 7] - ay, vz = tri[p + 8] - az;
      const Nx = uy * vz - uz * vy, Ny = uz * vx - ux * vz, Nz = ux * vy - uy * vx;
      let D = dx * Nx + dy * Ny + dz * Nz, sg = 1;
      if (D === 0 || (D > 0 ? side === THREE.FrontSide : side === THREE.BackSide)) continue;
      if (D < 0) { sg = -1; D = -D; }
      const qx = ox - ax, qy = oy - ay, qz = oz - az;
      const u = sg * (dx * (qy * vz - qz * vy) + dy * (qz * vx - qx * vz) + dz * (qx * vy - qy * vx));
      if (u < 0) continue;
      const v = sg * (dx * (uy * qz - uz * qy) + dy * (uz * qx - ux * qz) + dz * (ux * qy - uy * qx));
      if (v < 0 || u + v > D) continue;
      const t = -sg * (qx * Nx + qy * Ny + qz * Nz) / D;
      if (t >= near && t < best) best = t;
    }
  }
  return best;
}

// where each copy of a mesh stands: its world sphere and inverse matrix, redone
// only when the mesh has moved
const places = new WeakMap(), _m = new THREE.Matrix4(), _s = new THREE.Sphere();
function placesOf(o) {
  const e = o.matrixWorld.elements, inst = o.isInstancedMesh, iv = inst ? o.instanceMatrix.version : 0, n = inst ? o.count : 1;
  let p = places.get(o);
  if (p && p.n === n && p.iv === iv && p.g === o.geometry) {
    let same = true;
    for (let i = 0; i < 16; i++) if (p.mw[i] !== e[i]) { same = false; break; }
    if (same) return p;
  }
  if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
  p = { n, iv, g: o.geometry, mw: e.slice(), inv: new Float64Array(n * 16), sph: new Float64Array(n * 4) };
  for (let i = 0; i < n; i++) {
    if (inst) { o.getMatrixAt(i, _m); _m.premultiply(o.matrixWorld); } else _m.copy(o.matrixWorld);
    _s.copy(o.geometry.boundingSphere).applyMatrix4(_m);
    p.sph.set([_s.center.x, _s.center.y, _s.center.z, _s.radius], i * 4);
    p.inv.set(_m.invert().elements, i * 16);
  }
  places.set(o, p);
  return p;
}

const _ray = new THREE.Raycaster();
// distance along the ray (dir normalised) to the first of objects it meets
// between near and far, or Infinity
export function firstHit(origin, dir, near, far, objects) {
  const ox = origin.x, oy = origin.y, oz = origin.z, dx = dir.x, dy = dir.y, dz = dir.z;
  let best = far, found = false;
  for (const o of objects) {
    if (Array.isArray(o.material) || o.morphTargetInfluences?.length) {   // rare: leave these to three
      _ray.set(origin, dir); _ray.near = near; _ray.far = best;
      const h = _ray.intersectObject(o, false)[0];
      if (h) { best = h.distance; found = true; }
      continue;
    }
    const p = placesOf(o), S = p.sph;
    for (let i = 0; i < p.n; i++) {
      const cx = S[i * 4] - ox, cy = S[i * 4 + 1] - oy, cz = S[i * 4 + 2] - oz, r = S[i * 4 + 3];
      const along = cx * dx + cy * dy + cz * dz;
      if (along < near - r || along > best + r || cx * cx + cy * cy + cz * cz - along * along > r * r * 1.000001) continue;
      const M = p.inv, k = i * 16;
      const lx = M[k] * ox + M[k + 4] * oy + M[k + 8] * oz + M[k + 12], ly = M[k + 1] * ox + M[k + 5] * oy + M[k + 9] * oz + M[k + 13], lz = M[k + 2] * ox + M[k + 6] * oy + M[k + 10] * oz + M[k + 14];
      const ux = M[k] * dx + M[k + 4] * dy + M[k + 8] * dz, uy = M[k + 1] * dx + M[k + 5] * dy + M[k + 9] * dz, uz = M[k + 2] * dx + M[k + 6] * dy + M[k + 10] * dz;
      const t = cast(treeOf(o.geometry), lx, ly, lz, ux, uy, uz, near, best, o.material.side);
      if (t < best) { best = t; found = true; }
    }
  }
  return found ? best : Infinity;
}
// build the trees ahead of time, a few milliseconds at a time
export function warm(objects) {
  const list = [...new Set(objects.filter((o) => !Array.isArray(o.material)).map((o) => o.geometry))];
  const idle = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 4 }), 30));
  const step = (d) => { do { const g = list.pop(); if (!g) return; treeOf(g); } while (d.timeRemaining() > 3); idle(step); };
  idle(step);
}

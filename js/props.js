import * as THREE from 'three';
import { liteUrl, materialsOf, upgrade } from './lite.js';

// Scanned real-world models (Poly Haven, CC0) in assets/real/. Each file holds
// a few variants (six rocks, four ferns...). They are split into pieces, each
// with its node's rotation and scale baked in, so they can be planted many
// times as instanced meshes.

const sets = new Map();
// big sets come first as stand-ins (same geometry, 256 px textures; js/lite.js)
// and get their full textures from upgradePieces(), after the first frame
const LITE = new Set(['modular_fort_01', 'large_castle_door']);
const lite = new Map();   // name -> { mats, done }
const UP = new THREE.Vector3(0, 1, 0);

// The GLBs are quantized (normalized integer attributes); baking a scale
// into those would clamp the positions, so expand them to floats first.
function toFloat(src) {
  const geo = src.clone();
  for (const [k, a] of Object.entries(geo.attributes)) {
    if (a.array instanceof Float32Array && !a.isInterleavedBufferAttribute) continue;
    const out = new Float32Array(a.count * a.itemSize);
    const get = [a.getX, a.getY, a.getZ, a.getW];
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = get[c].call(a, i);
    geo.setAttribute(k, new THREE.BufferAttribute(out, a.itemSize));
  }
  return geo;
}

// -> [{ name, parts: [{ geo, mat }], size: Vector3 }], one per top-level node
// (a node with several materials has several parts). Geometry is re-centred
// on its footprint (x/z centre, y = 0 at the base) unless raw is true.
export async function loadPieces(loader, name, { raw = false, whole = false } = {}) {
  const key = name + (raw ? ':raw' : '') + (whole ? ':whole' : '');
  if (!sets.has(key)) {
    const url = `assets/real/${name}.glb`;
    sets.set(key, loader.loadAsync(LITE.has(name) ? liteUrl(url) : url).then((g) => {
      if (LITE.has(name) && !lite.has(name)) lite.set(name, { url, mats: materialsOf(g.scene), done: null });
      const out = [];
      g.scene.updateMatrixWorld(true);
      for (const node of whole ? [g.scene] : g.scene.children) {
        const origin = node.getWorldPosition(new THREE.Vector3());
        const parts = [], box = new THREE.Box3();
        node.traverse((o) => {
          if (!o.isMesh) return;
          const geo = toFloat(o.geometry);
          const wp = o.getWorldPosition(new THREE.Vector3()).sub(origin);
          geo.applyMatrix4(new THREE.Matrix4().compose(wp, o.getWorldQuaternion(new THREE.Quaternion()), o.getWorldScale(new THREE.Vector3())));
          geo.computeBoundingBox(); box.union(geo.boundingBox);
          const mat = o.material;
          if (mat.alphaTest > 0 || mat.transparent) { mat.transparent = false; mat.alphaTest = Math.max(mat.alphaTest, 0.45); mat.side = THREE.DoubleSide; }
          parts.push({ geo, mat });
        });
        if (!parts.length) continue;
        if (!raw) {
          const c = box.getCenter(new THREE.Vector3());
          for (const p of parts) p.geo.translate(-c.x, -box.min.y, -c.z);
          box.translate(new THREE.Vector3(-c.x, -box.min.y, -c.z));
        }
        for (const p of parts) { p.geo.computeBoundingBox(); p.geo.computeBoundingSphere(); }
        out.push({ name: node.name, parts, size: box.getSize(new THREE.Vector3()), box });
      }
      return out;
    }));
  }
  return sets.get(key);
}

// swaps the full textures into every stand-in set loaded so far
export function upgradePieces(loader) {
  return Promise.all([...lite.values()].map((l) => (l.done = l.done || upgrade(loader, null, l.url, l.mats).catch((e) => console.warn('stand-in', l.url, e)))));
}

// a plain (non-instanced) copy of a piece
export function pieceMesh(piece) {
  const g = new THREE.Group();
  for (const p of piece.parts) { const m = new THREE.Mesh(p.geo, p.mat); m.castShadow = m.receiveShadow = true; g.add(m); }
  return g;
}

// spots: [{ x, y, z, s (uniform scale), sy, rot, piece (index, optional) }]
export function plantPieces(scene, pieces, spots, rand = Math.random, { shadow = true } = {}) {
  const groups = pieces.map(() => []);
  for (const s of spots) groups[s.piece ?? Math.floor(rand() * pieces.length)].push(s);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const meshes = [];
  groups.forEach((g, i) => {
    if (!g.length) return;
    const mats = g.map((s) => { q.setFromAxisAngle(UP, s.rot ?? rand() * 6.28); const k = s.s ?? 1; sc.set(k, k * (s.sy ?? 1), k); return m4.compose(p.set(s.x, s.y, s.z), q, sc).clone(); });
    for (const part of pieces[i].parts) {
      const im = new THREE.InstancedMesh(part.geo, part.mat, g.length);
      mats.forEach((m, j) => im.setMatrixAt(j, m));
      im.castShadow = shadow; im.receiveShadow = true;
      im.computeBoundingSphere();
      scene.add(im); meshes.push(im);
    }
  });
  return meshes;
}

// One wall segment of the fort kit from (x0, z0) to (x1, z1). The kit's wall
// pieces run along their local +z from a corner origin, with their thickness
// along +x; the piece is stretched slightly to fit the span exactly.
export function wallSegment(piece, x0, z0, x1, z1, y, scale, yScale = 1) {
  const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
  const m = pieceMesh(piece);
  m.scale.set(scale, scale * yScale, L / piece.size.z);
  m.position.set(-(piece.box.min.x + piece.size.x / 2) * scale, 0, -piece.box.min.z * L / piece.size.z);
  const g = new THREE.Group();
  g.add(m);
  g.rotation.y = Math.atan2(dx, dz);
  g.position.set(x0, y, z0);
  return g;
}

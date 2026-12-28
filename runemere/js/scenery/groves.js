// Idea 4, ecology (clumped distribution and the woodland edge): trees grow in
// groves, not as an even scatter. Grove centres follow a slow noise field,
// so woods and clearings alternate; the fells and steeper slopes carry more
// of them, the valley floor fewer, and each grove thins at its margin into
// smaller saplings (the ecotone) before the meadow. Conifers hold the high
// ground, broadleaf crowns the low wet ground by the water.
//
// Idea 5, painting (repoussoir): at each stop one or two large dark trees
// stand near the edge of the frame, ahead of the reader and to the side, so
// the landmark is seen past a near, dark shape and the eye is pushed inward.
//
// Both kinds are two InstancedMeshes in total (conifer, broadleaf), printed
// with the world's surface glyphs: 2 draw calls each (colour and mask pass),
// no shadow casting.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lin, mixed } from '../../../js/palette.js';
import { rng, fbm } from './place.js';
import { dayLift } from '../landmarks.js';

// stand points and the landmark each one faces (plan), as runemere/js/main.js STAND
const STOPS = { A: [64, 51], B: [124, 174], C: [178, 252], D: [320, 280], E: [400, 222], F: [412, 118] };

function part(geo, color, jitter = 0, seed = 1) {
  const g = geo.toNonIndexed();
  const p = g.attributes.position, r = rng(seed);
  if (jitter) {
    // move shared corners together (keyed by rounded position), so faces stay closed
    const off = new Map();
    for (let i = 0; i < p.count; i++) {
      const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      if (!off.has(k)) off.set(k, [(r() - 0.5) * jitter, (r() - 0.5) * jitter * 0.6, (r() - 0.5) * jitter]);
      const o = off.get(k); p.setXYZ(i, p.getX(i) + o[0], p.getY(i) + o[1], p.getZ(i) + o[2]);
    }
  }
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { c[i * 3] = color.r; c[i * 3 + 1] = color.g; c[i * 3 + 2] = color.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.deleteAttribute('uv');
  return g;
}

function conifer() {
  const bark = mixed('soil', 'ash', 0.2), leaf = mixed('moss', 'ink', 0.15), leaf2 = mixed('moss', 'bone', 0.12);
  const parts = [part(new THREE.CylinderGeometry(0.1, 0.2, 1.8, 5, 1, true).translate(0, 0.9, 0), bark)];
  [[1.7, 2.6, 1.1], [1.3, 2.3, 2.5], [0.9, 2.0, 3.8], [0.5, 1.4, 5.0]].forEach(([r, h, y], i) =>
    parts.push(part(new THREE.ConeGeometry(r, h, 7, 1, true).translate(0, y + h / 2, 0), i % 2 ? leaf2 : leaf, 0.22, 7 + i)));
  const g = mergeGeometries(parts); g.computeVertexNormals();
  return g;
}
function broadleaf() {
  const bark = mixed('soil', 'ash', 0.2), a = mixed('moss', 'ink', 0.1), b = mixed('moss', 'bone', 0.15);
  const g = mergeGeometries([
    part(new THREE.CylinderGeometry(0.14, 0.26, 2.4, 5, 1, true).translate(0, 1.2, 0), bark),
    part(new THREE.IcosahedronGeometry(1.7, 0).scale(1, 0.8, 1).translate(0, 3.3, 0), a, 0.5, 3),
    part(new THREE.IcosahedronGeometry(1.2, 0).translate(0.9, 3.9, 0.4), b, 0.4, 5),
    part(new THREE.IcosahedronGeometry(1.1, 0).translate(-0.8, 3.6, -0.6), a, 0.4, 9),
  ]);
  g.computeVertexNormals();
  return g;
}

export function makeGroves({ placer, landmarks, glyphs, mobile, avoid = [] }) {
  // keep clear of the cherry rows (scenery/cherries.js)
  const taken = new Set(avoid.map(([x, y]) => `${Math.round(x / 6)},${Math.round(y / 6)}`));
  const clear = (x, y) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (taken.has(`${Math.round(x / 6) + i},${Math.round(y / 6) + j}`)) return false; return true; };
  const r = rng(4242);
  const MAX = mobile ? 650 : 1700;
  const trees = { c: [], b: [] };   // [x, y, scale, tint]
  const add = (kind, x, y, s, tint) => trees[kind].push([x, y, s, tint]);
  // grove centres over the valley and the fells round it
  for (let k = 0; k < 9000 && trees.c.length + trees.b.length < MAX; k++) {
    const x = -110 + r() * 700, y = -110 + r() * 580;
    const out = Math.hypot(Math.max(0, -x, x - 480), Math.max(0, -y, y - 360));
    if (out > 115) continue;
    const n = fbm(x / 55 + 3, y / 55 - 8);
    const h = placer.height(x, y), sl = placer.slope(x, y);
    // woods on the fells and the slopes; the open floor keeps its meadows
    let w = (n - 0.48) * 3.2;
    w *= out > 0 ? 1.4 - out / 160 : 0.45 + Math.min(1, sl * 4) * 0.8 + Math.min(1, Math.max(0, h - 8) / 20) * 0.6;
    if (r() > w) continue;
    const kindAt = (hx, hy) => (placer.height(hx, hy) < 7 && placer.nearWater(hx, hy, 9) ? 'b' : placer.height(hx, hy) < 10 && r() < 0.35 ? 'b' : 'c');
    const count = 4 + Math.floor(r() * 12), spread = 5 + r() * 10;
    for (let i = 0; i < count; i++) {
      const a = r() * 6.283, d = spread * Math.sqrt(-2 * Math.log(1 - r() * 0.95)) * 0.6;
      const tx = x + Math.cos(a) * d, ty = y + Math.sin(a) * d;
      if (!placer.ok(tx, ty, { path: 3.5, tall: true, slope: 0.62, landmark: 4 }) || !clear(tx, ty)) continue;
      // the margin: smaller trees toward the grove's edge
      const edge = Math.min(1, d / spread);
      const s = (1.15 - edge * 0.55) * (0.75 + r() * 0.5);
      add(kindAt(tx, ty), tx, ty, s, r());
    }
  }
  // repoussoir: big near trees framing each stop
  const framing = [];
  // (not at the arch, stop A: the cherry rows frame it, and a big dark cone
  // there stood at the right of the opening view like a hole in the frame)
  for (const [id, [sx, sy]] of Object.entries(STOPS)) {
    if (id === 'A') continue;
    const slot = landmarks && landmarks.get(id);
    if (!slot) continue;
    const lx = slot.plan ? slot.plan.x : slot.position.x, ly = slot.plan ? slot.plan.y : -slot.position.z;
    let dx = lx - sx, dy = ly - sy; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
    for (const side of [-1, 1]) {
      let done = false;
      for (const fwd of [6, 2, 10, -2, 14]) {
        for (const lat of [10, 13, 8, 16]) {
          const x = sx + dx * fwd - dy * lat * side, y = sy + dy * fwd + dx * lat * side;
          if (!placer.ok(x, y, { path: 2.5, tall: false, slope: 0.5, landmark: 2 })) continue;
          add(placer.height(x, y) < 7 ? 'b' : 'c', x, y, 1.15 + r() * 0.2, 0.05);
          framing.push({ id, x, y }); done = true; break;
        }
        if (done) break;
      }
    }
  }
  const dark = lin('ink'), out = [];
  const build = (geo, list, name) => {
    if (!list.length) return;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, flatShading: true });
    mat.name = name;
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    const q = new THREE.Quaternion(), e = new THREE.Euler(), M = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
    list.forEach(([x, y, s, tint], i) => {
      e.set((r() - 0.5) * 0.06, r() * 6.283, (r() - 0.5) * 0.06); q.setFromEuler(e);
      P.set(x, placer.height(x, y) - 0.2 * s, -y); S.set(s, s * (0.9 + r() * 0.25), s);
      m.setMatrixAt(i, M.compose(P, q, S));
      // repoussoir trees (tint ~0) a little darker; the rest vary a little
      // (at 0.5 toward ink they went near black and printed few glyphs)
      C.setRGB(1, 1, 1).lerp(dark, tint < 0.1 ? 0.2 : tint * 0.25); m.setColorAt(i, C);
    });
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    m.name = name; m.receiveShadow = true; m.castShadow = false;
    m.userData.scenery = true;
    dayLift(m, 0.45);   // by day a little of their own green as light, so shaded crowns still print glyphs
    glyphs(m, { cell: 0.11, density: 0.85 });
    out.push(m);
  };
  build(conifer(), trees.c, 'groves-conifer');
  build(broadleaf(), trees.b, 'groves-broadleaf');
  return { meshes: out, count: trees.c.length + trees.b.length, framing };
}

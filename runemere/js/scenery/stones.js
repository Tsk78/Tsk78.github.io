// Idea 6, Japanese garden design (ishigumi, stone setting in odd numbers):
// boulders come in groups of three or five, one main stone, a second at
// about 0.6 of its size and a third at about 0.35, set in an uneven
// triangle and sunk a third into the ground so they look as if they grew
// there. Groups sit in the meadows, at the shore and on the hill shoulders,
// and give the open ground a scale the eye can measure distance by.
// One InstancedMesh of a single rough rock; each stone gets its own uneven
// scale on three axes, a turn and a slight tilt, so no two read alike.
// Printed with stone glyphs: 2 draw calls (colour and mask pass).
import * as THREE from 'three';
import { mixed } from '../../../js/palette.js';
import { rng } from './place.js';

function rock(seed, sx, sy, sz, detail = 1) {
  const r = rng(seed);
  const g = new THREE.IcosahedronGeometry(1, detail).toNonIndexed();
  const p = g.attributes.position, off = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!off.has(k)) off.set(k, 0.78 + r() * 0.4);
    const f = off.get(k);
    // flatten the base and square the shoulders a little
    let y = p.getY(i) * f; if (y < -0.2) y = -0.2 + (y + 0.2) * 0.3;
    p.setXYZ(i, p.getX(i) * f * sx, y * sy, p.getZ(i) * f * sz);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

export function makeStones({ placer, glyphs, mobile }) {
  const geo = rock(11, 1, 1, 1, 0);   // 20 faces: flat-shaded facets read well under glyphs, at a quarter of the triangles
  const r = rng(777);
  const GROUPS = mobile ? 55 : 140;
  const list = [];   // [x, y, size, [sx, sy, sz], yaw]
  let groups = 0;
  for (let k = 0; k < 6000 && groups < GROUPS; k++) {
    const x = -30 + r() * 540, y = -30 + r() * 420;
    if (!placer.ok(x, y, { path: 2.2, slope: 0.4, landmark: 3 })) continue;
    // meadows and shoulders; denser near the shore of the Mere and on rises
    const shore = placer.nearWater(x, y, 6) ? 1 : 0;
    if (r() > 0.25 + shore * 0.5 + placer.slope(x, y) * 1.5) continue;
    const n = r() < 0.7 ? 3 : 5;
    const main = 0.9 + r() * 1.3;
    const yaw0 = r() * 6.283;
    const ring = [[0, 0, 1], [1.25, 0.4, 0.6], [0.7, 2.1, 0.35], [2.2, -1.2, 0.3], [-1.3, 1.6, 0.22]];
    let placed = 0;
    for (let i = 0; i < n; i++) {
      const [d, a, s] = ring[i];
      const sx = x + Math.cos(yaw0 + a) * d * main * 1.4, sy = y + Math.sin(yaw0 + a) * d * main * 1.4;
      if (i && !placer.ok(sx, sy, { path: 2, slope: 0.5, landmark: 3 })) continue;
      list.push([sx, sy, main * s, [0.8 + r() * 0.6, 0.5 + r() * 0.5, 0.7 + r() * 0.5], r() * 6.283]); placed++;
    }
    if (placed) groups++;
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: false, color: mixed('ash', 'haze', 0.55).multiplyScalar(0.55), roughness: 1, metalness: 0, flatShading: true });
  mat.name = 'stones';
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
  list.forEach(([x, y, s, k, yaw], i) => {
    q.setFromEuler(e.set((r() - 0.5) * 0.3, yaw, (r() - 0.5) * 0.3));
    S.set(s * k[0], s * k[1], s * k[2]);
    P.set(x, placer.height(x, y) - S.y * 0.3, -y);
    m.setMatrixAt(i, M.compose(P, q, S));
  });
  m.instanceMatrix.needsUpdate = true;
  m.computeBoundingSphere();
  m.name = 'stones'; m.receiveShadow = true; m.userData.scenery = true;
  glyphs(m, { cell: 0.09, density: 0.7 });
  return { meshes: [m], count: list.length, groups };
}

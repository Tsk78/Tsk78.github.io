import * as THREE from 'three';
import { Tree } from '../vendor/ez-tree/index.js';
import { SHARED } from './world.js';   // circular, but only read at run time

// Real-looking trees grown by ez-tree (procedural branches with bark texture
// and alpha-cut leaf cards). A few variants are grown once, then planted many
// times as instanced meshes so a whole forest costs a handful of draw calls.

const UP = new THREE.Vector3(0, 1, 0);

const texLoader = new THREE.TextureLoader();
function grow(preset, seed, height, leafUrl) {
  const t = new Tree();
  t.loadPreset(preset);
  t.options.seed = seed;
  if (leafUrl) { t.options.leaves.count = Math.round(t.options.leaves.count * 2); t.options.leaves.size *= 1.35; }   // blossom: a fuller crown
  t.generate();
  const bg = t.branchesMesh.geometry, lg = t.leavesMesh.geometry;
  bg.computeBoundingBox();
  const h = bg.boundingBox.max.y - bg.boundingBox.min.y;
  const s = height / h;
  bg.scale(s, s, s); lg.scale(s, s, s);
  // light leaf cards as one soft canopy: normals point out from the crown
  // centre (with a lift), not along each card, so the crown shades as a volume
  lg.computeBoundingBox();
  const c = new THREE.Vector3(); lg.boundingBox.getCenter(c);
  const p = lg.attributes.position, n = lg.attributes.normal;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i) - c.x, (p.getY(i) - c.y) * 0.7, p.getZ(i) - c.z).normalize().addScaledVector(UP, 0.6).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  n.needsUpdate = true;
  const bm = t.branchesMesh.material, lm = t.leavesMesh.material;
  const bark = new THREE.MeshStandardMaterial({ map: bm.map, normalMap: bm.normalMap, color: 0xb8aea4, roughness: 0.95 });
  let map = lm.map, tint = new THREE.Color(t.options.leaves.tint).multiplyScalar(0.8);
  if (leafUrl) { map = texLoader.load(leafUrl); map.colorSpace = THREE.SRGBColorSpace; tint = new THREE.Color(0.9, 0.9, 0.9); }
  const leaves = new THREE.MeshStandardMaterial({
    map, color: tint, side: THREE.DoubleSide,
    alphaTest: Math.max(0.4, t.options.leaves.alphaTest), roughness: 0.75,
  });
  // a gentle sway at the tips
  leaves.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = SHARED.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
      #else
        float ph = 0.0;
      #endif
      float sw = transformed.y * 0.012;
      transformed.x += sin(uTime * 1.4 + ph + transformed.y * 0.5) * sw;
      transformed.z += cos(uTime * 1.1 + ph * 1.3 + transformed.x) * sw * 0.7;`);
  };
  leaves.customProgramCacheKey = () => 'eztree-leaves';
  // look v3 prints glyphs on them (foliageGlyphs): contour hatching on the bark,
  // strokes laid in each leaf card's UVs
  bark.userData.fgKind = 'bark'; leaves.userData.fgKind = 'leaf'; leaves.userData.fgCard = true;
  t.branchesMesh.material.dispose(); t.leavesMesh.material.dispose();
  return { bg, lg, bark, leaves };
}

// spots: [{ x, y, z, h (height in m), rot }]; variants: [[preset, seed, refHeight]]
export function plantForest(scene, variants, spots, rand = Math.random) {
  const kinds = variants.map(([preset, seed, h, leafUrl]) => ({ ...grow(preset, seed, h, leafUrl), h, spots: [] }));
  for (const s of spots) kinds[Math.floor(rand() * kinds.length) % kinds.length].spots.push(s);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  const meshes = [];
  for (const k of kinds) {
    if (!k.spots.length) continue;
    const b = new THREE.InstancedMesh(k.bg, k.bark, k.spots.length);
    const l = new THREE.InstancedMesh(k.lg, k.leaves, k.spots.length);
    k.spots.forEach((s, i) => {
      q.setFromAxisAngle(UP, s.rot ?? rand() * 6.28);
      const f = s.h / k.h; sc.set(f, f, f);
      m4.compose(pos.set(s.x, s.y, s.z), q, sc);
      b.setMatrixAt(i, m4); l.setMatrixAt(i, m4);
    });
    for (const m of [b, l]) { m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m); meshes.push(m); }
  }
  return meshes;
}

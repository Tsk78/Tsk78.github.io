// Cherry rows (docs/plans/runemere-dusk-look): rows of cherry trees frame the
// paths on both sides, from the arrival on, with a band of red and orange
// autumn shrubs behind them and petals in the air round the reader.
//
// Trunks are dark and print the world's surface glyphs. The crowns are soft
// pixels, not glyph blocks: each is a few hundred small blossom cards (a
// noise-cut cluster of flowers on each) lit as one volume (normals from the
// clump centre), pink in the light and magenta in shade by day and dusk,
// violet and blue under the moon (sky.js look). One card in eight carries a
// bright glyph (* + o c) that sparkles and blooms. Crowns and shrubs keep their
// own colours through the glyph composite (mask "clear").
//
// Draw calls: three tree variants x (trunk, crown) + shrubs + petals, each in
// the colour and mask passes; no shadow casting.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mixed } from '../../../js/palette.js';
import { PATHS } from '../geo.js';
import { rawMaterial, index as gIndex } from '../glyphs.js';
import { rng } from './place.js';

const UP = new THREE.Vector3(0, 1, 0);

// a trunk that splits into limbs; returns the geometry and the clump spheres at the limb ends
function trunk(r, seed) {
  const bark = mixed('soil', 'ink', 0.3);
  const parts = [], clumps = [];
  const lean = (r() - 0.5) * 0.25;
  const h0 = 1.5 + r() * 0.5;
  const base = new THREE.CylinderGeometry(0.16, 0.26, h0, 6, 1, true);
  base.translate(0, h0 / 2, 0); base.rotateZ(lean);
  parts.push(base);
  const top = new THREE.Vector3(-Math.sin(lean) * h0, Math.cos(lean) * h0, 0);
  const n = 3 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.8, tilt = 0.5 + r() * 0.45, len = 1.9 + r() * 1.2;
    const dir = new THREE.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt));
    const g = new THREE.CylinderGeometry(0.06, 0.13, len, 5, 1, true);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir));
    g.translate(top.x, top.y, top.z);
    parts.push(g);
    const end = top.clone().addScaledVector(dir, len);
    clumps.push({ c: end.clone().add(new THREE.Vector3(0, 0.35, 0)), r: 1.35 + r() * 0.5 });
    clumps.push({ c: top.clone().addScaledVector(dir, len * 0.55).add(new THREE.Vector3(0, 0.6, 0)), r: 1.0 + r() * 0.4 });
  }
  clumps.push({ c: top.clone().add(new THREE.Vector3(0, 2.4, 0)), r: 1.5 });
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  const c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < c.length; i += 3) { c[i] = bark.r; c[i + 1] = bark.g; c[i + 2] = bark.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return { geo: g, clumps };
}

// blossom cards round clump spheres: position, a crown normal, uv, a per-card seed
function cards(clumps, per, size, r, flat = 1) {
  const pos = [], nor = [], uv = [], seed = [];
  const centre = new THREE.Vector3();
  clumps.forEach((k) => centre.add(k.c)); centre.divideScalar(clumps.length);
  const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), n = new THREE.Vector3();
  const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  for (const k of clumps) {
    for (let i = 0; i < per; i++) {
      // biased toward the clump's surface, so the crown reads as a volume
      const d = new THREE.Vector3(r() * 2 - 1, (r() * 2 - 1) * flat, r() * 2 - 1).normalize();
      const p = k.c.clone().addScaledVector(d, k.r * (0.55 + 0.45 * Math.sqrt(r())));
      n.copy(p).sub(centre).multiply(new THREE.Vector3(1, 0.7, 1)).normalize().addScaledVector(d, 0.6).addScaledVector(UP, 0.35).normalize();
      e.set(r() * 6.28, r() * 6.28, r() * 6.28); q.setFromEuler(e);
      const s = size * (0.7 + r() * 0.6), sd = r();
      const vs = corners.map(([a, b]) => v.set(a * s, b * s, 0).applyQuaternion(q).add(p).toArray());
      for (const j of [0, 1, 2, 0, 2, 3]) {
        pos.push(...vs[j]); nor.push(n.x, n.y, n.z); uv.push(corners[j][0] + 0.5, corners[j][1] + 0.5); seed.push(sd);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
  return g;
}

// the crown (and shrub) material: noise-cut blossom cards, soft pixels with a glyph sparkle
function bloomMaterial(look, { lit, shade, sparkle = 0.08, kind = 0 }) {
  return rawMaterial({
    uniforms: { uLit: lit, uShade: shade, uKeyDir: look.uKeyDir, uKeyCol: look.uKeyCol, uNightK: look.night, uSpark: { value: sparkle }, uKind: { value: kind },
      uSparkG: { value: [gIndex('*'), gIndex('+'), gIndex('o'), gIndex('c'), gIndex('·'), gIndex('✠')] } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      uniform float uTime; attribute float aSeed; varying vec2 vUv; varying vec3 vN; varying float vSeed, vDepth, vTint; varying vec3 vWP;
      void main() {
        vUv = uv; vSeed = aSeed;
        vec4 w = instanceMatrix * vec4(position, 1.0);
        float ph = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.17;
        w.x += sin(uTime * 1.2 + ph + position.y) * 0.03 * position.y;
        w = modelMatrix * w;
        vWP = w.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vTint = fract(sin(ph * 12.9898) * 43758.5453);
        vec4 mv = viewMatrix * w; vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uLit, uShade, uKeyDir, uKeyCol; uniform float uNightK, uSpark, uKind; uniform float uSparkG[6];
      varying vec2 vUv; varying vec3 vN; varying float vSeed, vDepth, vTint; varying vec3 vWP;
      void main() {
        // a cluster of small flowers: noise cut inside a soft disc
        vec2 p = vUv - 0.5;
        float n = rmNoise(vUv * 6.0 + vSeed * 37.0) * 0.55 + rmNoise(vUv * 14.0 - vSeed * 21.0) * 0.3 + rmNoise(vUv * 30.0 + vSeed * 5.0) * 0.15;
        float a = n - length(p) * 1.3;
        if (a < 0.02 || vDepth < 1.2) discard;
        RM_MASK_CLEAR
        vec3 N = normalize(vN) * (gl_FrontFacing ? 1.0 : 1.0);
        float l = clamp(dot(N, normalize(uKeyDir)) * 0.6 + 0.45, 0.0, 1.0);
        float rim = pow(1.0 - abs(dot(N, normalize(cameraPosition - vWP))), 2.0);
        vec3 lit = uLit * (0.85 + 0.3 * vTint);
        vec3 c = mix(uShade * 0.45, lit, l);
        // flower centres paler, gaps between petals deeper
        c = mix(c, mix(lit, vec3(1.0, 0.92, 0.96), 0.35), smoothstep(0.32, 0.5, a) * 0.5 * l);
        c *= 0.8 + 0.25 * n;
        c += uKeyCol * rim * l * 0.25;
        // a glyph sparkle on a few cards: pale, bright enough to bloom
        if (vSeed < uSpark) {
          float gi = uSparkG[int(floor(fract(vSeed * 91.7) * 5.99))];
          float gl = glyph(gi, vec2(vUv.x, 1.0 - vUv.y));
          c = mix(c, mix(lit, vec3(1.0), 0.45) * (0.75 + 0.35 * sin(uTime * 2.0 + vSeed * 60.0)), gl * smoothstep(7.0, 14.0, vDepth));   // (not on the near crowns, where a card's glyph would be huge)
        }
        gl_FragColor = vec4(rmFog(c * uLight, vDepth), 1.0);
      }`,
  });
}

export function makeCherries({ placer, glyphs, mobile, look }) {
  const r = rng(7171);
  const spots = [], shrubs = [];
  const near = new Map();   // a 4 m grid of what's planted, for spacing (and the groves)
  const key = (x, y) => `${Math.round(x / 4)},${Math.round(y / 4)}`;
  const free = (x, y, d) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of near.get(`${Math.round(x / 4) + i},${Math.round(y / 4) + j}`) || []) if (Math.hypot(q[0] - x, q[1] - y) < d) return false;
    return true;
  };
  const mark = (x, y) => { const k = key(x, y); if (!near.has(k)) near.set(k, []); near.get(k).push([x, y]); };
  const step = mobile ? 9 : 6.5;
  for (const [name, P] of Object.entries(PATHS)) {
    if (name === 'row' || name === 'jetty') continue;
    for (let i = 1; i < P.pts.length; i++) {
      const [x0, y0] = P.pts[i - 1], [x1, y1] = P.pts[i];
      const L = Math.hypot(x1 - x0, y1 - y0), tx = (x1 - x0) / L, ty = (y1 - y0) / L;
      for (let s = r() * step; s < L; s += step * (0.8 + r() * 0.4)) {
        for (const side of [-1, 1]) {
          for (const [lat0, kind] of [[P.w / 2 + 3.4, 'tree'], [P.w / 2 + 8.8, 'tree2'], [P.w / 2 + 13.5, 'shrub']]) {
            if (kind === 'tree2' && r() < (mobile ? 0.75 : 0.45)) continue;
            const lat = lat0 + r() * 2.2, al = (r() - 0.5) * step * 0.5;
            const x = x0 + tx * (s + al) - ty * lat * side, y = y0 + ty * (s + al) + tx * lat * side;
            if (kind === 'shrub') {
              if (!placer.ok(x, y, { path: 1.5, slope: 0.5, landmark: 1 })) continue;
              shrubs.push([x, y, 0.8 + r() * 0.6, r()]);
              if (!mobile && r() < 0.7) { const x2 = x + tx * 2.2, y2 = y + ty * 2.2; if (placer.ok(x2, y2, { path: 1.5, slope: 0.5, landmark: 1 })) shrubs.push([x2, y2, 0.7 + r() * 0.5, r()]); }
              continue;
            }
            if (!placer.ok(x, y, { path: 2.4, slope: 0.45, landmark: 3 }) || !free(x, y, 4.6)) continue;
            spots.push([x, y, 0.85 + r() * 0.35, r()]); mark(x, y);
          }
        }
      }
    }
  }
  const out = [];
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Cc = new THREE.Color();
  const variants = (mobile ? [1, 2] : [1, 2, 3]).map((s) => { const rr = rng(100 + s * 17); const t = trunk(rr, s); return { ...t, crown: cards(t.clumps, mobile ? 26 : 56, mobile ? 0.92 : 0.8, rr) }; });
  const crownMat = bloomMaterial(look, { lit: look.bl, shade: look.bs });
  const barkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  barkMat.name = 'cherry-bark';
  variants.forEach((v, vi) => {
    const list = spots.filter((_, i) => i % variants.length === vi);
    if (!list.length) return;
    const tm = new THREE.InstancedMesh(v.geo, barkMat, list.length);
    const cm = new THREE.InstancedMesh(v.crown, crownMat, list.length);
    list.forEach(([x, y, s], i) => {
      q.setFromAxisAngle(UP, r() * 6.283);
      P.set(x, placer.height(x, y) - 0.15, -y); S.set(s, s * (0.9 + r() * 0.2), s);
      M.compose(P, q, S); tm.setMatrixAt(i, M); cm.setMatrixAt(i, M);
    });
    for (const m of [tm, cm]) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.castShadow = false; m.userData.scenery = true; }
    tm.receiveShadow = true; tm.name = 'cherry-trunks-' + vi; cm.name = 'cherry-crowns-' + vi;
    cm.userData.raw = true;
    glyphs(tm, { cell: 0.06, density: 0.8 });
    out.push(tm, cm);
  });
  // the autumn shrub band
  if (shrubs.length) {
    const sr = rng(55);
    const sg = cards([{ c: new THREE.Vector3(0, 0.55, 0), r: 0.75 }, { c: new THREE.Vector3(0.55, 0.45, 0.2), r: 0.55 }, { c: new THREE.Vector3(-0.5, 0.4, -0.15), r: 0.55 }], mobile ? 10 : 16, 0.55, sr, 0.7);
    const hedgeLit = { value: new THREE.Color() }, hedgeShade = { value: new THREE.Color() };
    const sm = bloomMaterial(look, { lit: hedgeLit, shade: hedgeShade, sparkle: 0.05, kind: 1 });
    const hm = new THREE.InstancedMesh(sg, sm, shrubs.length);
    shrubs.forEach(([x, y, s], i) => {
      q.setFromAxisAngle(UP, sr() * 6.283);
      P.set(x, placer.height(x, y) - 0.1, -y); S.set(s * 1.3, s, s * 1.3);
      M.compose(P, q, S); hm.setMatrixAt(i, M);
    });
    hm.instanceMatrix.needsUpdate = true; hm.computeBoundingSphere();
    hm.name = 'autumn-shrubs'; hm.userData.raw = true; hm.userData.scenery = true;
    out.push(hm);
    out.update = () => { hedgeLit.value.copy(look.hedge.value); hedgeShade.value.copy(look.hedge.value).multiplyScalar(0.35).lerp(look.bs.value, 0.3); };
  }
  return { meshes: out, count: spots.length, shrubs: shrubs.length, spots, update: out.update || (() => {}) };
}

// petals in the air round the reader: a box of instanced quads that wraps
// with him, falling and drifting downwind
export function makePetals({ mobile, look }) {
  const N = mobile ? 60 : 150;
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index; geo.attributes.position = quad.attributes.position; geo.attributes.uv = quad.attributes.uv;
  const s = new Float32Array(N * 4);
  for (let i = 0; i < N * 4; i++) s[i] = Math.random();
  geo.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 4));
  geo.instanceCount = N;
  const uni = { uCenter: { value: new THREE.Vector3() }, uLit: look.bl, uShade: look.bs };
  const mat = rawMaterial({
    uniforms: uni, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      uniform float uTime; attribute vec4 aS; uniform vec3 uCenter; varying vec2 vUv; varying float vDepth, vK;
      void main() {
        const float B = 24.0, H = 6.0;
        float t = uTime;
        vec2 drift = vec2(0.7, 0.3) * t + vec2(sin(t * 1.3 + aS.w * 30.0), cos(t * 1.1 + aS.x * 20.0)) * 0.4;
        vec2 o = uCenter.xz - B * 0.5;
        vec3 p = vec3(o.x + mod(aS.x * B + drift.x - o.x, B), uCenter.y - 2.0 + mod(aS.y * H - (0.55 + aS.w * 0.4) * t, H), o.y + mod(aS.z * B + drift.y - o.y, B));
        // a tumbling petal: a small quad spinning round a random axis
        float a = t * (1.5 + aS.w * 2.0) + aS.x * 6.28;
        vec3 ax = normalize(vec3(aS.y - 0.5, aS.z - 0.5, aS.w - 0.5) + 1e-3);
        vec3 v = vec3(position.xy * vec2(0.13, 0.09), 0.0);
        v = v * cos(a) + cross(ax, v) * sin(a) + ax * dot(ax, v) * (1.0 - cos(a));
        vUv = uv; vK = aS.w;
        vec4 mv = viewMatrix * vec4(p + v, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uLit, uShade; varying vec2 vUv; varying float vDepth, vK;
      void main() {
        vec2 q = vUv - 0.5;
        if (length(q * vec2(1.0, 1.4)) > 0.5 || vDepth < 1.5) discard;
        RM_MASK_CLEAR
        vec3 c = mix(uLit * 0.9, mix(uLit, vec3(1.0), 0.25), vK);
        gl_FragColor = vec4(rmFog(c * uLight, vDepth), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.name = 'petals'; mesh.userData.raw = true;
  return { mesh, update: (focus) => uni.uCenter.value.copy(focus), count: N };
}

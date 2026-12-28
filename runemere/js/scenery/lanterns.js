// Idea 8, stage lighting (practicals and pools of light): small stone
// lanterns stand by the paths, one every 32 m or so, on alternating sides.
// At night each one is a warm practical in the frame and lays a soft pool
// of amber on the ground, so the dark valley gets points of scale and the
// roads read as lines of light leading to the stops (the cinematographer's
// leading line). No real lights: the glow is a bloom sprite (one instanced
// draw in the glyph-effects layer) and the pool is baked into a texture the
// ground reads (ground.js). The lantern bodies are one InstancedMesh: 2 draws.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rawUniforms } from '../../../js/ascii.js';
import { mixed, glsl } from '../../../js/palette.js';
import { PATHS } from '../geo.js';
import { GU, GLYPH_GLSL, glyphAtlas, index as gIndex } from '../glyphs.js';
import { bakePools, GROUND } from './ground.js';
import { dayLift } from '../landmarks.js';

function body() {
  const parts = [
    new THREE.BoxGeometry(0.62, 0.22, 0.62).translate(0, 0.11, 0),   // footing
    new THREE.CylinderGeometry(0.11, 0.14, 0.75, 6).translate(0, 0.6, 0),   // post
    new THREE.BoxGeometry(0.46, 0.08, 0.46).translate(0, 1.0, 0),   // shelf
    new THREE.BoxGeometry(0.34, 0.32, 0.34).translate(0, 1.2, 0),   // light box
    new THREE.ConeGeometry(0.42, 0.28, 4).rotateY(Math.PI / 4).translate(0, 1.5, 0),   // cap
    new THREE.SphereGeometry(0.06, 5, 4).translate(0, 1.67, 0),   // finial
  ].map((g) => { const n = g.toNonIndexed(); n.deleteAttribute('uv'); return n; });
  const g = mergeGeometries(parts); g.computeVertexNormals();
  return g;
}

export function makeLanterns({ placer, glyphs, mobile }) {
  const spots = [];   // [x, y, yaw]
  let side = 1;
  for (const p of Object.values(PATHS)) {
    if (p.pts.length < 2) continue;
    let carry = 18;
    for (let i = 0; i + 1 < p.pts.length; i++) {
      const [ax, ay] = p.pts[i], [bx, by] = p.pts[i + 1];
      const L = Math.hypot(bx - ax, by - ay), tx = (bx - ax) / L, ty = (by - ay) / L;
      let s = carry;
      for (; s < L; s += 32) {
        side = -side;
        const off = p.w / 2 + 1.3;
        const x = ax + tx * s - ty * off * side, y = ay + ty * s + tx * off * side;
        if (!placer.ok(x, y, { path: 0.9, slope: 0.3, landmark: 3 })) continue;
        if (spots.some((q) => Math.hypot(q[0] - x, q[1] - y) < 18)) continue;
        spots.push([x, y, Math.atan2(tx, ty)]);
      }
      carry = s - L;
    }
  }
  const mat = new THREE.MeshStandardMaterial({ color: mixed('ash', 'haze', 0.5).multiplyScalar(0.75), roughness: 1, metalness: 0, flatShading: true });
  mat.name = 'lanterns';
  const m = new THREE.InstancedMesh(body(), mat, Math.max(1, spots.length));
  m.count = spots.length;
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const glow = new Float32Array(Math.max(1, spots.length) * 4);
  spots.forEach(([x, y, yaw], i) => {
    const h = placer.height(x, y) - 0.05;
    m.setMatrixAt(i, M.compose(P.set(x, h, -y), q.setFromAxisAngle(up, yaw), S));
    glow.set([x, h + 1.2, -y, i * 7.31], i * 4);
  });
  m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere();
  m.name = 'lanterns'; m.receiveShadow = true; m.userData.scenery = true;
  dayLift(m, 0.9);   // by day: weathered grey stone printed with glyphs, not a black cut-out
  glyphs(m, { cell: 0.05, density: 0.85 });
  bakePools(spots.map((s) => [s[0], s[1]]), 5.5);
  GROUND.uPoolAmt.value = 2.2;

  // the glow: a camera-facing glyph and halo per lantern, past the bloom threshold
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index; geo.attributes.position = quad.attributes.position; geo.attributes.uv = quad.attributes.uv;
  geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(glow, 4));
  geo.instanceCount = spots.length;
  const sm = new THREE.ShaderMaterial({
    uniforms: { ...GU, tGlyph: { value: glyphAtlas() }, tSceneDepth: rawUniforms.tSceneDepth, uScreen: rawUniforms.uScreen },
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec4 iPos; uniform vec2 uScreen; varying vec2 vUv; varying float vDepth, vSeed, vPx;
      void main() {
        vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
        float d = -mv.z;
        // at least ~7 px across, so far lanterns stay visible points
        float px = 2.0 * d / (projectionMatrix[1][1] * uScreen.y);
        float size = max(1.1, 7.0 * px);
        // depth from the lantern's centre, pulled a little toward the lens, so
        // the halo is tested as one point and never cuts on the stone box
        vec4 cc = projectionMatrix * vec4(mv.xy, mv.z + 0.6, 1.0);
        mv.xy += position.xy * size;
        vUv = uv; vDepth = d; vSeed = iPos.w; vPx = size / px;
        gl_Position = projectionMatrix * mv;
        gl_Position.z = cc.z / cc.w * gl_Position.w;
      }`,
    fragmentShader: GLYPH_GLSL + /* glsl */`
      uniform sampler2D tSceneDepth; uniform vec2 uScreen; varying vec2 vUv; varying float vDepth, vSeed, vPx;
      void main() {
        if (gl_FragCoord.z > texture2D(tSceneDepth, gl_FragCoord.xy / uScreen).x + 1e-5) discard;
        vec2 c = vUv - 0.5; float r = length(c) * 2.0;
        float fl = 0.85 + 0.15 * sin(uTime * 7.0 + vSeed) * sin(uTime * 4.3 + vSeed * 1.7);
        // the core: an 'o' glyph in the middle third, then a soft halo
        vec2 f = (c / 0.34) + 0.5;
        float core = (abs(c.x) < 0.17 && abs(c.y) < 0.17) ? glyph(${gIndex('o').toFixed(1)}, vec2(f.x, 1.0 - f.y)) : 0.0;
        float halo = exp(-r * r * 6.0) * 0.35;
        vec3 col = ${glsl('amber')} * (core * 2.6 + halo) * fl;
        col *= uNight * (1.0 - smoothstep(120.0, 260.0, vDepth) * 0.7);
        gl_FragColor = vec4(rmFog(col, vDepth * 0.6), 1.0);
      }`,
  });
  const sprites = new THREE.Mesh(geo, sm);
  sprites.name = 'lantern-glow'; sprites.frustumCulled = false; sprites.userData.raw = true; sprites.userData.glyphFx = true;
  return { meshes: [m], fx: [sprites], count: spots.length, spots };
}

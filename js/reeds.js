import * as THREE from 'three';
import { riverX, RIVER_HW, POND, CLIFF, NODES, heightAt, inWater, onBridge, distToRoad } from './world.js';   // circular, but only read at run time
import { FG } from './ascii.js';
import { glsl } from './palette.js';

// Pampas and susuki plumes along the river and round the pond, and bamboo
// clumps by the waterfall. Both are instanced strips drawn like the grass
// (camera-facing strokes, raw colour, swaying in the wind, leaning away from
// him), so each set is one draw call and nothing collides with them.
//   reeds:  a dark stem, two arching leaves from the root, and a sepia plume
//           printed as small , ; : glyphs
//   bamboo: a green culm with pale = node rings, a lit edge and a few leaves
//           near the top, each with a bright midrib stroke

// a strip along a part: x = side (-1, 1), y = t along the part (0..1), z = part id
function strip(segs, part, v, idx) {
  const a0 = v.length / 3;
  for (let i = 0; i <= segs; i++) v.push(-1, i / segs, part, 1, i / segs, part);
  for (let i = 0; i < segs; i++) { const a = a0 + i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
}
function stripGeo(parts) {
  const v = [], idx = [], g = new THREE.BufferGeometry();
  for (const [segs, part] of parts) strip(segs, part, v, idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  return g;
}

// shared by both sets: wind sway, a lean away from him, and the camera-facing width
const COMMON = /* glsl */`
  attribute vec4 iOff; attribute vec2 iRnd; uniform float uTime; uniform vec3 uKnight; uniform vec2 uScreen;
  varying float vT; varying float vPart; varying float vSide; varying float vR; varying float vDepth; varying vec3 vW; varying float vLen;
  float hh(float n) { return fract(sin(n * 91.37 + iRnd.y * 47.1) * 43758.5453); }
  vec2 sway(float h) {
    float ph = iOff.x * 0.31 + iOff.z * 0.23;
    vec2 w = vec2(sin(uTime * 1.1 + ph) * 0.6 + sin(uTime * 2.7 + ph * 1.7) * 0.15, sin(uTime * 0.9 + ph * 1.3) * 0.25);
    vec2 away = iOff.xz - uKnight.xz; float kd = length(away);
    vec2 push = kd < 0.9 ? normalize(away + 1e-4) * (0.9 - kd) * 0.8 : vec2(0.0);
    return (w * WIND + push) * h * h;
  }
  void finish(vec3 w, vec3 tg, float hw, float side) {
    float d = -(viewMatrix * vec4(w, 1.0)).z;
    float px = 2.0 * d / (projectionMatrix[1][1] * uScreen.y);
    hw = max(hw, 0.5 * px);
    tg = length(tg) > 1e-5 ? normalize(tg) : vec3(0.0, 1.0, 0.0);
    vec3 sv = normalize(cross(tg, normalize(cameraPosition - w)) + 1e-5);
    w += sv * side * hw;
    vW = w; vSide = side; vR = iRnd.y;
    vec4 mv = viewMatrix * vec4(w, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv;
  }`;

const REED_VERT = '#define WIND 0.16\n' + COMMON + /* glsl */`
  // part 0: stem, 1: plume (on the stem's last third), 2 / 3: leaves
  vec3 pt(float t, float part) {
    float H = iOff.w, a = iRnd.x;
    if (part < 1.5) {
      float h = part < 0.5 ? t * 0.7 : 0.66 + t * 0.34;
      vec3 p = iOff.xyz + vec3(0.0, h * H, 0.0);
      vec2 s = sway(h) * H; p.x += s.x; p.z += s.y;
      // the plume nods over, away from its face
      float nod = (0.08 + 0.12 * iRnd.y) * h * h * h * H;
      p.x += cos(a) * nod; p.z += sin(a) * nod; p.y -= nod * 0.4;
      return p;
    }
    float side = part < 2.5 ? -1.0 : 1.0, la = a + side * (0.9 + 0.5 * hh(part));
    vec2 dir = vec2(cos(la), sin(la));
    float len = H * (0.45 + 0.15 * hh(part + 3.0));
    vec3 p = iOff.xyz + vec3(dir.x * t * len * 0.7, sin(t * 2.2) * len * 0.42, dir.y * t * len * 0.7);
    vec2 s = sway(t * 0.5) * H * 0.5; p.x += s.x; p.z += s.y;
    return p;
  }
  void main() {
    float side = position.x, t = position.y, part = position.z;
    vec3 w = pt(t, part);
    vec3 tg = pt(min(t + 0.06, 1.0), part) - pt(max(t - 0.06, 0.0), part);
    float hw = part < 0.5 ? 0.006 * (1.0 - 0.4 * t)
             : part < 1.5 ? 0.006 + 0.03 * pow(sin(3.1416 * clamp(t * 1.05, 0.0, 1.0)), 0.6) * (0.7 + 0.5 * iRnd.y)
             : 0.011 * (1.0 - t * 0.9);
    vT = t; vPart = part; vLen = iOff.w;
    finish(w, tg, hw, side);
  }`;

const BAMBOO_VERT = '#define WIND 0.05\n' + COMMON + /* glsl */`
  // part 0: the culm; parts 1..6: leaves near the top
  vec3 culm(float h) {
    vec3 p = iOff.xyz + vec3(0.0, h * iOff.w, 0.0);
    vec2 s = sway(h) * iOff.w; p.x += s.x; p.z += s.y;
    float lean = 0.05 + 0.06 * iRnd.y;
    p.x += cos(iRnd.x) * lean * h * h * iOff.w; p.z += sin(iRnd.x) * lean * h * h * iOff.w;
    return p;
  }
  vec3 pt(float t, float part) {
    if (part < 0.5) return culm(t);
    float h0 = 0.5 + 0.48 * hh(part);
    float la = iRnd.x + hh(part + 7.0) * 6.283;
    vec2 dir = vec2(cos(la), sin(la));
    float len = 0.3 + 0.18 * hh(part + 2.0);
    vec3 p = culm(h0);
    return p + vec3(dir.x * t * len, -t * t * len * 0.55 + t * len * 0.15, dir.y * t * len);
  }
  void main() {
    float side = position.x, t = position.y, part = position.z;
    vec3 w = pt(t, part);
    vec3 tg = pt(min(t + 0.05, 1.0), part) - pt(max(t - 0.05, 0.0), part);
    float hw = part < 0.5 ? 0.032 * (1.0 - 0.3 * t) : 0.028 * sin(3.1416 * clamp(t, 0.0, 1.0)) + 0.002;
    vT = t; vPart = part; vLen = iOff.w;
    finish(w, tg, hw, side);
  }`;

const FRAG_HEAD = /* glsl */`
  uniform float uFgOn, uGAN; uniform sampler2D tGlyphA;
  varying float vT; varying float vPart; varying float vSide; varying float vR; varying float vDepth; varying vec3 vW; varying float vLen;
  float rh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float glyph(float gi, vec2 g) {
    vec2 f = fract(g);
    return textureGrad(tGlyphA, vec2((gi + f.x) / uGAN, 1.0 - f.y), vec2(dFdx(g.x) / uGAN, -dFdx(g.y)), vec2(dFdy(g.x) / uGAN, -dFdy(g.y))).r;
  }
  vec4 finishColor(vec3 c) {
    c *= uLight * (1.0 - 0.9 * smoothstep(9.0, 24.0, vDepth));     // the far field sinks to black like the grass
    return vec4(applyFog(c, vDepth), 1.0);
  }`;

const REED_FRAG = /* glsl */`
  void main() {
    if (uMask > 0.5) { gl_FragColor = vec4(vec3(uFgOn > 0.5 ? 0.22 : 0.035), 1.0); return; }
    vec3 M = ${glsl('moss')};
    vec3 sepia = mix(${glsl('bone')}, ${glsl('ember')}, 0.3);
    vec3 c;
    if (vPart < 0.5) c = mix(M * 0.12, mix(M, sepia, 0.5) * 0.35, vT * vT);              // dark stem, warming up toward the plume
    else if (vPart < 1.5) {
      // the plume: soft sepia printed with small glyphs in its own (side, t) cells
      vec2 g = vec2((vSide * 0.5 + 0.5) * 2.0, vT * 9.0 * (0.8 + 0.4 * vR));
      float h = rh(floor(g) + vR * 31.0);
      float gi = h < 0.3 ? 2.0 : h < 0.55 ? 4.0 : h < 0.75 ? 3.0 : h < 0.88 ? 20.0 : 23.0;    // , ; : \\ i
      float on = glyph(gi, g);
      float lit = 0.7 + 0.6 * smoothstep(0.1, 0.9, vT);
      c = sepia * (0.015 + 1.25 * on) * lit * (0.75 + 0.5 * fract(vR * 7.7));
    } else c = mix(M * 0.12, mix(M, ${glsl('bone')}, 0.35) * 0.9, smoothstep(0.55, 1.0, vT));   // leaves: dark, lit at the tips
    gl_FragColor = finishColor(c);
  }`;

const BAMBOO_FRAG = /* glsl */`
  void main() {
    if (uMask > 0.5) { gl_FragColor = vec4(vec3(uFgOn > 0.5 ? 0.22 : 0.035), 1.0); return; }
    vec3 M = ${glsl('moss')};
    vec3 green = mix(M, ${glsl('teal')}, 0.12);
    vec3 c;
    if (vPart < 0.5) {
      // the culm: dark green, a lit edge, and = rings at each node
      float y = vT * vLen;
      float seg = 0.38 + 0.08 * vR;
      float ny = fract(y / seg + vR * 3.0);
      float ring = (1.0 - smoothstep(0.0, 0.012, abs(ny - 0.03) * seg)) + (1.0 - smoothstep(0.0, 0.012, abs(ny - 0.075) * seg));
      float rim = smoothstep(0.35, 1.0, vSide);
      c = green * (0.1 + 0.55 * rim) + mix(green, ${glsl('bone')}, 0.45) * 0.9 * min(ring, 1.0);
      c *= 0.7 + 0.5 * smoothstep(0.0, 0.7, vT);
    } else {
      float mid = 1.0 - smoothstep(0.08, 0.3, abs(vSide));
      c = green * 0.14 + mix(green, ${glsl('bone')}, 0.3) * 0.75 * mid * smoothstep(0.0, 0.25, vT);
    }
    gl_FragColor = finishColor(c);
  }`;

// material: world.js rawMaterial (vertex, fragment, extra); FOG: its fog chunk; phone: the lighter set
export function plantReeds(scene, { graph, obstacles, phone, material, FOG }) {
  // its own random stream, so the layout doesn't shift anything planted after it
  let seed = 90127;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // clear of the water, the fort, the bridge, the roads, obstacles and the stops
  const clear = (x, z, pad) => !inWater(x, z, 0.25) && Math.hypot(x, z + 13.2) > 7.5 && !onBridge(x, z, 1.2) && distToRoad(graph, x, z) > pad
    && !obstacles.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + 0.2) ** 2)
    && !NODES.some((n) => (n.x - x) ** 2 + (n.z - z) ** 2 < 6.25);
  const reeds = [], bamboo = [];
  const clump = (out, cx, cz, n, spread, hMin, hMax) => {
    for (let i = 0; i < n && out.length / 4 < out.max; i++) {
      const a = rand() * 6.283, r = spread * Math.sqrt(rand());
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (!clear(x, z, 0.9)) continue;
      out.push(x, heightAt(x, z) - 0.03, z, hMin + rand() * (hMax - hMin));
      out.rnd.push(rand() * 6.283, rand());
    }
  };
  const maxReeds = phone ? 120 : 300, maxBamboo = phone ? 20 : 40;
  reeds.rnd = []; bamboo.rnd = []; reeds.max = maxReeds; bamboo.max = maxBamboo;
  // along both river banks, just off the water's edge, downstream of the pond
  let tries = 0;
  while (reeds.length / 4 < maxReeds * 0.55 && tries++ < 400) {
    const z = POND.z + 5 + rand() * 40, side = rand() < 0.5 ? -1 : 1;
    const x = riverX(z) + side * (RIVER_HW + 0.35 + rand() * 1.0);
    if (clear(x, z, 1.3)) clump(reeds, x, z, 4 + Math.floor(rand() * 5), 0.35, 1.1, 1.9);
  }
  // round the pond, leaving the cliff side and the outlet open
  tries = 0;
  while (reeds.length / 4 < maxReeds * 0.8 && tries++ < 300) {
    const a = rand() * 6.283, r = POND.r + 0.45 + rand() * 1.0;
    const x = POND.x + Math.cos(a) * r, z = POND.z + Math.sin(a) * r;
    if (Math.sin(a) < -0.55 || (Math.sin(a) > 0.75 && Math.abs(Math.cos(a)) < 0.5)) continue;
    if (clear(x, z, 1.2)) clump(reeds, x, z, 4 + Math.floor(rand() * 4), 0.3, 1.0, 1.7);
  }
  // a few set clumps that frame two stops: either side of the castle gate
  // (outside the fort), and on the pond's shore beside the pond stop
  for (const [x, z] of [[-3.0, -4.6], [2.4, -5.6], [-3.4, -5.8], [6.0, -23.5], [4.8, -18.3]]) {
    if (clear(x, z, 1.2)) clump(reeds, x, z, 5, 0.3, 1.0, 1.6);
  }
  // susuki clumps in the meadows near the stops, mostly on the far (north)
  // side, where the camera behind him sees them
  for (const ni of [2, 5, 6, 7, 9]) {
    for (let c = 0, k = 0; c < 2 && k < 12; k++) {
      if (reeds.length / 4 >= maxReeds) break;
      const a = -Math.PI / 2 + (rand() - 0.5) * 2.4, r = 2.8 + rand() * 2.6;
      const x = NODES[ni].x + 1.5 + Math.cos(a) * r, z = NODES[ni].z + 1.5 + Math.sin(a) * r;
      if (clear(x, z, 1.4) && Math.abs(x - riverX(z)) > RIVER_HW + 0.3) { clump(reeds, x, z, 4 + Math.floor(rand() * 3), 0.3, 0.9, 1.5); c++; }
    }
  }
  // the corridor north-west of the fort to the pond stop (x -13..4, z -26..-18):
  // clumps along both sides of the path, on a budget of their own
  reeds.max += phone ? 16 : 36;
  for (let t = 0; t < 60 && reeds.length / 4 < reeds.max; t++) {
    const x = -13 + rand() * 17, z = -26 + rand() * 8;
    const dr = distToRoad(graph, x, z);
    if (dr > 1.5 && dr < 4.5 && clear(x, z, 1.5)) clump(reeds, x, z, 3 + Math.floor(rand() * 3), 0.3, 0.8, 1.4);
  }
  // bamboo either side of the falls, in front of the boulders
  tries = 0;
  while (bamboo.length / 4 < maxBamboo && tries++ < 120) {
    const side = tries % 2 ? -1 : 1;
    const x = CLIFF.x + side * (4.2 + rand() * 2.8), z = CLIFF.z + 1.6 + rand() * 2.6;
    if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 0.7) continue;
    if (heightAt(x, z - 0.4) - heightAt(x, z + 0.4) > 0.6) continue;   // not on the cliff face
    clump(bamboo, x, z, 4 + Math.floor(rand() * 4), 0.55, 3.4, 5.6);
  }
  const meshes = [];
  const make = (arr, geo, vert) => {
    const cnt = arr.length / 4;
    if (!cnt) return;
    const ig = new THREE.InstancedBufferGeometry().copy(geo);
    ig.instanceCount = cnt;
    ig.setAttribute('iOff', new THREE.InstancedBufferAttribute(new Float32Array(arr), 4));
    ig.setAttribute('iRnd', new THREE.InstancedBufferAttribute(new Float32Array(arr.rnd), 2));
    const mat = material(vert, FOG + FRAG_HEAD + (geo === reedGeo ? REED_FRAG : BAMBOO_FRAG), { side: THREE.DoubleSide });
    mat.uniforms.uFgOn = FG.on;
    const mesh = new THREE.Mesh(ig, mat);
    mesh.userData.raw = true; mesh.frustumCulled = false;
    scene.add(mesh); meshes.push(mesh);
  };
  const reedGeo = stripGeo([[6, 0], [8, 1], [4, 2], [4, 3]]);
  const bambooGeo = stripGeo([[10, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [2, 6]]);
  make(reeds, reedGeo, REED_VERT);
  make(bamboo, bambooGeo, BAMBOO_VERT);
  return meshes;
}

import * as THREE from 'three';
import { rawUniforms } from './ascii.js';

// ----------------------------------------------------------------- layout
// x = east, z = south (toward the camera). Units are metres; the knight is 1.8.
export const SB = 2.3;                         // KayKit building scale

export function riverX(z) { return 17 + 3.5 * Math.sin(z * 0.08) + 0.03 * z; }
export const RIVER_HW = 2.3;                   // water half-width

export const NODES = [
  { x: 0, z: 24 },      // 0 start: sword in the stone
  { x: 0, z: 9 },       // 1 crossroads
  { x: 0, z: -17 },     // 2 castle gate          (about)
  { x: -10, z: 5 },     // 3 west fork
  { x: 9, z: 3 },       // 4 east fork
  { x: -21, z: -6 },    // 5 key tower            (Keyglance)
  { x: -19, z: 17 },    // 6 signal tower         (Wi-Fi fall detection)
  { x: 6, z: -8 },      // 7 market               (Mandai WildDex)
  { x: riverX(6), z: 6 }, // 8 bridge             (TELEBOT)
  { x: 29, z: 14 },     // 9 church               (MyLifeOS)
];
const EDGES = [[0, 1, 0], [1, 2, 0], [1, 3, 1.5], [1, 4, -1.5], [3, 5, 2], [3, 6, -2], [4, 7, 1], [4, 8, -1], [8, 9, 1.5]];

export function heightAt(x, z) {
  let h = 0.22 * Math.sin(x * 0.13 + 1) * Math.cos(z * 0.11) + 0.12 * Math.sin(x * 0.31 + z * 0.27);
  const r = Math.hypot(x * 0.8, z + 6);
  h += Math.max(0, r - 42) * 0.18;             // rising edge of the valley
  const d = Math.abs(x - riverX(z));
  if (d < 4) h -= (1 - THREE.MathUtils.smoothstep(d, 1.2, 4)) * 1.0;
  return h;
}

// ----------------------------------------------------------------- graph
export function buildGraph() {
  const edges = EDGES.map(([a, b, bend]) => {
    const A = NODES[a], B = NODES[b];
    const dx = B.x - A.x, dz = B.z - A.z, len = Math.hypot(dx, dz);
    const cx = (A.x + B.x) / 2 + (dz / len) * bend * 2, cz = (A.z + B.z) / 2 - (dx / len) * bend * 2;
    const n = Math.max(6, Math.ceil(len / 0.5)), pts = [], cum = [0];
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      pts.push(new THREE.Vector2(u * u * A.x + 2 * u * t * cx + t * t * B.x, u * u * A.z + 2 * u * t * cz + t * t * B.z));
      if (i) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    }
    return { a, b, pts, cum, len: cum[n] };
  });
  const N = NODES.length;
  const D = Array.from({ length: N }, (_, i) => Array.from({ length: N }, (_, j) => (i === j ? 0 : Infinity)));
  const next = Array.from({ length: N }, () => Array(N).fill(-1));
  edges.forEach((e) => { D[e.a][e.b] = D[e.b][e.a] = e.len; next[e.a][e.b] = e.b; next[e.b][e.a] = e.a; });
  for (let i = 0; i < N; i++) next[i][i] = i;
  for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++)
    if (D[i][k] + D[k][j] < D[i][j]) { D[i][j] = D[i][k] + D[k][j]; next[i][j] = next[i][k]; }
  return { edges, D, next };
}

export function nearestOnGraph(graph, x, z) {
  let best = null, bd = Infinity;
  graph.edges.forEach((e, ei) => e.pts.forEach((p, j) => {
    const d = (p.x - x) ** 2 + (p.y - z) ** 2;
    if (d < bd) { bd = d; best = { e: ei, j, d: e.cum[j], x: p.x, z: p.y }; }
  }));
  best.dist = Math.sqrt(bd);
  return best;
}

export function distToRoad(graph, x, z) { return nearestOnGraph(graph, x, z).dist; }

// polyline along edge e from distance d0 to d1 (either direction)
function edgeSpan(e, d0, d1) {
  const out = [];
  const step = d1 >= d0 ? 1 : -1;
  for (let j = 0; j < e.pts.length; j++) {
    const jj = step > 0 ? j : e.pts.length - 1 - j;
    const c = e.cum[jj];
    if ((step > 0 && c > d0 && c < d1) || (step < 0 && c < d0 && c > d1)) out.push(e.pts[jj]);
  }
  return out;
}

// Route along roads from projection s to projection t.
export function routeOnGraph(graph, s, t) {
  const E = graph.edges;
  if (s.e === t.e) return [new THREE.Vector2(s.x, s.z), ...edgeSpan(E[s.e], s.d, t.d), new THREE.Vector2(t.x, t.z)];
  const es = E[s.e], et = E[t.e];
  let best = null;
  for (const [ns, ds] of [[es.a, s.d], [es.b, es.len - s.d]])
    for (const [nt, dt] of [[et.a, t.d], [et.b, et.len - t.d]]) {
      const c = ds + graph.D[ns][nt] + dt;
      if (!best || c < best.c) best = { c, ns, nt };
    }
  const pts = [new THREE.Vector2(s.x, s.z), ...edgeSpan(es, s.d, best.ns === es.a ? 0 : es.len)];
  let u = best.ns;
  while (u !== best.nt) {
    const v = graph.next[u][best.nt];
    const e = E.find((q) => (q.a === u && q.b === v) || (q.a === v && q.b === u));
    pts.push(new THREE.Vector2(NODES[u].x, NODES[u].z), ...edgeSpan(e, e.a === u ? 0 : e.len, e.a === u ? e.len : 0));
    u = v;
  }
  pts.push(new THREE.Vector2(NODES[best.nt].x, NODES[best.nt].z), ...edgeSpan(et, best.nt === et.a ? 0 : et.len, t.d), new THREE.Vector2(t.x, t.z));
  return pts;
}

// ----------------------------------------------------------------- helpers
const rand = (() => { let s = 1234567; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

export const SHARED = {
  uTime: { value: 0 },
  uFogColor: { value: new THREE.Color(0x070a16) },
  uFogDensity: { value: 0.016 },
  uKnight: { value: new THREE.Vector3() },
  // day/night (driven by js/daynight.js)
  uLight: { value: 1 },                                   // brightness of raw things (grass, blossom, water)
  uNight: { value: 1 },                                   // 1 = full night: stars, fireflies
  uSkyTop: { value: new THREE.Color(0.01, 0.015, 0.04) },
  uSkyHorizon: { value: new THREE.Color(0.045, 0.035, 0.075) },
  uSunDir: { value: new THREE.Vector3(0, -1, 0) },
  uSunCol: { value: new THREE.Color(0, 0, 0) },
};
function rawMaterial(vertex, fragment, extra = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uMask: rawUniforms.uMask, uTime: SHARED.uTime, uFogColor: SHARED.uFogColor, uFogDensity: SHARED.uFogDensity, uKnight: SHARED.uKnight,
      uLight: SHARED.uLight, uNight: SHARED.uNight, uSkyTop: SHARED.uSkyTop, uSkyHorizon: SHARED.uSkyHorizon, uSunDir: SHARED.uSunDir, uSunCol: SHARED.uSunCol },
    vertexShader: vertex, fragmentShader: fragment, side: extra.side ?? THREE.FrontSide,
    transparent: !!extra.transparent, depthWrite: extra.depthWrite ?? true, blending: extra.blending ?? THREE.NormalBlending,
  });
}
const FOG_GLSL = /* glsl */`
  uniform vec3 uFogColor; uniform float uFogDensity; uniform float uMask; uniform float uLight; uniform float uNight;
  vec3 applyFog(vec3 c, float depth) { float f = 1.0 - exp(-uFogDensity * uFogDensity * depth * depth); return mix(c, uFogColor, clamp(f, 0.0, 1.0)); }`;

// ----------------------------------------------------------------- world
export async function buildWorld(scene, loader, quality, onProgress) {
  const graph = buildGraph();
  const env = {};
  const obstacles = [];   // {x, z, r}
  const stops = [];
  const updaters = [];
  const clickables = [];
  const buildingAt = {};

  scene.background = new THREE.Color(0x05070e);
  scene.fog = new THREE.FogExp2(0x070a16, 0.016);

  // lights: cool moonlight + dim sky fill; warm lanterns are added per stop
  const hemi = new THREE.HemisphereLight(0x4a5c9a, 0x10140c, 0.75);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight(0xb4c4ff, 2.2);
  moon.position.set(22, 40, 34);
  moon.castShadow = true;
  moon.shadow.mapSize.set(quality.shadow, quality.shadow);
  Object.assign(moon.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 140 });
  moon.shadow.bias = -0.0008; moon.shadow.normalBias = 0.04;
  scene.add(moon);

  // -- terrain with the river channel and dirt roads painted in
  const SIZE = 150, SEG = quality.terrainSeg;
  const tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position, colors = new Float32Array(pos.count * 3);
  const grassC = new THREE.Color(0x1d3a22), dirt = new THREE.Color(0x4a3a2a), mud = new THREE.Color(0x2a2a30);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
    const c = grassC.clone().multiplyScalar(0.8 + 0.4 * Math.sin(x * 0.7) * Math.cos(z * 0.5));
    if (Math.abs(x) < 60 && Math.abs(z + 5) < 60) {
      const dr = distToRoad(graph, x, z);
      if (dr < 1.6) c.lerp(dirt, 1 - THREE.MathUtils.smoothstep(dr, 0.6, 1.6));
    }
    const dv = Math.abs(x - riverX(z));
    if (dv < 3.2) c.lerp(mud, 1 - THREE.MathUtils.smoothstep(dv, 1.5, 3.2));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  tg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  tg.computeVertexNormals();
  const ground = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  ground.receiveShadow = true;
  ground.name = 'ground';
  scene.add(ground);
  onProgress?.(0.1);

  // -- river water (ASCII, flowing streaks)
  {
    const g = new THREE.BufferGeometry();
    const v = [], uv = [], idx = [];
    let i = 0;
    for (let z = -75; z <= 75; z += 1, i++) {
      const x = riverX(z), w = RIVER_HW + 0.5;
      v.push(x - w, -0.3, z, x + w, -0.3, z); uv.push(0, z * 0.2, 1, z * 0.2);
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: SHARED.uTime, uFogColor: SHARED.uFogColor, uFogDensity: SHARED.uFogDensity, uLight: SHARED.uLight, uSkyHorizon: SHARED.uSkyHorizon },
      vertexShader: /* glsl */`varying vec2 vUv; varying float vDepth; varying vec3 vW;
        void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */`uniform float uTime; uniform vec3 uFogColor; uniform float uFogDensity; uniform float uLight; uniform vec3 uSkyHorizon; varying vec2 vUv; varying float vDepth; varying vec3 vW;
        void main(){
          float flow = vUv.y - uTime * 0.35;
          float s = sin(flow * 9.0 + sin(vUv.x * 7.0 + uTime) * 1.5) * 0.5 + 0.5;
          float s2 = sin(flow * 23.0 - vUv.x * 11.0) * 0.5 + 0.5;
          float edge = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
          vec3 c = vec3(0.02, 0.05, 0.12) + vec3(0.05, 0.10, 0.22) * pow(s * s2, 3.0) * edge;
          c += vec3(0.07, 0.09, 0.16) * pow(max(0.0, sin(vW.z * 0.9 + uTime * 0.8 + vW.x * 2.0) * sin(vW.z * 0.37 - uTime * 0.5)), 12.0) * edge;
          c = c * (0.6 + 0.4 * uLight) + uSkyHorizon * 0.22;
          float f = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
          gl_FragColor = vec4(mix(c, uFogColor, clamp(f, 0.0, 1.0)), 1.0);
        }`,
    });
    const water = new THREE.Mesh(g, m);
    water.name = 'water';
    scene.add(water);
  }

  // -- sky dome (raw) and stars
  {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), rawMaterial(
      /* glsl */`varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      /* glsl */`uniform float uMask; uniform vec3 uSkyTop, uSkyHorizon, uSunDir, uSunCol; varying vec3 vP;
        void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; }
          vec3 d = normalize(vP); float h = d.y;
          vec3 c = mix(uSkyHorizon, uSkyTop, smoothstep(0.0, 0.5, h));
          c += uSkyHorizon * 0.5 * pow(1.0 - abs(h), 10.0);
          float s = max(dot(d, normalize(uSunDir)), 0.0);
          c += uSunCol * (pow(s, 6.0) * 0.35 + pow(s, 400.0) * 6.0);   // glow + disc
          gl_FragColor = vec4(c, 1.0); }`,
      { side: THREE.BackSide }));
    sky.userData.raw = true; sky.frustumCulled = false;
    scene.add(sky);

    const n = 900, sp = new Float32Array(n * 3), ph = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const th = rand() * Math.PI * 2, y = 0.12 + rand() * 0.88, r = Math.sqrt(1 - y * y);
      sp.set([Math.cos(th) * r * 380, y * 380, Math.sin(th) * r * 380], i * 3); ph[i] = rand() * 6.28;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    sg.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
    const stars = new THREE.Points(sg, rawMaterial(
      /* glsl */`attribute float aPh; uniform float uTime; varying float vA;
        void main(){ vA = 0.4 + 0.6 * (0.5 + 0.5 * sin(uTime * (0.6 + fract(aPh) * 2.0) + aPh * 7.0));
          gl_PointSize = 1.5 + fract(aPh * 3.1) * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      /* glsl */`uniform float uMask; uniform float uNight; varying float vA;
        void main(){ if (uMask > 0.5 || uNight < 0.02) { gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; } gl_FragColor = vec4(vec3(0.75,0.8,1.0) * vA * uNight, 1.0); }`));
    stars.userData.raw = true; stars.frustumCulled = false;
    scene.add(stars);

    const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(9, 32, 16), new THREE.MeshBasicMaterial({ color: 0xdfe6ff, fog: false }));
    moonMesh.position.set(120, 110, -260);
    scene.add(moonMesh);
    env.moonMesh = moonMesh;
  }
  onProgress?.(0.2);

  // -- KayKit models
  const cache = {};
  // every KayKit model points at the same palette texture: keep one GPU copy
  const textures = new Map();
  const shareTextures = (root) => root.traverse((m) => {
    const map = m.isMesh && m.material && m.material.map;
    if (!map) return;
    const key = map.image || map.source;
    if (!textures.has(key)) textures.set(key, map);
    else if (textures.get(key) !== map) { map.dispose(); m.material.map = textures.get(key); }
  });
  const load = async (name) => {
    if (!cache[name]) cache[name] = loader.loadAsync(`assets/medieval/${name}.gltf`).then((g) => { shareTextures(g.scene); return g.scene; });
    const src = await cache[name];
    const o = src.clone(true);
    o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    return o;
  };
  const place = async (name, x, z, { s = SB, rot = 0, y = null, obstacle = 0, stop = null } = {}) => {
    const o = await load(name);
    o.scale.setScalar(s);
    o.position.set(x, y ?? heightAt(x, z), z);
    o.rotation.y = rot;
    scene.add(o);
    if (obstacle) obstacles.push({ x, z, r: obstacle });
    if (stop !== null) { o.userData.stop = stop; clickables.push(o); buildingAt[stop] = { x, z }; o.traverse((m) => { m.userData.landmark = true; }); }
    return o;
  };
  const face = (x, z, n) => Math.atan2(NODES[n].x - x, NODES[n].z - z);

  // castle + walls
  await place('building_castle_red', 0, -26, { s: 3.4, obstacle: 6.5, stop: 2 });
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      await place('wall_straight', side * (7.2 + i * 6.6), -26, { s: 3.3 });
      obstacles.push({ x: side * (7.2 + i * 6.6), z: -26, r: 3.4 });
    }
    await place('flag_red', side * 3.2, -22.6, { s: 6 });
  }
  onProgress?.(0.35);
  // landmarks
  await place('building_tower_A_red', -24.5, -9, { s: 3.0, rot: face(-24.5, -9, 5), obstacle: 2.6, stop: 5 });
  await place('building_tower_B_red', -23, 20, { s: 2.8, rot: face(-23, 20, 6), obstacle: 2.8, stop: 6 });
  await place('building_market_red', 9, -12.5, { s: 2.6, rot: face(9, -12.5, 7), obstacle: 3.2, stop: 7 });
  await place('building_bridge_A', riverX(6), 6, { s: 3.3, rot: Math.PI / 2 + Math.atan(3.5 * 0.08 * Math.cos(6 * 0.08) + 0.03), y: 0.0, stop: 8 });
  await place('building_church_red', 32.5, 17, { s: 3.0, rot: face(32.5, 17, 9), obstacle: 2.8, stop: 9 });
  await place('building_watermill_red', riverX(-14) + 3.6, -14, { s: 2.6, rot: -Math.PI / 2, obstacle: 2.5 });
  await place('building_windmill_red', -32, 6, { s: 2.8, obstacle: 2.4 });
  await place('building_well_red', 3.5, 11.5, { s: 2.2, obstacle: 1.0 });
  await place('tent', -14, 22, { s: 4, rot: 0.6, obstacle: 1.4 });
  await place('weaponrack', -12, 20, { s: 5, rot: 0.3, obstacle: 0.6 });
  for (const [x, z] of [[4, -6], [10, -7], [11.5, -9]]) await place(['barrel', 'crate_A_big'][Math.floor(rand() * 2)], x, z, { s: 4.5, obstacle: 0.6 });
  onProgress?.(0.5);

  // backdrop mountains and wooded hills
  const mts = ['mountain_A', 'mountain_B', 'mountain_C'];
  for (let i = 0; i < 9; i++) {
    const x = -64 + i * 16 + (rand() - 0.5) * 6, z = -58 - rand() * 10;
    await place(mts[i % 3], x, z, { s: 9 + rand() * 4, rot: rand() * 6.28, y: heightAt(x, z) - 1 });
  }
  for (let i = 0; i < 6; i++) {
    const z = -40 + i * 15, x = -54 - rand() * 6;
    await place(mts[(i + 1) % 3], x, z, { s: 8 + rand() * 4, rot: rand() * 6.28, y: heightAt(x, z) - 1 });
  }
  const forest = [[-36, -18], [-40, -2], [-34, 28], [-12, -34], [16, -36], [40, -26], [44, 2], [42, 32], [-6, 40], [22, 42], [-28, 38]];
  for (const [x, z] of forest) await place(rand() < 0.5 ? 'trees_A_medium' : 'trees_B_medium', x, z, { s: 3.2, rot: rand() * 6.28, obstacle: 3.2 });
  for (let i = 0; i < 26; i++) {
    const x = (rand() - 0.5) * 80, z = -30 + rand() * 70;
    if (distToRoad(graph, x, z) < 4 || Math.abs(x - riverX(z)) < 6 || obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 2)) continue;
    await place(rand() < 0.5 ? 'tree_single_A' : 'tree_single_B', x, z, { s: 2.6 + rand(), rot: rand() * 6.28, obstacle: 0.7 });
  }
  onProgress?.(0.65);

  // stepping stones along the roads (little mounds, like the reel)
  {
    const src = await load('rock_single_B');
    let geo = null, mat = null;
    src.traverse((m) => { if (m.isMesh && !geo) { geo = m.geometry; mat = m.material; } });
    const spots = [];
    for (const e of graph.edges) for (let d = 0.6; d < e.len; d += 1.25) {
      const j = e.cum.findIndex((c) => c >= d), p = e.pts[Math.max(0, j)];
      if (rand() < 0.85) spots.push([p.x + (rand() < 0.5 ? -1 : 1) * (0.5 + rand() * 0.6), p.y + (rand() - 0.5) * 0.4]);
    }
    const im = new THREE.InstancedMesh(geo, mat, spots.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    spots.forEach(([x, z], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28);
      const s = 1.6 + rand() * 1.2; sc.set(s, s * 0.6, s);
      m4.compose(new THREE.Vector3(x, heightAt(x, z) - 0.02, z), q, sc);
      im.setMatrixAt(i, m4);
    });
    im.receiveShadow = true;
    scene.add(im);
  }

  // rocks on the river banks and in the meadows
  for (let i = 0; i < 40; i++) {
    const z = -40 + rand() * 80, side = rand() < 0.5 ? -1 : 1;
    const x = i < 22 ? riverX(z) + side * (RIVER_HW + 0.6 + rand() * 1.2) : (rand() - 0.5) * 70;
    if (distToRoad(graph, x, z) < 1.8 || obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r)) continue;
    const s = 2.5 + rand() * 3;
    await place(['rock_single_C', 'rock_single_D', 'rock_single_E'][i % 3], x, z, { s, rot: rand() * 6.28, y: heightAt(x, z) - 0.05 });
    obstacles.push({ x, z, r: s * 0.16 });
  }
  for (let i = 0; i < 14; i++) {
    const z = -30 + rand() * 60, x = riverX(z) + (rand() - 0.5) * RIVER_HW * 1.4;
    if (Math.abs(z - 6) < 4) continue;
    await place(rand() < 0.5 ? 'waterlily_A' : 'waterlily_B', x, z, { s: 3.5, rot: rand() * 6.28, y: -0.27 });
  }
  onProgress?.(0.75);

  // lanterns at every stop: stone body (ASCII), warm light
  const lanternMat = new THREE.MeshStandardMaterial({ color: 0x6a6a72, roughness: 0.9 });
  const flameMat = new THREE.MeshStandardMaterial({ color: 0xffb060, emissive: 0xff8a2a, emissiveIntensity: 3.2 });
  const lanterns = [];
  for (const n of [0, 2, 5, 6, 7, 8, 9, 1]) {
    const N = NODES[n], ang = n === 0 ? 0.6 : n * 1.7;
    const rr = n === 0 ? 4.2 : 2.2;
    let lx = N.x + Math.cos(ang) * rr, lz = N.z + Math.sin(ang) * rr;
    if (n === 8) { lx = riverX(N.z) - RIVER_HW - 2.4; lz = N.z - 2.8; }   // on the west bank, not in the water
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, 0.5), lanternMat);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.9, 6), lanternMat);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.42), flameMat);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.32, 4), lanternMat);
    base.position.y = 0.12; post.position.y = 0.7; head.position.y = 1.3; cap.position.y = 1.65; cap.rotation.y = Math.PI / 4;
    for (const m of [base, post, head, cap]) { m.castShadow = true; g.add(m); }
    g.position.set(lx, heightAt(lx, lz), lz);
    const light = new THREE.PointLight(0xff9a40, 14, 11, 1.6);
    light.position.set(0, 1.35, 0);
    g.add(light);
    scene.add(g);
    obstacles.push({ x: lx, z: lz, r: 0.5 });
    lanterns.push(light);
  }
  const lamp = { value: 1 };
  updaters.push((dt, t) => lanterns.forEach((l, i) => { l.intensity = lamp.value * (13 + Math.sin(t * 7 + i * 2) * 1.2 + Math.sin(t * 13 + i) * 0.8); }));
  flameMat.userData.lamp = lamp;

  for (const n of [2, 5, 6, 7, 8, 9]) stops.push({ node: n, x: NODES[n].x, z: NODES[n].z });

  // -- cherry trees along the river (ASCII trunks, raw blossom strokes)
  const blossomPts = [];
  const cherrySpots = [[-1, -20], [1, -8], [-1, -1], [1, 14], [-1, 22], [1, 31], [-1, -30]];
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x3a2228, roughness: 1 });
  for (const [side, z] of cherrySpots) {
    const x = riverX(z) + side * (RIVER_HW + 3.4);
    const y0 = heightAt(x, z);
    const lean = side * -0.9;   // lean over the water
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, y0 - 0.2, z), new THREE.Vector3(x + lean * 0.3, y0 + 1.2, z + 0.2),
      new THREE.Vector3(x + lean * 0.8, y0 + 2.4, z - 0.1), new THREE.Vector3(x + lean * 1.4, y0 + 3.3, z)]);
    const trunk = new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 16, 0.22, 6), barkMat);
    trunk.castShadow = true; scene.add(trunk);
    const top = trunkCurve.getPoint(1);
    for (let b = 0; b < 6; b++) {
      const a = (b / 6) * Math.PI * 2 + rand();
      const len = 1.6 + rand() * 1.4;
      const end = top.clone().add(new THREE.Vector3(Math.cos(a) * len + lean * 0.4, 0.4 + rand() * 1.0, Math.sin(a) * len));
      const mid = top.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 0.35, 0));
      const br = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(top, mid, end), 8, 0.08, 5), barkMat);
      br.castShadow = true; scene.add(br);
      blossomPts.push({ c: end, r: 1.3 + rand() * 0.7 });
    }
    blossomPts.push({ c: top.clone().add(new THREE.Vector3(lean * 0.4, 1.0, 0)), r: 1.7 });
    obstacles.push({ x, z, r: 0.7 });
  }
  // blossom strokes
  {
    const per = quality.blossom, total = blossomPts.length * per;
    const g = new THREE.PlaneGeometry(0.21, 0.035);
    const off = new Float32Array(total * 3), rot = new Float32Array(total * 4), col = new Float32Array(total * 3);
    const q = new THREE.Quaternion(), e = new THREE.Euler(), cA = new THREE.Color(0xff9ec4), cB = new THREE.Color(0xffd7e6), cC = new THREE.Color(0xc4507e);
    let k = 0;
    for (const { c, r } of blossomPts) for (let i = 0; i < per; i++) {
      const u = rand() * 2 - 1, th = rand() * 6.28, rr = r * Math.cbrt(rand());
      const p = new THREE.Vector3(Math.sqrt(1 - u * u) * Math.cos(th), u * 0.6, Math.sqrt(1 - u * u) * Math.sin(th)).multiplyScalar(rr).add(c);
      off.set([p.x, p.y, p.z], k * 3);
      e.set(rand() * 6.28, rand() * 6.28, rand() * 6.28); q.setFromEuler(e); rot.set([q.x, q.y, q.z, q.w], k * 4);
      const h = (p.y - c.y) / r;
      const cc = cA.clone().lerp(h > 0 ? cB : cC, Math.abs(h) * 0.9 + rand() * 0.2);
      col.set([cc.r, cc.g, cc.b], k * 3);
      k++;
    }
    const ig = new THREE.InstancedBufferGeometry().copy(g);
    ig.instanceCount = total;
    ig.setAttribute('iOff', new THREE.InstancedBufferAttribute(off, 3));
    ig.setAttribute('iRot', new THREE.InstancedBufferAttribute(rot, 4));
    ig.setAttribute('iCol', new THREE.InstancedBufferAttribute(col, 3));
    const mesh = new THREE.Mesh(ig, rawMaterial(
      /* glsl */`attribute vec3 iOff; attribute vec4 iRot; attribute vec3 iCol; uniform float uTime; varying vec3 vC; varying float vDepth;
        vec3 qrot(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
        void main(){ vec3 p = qrot(iRot, position) + iOff;
          p.x += sin(uTime * 1.3 + iOff.z * 0.7) * 0.05; p.z += cos(uTime * 1.1 + iOff.x * 0.5) * 0.04;
          vC = iCol; vec4 mv = modelViewMatrix * vec4(p, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
      FOG_GLSL + /* glsl */` varying vec3 vC; varying float vDepth;
        void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; }
          gl_FragColor = vec4(applyFog(vC * 0.75 * mix(1.0, uLight, 0.75), vDepth), 1.0); }`,
      { side: THREE.DoubleSide }));
    mesh.userData.raw = true; mesh.frustumCulled = false;
    scene.add(mesh);
  }
  onProgress?.(0.85);

  // -- grass: thousands of swaying blades (raw)
  {
    const n = quality.grass;
    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.028, 0, 0, 0.028, 0, 0, -0.016, 0.5, 0, 0.016, 0.5, 0, 0, 1, 0], 3));
    blade.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
    const ig = new THREE.InstancedBufferGeometry().copy(blade);
    const off = new Float32Array(n * 4), rr = new Float32Array(n * 2);
    let k = 0, tries = 0;
    while (k < n && tries < n * 6) {
      tries++;
      const x = -40 + rand() * 84, z = -38 + rand() * 76;
      if (Math.abs(x - riverX(z)) < RIVER_HW + 0.7) continue;
      if (obstacles.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < (o.r * 0.9) ** 2)) continue;
      if (Math.hypot(x, z + 26) < 8 || (Math.abs(z + 26) < 3.5 && Math.abs(x) < 21)) continue;
      const dr = distToRoad(graph, x, z);
      if (dr < 0.9 || (dr < 1.6 && rand() < 0.7)) continue;
      const ds = Math.hypot(x - NODES[0].x, z - NODES[0].z + 0.95);   // clearing around the sword in the stone
      if (ds < 4.2 || (ds < 6.5 && rand() < 0.75)) continue;
      off.set([x, heightAt(x, z), z, 0.28 + rand() * 0.42], k * 4);
      rr.set([rand() * 6.28, rand()], k * 2);
      k++;
    }
    ig.instanceCount = k;
    ig.setAttribute('iOff', new THREE.InstancedBufferAttribute(off, 4));
    ig.setAttribute('iRnd', new THREE.InstancedBufferAttribute(rr, 2));
    const mesh = new THREE.Mesh(ig, rawMaterial(
      /* glsl */`attribute vec4 iOff; attribute vec2 iRnd; uniform float uTime; uniform vec3 uKnight; varying float vH; varying float vR; varying float vDepth; varying vec3 vW;
        void main(){
          float h = position.y; vH = h; vR = iRnd.y;
          float c = cos(iRnd.x), s = sin(iRnd.x);
          vec3 p = vec3(position.x * c, position.y * iOff.w, position.x * s);
          vec3 w = p + iOff.xyz;
          float wind = sin(uTime * 1.6 + iOff.x * 0.35 + iOff.z * 0.25) * 0.5 + sin(uTime * 3.7 + iOff.x * 1.3) * 0.15;
          vec2 away = iOff.xz - uKnight.xz; float kd = length(away);
          vec2 push = kd < 1.2 ? normalize(away + 1e-4) * (1.2 - kd) * 0.9 : vec2(0.0);
          w.x += (wind * 0.22 + push.x) * h * h; w.z += (wind * 0.12 + push.y) * h * h;
          vW = w; vec4 mv = viewMatrix * vec4(w, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
      FOG_GLSL + /* glsl */` varying float vH; varying float vR; varying float vDepth; varying vec3 vW;
        void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; }
          vec3 base = vec3(0.008, 0.025, 0.016);
          vec3 tip = mix(vec3(0.05, 0.17, 0.12), vec3(0.17, 0.25, 0.08), smoothstep(0.86, 0.98, vR));
          vec3 c = mix(base, tip, vH);
          float patchy = 0.55 + 0.45 * sin(vW.x * 0.21 + sin(vW.z * 0.17) * 2.0) * sin(vW.z * 0.23 + 1.3);
          c *= (0.6 + 0.5 * fract(vR * 13.7)) * (0.55 + 0.6 * patchy) * uLight;
          gl_FragColor = vec4(applyFog(c, vDepth), 1.0); }`,
      { side: THREE.DoubleSide }));
    mesh.userData.raw = true; mesh.frustumCulled = false;
    scene.add(mesh);
    env.grass = mesh;
  }

  // -- petals: fall from the blossoms and drift down the river (raw)
  {
    const n = quality.petals;
    const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(0.17, 0.13));
    const pAttr = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    pAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iP', pAttr); g.instanceCount = n;
    const P = [];
    const spawn = (p, fresh) => {
      const b = blossomPts[Math.floor(rand() * blossomPts.length)];
      p.x = b.c.x + (rand() - 0.5) * b.r * 2; p.y = b.c.y + (rand() - 0.5) * b.r; p.z = b.c.z + (rand() - 0.5) * b.r * 2;
      p.state = 0; p.age = 0; p.life = 9 + rand() * 12; p.ph = rand() * 6.28; p.spin = rand() * 6.28;
      if (fresh) {   // start the scene with petals already spread down the river
        if (rand() < 0.6) { const z = -40 + rand() * 95; p.z = z; p.x = riverX(z) + (rand() - 0.5) * RIVER_HW * 1.6; p.y = -0.27; p.state = 1; p.life = 4 + rand() * 20; }
        else p.y -= rand() * 3;
      }
    };
    for (let i = 0; i < n; i++) { const p = {}; spawn(p, true); P.push(p); }
    const mesh = new THREE.Mesh(g, rawMaterial(
      /* glsl */`attribute vec4 iP; varying float vDepth;
        void main(){ float c = cos(iP.w), s = sin(iP.w);
          vec3 v = vec3(position.x * c - position.y * s * 0.4, position.y * c * 0.6, position.x * s + position.y * c * 0.5);
          vec4 mv = modelViewMatrix * vec4(v + iP.xyz, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
      FOG_GLSL + /* glsl */` varying float vDepth;
        void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; }
          gl_FragColor = vec4(applyFog(vec3(1.25, 0.72, 0.9) * mix(1.0, uLight, 0.5), vDepth), 1.0); }`,
      { side: THREE.DoubleSide }));
    mesh.userData.raw = true; mesh.frustumCulled = false;
    scene.add(mesh);
    const arr = pAttr.array;
    updaters.push((dt, t) => {
      for (let i = 0; i < n; i++) {
        const p = P[i];
        p.age += dt;
        const inRiver = Math.abs(p.x - riverX(p.z)) < RIVER_HW;
        if (p.state === 0) {                      // falling, fluttering in the breeze
          p.x += (Math.sin(t * 1.7 + p.ph) * 0.5 + 0.35) * dt;
          p.z += (Math.cos(t * 1.3 + p.ph) * 0.35 + 0.15) * dt;
          p.y -= 0.45 * dt;
          const gy = inRiver ? -0.28 : heightAt(p.x, p.z) + 0.02;
          if (p.y <= gy) { p.y = gy; p.state = inRiver ? 1 : 2; }
        } else if (p.state === 1) {               // floating downstream with the current
          const sp = 1.1 * (1 - Math.pow(Math.abs(p.x - riverX(p.z)) / RIVER_HW, 2) * 0.6);
          const slope = riverX(p.z + 0.5) - riverX(p.z - 0.5);
          p.z += sp * dt; p.x += (slope * sp + Math.sin(t * 0.8 + p.ph) * 0.1) * dt;
          p.y = -0.27 + Math.sin(t * 2 + p.ph) * 0.01;
          const off = p.x - riverX(p.z);
          if (Math.abs(off) > RIVER_HW * 0.9) p.x = riverX(p.z) + Math.sign(off) * RIVER_HW * 0.9;
        }
        p.spin += dt * (p.state === 0 ? 3 : 0.35);
        if (p.age > p.life || p.z > 60) spawn(p, false);
        arr[i * 4] = p.x; arr[i * 4 + 1] = p.y; arr[i * 4 + 2] = p.z; arr[i * 4 + 3] = p.spin;
      }
      pAttr.needsUpdate = true;
    });
  }

  // -- fireflies (raw points, blue-white like the reel's motes)
  {
    const n = 220, a = new Float32Array(n * 3), ph = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (rand() - 0.5) * 80, z = -35 + rand() * 75; a.set([x, heightAt(x, z) + 0.3 + rand() * 1.6, z], i * 3); ph[i] = rand() * 100; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
    const pts = new THREE.Points(g, rawMaterial(
      /* glsl */`attribute float aPh; uniform float uTime; varying float vA; varying float vDepth;
        void main(){ vec3 p = position + vec3(sin(uTime * 0.4 + aPh), sin(uTime * 0.7 + aPh * 1.3) * 0.3, cos(uTime * 0.5 + aPh));
          vA = pow(max(0.0, sin(uTime * 1.2 + aPh * 3.0)), 3.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); vDepth = -mv.z; gl_PointSize = 2.0 + 30.0 / vDepth; gl_Position = projectionMatrix * mv; }`,
      FOG_GLSL + /* glsl */` varying float vA; varying float vDepth;
        void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; }
          float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard;
          gl_FragColor = vec4(vec3(0.6, 0.8, 1.6) * vA * uNight * (1.0 - d * 2.0), 1.0); }`,
      { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    pts.userData.raw = true; pts.frustumCulled = false;
    scene.add(pts);
  }
  onProgress?.(1);

  return {
    graph, obstacles, stops, clickables, ground, buildingAt,
    env: Object.assign(env, { hemi, key: moon, lamp: flameMat.userData.lamp, flameMat, ground }),
    update(dt, t) { SHARED.uTime.value = t; updaters.forEach((u) => u(dt, t)); },
  };
}

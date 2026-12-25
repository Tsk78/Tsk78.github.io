import * as THREE from 'three';
import { TEX, realify, terrainMaterial, triMaterial } from './premium.js';
import { plantForest } from './trees.js';
import { plantReeds } from './reeds.js';
import { loadPieces, plantPieces, wallSegment, pieceMesh } from './props.js';
import { rawUniforms, FG, NEAR_FADE_GLSL } from './ascii.js';
import { HEX, lin, glsl, mixed } from './palette.js';
import { loadBuildingMats, buildChurch, buildMarket, buildTower, buildMill, glass } from './buildings.js';

// ----------------------------------------------------------------- layout
// x = east, z = south (toward the camera). Units are metres; the knight is 1.8.
export const SB = 2.3;                         // KayKit building scale
const GATE_SHIFT = 0;                          // kit gate arch offset from the piece centre (m at scale 1; measured: centred)

export function riverX(z) { return 10.8 + 2.0 * Math.sin(z * 0.15 + 0.6) + 0.02 * z; }
export const RIVER_HW = 2.0;                   // water half-width

// The river rises in a pond at the foot of a cliff, fed by a waterfall.
export const POND = { x: 9.5, z: -20, r: 4.4 };
export const CLIFF = { z: POND.z - POND.r - 0.7, h: 5.6, x: POND.x };   // cliff edge line and height
export function inWater(x, z, pad = 0) {
  if (Math.hypot(x - POND.x, z - POND.z) < POND.r + pad) return true;
  return z > POND.z && Math.abs(x - riverX(z)) < RIVER_HW + pad;
}

// The bridge spans the river square-on at z = 4: a deck from bank to bank,
// arched over the water. Its ends are road nodes 10 and 11.
const BZ = 3, BX = riverX(BZ);
const BSLOPE = riverX(BZ + 0.5) - riverX(BZ - 0.5);          // dx/dz of the river here
const BL_ = Math.hypot(1, BSLOPE);
export const BRIDGE = {
  x: BX, z: BZ, dx: 1 / BL_, dz: -BSLOPE / BL_,              // unit vector along the span
  L: (2 * 4.3) / BL_, W: 2.3, rise: 0.85,
  deck(s) { const u = (2 * s) / this.L; return 0.12 + this.rise * (1 - u * u); },   // deck top height
  local(x, z) { const px = x - this.x, pz = z - this.z; return { s: px * this.dx + pz * this.dz, t: -px * this.dz + pz * this.dx }; },
};
export function onBridge(x, z, pad = 0) {
  const { s, t } = BRIDGE.local(x, z);
  return Math.abs(s) < BRIDGE.L / 2 + pad && Math.abs(t) < BRIDGE.W / 2 - 0.2 + pad;
}
const bEnd = (k) => ({ x: BX + k * BRIDGE.dx * (BRIDGE.L / 2 + 0.7), z: BZ + k * BRIDGE.dz * (BRIDGE.L / 2 + 0.7) });

export const NODES = [
  { x: 0, z: 11.5 },    // 0 start: sword in the stone
  { x: 0, z: 4.3 },     // 1 crossroads
  { x: 0, z: -8 },      // 2 castle gate          (about)
  { x: -5, z: 2.2 },    // 3 west fork
  { x: 4.3, z: 1.6 },   // 4 east fork
  { x: -10, z: -3 },    // 5 key tower            (Keyglance)
  { x: -9.4, z: 8.3 },  // 6 signal tower         (Wi-Fi fall detection)
  { x: 3.2, z: -2.6 },  // 7 market               (Mandai WildDex)
  { x: BX, z: BZ },     // 8 bridge               (TELEBOT)
  { x: 18, z: 8 },      // 9 church               (MyLifeOS)
  bEnd(-1),             // 10 west end of the bridge
  bEnd(1),              // 11 east end of the bridge
  { x: 3.4, z: -21.6 }, // 12 pond shore, under the waterfall (outside the fort, behind its back wall)
  { x: -10.6, z: -8.2 }, // 13 waypoint: past the fort's west front tower
  { x: -12.8, z: -24.4 }, // 14 waypoint: north-west of the fort, wide of the pine stand behind its west back tower
  { x: -3.6, z: -25.0 },  // 15 waypoint: north of that stand, then down to the pond shore
];
const EDGES = [[0, 1, 0], [1, 2, 0], [1, 3, 1.2], [1, 4, -1.2], [3, 5, 1.5], [3, 6, -1.5], [4, 7, 0.8], [4, 10, -0.6], [10, 8, 0], [8, 11, 0], [11, 9, 1.0], [2, 13, 2.3], [13, 14, 1.6], [14, 15, 0.3], [15, 12, 0]];

// Authored camera shots, one per stop (main.js eases into one when he stands
// at the stop, and dollies in when its card opens). face: the point the shot
// looks towards (the landmark); swing: degrees the view turns off that line,
// so the landmark sits beside him rather than behind his hat (+ swings the
// camera round to his left); pitch (degrees down), dist (m from his chest),
// fov, screen (where his chest sits, 0..1 from the top left) and lookY (pivot
// height). *P: portrait; when left out, derived in main.js (shotFor). Each is
// set so a light (the stop's lantern, lit windows, the falls, the water) sits
// behind or beside him.
export const SHOTS = {
  2: { face: [0, -13.2], swing: -24, pitch: 12, dist: 7.6, fov: 46, screen: [0.4, 0.72] },          // fort gate, lantern to his left
  5: { face: [-12.6, -5], swing: -45, pitch: 4, dist: 11, fov: 54, screen: [0.36, 0.8] },            // key tower and its flag against the sky
  6: { face: [-12.2, 10.4], swing: 45, pitch: 4, dist: 11, fov: 54, screen: [0.62, 0.8] },            // signal tower and its fire, lantern beside him
  7: { face: [6.6, -3.4], swing: 30, pitch: 12, dist: 7.0, fov: 46, screen: [0.36, 0.72] },           // market stalls, lantern beside him
  8: { face: [BX + 6, BZ], swing: -22, pitch: 15, dist: 9, fov: 46, screen: [0.42, 0.68] },         // from the west bank along the deck: the mill, the falls far behind
  9: { face: [20.8, 10.2], swing: 12, pitch: 10, dist: 7.6, fov: 48, screen: [0.38, 0.74] },          // church three-quarter, door lanterns lit
  12: { face: [9.5, -24.6], swing: 26, swingP: 8, pitch: 10, dist: 7.0, fov: 50, screen: [0.4, 0.72] },       // pond shore, the falls behind him
};

export function heightAt(x, z) {
  let h = 0.22 * Math.sin(x * 0.13 + 1) * Math.cos(z * 0.11) + 0.12 * Math.sin(x * 0.31 + z * 0.27);
  const r = Math.hypot(x * 0.8, z + 4.3);
  const d = Math.abs(x - riverX(z));
  // rising edge of the valley, cut by the river's gorge on its way south
  h += Math.max(0, r - 22) * 0.2 * (z > 0 ? THREE.MathUtils.smoothstep(d, 2.5, 7) : 1);
  let dip = 0;
  if (d < 4) dip = (1 - THREE.MathUtils.smoothstep(d, 1.2, 4)) * THREE.MathUtils.smoothstep(z, POND.z - 1, POND.z + 2);
  const dp = Math.hypot(x - POND.x, z - POND.z);
  if (dp < POND.r + 2.6) dip = Math.max(dip, 1 - THREE.MathUtils.smoothstep(dp, POND.r - 0.9, POND.r + 2.6));
  h -= dip * 1.0;
  // the cliff behind the pond, with a rocky ridge either side
  const side = 1 - THREE.MathUtils.smoothstep(Math.abs(x - CLIFF.x), 6.5, 11.5);
  h += (1 - THREE.MathUtils.smoothstep(z, CLIFF.z - 1.6, CLIFF.z + 1.4)) * side * CLIFF.h;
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
  uFogColor: { value: lin('indigo') },
  uFogDensity: { value: 0.016 },
  uKnight: { value: new THREE.Vector3() },
  uKnightHead: { value: new THREE.Vector3() },             // grass parts round the feet-to-head capsule
  // day/night (driven by js/daynight.js)
  uLight: { value: 1 },                                   // brightness of raw things (grass, blossom, water)
  uNight: { value: 1 },                                   // 1 = full night: stars, fireflies
  uSkyTop: { value: lin('indigo') },
  uSkyHorizon: { value: mixed('indigo', 'haze', 0.6) },
  uSunDir: { value: new THREE.Vector3(0, -1, 0) },
  uSunCol: { value: new THREE.Color(0, 0, 0) },
  uMoonDir: { value: new THREE.Vector3(0.2, 0.7, -0.7) },     // the moon as the water reflects it
  uRain: { value: 0.3 },                                     // share of the river grid with falling drops
  uWaterCol: { value: lin('teal').multiplyScalar(1.2) },   // look v2 water glyphs: luminous teal (set by js/daynight.js)
  uWaterDeep: { value: lin('tealDeep').multiplyScalar(2.4) }, // look v2: the dark water between them
  uPathGlow: { value: 1 },                                   // moonlit gravel on the roads at night
};
// ripple rings on the river: petals landing, splashes (x, z, start time, strength)
const RIPS = Array.from({ length: 24 }, () => new THREE.Vector4(0, 0, -99, 0));
let ripI = 0;
const FOAM = new THREE.Vector3(POND.x, CLIFF.z + 2.1, 2.6);          // where the waterfall churns the pond (x, z, radius)
// whitewater spots on the river (x, z, radius), unused ones far away
const WW = Array.from({ length: 12 }, () => new THREE.Vector3(-999, -999, 0));
let wwN = 0;
function addWhitewater(x, z, r) { if (wwN < WW.length) WW[wwN++].set(x, z, r); }
// where the koi gather (x, z, 0..1): toward him when he stands on the pond's shore
const KOI = new THREE.Vector3(POND.x, POND.z, 0);
export function addRipple(x, z, strength = 1) { RIPS[ripI].set(x, z, SHARED.uTime.value, strength); ripI = (ripI + 1) % RIPS.length; }
function rawMaterial(vertex, fragment, extra = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uMask: rawUniforms.uMask, uTime: SHARED.uTime, uFogColor: SHARED.uFogColor, uFogDensity: SHARED.uFogDensity, uKnight: SHARED.uKnight, uKnightHead: SHARED.uKnightHead,
      uLight: SHARED.uLight, uNight: SHARED.uNight, uSkyTop: SHARED.uSkyTop, uSkyHorizon: SHARED.uSkyHorizon, uSunDir: SHARED.uSunDir, uSunCol: SHARED.uSunCol,
      uGlyphs: rawUniforms.uGlyphs, tGlyphA: rawUniforms.tGlyphA, uGAN: rawUniforms.uGAN, tSceneDepth: rawUniforms.tSceneDepth, uScreen: rawUniforms.uScreen },
    vertexShader: vertex, fragmentShader: fragment, side: extra.side ?? THREE.FrontSide,
    transparent: !!extra.transparent, depthWrite: extra.depthWrite ?? true, blending: extra.blending ?? THREE.NormalBlending,
  });
}
// look v2 glyph particles: an atlas glyph per particle, depth-tested by hand
// against the scene (they draw after the ASCII composite, see AsciiPass.fxScene)
const GFX_GLSL = /* glsl */`
  uniform float uGlyphs, uGAN; uniform sampler2D tGlyphA, tSceneDepth; uniform vec2 uScreen;
  float gGlyph(float gi, vec2 f) { return texture2D(tGlyphA, vec2((gi + clamp(f.x, 0.0, 1.0)) / uGAN, 1.0 - clamp(f.y, 0.0, 1.0))).r; }
  bool gHidden() { return gl_FragCoord.z > texture2D(tSceneDepth, gl_FragCoord.xy / uScreen).x + 2e-5; }
`;
const FOG_GLSL = /* glsl */`
  uniform vec3 uFogColor; uniform float uFogDensity; uniform float uMask; uniform float uLight; uniform float uNight;
  vec3 applyFog(vec3 c, float depth) { float f = 1.0 - exp(-uFogDensity * uFogDensity * depth * depth); return mix(c, uFogColor, clamp(f, 0.0, 1.0)); }`;

// look v2 pond: a planar mirror. The scene is rendered again from the camera
// reflected in the water plane (an oblique near plane clips what lies under
// the water) into a small target that the pond shader reads through uMat.
function makeMirror(planeY, res = 0.5) {
  const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType });
  const cam = new THREE.PerspectiveCamera();
  const n = new THREE.Vector3(0, 1, 0), mp = new THREE.Vector3(), cp = new THREE.Vector3(), view = new THREE.Vector3(), look = new THREE.Vector3(), target = new THREE.Vector3();
  const rot = new THREE.Matrix4(), plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4(), sz = new THREE.Vector2();
  const u = { tMirror: { value: rt.texture }, uMirrorMat: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 } };
  function render(renderer, scene, camera, at, hide, extra = []) {
    if (!res) { u.uMirrorOn.value = 0; return; }   // off: the pond keeps its drifting glyphs, koi and sky glint
    mp.set(at.x, planeY, at.z); cp.setFromMatrixPosition(camera.matrixWorld);
    view.subVectors(mp, cp);
    if (view.dot(n) > 0) { u.uMirrorOn.value = 0; return; }   // camera under the water plane
    view.reflect(n).negate().add(mp);
    rot.extractRotation(camera.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(rot).add(cp);
    target.subVectors(mp, look).reflect(n).negate().add(mp);
    cam.position.copy(view); cam.up.set(0, 1, 0).applyMatrix4(rot).reflect(n); cam.lookAt(target);
    cam.far = camera.far; cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    u.uMirrorMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    plane.setFromNormalAndCoplanarPoint(n, mp).applyMatrix4(cam.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = cam.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
    renderer.getDrawingBufferSize(sz);
    const w = Math.max(2, Math.round(sz.x * res)), h = Math.max(2, Math.round(sz.y * res));
    if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    const prevRT = renderer.getRenderTarget(), prevShadow = renderer.shadowMap.autoUpdate;
    const vis = hide.filter((o) => o && o.visible);
    vis.forEach((o) => { o.visible = false; });
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(rt); renderer.clear();
    renderer.render(scene, cam);
    // overlays that live outside the scene (the waterfall) are drawn in too
    if (extra.length) {
      const ac = renderer.autoClear; renderer.autoClear = false;
      for (const o of extra) if (o.visible) renderer.render(o, cam);
      renderer.autoClear = ac;
    }
    renderer.setRenderTarget(prevRT);
    renderer.shadowMap.autoUpdate = prevShadow;
    vis.forEach((o) => { o.visible = true; });
    u.uMirrorOn.value = 1;
  }
  return { u, render, cam };
}

// the bridge: a timber deck on stone piers, arched over the river
function buildBridge(stops, clickables, buildingAt) {
  const B = BRIDGE, g = new THREE.Group();
  const wood = triMaterial('planks', { scale: 0.7, color: 0xb59a82, rough: 0.82 });
  const stone = triMaterial('blocks', { scale: 0.55, color: 0xbab2a6, rough: 0.9 });
  const N = 14, seg = B.L / N;
  for (let i = 0; i < N; i++) {
    const s0 = -B.L / 2 + i * seg, s1 = s0 + seg, y0 = B.deck(s0), y1 = B.deck(s1);
    const len = Math.hypot(seg, y1 - y0) + 0.03, pitch = Math.atan2(y1 - y0, seg);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(B.W, 0.28, len), wood);
    deck.position.set(0, (y0 + y1) / 2 - 0.14, (s0 + s1) / 2); deck.rotation.x = -pitch;
    g.add(deck);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, len), wood);
      rail.position.set(side * (B.W / 2 - 0.08), (y0 + y1) / 2 + 0.62, (s0 + s1) / 2); rail.rotation.x = -pitch;
      g.add(rail);
      if (i % 2 === 0) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.7, 0.18), wood);
        post.position.set(side * (B.W / 2 - 0.08), y0 + 0.3, s0 + 0.05);
        g.add(post);
      }
    }
  }
  // stone piers where the deck meets each bank, and a pair in the water
  for (const s of [-B.L / 2 + 0.5, B.L / 2 - 0.5, -B.L * 0.17, B.L * 0.17]) {
    const top = B.deck(s) - 0.28, h = top + 1.0;
    const pier = new THREE.Mesh(new THREE.BoxGeometry(B.W + 0.3, h, 0.7), stone);
    pier.position.set(0, top - h / 2, s);
    g.add(pier);
  }
  g.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  g.rotation.y = Math.atan2(B.dx, B.dz);
  g.position.set(B.x, 0, B.z);
  g.userData.stop = 8; clickables.push(g); buildingAt[8] = { x: B.x, z: B.z };
  return g;
}

// ----------------------------------------------------------------- world
export async function buildWorld(scene, loader, quality, onProgress) {
  const graph = buildGraph();
  const env = {};
  const obstacles = [];   // {x, z, r}
  const stops = [];
  const updaters = [];
  const world_extra = {};
  const clickables = [];
  const buildingAt = {};
  const TEX_ON = !!TEX.grass;

  scene.background = lin('ink');
  scene.fog = new THREE.FogExp2(HEX.indigo, 0.016);

  // lights: cool moonlight + dim sky fill; warm lanterns are added per stop
  const hemi = new THREE.HemisphereLight(HEX.moon, HEX.soil, 0.75);   // colours set by js/daynight.js
  scene.add(hemi);
  const moon = new THREE.DirectionalLight(HEX.moon, 2.2);
  moon.position.set(22, 40, 34);
  moon.castShadow = true;
  moon.shadow.mapSize.set(quality.shadow, quality.shadow);
  Object.assign(moon.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 1, far: 140 });
  moon.shadow.bias = -0.0008; moon.shadow.normalBias = 0.04;
  scene.add(moon);

  // -- terrain with the river channel and dirt roads painted in
  const SIZE = 110, SEG = quality.terrainSeg;
  const tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position, colors = new Float32Array(pos.count * 3), pathA = new Float32Array(pos.count), splat = new Float32Array(pos.count * 2);
  const grassC = mixed('moss', 'ink', 0.45), dirt = new THREE.Color(0x76654c), mud = new THREE.Color(0x2a2a30);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
    const c = grassC.clone().multiplyScalar(0.8 + 0.4 * Math.sin(x * 0.7) * Math.cos(z * 0.5));
    if (Math.abs(x) < 45 && Math.abs(z) < 40) {
      const dr = distToRoad(graph, x, z);
      if (dr < 1.6) { const k = 1 - THREE.MathUtils.smoothstep(dr, 0.55, 1.4); c.lerp(dirt, k); pathA[i] = k; }
    }
    const dv = z > POND.z ? Math.abs(x - riverX(z)) : 99, dpo = Math.hypot(x - POND.x, z - POND.z) - POND.r + 1.8;
    const dw = Math.min(dv, dpo);
    if (dw < 3.2) c.lerp(mud, 1 - THREE.MathUtils.smoothstep(dw, 1.5, 3.2));
    // bare rock on the cliff face
    const slope = heightAt(x, z - 0.5) - heightAt(x, z + 0.5);
    if (slope > 0.6) c.lerp(new THREE.Color(0x5c606b), Math.min(1, (slope - 0.6) * 1.5));
    splat[i * 2] = dw < 3.4 ? 1 - THREE.MathUtils.smoothstep(dw, 1.2, 3.4) : 0;
    splat[i * 2 + 1] = slope > 0.45 ? Math.min(1, (slope - 0.45) * 1.6) : 0;
    if (TEX_ON) {   // with real textures the colour only carries broad variation (and, later, contact shadow)
      const v = 0.86 + 0.14 * Math.sin(x * 0.13 + Math.sin(z * 0.09) * 2.0) * Math.cos(z * 0.11) + 0.06 * Math.sin(x * 0.7) * Math.cos(z * 0.5);
      c.setRGB(v, v * (0.98 + 0.04 * Math.sin(z * 0.05)), v * 0.97);
    }
    colors.set([c.r, c.g, c.b], i * 3);
  }
  tg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  tg.setAttribute('aPath', new THREE.BufferAttribute(pathA, 1));
  tg.setAttribute('aSplat', new THREE.BufferAttribute(splat, 2));
  tg.computeVertexNormals();
  const groundMat = TEX_ON ? terrainMaterial(SHARED) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  // roads glow faintly, like moonlit gravel, so they read at night
  if (!TEX_ON) groundMat.onBeforeCompile = (sh) => {
    sh.uniforms.uPathGlow = SHARED.uPathGlow;
    sh.vertexShader = 'attribute float aPath;\nvarying float vPath;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPath = aPath;');
    sh.fragmentShader = 'uniform float uPathGlow;\nvarying float vPath;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance += ' + glsl('bone', 0.06) + ' * vPath * uPathGlow;');
  };
  const ground = new THREE.Mesh(tg, groundMat);
  ground.receiveShadow = true;
  ground.name = 'ground';
  ground.userData.ground = true;   // the ASCII mask marks the ground and its roads
  scene.add(ground);
  onProgress?.(0.1);

  // -- river water: the one surface drawn in ASCII. Its colour pass does not
  // hold a colour but data for the composite (js/ascii.js), which picks the
  // glyph from it:
  //   r = raindrop / ripple ring (its size picks . o O 0)
  //   g = flowing streak (- ~ =)
  //   b = brightness: sky, moon and sun reflected off the surface
  //   a = fog
  {
    const g = new THREE.BufferGeometry();
    const v = [], uv = [], idx = [];
    let i = 0;
    for (let z = POND.z + 1; z <= 55; z += 0.5, i++) {
      const x = riverX(z), w = RIVER_HW + 0.5;
      v.push(x - w, -0.3, z, x + w, -0.3, z); uv.push(0, z, 1, z);
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    // look v2 (rawUniforms.uGlyphs = 1): the water draws its own glyphs in
    // its own space and outputs real colour, which the composite passes
    // through. River and stream: sparse cyan glyphs riding lanes of current
    // (each lane at its own speed, faster mid-stream), brightest along slow
    // bands of highlight that drift downstream and bloom, over dark water.
    // Pond: a dark mirror of the scene (printed as dim glyphs), koi, foam where
    // the fall lands. Look v1 keeps the data channels described above.
    // phones: no mirror (it draws the whole scene again every other frame,
    // about +60 % triangles at the pond); ?mirror=1 brings it back at a third of the resolution
    const mirror = makeMirror(-0.29, quality.grass < 1e5 ? (/[?&]mirror=1/.test(location.search) ? 0.33 : 0) : 0.5);
    // whitewater spots (x, z, radius): the bridge piers and the mill wheel now,
    // rocks that reach into the current once they are placed (see the spray block)
    for (const sp of [-BRIDGE.L * 0.17, BRIDGE.L * 0.17]) addWhitewater(BRIDGE.x + BRIDGE.dx * sp, BRIDGE.z + BRIDGE.dz * sp, 0.55);
    addWhitewater(riverX(-1) + RIVER_HW - 0.45, -1, 0.6);
    const makeWaterMat = (flow, wid = 2 * (RIVER_HW + 0.5), pond = 0) => new THREE.ShaderMaterial({
      uniforms: { uTime: SHARED.uTime, uFogDensity: SHARED.uFogDensity, uFogColor: SHARED.uFogColor, uLight: SHARED.uLight, uNight: SHARED.uNight,
        uSkyTop: SHARED.uSkyTop, uSkyHorizon: SHARED.uSkyHorizon, uSunDir: SHARED.uSunDir, uSunCol: SHARED.uSunCol,
        uMoonDir: SHARED.uMoonDir, uRain: SHARED.uRain, uRip: { value: RIPS }, uFlow: { value: flow }, uFoam: { value: FOAM },
        uGlyphs: rawUniforms.uGlyphs, tGlyphA: rawUniforms.tGlyphA, uGAN: rawUniforms.uGAN, uScreen: rawUniforms.uScreen, uCellPx: rawUniforms.uCellPx,
        uWaterCol: SHARED.uWaterCol, uWaterDeep: SHARED.uWaterDeep, uWid: { value: wid }, uPond: { value: pond },
        uPondC: { value: new THREE.Vector2(POND.x, POND.z) }, uWW: { value: WW }, uWWOn: { value: flow > 0.5 && wid > 3 ? 1 : 0 },
        uKoi: { value: KOI },
        // only the pond reads the mirror (the river is drawn into it)
        ...(pond ? mirror.u : { tMirror: { value: null }, uMirrorMat: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 } }) },
      vertexShader: /* glsl */`uniform mat4 uMirrorMat; varying vec2 vUv; varying float vDepth; varying vec3 vW; varying vec4 vMirror;
        void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vMirror = uMirrorMat * w; vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */`
        uniform float uTime, uFogDensity, uLight, uNight, uRain;
        uniform vec3 uSkyTop, uSkyHorizon, uSunDir, uSunCol, uMoonDir, uFogColor, uWaterCol, uWaterDeep;
        uniform vec4 uRip[24];
        uniform float uFlow; uniform vec3 uFoam; uniform vec3 uWW[12]; uniform float uWWOn;
        uniform vec3 uKoi;
        uniform float uGlyphs, uGAN, uWid, uPond, uMirrorOn; uniform sampler2D tGlyphA, tMirror; uniform vec2 uScreen, uCellPx, uPondC;
        varying vec2 vUv; varying float vDepth; varying vec3 vW; varying vec4 vMirror;
        float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.1 + 3.7) + 0.15 * vnoise(p * 4.3 + 1.3); }
        float lum(vec3 c){ return dot(c, vec3(0.3, 0.59, 0.11)); }
        // one atlas glyph at cell position f (0..1, outside = blank); gx, gy are
        // the screen derivatives of the cell coordinates (for the mip level)
        float wGlyph(float gi, vec2 f, vec2 gx, vec2 gy) {
          if (f.x < 0.0 || f.x > 1.0 || f.y < 0.0 || f.y > 1.0) return 0.0;
          return textureGrad(tGlyphA, vec2((gi + f.x) / uGAN, 1.0 - f.y), vec2(gx.x / uGAN, -gx.y), vec2(gy.x / uGAN, -gy.y)).r;
        }
        // a glyph scaled by s and nudged by o inside its cell
        float jGlyph(float gi, vec2 g, vec2 gx, vec2 gy, float s, vec2 o) {
          return wGlyph(gi, (fract(g) - 0.5 - o) / s + 0.5, gx / s, gy / s);
        }
        void main(){
          float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);

          // raindrops: each cell of a world grid may hold a drop that lands,
          // spreads and fades; its age picks a growing glyph
          // churned white water where the waterfall lands
          float fk = 1.0 - smoothstep(uFoam.z * 0.3, uFoam.z, length(vW.xz - uFoam.xy));
          float drop = 0.0;
          vec2 cell = floor(vW.xz / vec2(0.11, 0.16));
          float hh = h21(cell);
          float cyc = uTime * (0.55 + hh * 0.6) * (1.0 + 2.5 * fk) + hh * 9.0;
          float age = fract(cyc);
          // a different scatter of cells catches a drop each cycle; each drop
          // is about one glyph that grows . o O 0 and is gone
          if (h21(cell + floor(cyc) * 1.37) < mix(uRain * 0.22, 0.8, fk) && age < 0.85) drop = 0.22 + 0.78 * age / 0.85;

          // larger rings: petals landing and splashes
          float ring = 0.0;
          for (int k = 0; k < 24; k++) {
            float age = uTime - uRip[k].z;
            if (age < 0.0 || age > 2.4) continue;
            float d = length(vW.xz - uRip[k].xy);
            float r = 0.15 + age * 0.75;
            float band = 1.0 - smoothstep(0.0, 0.09, abs(d - r));
            float band2 = 1.0 - smoothstep(0.0, 0.07, abs(d - r * 0.55));
            ring = max(ring, max(band, band2 * 0.8) * (1.0 - age / 2.4) * uRip[k].w);
          }

          // flowing streaks, carried downstream (+z)
          float fl = vW.z - uTime * 1.05 * uFlow;
          float s1 = sin(fl * 2.3 + sin(vUv.x * 9.0 + uTime * 0.6) * 1.3) * 0.5 + 0.5;
          float s2 = sin(fl * 5.1 - vUv.x * 12.0 + 1.7) * 0.5 + 0.5;
          float lane = step(0.5, h21(vec2(floor(vUv.x * 12.0), floor(fl * 2.5))));
          float streak = pow(s1 * s2, 2.2) * lane * edge * min(1.0, uFlow * 1.5);
          streak = max(streak, (1.0 - edge) * 0.55 * step(0.6, h21(floor(vW.xz * 4.0) + floor(uTime * 3.0))));   // chop at the banks

          // reflection of the sky, the moon and the sun
          vec3 V = normalize(vW - cameraPosition);
          vec3 N = normalize(vec3((vnoise(vW.xz * 1.7 + uTime * 0.4) - 0.5) * 0.08 + ring * 0.12, 1.0, (vnoise(vW.xz * 1.3 - uTime * 0.3) - 0.5) * 0.08 + drop * 0.1));
          vec3 R = reflect(V, N);
          float sky = mix(lum(uSkyHorizon), lum(uSkyTop), smoothstep(0.0, 0.6, R.y)) * 2.2;
          vec3 md = normalize(uMoonDir);
          float ang = acos(clamp(dot(R, md), -1.0, 1.0));
          const float MR = 0.2;
          vec3 mu = normalize(cross(md, vec3(0.0, 1.0, 0.0))), mvv = cross(mu, md);
          vec2 mp = vec2(dot(R, mu), dot(R, mvv)) / MR;
          float disc = 1.0 - smoothstep(MR * 0.94, MR, ang);
          float moon = disc * (0.55 + 0.6 * fbm(mp * 2.6 + 4.0)) + exp(-ang * 4.0) * 0.22;
          float sun = pow(max(dot(R, normalize(uSunDir)), 0.0), 60.0) * lum(uSunCol) * 1.6;
          float br = 0.02 + sky * 0.6 + moon * uNight * 0.95 + sun + (1.0 - uNight) * 0.2;
          br *= mix(0.55, 1.0, edge);
          br += fk * 0.35;

          float f = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
          if (uGlyphs < 0.5) { gl_FragColor = vec4(max(drop, ring > 0.25 ? 0.42 : 0.0), streak, br, clamp(f, 0.0, 1.0)); return; }

          // ---- look v2 ----
          // glyph cells grow in powers of two with distance, so far water keeps
          // whole glyphs (about 9 px across) instead of noise
          vec3 wx = dFdx(vW), wy = dFdy(vW);
          float mpp = sqrt(length(cross(wx, wy)));
          float lod = exp2(max(0.0, ceil(log2(9.0 * mpp / 0.13))));
          float glint = disc * uNight + clamp(sun * 2.0, 0.0, 1.0);    // moon / sun path on the water
          vec3 col;
          vec3 cyan = uWaterCol;
          if (uPond < 0.5) {
            // a luminous current of upright glyphs: columns across the channel
            // (one lane each), each streaming downstream at its own speed,
            // fastest and brightest mid-channel, with whitewater where it
            // breaks on rocks and piers
            float ac = vUv.x * uWid;                                  // metres across the channel
            float rlod = exp2(max(0.0, ceil(log2(8.0 * mpp / 0.085))));  // (finer cells than the pond's, still whole glyphs of 8 px or more)
            vec2 csz = vec2(0.085, 0.13) * rlod;                       // cell: across, along the flow
            float ln = floor(ac / csz.x);
            float lm = 1.0 - abs((ln + 0.5) * csz.x / uWid - 0.5) * 2.0;    // the lane's distance from the banks (1 mid-channel)
            float spd = uFlow * (0.5 + 0.75 * lm) * (0.8 + 0.4 * h21(vec2(ln, 3.1 + rlod)));   // 0.5 m/s at the banks, about 1.2 mid-channel
            float al = (vW.z - uTime * spd) / csz.y + h21(vec2(ln, 7.7 + rlod)) * 31.0;
            vec2 g = vec2(ac / csz.x, -al);                           // glyph up = upstream (up the screen)
            vec2 gx = vec2(dFdx(ac) / csz.x, -wx.z / csz.y), gy = vec2(dFdy(ac) / csz.x, -wy.z / csz.y);
            vec2 c = floor(g);
            float hc = h21(c + vec2(rlod * 13.1, ln * 0.37));
            // threads of highlight, long along the current and drifting with it
            float hl = fbm(vec2(ac * 1.3 + 0.4 * sin(vW.z * 0.21), (vW.z - uTime * uFlow * 0.9) * 0.16));
            float band = smoothstep(0.42, 0.72, hl) * edge;
            // slow dark eddies between the threads, so the current has black in it
            float eddy = smoothstep(0.25, 0.5, fbm(vec2(ac * 0.9 + 7.0, (vW.z - uTime * uFlow * 0.7) * 0.32)));
            // whitewater: rocks, piers and the mill wheel break the current; the
            // churn trails downstream (+z)
            float ww = 0.0;
            for (int k = 0; k < 12; k++) {
              vec2 d = vW.xz - uWW[k].xy;
              d.y = d.y > 0.0 ? d.y / 3.0 : d.y * 1.4;
              ww = max(ww, 1.0 - smoothstep(uWW[k].z * 0.6, uWW[k].z + 0.55, length(d)));
            }
            ww *= step(0.5, uWWOn) * (0.75 + 0.25 * sin(uTime * 7.0 + vW.z * 5.0));
            float core = lm * lm;
            float dens = (0.3 + 0.3 * core + 0.55 * band) * mix(0.35, 1.0, eddy) * edge + glint * 0.5 + fk * 0.6 + ww * 0.9;
            float on = step(hc, dens);
            float k = floor(fract(hc * 53.17) * 10.0);
            // ~ - = mid-stream, bubbles o 0 . : toward the banks
            float gi = lm > 0.45 ? (k < 2.0 ? 17.0 : k < 3.0 ? 5.0 : k < 5.0 ? 6.0 : k < 7.0 ? 14.0 : k < 9.0 ? 16.0 : 1.0)
                                 : (k < 1.0 ? 17.0 : k < 4.0 ? 14.0 : k < 6.0 ? 16.0 : k < 8.0 ? 1.0 : k < 9.0 ? 3.0 : 6.0);
            float wwOn = step(fract(hc * 37.3), ww);
            gi = wwOn > 0.5 ? (k < 4.0 ? 14.0 : k < 7.0 ? 15.0 : 16.0) : gi;   // whitewater: o O 0
            float sc = 0.85 + 0.15 * fract(hc * 17.3);
            vec2 off = (vec2(fract(hc * 7.1), fract(hc * 3.3)) - 0.5) * (1.0 - sc);
            float gl = jGlyph(gi, g, gx, gy, sc, off) * on;
            vec2 hq = (fract(g) - 0.5 - off) * vec2(1.0, 0.75);
            float halo = on * exp(-dot(hq, hq) * 14.0);                // a soft glow under each glyph, so the current reads as light
            float tw = 0.7 + 0.3 * sin(uTime * (2.0 + 3.0 * fract(hc * 11.0)) + hc * 40.0);
            // the centre channel rides past the bloom threshold, the banks stay dim
            vec3 ink = cyan * (0.38 + 1.05 * core + 1.5 * band * band + 0.8 * glint) * tw;
            if (fract(hc * 91.7) < 0.06 + glint * 0.4) ink = mix(ink, mix(${glsl('bone')}, ${glsl('teal')}, 0.3) * 1.25 * (0.7 + 0.9 * band + 0.6 * glint), 0.8);   // bone-white foam specks
            ink = mix(ink, ${glsl('bone', 1.35)} * (0.8 + 0.4 * ww), wwOn);
            // (the channel glows faintly under its glyphs, more so from afar, so it still reads as water)
            col = uWaterDeep * 0.5 + cyan * (0.004 + 0.02 * core + 0.04 * band * band + 0.03 * glint + 0.04 * smoothstep(1.0, 4.0, 9.0 * mpp / 0.13)) + ${glsl('haze')} * sky * 0.06;
            col += ${glsl('bone')} * ww * 0.04;
            col += ink * (gl + halo * 0.16);
            col *= mix(0.3, 1.0, edge);
          } else {
            // the pond: a dark mirror
            vec2 pl = vW.xz - uPondC;
            vec3 base = uWaterDeep * 0.6;
            vec2 rip = vec2(vnoise(vW.xz * 2.3 + uTime * 0.3), vnoise(vW.xz * 2.1 - uTime * 0.25)) - 0.5;
            vec2 muv = vMirror.xy / vMirror.w + rip * 0.006 + ring * 0.012;
            vec3 refl;
            if (uMirrorOn > 0.5) {
              // the reflection, printed as dim glyphs on the composite's grid
              vec2 cu = uCellPx / uScreen;
              vec2 gq = muv / cu;
              vec2 cc = (floor(gq) + 0.5) * cu;
              vec3 rc = texture2D(tMirror, cc).rgb;
              vec2 fq = fract(gq);
              vec2 dqx = dFdx(gq), dqy = dFdy(gq);
              if (dqx.x < 0.0) fq.x = 1.0 - fq.x;
              if (dqy.y < 0.0) fq.y = 1.0 - fq.y;
              float l = lum(rc) * 3.4;
              float lv = l / (1.0 + l);
              float t = clamp((lv - 0.55) / 0.45, 0.0, 1.0);   // the sky stays dark; the fall, the moon and lit things print
              float gi = clamp(floor(pow(t, 1.2) * 13.0 + 0.5), 0.0, 13.0);
              vec3 hue = rc / max(max(rc.r, max(rc.g, rc.b)), 1e-4);
              float g0 = wGlyph(gi, fq, vec2(abs(dqx.x), 0.0), vec2(0.0, abs(dqy.y)));
              refl = texture2D(tMirror, muv).rgb * 0.018 + mix(hue, cyan, 0.3) * 0.6 * sqrt(t) * g0;
            } else {
              refl = ${glsl('haze', 2.0)} * sky * 0.3 + cyan * glint * 0.5;
            }
            col = base + refl * mix(0.45, 1.0, smoothstep(0.0, 0.25, vUv.x));
            // slow cyan glyphs drifting toward the outlet (upright on screen)
            vec2 gp = vec2(pl.x, -(pl.y - uTime * 0.12)) / (vec2(0.24, 0.36) * lod);
            float hp = h21(floor(gp) + lod * 7.0);
            vec2 gpx = vec2(wx.x, -wx.z) / (vec2(0.24, 0.36) * lod), gpy = vec2(wy.x, -wy.z) / (vec2(0.24, 0.36) * lod);
            float pr = length(pl) / ${(POND.r).toFixed(2)};
            float pd = 0.1 + 0.16 * smoothstep(0.5, 1.0, pr);           // a little livelier toward the shore
            float gl = jGlyph(hp < 0.02 ? 17.0 : hp < 0.05 ? 14.0 : hp < 0.09 ? 5.0 : 1.0, gp, gpx, gpy, 0.6, vec2(0.0)) * step(hp, pd);
            col += cyan * 0.9 * gl * (0.6 + 0.4 * sin(uTime * 1.7 + hp * 50.0));
            // koi: long bodies printed with 8 0 o scales, vermilion and bone,
            // circling slowly; when he stands on the shore they gather toward him
            vec2 dpx = dFdx(pl), dpy = dFdy(pl);
            vec2 kt = uKoi.xy - uPondC;
            for (int i = 0; i < 6; i++) {
              float fi = float(i), s = h21(vec2(fi, 4.2));
              float dir = mod(fi, 2.0) < 0.5 ? 1.0 : -1.0;
              float a = uTime * (0.1 + 0.05 * s) * dir + fi * 1.7;
              float rr = mix(1.1 + 1.4 * s + 0.25 * sin(uTime * 0.21 + fi), 0.55 + 0.6 * s, uKoi.z);
              vec2 oc = mix(vec2(0.0, 0.5), kt, uKoi.z);
              vec2 ctr = oc + vec2(cos(a) * rr, sin(a) * rr * 0.85);
              vec2 hd = normalize(vec2(-sin(a) * rr, cos(a) * rr * 0.85) * dir);
              vec2 d = pl - ctr;
              float L = 0.95 + 0.3 * s;
              float u = dot(d, -hd) / L;                                // 0 head .. 1 tail
              if (u < -0.1 || u > 1.3) continue;
              float v = dot(d, vec2(-hd.y, hd.x)) / L;
              v += sin(u * 4.0 - uTime * 5.0 * (0.8 + s)) * 0.07 * u * u;   // the body undulates, most at the tail
              float w = 0.36 * sqrt(clamp(u + 0.04, 0.0, 1.0)) * pow(clamp(1.0 - u, 0.0, 1.0), 1.25);
              w = max(w, u > 0.86 ? 0.24 * (u - 0.86) / 0.37 : 0.0);        // tail fin
              if (abs(v) > w || u > 1.25) continue;
              vec2 kg = vec2(v / 0.075, -u * 8.0);                       // upright glyphs, heads toward the fish's head
              float kh = h21(floor(kg) + fi * 9.1);
              float kgi = kh < 0.4 ? 28.0 : kh < 0.7 ? 27.0 : kh < 0.9 ? 25.0 : 16.0;   // scales: 8 0 o 0
              vec2 nx = vec2(-hd.y, hd.x) / (L * 0.075), ay = hd * 8.0 / L;
              float kgl = wGlyph(kgi, fract(kg), vec2(dot(dpx, nx), dot(dpx, ay)), vec2(dot(dpy, nx), dot(dpy, ay)));
              float pat = step(0.5, vnoise(vec2(u * 3.5, v * 14.0) + fi * 11.0)) * step(0.15, s);
              vec3 kc = mix(${glsl('bone', 1.2)}, ${glsl('vermilion', 1.4)}, pat);   // koi: bone and vermilion
              float edgeK = smoothstep(w, w * 0.6, abs(v));                  // the body's rim prints a little brighter
              col = mix(col, kc * 0.07 + uWaterDeep, 0.8) + kc * (0.5 + 0.4 * (1.0 - u)) * kgl * (0.85 + 0.3 * (1.0 - edgeK));
            }
          }
          // churned white water where the fall lands
          if (fk > 0.0) {
            vec2 fg = vW.xz / (vec2(0.2, 0.26) * lod) + vec2(0.0, uTime * 1.5);
            float hf = h21(floor(fg) + floor(uTime * 6.0 + h21(floor(fg)) * 3.0));
            float fsc = 0.45 + 0.5 * fract(hf * 13.7);
            vec2 fo = (vec2(fract(hf * 7.3), fract(hf * 3.9)) - 0.5) * (1.0 - fsc);
            float fgl = jGlyph(hf < 0.08 ? 16.0 : hf < 0.2 ? 14.0 : hf < 0.35 ? 2.0 : 1.0, fg, vec2(wx.x, wx.z) / (0.2 * lod), vec2(wy.x, wy.z) / (0.26 * lod), fsc, fo);
            col += ${glsl('moon', 1.5)} * (fk * 0.1 + fgl * step(hf, 0.5 * fk) * 1.5 * fk);
          }
          // raindrops (coarser than look v1's) and rings
          vec2 rg = vW.xz / (0.3 * lod);
          float rh = h21(floor(rg) + 17.0), rc2 = uTime * (0.6 + rh * 0.5) + rh * 9.0, rag = fract(rc2);
          if (h21(floor(rg) + floor(rc2) * 1.37) < uRain * 0.12) {
            float rgi = rag < 0.25 ? 1.0 : rag < 0.5 ? 14.0 : rag < 0.75 ? 15.0 : 16.0;
            col += cyan * 1.1 * (1.0 - rag) * wGlyph(rgi, fract(rg), vec2(wx.x, wx.z) / (0.3 * lod), vec2(wy.x, wy.z) / (0.3 * lod));
          }
          col += cyan * ring * 0.7;
          // fog fades the water into the dark (the fog colour itself is far
          // brighter than anything the composite leaves on screen)
          gl_FragColor = vec4(mix(col, uFogColor * 0.12, clamp(f, 0.0, 1.0)), 1.0);
        }`,
    });
    const m = makeWaterMat(1.0);
    const water = new THREE.Mesh(g, m);
    water.name = 'water';
    water.userData.water = true;
    scene.add(water);

    // the pond: a disc whose uv.x runs 0.5 at the middle to 0 at the shore,
    // so the same shader darkens its rim like the river banks
    const pg = new THREE.CircleGeometry(POND.r + 0.5, 48);
    pg.rotateX(-Math.PI / 2);
    const puv = pg.attributes.uv, pp = pg.attributes.position;
    for (let k = 0; k < pp.count; k++) { const r = Math.hypot(pp.getX(k), pp.getZ(k)); puv.setXY(k, 0.5 * (1 - r / (POND.r + 0.5)), 0); }
    const pond = new THREE.Mesh(pg, makeWaterMat(0.12, 1, 1));
    pond.position.set(POND.x, -0.29, POND.z);
    pond.userData.water = true;
    // look v2: refresh the mirror every other frame, in the colour pass, while
    // the camera is near enough for the reflection to matter (?mirror=0 turns it off)
    const mirrorOff = /[?&]mirror=0/.test(location.search);
    let mirrorTick = 0;
    pond.onBeforeRender = (renderer, sc, camera) => {
      if (rawUniforms.uMask.value > 0.5 || rawUniforms.uGlyphs.value < 0.5) return;
      if (mirrorOff || camera.position.distanceTo(pond.position) > 34) { mirror.u.uMirrorOn.value = 0; return; }
      if (mirror.u.uMirrorOn.value > 0.5 && (mirrorTick++ & 1)) return;
      mirror.render(renderer, sc, camera, pond.position, [pond, env.grass], env.fall && env.fall.parent !== sc ? [env.fall] : []);
    };
    scene.add(pond);
    // the koi drift toward him while he stands on the shore, and scatter back
    // to their circuit when he walks off (eased over a few seconds)
    {
      let kx = POND.x, kz = POND.z, lx = 0, lz = 0, still = 0;
      updaters.push((dt) => {
        if (!dt) return;
        const k = SHARED.uKnight.value, dx = k.x - POND.x, dz = k.z - POND.z, dd = Math.hypot(dx, dz);
        const sp = Math.hypot(k.x - lx, k.z - lz) / dt; lx = k.x; lz = k.z;
        still = sp < 0.6 ? Math.min(1, still + dt * 0.8) : Math.max(0, still - dt * 1.5);
        const want = dd < POND.r + 3.4 ? still : 0;
        KOI.z += (want - KOI.z) * Math.min(1, dt * 0.45);
        if (dd > 1e-3) { const r = Math.max(0, Math.min(dd, POND.r) - 1.9); kx = POND.x + (dx / dd) * r; kz = POND.z + (dz / dd) * r; }
        KOI.x += (kx - KOI.x) * Math.min(1, dt * 0.6); KOI.y += (kz - KOI.y) * Math.min(1, dt * 0.6);
      });
    }

    // the stream on the cliff top that feeds the fall
    const sg = new THREE.PlaneGeometry(2.4, 7, 1, 8);
    sg.rotateX(-Math.PI / 2);
    const stream = new THREE.Mesh(sg, makeWaterMat(1.4, 2.4));
    stream.position.set(CLIFF.x, heightAt(CLIFF.x, CLIFF.z - 5) + 0.04, CLIFF.z - 5.1);
    stream.userData.water = true;
    scene.add(stream);
    env.stream = stream;

    // the waterfall: look v1, a curtain of foam glyphs pouring down the cliff
    // face; look v2, a bright veil of falling streaks drawn over the composite
    // (glyphFx), soft at the sides, with streak glyphs racing down it
    const top = heightAt(CLIFF.x, CLIFF.z - 1.7) - 0.05;
    const fg = new THREE.PlaneGeometry(2.7, 1, 1, 12);
    const fp = fg.attributes.position;
    for (let k = 0; k < fp.count; k++) {
      const v = fp.getY(k) + 0.5;                       // 1 at the lip, 0 at the pond
      const y = -0.3 + (top + 0.3) * v, zz = CLIFF.z - 1.7 + (1 - v) * 3.2 + Math.sin((1 - v) * 3.1) * 0.25;
      fp.setXYZ(k, fp.getX(k) * (1 + (1 - v) * 0.35), y, zz - CLIFF.z);
    }
    fg.computeVertexNormals();
    const fallMat = new THREE.ShaderMaterial({
      uniforms: { uTime: SHARED.uTime, uFogDensity: SHARED.uFogDensity, uNight: SHARED.uNight, uLight: SHARED.uLight,
        uGlyphs: rawUniforms.uGlyphs, tGlyphA: rawUniforms.tGlyphA, uGAN: rawUniforms.uGAN, tSceneDepth: rawUniforms.tSceneDepth, uScreen: rawUniforms.uScreen, uMirror: { value: 0 } },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */`varying vec2 vUv; varying float vDepth; varying vec3 vW;
        void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: GFX_GLSL + /* glsl */`uniform float uTime, uFogDensity, uNight, uLight, uMirror; varying vec2 vUv; varying float vDepth; varying vec3 vW;
        float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
        void main(){
          float f = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
          if (uGlyphs < 0.5) {
            // cells of white water racing downward; each flickers through o O 0
            vec2 c = vec2(floor(vUv.x * 26.0), floor(vUv.y * 40.0 + uTime * 9.0));
            float hh = h21(c), t = fract(uTime * 3.0 + hh);
            float side = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
            float foam = step(h21(c + floor(uTime * 3.0 + hh)), 0.42 + 0.3 * (1.0 - vUv.y)) * side;
            float lines = smoothstep(0.55, 1.0, sin(vUv.x * 60.0 + hh * 3.0) * 0.5 + 0.5);
            float br = (0.25 + 0.55 * lines + 0.3 * (1.0 - vUv.y)) * side;
            gl_FragColor = vec4(foam * (0.3 + 0.7 * t), 0.0, br, clamp(f, 0.0, 1.0));
            return;
          }
          if (uMirror < 0.5 && gHidden()) discard;
          float x = vUv.x, y = vUv.y;                       // y: 1 at the lip, 0 at the pond
          // ragged, swaying sides
          float xe = x + (vnoise(vec2(y * 5.0 - uTime * 0.9, 3.0)) - 0.5) * 0.16;
          float side = smoothstep(0.0, 0.26, xe) * smoothstep(1.0, 0.74, xe) * mix(0.35, 1.0, smoothstep(0.0, 0.1, y));   // softer where it meets the pool
          // streaks: fine across the fall, long along it, racing down
          float sp = uTime * 1.7;
          float st = vnoise(vec2(xe * 36.0, y * 2.4 + sp)) * 0.5 + vnoise(vec2(xe * 75.0 + 5.0, y * 4.5 + sp * 1.4)) * 0.3
                   + vnoise(vec2(xe * 12.0 + 9.0, y * 1.3 + sp * 0.7)) * 0.4;
          st = smoothstep(0.3, 1.05, st);
          vec3 col = ${glsl('moon', 1.45)} * side * (0.12 + 1.1 * st * st) * smoothstep(0.0, 0.05, 1.0 - y);
          // the curtain: columns of falling glyphs | : i . 0 racing down at
          // about 4 m/s, each column at its own pace, densest where the veil is
          vec2 g = vec2(x * 34.0, y * 40.0);
          float ci = floor(g.x);
          g.y += h21(vec2(ci, 2.0)) * 20.0 + uTime * (26.0 + 10.0 * h21(vec2(ci, 5.0)));
          float hc = h21(floor(g));
          float gi = hc < 0.4 ? 18.0 : hc < 0.6 ? 3.0 : hc < 0.75 ? 23.0 : hc < 0.88 ? 1.0 : 16.0;
          float on = step(hc, 0.22 + 0.6 * side * st);
          float head = 0.75 + 0.5 * step(0.8, fract(g.y * 0.125 + h21(vec2(ci, 9.0))));   // brighter heads on each falling run
          col += mix(${glsl('moon')}, ${glsl('bone')}, 0.5) * 1.8 * head * side * on * gGlyph(gi, fract(g));
          // spray and mist where it lands
          col += ${glsl('moon', 1.25)} * side * smoothstep(0.3, 0.0, y) * 0.35;
          gl_FragColor = vec4(col * (1.0 - clamp(f, 0.0, 1.0)), 1.0);
        }`,
    });
    const fall = new THREE.Mesh(fg, fallMat);
    // look v2 draws it additively over the composite (it is moved to the
    // pass's fxScene); look v1 keeps it an opaque data surface
    fall.onBeforeRender = (r, sc, cam) => {
      const v2 = rawUniforms.uGlyphs.value > 0.5;
      if (fallMat.transparent !== v2) { fallMat.transparent = v2; fallMat.depthWrite = !v2; fallMat.blending = v2 ? THREE.AdditiveBlending : THREE.NormalBlending; }
      // in the pond's mirror it is depth-tested like any mesh (the hand-made
      // test reads the main view's depth)
      const inMirror = cam === mirror.cam;
      fallMat.uniforms.uMirror.value = inMirror ? 1 : 0;
      if (v2) fallMat.depthTest = inMirror;
    };
    fall.position.set(CLIFF.x, 0, CLIFF.z);
    fall.userData.water = true;
    fall.userData.glyphFx = true;
    scene.add(fall);
    env.fall = fall;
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
        void main(){ if (uNight < 0.02) discard; if (uMask > 0.5) { gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; } gl_FragColor = vec4(mix(${glsl('moon')}, ${glsl('bone')}, 0.5) * 1.3 * vA * uNight, 1.0); }`));
    stars.userData.raw = true; stars.frustumCulled = false;
    scene.add(stars);

    const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(9, 32, 16), new THREE.MeshBasicMaterial({ color: mixed('moon', 'bone', 0.5), fog: false }));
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
    if (!cache[name]) cache[name] = loader.loadAsync(`assets/medieval/${name}.gltf`).then((g) => { shareTextures(g.scene); realify(g.scene, /^(rock|mountain)_/.test(name)); return g.scene; });
    const src = await cache[name];
    const o = src.clone(true);
    o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    return o;
  };
  const rockSpots = [];   // textured world: KayKit rocks become scanned ones, planted at the end
  const place = async (name, x, z, { s = SB, rot = 0, y = null, obstacle = 0, stop = null } = {}) => {
    if (TEX_ON && /^rock_single_[CDE]$/.test(name)) {
      rockSpots.push({ x, z, y: (y ?? heightAt(x, z)) - 0.15, w: 0.33 * s * (0.9 + rand() * 0.3), rot });
      if (obstacle) obstacles.push({ x, z, r: obstacle });
      return null;
    }
    const o = await load(name);
    o.scale.setScalar(s);
    o.position.set(x, y ?? heightAt(x, z), z);
    o.rotation.y = rot;
    scene.add(o);
    if (obstacle) obstacles.push({ x, z, r: obstacle });
    if (stop !== null) { o.userData.stop = stop; clickables.push(o); buildingAt[stop] = { x, z }; }
    return o;
  };
  const face = (x, z, n) => Math.atan2(NODES[n].x - x, NODES[n].z - z);

  // castle + walls
  if (TEX_ON) {
    // a stone fort from the scanned kit: curtain walls with a gate in the
    // south face, round towers at the corners and a keep in the courtyard
    const kit = await loadPieces(loader, 'modular_fort_01', { raw: true });
    const P = (n) => kit.find((k) => k.name.endsWith(n));
    const fort = new THREE.Group(), S = 0.6, y = heightAt(0, -13.2) - 0.15;
    // the gate piece is drawn larger than the curtain walls so it reads as a
    // gatehouse; its arch sits off-centre in the kit piece, so the piece is
    // shifted to bring the opening onto the road (x = 0)
    const SG = 0.84, zf = -9.9, zb = -17.4, xw = 6.6, gw = 7.41 * SG / 2, go = GATE_SHIFT * SG;
    fort.add(wallSegment(P('wall_thin_straight_04'), -xw, zf, go - gw, zf, y, S));
    // the kit pieces are centred on their middle, so half of each sits below
    // ground; the gate is lifted until its threshold (0.27 m above the piece's
    // base) is on the road, giving an arch 3.6 m high at the crown, 2.75 m at
    // the springing (the knight is 1.86 m), in a gatehouse about 5.5 m tall
    const gate = P('wall_thin_gate_01'), GY = 0.66;
    const gy = heightAt(go, zf) - (gate.box.min.y + 0.27) * GY - 0.02;
    fort.add(wallSegment(gate, go - gw, zf, go + gw, zf, gy, SG, GY / SG));
    fort.add(wallSegment(P('wall_thin_straight_04'), go + gw, zf, xw, zf, y, S));
    fort.add(wallSegment(P('wall_thin_straight_01'), xw, zb, -xw, zb, y, S));
    fort.add(wallSegment(P('wall_thin_straight_01'), -xw, zb, -xw, zf, y, S));
    fort.add(wallSegment(P('wall_thin_straight_01'), xw, zf, xw, zb, y, S));
    const tower = P('tower_round');
    for (const [tx, tz, ts] of [[-xw, zf, 0.4], [xw, zf, 0.4], [-xw, zb, 0.4], [xw, zb, 0.4], [-2.4, -14.9, 0.46]]) {
      const t = pieceMesh(tower);
      t.scale.setScalar(ts); t.position.set(tx, y, tz); t.rotation.y = tx * 0.3;
      fort.add(t);
      obstacles.push({ x: tx, z: tz, r: 7.92 * ts + 0.2 });
    }
    // walls as rows of small obstacles, leaving the gate open
    for (let x = -xw; x <= xw; x += 1.2) { if (Math.abs(x) > 1.3) obstacles.push({ x, z: zf, r: 0.9 }); obstacles.push({ x, z: zb, r: 0.9 }); }
    for (let z = zb; z <= zf; z += 1.2) { obstacles.push({ x: -xw, z, r: 0.9 }); obstacles.push({ x: xw, z, r: 0.9 }); }
    fort.userData.stop = 2; clickables.push(fort); buildingAt[2] = { x: 0, z: -13.2 };
    scene.add(fort);
  } else await place('building_castle_red', 0, -13.2, { s: 3.4, obstacle: 6.2, stop: 2 });

  // landmarks. With real textures they are modelled buildings (buildings.js);
  // without, the KayKit set.
  const sited = (grp, x, z, rot, stop) => {
    // stand on the lowest ground under the footprint; plinths reach down
    let y = heightAt(x, z);
    const r = grp.userData.radius * 0.7;
    for (let a = 0; a < 6.28; a += 0.785) y = Math.min(y, heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r));
    grp.position.set(x, y - 0.05, z); grp.rotation.y = rot;
    scene.add(grp); grp.updateMatrixWorld(true);
    if (stop !== undefined) { grp.userData.stop = stop; clickables.push(grp); buildingAt[stop] = { x, z }; }
    return grp;
  };
  const at = (grp, lx, lz, ly = 0) => grp.localToWorld(new THREE.Vector3(lx, ly, lz));
  const block = (grp, pts) => { for (const [lx, lz, r] of pts) { const p = at(grp, lx, lz); obstacles.push({ x: p.x, z: p.z, r }); } };
  if (TEX_ON) {
    loadBuildingMats();                 // streams in; buildings start as flat colours
    const door = pieceMesh((await loadPieces(loader, 'large_castle_door', { whole: true }))[0]);
    const towerA = sited(buildTower('roof'), -12.6, -5, face(-12.6, -5, 5), 5); block(towerA, [[0, 0, 2.5]]);
    const towerB = sited(buildTower('signal'), -12.2, 10.4, face(-12.2, 10.4, 6), 6); block(towerB, [[0, 0, 2.5]]);
    const market = sited(buildMarket(), 6.6, -3.4, face(6.6, -3.4, 7), 7);
    block(market, [[-1.6, -0.9, 1.3], [1.6, -0.9, 1.3], [0, 0.4, 1.0], [-2.5, 1.9, 0.4], [2.5, 1.9, 0.4], [-0.8, 1.9, 0.3], [0.8, 1.9, 0.3], [-2.4, -1.6, 0.8], [2.4, -1.6, 0.8], [0, -1.8, 0.8], [4.1, 1.0, 0.9], [4.1, -1.0, 0.9]]);
    scene.add(buildBridge(stops, clickables, buildingAt));
    const ux = 20.8 - NODES[9].x, uz = 10.2 - NODES[9].z, ul = Math.hypot(ux, uz);
    const cx = NODES[9].x + (ux / ul) * 6.6, cz = NODES[9].z + (uz / ul) * 6.6;
    const church = sited(buildChurch({ door }), cx, cz, face(cx, cz, 9), 9);
    block(church, [[-2.4, 0, 3.0], [1.6, 0, 3.0], [5.0, 0, 2.3]]);
    // watermill on the east bank just upstream of the bridge, wheel in the river
    const mz = -1, mx = riverX(mz) + RIVER_HW - 0.25;
    const mill = buildMill();
    mill.position.set(mx, Math.max(heightAt(mx + 2, mz), 0) - 0.05, mz); mill.rotation.y = Math.PI / 2;
    scene.add(mill); mill.updateMatrixWorld(true);
    block(mill, [[0, 2.3, 2.4]]);
    // night: windows glow, the signal fire burns, the wheel turns, the flag flies
    const fire = towerB.userData.fire, flag = towerA.userData.flag;
    const fireLight = new THREE.PointLight(HEX.ember, 0, 22, 1.6);
    fireLight.position.copy(fire.getWorldPosition(new THREE.Vector3())).add(new THREE.Vector3(0, 0.4, 0)); scene.add(fireLight);
    const flagPos = flag.geometry.attributes.position, flag0 = Float32Array.from(flagPos.array);
    updaters.push((dt, t) => {
      const lampOn = flameMat.userData.lamp?.value ?? 0;
      glass.emissiveIntensity = 1.6 * lampOn;
      const fl = 0.85 + 0.15 * Math.sin(t * 11) * Math.sin(t * 7.3 + 1);
      fire.material.emissiveIntensity = (0.6 + 4 * lampOn) * fl;
      fire.scale.set(1, 0.85 + 0.25 * fl, 1);
      fireLight.intensity = 9 * lampOn * fl;
      mill.userData.wheel.rotation.z -= dt * 0.9;
      for (let i = 0; i < flagPos.count; i++) { const u = (flag0[i * 3] + 0.35) / 0.7; flagPos.setZ(i, Math.sin(t * 5 + u * 5) * 0.08 * u); }
      flagPos.needsUpdate = true;
    });
    world_extra.market = market; world_extra.church = church; world_extra.at = at;
  } else {
    {
      const mz = -1, mx = riverX(mz) + RIVER_HW - 0.35;
      const mill = await place('building_watermill_red', mx, mz, { s: 2.6, rot: Math.PI / 2, y: Math.max(heightAt(mx + 1.2, mz), 0) - 0.05 });
      obstacles.push({ x: mx + 1.3, z: mz, r: 1.6 });
      const wheel = mill.getObjectByName('building_watermill_wheel_red');
      if (wheel) updaters.push((dt) => { wheel.rotation.z -= dt * 0.9; });
    }
    await place('building_tower_A_red', -12.6, -5, { s: 3.0, rot: face(-12.6, -5, 5), obstacle: 2.6, stop: 5 });
    await place('building_tower_B_red', -12.2, 10.4, { s: 2.8, rot: face(-12.2, 10.4, 6), obstacle: 2.8, stop: 6 });
    await place('building_market_red', 5.3, -6.6, { s: 2.6, rot: face(5.3, -6.6, 7), obstacle: 3.2, stop: 7 });
    scene.add(buildBridge(stops, clickables, buildingAt));
    await place('building_church_red', 20.8, 10.2, { s: 3.0, rot: face(20.8, 10.2, 9), obstacle: 2.8, stop: 9 });
  }
  onProgress?.(0.5);

  // boulders framing the waterfall and along the cliff top
  for (const [dx, dz, sc, r] of [[-2.2, -0.9, 4.2, 0.4], [2.3, -1.0, 4.6, 2.1], [-4.6, -1.6, 5.5, 1.2], [4.9, -1.8, 5.2, 3.3], [-1.8, 1.2, 2.6, 0.9], [2.4, 1.4, 2.8, 2.6], [-7.5, -2.4, 6, 0.2], [7.8, -2.2, 6.4, 1.7]]) {
    const x = CLIFF.x + dx, z = CLIFF.z + dz;
    await place(['rock_single_C', 'rock_single_D', 'rock_single_E'][Math.floor(rand() * 3)], x, z, { s: sc, rot: r, y: heightAt(x, z) - 0.2 });
  }
  for (let i = 0; i < 6; i++) {
    const a = 0.6 + rand() * 2.0, rr = POND.r * (0.35 + rand() * 0.45);
    await place(rand() < 0.5 ? 'waterlily_A' : 'waterlily_B', POND.x + Math.cos(a) * rr, POND.z + Math.sin(a) * rr, { s: 3.5, rot: rand() * 6.28, y: -0.27 });
  }

  // wooded hills: stands of pine inside the valley and a ring of forest on its rim
  const treeCanopies = [];   // the crowns as spheres, for the camera (see plantForest)
  const forest = [[-19, -10], [-21.5, -1.5], [-18.5, 15], [-7, -18.5], [19, -18], [22.5, -11], [25, 1.5], [24, 17], [-9, 22], [18, 22], [-14.5, 19.5]];
  for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2, rr = 29 + rand() * 6; forest.push([Math.sin(a) * rr / 0.8, Math.cos(a) * rr - 4.3]); }
  if (TEX_ON) {
    // real trees: stands of pines in the woods, broadleaf trees in the meadows
    const pines = [], broad = [];
    for (const [x, z] of forest) {
      for (let i = 0; i < 6; i++) {
        const a = rand() * 6.28, r = i === 0 ? 0 : 1.2 + rand() * 2.0;
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (inWater(px, pz, 1.5) || Math.abs(px - riverX(pz)) < RIVER_HW + 1.5) continue;
        pines.push({ x: px, y: heightAt(px, pz) - 0.1, z: pz, h: 7 + rand() * 4.5 });
      }
      obstacles.push({ x, z, r: 3.2 });
    }
    for (let i = 0; i < 26; i++) {
      const x = (rand() - 0.5) * 42, z = -16 + rand() * 36;
      if (distToRoad(graph, x, z) < 3.5 || inWater(x, z, 4) || Math.abs(x - riverX(z)) < 6 || obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 2)) continue;
      // the camera looks north from behind the knight: keep tall crowns out of
      // the strip just south of every road, where they would hide the path
      if (distToRoad(graph, x, z - 3) < 2.5 || distToRoad(graph, x, z - 6) < 2.5) continue;
      broad.push({ x, y: heightAt(x, z) - 0.05, z, h: 4.2 + rand() * 2.0 });
      obstacles.push({ x, z, r: 0.7 });
    }
    plantForest(scene, [['Pine Medium', 101, 9], ['Pine Medium', 2207, 9], ['Pine Large', 31, 10]], pines, rand, treeCanopies);
    plantForest(scene, [['Oak Medium', 77, 6], ['Aspen Medium', 9, 6], ['Oak Medium', 1234, 6]], broad, rand, treeCanopies);
  } else {
    for (const [x, z] of forest) await place(rand() < 0.5 ? 'trees_A_medium' : 'trees_B_medium', x, z, { s: 3.2, rot: rand() * 6.28, obstacle: 3.2 });
    for (let i = 0; i < 26; i++) {
      const x = (rand() - 0.5) * 42, z = -16 + rand() * 36;
      if (distToRoad(graph, x, z) < 3.5 || inWater(x, z, 4) || Math.abs(x - riverX(z)) < 6 || obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 2)) continue;
      await place(rand() < 0.5 ? 'tree_single_A' : 'tree_single_B', x, z, { s: 2.6 + rand(), rot: rand() * 6.28, obstacle: 0.7 });
    }
  }
  onProgress?.(0.65);

  // stepping stones along the roads (little mounds, like the reel); the
  // textured world's gravel trail needs no edging
  if (!TEX_ON) {
    const src = await load('rock_single_B');
    let geo = null, mat = null;
    src.traverse((m) => { if (m.isMesh && !geo) { geo = m.geometry; mat = m.material; } });
    const spots = [];
    for (const e of graph.edges) for (let d = 0.6; d < e.len; d += 1.25) {
      const j = e.cum.findIndex((c) => c >= d), p = e.pts[Math.max(0, j)];
      const sx = p.x + (rand() < 0.5 ? -1 : 1) * (0.5 + rand() * 0.6), sz = p.y + (rand() - 0.5) * 0.4;
      if (rand() < 0.85 && !onBridge(sx, sz, 1.0) && !inWater(sx, sz, 0.8)) spots.push([sx, sz]);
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
    const z = -20 + rand() * 40, side = rand() < 0.5 ? -1 : 1;
    const x = i < 22 ? riverX(z) + side * (RIVER_HW + 0.6 + rand() * 1.2) : (rand() - 0.5) * 36;
    if (onBridge(x, z, 1.5) || Math.hypot(x - POND.x, z - POND.z) < POND.r + 2) continue;
    if (distToRoad(graph, x, z) < 1.8 || obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r)) continue;
    const s = 2.5 + rand() * 3;
    await place(['rock_single_C', 'rock_single_D', 'rock_single_E'][i % 3], x, z, { s, rot: rand() * 6.28, y: heightAt(x, z) - 0.05 });
    obstacles.push({ x, z, r: s * 0.16 });
  }
  for (let i = 0; i < 14; i++) {
    const z = -16 + rand() * 32, x = riverX(z) + (rand() - 0.5) * RIVER_HW * 1.4;
    if (Math.abs(z - BZ) < 4) continue;
    await place(rand() < 0.5 ? 'waterlily_A' : 'waterlily_B', x, z, { s: 3.5, rot: rand() * 6.28, y: -0.27 });
  }
  onProgress?.(0.75);

  // their footprints are known now; the props themselves come later
  if (TEX_ON) for (const [x, z, r] of [[2.4, -6.9, 0.45], [-10.2, 7.6, 0.45], [-6.8, 9.2, 0.6]]) obstacles.push({ x, z, r });

  // scanned rocks, ground cover and a few real props (textured world only).
  // About 13 MB of models, none needed for the intro's first shots, so this
  // runs after buildWorld returns (world.more()), with its own random stream
  // so the layout doesn't depend on timing.
  const moreProps = async () => {
  const rand = (() => { let s = 7654321; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  if (TEX_ON) {
    // start every download at once; the awaits below then mostly find them done
    const pending = {
      rock_moss_set_01: loadPieces(loader, 'rock_moss_set_01'),
      rock_moss_set_02: loadPieces(loader, 'rock_moss_set_02'),
      fern_02: loadPieces(loader, 'fern_02'),
      nettle_plant: loadPieces(loader, 'nettle_plant'),
      shrub_04: loadPieces(loader, 'shrub_04'),
      dandelion_01: loadPieces(loader, 'dandelion_01'),
      spider_lily: loadPieces(loader, 'spider_lily'),
      wooden_barrels_01: loadPieces(loader, 'wooden_barrels_01'),
      wicker_basket_01: loadPieces(loader, 'wicker_basket_01', { whole: true }),
      wine_barrel_01: loadPieces(loader, 'wine_barrel_01', { whole: true }),
      wooden_crate_02: loadPieces(loader, 'wooden_crate_02', { whole: true }),
      wooden_bucket_01: loadPieces(loader, 'wooden_bucket_01', { whole: true }),
      wooden_lantern_01: loadPieces(loader, 'wooden_lantern_01', { whole: true }),
      stone_fire_pit: loadPieces(loader, 'stone_fire_pit'),
      tree_stump_01: loadPieces(loader, 'tree_stump_01'),
    };
    const get = (n) => pending[n];

    const rocks = [...await get('rock_moss_set_01'), ...await get('rock_moss_set_02')];
    plantPieces(scene, rocks, rockSpots.map((r) => {
      const piece = Math.floor(rand() * rocks.length), sz = rocks[piece].size;
      return { ...r, piece, s: r.w / Math.max(sz.x, sz.z) };
    }), rand);
    const free = (x, z, road = 1.3) => !inWater(x, z, 0.6) && !onBridge(x, z, 0.6) && distToRoad(graph, x, z) > road
      && !obstacles.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + 0.2) ** 2) && heightAt(x, z - 0.4) - heightAt(x, z + 0.4) < 0.8;
    const scatter = (n, area, road, size, fn = () => true) => {
      const out = [];
      for (let i = 0, t = 0; out.length < n && t < n * 8; t++) {
        const [x, z] = area();
        if (!free(x, z, road) || !fn(x, z)) continue;
        out.push({ x, y: heightAt(x, z) - 0.03, z, s: size() });
      }
      return out;
    };
    const meadow = () => [-22 + rand() * 44, -20 + rand() * 40];
    const nearTrees = () => { const o = obstacles[Math.floor(rand() * obstacles.length)]; const a = rand() * 6.28, r = o.r + 0.3 + rand() * 2.5; return [o.x + Math.cos(a) * r, o.z + Math.sin(a) * r]; };
    const lite = quality.grass < 80000 ? 0.5 : 1.6, phone = lite < 1;
    // phones: the scans are dense (a shrub is 25k triangles, a dandelion head up
    // to 28k) and every instance is drawn twice (colour + glyph mask), so plant
    // fewer shrubs and only the light dandelion variants there
    const tris = (pc) => pc.parts.reduce((n, p) => n + (p.geo.index ? p.geo.index.count : p.geo.attributes.position.count) / 3, 0);
    const lightest = (pcs, max) => { const l = pcs.filter((pc) => tris(pc) <= max); return l.length ? l : [pcs.reduce((a, b) => (tris(a) <= tris(b) ? a : b))]; };
    plantPieces(scene, await get('fern_02'), scatter(260 * lite, nearTrees, 1.4, () => 0.6 + rand() * 0.6), rand, { shadow: false });
    plantPieces(scene, await get('nettle_plant'), scatter(220 * lite, () => (rand() < 0.5 ? nearTrees() : meadow()), 1.2, () => 0.8 + rand() * 0.6), rand, { shadow: false });
    plantPieces(scene, await get('shrub_04'), scatter(120 * lite * (phone ? 0.35 : 1), nearTrees, 1.6, () => 1.2 + rand() * 1.2), rand, { shadow: false });
    const dand = await get('dandelion_01');
    plantPieces(scene, phone ? lightest(dand, 6000) : dand, scatter(420 * lite * (phone ? 0.7 : 1), meadow, 1.0, () => 1.0 + rand() * 0.5), rand, { shadow: false });
    // red spider lilies in drifts: along both river banks, round the pond, and a few meadow patches
    const lilies = (await get('spider_lily')).filter((p) => /clump/.test(p.name));
    if (lilies.length) {
      const drift = (cx, cz, n, r) => () => { const a = rand() * 6.28, d = Math.sqrt(rand()) * r; return [cx + Math.cos(a) * d * 1.6, cz + Math.sin(a) * d]; };
      const spots = [];
      for (let z = -15; z < 22; z += 2.2 + rand() * 1.8) {
        for (const side of [-1, 1]) {
          if (rand() < 0.3) continue;
          const zz = z + rand(), cx = riverX(zz) + side * (RIVER_HW + 0.9 + rand() * 0.8);
          spots.push(...scatter((phone ? 2 : 3) + Math.floor(rand() * (phone ? 3 : 5)), drift(cx, zz, 0, 0.8), 1.0, () => 0.9 + rand() * 0.4));
        }
      }
      for (let a = 0; a < 6.28; a += 0.5 + rand() * 0.4) {
        const cx = POND.x + Math.cos(a) * (POND.r + 1.4), cz = POND.z + Math.sin(a) * (POND.r + 1.4);
        if (cz < CLIFF.z + 0.5) continue;
        spots.push(...scatter((phone ? 2 : 3) + Math.floor(rand() * 3), drift(cx, cz, 0, 0.6), 1.0, () => 0.9 + rand() * 0.3));
      }
      for (let i = 0; i < 7 * lite; i++) {
        const [cx, cz] = meadow();
        spots.push(...scatter(6 + Math.floor(rand() * 8), drift(cx, cz, 0, 1.4), 1.2, () => 0.85 + rand() * 0.45));
      }
      spots.forEach((s) => { s.piece = Math.floor(rand() * lilies.length); });
      plantPieces(scene, lilies, spots, rand, { shadow: false });
    }
    // props: barrels and a chest by the market, a fire pit by the signal tower, stumps
    const barrels = (await get('wooden_barrels_01')).filter((p) => /barrel0/.test(p.name));
    plantPieces(scene, barrels, [[2.4, -6.9], [-10.2, 7.6]].map(([x, z]) => ({ x, z, y: heightAt(x, z) - 0.02, s: 0.9 })), rand);
    // the market: baskets of apples, onions and sweet potatoes on the stall
    // tables, wine barrels and crates in the arcade
    const { market, church, at } = world_extra;
    if (market) {
      const basket = await get('wicker_basket_01');
      const produce = await Promise.all(['food_apple_01', 'yellow_onion', 'sweet_potato'].map((n) => loadPieces(loader, n, { whole: true })));
      const bSpots = [], fSpots = [[], [], []];
      let k = 0;
      for (const tb of market.userData.tables) {
        const alongZ = tb.along === 'z', len = alongZ ? tb.d : tb.w;
        const n = Math.max(1, Math.floor(len / 0.55));
        for (let i = 0; i < n; i++) {
          const t = -len / 2 + (len * (i + 0.5)) / n, j = (rand() - 0.5) * 0.1;
          const lx = alongZ ? tb.x + j : tb.x + t, lz = alongZ ? tb.z + t : tb.z + j, rot = rand() * 0.6 - 0.3;
          const p = at(market, lx, lz, tb.y);
          bSpots.push({ x: p.x, y: p.y, z: p.z, s: 1.35, rot: market.rotation.y + rot });
          const kind = k++ % 3;
          for (let j = 0; j < (phone ? 6 : 16); j++) {
            const a = rand() * 6.28, rr = Math.sqrt(rand());
            const q = at(market, lx + Math.cos(a) * rr * 0.19, lz + Math.sin(a) * rr * 0.14, tb.y + 0.06 + (1 - rr) * 0.07 + rand() * 0.03);
            fSpots[kind].push({ x: q.x, y: q.y, z: q.z, s: kind === 0 ? 0.95 : 1.1, rot: rand() * 6.28 });
          }
        }
      }
      plantPieces(scene, basket, bSpots, rand);
      produce.forEach((pc, i) => plantPieces(scene, pc, fSpots[i], rand, { shadow: false }));
      const wine = await get('wine_barrel_01');
      const crate = await get('wooden_crate_02');
      const bucket = await get('wooden_bucket_01');
      const W = (lx, lz, ly = 0.15) => at(market, lx, lz, ly);
      plantPieces(scene, wine, [[-2.2, -1.35], [-1.45, -1.4]].map(([lx, lz]) => { const p = W(lx, lz); return { x: p.x, y: p.y, z: p.z, s: 1, rot: rand() * 6 }; }), rand);
      plantPieces(scene, crate, [[2.2, -1.3, 0.15], [2.2, -1.3, 0.62]].map(([lx, lz, ly]) => { const p = W(lx, lz, ly); return { x: p.x, y: p.y, z: p.z, s: 1, rot: market.rotation.y + Math.PI / 2 + (ly > 0.3 ? 0.15 : 0) }; }), rand);
      plantPieces(scene, bucket, [[0.9, 1.5], [-2.9, 2.1]].map(([lx, lz]) => { const p = W(lx, lz); return { x: p.x, y: p.y, z: p.z, s: 1, rot: rand() * 6 }; }), rand);
    }
    if (church) {
      const lantern = await get('wooden_lantern_01');
      plantPieces(scene, lantern, [[-1.5, 3.25], [1.5, 3.25]].map(([lx, lz]) => { const p = at(church, lx, lz, 0.35); return { x: p.x, y: p.y, z: p.z, s: 1.4, rot: church.rotation.y }; }), rand);
    }
    plantPieces(scene, await get('stone_fire_pit'), [{ x: -6.8, z: 9.2, y: heightAt(-6.8, 9.2) - 0.04, s: 0.75 }], rand);
    plantPieces(scene, await get('tree_stump_01'), scatter(5, meadow, 2.5, () => 0.6 + rand() * 0.3), rand);
  }
  };

  // lanterns at every stop: stone body (ASCII), warm light
  const lanternMat = triMaterial('blocks', { scale: 1.6, color: 0x9a968e, rough: 0.9, bump: 0.6 });
  const flameMat = new THREE.MeshStandardMaterial({ color: HEX.amber, emissive: HEX.ember, emissiveIntensity: 3.2 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x1d1b19, metalness: 0.7, roughness: 0.45 });
  const lanterns = [];
  for (const n of [0, 2, 5, 6, 7, 10, 11, 9, 1, 12]) {
    const N = NODES[n], ang = n === 0 ? 0.6 : n === 7 ? 2.0 : n * 1.7;
    const rr = n === 0 ? 4.2 : 2.2;
    let lx = N.x + Math.cos(ang) * rr, lz = N.z + Math.sin(ang) * rr;
    // bridge lanterns stand beside the deck ends, upstream, off the road
    if (n === 10 || n === 11) { lx = N.x - BRIDGE.dz * 1.9 * (n === 10 ? 1 : -1); lz = N.z + BRIDGE.dx * 1.9 * (n === 10 ? 1 : -1); }
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, 0.5), lanternMat);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.9, 6), lanternMat);
    // an iron cage round a small flame (the old solid glowing block read as a toy)
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.16), flameMat);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.26, 4), ironMat);
    base.position.y = 0.12; post.position.y = 0.7; head.position.y = 1.3; cap.position.y = 1.62; cap.rotation.y = Math.PI / 4;
    for (const m of [base, post, head, cap]) { m.castShadow = true; g.add(m); }
    for (const y of [1.13, 1.48]) { const plate = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 0.4), ironMat); plate.position.y = y; g.add(plate); }
    for (const [bx, bz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.36, 0.03), ironMat);
      bar.position.set(bx * 0.18, 1.3, bz * 0.18); g.add(bar);
    }
    g.position.set(lx, heightAt(lx, lz), lz);
    // the warm key against the indigo night: a pool that falls off (inverse
    // square, gone by 6 m) instead of a wash over the whole courtyard
    const light = new THREE.PointLight(HEX.amber, 19, 6, 2);
    light.position.set(0, 1.35, 0);
    g.add(light);
    scene.add(g);
    obstacles.push({ x: lx, z: lz, r: 0.5 });
    lanterns.push(light);
  }
  const lamp = { value: 1 };
  updaters.push((dt, t) => lanterns.forEach((l, i) => { l.intensity = lamp.value * (18 + Math.sin(t * 7 + i * 2) * 1.6 + Math.sin(t * 13 + i) * 1.1); }));
  env.lanterns = lanterns;   // js/daynight.js reads them for the exposure
  flameMat.userData.lamp = lamp;

  for (const n of [2, 5, 6, 7, 8, 9]) stops.push({ node: n, x: NODES[n].x, z: NODES[n].z });

  // -- cherry trees along the river (ASCII trunks, raw blossom strokes)
  const blossomPts = [];
  const cherrySpots = [[1, -11], [1, -4.3], [-1, 11.5], [1, 16.5], [1, -15]];
  const barkMat = triMaterial('wood', { scale: 1.4, color: 0x6a4a44, rough: 0.95, bump: 1.4 });
  if (TEX_ON) {
    const spots = [];
    for (const [side, z] of cherrySpots) {
      const x = riverX(z) + side * (RIVER_HW + 3.0), h = 5.2 + rand() * 1.4, y = heightAt(x, z) - 0.05;
      spots.push({ x, y, z, h });
      for (let b = 0; b < 4; b++) {
        const a = b * 1.57 + rand();
        blossomPts.push({ c: new THREE.Vector3(x + Math.cos(a) * h * 0.22, y + h * 0.68, z + Math.sin(a) * h * 0.22), r: h * 0.22 });
      }
      obstacles.push({ x, z, r: 0.7 });
    }
    plantForest(scene, [['Oak Medium', 5, 5.5, 'assets/tex/blossom.png'], ['Oak Medium', 61, 5.5, 'assets/tex/blossom.png'], ['Aspen Medium', 17, 5.5, 'assets/tex/blossom.png']], spots, rand, treeCanopies);
  }
  for (const [side, z] of TEX_ON ? [] : cherrySpots) {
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
  // blossom strokes (the textured world has real blossom trees instead)
  if (!TEX_ON) {
    const per = quality.blossom, total = blossomPts.length * per;
    const g = new THREE.PlaneGeometry(0.21, 0.035);
    const off = new Float32Array(total * 3), rot = new Float32Array(total * 4), col = new Float32Array(total * 3);
    const q = new THREE.Quaternion(), e = new THREE.Euler(), cA = lin('blossom'), cB = mixed('blossom', 'bone', 0.5), cC = mixed('blossom', 'vermilion', 0.45);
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
        void main(){ if (uMask > 0.5) { gl_FragColor = vec4(vec3(0.035), 1.0); return; }
          gl_FragColor = vec4(applyFog(vC * 0.75 * mix(1.0, uLight, 0.75), vDepth), 1.0); }`,
      { side: THREE.DoubleSide }));
    mesh.userData.raw = true; mesh.frustumCulled = false;
    scene.add(mesh);
  }
  onProgress?.(0.85);

  // -- grass: thousands of swaying blades (raw). Each blade is drawn as a
  // glyph stroke along its own length: most are long '|' '/' '\' strokes, and
  // a share fork into 'Y' or 'V' (a second mesh with the extra arms). The
  // strokes face the camera and never thin below about a pixel; far blades
  // thin out. With look v3 world glyphs on (FG.on) the mask marks them 'fg',
  // so the composite shows them as drawn instead of re-gridding them.
  {
    // phones: a third fewer blades, each a little taller, so the field stays as full
    const phone = quality.grass < 1e5;
    const n = Math.round((TEX_ON ? quality.grass * 1.8 : quality.grass) * (phone ? 2 / 3 : 1)), hk = phone ? 1.2 : 1;
    // a strip along a part of the glyph: x = side (-1, 1), y = t along the part, z = part (0 stem, -1 / 1 arms)
    const strip = (segs, part, v, idx) => {
      const a0 = v.length / 3;
      for (let i = 0; i <= segs; i++) v.push(-1, i / segs, part, 1, i / segs, part);
      for (let i = 0; i < segs; i++) { const a = a0 + i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    };
    const bladeGeo = (fork) => {
      const v = [], idx = [], g = new THREE.BufferGeometry();
      strip(fork ? 2 : 4, 0, v, idx);
      if (fork) { strip(2, -1, v, idx); strip(2, 1, v, idx); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      g.setIndex(idx);
      return g;
    };
    // his wake through the grass: the last four spots he passed (x, z, heading x strength)
    const WAKE = Array.from({ length: 4 }, () => new THREE.Vector4(-999, -999, 0, 0));
    {
      const age = [9, 9, 9, 9], dir = WAKE.map(() => new THREE.Vector2());
      let lx = null, lz = 0;
      updaters.push((dt) => {
        const k = SHARED.uKnight.value;
        if (lx === null) { lx = k.x; lz = k.z; }
        const dx = k.x - lx, dz = k.z - lz, d = Math.hypot(dx, dz);
        if (d > 0.3) {
          WAKE.unshift(WAKE.pop()); age.unshift(age.pop()); dir.unshift(dir.pop());
          WAKE[0].x = lx; WAKE[0].y = lz; age[0] = 0; dir[0].set(dx / d, dz / d);
          lx = k.x; lz = k.z;
        }
        for (let i = 0; i < 4; i++) {
          age[i] += dt;
          const st = Math.max(0, 1 - age[i]);
          WAKE[i].z = dir[i].x * st; WAKE[i].w = dir[i].y * st;
        }
      });
    }
    const offs = [[], []], rnds = [[], []];
    let k = 0, tries = 0;
    while (k < n && tries < n * 6) {
      tries++;
      // (one blade in sixteen goes to the corridor north-west of the fort that
      // leads to the pond stop, outside the main field)
      const cor = rand() < 1 / 16;
      const x = cor ? -13 + rand() * 17 : -23 + rand() * 46, z = cor ? -26 + rand() * 8 : -21 + rand() * 42;
      if (inWater(x, z, 0.7)) continue;
      if (heightAt(x, z - 0.4) - heightAt(x, z + 0.4) > 0.9) continue;   // cliff face
      if (obstacles.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < (o.r * 0.9) ** 2)) continue;
      if (Math.hypot(x, z + 13.2) < 7) continue;
      if (onBridge(x, z, 0.4)) continue;
      const dr = distToRoad(graph, x, z);
      if (dr < 0.9 || (dr < 1.6 && rand() < 0.7)) continue;
      const ds = Math.hypot(x - NODES[0].x, z - NODES[0].z + 0.95);   // clearing around the sword in the stone
      if (ds < 4.2 || (ds < 6.5 && rand() < 0.75)) continue;
      const f = rand() < 0.2 ? 1 : 0;   // forked: 'Y' or 'V'
      offs[f].push(x, heightAt(x, z), z, (TEX_ON ? 0.2 + rand() * rand() * 0.45 : 0.28 + rand() * 0.42) * hk);
      rnds[f].push(rand() * 6.28, rand());
      k++;
    }
    const VERT = /* glsl */`attribute vec4 iOff; attribute vec2 iRnd; uniform float uTime; uniform vec3 uKnight, uKnightHead; uniform vec2 uScreen; uniform vec4 uWake[4];
        varying float vH; varying float vR; varying float vDepth; varying vec3 vW; varying float vF;
        float wind; vec2 push; float cs, sn, bendK;
        // a point of the glyph: t along part (0 stem, -1 / 1 arms)
        vec3 gpt(float t, float part) {
          float h, lat = 0.0;
          #ifdef FORK
            if (fract(iRnd.y * 17.31) < 0.45) { h = part == 0.0 ? 0.0 : t; lat = part * t * 0.2; }    // V: two arms from the root
            else { h = part == 0.0 ? t * 0.62 : 0.62 + t * 0.38; lat = part * t * 0.11; }          // Y: arms off the stem
          #else
            h = t;
          #endif
          vec3 w = vec3(lat * cs * iOff.w, h * iOff.w, lat * sn * iOff.w) + iOff.xyz;
          w.x += (wind * 0.22 + push.x) * h * h; w.z += (wind * 0.12 + push.y) * h * h;
          // a natural droop away from the blade's face
          float bend = bendK * h * h * iOff.w;
          w.x += -sn * bend; w.z += cs * bend;
          return w;
        }
        void main(){
          float side = position.x, t = position.y, part = position.z;
          cs = cos(iRnd.x); sn = sin(iRnd.x); bendK = 0.15 + 0.35 * iRnd.y;
          wind = sin(uTime * 1.6 + iOff.x * 0.35 + iOff.z * 0.25) * 0.5 + sin(uTime * 3.7 + iOff.x * 1.3) * 0.15;
          vec2 ab = uKnightHead.xz - uKnight.xz; float ab2 = dot(ab, ab);
          float ct = ab2 > 1e-4 ? clamp(dot(iOff.xz - uKnight.xz, ab) / ab2, 0.0, 1.0) : 0.0;
          vec2 away = iOff.xz - (uKnight.xz + ab * ct); float kd = length(away);
          // he parts the blades only close by (0.6 m, falling off squared), and
          // leaves a short wake: the last few spots he passed, each leaning the
          // blades outward and along his heading, recovering over a second
          float pf = clamp(1.0 - kd / 0.6, 0.0, 1.0);
          push = normalize(away + 1e-4) * pf * pf * 0.55;
          for (int k = 0; k < 4; k++) {
            vec2 dw = iOff.xz - uWake[k].xy; float rw = length(dw);
            float fw = clamp(1.0 - rw / 0.55, 0.0, 1.0); fw *= fw;
            push += (normalize(dw + 1e-4) * length(uWake[k].zw) * 0.4 + uWake[k].zw * 0.3) * fw;
          }
          vec3 w = gpt(t, part);
          vec3 tg = gpt(min(t + 0.08, 1.0), part) - gpt(max(t - 0.08, 0.0), part);
          tg = length(tg) > 1e-5 ? normalize(tg) : vec3(0.0, 1.0, 0.0);
          float d = -(viewMatrix * vec4(w, 1.0)).z;
          // far blades thin out (the field stays a texture, not a solid carpet)
          // (decided per blade, from its root, so a blade is never half dropped)
          float d0 = -(viewMatrix * vec4(iOff.xyz, 1.0)).z;
          float keep = clamp(1.3 - d0 / 22.0, 0.35, 1.0);
          if (fract(iRnd.y * 53.7 + iRnd.x) > keep || d0 < 0.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          // the stroke faces the camera; its width tapers to the tip but never
          // drops under about a pixel, so thin blades don't break into dots
          float px = 2.0 * d / (projectionMatrix[1][1] * uScreen.y);
          float hw = max(BW * (1.0 - 0.6 * t), 0.5 * px);
          vec3 sv = normalize(cross(tg, normalize(cameraPosition - w)) + 1e-5);
          w += sv * side * hw;
          vH = part == 0.0 ? t : 0.5 + 0.5 * t; vR = iRnd.y; vW = w; vF = 0.0;
          #ifdef FORK
            vF = 1.0;
          #endif
          vec4 mv = viewMatrix * vec4(w, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`;
    const FRAG = FOG_GLSL + NEAR_FADE_GLSL + /* glsl */` uniform float uFgOn, uFgGrass; varying float vH; varying float vR; varying float vDepth; varying vec3 vW; varying float vF;
        void main(){ nearFade(vDepth); if (uMask > 0.5) { gl_FragColor = vec4(vec3(uFgOn > 0.5 ? 0.22 : 0.035), 1.0); return; }
          // near-black moss blades; only the tips catch the light, in bone-green
          // (a few straw, a few pale), so the field reads as lit strokes on dark
          vec3 M = ${glsl('moss')};
          vec3 stem = M * 0.15;
          vec3 tip = mix(M, ${glsl('bone')}, 0.3) * 1.2;
          tip = mix(tip, mix(M, ${glsl('gold')}, 0.3) * 1.2, step(0.86, fract(vR * 7.31)));
          tip = mix(tip, mix(M, ${glsl('bone')}, 0.65) * 1.25, step(0.94, fract(vR * 11.3)));
          // about one blade in five (and half the forks) catches the light; the rest stay dark strokes
          float lit = max(step(0.8, fract(vR * 5.13 + 0.17)), vF * step(0.5, fract(vR * 3.7)));
          tip *= mix(0.1, 0.85 + 0.6 * fract(vR * 13.7), lit);
          float tk = smoothstep(0.74, 0.97, vH);
          vec3 c = mix(stem, tip, tk);
          float patchy = 0.55 + 0.45 * sin(vW.x * 0.21 + sin(vW.z * 0.17) * 2.0) * sin(vW.z * 0.23 + 1.3);
          c *= (0.55 + 0.6 * patchy) * uLight * mix(1.0, uFgGrass, uFgOn);   // (?fggrass=: blade brightness with world glyphs on)
          c *= 1.0 - 0.92 * smoothstep(8.0, 20.0, vDepth);              // the far field fades to black, not to bare ground
          gl_FragColor = vec4(applyFog(c, vDepth), 1.0); }`;
    for (const f of [0, 1]) {
      const cnt = offs[f].length / 4;
      if (!cnt) continue;
      const ig = new THREE.InstancedBufferGeometry().copy(bladeGeo(f));
      ig.instanceCount = cnt;
      ig.setAttribute('iOff', new THREE.InstancedBufferAttribute(new Float32Array(offs[f]), 4));
      ig.setAttribute('iRnd', new THREE.InstancedBufferAttribute(new Float32Array(rnds[f]), 2));
      // (phones: fewer but broader blades, so the dark field still covers the ground)
      const mat = rawMaterial((f ? '#define FORK\n' : '') + `#define BW ${phone ? '0.0085' : '0.0045'}\n` + VERT, FRAG, { side: THREE.DoubleSide });
      mat.uniforms.uFgOn = FG.on; mat.uniforms.uFgGrass = FG.grass; mat.uniforms.uWake = { value: WAKE };
      const mesh = new THREE.Mesh(ig, mat);
      mesh.userData.raw = true; mesh.frustumCulled = false;
      scene.add(mesh);
      if (!f) env.grass = mesh;
      else if (env.grass) env.grass.userData.forks = mesh;
    }
    // pampas and susuki along the water, bamboo by the falls (js/reeds.js)
    env.reeds = plantReeds(scene, { graph, obstacles, phone, material: rawMaterial, FOG: FOG_GLSL });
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
        if (rand() < 0.6) { const z = -30 + rand() * 72; p.z = z; p.x = riverX(z) + (rand() - 0.5) * RIVER_HW * 1.6; p.y = -0.27; p.state = 1; p.life = 4 + rand() * 20; }
        else p.y -= rand() * 3;
      }
    };
    for (let i = 0; i < n; i++) { const p = {}; spawn(p, true); P.push(p); }
    const mesh = new THREE.Mesh(g, rawMaterial(
      /* glsl */`attribute vec4 iP; varying float vDepth; varying vec2 vUv0; varying float vSeed;
        void main(){ float c = cos(iP.w), s = sin(iP.w); vUv0 = uv; vSeed = float(gl_InstanceID);
          vec3 v = vec3(position.x * c - position.y * s * 0.4, position.y * c * 0.6, position.x * s + position.y * c * 0.5);
          vec4 mv = modelViewMatrix * vec4(v + iP.xyz, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
      FOG_GLSL + GFX_GLSL + /* glsl */` varying float vDepth; varying vec2 vUv0; varying float vSeed;
        void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; }
          vec3 pc = ${glsl('blossom', 1.35)} * mix(1.0, uLight, 0.5);
          if (uGlyphs > 0.5) {   // look v2: each petal is a pale coral glyph (palette blossom)
            if (gHidden() || vDepth < 3.0) discard;   // no giant petals on the lens
            float h = fract(vSeed * 0.618);
            float g = gGlyph(h < 0.4 ? 8.0 : h < 0.7 ? 2.0 : 14.0, vUv0);
            if (g < 0.3) discard;
            gl_FragColor = vec4(applyFog(pc * 1.3 * g, vDepth), 1.0); return;
          }
          gl_FragColor = vec4(applyFog(pc, vDepth), 1.0); }`,
      { side: THREE.DoubleSide }));
    mesh.userData.raw = true; mesh.userData.glyphFx = true; mesh.frustumCulled = false;
    scene.add(mesh);
    const arr = pAttr.array;
    updaters.push((dt, t) => {
      for (let i = 0; i < n; i++) {
        const p = P[i];
        p.age += dt;
        const inPond = Math.hypot(p.x - POND.x, p.z - POND.z) < POND.r - 0.3;
        const inRiver = inPond || (p.z > POND.z && Math.abs(p.x - riverX(p.z)) < RIVER_HW);
        if (p.state === 0) {                      // falling, fluttering in the breeze
          p.x += (Math.sin(t * 1.7 + p.ph) * 0.5 + 0.35) * dt;
          p.z += (Math.cos(t * 1.3 + p.ph) * 0.35 + 0.15) * dt;
          p.y -= 0.45 * dt;
          const gy = inRiver ? -0.28 : heightAt(p.x, p.z) + 0.02;
          if (p.y <= gy) { p.y = gy; p.state = inRiver ? 1 : 2; if (inRiver && rand() < 0.5) addRipple(p.x, p.z, 0.8); }
        } else if (p.state === 1) {               // floating downstream with the current
          p.y = -0.27 + Math.sin(t * 2 + p.ph) * 0.01;
          if (inPond && p.z < POND.z + POND.r - 1.5) {        // slow swirl on the pond, drifting to the outlet
            const ax = p.x - POND.x, az = p.z - POND.z;
            p.x += (-az * 0.06 + Math.sin(t * 0.5 + p.ph) * 0.05) * dt; p.z += (ax * 0.06 + 0.12) * dt;
          } else {
            const sp = 1.1 * (1 - Math.pow(Math.min(1, Math.abs(p.x - riverX(p.z)) / RIVER_HW), 2) * 0.6);
            const slope = riverX(p.z + 0.5) - riverX(p.z - 0.5);
            p.z += sp * dt; p.x += (slope * sp + Math.sin(t * 0.8 + p.ph) * 0.1) * dt;
            const off = p.x - riverX(p.z);
            if (Math.abs(off) > RIVER_HW * 0.9) p.x = riverX(p.z) + Math.sign(off) * RIVER_HW * 0.9;
          }
        }
        p.spin += dt * (p.state === 0 ? 3 : 0.35);
        if (p.age > p.life || p.z > 44) spawn(p, false);
        arr[i * 4] = p.x; arr[i * 4 + 1] = p.y; arr[i * 4 + 2] = p.z; arr[i * 4 + 3] = p.spin;
      }
      pAttr.needsUpdate = true;
    });
  }

  // -- spray from the waterfall (raw, additive). Look v2 draws it over the
  // composite (glyphFx): soft mist puffs rolling off the plunge pool and
  // specks of spray as small glyphs
  {
    // rocks that reach into the current break it into whitewater (nearest the water first)
    obstacles.map((o) => ({ o, gap: Math.abs(o.x - riverX(o.z)) - o.r - RIVER_HW }))
      .filter(({ o, gap }) => gap < 0.25 && o.z > POND.z + 2 && o.r < 1.5 && !onBridge(o.x, o.z, 1))
      .sort((a, b) => a.gap - b.gap)
      .forEach(({ o }) => addWhitewater(o.x, o.z, Math.min(0.7, o.r)));
    const n = 320, a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) a.set([(rand() - 0.5) * 3.4, rand(), (rand() - 0.5) * 1.6, rand() * 10], i * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aS', new THREE.BufferAttribute(a, 4));
    const spray = new THREE.Points(g, rawMaterial(
      /* glsl */`attribute vec4 aS; uniform float uTime; uniform float uGlyphs; uniform vec2 uScreen; varying float vA; varying float vDepth; varying float vKind; varying float vSeed;
        void main(){
          vSeed = fract(aS.w * 7.13);
          vKind = uGlyphs > 0.5 && fract(aS.w * 3.7) < 0.35 ? 1.0 : 0.0;          // 1 = mist puff
          float t = fract(uTime * (0.35 + aS.y * 0.4) * (vKind > 0.5 ? 0.3 : 1.0) + aS.w);
          vec3 p = vKind > 0.5 ? vec3(aS.x * (0.7 + t * 0.9), 0.2 + t * (0.8 + aS.y * 1.4), aS.z * 1.5 + t * 2.4)
                               : vec3(aS.x * (1.0 + t * 0.8), t * (1.2 + aS.y * 1.6), aS.z + t * 1.4);
          vA = (1.0 - t) * smoothstep(0.0, vKind > 0.5 ? 0.3 : 0.1, t);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); vDepth = -mv.z;
          float ppm = projectionMatrix[1][1] * uScreen.y * 0.5 / max(vDepth, 0.5);   // px per metre
          gl_PointSize = uGlyphs < 0.5 ? 2.0 + 40.0 / vDepth : vKind > 0.5 ? min(220.0, (0.9 + 1.4 * t) * ppm) : clamp(0.13 * ppm, 4.0, 22.0);
          gl_Position = projectionMatrix * mv; }`,
      FOG_GLSL + GFX_GLSL + /* glsl */` varying float vA; varying float vDepth; varying float vKind; varying float vSeed;
        void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; }
          vec2 pc = gl_PointCoord;
          float d = length(pc - 0.5);
          if (uGlyphs > 0.5) {
            if (d > 0.5 || gHidden()) discard;
            float fog = 1.0 - clamp(1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth), 0.0, 1.0);
            if (vKind > 0.5) { gl_FragColor = vec4(${glsl('moon', 1.3)} * vA * 0.09 * exp(-d * d * 14.0) * fog, 1.0); return; }
            float gi = vSeed < 0.4 ? 1.0 : vSeed < 0.55 ? 2.0 : vSeed < 0.7 ? 3.0 : vSeed < 0.8 ? 14.0 : vSeed < 0.9 ? 27.0 : 28.0;   // . , : o 0 8
            gl_FragColor = vec4(mix(${glsl('moon')}, ${glsl('bone')}, 0.35) * 1.75 * vA * gGlyph(gi, vec2(pc.x, 1.0 - pc.y)) * fog, 1.0);
            return;
          }
          if (d > 0.5) discard;
          gl_FragColor = vec4(${glsl('moon', 1.5)} * vA * (1.0 - d * 2.0) * (0.35 + 0.2 * uLight), 1.0); }`,
      { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    spray.position.set(FOAM.x, -0.25, FOAM.y);
    // cold light off the white water, so the cliff and rocks show at night
    const glow = new THREE.PointLight(HEX.moon, 9, 16, 1.5);
    glow.position.set(FOAM.x, 1.6, FOAM.y + 1.2);
    scene.add(glow);
    spray.userData.raw = true; spray.userData.glyphFx = true; spray.frustumCulled = false;
    scene.add(spray);
  }

  // -- weather: rain streaks, a slow drizzle-to-storm cycle and lightning
  const weather = { rain: 0.3, target: 0.3, hold: 40, flash: 0, boltT: 9, bolt: null, onBolt: null, fixed: null };
  {
    const n = Math.round(quality.grass / 60);
    const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(0.018, 0.55));
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) a.set([rand() * 34, rand() * 16, rand() * 34, rand()], i * 4);
    g.setAttribute('iR', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n;
    const mat = rawMaterial(
      /* glsl */`attribute vec4 iR; uniform float uTime; uniform vec3 uKnight; uniform float uRainVis; uniform float uGlyphs; varying float vA; varying vec2 vUv0; varying float vSeed;
        void main(){
          // a box of rain that follows the knight; each streak loops top to bottom
          vec3 base = uKnight - vec3(17.0, 0.0, 17.0);
          vec3 p = vec3(mod(iR.x - base.x, 34.0), mod(iR.y - uTime * (14.0 + iR.w * 5.0), 16.0), mod(iR.z - base.z, 34.0)) + vec3(base.x, -1.0, base.z);
          p.x += position.y * 0.18; p.y += position.y * (uGlyphs > 0.5 ? 0.45 : 1.0); p += vec3(position.x * (uGlyphs > 0.5 ? 11.0 : 1.0), 0.0, 0.0);
          vUv0 = uv; vSeed = iR.w;
          vA = step(iR.w, uRainVis) * (0.35 + 0.65 * fract(iR.w * 7.3));
          if (uGlyphs > 0.5) vA *= 0.6 * smoothstep(5.0, 10.0, -(viewMatrix * vec4(p, 1.0)).z);   // no giant glyphs on the lens
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      GFX_GLSL + /* glsl */`uniform float uMask; uniform float uLight; varying float vA; varying vec2 vUv0; varying float vSeed;
        void main(){ if (uMask > 0.5 || vA < 0.01) { gl_FragColor = vec4(0.0); return; }
          if (uGlyphs > 0.5) {   // look v2: falling ':' and ';'
            if (gHidden()) discard;
            float g = gGlyph(fract(vSeed * 13.1) < 0.5 ? 3.0 : 4.0, vUv0);
            if (g < 0.06) discard;
            gl_FragColor = vec4(${glsl('moon', 1.4)} * vA * g * (0.9 + 0.3 * uLight), 1.0); return;
          }
          gl_FragColor = vec4(${glsl('moon', 1.3)} * vA * (0.22 + 0.1 * uLight), 1.0); }`,
      { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    mat.uniforms.uRainVis = { value: 0.3 };
    const mesh = new THREE.Mesh(g, mat);
    mesh.userData.raw = true; mesh.userData.glyphFx = true; mesh.frustumCulled = false;
    scene.add(mesh);

    // the bolt: a jagged raw line from the sky to the ground, shown for a blink
    const boltGeo = new THREE.BufferGeometry();
    boltGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(40 * 3), 3));
    const bolt = new THREE.Line(boltGeo, new THREE.LineBasicMaterial({ color: mixed('moon', 'bone', 0.4), fog: false }));
    bolt.userData.raw = true; bolt.frustumCulled = false; bolt.visible = false;
    scene.add(bolt);
    const strike = (k) => {
      const x = k.x + (rand() - 0.5) * 14, z = k.z - 4 - rand() * 8, p = boltGeo.attributes.position;
      let bx = x, bz = z;
      for (let i = 0; i < 40; i++) {
        const y = 22 - i * (22 - heightAt(x, z)) / 39;
        bx += (rand() - 0.5) * 0.9; bz += (rand() - 0.5) * 0.5;
        p.setXYZ(i, i === 39 ? x : bx, y, i === 39 ? z : bz);
      }
      p.needsUpdate = true; bolt.visible = true; weather.boltLife = 0.18;
      weather.flash = 1;
      weather.onBolt?.(Math.hypot(x - k.x, z - k.z));
    };
    updaters.push((dt) => {
      if (weather.fixed !== null) weather.target = weather.fixed;
      else if ((weather.hold -= dt) <= 0) {
        weather.hold = 35 + rand() * 50;
        const r = rand();
        weather.target = r < 0.35 ? 0.08 : r < 0.75 ? 0.3 : 0.8;   // drizzle, rain, storm
      }
      weather.rain += (weather.target - weather.rain) * Math.min(1, dt * 0.15);
      SHARED.uRain.value = weather.rain;
      mat.uniforms.uRainVis.value = Math.min(1, weather.rain * 1.1);
      weather.flash = Math.max(0, weather.flash - dt * 3.5);
      if (bolt.visible && (weather.boltLife -= dt) <= 0) bolt.visible = false;
      if (weather.rain > 0.55 && (weather.boltT -= dt) <= 0) {
        weather.boltT = 7 + rand() * 14;
        strike(SHARED.uKnight.value);
      }
    });
  }

  // -- fireflies (raw points, blue-white like the reel's motes)
  {
    const n = 220, a = new Float32Array(n * 3), ph = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (rand() - 0.5) * 42, z = -18 + rand() * 39; a.set([x, heightAt(x, z) + 0.3 + rand() * 1.6, z], i * 3); ph[i] = rand() * 100; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
    const pts = new THREE.Points(g, rawMaterial(
      /* glsl */`attribute float aPh; uniform float uTime; uniform float uGlyphs; varying float vA; varying float vDepth; varying float vPh;
        void main(){ vec3 p = position + vec3(sin(uTime * 0.4 + aPh), sin(uTime * 0.7 + aPh * 1.3) * 0.3, cos(uTime * 0.5 + aPh));
          vA = pow(max(0.0, sin(uTime * 1.2 + aPh * 3.0)), 3.0); vPh = aPh;
          vec4 mv = modelViewMatrix * vec4(p, 1.0); vDepth = -mv.z; gl_PointSize = uGlyphs > 0.5 ? 6.0 + 85.0 / vDepth : 2.0 + 30.0 / vDepth; gl_Position = projectionMatrix * mv; }`,
      FOG_GLSL + GFX_GLSL + /* glsl */` varying float vA; varying float vDepth; varying float vPh;
        void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; }
          if (uGlyphs > 0.5) {   // look v2: a gold '*' or '+' that winks on and off, bright enough to bloom
            if (gHidden()) discard;
            float g = gGlyph(fract(vPh * 0.37) < 0.5 ? 8.0 : 7.0, vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y));
            if (g < 0.05 || vA < 0.01) discard;
            gl_FragColor = vec4(${glsl('gold', 2.8)} * vA * uNight * g, 1.0); return;
          }
          float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard;
          gl_FragColor = vec4(${glsl('moon', 2.2)} * vA * uNight * (1.0 - d * 2.0), 1.0); }`,
      { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    pts.userData.raw = true; pts.userData.glyphFx = true; pts.frustumCulled = false;
    scene.add(pts);
  }
  onProgress?.(1);

  // contact shadow: darken the ground where buildings, trees and rocks meet it
  if (TEX_ON) {
    const col = ground.geometry.attributes.color, gp = ground.geometry.attributes.position;
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i), z = gp.getZ(i);
      if (Math.abs(x) > 40 || Math.abs(z) > 36) continue;
      let ao = 1;
      for (const o of obstacles) {
        const d = Math.hypot(x - o.x, z - o.z) - o.r * 0.85;
        if (d < 2.2) ao *= 1 - 0.4 * (1 - THREE.MathUtils.smoothstep(d, -0.4, 2.2));
      }
      if (ao < 1) col.setXYZ(i, col.getX(i) * ao, col.getY(i) * ao, col.getZ(i) * ao);
    }
    col.needsUpdate = true;
  }

  return {
    graph, obstacles, stops, clickables, ground, buildingAt, weather, textured: TEX_ON,
    canopies: [...blossomPts, ...treeCanopies],   // crowns as spheres { c, r }: the camera keeps its view out of them
    more: moreProps,
    env: Object.assign(env, { hemi, key: moon, lamp: flameMat.userData.lamp, flameMat, ground }),
    update(dt, t) { SHARED.uTime.value = t; updaters.forEach((u) => u(dt, t)); },
  };
}

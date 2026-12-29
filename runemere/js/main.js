// Runemere: boot, renderer and the glyph post chain, the frame loop, input,
// landmark arrival and reading, and the RM hook API for story (r6) and life
// (r7) modules. Contracts: runemere/README.md.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { AsciiPass, SG, surfaceGlyphs, rawUniforms } from '../../js/ascii.js';
import { MistPass } from '../../js/mist.js';
import * as GEO from './geo.js';
import { Terrain } from './terrain.js';
import { Landmarks, STOP_IDS } from './landmarks.js';
import { Player } from './player.js';
import { CameraRig, SHOTS } from './camera.js';
import { RIM } from '../../js/knight.js';
import { GlyphBursts } from '../../js/sparks.js';
import { Sky, TIMES } from './sky.js';
import { makeGrass } from './grass.js';
import { GU, glyphAtlas, index as gIndex, rawMaterial, refreshAtlasWhenFontsLoad } from './glyphs.js';
import { UI } from './ui.js';
import { buildScenery } from './scenery/index.js';
import { upgrade, standIns } from '../../js/lite.js';
import { warmUp, nextFrame } from '../../js/warmup.js';   // (nextFrame: a frame between long steps, so the loader keeps drawing)
import { makeReveal } from '../../js/reveal.js';
import { dressBuildings } from './scenery/buildings.js';

const params = new URLSearchParams(location.search);
const mobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const portrait = () => innerWidth < innerHeight;
const t0 = performance.now();
// The loading screen (../js/loader.js) reads these: progress 0..1 and the step
// it is on. It stays up until the whole valley is ready, so the first frame
// anyone sees is the finished world, with nothing popping in after it:
//   Raising the hills    the terrain, water, sky, grass and scenery (built here)
//   Raising the halls    every file: the landmarks (full models), the ronin, the
//                        folk; progress is their bytes (see `load` below)
//   Lighting the runes   textures uploaded and shaders compiled, a chunk at a time
//   Waking the ronin     a few frames drawn behind the loader (warmUp)
// A slow line gets LOAD_CAP seconds (?loadcap=N); then the valley opens with
// what has arrived, and the rest rises into place as it comes (growIn).
const LD_STEPS = [[0, 'Raising the hills'], [0.12, 'Raising the halls'], [0.8, 'Lighting the runes'], [0.94, 'Waking the ronin']];
const progress = (k) => { k = Math.max(window.__loadP || 0, Math.min(1, k)); window.__loadP = k; window.__loadMsg = LD_STEPS.filter(([at]) => k >= at).pop()[1]; };
progress(0);
const LOAD_CAP = +(params.get('loadcap') || 45) * 1000;
let revealed = false;
// lift it once the valley is ready (or the cap has passed), before the intro plays
function liftLoader() {
  const el = document.getElementById('loader');
  revealed = true;
  if (!el || el.classList.contains('done')) return;
  window.__loadP = 1; window.__loadMsg = 'Waking the ronin';   // (the last step shows before the panel says rendering)
  reveal.arm(el);   // the world draws its first frames under the loader; once they come steadily it lifts and fades over them as the camera glides in (../../js/reveal.js)
  setTimeout(() => el.remove(), 30000);   // (only if the world never draws)
}

// ------------------------------------------------------------------ events
const listeners = new Map();
const on = (e, fn) => { if (!listeners.has(e)) listeners.set(e, new Set()); listeners.get(e).add(fn); };
const off = (e, fn) => { listeners.get(e)?.delete(fn); };
const emit = (e, data) => { for (const fn of listeners.get(e) || []) { try { fn(data); } catch (err) { console.error('[runemere] listener', e, err); } } };

// content first: the page already shows it as HTML; the world reads the same file
const content = await fetch('content.json').then((r) => r.json()).catch(() => null);
const ui = new UI(content || { site: { name: 'Suraj Kumar', role: 'CS & Design at SUTD', city: 'Singapore' } });

// ---------------------------------------------------------------- renderer
let renderer;
try {
  const c = document.createElement('canvas');
  if (!c.getContext('webgl2')) throw new Error('no WebGL2');
  renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('gl'), antialias: false, powerPreference: 'high-performance' });
} catch (err) {
  console.warn('[runemere] no 3D, showing the plain portfolio', err);
  document.body.classList.add('no-world'); document.body.classList.remove('booting');
  document.getElementById('loader')?.remove();
  await new Promise(() => {});
}
const DPR = Math.min(devicePixelRatio || 1, mobile ? 1 : 1.5);
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = +(params.get('exposure') || 1.45);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 1400);
const reveal = makeReveal(camera, { back: 2.4 });   // the ease-in under the loader's exit

// ------------------------------------------------------- the glyph pipeline
const composer = new EffectComposer(renderer);
const ascii = new AsciiPass(scene, camera, { cell: 9, samples: mobile ? 0 : 4 });
ascii.ascii = !params.has('raw');
ascii.mat.uniforms.uLook.value = 1;                     // glyphs on black, depth-edge strokes
ascii.cellCss = +(params.get('cell') || (mobile ? 7 : 9));
ascii.knightCss = +(params.get('kcell') || (mobile ? 4 : 4.5));
SG.on.value = params.get('sg') === '0' ? 0 : 1;         // glyphs printed on solid surfaces
RIM.value = +(params.get('rim') ?? 2.2);                 // the hero's fresnel rim (as the main site's look v2)
SG.px.value = +(params.get('sgpx') || 8) * DPR;
for (const k of ['base', 'lift', 'fill', 'inkBr', 'ink']) if (params.has('sg' + k)) SG[k].value = +params.get('sg' + k);
for (const [k, u] of Object.entries({ black: 'uBlack', edget: 'uEdgeT', sky: 'uSky', gain: 'uGain' })) if (params.has(k)) ascii.mat.uniforms[u].value = +params.get(k);
composer.addPass(ascii);
const mist = params.get('mist') !== '0' ? new MistPass(camera, ascii.maskRT.depthTexture) : null;
if (mist) { mist.uniforms.uFall.value = 0.14; mist.uniforms.uDen.value = 0.014; mist.uniforms.uSkyOff.value = 1; composer.addPass(mist); }
// a guard before the bloom: no pixel goes in below 0, above 6 or not a
// number. A few ground pixels by day come out of the scene pass at +-1e4 or
// more (the ground's lit colour dips below zero there and the surface-glyph
// hue, colour / max channel, blows it up); one such pixel was enough for the
// bloom's blur to spread a white fog over a quarter of the screen.
const bloomGuard = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uMax: { value: 6 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`uniform sampler2D tDiffuse; uniform float uMax; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      if (any(isnan(c.rgb)) || any(isinf(c.rgb))) c.rgb = vec3(0.0);
      gl_FragColor = vec4(clamp(c.rgb, 0.0, uMax), c.a);
    }`,
});
composer.addPass(bloomGuard);
// the bloom: soft at dusk and night (the sun's rim, the moon, lanterns), all
// but off by day so the day stays crisp and saturated; strength and
// threshold follow the sun's height (frame loop)
const BLOOM = mobile ? 0.6 : 0.9;
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), BLOOM * 0.85, 0.55, 1.2);
composer.addPass(bloom);
composer.addPass(new OutputPass());
// vignette 0.35 and film grain 0.04 (§1.3); no chromatic aberration
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: 0.35 }, uGrain: { value: 0.04 }, uRes: { value: new THREE.Vector2(innerWidth, innerHeight) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`uniform sampler2D tDiffuse; uniform float uTime, uVig, uGrain; uniform vec2 uRes; varying vec2 vUv;
    float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
      c *= 1.0 - uVig * smoothstep(0.35, 1.05, length(q));
      c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * uGrain * (0.4 + c);
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`,
});
composer.addPass(grade);

const onResize = [];   // (the sky's glyph cells, once it exists)
const resize = () => {
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  grade.uniforms.uRes.value.set(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  onResize.forEach((f) => f());
};
addEventListener('resize', resize);
GU.uCamPx.value = 9 * DPR;
glyphAtlas(); refreshAtlasWhenFontsLoad();

// glyphs on every solid material under `root` (cell: glyph width in metres)
function glyphs(root, { cell = 0.035, density = 0.7 } = {}) {
  if (!SG.on.value) return;
  root.traverse((m) => {
    if (!m.isMesh || m.userData.raw) return;
    for (const x of [].concat(m.material)) {
      if (!x || !x.isMeshStandardMaterial || x.transparent || (x.alphaTest > 0 && x.map)) continue;
      surfaceGlyphs(x, cell, density, m);
    }
  });
}
// the hero prints glyphs on every surface but his glowing ones (the main site's heroGlyphs)
// (Runemere's hero keeps more of his own colours under the glyphs: navy plate, blue hakama, red scarf and lacing, straw kasa)
// (a material's userData.rmInk sets its own ink mix (player.js): the navy plate prints pale stitches, not blue on blue)
// (userData.rmCell scales its glyph cell: the plate's stitches print finer and denser than the cloth's;
//  userData.rmInkBr its ink brightness: the kasa's gold strokes stay dark gold, not cream)
// (the ink and the ground under it take the material's own hue, not the light's, so dusk's violet light leaves him blue, red, white and straw)
const HERO_SG = { uSgBase: { value: 0.8 }, uSgInk: { value: 0.8 } };
const HERO_HUE = ['vec3 hue = outgoingLight / max(mx, 1e-4);', 'vec3 hue = mix(outgoingLight / max(mx, 1e-4), diffuseColor.rgb / max(max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), 1e-4), 0.75 * hero);\n        outgoingLight = mix(outgoingLight, hue * lum * 1.2, 0.6 * hero);'];
const heroGlyphs = (root, cell, density = 1) => { if (SG.on.value) root.traverse((m) => { if (m.isMesh && !m.userData.raw) [].concat(m.material).forEach((x) => { if (!x || x.userData.sg) return; surfaceGlyphs(x, cell * (x.userData.rmCell || 1), density, m); if (!x.userData.sg) return; const prev = x.onBeforeCompile; x.onBeforeCompile = (sh, r) => { prev(sh, r); Object.assign(sh.uniforms, HERO_SG); if (x.userData.rmInk !== undefined) sh.uniforms.uSgInk = { value: x.userData.rmInk }; if (x.userData.rmInkBr !== undefined) sh.uniforms.uSgInkBr = { value: x.userData.rmInkBr }; sh.fragmentShader = sh.fragmentShader.replace(...HERO_HUE); }; const key = x.customProgramCacheKey(); x.customProgramCacheKey = () => key + '|rmhero'; }); }); };
progress(0.02);
await nextFrame();

// ------------------------------------------------------------------- world
window.__boot = {};
let tb = performance.now();
const terrain = new Terrain({ mobile });
window.__boot.field = Math.round(performance.now() - tb);
progress(0.04); await nextFrame(); tb = performance.now();
scene.add(terrain.buildGround(params));
// the ground prints its own glyphs (they stick to it, like the clip's grass
// and stone); ?ground=screen gives it the composite's screen-space glyphs instead
if (params.get('ground') !== 'screen' && SG.on.value) {
  terrain.ground.userData.ground = false;
  surfaceGlyphs(terrain.ground.material, +(params.get('gcell') || 0.16), +(params.get('gden') || 0.55), terrain.ground);
}
window.__boot.ground = Math.round(performance.now() - tb);
progress(0.06); await nextFrame(); tb = performance.now();
scene.add(terrain.buildWater());
window.__boot.water = Math.round(performance.now() - tb);
progress(0.07);

// ------------------------------------------------------------------ files
// What the loading screen waits for, weighed in bytes. Every file a three.js
// loader fetches goes through the default LoadingManager (the landmarks, the
// ronin, the folk, the boat, the horse, and anything a module adds later), so
// its start and end are seen here; a landmark also reports its bytes as they
// arrive. A file of unknown size counts as EST bytes until it is done.
const load = { w: new Map(), url: new Map(), inflight: new Set(), EST: 400e3 };
{
  const dm = THREE.DefaultLoadingManager, start = dm.itemStart, end = dm.itemEnd;
  const skip = (u) => /^(blob|data):/.test(u);
  dm.itemStart = function (u) { if (!skip(u)) { load.inflight.add(u); if (!load.url.has(u) && !load.w.has(u)) load.w.set(u, { w: load.EST, f: 0 }); } start.call(this, u); };
  dm.itemEnd = function (u) {
    load.inflight.delete(u);
    const k = load.url.get(u), e = load.w.get(k || u); if (e) e.f = 1;
    end.call(this, u); filesProgress();
  };
}
const loadFrac = () => { let a = 0, b = 0; for (const e of load.w.values()) { a += e.w * e.f; b += e.w; } return b ? a / b : 0; };
const filesProgress = () => { if (!revealed) progress(0.12 + 0.68 * loadFrac()); };
// the decoder works in two workers, so unpacking a model never blocks the page
try { MeshoptDecoder.useWorkers(2); } catch (e) { /* no workers: decoded on the page, as before */ }
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);   // the models are Meshopt-compressed (tools/compress/models.sh)
const landmarks = new Landmarks({
  scene, terrain, loader, glyphs, blockoutOnly: params.get('blockout') === '1',
  onSlot: (ev, slot) => { if (ev === 'modelLoaded') { setupLights(slot); if (revealed) growIn(slot); emit('modelLoaded', slot); } },
  // a landmark's own bytes (its file's size, once the response says it)
  onProgress: (slot, got, total, url) => {
    const k = 'lm:' + slot.id;
    if (url && !load.url.has(url)) { load.url.set(url, k); load.w.delete(url); }
    const e = load.w.get(k) || { w: 900e3, f: 0 };
    if (total > 0) { e.w = total; e.f = Math.max(e.f, Math.min(0.92, got / total)); }   // (the rest when it is parsed and placed)
    load.w.set(k, e); filesProgress();
  },
});
// each listed landmark counts from the start, before its file is asked for
landmarks.index.then(() => { for (const s of landmarks.list) if (!landmarks.available || landmarks.available.has(s.model)) if (!load.w.has('lm:' + s.id)) load.w.set('lm:' + s.id, { w: 900e3, f: 0 }); });
terrain.landmarks = landmarks;

const sky = new Sky(scene, { mobile });
// the arrival opens at golden hour (t 0); ?t=0..1 or ?time=dusk|sunset|night|predawn|day picks another
const tq = (params.get('time') || '').toLowerCase();
const T0 = params.has('t') ? +params.get('t') : tq in TIMES ? TIMES[tq] : isFinite(parseFloat(tq)) ? +tq : 0;
sky.apply(T0); sky.to = T0; sky.from = T0;
const skyCell = () => sky.setCell((mobile ? 8.5 : 9) * DPR, innerHeight * DPR, portrait());
skyCell(); onResize.push(skyCell);

// each landmark's warm light (§1.3): an ember until the landmark is read
const lightRoot = new THREE.Group(); lightRoot.name = 'landmark-lights'; scene.add(lightRoot);
const AMBER = new THREE.Color(0xff9a3c), EMBER = new THREE.Color(0x5a1a10);
function setupLights(slot) {
  for (const l of slot.lights) { lightRoot.remove(l.light, l.flame); }
  slot.lights = [];
  for (const a of slot.anchors.light) {
    // only stops and the koi bridge carry real lights (budget: <= 6-8 point lights)
    if (!slot.stop && slot.id !== 'koi') continue;
    const light = new THREE.PointLight(a.color || 0xff9a3c, 0, a.range || 20, 1.6);
    light.position.copy(a.pos);
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: 0x000000, fog: false }));
    flame.position.copy(a.pos);
    lightRoot.add(light, flame);
    slot.lights.push({ light, flame, anchor: a, base: a.intensity || 6, ember: a.role === 'ember' });
  }
}
landmarks.list.forEach(setupLights);
progress(0.08);

// the reader
const player = new Player({ terrain, landmarks });
scene.add(player.object);
const START = GEO.toWorld(57, 45);
player.teleport(START.x, START.z, Math.atan2(70 - 57, -(60 - 45)));   // facing the arch (NE)

// grass: kept off paths, water, rock and landmark footprints
let grass = null, grassField = null;
const GRASS_TILE = mobile ? 56 : 84;
if (params.get('grass') !== '0') {
  const blockers = landmarks.list.filter((s) => s.id !== 'ink').map((s) => ({ x: s.plan.x, y: s.plan.y, r: { A: 5, B: 9, C: 0, D: 7, E: 4, F: 10, koi: 6, weir: 7, isle: 0, jetty: 2, pell: 3 }[s.id] ?? 4 }));
  GEO.PLOTS.forEach((p) => blockers.push({ x: p.x, y: p.y, r: 5.5 }));
  tb = performance.now();
  const field = grassField = terrain.fieldTexture(blockers);
  window.__boot.grassField = Math.round(performance.now() - tb);
  progress(0.09); await nextFrame();
  grass = makeGrass({ field, count: +(params.get('grassn') || (mobile ? 30000 : 110000)), tile: GRASS_TILE });
  ascii.fxScene.add(grass.mesh);
  grass.uniforms.uBase = sky.look.grass; grass.uniforms.uTip = sky.look.tip;   // the time of day's grass (sky.js)
}
// what fills the valley between the stops: far ranges, groves, stones,
// lanterns, mist, tufts, contours (scenery/, docs/plans/runemere-landscape.md)
progress(0.1); await nextFrame();
tb = performance.now();
const scenery = buildScenery({ scene, fxScene: ascii.fxScene, terrain, landmarks, sky, camera, glyphs, mobile, params, field: grassField, tile: GRASS_TILE });
window.__boot.scenery = Math.round(performance.now() - tb);
dressBuildings({ scene, fxScene: ascii.fxScene, landmarks, on, glyphs, mobile, params });   // colour and dressing for the landmark buildings

const rig = new CameraRig(camera, { terrain, portrait, reducedMotion, keyHold: params.get('keyhold') === '1' });
rig.yaw = player.yaw + Math.PI;
// gold digits along the cut's arc (the main site's GlyphBursts), drawn with the glyph effects
const bursts = new GlyphBursts();
ascii.fxScene.add(bursts.mesh);
// what he glances at: the landmark lanterns, then the landmarks themselves
player.lookTargets = () => {
  const out = [];
  for (const s of landmarks.list) {
    for (const L of s.lights) out.push(L.light.position);
    if (s.stop || s.id === 'koi') out.push(s.position.clone().setY(s.position.y + 2));
  }
  return out;
};
// solid landmark meshes keep the camera's view of him clear (foliage never pulls it in)
const refreshColliders = () => rig.setColliders(landmarks.list.map((s) => s.group));
on('modelLoaded', () => { refreshColliders(); for (const k in standCache) delete standCache[k]; });
progress(0.11);

// ------------------------------------------------------------- the RM API
const updates = new Set();
const modules = [];
let contentHandler = null;
const RM = {
  THREE, scene, camera, renderer, composer, fxScene: ascii.fxScene,
  params, mobile, reducedMotion,
  geo: GEO,
  coords: {
    toWorld: (x, y, z) => { const v = GEO.toWorld(x, y, 0); v.y = z === undefined ? terrain.heightAt(v.x, v.z) : z; return v; },
    toPlan: GEO.toPlan, facingToYaw: GEO.facingToYaw,
  },
  terrain: {
    heightAt: (X, Z) => terrain.heightAt(X, Z), walkHeightAt: (X, Z) => terrain.walkHeightAt(X, Z),
    waterAt: (X, Z) => terrain.waterAt(X, Z), normalAt: (X, Z, o) => terrain.normalAt(X, Z, o),
    canStand: (X, Z) => terrain.canStand(X, Z), raycast: (nx, ny) => raycastNdc(nx, ny),
    get ground() { return terrain.ground; }, get water() { return terrain.water; },
  },
  player: {
    get object() { return player.object; }, get position() { return player.position; },
    get yaw() { return player.yaw; }, get speed() { return player.speed; },
    moveTo: (X, Z) => player.moveTo(X, Z), stop: () => player.stop(), teleport: (X, Z, yaw) => player.teleport(X, Z, yaw),
    get locked() { return player.locked; }, set locked(v) { player.locked = !!v; },
    setVisible: (v) => player.setVisible(v),
  },
  time: {
    get t() { return sky.t; }, set: (t, s = reducedMotion ? 1 : 6) => { sky.set(t, s); emit('timeChange', { t }); },
    get night() { return sky.night; }, get moonDir() { return sky.moonDir; }, get sunDir() { return sky.sunDir; },
  },
  landmarks: {
    get list() { return landmarks.list; }, get: (id) => landmarks.get(id),
    light: (id) => lightLandmark(landmarks.get(id)), get litCount() { return landmarks.litCount; },
  },
  content,
  openContent: (section, id) => openContent(section, id),
  closeContent: () => closeContent(),
  setContentHandler: (fn) => { contentHandler = fn; },
  cameraRig: {
    goToKey: (k, o) => rig.goToKey(k, o), release: (d) => rig.release(d), setOverride: (fn) => rig.setOverride(fn),
    get mode() { return rig.mode; },
  },
  intro: { running: false, skip: () => skipIntro() },
  addUpdate: (fn) => { updates.add(fn); return () => updates.delete(fn); },
  on, off, emit,
  scenery, sky,
  glyph: { surfaceGlyphs, SG, get atlas() { return glyphAtlas(); }, index: gIndex, rawMaterial, sceneDepth: rawUniforms.tSceneDepth, apply: glyphs },
  ui: { toast: (t) => ui.toast(t), speak: (t, ms) => ui.speak(t, ms) },
};
window.Runemere = RM;
export { RM };

// ------------------------------------------------------------------ reading
function lightLandmark(slot) {
  if (!slot || slot.lit) return;
  slot.lit = true; slot.litAt = performance.now();
  if (slot.stop) ui.markLit(slot.stop);
  RM.time.set(landmarks.litCount / 5);
  emit('landmarkLit', slot);
}
function openContent(section, id) {
  if (!section) return;
  emit('openContent', { section, id });
  for (const m of modules) if (m.openContent && m.openContent(section, id, RM) === true) return;
  if (contentHandler && contentHandler(section, id, RM) === true) return;
  ui.show(section, id);
  const slot = landmarks.list.find((s) => s.section === section);
  if (slot) lightLandmark(slot);
}
function closeContent() { if (!ui.open) return; ui.hide(); emit('closeContent', {}); }
ui.onClose = closeContent;

// --------------------------------------------------------- the intro (§2.2)
// The built-in intro: the K0 crane up the arch, then the reader's view. A
// story module can replace it (its `intro`). Skippable from the first frame.
let introDone = false, introSkip = null;
async function playIntro() {
  RM.intro.running = true; emit('introStart');
  const story = modules.find((m) => m.intro);
  player.locked = true;
  try {
    if (story) await Promise.race([story.intro(RM), new Promise((r) => { introSkip = r; })]);
    else if (params.get('intro') !== '0' && !reducedMotion) {
      rig.mode = 'intro';
      const k0 = rig.keyPose('K0'), lift = k0.p.clone(); lift.y = Math.max(lift.y, terrain.heightAt(lift.x, lift.z) + 2);
      const top = lift.clone(); top.y += 10;
      const dur = 4.2;
      await new Promise((resolve) => {
        introSkip = resolve;
        const tStart = performance.now();
        const step = () => {
          const k = Math.min(1, (performance.now() - tStart) / 1000 / dur);
          if (introDone) return resolve();
          const e = k * k * (3 - 2 * k);
          rig.apply({ p: lift.clone().lerp(top, e), at: k0.at, fov: k0.fov });
          if (k >= 1) resolve(); else requestAnimationFrame(step);
        };
        step();
      });
    }
  } catch (e) { console.error('[runemere] intro', e); }
  introDone = true; RM.intro.running = false;
  player.locked = false;
  rig.mode = 'follow'; rig.release(reducedMotion ? 0.01 : 1.6);
  liftLoader(); document.getElementById('ld-skip')?.classList.add('gone');
  emit('introEnd');
}
function skipIntro() { introDone = true; if (introSkip) introSkip(); }
document.getElementById('ld-skip').addEventListener('click', skipIntro);

// ---------------------------------------------------------------- arrival
// the reader walked into a landmark's trigger: tell the modules, show the prompt
let here = null;
function checkLandmarks() {
  const p = player.position;
  let best = null, bd = 1e9;
  for (const s of landmarks.list) {
    if (!s.trigger) continue;
    const d = Math.hypot(p.x - s.trigger.pos.x, p.z - s.trigger.pos.z);
    const inside = d < s.trigger.radius * (s.inside ? 1.15 : 1);   // a little hysteresis
    if (inside !== s.inside) {
      s.inside = inside;
      const ev = inside ? 'enterLandmark' : 'leaveLandmark';
      emit(ev, s);
      for (const m of modules) { const f = inside ? m.onEnterLandmark : m.onLeaveLandmark; if (f) try { f(s, RM); } catch (e) { console.error(e); } }
    }
    if (inside && s.section && d < bd) { bd = d; best = s; }
  }
  if (best !== here) { here = best; ui.prompt(here && !ui.open ? here : null, () => here && openContent(here.section)); }
}

// ------------------------------------------------------------------- input
const keys = new Set();
function raycastNdc(nx, ny) {
  const r = new THREE.Raycaster(); r.setFromCamera(new THREE.Vector2(nx, ny), camera);
  return terrain.raycastRay(r.ray.origin, r.ray.direction);
}
const canvas = renderer.domElement;
let down = null;
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: 0, t: performance.now() }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!down || e.pointerId !== down.id) return;
  const dx = e.clientX - down.x, dy = e.clientY - down.y;
  down.moved += Math.hypot(dx, dy); down.x = e.clientX; down.y = e.clientY;
  if (down.moved > 6) rig.orbit(dx, dy);
});
canvas.addEventListener('pointerup', (e) => {
  if (!down || e.pointerId !== down.id) return;
  const click = down.moved < 8 && performance.now() - down.t < 600; down = null;
  if (!click) return;
  if (RM.intro.running) { skipIntro(); return; }
  if (ui.open) { closeContent(); return; }
  const nx = (e.clientX / innerWidth) * 2 - 1, ny = -(e.clientY / innerHeight) * 2 + 1;
  const hit = raycastNdc(nx, ny);
  const data = { point: hit, ndc: { x: nx, y: ny }, event: e, handled: false };
  emit('click', data);
  if (data.handled || !hit || player.locked) return;
  // a click on (or right by) a landmark walks to its trigger
  const slot = landmarks.list.find((s) => s.trigger && s.stop && Math.hypot(hit.x - s.position.x, hit.z - s.position.z) < Math.max(8, s.trigger.radius * 0.6));
  const goal = slot ? standPoint(slot) : hit;
  player.moveTo(goal.x, goal.z, true);
});
canvas.addEventListener('wheel', (e) => { e.preventDefault(); rig.zoom(e.deltaY); }, { passive: false });

addEventListener('keydown', (e) => {
  if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (document.body.classList.contains('plain')) { if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') ui.setPlain(false); return; }
  const k = e.key.toLowerCase();
  if (RM.intro.running && ['escape', 'enter', ' '].includes(k)) { skipIntro(); return; }
  if (k === 'escape') { if (ui.open) closeContent(); else if (rig.mode === 'key') rig.release(); return; }
  if (k === 'enter' && here && !ui.open && e.target === document.body) { openContent(here.section); return; }
  if (k === 'p') { ui.setPlain(true); return; }
  if (/^[1-6]$/.test(k)) { travelTo(STOP_IDS[+k - 1]); return; }
  if (k === 'n') { travelTo(nextStop(1)); return; }
  if (k === 'b') { travelTo(nextStop(-1)); return; }
  if (k === 'c') { const ks = Object.keys(GEO.CAM_KEYS); const i = ks.indexOf(rig.heldKey); rig.goToKey(ks[(i + 1) % ks.length], { hold: true }); return; }
  if (k === 't' && params.has('debug')) { RM.time.set((Math.round(sky.to * 5) + 1) % 6 / 5, 2); return; }
  const code = codeOf(e);
  if (code === 'KeyQ') rig.orbit(-40, 0); if (code === 'KeyE') rig.orbit(40, 0);
  if (MOVE[code] && !e.metaKey && !e.ctrlKey && !e.altKey) { keys.add(code); e.preventDefault(); if (rig.mode === 'key') rig.release(); return; }
  keys.add(k);
});
// movement goes by physical key (e.code), so WASD sits in the same place on
// Dvorak, Colemak or AZERTY; letters for the other commands keep their names
const MOVE = { KeyW: [1, 0], ArrowUp: [1, 0], KeyS: [-1, 0], ArrowDown: [-1, 0], KeyD: [0, 1], ArrowRight: [0, 1], KeyA: [0, -1], ArrowLeft: [0, -1] };
const KEY_CODE = { w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD', q: 'KeyQ', e: 'KeyE', arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight' };
const codeOf = (e) => e.code || KEY_CODE[(e.key || '').toLowerCase()] || '';
addEventListener('keyup', (e) => { keys.delete(codeOf(e)); keys.delete(e.key.toLowerCase()); });
addEventListener('blur', () => keys.clear());
const keyFrame = { sig: '', last: '', at: -1e9, taken: 0, fx: 0, fz: -1 }, keyDir = new THREE.Vector3();
function readKeys() {
  // (keys holds physical codes for movement: KeyW, ArrowUp, ...; see MOVE)
  let f = 0, r = 0;
  for (const c of keys) { const m = MOVE[c]; if (m) { f += m[0]; r += m[1]; } }
  f = Math.sign(f); r = Math.sign(r);   // (W and ArrowUp together: still one step forward)
  rig.steering = !!(f || r);
  // Camera-relative, as on the main site (root js/main.js readKeys): the frame
  // is taken from where the lens looks when the keys change, and held while they
  // stay down, so a turning camera never walks him in circles. The same keys
  // again within 1.5 s keep it, unless the visitor has turned the view since.
  const sig = rig.steering ? `${f},${r}` : '', now = performance.now(), F = keyFrame;
  const again = sig && !F.sig && sig === F.last && now - F.at < 1500 && rig.lastInput <= F.taken;
  if (!sig && F.sig) { F.last = F.sig; F.at = now; }
  if (sig && sig !== F.sig && !again) {
    camera.getWorldDirection(keyDir); keyDir.y = 0;
    if (keyDir.lengthSq() < 1e-6) keyDir.set(-Math.sin(rig.yaw), 0, -Math.cos(rig.yaw));
    keyDir.normalize(); F.fx = keyDir.x; F.fz = keyDir.z; F.taken = now;
  }
  F.sig = sig;
  const fx = F.fx, fz = F.fz;
  player.input.x = fx * f + -fz * r; player.input.z = fz * f + fx * r;
  player.input.run = keys.has('shift');
}
document.querySelectorAll('.nav-world [data-stop]').forEach((b) => b.addEventListener('click', () => travelTo(b.dataset.stop)));
ui.onPlain = (onPlain) => { if (!onPlain) canvas.focus?.(); };

// --------------------------------------------------------------- travel
// a standable spot in front of a stop, facing it
const FACE_OUT = new Set(['C']);
const STAND = { A: [64, 51], B: [124, 174], C: [178, 252], koi: [282, 257], D: [320, 280], E: [400, 222], F: [412, 118] };
const standCache = {};
function standPoint(slot) {
  if (standCache[slot.id]) return standCache[slot.id].clone();
  const p = findStand(slot);
  standCache[slot.id] = p.clone();   // (cleared when a model comes in: its colliders move the spot)
  return p;
}
function findStand(slot) {
  const base = STAND[slot.id] ? GEO.toWorld(...STAND[slot.id]) : (slot.trigger ? slot.trigger.pos.clone() : slot.position.clone());
  for (let r = 0; r < 14; r += 1.5) for (let a = 0; a < 6.28; a += 0.8) {
    const x = base.x + Math.cos(a) * r, z = base.z + Math.sin(a) * r;
    if (terrain.canStand(x, z)) return new THREE.Vector3(x, terrain.walkHeightAt(x, z), z);
  }
  return base;
}
function nextStop(dir) {
  const cur = here && here.stop ? STOP_IDS.indexOf(here.stop) : STOP_IDS.findIndex((id) => !landmarks.get(id).lit) - (dir > 0 ? 1 : 0);
  return STOP_IDS[(Math.max(-1, cur) + dir + STOP_IDS.length) % STOP_IDS.length];
}
function travelTo(id) {
  const slot = landmarks.get(id) || landmarks.get(String(id).toLowerCase());
  if (!slot) return;
  if (ui.open) closeContent();
  if (RM.intro.running) skipIntro();
  const p = standPoint(slot);
  // Guild Row's halls ring the crescent centre, so there the reader faces out, towards them
  const out = FACE_OUT.has(slot.id) ? -1 : 1;
  const yaw = Math.atan2(out * (slot.position.x - p.x), out * (slot.position.z - p.z));
  player.teleport(p.x, p.z, yaw);
  rig.snapBehind(player.position, yaw);
  rig.mode = 'follow';
  // land straight on the stop's settled shot (a jump is a cut, not a flight)
  arrival.cutFor = null; arrival.turned = null; arrival.still = 0;
  rig.stop = shotStop(); rig.panelOpen = false;
  rig.settle(player.position, player.yaw);
  emit('travel', slot);
}

// ------------------------------------------------------- hero and camera
// The stop whose authored shot (camera.js SHOTS) applies: the landmark whose
// stand point he is within 6 m of, or, while a panel is open, the landmark it
// belongs to (if he is at it).
const SHOT_R = 6;
let openSlot = null;
on('openContent', ({ section }) => { openSlot = landmarks.list.find((s) => s.section === section) || null; });
const panelOpen = () => ui.open || document.documentElement.classList.contains('rm-panel-open');
function shotStop() {
  const p = player.position;
  if (panelOpen() && openSlot && SHOTS[openSlot.id] && openSlot.trigger && Math.hypot(p.x - openSlot.trigger.pos.x, p.z - openSlot.trigger.pos.z) < openSlot.trigger.radius * 1.5) return openSlot.id;
  let best = null, bd = SHOT_R;
  for (const id in SHOTS) {
    const s = landmarks.get(id); if (!s) continue;
    const q = standPoint(s), d = Math.hypot(p.x - q.x, p.z - q.z);
    if (d < bd) { bd = d; best = id; }
    else if (!best && s.trigger && Math.hypot(p.x - s.trigger.pos.x, p.z - s.trigger.pos.z) < Math.min(12, s.trigger.radius)) best = id;
  }
  return best;
}
// Arrival: standing still inside a stop's (or the Koi Bridge's) trigger, he
// draws and cuts once (knight.js drawCut: hit-stop, gold digits, the blade
// trail, and a 'slash' event on window that punches the camera's lens). Once
// per visit; reduced motion skips it.
const arrival = { cutFor: null, still: 0, at: null };
function updateArrival(dt) {
  rig.stop = shotStop(); rig.panelOpen = panelOpen();
  const p = player.position;
  let at = null;
  for (const s of landmarks.list) {
    if (!s.trigger || !(s.stop || s.id === 'koi')) continue;
    if (Math.hypot(p.x - s.trigger.pos.x, p.z - s.trigger.pos.z) < s.trigger.radius) { at = s; break; }
  }
  arrival.at = at;
  if (!at) { arrival.cutFor = null; arrival.turned = null; arrival.still = 0; return; }
  const idle = !player.moving && !player.path.length && !player.input.x && !player.input.z;
  arrival.still = idle ? arrival.still + dt : 0;
  if (arrival.cutFor === at.id || arrival.still < 0.35 || RM.reducedMotion || player.locked || RM.intro.running || !player.ready || params.get('cut') === '0') return;
  // face the landmark first (the shot looks past him at it), then cut
  const sh = SHOTS[at.id];
  if (sh && arrival.turned !== at.id) {
    const f = GEO.toWorld(sh.face[0], sh.face[1]);
    arrival.turned = at.id; player.turnTo(Math.atan2(f.x - p.x, f.z - p.z));
  }
  if (player.facingError > 0.25) return;
  arrival.cutFor = at.id;
  player.drawCut(null, { bursts, fx: ascii.fxScene });
}
// test hook for framing: __rmcam.place(id) jumps to a stop (A-F, koi),
// __rmcam.state() the camera's framing state, __rmcam.frame() measures him on
// screen (height share of feet to kasa top, chest point)
window.__rmcam = {
  place: (id) => travelTo(id), state: () => rig.state(), shots: SHOTS, rig,
  frame() {
    camera.updateMatrixWorld();
    const P = (v) => { const q = v.clone().project(camera); return [(q.x + 1) / 2, (1 - q.y) / 2]; };
    const g = player.position, kasa = player.kasa;
    const top = kasa ? g.clone().setY(new THREE.Box3().setFromObject(kasa).max.y) : g.clone().setY(g.y + 2);
    const f = P(g), t = P(top), c = P(rig.ch.pivot), r3 = (v) => +v.toFixed(3);
    return { heroH: r3(f[1] - t[1]), chest: c.map(r3), feet: r3(f[1]), top: r3(t[1]), ...rig.state() };
  },
};

// --------------------------------------------------------------- the loop
const clock = new THREE.Clock();
let frames = 0, hud = null;
if (params.has('hud')) { hud = document.createElement('pre'); hud.style.cssText = 'position:fixed;left:8px;bottom:40px;z-index:30;color:#9c96a6;font:11px monospace;margin:0;pointer-events:none'; document.body.append(hud); }
const focusV = new THREE.Vector3();
function frame() {
  const dt = Math.min(0.1, clock.getDelta());
  const now = performance.now() / 1000;
  GU.uTime.value = now % 10000; grade.uniforms.uTime.value = now;
  if (!RM.intro.running) readKeys(); else { player.input.x = 0; player.input.z = 0; }
  player.update(dt);
  focusV.copy(player.position);
  rig.reducedMotion = RM.reducedMotion;   // (the story's motion toggle can change it)
  updateArrival(dt);
  rig.update(dt, focusV, player.yaw, player.moving);
  bursts.update(reducedMotion ? 1 : dt);
  sky.update(dt, focusV);
  if (grass) { grass.update(focusV); grass.uniforms.uBright.value = 0.55 + sky.hemi.intensity * 0.45; }
  if (scenery.update) scenery.update(focusV, 0.55 + sky.hemi.intensity * 0.45);
  // day: 0 at dusk and night, 1 with the sun high (sun elevation ~24-49 deg)
  const dayK = THREE.MathUtils.smoothstep(sky.sunDir.y, 0.4, 0.75);
  bloom.strength = BLOOM * (0.85 - 0.6 * dayK); bloom.threshold = 1.2 + 0.2 * dayK;
  if (mist) { mist.uniforms.uCol.value.copy(sky.fog.color).multiplyScalar(1.4); mist.uniforms.uBase.value = 0.5; mist.uniforms.uAmt.value = sky.mist * (1 - 0.6 * dayK); }
  // landmark lights: embers until read, then lit (ignite over 1.2 s, flicker)
  for (const s of landmarks.list) for (const L of s.lights) {
    const lit = !L.ember || s.lit;
    const k = lit ? (s.litAt ? Math.min(1, (performance.now() - s.litAt) / 1200) : 1) : 0;
    const fl = 0.88 + 0.12 * Math.sin(now * 9 + L.light.position.x) * Math.sin(now * 5.3 + L.light.position.z);
    const pulse = !lit && s.stop && nextUnread() === s ? 0.5 + 0.5 * Math.sin(now * Math.PI) : 0;   // the next unread stop pulses at 0.5 Hz
    L.light.color.copy(EMBER).lerp(AMBER, k);
    L.light.intensity = (0.6 + pulse * 2 + k * L.base * 6) * fl;
    L.flame.material.color.copy(EMBER).lerp(AMBER, k).multiplyScalar((0.6 + pulse * 1.5 + k * 4) * fl);
  }
  checkLandmarks();
  for (const fn of updates) { try { fn(dt, RM); } catch (e) { console.error('[runemere] update', e); updates.delete(fn); } }
  for (const m of modules) if (m.update) { try { m.update(dt, RM); } catch (e) { console.error('[runemere] module update', e); m.update = null; } }
  emit('frame', dt);
  sky.render(renderer);
  reveal.before();
  composer.render(dt);
  reveal.after();
  frames++;
  if (frames === 2) window.__firstFrameMs = performance.now() - t0;
  if (hud && frames % 15 === 0) hud.textContent = `${(1 / Math.max(dt, 1e-3)).toFixed(0)} fps  calls ${renderer.info.render.calls}  tris ${(renderer.info.render.triangles / 1000).toFixed(0)}k  t ${sky.t.toFixed(2)}\nplan ${GEO.toPlan(player.position).x.toFixed(0)}, ${GEO.toPlan(player.position).y.toFixed(0)}, z ${player.position.y.toFixed(1)}`;
}
let nextUnreadCache = null, nextUnreadAt = 0;
function nextUnread() {
  if (performance.now() - nextUnreadAt > 500) { nextUnreadAt = performance.now(); nextUnreadCache = STOP_IDS.map((id) => landmarks.get(id)).find((s) => !s.lit) || null; }
  return nextUnreadCache;
}
// stop rendering while the tab is hidden (and, until the valley is ready, at all)
let looping = false;
document.addEventListener('visibilitychange', () => { if (document.hidden) renderer.setAnimationLoop(null); else if (looping) { clock.getDelta(); renderer.setAnimationLoop(frame); } });
const startLoop = () => { if (looping) return; looping = true; clock.getDelta(); renderer.setAnimationLoop(frame); };

// ---------------------------------------------------------------- boot
// Nothing is drawn while the loading screen is up: the page's time goes to
// the downloads and the set-up, and the loader's glyphs keep moving. Every
// file is asked for at once (the ronin, all the landmarks, the modules and
// their folk); once they are all in, the valley is warmed up behind the loader
// (textures uploaded, shaders compiled, a few frames drawn) and only then shown.
ascii.collect();
rig.apply(rig.keyPose('K0'));
document.body.classList.remove('booting');
emit('ready', RM);
progress(0.12);

const hero = player.load(loader.manager).then(() => {
    heroGlyphs(player.object, +(params.get('sgk') || 0.03));
    // single-layer cloth (robe, hakama) casts no shadow when only back faces go into the shadow map
    player.object.traverse((m) => { if (m.isMesh) [].concat(m.material).forEach((x) => { if (x) x.shadowSide = THREE.DoubleSide; }); });
  });
// the arch first (the intro opens on it), then the rest nearest first, four at a time
const order = landmarks.list.slice().sort((a, b) => (a.id === 'A' ? -1 : b.id === 'A' ? 1 : a.position.distanceToSquared(player.position) - b.position.distanceToSquared(player.position))).map((s) => s.id);
const models = landmarks.loadModels('models/', order).then(() => { for (const s of landmarks.list) { const e = load.w.get('lm:' + s.id); if (e) e.f = 1; } filesProgress(); });

// story and life modules (optional): loaded alongside
async function loadModule(name) {
  if (params.get(name) === '0') return;
  try {
    const mod = await import(`./${name}/index.js`);
    if (typeof mod.default !== 'function') return;
    const api = (await mod.default(RM)) || {};
    api.name = name;
    if (name === 'story') document.documentElement.classList.add('has-story');   // the story draws its own nav and panels
    modules.push(api);
  } catch (e) {
    if (!/Failed to fetch|Importing a module script failed|error loading dynamically imported module/i.test(String(e && e.message))) console.error(`[runemere] ${name} module`, e);
  }
}
const mods = (async () => { await loadModule('story'); await loadModule('life'); emit('modulesReady', RM); })();
// every file in: the ronin, the landmarks, the modules, and whatever they
// fetched themselves (the folk's rig, the boat, the horse) once no loader has
// a file in flight for a moment
const files = Promise.allSettled([hero, models, mods]).then(async () => {
  for (let quiet = 0; quiet < 3;) { await new Promise((r) => setTimeout(r, 60)); quiet = load.inflight.size ? 0 : quiet + 1; }
});

// Warm up behind the loader (../../js/warmup.js: textures uploaded, shaders
// compiled and linked, the scene drawn a part at a time with nothing culled),
// then two ordinary frames from the intro's opening pose. Then the first frame
// anyone sees has nothing left to do.
async function warmUpValley() {
  const w = await warmUp({ renderer, scene, camera, ascii, extra: [ascii.fxScene], target: composer.renderTarget2, report: (k) => progress(0.8 + 0.16 * k), deadline: Math.max(LOAD_CAP, performance.now() + 60000) });   // (late in the cap still gets its warm-up, paced: else the first frames compile it all at once)
  for (let i = 0; i < 2; i++) { await nextFrame(); rig.apply(rig.keyPose('K0')); frame(); progress(0.97 + 0.01 * i); }
  window.__warm = w;
}

// A landmark that arrives after the valley opened (a slow line hit the cap):
// compiled first, out of sight, then it rises out of the ground over 0.9 s
// instead of popping in.
function growIn(slot) {
  const h = slot.modelRoot;
  if (!h) return;
  const s = h.scale.y;
  h.visible = false;
  renderer.compileAsync(h, camera, scene).catch(() => {}).then(() => {
    h.visible = true;
    if (reducedMotion) return;
    const t = performance.now(), base = h.scale.clone();
    h.scale.set(base.x * 0.94, s * 0.001, base.z * 0.94);
    const step = () => {
      const k = Math.min(1, (performance.now() - t) / 900), e = 1 - (1 - k) ** 3;
      h.scale.set(base.x * (0.94 + 0.06 * e), s * Math.max(0.001, e), base.z * (0.94 + 0.06 * e));
      if (k < 1) requestAnimationFrame(step); else h.scale.copy(base);
    };
    requestAnimationFrame(step);
  });
  window.__lateModels = (window.__lateModels || 0) + 1;
}

// the valley opens when it is ready, or at the cap with what has arrived
const capped = new Promise((r) => setTimeout(() => r('cap'), Math.max(0, LOAD_CAP - performance.now())));
const why = await Promise.race([files.then(() => 'ready'), capped]);
if (why !== 'ready') await mods;   // (the story and life scripts are small: the intro needs them)
ascii.collect();
refreshColliders();
if (why === 'ready') await warmUpValley();
else console.info('[runemere] the valley opens at the load cap; the rest rises in as it arrives');
window.__rmReady = { why, at: Math.round(performance.now()) };
startLoop();
liftLoader();
// a slow line: the rest of the world keeps coming in behind the intro
if (why !== 'ready') files.then(() => { ascii.collect(); refreshColliders(); window.__allLoaded = true; });
else window.__allLoaded = true;
const intro = playIntro();
if (standIns) models.then(upgradeLandmarks);   // (?lite=1: the stand-ins get their textures)
// the landmarks came as stand-ins (?lite=1, manifest "file": 256 px textures);
// nearest first, each gets the textures of its full model ("full", js/lite.js)
async function upgradeLandmarks() {
  const slots = landmarks.list.filter((s) => s.real && s.loadedLite && s.manifest && s.manifest.full && s.modelRoot);
  slots.sort((a, b) => a.position.distanceToSquared(player.position) - b.position.distanceToSquared(player.position));
  for (const s of slots) await upgrade(loader, s.modelRoot, 'models/' + s.manifest.full).catch((e) => console.warn('[runemere] full textures', s.model, e));
  window.__fullTextures = true;
}
await intro;
progress(1);
if (params.has('at')) travelTo(params.get('at').toUpperCase());
if (params.has('cam')) rig.goToKey(params.get('cam').toUpperCase(), { duration: 0.01, hold: true });
window.__ready = true;
setTimeout(() => document.getElementById('hint').classList.add('gone'), 14000);

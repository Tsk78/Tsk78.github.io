import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { ShaftsShader, loadPremium, realify, collectLit, GradeShader, SceneAOPass } from './premium.js';
import { CONFIG } from './config.js';
import { AsciiPass, SG, FG, surfaceGlyphs, foliageGlyphs, rawUniforms } from './ascii.js';
import { MistPass } from './mist.js';
import { buildWorld, NODES, SHOTS, nearestOnGraph, routeOnGraph, riverX, RIVER_HW, heightAt, SHARED, onBridge, addRipple, inWater, POND, CLIFF } from './world.js';
import { Knight3D, walkHeight, makeSword, RIM, RONIN } from './knight.js';
import { makeKatana } from './ronin.js';
import { Ambience } from './audio.js';
import { PROJECTS } from './projects.js';
import { createRoute } from './route.js';
import { firstHit, warm } from './bvh.js';
import { damp, springStep } from './damp.js';
import { DayNight } from './daynight.js';
import { createIntroFx } from './introfx.js';
import { BladeTrail } from './trail.js';
import { Pixie } from './pixie.js';
import { createLife } from './life.js';
import { buildingMatsReady, holdBuildingMats } from './buildings.js';
import { addWaystone, WAYSTONE } from './waystone.js';
import { prefetchRunemere } from './prefetch.js';
import { upgradePieces } from './props.js';
import { liteUrl } from './lite.js';
import { warmUp, nextFrame as afterFrame } from './warmup.js';
import { makeReveal } from './reveal.js';
import { FxPass, GlyphBursts, lanternHalos } from './sparks.js';
import { HEX, lin, mixed } from './palette.js';

// Render targets get whole-pixel sizes: a pixel ratio such as 0.7 (the last
// quality step) makes sizes like 896 x 503.99999, which three passes on as is.
const _rtSetSize = THREE.WebGLRenderTarget.prototype.setSize;
THREE.WebGLRenderTarget.prototype.setSize = function (w, h, d = 1) { return _rtSetSize.call(this, Math.max(1, Math.floor(w + 1e-3)), Math.max(1, Math.floor(h + 1e-3)), d); };

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('gl');
const loaderEl = document.getElementById('loader');
const barEl = document.getElementById('loader-bar');
// "still" or "full" from the satchel, else what the system asks for. The CSS
// follows the same choice through html.still / html.moving.
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } } };
const MOTION_KEY = 'tsk78-motion', KEYS_KEY = 'tsk78-keys';
const wantsStill = matchMedia('(prefers-reduced-motion: reduce)');
let reduceMotion = false;
function setMotion(still, save = true) {
  reduceMotion = still;
  document.documentElement.classList.toggle('still', still);
  document.documentElement.classList.toggle('moving', !still);
  if (save) store.set(MOTION_KEY, still ? 'still' : 'full');
}
{ const m = store.get(MOTION_KEY); setMotion(m ? m === 'still' : wantsStill.matches, false); }
wantsStill.addEventListener('change', () => { if (!store.get(MOTION_KEY)) setMotion(wantsStill.matches, false); });
let letterKeys = store.get(KEYS_KEY) !== 'off';   // off: V, 1 to 6, WASD and QE do nothing (WCAG 2.1.4)
document.documentElement.classList.toggle('no-letters', !letterKeys);

THREE.Cache.enabled = true;       // the KayKit models share one texture: fetch it once

// ------------------------------------------------------------ renderer
// picture first (index.html #first-pic): the still goes once the live canvas
// has drawn a few frames, a fade or, with reduced motion, a cut
const firstPic = document.getElementById('first-pic');
function firstPicOut() {
  if (!firstPic || firstPic.classList.contains('out')) return;
  firstPic.classList.add('out');
  setTimeout(() => firstPic.remove(), reduceMotion ? 0 : 700);
}
function fail(note) {
  firstPicOut();
  if (window.showSimple) window.showSimple(note, { final: true });
  document.body.classList.remove('intro');
}
// without WebGL the plain portfolio is already showing: stop here quietly
if (window.__noWebGL) { firstPicOut(); await new Promise(() => {}); }
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
} catch (err) {
  fail("This browser couldn't start the 3D world, so here is the plain version of the portfolio.");
  console.warn(err);
  await new Promise(() => {});
}
renderer.setPixelRatio(CONFIG.pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.45;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(CONFIG.camera.chaseFov, innerWidth / innerHeight, 0.1, 900);
const reveal = makeReveal(camera, { back: 2.4 });   // the ease-in under the loader's exit
const cam = { yaw: 0, map: false, manual: false, manualT: 0, ease: 1 };   // see followTargets
// the visitor turned the view: it is theirs until he has walked on for
// MANUAL_S seconds (see updateCamYaw), never while he stands still
const MANUAL_S = 1.5;
function takeCamera() { cam.manual = true; cam.manualT = MANUAL_S; cam.ease = 0; keyFrame.turned = true; }
const fovFor = () => (cam.map ? (innerWidth < innerHeight ? 44 : CONFIG.camera.fov) : V2 ? (innerWidth < innerHeight ? CONFIG.look2.cam.fovP : CONFIG.look2.cam.fov) : (innerWidth < innerHeight ? 62 : CONFIG.camera.chaseFov));

const composer = new EffectComposer(renderer);
const ascii = new AsciiPass(scene, camera, { cell: CONFIG.cell, samples: CONFIG.mobile ? 0 : 4 });
ascii.ascii = !params.has('raw');
if (params.has('dither')) ascii.mat.uniforms.uAll.value = +params.get('dither');
if (params.has('dcell')) ascii.mat.uniforms.uAllCell.value = +params.get('dcell');   // 0 = old look (raw pixels outside the ASCII surfaces)
// the look: glyphs on black (default). ?look=v1 brings back the old dithered
// colour look; ?look=v2dbg shows the edge mask
const V2 = !['v1', 'v2dbg'].includes(params.get('look'));
if (V2) ascii.mat.uniforms.uLook.value = 1;
if (V2) document.documentElement.classList.add('look-v2');   // one-line HUD (css)
if (params.get('look') === 'v2dbg') ascii.mat.uniforms.uLook.value = 2;
if (ascii.mat.uniforms.uLook.value > 0) {   // v2: bigger glyphs, the knight on his own finer grid, rim light on him
  ascii.cellCss = +(params.get('cell') || CONFIG.look2.cell);
  ascii.knightCss = +(params.get('kcell') || CONFIG.look2.knightCell);
  RIM.value = +(params.get('rim') ?? CONFIG.look2.rim);
  SG.on.value = params.get('sg') === '0' ? 0 : 1;   // glyphs drawn on the hero surfaces themselves
  SG.px.value = +(params.get('sgpx') || 8) * renderer.getPixelRatio();
  if (params.has('sgv')) SG.v.value = +params.get('sgv');   // 2: the earlier surface glyphs (on black, bold, triplanar)
  for (const k of ['base', 'lift', 'fill', 'inkBr', 'ink']) if (params.has('sg' + k)) SG[k].value = +params.get('sg' + k);
}
// cell: glyph width in metres on that surface
const heroGlyphs = (root, cell, density = 1) => { if (SG.on.value) root.traverse((m) => { if (m.isMesh && !m.userData.raw) [].concat(m.material).forEach((x) => surfaceGlyphs(x, cell, density, m)); }); };   // new look (black negative space, edge glyphs); compare with the default
// v3: every other solid thing in the world (walls, lantern posts, fences,
// rocks, trunks) prints glyphs over its shaded surface too, instead of falling
// to black with outline strokes (?sgall=0 for the outline look). Ground,
// water, leaf cards, grass and the glyph effects keep their own looks; the
// knight's materials are already done. Run before each ascii.collect(), as
// buildings arrive later.
const worldGlyphs = () => {
  if (!SG.on.value || SG.v.value < 2.5 || params.get('sgall') === '0') return;
  FG.on.value = params.get('fg') === '0' ? 0 : 1;   // ground, grass, leaves and bark print their own glyphs (?fg=0: the old foliage look)
  SG.look4 && SG.look4(params, CONFIG.mobile, ascii);   // look v4: glyphs as the material, black as the canvas (js/ascii.js lookV4)
  for (const k of ['base', 'ink', 'gain', 'cell']) if (params.has('fg' + k)) FG[k].value = +params.get('fg' + k);
  for (const [k, u] of [['leaf', 'leafBase'], ['bark', 'barkBase'], ['grass', 'grass']]) if (params.has('fg' + k)) FG[u].value = +params.get('fg' + k);
  scene.traverse((m) => {
    const u = m.userData;
    if (FG.on.value && m.isMesh && u.ground) { foliageGlyphs(m.material, 'ground'); return; }
    if (!m.isMesh || u.raw || u.ground || u.water || u.clear || u.fine || u.noMask || u.glyphFx) return;
    for (const x of [].concat(m.material)) {
      if (x && FG.on.value && !x.transparent && (x.userData.fgKind || (x.alphaTest > 0 && x.map && !/glass/i.test(x.name)))) { foliageGlyphs(x, x.userData.fgKind || 'leaf', m); continue; }
      if (!x || !x.isMeshStandardMaterial || x.transparent || (x.alphaTest > 0 && x.map)) continue;
      // v4: the buildings' photo sets tell the glyphs their vocabulary (stone, roof, timber, plaster, slate)
      // and the scanned props theirs, by name (fort walls stone, trim timber, crates and barrels timber, boulders rock)
      {
        const k = x.userData.tile !== undefined && x.map ? (x.map.isCanvasTexture ? 'plaster' : (/\/([a-z]+)_c\.(?:jpg|webp)/.exec((x.map.image && x.map.image.src) || '') || [])[1]) : null;
        const n = x.name || '';
        const kind = k ? { churchstone: 1, towerstone: 1, found: 1, cobble: 1, tiles: 2, thatch: 2, beam: 3, boards: 3, door: 3, plaster: 4, slate: 7 }[k] || 0
          : /fort_01_wall|fire_pit/.test(n) ? 1 : /plaster/.test(n) ? 4 : /trim|crate|barrel|bucket|lantern|door|stump|basket/.test(n) ? 3 : /boulder|rock/.test(n) ? 5 : 0;
        if (kind || x.userData.sgm) (x.userData.sgm = x.userData.sgm || { value: 0 }).value = kind;
      }
      surfaceGlyphs(x, +(params.get('sgl') || CONFIG.look2.glyph.landmark), +(params.get('sgd') || 0.7), m);
    }
  });
};
for (const k of ['black', 'edget', 'sky', 'gain', 'base']) if (params.has(k)) ascii.mat.uniforms[{ black: 'uBlack', edget: 'uEdgeT', sky: 'uSky', gain: 'uGain', base: 'uBase' }[k]].value = +params.get(k);
if (params.has('edgemem')) ascii.edgePass = params.get('edgemem') !== '0';   // ?edgemem=0: per-pixel edges without the steadying edge pass
composer.addPass(ascii);
// look v2: low mist from the depth buffer (off with ?mist=0)
const mist = V2 && params.get('mist') !== '0' ? new MistPass(camera, ascii.maskRT.depthTexture) : null;
if (mist) composer.addPass(mist);
if (mist) for (const k of ['veil', 'haze']) if (params.has(k)) { const v = params.get(k).split(',').map(Number); if (k === 'veil') mist.uniforms.uVeil.value = v[0]; else mist.uniforms.uCol.value.setRGB(v[0], v[1] ?? v[0], v[2] ?? v[0]); }
// contact shadows in every corner (off with ?flat and on slow devices)
const ao = new SceneAOPass(scene, camera, innerWidth, innerHeight);
ao.updateGtaoMaterial({ radius: 1.1, distanceExponent: 1.5, thickness: 1.2, scale: 1.5, samples: CONFIG.mobile ? 8 : 12 });
ao.blendIntensity = 0.95;
ao.enabled = !params.has('flat') && !CONFIG.mobile;
composer.addPass(ao);
// look v2: glyph particles (rain, petals, fireflies, bursts, lantern halos) go
// in after the mist and AO and before the bloom, so the bright ones glow
const fxPass = new FxPass(camera, ascii);
if (V2) composer.addPass(fxPass);
const bursts = new GlyphBursts();
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), CONFIG.bloom.strength, CONFIG.bloom.radius, CONFIG.bloom.threshold);
if (V2) {   // look v2: emitters glow (lanterns, sparks, the blade's glint, fireflies), bone-white glyphs stay crisp
  bloom.threshold = +(params.get('bloomt') ?? CONFIG.look2.bloom.threshold);
  bloom.radius = CONFIG.look2.bloom.radius; bloom.strength = CONFIG.look2.bloom.strength;
}
// on slow devices the bloom drops to a lower resolution instead of going off
const bloomSize = bloom.setSize.bind(bloom);
bloom.lowRes = false;
bloom.setSize = (w, h) => bloomSize(bloom.lowRes ? Math.max(2, Math.round(w / 2)) : w, bloom.lowRes ? Math.max(2, Math.round(h / 2)) : h);
composer.addPass(bloom);
const shafts = new ShaderPass(ShaftsShader);
composer.addPass(shafts);
composer.addPass(new OutputPass());
const grade = new ShaderPass(GradeShader);
composer.addPass(grade);
// per-frame cost: renderer.info summed over every pass of a frame (draw calls,
// triangles, programs); ?perf also waits for the GPU each frame so window.__perf().ms
// is the real frame time (slows the page; for measuring only)
renderer.info.autoReset = false;
{
  const perf = { calls: 0, triangles: 0, programs: 0, ms: 0, n: 0, sum: 0 }, sync = params.has('perf'), px = new Uint8Array(4);
  const run = composer.render.bind(composer);
  composer.render = (dt) => {
    const t0 = performance.now();
    renderer.info.reset();
    run(dt);
    if (sync) { const gl = renderer.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    const r = renderer.info.render;
    perf.calls = r.calls; perf.triangles = r.triangles; perf.programs = renderer.info.programs.length;
    perf.ms = performance.now() - t0; perf.n++; perf.sum += perf.ms;
  };
  window.__perf = (reset) => { const o = { ...perf, avg: perf.n ? perf.sum / perf.n : 0, passes: ascii.perf, quality: qLevel, dpr: renderer.getPixelRatio() }; if (reset) { perf.n = 0; perf.sum = 0; } return o; };
}

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  grade.uniforms.uRes.value.set(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  // keep the world framed on portrait phones
  camera.fov = fovFor();
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// ------------------------------------------------------------ loading
const manager = new THREE.LoadingManager();
let progress = 0;
const loads = { done: 0, total: 0, tick: null };   // file counts, for the background chip (loadTheRest)
// (file counts only: the loading screen's progress is boot's bar(), which follows the stages;
// a count of files done out of those asked for so far reached 1 within two seconds)
manager.onProgress = (_, done, total) => { loads.done = done; loads.total = total; loads.tick?.(); };
// the decoder works in two workers, so unpacking a model never blocks the page (or the loading screen)
try { MeshoptDecoder.useWorkers(2); } catch (e) { /* no workers: decoded on the page, as before */ }
const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);   // the models are Meshopt-compressed (tools/compress/models.sh)
// every file either loader fetches (the models here, the building textures
// through the default manager), started and finished: the loading screen's
// last stage follows them (boot)
const files = { started: 0, ended: 0 };
for (const m of [manager, THREE.DefaultLoadingManager]) {
  const start = m.itemStart, end = m.itemEnd;
  m.itemStart = function (u) { if (!/^(blob|data):/.test(u)) files.started++; start.call(this, u); };
  m.itemEnd = function (u) { if (!/^(blob|data):/.test(u)) { files.ended++; files.tick?.(); } end.call(this, u); };
}

let world, knight, dayNight;
const state = { mode: 'loading', t: 0, introT: 0, pendingStop: null, openStop: null };

// ------------------------------------------------------------ effects (raw)
const fx = new THREE.Group(); scene.add(fx);
const ringMat = new THREE.MeshBasicMaterial({ color: mixed('amber', 'bone', 0.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const marker = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.48, 32), ringMat);
marker.rotation.x = -Math.PI / 2; marker.userData.raw = true; marker.visible = false; fx.add(marker);
let markerT = 0;

const burstMat = new THREE.MeshBasicMaterial({ color: mixed('gold', 'bone', 0.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const burst = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.0, 64), burstMat);
burst.rotation.x = -Math.PI / 2; burst.userData.raw = true; burst.visible = false; fx.add(burst);
const burstLight = new THREE.PointLight(mixed('gold', 'bone', 0.4), 0, 14, 1.5); fx.add(burstLight);

// sword in the stone
let stoneSword = null;
// the boulder sits 0.95 m north of the first stop; the sword stands in its top,
// on the near side, so the knight can reach the hilt from NODES[0]
const ROCK_POS = new THREE.Vector3(NODES[0].x, 0, NODES[0].z - 0.95);
const STONE_POS = new THREE.Vector3(NODES[0].x, 0, NODES[0].z - 0.6);   // the sword (y: where it enters the rock)

// ------------------------------------------------------------ camera
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
const OFF = new THREE.Vector3(...CONFIG.camera.offset);
// Two cameras. The chase camera (default) sits close behind and above the
// knight, looking down on him, and swings round to follow where he walks;
// drag (or Q / E) orbits it.
// The map camera (V, or ?view=map / wide) is the old high three-quarter view.
const fwdOf = (yaw, out = new THREE.Vector3()) => out.set(Math.sin(yaw), 0, -Math.cos(yaw));
const angleTo = (from, to) => { let d = to - from; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2; return d; };
const tmpF = new THREE.Vector3();
// The stop he is standing at, if any: the open card's stop, or (standing
// still, not steering) the nearest stop with an authored shot within shotR.
// Steered there by keys, he has to stand for a moment first: a short pause
// between key presses must not swing the view (and so turn the keys).
const KEY_DWELL_S = 1.2;
let keyDwell = 0;
function shotNode() {
  if (keyDwell > 0) return null;
  if (state.openStop !== null && SHOTS[state.openStop]) return state.openStop;
  if (knight.moving || steering || state.pendingStop !== null) return null;
  const k = knight.group.position, r = V2 ? CONFIG.look2.cam.shotR : 0;
  let best = null, bd = r;
  for (const n in SHOTS) { const d = Math.hypot(NODES[n].x - k.x, NODES[n].z - k.z); if (d < bd) { bd = d; best = +n; } }
  return best;
}
// a stop's shot for this screen shape, with the portrait values filled in
function shotFor(n, P) {
  const s = SHOTS[n];
  if (!P) return s;
  return { face: s.face, swing: s.swingP ?? s.swing, pitch: s.pitchP ?? s.pitch + 4, dist: s.distP ?? s.dist * 0.95, fov: s.fovP ?? s.fov + 10,
    screen: s.screenP ?? [0.5 - (0.5 - s.screen[0]) * 0.5, s.screen[1] - 0.02], lookY: s.lookYP ?? s.lookY };
}
// The camera's own turns go through springs: the swing in behind him or onto a
// stop's angle (yawS), and the swing to a clear spot (altS). Together they stay
// under TURN_MAX, whatever they are chasing.
const yawS = { v: 0 }, altS = { v: 0 }, TURN_MAX = THREE.MathUtils.degToRad(100);
const easeIO = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
function updateCamYaw(dt) {
  if (!knight) return;
  const k = knight.group.position, lc = V2 ? CONFIG.look2.cam : CAM1;
  let target = null, rate = 0;
  keyDwell = steering ? KEY_DWELL_S : Math.max(0, keyDwell - dt);
  // the stop shot: eased in and out over shotS seconds (ease-in-out, not a
  // snap), and a slower dolly in while its card is open
  const n = shotNode(), S = lc.shotS || 1.2;
  if (n !== null) chase.shot = n;
  chase.shotT = Math.max(0, Math.min(1, chase.shotT + (n !== null ? dt : -dt * 1.5) / S));
  chase.dollyT = Math.max(0, Math.min(1, chase.dollyT + (state.openStop !== null && n !== null ? dt : -dt * 1.5) / S));
  if (reduceMotion) {   // cuts: the shot is on or off, and exploreCamera starts settled on it
    const shot = n !== null ? 1 : 0, dolly = shot && state.openStop !== null ? 1 : 0;
    if (shot !== chase.cutS || dolly !== chase.cutD || (shot && n !== chase.cutN)) view.snap = true;
    chase.shotT = chase.cutS = shot; chase.dollyT = chase.cutD = dolly; chase.cutN = n;
  }
  chase.sw = easeIO(chase.shotT);
  const dp = Math.hypot(k.x - POND.x, k.z - POND.z);
  if (n !== null) {
    const s = shotFor(n, innerWidth < innerHeight);
    target = Math.atan2(s.face[0] - k.x, -(s.face[1] - k.z)) + THREE.MathUtils.degToRad(s.swing); rate = 1.6;   // the authored angle
  } else if (dp < 9 && chase.shotT === 0) { target = Math.atan2(CLIFF.x - k.x, -(CLIFF.z - k.z)); rate = 1.2 * (1 - dp / 9); }   // look up at the waterfall
  else if (knight.moving && !steering) { target = Math.PI - knight.group.rotation.y; rate = lc.yawRate ?? 1.4; }         // swing in behind the walk, lazily
  const orbit = (held.has('KeyE') ? 1 : 0) - (held.has('KeyQ') ? 1 : 0);
  if (orbit) { cam.yaw += orbit * dt * 1.8; takeCamera(); }
  else if (down && down.dragged) takeCamera();   // (a finger resting mid-drag still holds the view)
  else if (cam.manual && (knight.moving || steering) && (cam.manualT -= dt) <= 0) cam.manual = false;
  if (!cam.manual) {
    cam.ease = Math.min(1, cam.ease + dt / 0.8);   // take over gently
    // (a spring of 2 x rate trails as far behind as the old lerp at rate; quicker
    // when he has turned right round, so he doesn't run at the lens for long)
    if (target !== null && n !== null && reduceMotion) { cam.yaw = target; yawS.v = 0; }
    else if (target !== null) {
      const err = angleTo(cam.yaw, target), w = 2 * rate * cam.ease * (Math.abs(err) > Math.PI / 2 ? 1.6 : 1);
      cam.yaw += springStep(yawS, err, w, dt, TURN_MAX * 0.8);
    } else cam.yaw += (yawS.v *= Math.exp(-6 * dt)) * dt;
  } else yawS.v = 0;
  // look-ahead: when he walks across the frame he slides to the trailing side,
  // leaving room in front of him
  const v = knight.moving || knight.input?.x || knight.input?.z ? Math.min(1, (knight.speed || 0) / 3) : 0;
  const r = knight.group.rotation.y, c = Math.cos(cam.yaw), sn = Math.sin(cam.yaw);
  const across = (Math.sin(r) * c + Math.cos(r) * sn) * v;   // his walk along the camera's right
  chase.lead += (across - chase.lead) * damp(1.2, dt);
}
// Chase framing (look v2): the camera sits R from a pivot at the knight's
// chest, pitched down on him over his shoulder, and is aimed so the pivot sits
// at an off-centre point low in the frame (aimAt). At a stop it eases
// (chase.sw) into that stop's authored shot (world.js SHOTS).
const CAM1 = { dist: 6.3, distP: 7.5, pitch: 9, pitchP: 11, lookY: 1.45, ahead: 2.4 };   // look v1
const chase = { R: 8, pitch: 0.5, ahead: 1, pivot: new THREE.Vector3(), sw: 0, shot: null, shotT: 0, dollyT: 0, lead: 0,
  fov: 40, sx: 0.5, sy: 0.5,
  altYaw: 0, altLift: 0, altH: 1, swingLift: 0, choice: 0, cutS: 0, cutD: 0, cutN: null, holdT: 9, okT: 0, badT: 0, searchT: 0 };   // alt*: the clear spot in use (see findClearTarget)
let cardTop = 0;   // where the project card starts, px from the top (see measureCard)
function chaseParams() {
  const lc = V2 ? CONFIG.look2.cam : CAM1, P = innerWidth < innerHeight, w = chase.sw;
  const s = w > 0 && chase.shot !== null ? shotFor(chase.shot, P) : null;
  const mix = (a, b) => (s && b !== undefined ? a + (b - a) * w : a);
  const scr = (P ? lc.screenP : lc.screen) || [0.5, 0.5];
  const dolly = 1 - (1 - ((P ? lc.dollyP : lc.dolly) ?? 1)) * easeIO(chase.dollyT);
  chase.R = mix(P ? lc.distP : lc.dist, s && s.dist) * dolly;
  chase.pitch = THREE.MathUtils.degToRad(mix(P ? lc.pitchP : lc.pitch, s && s.pitch));
  chase.fov = mix(fovFor(), s && s.fov);
  chase.ahead = (lc.ahead || 0) * (1 - w);
  // (portrait: the frame is narrow and his kasa is a third of its width, so
  // half the lead and a tighter clamp keep the brim inside the edges)
  const ld = (lc.lead || 0) * (P ? 0.5 : 1), sxM = P ? 0.38 : 0.3;
  chase.sx = THREE.MathUtils.clamp(mix(scr[0], s && s.screen[0]) - ld * chase.lead * (1 - w), sxM, 1 - sxM);
  chase.sy = mix(scr[1], s && s.screen[1]);
  // portrait: the open card fills the bottom of the screen, so as the camera
  // dollies in he moves up until his feet stand just above the card
  if (P && cardTop > 0 && chase.dollyT > 0) {
    const feet = 1.12 * mix(lc.lookY, s && s.lookY) * Math.cos(chase.pitch) / (2 * Math.tan(THREE.MathUtils.degToRad(chase.fov) / 2) * chase.R);
    const sy = (cardTop - 14) / innerHeight - feet;
    chase.sy += (Math.min(chase.sy, sy) - chase.sy) * easeIO(chase.dollyT);
  }
  const k = knight.group.position;
  chase.pivot.set(k.x, k.y + mix(lc.lookY, s && s.lookY), k.z);
}
// the camera at the full chase distance, swung yawOff round the pivot,
// raised by lift and brought in to hs of the distance (an overhead spot)
const tmpF2 = new THREE.Vector3();
function chasePose(yawOff, lift, out, hs = 1) {
  const f = fwdOf(cam.yaw + yawOff, tmpF2), h = chase.R * Math.cos(chase.pitch) * hs;
  out.set(chase.pivot.x - f.x * h, chase.pivot.y + chase.R * Math.sin(chase.pitch) + lift, chase.pivot.z - f.z * h);
  out.y = Math.max(out.y, heightAt(out.x, out.z) + 0.8);
  return out;
}
function followTargets(outPos, outLook) {
  const k = knight.group.position;
  if (cam.map) {
    outLook.set(k.x, k.y + 1.0, k.z);
    const b = state.openStop !== null && world.buildingAt[state.openStop];
    if (b) {
      const d = Math.hypot(b.x - k.x, b.z - k.z), w = 0.45 * Math.max(0, 1 - Math.max(0, d - 6) / 4);
      outLook.x += (b.x - k.x) * w; outLook.z += (b.z - k.z) * w; outLook.y += 1.2 * w / 0.45;
    }
    outPos.copy(outLook).add(OFF.clone().multiplyScalar(innerWidth < innerHeight ? 0.95 : 1));
    return;
  }
  chaseParams();
  const f = fwdOf(cam.yaw + chase.altYaw, tmpF);
  outLook.copy(chase.pivot).addScaledVector(f, chase.ahead);   // (the point aimAt places on screen)
  chasePose(chase.altYaw, chase.altLift + chase.swingLift, outPos, chase.altH);
  // pull in rather than end up inside a building, keeping the height (so it
  // looks down more steeply); never under a hill
  const px = chase.pivot.x, pz = chase.pivot.z;
  let h = Math.hypot(outPos.x - px, outPos.z - pz);
  const ux = (outPos.x - px) / (h || 1), uz = (outPos.z - pz) / (h || 1);
  while (h > 1.8 && inBuilding(px + ux * h, pz + uz * h)) h -= 0.4;
  outPos.x = px + ux * h; outPos.z = pz + uz * h;
  outPos.y = Math.max(outPos.y, heightAt(outPos.x, outPos.z) + 0.8);
}
// The point to lookAt from camera position cp so that target lands at screen
// point (sx, sy) (0..1 from the top left) with a vertical lens of fov degrees:
// the target, moved across the view plane by the offset that point needs.
const _ad = new THREE.Vector3(), _ar = new THREE.Vector3(), _au = new THREE.Vector3();
function aimAt(cp, target, sx, sy, fov, out) {
  _ad.subVectors(target, cp);
  const L = _ad.length() || 1; _ad.divideScalar(L);
  _ar.crossVectors(_ad, camera.up).normalize(); _au.crossVectors(_ar, _ad);
  const tv = Math.tan(THREE.MathUtils.degToRad(fov) / 2), th = tv * camera.aspect;
  return out.copy(target).addScaledVector(_ar, -(2 * sx - 1) * th * L).addScaledVector(_au, -(1 - 2 * sy) * tv * L);
}
// FOV punch (the slash): cameraPunch(deg, ms) narrows (deg < 0) or widens the
// lens with a fast attack and an eased release. Also on window.cameraPunch,
// and fired by a 'slash' event on window (detail: { deg, ms }).
const punch = { deg: 0, t: 1, ms: 1 };
export function cameraPunch(deg = -4, ms = 280) { if (!reduceMotion) Object.assign(punch, { deg, t: 0, ms: Math.max(60, ms) }); }
window.cameraPunch = cameraPunch;
addEventListener('slash', (e) => cameraPunch(e.detail?.deg ?? -4, e.detail?.ms ?? 280));
function punchNow(dt) {
  if (punch.t >= 1) return 0;
  punch.t = Math.min(1, punch.t + (dt * 1000) / punch.ms);
  const a = 0.18, x = punch.t;   // in over the first 18%, out on an ease
  return punch.deg * (x < a ? Math.sin((x / a) * Math.PI / 2) : 1 - easeIO((x - a) / (1 - a)));
}
// Between the near and the map view the camera travels round him: distance,
// angles, lens and his place on screen all ease together, so he stays in the
// picture. 0.6 s, longer when it has far to turn (at most ~2.5 degrees a frame).
const view = { look: new THREE.Vector3(), sx: 0.5, sy: 0.5, fov: 40, t: 1, dur: 0.6, snap: false, from: null };
const _vo = new THREE.Vector3();
// a view as angles and distance from its look point, and that point from him
function viewParts(pos, v) {
  _vo.subVectors(pos, v.look);
  const r = _vo.length() || 1;
  return { yaw: Math.atan2(_vo.x, _vo.z), el: Math.asin(_vo.y / r), r, rel: v.look.clone().sub(knight.group.position), sx: v.sx, sy: v.sy, fov: v.fov };
}
function blendView(dt) {
  const a = view.from, b = viewParts(camera.position, view), turn = angleTo(a.yaw, b.yaw);
  if (view.t === 0) view.dur = Math.max(0.6, THREE.MathUtils.radToDeg(Math.hypot(turn, b.el - a.el)) * 1.5 / 140);
  view.t = Math.min(1, view.t + dt / view.dur);
  const u = view.t * view.t * (3 - 2 * view.t), mix = (p, q) => p + (q - p) * u;
  const yaw = a.yaw + turn * u, el = mix(a.el, b.el), r = mix(a.r, b.r);
  view.look.copy(a.rel).lerp(b.rel, u).add(knight.group.position);
  view.sx = mix(a.sx, b.sx); view.sy = mix(a.sy, b.sy); view.fov = mix(a.fov, b.fov);
  const p = camera.position.set(Math.sin(yaw) * Math.cos(el), Math.sin(el), Math.cos(yaw) * Math.cos(el)).multiplyScalar(r).add(view.look);
  p.y = Math.max(p.y, heightAt(p.x, p.z) + 0.8);
  if (mist) mist.uniforms.uAmt.value = cam.map ? 1 - u : u;   // from above the mist would grey out the whole map
}
// One frame of the explore camera: target, eased rig, collision, the aim at
// the off-centre screen point, lens (shot FOV + punch) and handheld drift.
let driftT = Math.random() * 100;
// On a slow frame the camera takes several short steps along the way he came,
// so it goes the same way at 10 frames a second as at 60.
const heroWas = { p: new THREE.Vector3(), r: 0 }, heroNow = new THREE.Vector3();
function exploreCamera(dt) {
  const g = knight.group, n = Math.min(8, Math.ceil(dt * 60 - 0.1)), r = g.rotation.y;
  if (n > 1 && heroWas.p.distanceTo(g.position) < 2) {
    heroNow.copy(g.position);
    const turn = angleTo(heroWas.r, r);
    for (let i = 1; i < n; i++) {
      g.position.lerpVectors(heroWas.p, heroNow, i / n); g.rotation.y = r - turn * (1 - i / n);
      cameraStep(dt / n);
    }
    g.position.copy(heroNow); g.rotation.y = r;
    dt /= n;
  }
  cameraStep(dt);
  heroWas.p.copy(g.position); heroWas.r = r;
}
function cameraStep(dt) {
  updateCamYaw(dt);
  if (view.snap && reduceMotion && !cam.map) { chase.holdT = 9; for (let i = 0; i < 30; i++) findClearTarget(0.1); }   // cut to a spot that is already clear
  findClearTarget(dt);
  followTargets(tmpP, tmpL);
  const fresh = view.snap; view.snap = false;   // the other view was just chosen: start settled, blendView does the move
  if (fresh) { camPos.copy(tmpP); camLook.copy(tmpL); camRig.on = false; clampLen = Infinity; clampLift = 0; }
  const k = damp(cam.map ? 6 : 3.2, dt);
  camLook.lerp(tmpL, k);
  // portrait: the frame is only ~3 m wide where he stands, so the eased aim
  // may trail him by at most 0.3 m (at a walk it would lag ~1 m, a third of
  // the width, and push his kasa off the edge on a turn)
  if (!cam.map && innerWidth < innerHeight && camLook.distanceTo(tmpL) > 0.3) camLook.sub(tmpL).setLength(0.3).add(tmpL);
  if (cam.map) { camPos.lerp(tmpP, k); camRig.on = false; } else smoothChase(camPos, tmpP, k, dt);
  if (!cam.map) keepCameraClear(camPos, dt);   // (the map view looks down from above: no pull-ins beside buildings)
  camera.position.copy(camPos);
  if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake = Math.max(0, shake - dt * 0.9); }
  Object.assign(view, cam.map ? { sx: 0.5, sy: 0.5, fov: fovFor() } : { sx: chase.sx, sy: chase.sy, fov: chase.fov });
  view.look.copy(camLook);
  if (view.t < 1) blendView(dt);
  const fov = view.fov + (cam.map ? 0 : punchNow(dt));
  if (Math.abs(camera.fov - fov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); }
  camera.lookAt(aimAt(camera.position, view.look, view.sx, view.sy, fov, tmpA));
  if (cam.map) return;
  const lc = CONFIG.look2.cam;
  if (V2 && !reduceMotion && lc.drift) {   // handheld: two slow incommensurate sways, a quarter of a degree
    driftT += dt;
    const w = Math.PI * 2 * lc.driftHz, a = THREE.MathUtils.degToRad(lc.drift);
    camera.rotateY(a * (0.7 * Math.sin(driftT * w) + 0.3 * Math.sin(driftT * w * 2.31 + 1.3)));
    camera.rotateX(a * 0.6 * (0.6 * Math.sin(driftT * w * 0.77 + 0.4) + 0.4 * Math.sin(driftT * w * 1.93 + 2.1)));
  }
}
const tmpA = new THREE.Vector3();
// test hook for framing: __cam.place(node[, dx, dz]) stands him at a stop,
// __cam.settle(s) runs the camera alone for s seconds, __cam.frame() measures
// him on screen (height share, chest position, whether kasa and feet are in
// frame, and the share of his silhouette that is hat: hulls of the projected
// brim and of a 0.32 m body cylinder, rasterised)
window.__cam = {
  shots: SHOTS, chase, node12: [NODES[12].x, NODES[12].z], yaw(y) { cam.yaw = y; },
  hero: () => ({ ...heroRect() }),   // his box on screen, CSS px
  place(n, dx = 0, dz = 0) { cam.manual = false; cam.ease = 1; keyDwell = 0; knight.setPath([], true); state.pendingStop = null; knight.pos.set(NODES[n].x + dx, NODES[n].z + dz); knight.update(0); },
  stand: () => canStand(knight.pos.x, knight.pos.y),   // is he clear of buildings and the river here?
  settle(sec = 4) { for (let t = 0; t < sec; t += 0.05) exploreCamera(0.05); },
  // walk him and run the camera for sec seconds without rendering, sampling
  // frame() every `every` seconds (e.g. after __goTo(0, 0, 12))
  sim(sec = 10, every = 0.25, dt = 0.05) {
    const out = [];
    for (let t = 0, n = 0; t < sec; t += dt, n++) {
      knight.update(dt); exploreCamera(dt);
      if (n % Math.max(1, Math.round(every / dt)) === 0) out.push({ t: +t.toFixed(2), x: +knight.pos.x.toFixed(1), z: +knight.pos.y.toFixed(1), ...this.frame() });
    }
    return out;
  },
  why(i = 0) {   // what blocks chase spot i: building, view clear share, a crown, the hit object
    chaseParams(); chasePose(CANDS[i][0], CANDS[i][1], _cand, CANDS[i][2]);
    const inB = inBuilding(_cand.x, _cand.z), ratio = clearAlong(_cand) / _cand.distanceTo(_head);
    camRay.set(_head, _dir); camRay.near = 0.4; camRay.far = _cand.distanceTo(_head);
    const hit = camRay.intersectObjects(colliders, false)[0];
    return { spot: _cand.toArray().map((v) => +v.toFixed(2)), inB, ratio: +ratio.toFixed(2), canopy: throughCanopy(_cand), hit: hit && { d: +hit.distance.toFixed(2), name: hit.object.name, parent: hit.object.parent?.name, p: hit.point.toArray().map((v) => +v.toFixed(1)) } };
  },
  frame() {
    camera.updateMatrixWorld(); knight.group.updateMatrixWorld(true);
    const P = (v) => { const p = v.clone().project(camera); return [(p.x + 1) / 2, (1 - p.y) / 2]; };
    const g = knight.group.position, kasa = knight.kasa, ring = [], body = [];
    const kp = kasa ? kasa.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(g.x, g.y + 1.9, g.z);
    if (kasa) for (let a = 0; a < 6.283; a += 0.26) ring.push(P(kasa.localToWorld(new THREE.Vector3(Math.cos(a) * 0.72, 0, Math.sin(a) * 0.72))));
    const apex = kasa ? P(kasa.localToWorld(new THREE.Vector3(0, 0.27, 0))) : P(kp);
    ring.push(apex);
    for (let a = 0; a < 6.283; a += 0.52) for (const y of [0, kp.y - g.y]) body.push(P(new THREE.Vector3(g.x + Math.cos(a) * 0.32, g.y + y, g.z + Math.sin(a) * 0.32)));
    const hull = (pts) => {
      const s = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      const lo = [], up = [];
      for (const p of s) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
      for (const p of s.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
      return lo.slice(0, -1).concat(up.slice(0, -1));
    };
    const inside = (h, x, y) => h.every((a, i) => { const b = h[(i + 1) % h.length]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0; });
    const H = hull(ring), B = hull(body), all = ring.concat(body);
    const x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0])), y0 = Math.min(...all.map((p) => p[1])), y1 = Math.max(...all.map((p) => p[1]));
    let hat = 0, uni = 0;
    for (let i = 0; i < 120; i++) for (let j = 0; j < 120; j++) {
      const x = x0 + (x1 - x0) * (i + 0.5) / 120, y = y0 + (y1 - y0) * (j + 0.5) / 120, h = inside(H, x, y);
      if (h || inside(B, x, y)) { uni++; if (h) hat++; }
    }
    const chest = P(chase.pivot), feet = P(g.clone());
    const r2 = (v) => +v.toFixed(3);
    return { heroH: r2(y1 - y0), chest: chest.map(r2), top: r2(y0), feet: r2(feet[1]), inFrame: y0 > 0 && feet[1] < 1 && x0 > 0 && x1 < 1, sx: [r2(x0), r2(x1)], hat: r2(hat / (uni || 1)),
      shot: chase.sw > 0.5 ? chase.shot : null, fov: r2(camera.fov), pitch: r2(THREE.MathUtils.radToDeg(chase.pitch)), R: r2(chase.R), alt: chase.choice,
      camDist: r2(camera.position.distanceTo(chase.pivot)), cam: camera.position.toArray().map((v) => +v.toFixed(2)) };
  },
};
let shake = 0;

// The chase camera is eased as an offset round his head: the offset turns
// along an arc and changes length on its own, so a camera moving to a new
// spot swings round him instead of cutting through him or the wall beside
// him. The head it hangs from lags a little, as before.
const camRig = { on: false, blocked: false, head: new THREE.Vector3(), off: new THREE.Vector3() };
const _hn = new THREE.Vector3(), _to = new THREE.Vector3();
// The target goes through a critically damped spring first: a plain lerp
// moves fastest on the first frame, so every time the wanted spot shifted
// (a gateway, a corner, a new clear spot) the camera lurched and then slowed,
// which read as bobbing. The spring starts and stops gently and never
// overshoots; it is frame-rate independent (exact step for this dt).
const tgtS = new THREE.Vector3(), tgtV = new THREE.Vector3(), _sd = new THREE.Vector3();
const SPRING_W = 4.5;   // rad/s: settles in about a second
function springTo(x, v, goal, dt, w) {
  const e = Math.exp(-w * dt);
  _sd.subVectors(x, goal);
  const j = _sd.clone().multiplyScalar(w).add(v).multiplyScalar(dt);   // (v + w*d) * dt
  x.copy(goal).add(_sd.clone().add(j).multiplyScalar(e));
  v.sub(j.multiplyScalar(w)).multiplyScalar(e);
}
function smoothChase(pos, tgt, k, dt = 1 / 60) {
  const kp = knight.group.position;
  _hn.set(kp.x, kp.y + 1.5, kp.z);
  if (!camRig.on || camRig.head.distanceTo(_hn) > 6) {   // from wherever the camera is (intro hand-off, map, a jump)
    camRig.on = true; camRig.head.copy(_hn); camRig.off.subVectors(pos, _hn);
    tgtS.copy(tgt); tgtV.set(0, 0, 0);
  }
  // (while the visitor turns the view it follows the hand, not the spring; the
  // speed is kept so the spring takes over again without a jolt)
  if (cam.manual && dt > 0) { tgtV.subVectors(tgt, tgtS).divideScalar(dt).clampLength(0, 6); tgtS.copy(tgt); }
  else springTo(tgtS, tgtV, tgt, dt, SPRING_W);
  tgt = tgtS;
  camRig.head.lerp(_hn, k);
  if (camRig.blocked) k = 1 - Math.pow(1 - k, 1.8);   // its view is blocked: hurry to the (clear) target (not so fast it snaps)
  _to.subVectors(tgt, _hn);
  const la = camRig.off.length(), lb = _to.length();
  camRig.off.divideScalar(la || 1).lerp(_to.divideScalar(lb || 1), k).normalize().multiplyScalar(la + (lb - la) * k);
  pos.copy(camRig.head).add(camRig.off);
}

// Camera collision: the solid scene meshes the camera keeps its view of the
// knight clear of (see clearAlong). Rays go through js/bvh.js.
const colliders = [];
function collectColliders() {
  colliders.length = 0;
  const skip = new Set();
  knight.group.traverse((o) => skip.add(o));
  scene.traverse((o) => {
    if (!o.isMesh || skip.has(o) || o.isSkinnedMesh || !o.visible) return;
    const u = o.userData, m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (u.water || u.fine || u.noCollide || !m || m.transparent || m.alphaTest > 0 || !m.depthWrite) return;
    if (o.isInstancedMesh && o.count > 300) return;           // grass blades
    if (!o.castShadow) return;                                 // decals, glows, sky, the ground (swept below)
    colliders.push(o);
  });
  warm(colliders);
}
const camRay = new THREE.Raycaster(), _head = new THREE.Vector3(), _dir = new THREE.Vector3(), _o = new THREE.Vector3();
const _right = new THREE.Vector3(), _up = new THREE.Vector3(), _hits = [0, 0, 0, 0, 0];
// How far from the knight's head towards p the view is clear: rays (centre
// plus the four corners of a small box round it, for the near plane) against
// the colliders, and a sweep over the terrain. Leaves _head and _dir set.
function clearAlong(p) {
  const k = knight.group.position;
  _head.set(k.x, k.y + 1.5, k.z);
  _dir.subVectors(p, _head);
  const len = _dir.length();
  if (len < 0.3) return len;
  _dir.divideScalar(len);
  _right.crossVectors(_dir, camera.up).normalize();
  _up.crossVectors(_right, _dir).normalize();
  // Five rays, the centre and the corners of a box round it. Something thin
  // (a trunk, a post, a lantern) blocks one or two and is let pass in front of
  // the lens; the view counts as blocked where three agree (a wall, a roof),
  // or where anything is right at the lens (the camera would be inside it).
  // Pulling in for every trunk on the way made the camera pump in and out.
  const R = 0.7, hits = _hits;
  for (let i = 0; i < 5; i++) {
    const sx = i === 0 ? 0 : (i % 2 ? R : -R), sy = i === 0 ? 0 : (i < 3 ? R : -R);
    _o.copy(_head).addScaledVector(_right, sx * 0.5).addScaledVector(_up, sy * 0.5);
    hits[i] = Math.min(len, firstHit(_o, _dir, 0.4, len, colliders));   // (from 0.4 m: ignore what he is brushing against)
  }
  hits.sort((a, b) => a - b);
  let best = hits[0] > len - 0.8 ? hits[0] : hits[2];
  // terrain: walk out along the ray and stop where it would go under the ground
  for (let t = 0.5; t < best; t += 0.25) {
    const x = _head.x + _dir.x * t, y = _head.y + _dir.y * t, z = _head.z + _dir.z * t;
    if (y < heightAt(x, z) + 0.35) { best = t; break; }
  }
  return best;
}
// The final clamp: the camera stops just in front of the first thing in the
// way. A new block must hold for a moment (0.15 s) before the clamp moves, so
// a wall corner swept past does not pump the camera; then it moves in at
// up to 9 m/s (at once if the camera would be inside it) and lets out at 2.5 m/s,
// eased. When it brings the camera close it lifts it over his head.
let clampLen = Infinity, clampLift = 0, blockT = 0, clampV = 0;
function keepCameraClear(pos, dt = 0) {
  if (!knight || !colliders.length) return;
  const best = clearAlong(pos), len = pos.distanceTo(_head);
  if (len < 0.3) return;
  const want = best >= len ? len : Math.max(0.45, best - 0.35);
  const cur = Math.min(clampLen, len);
  blockT = want < cur - 0.05 ? blockT + dt : 0;
  // the pull-in speeds up and slows down (a ramp, not a step), so even a
  // gateway reads as a dolly; only a camera about to be inside a wall jumps
  if (want < cur - 0.05 && (want < 1.2 || blockT > 0.15)) {
    clampV = want < 1.2 ? 25 : Math.min(clampV + dt * 30, 9, Math.sqrt(2 * 30 * (cur - want)) + 0.5);
    clampLen = Math.max(want, cur - dt * clampV);
  } else {
    clampV = Math.max(0, clampV - dt * 40);
    clampLen = want < cur - 0.05 ? cur : Math.min(want, cur + dt * (0.6 + 1.9 * Math.min(1, (want - cur) / 1.5)));
  }
  camRig.blocked = want < len - 0.5;
  let lift = 0;
  if (clampLen < len) {
    pos.copy(_head).addScaledVector(_dir, clampLen);
    if (clampLen < 2.2) {
      lift = (2.2 - clampLen) * 1.8;
      lift = Math.max(0, Math.min(lift, firstHit(pos, camera.up, 0, lift + 0.4, colliders) - 0.4));
    }
  }
  clampLift += Math.max(-dt * 8, Math.min(dt * 8, lift - clampLift));   // eased, so a flickering hit cannot pop it
  pos.y += clampLift;
}

// When a building, wall, rock or tree crown is between the knight and the
// chase spot, use another spot at the full chase distance: swung round to
// either side, and higher up (looking down on him). The choice is sticky: a
// spot in use is kept while it stays clear, the default comes back only after
// it has been clear for a moment, and a new spot is the nearest clear one to
// the old. The swing and lift are eased, so the camera never jumps.
const _cand = new THREE.Vector3();
// [swing, lift, distance factor]; then steep overhead spots, for when he
// stands in a corner, and low close ones, for a gateway or under a roof
const CANDS = [[0, 0, 1]];
for (const y of [0, 0.4, -0.4, 0.8, -0.8, 1.25, -1.25, 1.8, -1.8, 2.4, -2.4]) for (const l of [0, 1.5, 3.0]) if (y || l) CANDS.push([y, l, 1 - 0.05 * l]);
for (const y of [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, 3.14]) CANDS.push([y, 3.5, 0.3]);
for (const y of [0, 0.4, -0.4]) CANDS.push([y, -3.5, 0.6]);
// does the segment from the knight's head to p pass through a tree crown?
// Only over the half of it nearer him: leaves in the half nearer the lens
// stay, as foreground framing (like the reel's overhanging branch); a crown
// close enough to hide him moves the camera.
const _seg = new THREE.Vector3(), _cp = new THREE.Vector3(), nearCanopies = [];
function throughCanopy(p) {
  const k = knight.group.position;
  _head.set(k.x, k.y + 1.5, k.z);
  _seg.subVectors(p, _head); const L2 = _seg.lengthSq() || 1;
  const L = Math.sqrt(L2), t0 = Math.min(1, 1.5 / L), t1 = Math.max(t0, 0.55);   // (he may be standing under a tree)
  for (const { c, r } of nearCanopies) {
    const t = Math.max(t0, Math.min(t1, _cp.subVectors(c, _head).dot(_seg) / L2));
    if (_cp.copy(_head).addScaledVector(_seg, t).distanceToSquared(c) < (r + 0.2) ** 2) return true;
  }
  return false;
}
const inBuilding = (x, z) => world.obstacles.some((o) => o.r > 1.5 && (x - o.x) ** 2 + (z - o.z) ** 2 < (o.r + 0.4) ** 2);
let spotRatio = 0;   // how much of the way to the last spot tested is clear
function spotClear(i) {
  chasePose(CANDS[i][0], CANDS[i][1], _cand, CANDS[i][2]);
  if (inBuilding(_cand.x, _cand.z)) { spotRatio = 0; return false; }
  spotRatio = clearAlong(_cand) / _cand.distanceTo(_head);
  if (throughCanopy(_cand)) spotRatio = Math.min(spotRatio, 0.5);
  // and his body, not just his head: one ray from the waist
  if (spotRatio >= 0.92) {
    const k = knight.group.position;
    _o.set(k.x, k.y + 0.8, k.z); _dir.subVectors(_cand, _o);
    const len = _dir.length(); _dir.divideScalar(len);
    if (firstHit(_o, _dir, 0.4, len, colliders) < len * 0.85) spotRatio = Math.min(spotRatio, 0.9);
  }
  return spotRatio >= 0.92;
}
const SPOT_HOLD = 0.8;
function findClearTarget(dt) {
  if (!knight || !colliders.length || cam.map) return;
  chaseParams();
  const k = knight.group.position, reach = chase.R + 4;
  nearCanopies.length = 0;
  for (const c of world.canopies || []) if (Math.hypot(c.c.x - k.x, c.c.z - k.z) < reach + c.r) nearCanopies.push(c);
  const ok0 = spotClear(0);
  chase.okT = ok0 ? chase.okT + dt : 0; chase.badT = ok0 ? 0 : chase.badT + dt;
  let c = chase.choice;
  chase.holdT += dt;   // (each spot is kept for a moment, so passing posts don't pass the camera about)
  if (c !== 0 && chase.okT > 0.6 && chase.holdT > SPOT_HOLD) c = 0;
  // (an overhead, low-close or far-swung spot is a last resort: while it is in use, look
  // again every half second for a plainer one)
  else if ((chase.searchT -= dt) <= 0 && chase.holdT > SPOT_HOLD && (c === 0 ? chase.badT > 0.12 : !spotClear(c) || (CANDS[c][2] < 0.7 || Math.abs(CANDS[c][0]) > 1.0) && (chase.searchT = 0.5))) {
    // nothing clear (he is in a corner): take the least blocked spot, and
    // look again in a moment rather than every frame
    const [cy, cl] = CANDS[c], curRatio = c === 0 ? 0 : spotRatio;
    let best = -1, bestCost = Infinity, most = c, mostRatio = curRatio + 0.15;
    // the low close spots are for a gateway or a roof over him; in the open
    // (beside a wall, say) they drop the lens to his knees, so skip them there
    const roofed = firstHit(_hn.set(k.x, k.y + 1.6, k.z), camera.up, 0.2, 6, colliders) < 6;
    for (let i = 1; i < CANDS.length; i++) {
      if (CANDS[i][1] < 0 && !roofed) continue;
      const [y, l, hs] = CANDS[i], cost = Math.abs(y - cy) + 0.3 * Math.abs(l - cl) + 0.25 * Math.abs(y) + 0.15 * Math.abs(l) + (hs < 0.5 ? 1.5 : l < 0 ? 0.6 : 0);
      if (best > 0 && cost >= bestCost) continue;
      if (spotClear(i)) { if (cost < bestCost) { best = i; bestCost = cost; } } else if (spotRatio > mostRatio) { most = i; mostRatio = spotRatio; }
    }
    if (best > 0) c = best;
    else { c = most; chase.searchT = 0.5; }
  }
  if (c !== chase.choice) chase.holdT = 0;
  chase.choice = c;
  // ease towards it, rising while it swings round (an arc over whatever is
  // beside him rather than through it)
  const e = damp(2.2, dt), [ty, tl, th] = CANDS[c];
  chase.altYaw += springStep(altS, ty - chase.altYaw, 4.4, dt, Math.max(0.35, TURN_MAX - Math.abs(yawS.v)));
  chase.altLift += (tl - chase.altLift) * e;
  chase.altH += (th - chase.altH) * e;
  // (a spot that is already lifted needs less arc, or he ends up small)
  chase.swingLift += (2.5 * Math.min(1, Math.abs(ty - chase.altYaw) / 0.6) * Math.max(0.2, 1 - Math.max(0, chase.altLift) / 3.5) - chase.swingLift) * damp(4, dt);
}

// ------------------------------------------------------------ navigation
function sideOfRiver(x, z) { return Math.sign(x - riverX(z)); }
function segmentBlocked(ax, az, bx, bz) {
  for (const o of world.obstacles) {
    const inA = Math.hypot(ax - o.x, az - o.z) < o.r, inB = Math.hypot(bx - o.x, bz - o.z) < o.r;
    if (inA || inB) continue;
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((o.x - ax) * dx + (o.z - az) * dz) / L2));
    if (Math.hypot(ax + dx * t - o.x, az + dz * t - o.z) < o.r) return true;
  }
  return sideOfRiver(ax, az) !== sideOfRiver(bx, bz);
}
function pushOut(x, z) {
  for (const o of world.obstacles) {
    const d = Math.hypot(x - o.x, z - o.z);
    if (d < o.r + 0.3) { const k = (o.r + 0.35) / (d || 1); x = o.x + (x - o.x) * k; z = o.z + (z - o.z) * k; }
  }
  return [x, z];
}

function goTo(x, z, stopNode = null, fast = false) {
  const k = knight.pos;
  keyDwell = 0;
  leaveRoad();
  state.pendingStop = stopNode;
  if (!fast) { arriveFocus = false; toast(''); route.cancelled(); }
  if (stopNode !== null) { x = NODES[stopNode].x; z = NODES[stopNode].z; }
  else {
    // clicked into the river: walk to the nearest road point instead
    if (inWater(x, z, 0.3)) { const n = nearestOnGraph(world.graph, x, z); x = n.x; z = n.z; }
    [x, z] = pushOut(x, z);
    // close to a stop counts as visiting it
    for (const s of world.stops) if (Math.hypot(x - s.x, z - s.z) < 2.4) { state.pendingStop = s.node; x = s.x; z = s.z; }
  }
  let pts;
  if (!segmentBlocked(k.x, k.y, x, z) && Math.hypot(x - k.x, z - k.y) < 22) pts = [new THREE.Vector2(x, z)];
  else {
    const s = nearestOnGraph(world.graph, k.x, k.y), t = nearestOnGraph(world.graph, x, z);
    pts = routeOnGraph(world.graph, s, t);
    if (t.dist > 0.6 && !segmentBlocked(t.x, t.z, x, z)) pts.push(new THREE.Vector2(x, z));
  }
  knight.setPath(pts, fast);
  marker.position.set(x, walkHeight(x, z) + 0.05, z); marker.visible = true; markerT = 0;
  closePanel();
}

// Following the pixie walks him there: he runs, then the card opens on
// arrival (with focus, since a control asked for it). The menu, the keys and
// the addresses take the lantern road instead (below).
const toastEl = document.getElementById('toast');
function toast(text) { toastEl.textContent = text; toastEl.classList.toggle('show', !!text); oneLine(); }
// One voice at a time. Of the lines along the bottom (the trip under way, the
// skip line, the key hints, the loading chip) only the first that has
// something to say is shown, and none while a card is open; css reads data-line.
// The floating labels (Read, the pixie's) follow the same order in
// updateReach and updateGuide, and placeLabel keeps them off him and the nav.
let hintUntil = 0;
function oneLine() {
  const line = toastEl.textContent ? 'trip' : document.body.classList.contains('playing') ? 'skip' : state.openStop !== null ? 'card' : performance.now() < hintUntil ? 'hint' : 'load';
  if (document.body.dataset.line !== line) document.body.dataset.line = line;
}
// for screen readers: a card that opened without taking focus is said once
const voiceEl = document.body.appendChild(Object.assign(document.createElement('p'), { className: 'vh' }));
voiceEl.setAttribute('role', 'status');
let arriveFocus = false, arriveReturn = null;
function walkTo(p) {
  const a = document.activeElement;
  arriveReturn = menu.contains(a) ? menuBtn : a;
  const N = NODES[p.node];
  if (Math.hypot(knight.pos.x - N.x, knight.pos.y - N.z) < 1.2 && !knight.moving) { closePanel(); openPanel(p, { returnTo: arriveReturn }); return; }
  goTo(0, 0, p.node, true);
  arriveFocus = true;
  toast(`Travelling to ${p.title}…`);
}

// The lantern road: ink is brushed in from both edges of the screen, a lamp
// burns in it, and when it draws back he is standing at the stop. The world
// behind is only cut (standAt): no extra render pass, just these DOM strokes.
// A newer trip, a walk or Escape takes over from one under way (roadT).
const road = document.createElement('div');
road.className = 'road'; road.setAttribute('aria-hidden', 'true');
const ROAD_ROWS = 10;
road.innerHTML = Array.from({ length: ROAD_ROWS * 2 }, (_, i) => {
  const left = i % 2 === 0, row = i >> 1;
  const line = (k) => {   // ragged bristle ends, two lines to a stroke
    const n = [7, 4, 9, 5, 8, 3, 6, 10, 4, 7][(row * 3 + k * 7 + (left ? 0 : 5)) % 10], t = '/'.repeat(n) + ' ' + '/'.repeat(n % 3 + 1) + (n > 6 ? '  /' : '');
    return left ? t : [...t].reverse().join('');
  };
  return `<i class="${left ? 'l' : 'r'}" style="top:${row * 100 / ROAD_ROWS}%;--d:${(left ? row : ROAD_ROWS - 1 - row) * 11}ms"><b>${line(0)}\n${line(1)}</b></i>`;
}).join('') + '<pre> _|_\n/ <b>*</b> \\\n\\___/</pre>';
document.body.appendChild(road);
const ROAD = { shut: 400, hold: 110, open: 380 };   // ms
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const nextFrame = () => new Promise((ok) => requestAnimationFrame(ok));
let roadT = 0, onRoad = false;
function leaveRoad() { roadT++; onRoad = false; road.classList.remove('shut', 'lit'); }
async function travelTo(p) {
  const a = document.activeElement, back = menu.contains(a) ? menuBtn : panel.contains(a) ? panelReturn : a;
  const N = NODES[p.node], here = Math.hypot(knight.pos.x - N.x, knight.pos.y - N.z) < 1.2 && !knight.moving && !onRoad;
  const my = ++roadT;
  closePanel();
  if (here) { openPanel(p, { returnTo: back }); return; }
  onRoad = true;
  state.pendingStop = null; arriveFocus = false;
  toast(`Lantern road: ${p.title}`);
  sound.ui('road');
  if (!reduceMotion) {
    road.classList.add('shut', 'lit');
    await wait(ROAD.shut);
    if (my !== roadT) return;
  }
  standAt(p.node);
  if (!reduceMotion) {
    await Promise.all([wait(ROAD.hold), nextFrame().then(nextFrame)]);   // the new place is drawn before the ink opens
    if (my !== roadT) return;
    road.classList.remove('shut');
    await wait(ROAD.open);
    if (my !== roadT) return;
  }
  leaveRoad();
  toast('');
  openPanel(p, { returnTo: back });
}

// put him at a stop at once, facing its landmark, with the camera already in
// that stop's shot (SHOTS, world.js): no walk, no swing
function standAt(n) {
  const N = NODES[n], S = SHOTS[n] && shotFor(n, innerWidth < innerHeight);
  state.pendingStop = null; marker.visible = false;
  knight.cancelCut(); knight.setPath([]); knight.speed = 0;
  knight.pos.set(N.x, N.z);
  if (S) {
    const dx = S.face[0] - N.x, dz = S.face[1] - N.z;
    knight.yaw = Math.atan2(dx, dz);
    cam.yaw = Math.atan2(dx, -dz) + THREE.MathUtils.degToRad(S.swing); cam.manual = false; cam.ease = 1; yawS.v = altS.v = 0;
    chase.shot = n; chase.shotT = 1; chase.dollyT = 0; chase.lead = 0;
  }
  knight.update(0);
  camRig.on = false;
  followTargets(camPos, camLook);
  for (let i = 0; i < 16; i++) exploreCamera(0.05);   // let it find a clear view before anyone sees it
}

// ------------------------------------------------------------ view toggle
function setView(map) {
  if (map === cam.map) return;
  cam.map = map;
  if (state.mode === 'explore' && !reduceMotion) { view.from = viewParts(camera.position, view); view.t = 0; }
  else { view.t = 1; if (mist) mist.uniforms.uAmt.value = map ? 0 : 1; }   // a cut
  view.snap = true;
}

// ------------------------------------------------------------ input
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
// One pointer at a time: a second finger is ignored while the first is down.
// The pointer is captured, so a drag ends wherever it is let go; once it has
// moved more than 8 px it is a drag for good, even if it comes back.
let down = null;
canvas.addEventListener('pointerdown', (e) => {
  if (down && down.id !== e.pointerId) return;
  down = { id: e.pointerId, x: e.clientX, y: e.clientY, lx: e.clientX, dragged: false };
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ }
});
canvas.addEventListener('pointermove', (e) => {
  if (!down || e.pointerId !== down.id) return;
  if (e.pointerType === 'mouse' && !e.buttons) { down = null; return; }   // let go where we couldn't see it
  if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) down.dragged = true;
  if (down.dragged && !cam.map && state.mode === 'explore') { cam.yaw += (e.clientX - down.lx) * 0.006; takeCamera(); }
  down.lx = e.clientX;
});
const dropPointer = (e) => { if (down && e.pointerId === down.id) down = null; };
canvas.addEventListener('pointercancel', dropPointer);
canvas.addEventListener('lostpointercapture', dropPointer);
canvas.addEventListener('pointerup', (e) => {
  if (!down || e.pointerId !== down.id) return;
  const tap = !down.dragged && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 8;
  down = null;
  if (!tap) return;
  if (state.mode === 'intro') { skipIntro(); return; }
  if (state.mode !== 'explore') return;
  if (pixieTapped(e.clientX, e.clientY)) return;
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hitB = ray.intersectObjects(world.clickables, true)[0];
  if (hitB) { let o = hitB.object; while (o && o.userData.stop === undefined) o = o.parent; if (o) return goTo(0, 0, o.userData.stop); }
  const hit = ray.intersectObject(world.ground, false)[0];
  if (hit) goTo(hit.point.x, hit.point.z);
});
const held = new Set();
// movement and orbit keys go by physical position (e.code), so WASD/QE sit in
// the same place on Colemak, Dvorak, AZERTY...; V and the digits keep their letters
const MOVE_KEYS = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const ORBIT_KEYS = new Set(['KeyQ', 'KeyE']);
const KEY_CODE = { w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD', q: 'KeyQ', e: 'KeyE', arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight' };
const codeOf = (e) => e.code || KEY_CODE[(e.key || '').toLowerCase()] || '';   // (some phone keyboards send no code)
addEventListener('keydown', (e) => {
  if (satchel.open) return;
  if (e.target.closest && e.target.closest('input, textarea, select, #simple')) return;
  if (!document.getElementById('simple').hidden) return;
  const onControl = e.target.closest && e.target.closest('button, a, input, .menu');
  if (state.mode === 'intro') { if (e.key !== 'Tab' && e.key !== 'Shift' && (!onControl || e.key === 'Escape')) skipIntro(); return; }
  const k = e.key.toLowerCase(), code = codeOf(e);
  // (a focused HUD button doesn't swallow them: after a click the focus stays on
  // the button, and the arrows used to do nothing until something else was clicked)
  if (!letterKeys && e.key.length === 1 && !e.key.startsWith(' ')) return;
  const inMenu = e.target.closest && e.target.closest('.menu, [role="menu"]');
  if ((MOVE_KEYS[code] || ORBIT_KEYS.has(code)) && !inMenu && !e.metaKey && !e.ctrlKey && !e.altKey) { held.add(code); e.preventDefault(); return; }
  if (k === 'v' && !onControl) { setView(!cam.map); return; }
  if (e.key === 'Escape') { if (!menu.hidden) { toggleMenu(false); menuBtn.focus(); } else if (onRoad) { leaveRoad(); toast(''); route.cancelled(); } else closePanel(true); return; }
  if (onControl) return;
  if (e.key === 'Enter' && reachP && state.mode === 'explore') { useReach(); return; }   // the floating prompt
  const p = PROJECTS.find((q) => q.key === e.key);
  if (p && state.mode === 'explore') travelTo(p);
});
addEventListener('keyup', (e) => held.delete(codeOf(e)));
addEventListener('blur', () => { held.clear(); down = null; });

// where the knight may stand when steered by keys: not in buildings, not in
// the river except on the bridge, not off the edge of the valley
function canStand(x, z) {
  if (Math.abs(x) > 25 || z < -21 || z > 22) return false;
  if (inWater(x, z, 0.15) && !onBridge(x, z)) return false;
  const px = knight.pos.x, pz = knight.pos.y;
  for (const o of world.obstacles) {
    const d2 = (x - o.x) ** 2 + (z - o.z) ** 2, r2 = (o.r + 0.3) ** 2;
    if (d2 >= r2) continue;
    // already inside this one (the intro leaves him by the sword's rock, or a
    // walked path grazed it): let him step out, never further in
    const p2 = (px - o.x) ** 2 + (pz - o.z) ** 2;
    if (p2 < r2 && d2 > p2 + 1e-6) continue;
    return false;
  }
  return true;
}
let steering = false;
const keyFrame = { sig: '', fx: 0, fz: -1, last: '', at: -9, turned: false }, tmpKeyDir = new THREE.Vector3();
function readKeys() {
  let x = 0, z = 0, sig = '';
  for (const k of held) { const v = MOVE_KEYS[k]; if (v) { x += v[0]; z += v[1]; sig += k; } }
  if (!cam.map) {
    // keys move relative to the camera as it actually looks (stop shots and
    // swings turn it away from cam.yaw). The frame is taken when the keys
    // change and held while they stay down, so the camera turning behind him
    // doesn't turn "up" with it and walk him in circles. The same keys again
    // within 1.5 s keep the old frame (he goes on the way he was going),
    // unless the visitor has turned the view since it was taken.
    const again = sig && !keyFrame.sig && sig === keyFrame.last && state.t - keyFrame.at < 1.5 && !keyFrame.turned;
    if (!sig && keyFrame.sig) { keyFrame.last = keyFrame.sig; keyFrame.at = state.t; }
    if (again || !sig) keyFrame.sig = sig;
    else if (sig !== keyFrame.sig) {
      keyFrame.sig = sig; keyFrame.turned = false;
      camera.getWorldDirection(tmpKeyDir); tmpKeyDir.y = 0;
      if (tmpKeyDir.lengthSq() < 1e-6) tmpKeyDir.set(0, 0, -1);
      tmpKeyDir.normalize(); keyFrame.fx = tmpKeyDir.x; keyFrame.fz = tmpKeyDir.z;
    }
    const fx = keyFrame.fx, fz = keyFrame.fz;   // forward; right is (-fz, fx)
    [x, z] = [-fz * x + fx * -z, fx * x + fz * -z];
  }
  knight.input.x = x; knight.input.z = z;
  knight.input.run = held.size > 0 && (window.__shift || false);
  if (x || z) {
    if (!steering) { steering = true; leaveRoad(); state.pendingStop = null; arriveFocus = false; toast(''); route.cancelled(); closePanel(); marker.visible = false; }
  } else if (steering) {
    // released next to a building: open its card
    steering = false;
    for (const s of world.stops) if (Math.hypot(knight.pos.x - s.x, knight.pos.y - s.z) < 2.2) {
      const p = PROJECTS.find((q) => q.node === s.node); if (p) openPanel(p, { focus: false, byKeys: true });
    }
  }
}
addEventListener('keydown', (e) => { if (e.key === 'Shift') window.__shift = true; });
addEventListener('keyup', (e) => { if (e.key === 'Shift') window.__shift = false; });

// ------------------------------------------------------------ panel + HUD
const panel = document.getElementById('panel');
const pEls = ['p-title', 'p-landmark', 'p-desc', 'p-pitch', 'p-link', 'p-facts'].reduce((o, id) => (o[id] = document.getElementById(id), o), {});
let panelReturn = null;
const measureCard = () => { cardTop = panel.offsetTop; };   // (offsetTop leaves out the card's slide-in transform)
new ResizeObserver(measureCard).observe(panel);
addEventListener('resize', measureCard);
// each card has an address (js/route.js); Back and Forward close and reopen it
const PAGE_TITLE = document.title;
const route = createRoute({
  slugs: PROJECTS.map((p) => p.slug),
  onRoute(slug) {
    const p = PROJECTS.find((q) => q.slug === slug);
    if (!p) { if (onRoad) { leaveRoad(); toast(''); } closePanel(true); return; }
    if (state.mode === 'loading') return;
    if (state.mode !== 'explore') skipIntro();
    travelTo(p);
  },
});
const copyEl = document.querySelector('#p-copy span');
let copyT = 0;
function setCopy(text) { clearTimeout(copyT); if (copyEl.textContent !== text) copyEl.textContent = text; }
document.getElementById('p-copy').addEventListener('click', async () => {
  const p = PROJECTS.find((q) => q.node === state.openStop); if (!p) return;
  try { await navigator.clipboard.writeText(route.href(p.slug)); setCopy('Copied'); }
  catch (e) { setCopy('Copy it from the address bar'); }   // (clipboard blocked: the address is this card's already)
  copyT = setTimeout(() => setCopy('Copy link'), 2400);
});
function openPanel(p, { focus = true, returnTo = null, byKeys = false } = {}) {
  if (!byKeys) keyDwell = 0;   // asked for, or walked to by a click: straight into the stop's shot
  state.openStop = p.node;
  const stamp = document.getElementById('p-stamp');   // inked as the card is first read; already dry after that
  stamp.textContent = p.mark; stamp.classList.toggle('fresh', !visited.has(p.id));
  if (!visited.has(p.id)) setTimeout(() => sound.ui('stamp'), reduceMotion ? 0 : 380);   // as it lands (css: 0.32 s + 0.14 s)
  markVisited(p);
  route.opened(p.slug);
  document.title = `${p.title} · Suraj Kumar (Tsk78)`;
  setCopy('Copy link');
  oneLine();
  pEls['p-landmark'].textContent = p.landmark;
  pEls['p-title'].textContent = p.title;
  pEls['p-desc'].textContent = p.desc;
  pEls['p-pitch'].textContent = p.pitch;
  showMore(false);
  pEls['p-link'].href = p.link.url; pEls['p-link'].textContent = p.link.label;
  const E = (tag, o, ...kids) => { const e = Object.assign(document.createElement(tag), o); e.append(...kids); return e; };
  pEls['p-facts'].replaceChildren(...(p.facts || []).map(([k, v]) => E('div', {}, E('dt', { textContent: k }),
    E('dd', {}, ...(Array.isArray(v) ? v.flatMap((l) => [E('a', { href: l.url, target: '_blank', rel: 'noopener', textContent: l.label }), ' ']) : [/^\[.*\]$/.test(v) ? E('span', { className: 'todo', textContent: v }) : v])))));
  panel.classList.toggle('pass', !!p.pass);   // About: his travel pass (its links are in the Find row)
  pEls['p-link'].hidden = !!p.pass;
  panel.inert = false; panel.classList.add('open'); measureCard();
  sound.chime();
  // a small shower of gold digits over the knight as the stop opens
  if (V2 && knight) bursts.burst(tmpB.set(knight.group.position.x, knight.group.position.y + 2.1, knight.group.position.z), { n: 60, speed: 2.6, up: 2.4, sparks: 0.25, size: 0.12, life: 1.5 });
  // move focus into the card when it was opened from a control (menu, keys),
  // not when the knight simply walked up to a building
  if (focus) {
    const a = document.activeElement;
    if (returnTo) panelReturn = returnTo;
    else if (!panel.contains(a)) panelReturn = menu.contains(a) ? menuBtn : a;
    pEls['p-title'].focus({ preventScroll: true });
  } else voiceEl.textContent = `${p.landmark}: ${p.title}. Card open.`;
}
// phones: the card leads with one line, and the full text waits behind More
// (css hides the button on wide screens, where the text always shows)
const moreBtn = document.getElementById('p-more');
function showMore(on) {
  panel.classList.toggle('more', on);
  moreBtn.setAttribute('aria-expanded', String(on)); moreBtn.textContent = on ? 'Less' : 'More';
}
moreBtn.addEventListener('click', () => showMore(!panel.classList.contains('more')));
function closePanel(restore = false) {
  if (!panel.classList.contains('open')) return;
  const hadFocus = panel.contains(document.activeElement);
  state.openStop = null; panel.classList.remove('open'); panel.inert = true;
  route.closed();
  document.title = PAGE_TITLE;
  voiceEl.textContent = '';
  oneLine();
  if (hadFocus && document.activeElement && document.activeElement.blur) document.activeElement.blur();
  if (panelReturn === reachEl) updateReach();   // the prompt comes back first, so focus can return to it
  if ((restore || hadFocus) && panelReturn && panelReturn !== document.body && document.contains(panelReturn)) panelReturn.focus({ preventScroll: true });
  panelReturn = null;
}
document.getElementById('p-close').addEventListener('click', () => closePanel(true));

const menu = document.getElementById('menu');
const menuBtn = document.getElementById('btn-projects');
// The stamp book: the six cards as a page of stamps. A stamp is inked once
// its card has been read (the saved list, tsk78-visited).
menu.innerHTML = `<p class="book-head"><strong id="book-title">The stamp book</strong><span id="book-count"></span></p>
${PROJECTS.map((p) => `<button type="button" data-id="${p.id}"><span class="stamp" aria-hidden="true"></span><span class="book-t">${p.title}</span><small>${p.landmark}</small><span class="book-s"></span><span class="k" aria-hidden="true">${p.key}</span></button>`).join('')}
<button type="button" class="book-list">Read it all as a plain list</button>
<p class="book-margin" hidden></p>
<a class="book-cross" href="runemere/">Cross to Runemere<small>a second valley, a new load</small></a>`;
const bookRows = [...menu.querySelectorAll('button[data-id]')];
for (const b of bookRows) {
  const p = PROJECTS.find((q) => q.id === b.dataset.id);
  b.querySelector('.stamp').textContent = p.mark;
  b.addEventListener('click', () => { toggleMenu(false); if (state.mode !== 'explore') skipIntro(); travelTo(p); });
}
menu.querySelector('.book-list').addEventListener('click', () => { toggleMenu(false); menuBtn.focus(); window.showSimple(); });
function fillBook() {
  const noted = Object.keys(FINDS).filter((k) => finds.includes(k)), margin = menu.querySelector('.book-margin');
  margin.hidden = !noted.length; margin.textContent = `In the margin: ${noted.map((k) => FINDS[k]).join(', ')}.`;
  const next = nextProject();
  document.getElementById('book-count').textContent = `${PROJECTS.filter((p) => visited.has(p.id)).length} of ${PROJECTS.length} read`;
  for (const b of bookRows) {
    const read = visited.has(b.dataset.id);
    b.classList.toggle('read', read);
    b.querySelector('.book-s').textContent = read ? 'read' : next?.id === b.dataset.id ? 'next' : '';
  }
}
// up and down move between the rows, as in any list
menu.addEventListener('keydown', (e) => {
  const all = [...menu.querySelectorAll('button, a')], i = all.indexOf(document.activeElement);
  const to = { ArrowDown: (i + 1) % all.length, ArrowUp: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault(); all[to].focus();
});
function toggleMenu(on = menu.hidden) {
  if (on) fillBook();
  if (on) prefetchRunemere('book');   // the book's last line crosses to Runemere (js/prefetch.js)
  if (on && menu.hidden) sound.ui('book');
  menu.hidden = !on; menuBtn.setAttribute('aria-expanded', String(on));
  if (on) menu.querySelector('button')?.focus();
}
menuBtn.addEventListener('click', () => toggleMenu());
addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && !menuBtn.contains(e.target)) toggleMenu(false); });
// any other HUD control closes it too (keyboard or touch, not only a pointer press)
document.querySelector('.hud').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && b !== menuBtn && !menu.contains(b) && !menu.hidden) toggleMenu(false); }, true);

// ------------------------------------------------------------ satchel
// Everything that isn't a project: a native dialog, so focus, Esc and the
// inert page behind it come from the browser. Each row is a radio group.
const satchel = document.getElementById('satchel'), satchelBtn = document.getElementById('btn-satchel');
const sound = new Ambience();
// a saved "on" can only start after the visitor's first click or key
if (sound.wanted) {
  const resume = () => { sound.setOn(sound.wanted); removeEventListener('pointerdown', resume); removeEventListener('keydown', resume); };
  addEventListener('pointerdown', resume); addEventListener('keydown', resume);
}
function setTheme(mono) {
  ascii.mat.uniforms.uMono.value = mono ? 1 : 0;
  store.set('tsk78-theme', mono ? 'amber' : 'colour');
}
setTheme(store.get('tsk78-theme') === 'amber');
const SETTINGS = {
  view: { get: () => (cam.map ? 'map' : 'near'), set: (v) => setView(v === 'map') },
  time: { get: () => (!dayNight || dayNight.mode === 'hold' ? 'auto' : dayNight.mode), set: (v) => dayNight?.setMode(v) },
  sound: { get: () => (sound.wanted ? 'on' : 'off'), set: (v) => sound.setOn(v === 'on') },
  ink: { get: () => (ascii.mat.uniforms.uMono.value ? 'amber' : 'colour'), set: (v) => setTheme(v === 'amber') },
  motion: { get: () => (reduceMotion ? 'still' : 'full'), set: (v) => { setMotion(v === 'still'); if (reduceMotion && dayNight?.mode === 'auto') dayNight.setMode(dayNight.label); } },
  keys: { get: () => (letterKeys ? 'on' : 'off'), set: (v) => { letterKeys = v === 'on'; store.set(KEYS_KEY, v); held.clear(); document.documentElement.classList.toggle('no-letters', !letterKeys); } },
};
function fillSatchel() {
  for (const k in SETTINGS) for (const i of satchel.querySelectorAll(`[name="s-${k}"]`)) i.checked = i.value === SETTINGS[k].get();
  askForget(false); forgetSaid.textContent = '';
  forgetBtn.hidden = !visited.size && !finds.length;
}
satchel.addEventListener('change', (e) => SETTINGS[e.target.name.slice(2)]?.set(e.target.value));
satchelBtn.addEventListener('click', () => {
  if (state.mode === 'intro') skipIntro();
  if (state.mode !== 'explore') return;
  held.clear(); fillSatchel(); satchel.showModal(); document.getElementById('satchel-title').focus();
});
document.getElementById('satchel-close').addEventListener('click', () => satchel.close());
satchel.addEventListener('close', () => sound.ui('close'));
satchel.addEventListener('click', (e) => { if (e.target === satchel) satchel.close(); });   // (the dark round it)
document.getElementById('btn-about').addEventListener('click', () => { satchel.close(); satchelBtn.focus(); travelTo(PROJECTS[0]); });
// forgetting asks once, and clears only the stamps
const forgetBtn = document.getElementById('btn-forget'), forgetAsk = document.getElementById('s-forget-ask'), forgetSaid = document.getElementById('s-forget-said');
const forgetYes = document.getElementById('btn-forget-yes');
function askForget(on) { forgetAsk.hidden = !on; forgetBtn.hidden = on; }
forgetBtn.addEventListener('click', () => { forgetYes.textContent = !visited.size ? 'Forget the margin notes' : visited.size === 1 ? 'Forget 1 stamp' : `Forget ${visited.size} stamps`; askForget(true); document.getElementById('btn-forget-no').focus(); });
document.getElementById('btn-forget-no').addEventListener('click', () => { askForget(false); forgetBtn.focus(); });
forgetYes.addEventListener('click', () => {
  finds = []; findQ.length = 0; try { localStorage.removeItem(FINDS_KEY); } catch (e) { /* storage blocked */ }
  visited.clear(); guide.said.clear(); guide.done = 0; markLamps();
  try { localStorage.removeItem(VISIT_KEY); } catch (e) { /* storage blocked */ }
  askForget(false); forgetBtn.hidden = true; forgetSaid.textContent = 'Forgotten. The book is blank.';
  document.getElementById('satchel-title').focus();
});

// ------------------------------------------------------------ intro
// He lies in the grass looking up at the visitor's own sky. We see what he
// sees, lift out of his eyes, watch him get up, walk to the stone, pull the
// sword free and sheathe it, then crane into the chase camera. Shot by shot:
// storyboard/intro.md.
const T = { lift: 2.2, reveal: 3.0, glint: 3.6, look: 3.9, rise: 4.6, kneel: 5.4, stand: 6.0, walk: 6.6, glint2: 7.4,
  grip: 8.4, free: 9.5, raise: 9.6, sheathe: 10.4, crane: 10.8, back: 10.9, hud: 12.0, end: 13.0 };
const LIE = new THREE.Vector3(NODES[0].x + 0.7, 0, NODES[0].z + 3.0);   // his feet; he lies head away from the stone
const PULL = new THREE.Vector3(NODES[0].x, 0, NODES[0].z);
// andar's planted foot travels back at about 1.76 m/s at 1x on this knight (measured), so
// this timeScale keeps his feet still on the ground over the walk
const WALK_TS = Math.hypot(PULL.x - LIE.x, PULL.z - LIE.z) / (T.grip - T.walk) / 1.76;
const HILT = () => new THREE.Vector3(STONE_POS.x, STONE_POS.y + 0.32, STONE_POS.z);   // grip of the sword in the stone
const SEEN_KEY = 'tsk78-intro-seen';
const FREEZE = params.has('introfreeze');   // with ?introt: hold the intro at that moment (deterministic screenshots)
const intro = { fov: CONFIG.camera.fov, roll: 0, aim: new THREE.Vector3(0, 1, 0), aimFov: 50, aimRoll: 0, still: false, stillT: 0, next: 0 };
let introFx, headBone;

const EVENTS = [
  [T.glint, () => introFx.glint(0.75, 0.5)],
  [T.look, () => knight.pose.set('lieLook', 0.4)],
  [T.rise, () => knight.pose.set('sit', 0.8)],
  [T.kneel, () => knight.pose.set('kneel', 0.6)],
  [T.stand, () => { knight.pose.set(null, 0.6); knight.windGust(0.5); }],
  [T.walk, () => knight.fadeTo('walk', 0.25, { timeScale: WALK_TS })],
  [T.glint2, () => introFx.glint(0.5, 0.4)],
  [T.grip, () => { knight.pos.set(PULL.x, PULL.z); knight.yaw = Math.PI; knight.fadeTo('strain', 0.3, { timeScale: 0.8 }); knight.pose.set('grip', 0.3); knight.gripAt(HILT(), 0.3); }],
  [T.free, () => { swordToHand(); knight.windGust(1); }],
  [T.raise, () => { knight.pose.set(null, 0.25); knight.fadeTo('raise', 0.25, { timeScale: 0.7 }); knight.gripAt(null, 0.25); }],
  [T.sheathe, () => { knight.fadeTo('idle', 0.4); knight.pose.set('sheathe', 0.5); }],
  [T.back, () => { swordToBack(); knight.pose.set(null, 0.5); }],
  [T.hud, () => showHud()],
  [T.end, () => finishIntro(true)],
];

// where the POV looks: at the moon by night, away from the high sun by day,
// at the low sun at dawn and dusk; the elevation keeps grass tips in frame
function aimSky() {
  const v = dayNight.label, flat = (d) => new THREE.Vector2(d.x, d.z).normalize();
  let az, el;
  if (v === 'Night') {
    const m = dayNight.moonDir;
    az = m.y > 0.05 ? flat(m) : new THREE.Vector2(0, -1);
    el = THREE.MathUtils.clamp(Math.asin(Math.max(m.y, 0)) - 0.4, 0.44, 0.7); intro.aimFov = 60;
  } else if (v === 'Day') { az = flat(dayNight.sunDir).negate(); el = 0.6; intro.aimFov = 58; }
  else { az = flat(dayNight.sunDir); el = 0.44; intro.aimFov = 50; }
  intro.aim.set(az.x * Math.cos(el), Math.sin(el), az.y * Math.cos(el));
  intro.aimRoll = 0.12 * (az.x >= 0 ? 1 : -1);
}

function startIntro(t0 = 0) {
  state.mode = 'intro';
  state.introT = t0 > 0 ? t0 - 0.5 : -0.6;         // a beat while the loader fades
  intro.next = EVENTS.findIndex(([et]) => et >= t0);
  knight.locked = true;
  knight.pos.set(LIE.x, LIE.z); knight.yaw = Math.PI;   // facing the stone
  knight.backSword.visible = false; knight.handSword.visible = false; stoneSword.visible = true;
  knight.fadeTo('idle', 0);
  knight.pose.set(t0 < T.stand ? 'lie' : null, 0);
  LIE.y = heightAt(LIE.x, LIE.z); PULL.y = heightAt(PULL.x, PULL.z);
  aimSky();
  introFx.start({ variant: dayNight.label, at: LIE, hilt: HILT() });
  document.body.classList.add('intro', 'playing');
  oneLine();
  if (FREEZE) window.__intro = { knight, stoneSword, STONE_POS, T, state, shotAt, step: (h) => { updateIntro(h); knight.update(h); updateIntroTrail(h); } };   // for inspecting frozen frames
}
// the blade's ribbon trail (js/trail.js, as in the draw-and-cut) follows the
// sword from the moment it comes free until it is sheathed
let introTrail = null;
const _itb = new THREE.Vector3(), _itt = new THREE.Vector3();
function updateIntroTrail(dt) {
  const on = state.mode === 'intro' && state.introT >= T.free && state.introT < T.sheathe && knight.handSword.visible;
  if (on && !introTrail) { introTrail = new BladeTrail(); (V2 ? fxPass.scene : fx).add(introTrail.mesh); }
  if (!introTrail) return;
  if (on && !introTrail.on) introTrail.start(); else if (!on && introTrail.on) introTrail.stop();
  introTrail.update(dt, on ? knight.bladeBase(_itb) : null, on ? knight.swordTip(_itt) : null);
}
function swordToHand() {
  stoneSword.visible = false; knight.handSword.visible = true;
  // (no flat ring any more: the blade's trail, the flash and the digits carry it)
  burst.position.set(STONE_POS.x, STONE_POS.y + 0.6, STONE_POS.z);
  burstLight.position.copy(burst.position).y += 0.8; burstLight.intensity = 30; shake = 0.25;
  // the blade comes free in a spray of gold and white digits and yellow sparks
  if (V2) bursts.burst(HILT().setY(STONE_POS.y + 0.6), { n: 110, speed: 4, up: 3.5, sparks: 0.45, size: 0.09, gain: 0.7 });
}
function swordToBack() { knight.handSword.visible = false; knight.backSword.visible = true; }
function showHud() {
  if (!document.body.classList.contains('intro')) return;
  document.body.classList.remove('intro', 'playing'); document.body.classList.add('ready');
  hintUntil = performance.now() + 7300;   // (as long as .hint's animation, css)
  oneLine(); setTimeout(oneLine, 7350);
  introFx.fadeOut(2);
}
function finishIntro(seen) {
  state.mode = 'explore'; knight.locked = false;
  stoneSword.visible = false; knight.handSword.visible = false; knight.backSword.visible = true;
  knight.spin = 0;
  if (introTrail) { introTrail.stop(); introTrail.S.length = 0; introTrail.mesh.visible = false; }
  knight.fadeTo('idle', 0.4);
  followTargets(camPos, camLook);   // the chase camera starts from its own aim (him), not from the intro's far look point
  showHud();
  // the cycle carries on from the visitor's time (reduced motion: held there)
  if (dayNight.mode === 'hold') dayNight.setMode(reduceMotion ? dayNight.label : 'auto');
  camera.fov = fovFor(); camera.updateProjectionMatrix();   // back to the normal lens
  if (seen) try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) { /* storage blocked */ }
}
// any click or key: cut straight to the end state
function skipIntro(seen = true) {
  if (state.mode !== 'intro') return;
  knight.pos.set(PULL.x, PULL.z); knight.yaw = Math.PI;
  knight.pose.set(null, 0); knight.gripAt(null); knight.grab.w = 0;
  burst.visible = false; burstLight.intensity = 0; shake = 0;
  finishIntro(seen);
  knight.update(0);
  followTargets(camPos, camLook);
}
function updateIntro(dt) {
  if (intro.still) { intro.stillT += dt; if (intro.stillT > 1.5) skipIntro(); return; }
  const t = (state.introT += dt);
  while (state.mode === 'intro' && intro.next >= 0 && intro.next < EVENTS.length && t >= EVENTS[intro.next][0]) EVENTS[intro.next++][1]();
  if (state.mode === 'intro' && t >= T.walk && t < T.grip) {
    // walk from where he lay to the stone, turning onto the line and back
    const u = (t - T.walk) / (T.grip - T.walk);
    knight.pos.set(LIE.x + (PULL.x - LIE.x) * u, LIE.z + (PULL.z - LIE.z) * u);
    let d = Math.atan2(PULL.x - LIE.x, PULL.z - LIE.z) - Math.PI; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    knight.yaw = Math.PI + d * Math.min(1, (t - T.walk) / 0.25) * Math.min(1, (T.grip - t) / 0.3);
  }
}

// first ink: the valley under the sky is bare shape until the shot leaves the
// sky; then its glyphs come up over 1.2 s, as if being written. Two shared
// uniforms (the surfaces' and the ground's ink), one smooth rise, no flash, no
// extra time. Any other way in (skip, return visit, reduced motion) is inked.
let inked = 1, inkBase = null;
function firstInk() {
  const k = state.mode === 'intro' && !intro.still ? THREE.MathUtils.smoothstep(state.introT, T.lift, T.lift + 1.2) : 1;
  if (k === inked) return;
  inkBase ||= [SG.inkBr.value, FG.ink.value];
  inked = k; SG.inkBr.value = inkBase[0] * k; FG.ink.value = inkBase[1] * k;
}

// ---- camera: a shot list; hard cuts are just discontinuities (intro mode snaps)
const V = (b, x, y, z) => new THREE.Vector3(b.x + x, b.y + y, b.z + z);
const ss = THREE.MathUtils.smoothstep, sss = THREE.MathUtils.smootherstep;
function blendShot(a, b, u) {
  const da = a.l.clone().sub(a.p).normalize(), db = b.l.clone().sub(b.p).normalize();
  const p = a.p.clone().lerp(b.p, u);
  return { p, l: p.clone().addScaledVector(da.lerp(db, u).normalize(), 10), fov: a.fov + (b.fov - a.fov) * u, roll: a.roll + (b.roll - a.roll) * u };
}
function revealShot(t) {
  const u = ss(t, T.reveal, T.rise);
  // high behind his head, looking down his length to the stone (in the top of frame, for the glint)
  return { p: V(LIE, 0.25 + 0.2 * u, 2.1 + 0.6 * u, 4.0 + 0.3 * u), l: V(LIE, -0.1, 0, -1.1), fov: 56, roll: 0 };
}
function shotAt(t) {
  if (t < T.reveal) {
    const head = V(LIE, 0, 0.6, 1.8);         // just above the helm, clear of the tallest blades
    const breathe = intro.still ? 0 : Math.sin(t * 1.1) * 0.035;
    const pov = { p: head, l: head.clone().add(intro.aim), fov: intro.aimFov, roll: intro.aimRoll + breathe };
    return t < T.lift ? pov : blendShot(pov, revealShot(T.reveal), ss(t, T.lift, T.reveal));
  }
  if (t < T.rise) return revealShot(t);
  if (t < T.walk) {
    // low on his left (a drift of spider lilies fills his right side); the aim
    // rides up his body as he sits, kneels and stands
    const u = ss(t, T.rise, T.walk), up = ss(t, T.rise, T.walk + 0.2);
    return { p: V(LIE, -3.7 + 0.3 * u, 0.8 + 0.25 * up, 0.35 - 0.4 * u), l: V(LIE, 0, 0.35 + 0.65 * up, 0.75 - 0.85 * up), fov: 42, roll: 0 };
  }
  const K = knight.group.position;
  if (t < T.grip) return { p: V(K, -1.25, 1.75, 3.6), l: V(K, 0.15, 0.9, -2.4), fov: 38, roll: 0 };
  if (t < T.sheathe) {
    const u = ss(t, T.grip, T.sheathe);
    // low hero angle from beside the boulder (the scanned one would hide him from straight ahead)
    return { p: V(PULL, -2.3 + 0.1 * u, 1.05 - 0.05 * u, -3.1 + 0.3 * u), l: V(PULL, 0, 1.25, 0), fov: 34, roll: 0 };
  }
  // three-quarter back view (every shot from T.rise on stays on his west side,
  // so he never flips across the frame at a cut), then crane into the chase camera
  const s6 = { p: V(PULL, -1.6, 2.3, 3.8), l: V(PULL, 0, 1.25, 0), fov: 30, roll: 0 };
  const f = { p: new THREE.Vector3(), l: new THREE.Vector3(), fov: fovFor(), roll: 0 };
  followTargets(f.p, f.l);
  // end on the exact look the chase camera will use (him off-centre, not
  // dead centre), so the hand-off has no 9-degree jump
  if (chase.sx !== undefined) aimAt(f.p, f.l.clone(), chase.sx, chase.sy, f.fov, f.l);
  return blendShot(s6, f, sss(t, T.crane, T.end));
}
function introCamera(outPos, outLook) {
  const t = Math.max(0, state.introT);
  const s = shotAt(t);
  outPos.copy(s.p); outLook.copy(s.l);
  // portrait phones see wider (not on the hand-off, which lands on the chase lens)
  intro.fov = innerWidth < innerHeight && t < T.crane ? s.fov * 44 / CONFIG.camera.fov : s.fov;
  intro.roll = s.roll;
}

// ------------------------------------------------------------ guide
// A pixie leads the way: she flies into the sky shot, hovers by his face as
// he wakes, leads him to the stone and circles the hilt, then in the valley
// flies ahead to the next project he hasn't seen and waits there with a
// little label. Tapping her (or the label) walks him over.
let pixie;
const VISIT_KEY = 'tsk78-visited';
const visited = new Set();
try { for (const id of JSON.parse(localStorage.getItem(VISIT_KEY) || '[]')) visited.add(id); } catch (e) { /* storage blocked */ }
function markVisited(p) {
  if (visited.has(p.id)) return;
  visited.add(p.id);
  try { localStorage.setItem(VISIT_KEY, JSON.stringify([...visited])); } catch (e) { /* storage blocked */ }
  guide.cheer = 1.6;
  markLamps();
}
// margin marks: four small finds, inked in the margin of the stamp book. One
// quiet line when it happens and no count anywhere, so nobody is told they
// missed something. No content depends on one.
const FINDS_KEY = 'tsk78-finds';
const FINDS = { pond: 'the pond behind the fort', heron: 'the heron', hours: 'all four times of day', rain: 'the bridge in the rain' };
let finds = [];
try { finds = JSON.parse(store.get(FINDS_KEY) || '[]').filter((k) => typeof k === 'string'); } catch (e) { /* unreadable: start clean */ }
const findQ = [];
let findT = 0, findText = '';
function find(k) {
  if (finds.includes(k)) return;
  finds.push(k); store.set(FINDS_KEY, JSON.stringify(finds));
  if (FINDS[k]) findQ.push(k);
}
addEventListener('life', (e) => { if (e.detail?.kind === 'heron' && state.mode === 'explore') find('heron'); });   // (it only takes off because of him)
function updateFinds(dt) {
  if (state.mode !== 'explore') return;
  const { x, y: z } = knight.pos;
  if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 2.2) find('pond');
  if (SHARED.uRain.value > 0.2 && onBridge(x, z)) find('rain');
  if (!finds.includes('hours')) { find(`h:${dayNight.label}`); if (finds.filter((k) => k.startsWith('h:')).length >= 4) find('hours'); }
  if (findText) {   // the line is up: take it down after a while, unless something else has the place
    if ((findT -= dt) <= 0 || toastEl.textContent !== findText) { if (toastEl.textContent === findText) toast(''); findText = ''; }
    return;
  }
  if (findQ.length && state.openStop === null && !toastEl.textContent && !onRoad && performance.now() > hintUntil) {
    findText = `Noted in the margin: ${FINDS[findQ.shift()]}`; findT = 3.6; toast(findText);
  }
}
// the lantern nearest each stop shows what the stamp book says in words:
// low and breathing while its card is unread, steady once it is read
const _lampAt = new THREE.Vector3();
function markLamps() {
  const H = world?.env.halos?.userData; if (!H) return;
  for (const p of PROJECTS) {
    const N = NODES[p.node];
    let best = 0, bd = Infinity;
    H.points.forEach((q, i) => { const d = Math.hypot(q.x - N.x, q.z - N.z); if (d < bd) { bd = d; best = i; } });
    H.mark(best, visited.has(p.id) ? 1 : 0);
  }
}
const nextProject = () => PROJECTS.find((p) => !visited.has(p.id)) || null;
const guide = (window.__guide = { said: new Set(), now: '', up: 0, idle: 0, cheer: 0, done: 0 });
const tipEl = document.createElement('button');
tipEl.type = 'button'; tipEl.id = 'pixie-tip'; tipEl.className = 'pixie-tip';
tipEl.addEventListener('click', () => { const p = nextProject(); if (p && state.mode === 'explore') walkTo(p); });
document.body.appendChild(tipEl);
function pixieTapped(x, y) {
  const s = pixie && pixie.visible && pixie.screen();
  if (!s || Math.hypot(s.x - x, s.y - y) > 40) return false;
  const p = nextProject();
  if (p) walkTo(p); else guide.cheer = 1.2;
  return true;
}
const _g = new THREE.Vector3(), _gr = new THREE.Vector3(), _gd = new THREE.Vector3();
function introPixieTarget(t, out) {
  const head = V(LIE, 0, 0.6, 1.8);
  if (t < T.lift) {
    // drifts into the sky shot from the side, loops once, then comes closer
    const side = _gr.crossVectors(intro.aim, camera.up).normalize();
    const a = ss(t, 0.0, 2.1);
    out.copy(head).addScaledVector(intro.aim, 4.2 - 1.8 * a).addScaledVector(side, 2.6 * (1 - a) + 0.35 * Math.sin(t * 3.2))
      .addScaledVector(camera.up, 0.35 * Math.cos(t * 2.4) - 0.25 * a);
    return out;
  }
  if (t < T.rise) return out.copy(V(LIE, 0.45, 0.85, 1.35));                       // by his face as he looks round
  if (t < T.walk) return out.copy(V(LIE, 0.55, 1.6, 0.4));                         // hovers up as he stands
  const K = knight.group.position;
  if (t < T.grip) {                                                                 // leads him to the stone
    const dir = _gd.set(PULL.x - LIE.x, 0, PULL.z - LIE.z).normalize();          // (out may be _g: keep the direction apart)
    // a little to his side and above head height, so the over-shoulder camera sees her
    return out.copy(K).addScaledVector(dir, 1.9).addScaledVector(_gr.set(-dir.z, 0, dir.x), 0.55).setY(K.y + 2.15);
  }
  if (t < T.free) return out.set(STONE_POS.x + Math.cos(t * 3.4) * 0.7, STONE_POS.y + 1.0 + 0.15 * Math.sin(t * 5), STONE_POS.z + Math.sin(t * 3.4) * 0.7);
  if (t < T.sheathe) return out.set(STONE_POS.x + Math.cos(t * 6) * 0.5, STONE_POS.y + 1.4 + (t - T.free) * 0.9, STONE_POS.z + Math.sin(t * 6) * 0.5);
  return shoulder(out);
}
function shoulder(out) {
  const K = knight.group.position;
  _gr.set(1, 0, 0).applyQuaternion(camera.quaternion).setY(0).normalize();
  return out.copy(K).addScaledVector(_gr, 0.75).setY(K.y + 1.95);
}
function updateGuide(dt) {
  if (!pixie) return;
  dt = Math.max(0, dt);
  const p = nextProject();
  let tip = '';
  pixie.speedK = 1;
  if (state.mode === 'intro') {
    introPixieTarget(Math.max(0, state.introT), _g);
    pixie.setTarget(_g, state.introT < 0.05);
    pixie.speedK = 1.6;
  } else if (state.mode === 'explore') {
    const K = knight.group.position;
    const moving = knight.moving || !!(knight.input.x || knight.input.z);
    guide.idle = moving ? 0 : guide.idle + dt;
    guide.cheer = Math.max(0, guide.cheer - dt);
    if (guide.cheer > 0) {
      // a happy loop round his head after a new project
      const a = guide.cheer * 5;
      pixie.setTarget(_g.set(K.x + Math.cos(a) * 0.9, K.y + 2.1 + Math.sin(a * 0.5) * 0.2, K.z + Math.sin(a) * 0.9));
    } else if (state.openStop !== null) pixie.setTarget(shoulder(_g));
    else if (moving && knight.path.length) {
      // a little ahead of him along his path
      const q = knight.path[0];
      _g.set(q.x - K.x, 0, q.y - K.z);
      const d = _g.length();
      if (d > 0.01) _g.multiplyScalar(Math.min(2.0, d) / d);
      pixie.setTarget(_g.add(K).setY(K.y + 1.9));
    } else if (p) {
      const N = NODES[p.node];
      _g.set(N.x - K.x, 0, N.z - K.z);
      const d = _g.length();
      if (d < 9) pixie.setTarget(_gr.set(N.x, heightAt(N.x, N.z) + 2.0, N.z));     // waits over the stop
      else {
        // ahead of him towards it, darting back now and then to beckon
        const beckon = Math.max(0, Math.sin(guide.idle * 1.6)) ** 6;
        _g.multiplyScalar((3.0 - 1.8 * beckon) / d);
        pixie.setTarget(_g.add(K).setY(K.y + 1.8 + 0.3 * beckon));
      }
      if (guide.idle > 0.8) tip = d < 2 ? '' : `This way ✦ ${p.title}`;
    } else {
      // seen everything: drifts round him
      const a = state.t * 0.5;
      pixie.setTarget(_g.set(K.x + Math.cos(a) * 1.3, K.y + 2.0, K.z + Math.sin(a) * 1.3));
      guide.done += dt;
      if (guide.done < 5 && guide.idle > 0.5) tip = 'You\'ve seen every project ✦';
    }
  }
  // never right in the lens
  _g.subVectors(pixie.target, camera.position);
  if (_g.length() < 1.8) pixie.target.copy(camera.position).addScaledVector(_g.normalize(), 1.8);
  // nor on him: if her glow would land on his box on screen (the kasa, in a
  // close or steep framing), slide her sideways along the view until clear
  if (state.mode === 'explore') {
    _g.copy(pixie.target).project(camera);
    if (_g.z < 1) {
      const [px, py] = toPx(_g), b = heroRect(), m = 30 * Math.max(1, innerHeight) / 720;   // her halo's radius
      if (px > b.x0 - m && px < b.x1 + m && py > b.y0 - m && py < b.y1 + m) {
        let side = px >= (b.x0 + b.x1) / 2 ? 1 : -1;
        if (side > 0 ? b.x1 + 2 * m > innerWidth : b.x0 - 2 * m < 0) side = -side;   // (no room there: the other side)
        const need = side > 0 ? b.x1 + m - px : px - (b.x0 - m);   // px to clear the box
        const dist = pixie.target.distanceTo(camera.position);
        const pxPerM = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * dist);
        _gr.setFromMatrixColumn(camera.matrixWorld, 0);
        pixie.target.addScaledVector(_gr, side * need / pxPerM);
      }
    }
  }
  // first frame, or a jump (skip, ?introt): put her there rather than fly in from far away
  if (!guide.placed || pixie.pos.distanceTo(pixie.target) > 14) { pixie.setTarget(pixie.target, true); guide.placed = true; }
  pixie.update(reduceMotion ? dt * 0.5 : dt);
  // the label rides above her (not while the Read prompt is up: one label at a time)
  if (reachP || onRoad) tip = '';
  // a line that has been up long enough to read is not said again
  if (tip && guide.said.has(tip)) tip = '';
  const s = tip && pixie.screen();
  let at = null;
  if (s) {
    if (tipEl.textContent !== tip) { tipEl.textContent = tip; tipW = tipEl.offsetWidth; tipH = tipEl.offsetHeight; }
    const x = clampX(s.x, tipW), b = heroRect();
    at = placeLabel([[x, s.y - 34 - tipH / 2], [x, s.y + 34 + tipH / 2], [clampX(b.x1 + 14 + tipW / 2, tipW), s.y], [clampX(b.x0 - 14 - tipW / 2, tipW), s.y]], tipW, tipH);
  }
  if (at) {
    tipEl.style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px) translate(-50%, -50%)`;
    tipEl.classList.add('show');
    guide.up += dt; guide.now = tip;
  } else {
    if (guide.up > 3) guide.said.add(guide.now);
    guide.up = 0;
    tipEl.classList.remove('show');
  }
}
// keep a label centred on x fully on screen (the pixie can fly near the edge)
let tipW = 0, tipH = 0;
// what a label may not cover: the name, the controls, the brand line. Read
// when they change size, not every frame.
const noGo = { list: [], read() { noGo.list = ['.brand', '.hud'].map((q) => document.querySelector(q).getBoundingClientRect()).filter((b) => b.width); } };
const noGoWatch = new ResizeObserver(noGo.read);
noGoWatch.observe(document.querySelector('.brand')); noGoWatch.observe(document.querySelector('.hud'));
addEventListener('resize', noGo.read);
const fits = (x0, y0, x1, y1, b, m) => x0 >= 4 && y0 >= 4 && x1 <= innerWidth - 4 && y1 <= innerHeight - 4
  && (x1 < b.x0 - m || x0 > b.x1 + m || y1 < b.y0 - m || y0 > b.y1 + m)
  && noGo.list.every((q) => x1 < q.left - 6 || x0 > q.right + 6 || y1 < q.top - 6 || y0 > q.bottom + 6);
// first of the spots [centre x, centre y] where a w x h label is clear of him
// and of the controls; null if there is none (then it stays unsaid)
const placeLabel = (spots, w, h, m = 6) => spots.find(([x, y]) => fits(x - w / 2, y - h / 2, x + w / 2, y + h / 2, heroRect(), m)) || null;
function clampX(x, w, pad = 10) {
  const h = w / 2 + pad;
  return innerWidth < 2 * h ? innerWidth / 2 : Math.min(innerWidth - h, Math.max(h, x));
}

// the floating prompt: when the knight stands within reach of a stop whose
// card is closed, a letter-spaced "READ" floats beside his head (like the
// "REST" in the reference), on the side away from the middle of the screen
// and clear of the kasa's brim; click it, tap it or press Enter to open the card
const REACH = 3.2;
const reachEl = document.createElement('button');
reachEl.type = 'button'; reachEl.className = 'reach'; reachEl.hidden = true;
reachEl.setAttribute('aria-keyshortcuts', 'Enter');
reachEl.innerHTML = '<span class="row"><span class="verb"></span><kbd class="ring" aria-hidden="true">&crarr;</kbd></span><span class="what"></span>';
reachEl.addEventListener('click', useReach);
document.body.appendChild(reachEl);
let reachP = null, reachSide = 1;
// The Waystone Arch is the way to Runemere: standing in its opening, the
// prompt offers the crossing. It never crosses by itself (Runemere is a
// second full 3D load), only on a tap, a click or Enter.
const CROSS = { id: 'cross', cross: true, title: 'Runemere', landmark: 'the Waystone Arch', verb: 'Cross', note: 'a second valley, a new load' };
function crossWorlds() { location.href = 'runemere/'; }
function useReach() {
  if (!reachP || state.mode !== 'explore') return;
  if (reachP.cross) crossWorlds(); else openPanel(reachP, { returnTo: reachEl });
}
const _rv = new THREE.Vector3();
const toPx = (v) => [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight];
// his box on screen in CSS px: the kasa's brim ring and apex, and his body
// (a 0.32 m cylinder from the feet to the kasa), projected
const heroBox = { x0: 0, y0: 0, x1: 0, y1: 0 }, _hb = new THREE.Vector3();
function heroRect() {
  const g = knight.group.position, kasa = knight.kasa;
  camera.updateMatrixWorld();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (v) => { v.project(camera); const [x, y] = toPx(v); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
  if (kasa) {
    kasa.updateWorldMatrix(true, false);
    for (let a = 0; a < 6.283; a += 0.52) add(kasa.localToWorld(_hb.set(Math.cos(a) * 0.72, 0, Math.sin(a) * 0.72)));
    add(kasa.localToWorld(_hb.set(0, 0.27, 0)));
  }
  const top = kasa ? kasa.getWorldPosition(_hb).y - g.y : 1.9;
  for (let a = 0; a < 6.283; a += 1.05) for (const y of [0, top]) add(_hb.set(g.x + Math.cos(a) * 0.32, g.y + y, g.z + Math.sin(a) * 0.32));
  Object.assign(heroBox, { x0, y0, x1, y1 });
  return heroBox;
}
function updateReach() {
  let p = null;
  if (state.mode === 'explore' && state.openStop === null && world) {
    let best = REACH;
    for (const s of world.stops) {
      const d = Math.hypot(knight.pos.x - s.x, knight.pos.y - s.z);
      if (d < best) { best = d; p = PROJECTS.find((q) => q.node === s.node) || null; }
    }
    if (p && state.pendingStop === p.node) p = null;    // on his way there: the card opens by itself
    // at the arch (within 3 m of its centre: in the opening or just before it)
    if (!p && !knight.moving && Math.hypot(knight.pos.x - WAYSTONE.x, knight.pos.y - WAYSTONE.z) < 3) p = CROSS;
  }
  if (p) {
    _rv.copy(SHARED.uKnightHead.value); _rv.y += 0.05;  // level with his face, under the brim
    _rv.project(camera);
    if (_rv.z > 1) p = null;
  }
  if (onRoad) p = null;
  if (p !== reachP) {
    reachP = p;
    if (p) {
      const verb = p.verb || (p.id === 'about' ? 'Meet' : 'Read');
      reachEl.querySelector('.verb').textContent = verb;
      reachEl.querySelector('.what').textContent = p.note ? `${p.title} · ${p.note}` : p.title;
      reachEl.setAttribute('aria-label', `${verb}: ${p.title} (${p.landmark}${p.note ? ', ' + p.note : ''}). Press Enter.`);
    }
    reachEl.hidden = !p;
  }
  if (!p) return;
  const w = reachEl.offsetWidth, h = reachEl.offsetHeight;
  const [hx, hy] = toPx(_rv);
  // beside his whole box on screen (kasa and body), never on it; the
  // button's padding (30 px a side, a soft fade) may overlap the box edge by 22
  const b = heroRect(), pad = 22;
  const roomR = innerWidth - 8 - (b.x1 - pad), roomL = b.x0 + pad - 8;
  // away from the middle (with a dead band so it doesn't flip back and forth)
  const mid = innerWidth / 2;
  if (hx < mid - 40) reachSide = -1; else if (hx > mid + 40) reachSide = 1;
  // no room on that side: the other one; no room either side (a portrait
  // phone, him a third of the width): above the kasa
  if (reachSide > 0 && roomR < w) reachSide = -1;
  else if (reachSide < 0 && roomL < w) reachSide = 1;
  let x, y, ax;
  if ((reachSide > 0 ? roomR : roomL) >= w) {
    x = reachSide > 0 ? b.x1 - pad : b.x0 + pad; ax = reachSide > 0 ? 0 : -100;
    y = Math.min(innerHeight - 90 - h / 2, Math.max(60 + h / 2, hy));
  } else {
    // (its padding, 16 px, may touch the brim; under his feet if there is no room over it)
    x = clampX(hx, w, 4); ax = -50;
    const spot = placeLabel([[x, b.y0 + 10 - h / 2], [x, b.y1 - 10 + h / 2]], w, h, -12);
    y = spot ? spot[1] : Math.max(60 + h / 2, b.y0 + 4 - h / 2);
  }
  reachEl.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(${ax}%, -50%)`;
}

// ------------------------------------------------------------ boot
async function boot() {
  resize();
  const bar = (p) => { progress = Math.max(progress, p); window.__loadP = progress; barEl.style.width = `${Math.round(progress * 100)}%`; };
  const step = (m) => { window.__loadMsg = m; };
  step('Painting the sky');
  // The loading screen stays up until the whole valley is in: the full models
  // (no stand-ins: js/lite.js), the props and the buildings' textures, all
  // uploaded and compiled, then it fades straight into the finished world
  // (see "the valley opens" below). Its stages follow the work:
  //   Painting the sky     the ground textures and the sky   0    - 0.15
  //   Growing the grass    the terrain, roads, trees         0.15 - 0.35
  //   Waking the knight    the knight, the stone, the arch   0.35 - 0.45
  //   Dressing the valley  props and building textures (files in), then
  //                        the warm-up                       0.45 - 1
  // A slow line gets LOAD_CAP seconds (?loadcap=N), then the valley opens and
  // the rest streams in behind the intro as before (loadTheRest).
  //
  // Fetch order follows the intro (fast-loading, idea 3): what its first shots
  // show (the knight, the stone, the arch, the fort and its door) is fetched
  // at once, side by side with the ground textures below, instead of one after
  // another as each is reached. GLTFLoader then finds them in THREE.Cache. The
  // buildings' photo textures wait until these are in.
  if (!params.has('flat')) {
    const first = ['assets/knight/knight.glb', 'assets/real/boulder_01.glb', liteUrl('assets/waystone/waystone.glb'), liteUrl('assets/real/modular_fort_01.glb'), liteUrl('assets/real/large_castle_door.glb')];
    const fl = new THREE.FileLoader().setResponseType('arraybuffer');
    holdBuildingMats(Promise.all(first.map((u) => new Promise((ok) => fl.load(u, ok, undefined, ok)))));
  }
  if (!params.has('flat')) await loadPremium(renderer, (p) => bar(p * 0.15)).catch((e) => console.warn('textures', e));
  step('Growing the grass');
  world = await buildWorld(scene, loader, CONFIG.quality, (p) => bar(0.15 + p * 0.2));
  addWaystone(scene, loader, world);
  // the rest of the valley starts coming in now, behind the knight
  const rest = loadRest();
  step('Waking the knight');
  knight = await new Knight3D().load(loader);
  bar(0.4);
  scene.add(knight.group, knight.extras);
  if (V2) {   // rain, petals and fireflies become glyphs drawn over the composite
    rawUniforms.uGlyphs.value = 1;
    const fx = [];
    scene.traverse((o) => { if (o.userData.glyphFx) fx.push(o); });
    for (const o of fx) { o.removeFromParent(); o.material.depthTest = false; fxPass.scene.add(o); }
    fxPass.scene.add(bursts.mesh);
    // a warm core on each lantern flame for the bloom to spread
    const flames = [];
    scene.updateMatrixWorld(true);
    // (the flames keep their real, HDR colour through the ASCII pass instead of being printed with glyphs)
    scene.traverse((o) => { if (o.isMesh && o.material === world.env.flameMat) { o.userData.clear = true; flames.push(o.getWorldPosition(new THREE.Vector3())); } });
    if (flames.length) fxPass.scene.add(world.env.halos = lanternHalos(flames, world.env.lamp, { column: !CONFIG.mobile }));
    markLamps();
  }
  // landmarks (the project buildings) get them too; their materials are shared
  // with the other buildings, which then match
  for (const c of world.clickables) heroGlyphs(c, +(params.get('sgl') || CONFIG.look2.glyph.landmark), +(params.get('sgd') || 0.7));
  if (SG.on.value) {   // palette: the cape and cloth trims become the vermilion accent
    const capeMats = new Set();
    for (const g of [knight.group, knight.extras]) g.traverse((m) => { if (m.isMesh) for (const x of [].concat(m.material)) if (/cloth|crimson/i.test(x.name || '')) capeMats.add(x); });
    if (knight.cape) capeMats.add(knight.cape.mesh.material);
    for (const x of capeMats) { x.color.setHex(HEX.vermilion); if (x.emissive) x.emissive.copy(lin('vermilion').multiplyScalar(0.06)); }
  }
  heroGlyphs(knight.group, +(params.get('sgk') || CONFIG.look2.glyph.knight)); heroGlyphs(knight.extras, +(params.get('sgk') || CONFIG.look2.glyph.knight));
  const hero = new THREE.PointLight(mixed('moon', 'bone', 0.35), 12, 8, 1.5);   // a cool key on the hero: warm lanterns against cool shade hero.position.set(0.5, 2.9, 1.6); knight.group.add(hero);
  knight.canStand = canStand;
  dayNight = new DayNight({ scene, renderer, env: world.env, ascii, hero });
  dayNight.mist = mist;
  dayNight.bloom = bloom; dayNight.bloomBase = V2 ? CONFIG.look2.bloom.strength : CONFIG.bloom.strength;
  ascii.mat.uniforms.uFog = SHARED.uFogColor;
  dayNight.weather = world.weather;
  world.weather.onBolt = (d) => sound.thunder(d);
  const wq = { clear: 0.02, drizzle: 0.1, rain: 0.35, storm: 0.85 }[params.get('weather')];
  if (wq !== undefined) { world.weather.fixed = wq; world.weather.rain = wq; }
  // ?time=day|dusk|night|dawn starts at that time, held
  const tq = (params.get('time') || '').toLowerCase();
  const ph = { night: 0.02, dawn: 0.26, day: 0.45, dusk: 0.752 }[tq];
  if (ph !== undefined) { dayNight.p = ph; dayNight.setMode(tq[0].toUpperCase() + tq.slice(1)); }
  else {
    // opens at dusk (twilight just after sunset: afterglow, lamps lit); ?time=local uses the visitor's own clock instead.
    // Held still during the intro, then the cycle carries on from there.
    if (tq === 'local') dayNight.fromClock(); else dayNight.p = 0.752;
    dayNight.setMode('hold');
  }

  // stone with the sword in it
  // the stone: a scanned boulder in the textured world, KayKit otherwise
  const real = world.textured;
  const stoneGltf = await loader.loadAsync(real ? 'assets/real/boulder_01.glb' : 'assets/medieval/rock_single_E.gltf');
  const stone = stoneGltf.scene;
  if (real) { stone.scale.set(1.15, 1.25, 1.15); stone.rotation.y = 0.8; } else stone.scale.set(3.4, 4.2, 3.4);
  stone.position.set(ROCK_POS.x, heightAt(ROCK_POS.x, ROCK_POS.z) - 0.05, ROCK_POS.z);
  if (real) {   // sit the boulder's base on the ground
    const bb = new THREE.Box3().setFromObject(stone);
    stone.position.y += stone.position.y - 0.12 - bb.min.y;
  } else realify(stone, true);
  stone.traverse((m) => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; } });
  scene.add(stone);
  // the sword goes in where the rock's surface is, above STONE_POS
  stone.updateMatrixWorld(true);
  const top = new THREE.Raycaster(new THREE.Vector3(STONE_POS.x, 10, STONE_POS.z), new THREE.Vector3(0, -1, 0)).intersectObject(stone, true)[0];
  STONE_POS.y = (top ? top.point.y : new THREE.Box3().setFromObject(stone).max.y) - 0.05;
  stoneSword = RONIN ? makeKatana() : makeSword();
  stoneSword.rotation.z = Math.PI;                         // blade straight down into the rock
  stoneSword.position.set(STONE_POS.x, STONE_POS.y + 0.32, STONE_POS.z);
  scene.add(stoneSword);
  world.obstacles.push({ x: ROCK_POS.x, z: ROCK_POS.z, r: 0.9 });

  introFx = createIntroFx(scene, SHARED);
  // the hilt's glint blooms: drawn with the glyph effects, after the composite
  if (V2) fxPass.scene.add(introFx.glintMesh);
  pixie = window.__pixie = new Pixie(scene, camera);
  window.__life = createLife({ scene, fx: V2 ? fxPass.scene : scene, camera, knight, world, loader, ascii });   // birds, heron, horse, leaves (js/life.js)
  window.__bursts = bursts;   // for screenshots: window.__bursts.burst(pos)
  headBone = knight.bone('Cabeca');
  worldGlyphs();
  ascii.collect();
  collectColliders();
  collectLit(scene);
  if (params.get('view') === 'wide') { OFF.set(0, 34, 36); setView(true); }
  else if (params.get('view') === 'map') setView(true);
  knight.update(0);
  dayNight.update(0, knight.group.position);
  // return visitors start at the walk (?intro replays it all); reduced motion
  // gets the sky as a still, then a cut; ?skip and ?at go straight to play;
  // ?introt=<s> jumps to that time in the intro (for screenshots; add
  // &introfreeze to hold it there)
  let seen = false;
  try { seen = localStorage.getItem(SEEN_KEY) === '1'; } catch (e) { /* storage blocked */ }
  const linked = PROJECTS.find((p) => p.slug === route.first);   // opened on a card's address: straight to its stop
  if (linked || params.has('skip') || params.has('at')) { startIntro(); skipIntro(false); }
  else if (reduceMotion) { intro.still = true; startIntro(); state.introT = 0; }
  else if (params.has('introt')) {
    startIntro(); state.introT = 0;
    const t0 = Math.min(+params.get('introt') || 0, T.end);
    while (state.mode === 'intro' && state.introT < t0) { const h = Math.min(0.05, t0 - state.introT) || 0.05; updateIntro(h); knight.update(h); }
  } else startIntro(seen && !params.has('intro') ? T.walk : 0);
  if (params.has('at')) {   // start 1.5 m from a stop, stepping back from its landmark (a fixed +1.5,+1.5 put him inside the fort's tower at the pond)
    const i = +params.get('at'), n = NODES[i] || NODES[0], f = SHOTS[i]?.face;
    let dx = 1, dz = 1;
    if (f) { dx = n.x - f[0]; dz = n.z - f[1]; }
    const l = Math.hypot(dx, dz) || 1;
    knight.pos.set(n.x + (dx / l) * 1.5, n.z + (dz / l) * 1.5); knight.update(0);
  }
  if (linked) { standAt(linked.node); openPanel(linked); }
  else followTargets(camPos, camLook);
  if (state.mode === 'intro') introCamera(camPos, camLook);
  camera.position.copy(camPos); camera.lookAt(camLook); camera.updateMatrixWorld();

  // the valley opens when everything is in and warmed up, or at the cap
  step('Dressing the valley');
  bar(0.45);
  files.tick = () => { const n = files.started - rest.base, k = files.ended - rest.base; if (n > 0) bar(0.45 + 0.45 * Math.min(1, k / n)); };
  files.tick();
  const why = await Promise.race([rest.then(() => 'ready'), new Promise((r) => setTimeout(() => r('cap'), Math.max(0, LOAD_CAP - performance.now())))]);
  files.tick = null;
  if (why === 'ready') {
    placeRest();
    await warmUpValley((p) => bar(0.9 + 0.1 * p), Math.max(LOAD_CAP, performance.now() + 60000));   // (late in the cap still gets its warm-up, paced: else the first frames compile it all at once, behind the loader)
  } else {
    // at the cap, warm what is already placed (paced, under the loader) so the
    // reveal is not one long compile; the rest streams in behind the intro
    console.info('[valley] opening at the load cap; the rest streams in behind the intro');
    await warmUpValley((p) => bar(0.9 + 0.1 * p), performance.now() + 20000);
  }
  window.__valleyReady = { why, at: Math.round(performance.now()) };
  // the world draws its first frames under the loader; once they come steadily the loader
  // lifts and fades over them as the camera glides in (js/reveal.js)
  reveal.arm(loaderEl);
  setTimeout(() => loaderEl.remove(), 30000);   // (only if the world never draws)
  window.__worldReady = true;
  last = performance.now();
  requestAnimationFrame(frame);
  if (why === 'ready') window.__allLoaded = true;
  else reveal.finished.then(() => loadTheRest(rest));   // (the rest streams in once the cross-fade is over, not during it)
}

// how long the loading screen may wait for the whole valley (from the page's start)
const LOAD_CAP = +(params.get('loadcap') || 45) * 1000;

// The scanned props and the buildings' photo textures (about 18 MB) and the
// stand-ins' full textures (none, unless ?lite=1: js/lite.js). Started as soon
// as the valley's bones are in; the loading screen waits for it.
function loadRest() {
  const base = files.started;
  const p = (async () => {
    const props = world.more ? world.more().then(() => { worldGlyphs(); ascii.collect(); }) : null;
    const full = Promise.all([props && props.then(() => upgradePieces(loader)), props && props.then(() => Promise.all((world.upgrades || []).map((f) => f())))]);
    await Promise.all([props, buildingMatsReady, full]);
  })().catch((e) => console.warn('extras', e));
  p.base = base;
  return p;
}
// once it is in: glyphs, masks, colliders and lights take the new things in
function placeRest() {
  worldGlyphs();
  ascii.collect();
  collectColliders();
  collectLit(scene);
  if (dayNight.env !== undefined) dayNight.update(0, knight.group.position);
}

// Warm up behind the loading screen (js/warmup.js: textures uploaded, shaders
// compiled and linked, the scene drawn a part at a time with nothing culled),
// then one ordinary frame from the opening shot.
async function warmUpValley(report, deadline = LOAD_CAP) {
  const w = await warmUp({ renderer, scene, camera, ascii, extra: V2 ? [fxPass.scene] : [], target: composer.renderTarget2, report: (k) => report(0.9 * k), deadline });
  await afterFrame();
  if (performance.now() < deadline) composer.render(0);
  window.__warm = w;
}

// Only on a slow line (the load cap passed before everything was in): the
// cutscene starts with the valley's bones, the scanned props and the
// buildings' textures stream in behind it, and the ASCII masks and camera
// colliders are refreshed when they land.
// The chip shows real progress (files in), then "placing", and steps aside
// after CHIP_MAX s whatever happens: the valley is already walkable, and a
// slow device (software WebGL can take minutes) or a stalled file must not
// leave it up for good. The refresh below still runs when the extras land.
const CHIP_MAX = 20;
async function loadTheRest(rest) {
  const chip = Object.assign(document.createElement('p'), { className: 'bgload', textContent: 'Loading the valley' });
  chip.setAttribute('role', 'status');
  const pct = Object.assign(document.createElement('span'), { className: 'pct' });
  pct.setAttribute('aria-hidden', 'true');   // the numbers are for eyes; the status is read once
  chip.append(pct);
  oneLine();
  document.body.appendChild(chip);
  const base = loads.done;
  let shown = 0;
  loads.tick = () => {
    const n = loads.total - base, k = loads.done - base;
    if (n <= 0) return;
    shown = Math.max(shown, Math.min(1, k / n));
    pct.textContent = shown < 1 ? ` ${Math.round(shown * 100)}%` : ' · placing';
  };
  const hide = () => { if (chip.classList.contains('done')) return; chip.classList.add('done'); setTimeout(() => chip.remove(), 1200); };
  const cap = setTimeout(hide, CHIP_MAX * 1000);
  await rest;   // (started in boot: loadRest)
  loads.tick = null;
  clearTimeout(cap);
  placeRest();
  window.__allLoaded = true;
  hide();
}

// ------------------------------------------------------------ loop
let last = 0;
const stats = (window.__stats = { frames: 0, ms: 0 });
window.__travelTo = (slug) => travelTo(PROJECTS.find((p) => p.slug === slug));   // tests
window.__goTo = goTo;   // for tests: walk to a stop, e.g. __goTo(0, 0, 12)
window.__dbg = () => ({ mode: state.mode, yaw: +THREE.MathUtils.radToDeg(cam.yaw).toFixed(1), introT: +state.introT.toFixed(2), x: +knight.pos.x.toFixed(1), z: +knight.pos.y.toFixed(1), path: knight.path.length, arrived: !knight.moving && state.pendingStop === null && state.openStop !== null && Math.hypot(knight.pos.x - NODES[state.openStop].x, knight.pos.y - NODES[state.openStop].z) < 1.2 });
const tmpP = new THREE.Vector3(), tmpL = new THREE.Vector3(), tmpB = new THREE.Vector3();
function frame(now) {
  const f0 = performance.now();
  const raw = (now - last) / 1000; last = now;
  const dt = Math.min(0.1, raw);
  state.t += dt;
  // the intro runs on the wall clock, so slow devices don't get a longer one
  const held0 = FREEZE && state.mode === 'intro';
  if (state.mode === 'intro') updateIntro(held0 ? 0 : Math.min(0.25, raw));
  if (state.mode === 'explore') readKeys();
  knight.update(held0 ? 0 : dt);
  updateIntroTrail(held0 ? 0 : dt);
  if (held0) shake = 0;
  dayNight.update(dt, knight.group.position);
  firstInk();
  SHARED.uKnight.value.copy(knight.group.position);
  headBone.getWorldPosition(SHARED.uKnightHead.value);
  if (reduceMotion) world.update(0, 0); else world.update(dt, state.t);
  introFx.update(dt, state.t, camera);
  bursts.update(reduceMotion ? 1 : dt);
  if (world.env.halos) {
    const H = world.env.halos.userData, next = cam.map && !CONFIG.mobile && nextProject();
    H.tick(state.t, renderer.getPixelRatio(), reduceMotion);
    H.column(next ? _lampAt.set(NODES[next.node].x, heightAt(NODES[next.node].x, NODES[next.node].z), NODES[next.node].z) : null);   // desktop map: a thin rise of glyphs over the next stop
  }
  sound.update(dt, {
    riverDist: Math.max(0, Math.abs(knight.pos.x - riverX(knight.pos.y)) - RIVER_HW),
    night: SHARED.uNight.value, rain: Math.min(1, SHARED.uRain.value * 2.2),
    moving: knight.moving || !!(knight.input.x || knight.input.z), running: knight.speed > 3, onBridge: onBridge(knight.pos.x, knight.pos.y),
  });

  updateFinds(dt);
  // near the Waystone Arch, Runemere's files start coming in at idle priority (js/prefetch.js)
  if (state.mode === 'explore' && Math.hypot(knight.pos.x - WAYSTONE.x, knight.pos.y - WAYSTONE.z) < 5) prefetchRunemere('arch');

  // arrival at a project stop opens its card
  if (state.mode === 'explore' && !knight.moving && state.pendingStop !== null) {
    const s = NODES[state.pendingStop];
    if (Math.hypot(knight.pos.x - s.x, knight.pos.y - s.z) < 1.0) {
      const p = PROJECTS.find((q) => q.node === state.pendingStop);
      cam.manual = false;   // he has arrived: the stop's shot takes over (unless a drag or Q / E still holds the view)
      if (p && state.openStop !== p.node) {
        // he draws and cuts once (js/knight.js drawCut), then the card opens
        const opts = arriveFocus ? { returnTo: arriveReturn } : { focus: false }, open = () => openPanel(p, opts);
        if (V2 && !reduceMotion) knight.drawCut(open, { bursts, fx: fxPass.scene }); else open();
      }
      state.pendingStop = null; arriveFocus = false; toast('');
    }
  }

  // effects
  if (marker.visible) { markerT += dt; marker.scale.setScalar(1 + markerT * 1.5); ringMat.opacity = Math.max(0, 1 - markerT * 1.4); if (markerT > 0.8) marker.visible = false; }
  if (burst.visible) { burst.scale.multiplyScalar(1 + dt * 3.5); burstMat.opacity = 0.35 * Math.max(0, 1 - burst.scale.x / 2.6); if (burst.scale.x > 2.6) burst.visible = false; }
  burstLight.intensity *= Math.pow(0.04, dt);

  // camera
  if (state.mode === 'intro') {
    introCamera(tmpP, tmpL);
    camLook.copy(tmpL); camPos.copy(tmpP); camRig.on = false;
    camera.position.copy(camPos);
    if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake = Math.max(0, shake - dt * 0.9); }
    camera.lookAt(camLook);
  } else exploreCamera(dt);
  updateGuide(dt);
  updateReach();
  if (state.mode === 'intro') {   // intro shots set their own lens and roll
    const fov = intro.fov + punchNow(dt);   // (a slash punches the intro's lens too)
    if (Math.abs(camera.fov - fov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); }
    if (intro.roll) camera.rotateZ(intro.roll);
  }
  if (DEBUG_CAM) { camera.position.set(DEBUG_CAM[0], DEBUG_CAM[1], DEBUG_CAM[2]); camera.lookAt(DEBUG_CAM[3], DEBUG_CAM[4], DEBUG_CAM[5]); }

  grade.uniforms.uTime.value = now * 0.001;
  updateShafts();
  slowShadows();
  reveal.before();
  composer.render(dt);
  reveal.after();
  stats.frames++; stats.ms += performance.now() - f0;
  if (stats.frames === 3) firstPicOut();
  adaptQuality(raw);
  requestAnimationFrame(frame);
}

// sun shafts: aim at the sun on screen, fade when it is behind the camera,
// far off screen, low under the horizon, or behind rain clouds
// ?cam=x,y,z,lookX,lookY,lookZ pins the camera (for screenshots)
const DEBUG_CAM = params.has('cam') ? params.get('cam').split(',').map(Number) : null;
const _sunV = new THREE.Vector3();
const SHAFT_LO = mixed('amber', 'bone', 0.4), SHAFT_HI = mixed('bone', 'gold', 0.1).multiplyScalar(1.1);
function updateShafts() {
  const u = shafts.uniforms;
  if (!dayNight || params.has('flat') || !dayNight.sunMesh.visible) { u.uStrength.value = 0; return; }
  _sunV.copy(dayNight.sunMesh.position);
  const el = (_sunV.y - camera.position.y) / 330;
  _sunV.project(camera);
  if (_sunV.z > 1) { u.uStrength.value = 0; return; }
  const sx = _sunV.x * 0.5 + 0.5, sy = _sunV.y * 0.5 + 0.5;
  const off = Math.max(0, Math.abs(sx - 0.5) - 0.5, Math.abs(sy - 0.5) - 0.5);
  u.uSun.value.set(sx, sy);
  u.uAspect.value = innerWidth / innerHeight;
  const low = THREE.MathUtils.smoothstep(el, -0.03, 0.08) * (1 - 0.45 * THREE.MathUtils.smoothstep(el, 0.3, 0.7));
  const rain = world?.weather ? world.weather.rain : 0;
  u.uStrength.value = 1.1 * low * (1 - THREE.MathUtils.smoothstep(off, 0, 0.7)) * (1 - THREE.MathUtils.smoothstep(rain, 0.05, 0.5));
  u.uTint.value.copy(SHAFT_LO).lerp(SHAFT_HI, Math.min(1, el * 3));   // amber when low, bone when high
}

// step quality down while frames are slow (4 s windows over 32 ms), cheapest
// losses first: 1 the screen-space extras (AO, sun shafts) go and the bloom
// drops to half resolution; 2 half the grass and frozen shadows (and no
// grade); 3 no MSAA on the colour pass; 4, last, a lower pixel ratio, never
// under 1 on phones, where a glyph is only about 7 CSS px. Steps that would
// change nothing (phones have no AO or MSAA) are passed over. ?hq: no drops.
let qLevel = 0, qTime = 0, qFrames = 0;
// Slow shadows (quality step 2): the shadow map is redrawn every 8th frame, and
// at once when the key light has moved. A frozen map went stale as soon as he
// walked on (the key light follows him), leaving the whole ground in shadow:
// black at noon under a white haze.
const shadowSlow = { on: false, n: 0, at: new THREE.Vector3(1e9, 0, 0) };
function slowShadows() {
  if (!shadowSlow.on) return;
  const key = dayNight?.env?.key;
  const moved = key ? key.position.distanceToSquared(shadowSlow.at) > 0.25 : false;
  if (++shadowSlow.n % 8 === 0 || moved) { renderer.shadowMap.needsUpdate = true; if (key) shadowSlow.at.copy(key.position); }
}
const Q_STEPS = [
  () => { const was = ao.enabled || shafts.enabled || !bloom.lowRes; ao.enabled = false; shafts.enabled = false; bloom.lowRes = true; if (was) resize(); return was; },
  () => {
    for (const g of [world.env.grass, world.env.grass?.userData.forks]) if (g) g.geometry.instanceCount = Math.floor(g.geometry.instanceCount / 2);
    shadowSlow.on = true; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;   // (updated in slowShadows())
    grade.enabled = false;
    return true;
  },
  () => { const rt = ascii.colorRT; if (!rt.samples) return false; rt.samples = 0; rt.dispose(); return true; },   // re-made on its next use
  () => {
    const pr = renderer.getPixelRatio(), to = CONFIG.mobile ? Math.max(1, pr * 0.7) : Math.max(0.6, pr * 0.7);
    if (to >= pr) return false;
    renderer.setPixelRatio(to); composer.setPixelRatio(to); resize(); return true;   // (the composer keeps its own copy of the ratio)
  },
];
window.__qstep = (i) => Q_STEPS[i]();   // for tests: force one quality step
window.__dbgR = { renderer, ascii, composer, THREE, get world() { return world; }, get mist() { return mist; }, get dayNight() { return dayNight; }, get bloom() { return bloom; }, get grade() { return grade; } };   // for tests
function adaptQuality(raw) {
  if (state.mode !== 'explore' || qLevel >= Q_STEPS.length || params.has('hq')) return;
  qTime += raw; qFrames++;
  if (qTime < 4) return;
  const avg = qTime / qFrames; qTime = 0; qFrames = 0;
  if (avg < 0.032) return;
  const skip = (params.get('qskip') || '').split(',');   // for tests: ?qskip=1,2 passes over those steps
  while (qLevel < Q_STEPS.length && (skip.includes(String(qLevel)) ? (qLevel++, true) : !Q_STEPS[qLevel++]()));
}

boot().catch((err) => {
  console.error(err);
  fail("The 3D world couldn't load (" + err.message + "), so here is the plain version of the portfolio.");
});

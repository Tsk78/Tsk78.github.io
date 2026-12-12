import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { ShaftsShader, loadPremium, realify, collectLit, GradeShader, SceneAOPass } from './premium.js';
import { CONFIG } from './config.js';
import { AsciiPass } from './ascii.js';
import { buildWorld, NODES, nearestOnGraph, routeOnGraph, riverX, RIVER_HW, heightAt, SHARED, onBridge, addRipple, inWater, POND, CLIFF } from './world.js';
import { Knight3D, walkHeight, makeSword } from './knight.js';
import { Ambience } from './audio.js';
import { PROJECTS } from './projects.js';
import { DayNight } from './daynight.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('gl');
const loaderEl = document.getElementById('loader');
const barEl = document.getElementById('loader-bar');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

THREE.Cache.enabled = true;       // the KayKit models share one texture: fetch it once

// ------------------------------------------------------------ renderer
function fail(note) {
  if (window.showSimple) window.showSimple(note, { final: true });
  document.body.classList.remove('intro');
}
// without WebGL the plain portfolio is already showing: stop here quietly
if (window.__noWebGL) await new Promise(() => {});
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
const cam = { yaw: 0, map: false, dragYaw: 0 };   // see followTargets
const fovFor = () => (cam.map ? (innerWidth < innerHeight ? 44 : CONFIG.camera.fov) : (innerWidth < innerHeight ? 62 : CONFIG.camera.chaseFov));

const composer = new EffectComposer(renderer);
const ascii = new AsciiPass(scene, camera, { cell: CONFIG.cell, samples: CONFIG.mobile ? 0 : 4 });
ascii.ascii = !params.has('raw');
if (params.has('dither')) ascii.mat.uniforms.uAll.value = +params.get('dither');
if (params.has('dcell')) ascii.mat.uniforms.uAllCell.value = +params.get('dcell');   // 0 = old look (raw pixels outside the ASCII surfaces)
composer.addPass(ascii);
// contact shadows in every corner (off with ?flat and on slow devices)
const ao = new SceneAOPass(scene, camera, innerWidth, innerHeight);
ao.updateGtaoMaterial({ radius: 1.1, distanceExponent: 1.5, thickness: 1.2, scale: 1.5, samples: CONFIG.mobile ? 8 : 12 });
ao.blendIntensity = 0.95;
ao.enabled = !params.has('flat') && !CONFIG.mobile;
composer.addPass(ao);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), CONFIG.bloom.strength, CONFIG.bloom.radius, CONFIG.bloom.threshold);
composer.addPass(bloom);
const shafts = new ShaderPass(ShaftsShader);
composer.addPass(shafts);
composer.addPass(new OutputPass());
const grade = new ShaderPass(GradeShader);
composer.addPass(grade);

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
manager.onProgress = (_, done, total) => { progress = Math.max(progress, done / total); barEl.style.width = `${Math.round(progress * 100)}%`; };
const loader = new GLTFLoader(manager);

let world, knight, dayNight;
const state = { mode: 'loading', t: 0, introT: 0, pendingStop: null, openStop: null };

// ------------------------------------------------------------ effects (raw)
const fx = new THREE.Group(); scene.add(fx);
const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd38a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const marker = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.48, 32), ringMat);
marker.rotation.x = -Math.PI / 2; marker.userData.raw = true; marker.visible = false; fx.add(marker);
let markerT = 0;

const burstMat = new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const burst = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.0, 64), burstMat);
burst.rotation.x = -Math.PI / 2; burst.userData.raw = true; burst.visible = false; fx.add(burst);
const burstLight = new THREE.PointLight(0xffe2a0, 0, 14, 1.5); fx.add(burstLight);

// slash trail: a ribbon between hand and sword tip, recent frames fading
const TRAIL = 16;
const trailGeo = new THREE.BufferGeometry();
trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 3), 3));
trailGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 3), 3));
const ti = []; for (let i = 0; i < TRAIL - 1; i++) { const a = i * 2; ti.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
trailGeo.setIndex(ti);
const trail = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
trail.userData.raw = true; trail.frustumCulled = false; trail.visible = false; fx.add(trail);
const trailPts = [];
function updateTrail(active) {
  if (active) {
    const tip = knight.swordTip(new THREE.Vector3());
    const hilt = knight.handSword.getWorldPosition(new THREE.Vector3());
    trailPts.unshift([hilt.lerp(tip, 0.84), tip]);
  } else if (trailPts.length) trailPts.pop();
  if (trailPts.length > TRAIL) trailPts.length = TRAIL;
  trail.visible = trailPts.length > 1;
  const p = trailGeo.attributes.position.array, c = trailGeo.attributes.color.array;
  for (let i = 0; i < TRAIL; i++) {
    const s = trailPts[Math.min(i, trailPts.length - 1)] || [new THREE.Vector3(), new THREE.Vector3()];
    const f = Math.max(0, 1 - i / TRAIL);
    p.set([s[0].x, s[0].y, s[0].z, s[1].x, s[1].y, s[1].z], i * 6);
    c.set([0.05 * f, 0.03 * f, 0.02 * f, 0.7 * f * f, 0.55 * f * f, 0.45 * f * f], i * 6);
  }
  trailGeo.attributes.position.needsUpdate = true; trailGeo.attributes.color.needsUpdate = true;
}

// sword in the stone
let stoneSword = null;
const STONE_POS = new THREE.Vector3(NODES[0].x, 0, NODES[0].z - 0.95);

// ------------------------------------------------------------ camera
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
const OFF = new THREE.Vector3(...CONFIG.camera.offset);
// Two cameras. The chase camera (default) sits low behind the knight, at eye
// level, and swings round to follow where it walks; drag (or Q / E) orbits it.
// The map camera (V, or ?view=map / wide) is the old high three-quarter view.
const fwdOf = (yaw, out = new THREE.Vector3()) => out.set(Math.sin(yaw), 0, -Math.cos(yaw));
const angleTo = (from, to) => { let d = to - from; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2; return d; };
const tmpF = new THREE.Vector3();
function updateCamYaw(dt) {
  if (!knight) return;
  const k = knight.group.position;
  let target = null, rate = 0;
  const b = state.openStop !== null && world.buildingAt[state.openStop];
  const dp = Math.hypot(k.x - POND.x, k.z - POND.z);
  if (b && Math.hypot(b.x - k.x, b.z - k.z) < 10) { target = Math.atan2(b.x - k.x, -(b.z - k.z)); rate = 1.6; }      // face the open stop's building
  else if (dp < 9) { target = Math.atan2(CLIFF.x - k.x, -(CLIFF.z - k.z)); rate = 1.2 * (1 - dp / 9); }             // look up at the waterfall
  else if (knight.moving && !steering) { target = Math.PI - knight.group.rotation.y; rate = 1.4; }                     // swing in behind the walk
  if (target !== null && cam.dragYaw <= 0) cam.yaw += angleTo(cam.yaw, target) * Math.min(1, dt * rate);
  cam.dragYaw = Math.max(0, cam.dragYaw - dt);
  if (held.has('q')) cam.yaw -= dt * 1.8;
  if (held.has('e')) cam.yaw += dt * 1.8;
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
  const f = fwdOf(cam.yaw, tmpF);
  const portrait = innerWidth < innerHeight;
  const dist = portrait ? 7.4 : 6.2, up = portrait ? 2.9 : 2.4;
  outLook.set(k.x, k.y + 1.45, k.z).addScaledVector(f, 2.4);
  // pull in rather than end up inside a building or under a hill
  let d = dist;
  for (; d > 2.2; d -= 0.4) {
    const x = k.x - f.x * d, z = k.z - f.z * d;
    if (!world.obstacles.some((o) => o.r > 1.5 && (x - o.x) ** 2 + (z - o.z) ** 2 < (o.r + 0.4) ** 2)) break;
  }
  outPos.set(k.x - f.x * d, k.y + up * (0.7 + 0.3 * d / dist), k.z - f.z * d);
  outPos.y = Math.max(outPos.y, heightAt(outPos.x, outPos.z) + 0.8);
}
let shake = 0;

// Camera collision: rays from the knight's head to the camera (centre plus the
// four corners of a small box round it, for the near plane) against solid
// scene meshes, and a sweep over the terrain; the camera stops just in front
// of the first thing in the way.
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
}
const camRay = new THREE.Raycaster(), _head = new THREE.Vector3(), _dir = new THREE.Vector3(), _o = new THREE.Vector3();
const _right = new THREE.Vector3(), _up = new THREE.Vector3();
function keepCameraClear(pos) {
  if (!knight || !colliders.length) return;
  const k = knight.group.position;
  _head.set(k.x, k.y + 1.5, k.z);
  _dir.subVectors(pos, _head);
  const len = _dir.length();
  if (len < 0.3) return;
  _dir.divideScalar(len);
  _right.crossVectors(_dir, camera.up).normalize();
  _up.crossVectors(_right, _dir).normalize();
  let best = len;
  const R = 0.28;
  for (let i = 0; i < 5; i++) {
    const sx = i === 0 ? 0 : (i % 2 ? R : -R), sy = i === 0 ? 0 : (i < 3 ? R : -R);
    _o.copy(_head).addScaledVector(_right, sx * 0.5).addScaledVector(_up, sy * 0.5);
    camRay.set(_o, _dir); camRay.near = 0; camRay.far = best;
    const hit = camRay.intersectObjects(colliders, false)[0];
    if (hit) best = Math.min(best, hit.distance);
  }
  // terrain: walk out along the ray and stop where it would go under the ground
  for (let t = 0.5; t < best; t += 0.25) {
    const x = _head.x + _dir.x * t, y = _head.y + _dir.y * t, z = _head.z + _dir.z * t;
    if (y < heightAt(x, z) + 0.35) { best = t; break; }
  }
  if (best < len) pos.copy(_head).addScaledVector(_dir, Math.max(0.45, best - 0.35));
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
  state.pendingStop = stopNode;
  if (!fast) { arriveFocus = false; toast(''); }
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

// picking a stop from the menu, keys or About: run there, then open its card
// on arrival (with focus, since a control asked for it)
const toastEl = document.getElementById('toast');
function toast(text) { toastEl.textContent = text; toastEl.classList.toggle('show', !!text); }
let arriveFocus = false, arriveReturn = null;
function travelTo(p) {
  const a = document.activeElement;
  arriveReturn = menu.contains(a) ? menuBtn : a;
  const N = NODES[p.node];
  if (Math.hypot(knight.pos.x - N.x, knight.pos.y - N.z) < 1.2 && !knight.moving) { closePanel(); openPanel(p, { returnTo: arriveReturn }); return; }
  goTo(0, 0, p.node, true);
  arriveFocus = true;
  toast(`Travelling to ${p.title}…`);
}

// ------------------------------------------------------------ view toggle
const viewBtn = document.getElementById('btn-view');
function setView(map) {
  cam.map = map;
  camera.fov = fovFor();
  camera.updateProjectionMatrix();
  if (viewBtn) { viewBtn.textContent = map ? 'Map' : 'Near'; viewBtn.setAttribute('aria-pressed', String(map)); }
}
if (viewBtn) viewBtn.addEventListener('click', () => setView(!cam.map));

// ------------------------------------------------------------ input
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let down = null;
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, lx: e.clientX }; });
canvas.addEventListener('pointermove', (e) => {
  if (!down || cam.map || state.mode !== 'explore') return;
  if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) { cam.yaw += (e.clientX - down.lx) * 0.006; cam.dragYaw = 2.5; }
  down.lx = e.clientX;
});
canvas.addEventListener('pointercancel', () => { down = null; });
canvas.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;
  if (state.mode === 'intro') { skipIntro(); return; }
  if (state.mode !== 'explore') return;
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hitB = ray.intersectObjects(world.clickables, true)[0];
  if (hitB) { let o = hitB.object; while (o && o.userData.stop === undefined) o = o.parent; if (o) return goTo(0, 0, o.userData.stop); }
  const hit = ray.intersectObject(world.ground, false)[0];
  if (hit) goTo(hit.point.x, hit.point.z);
});
const held = new Set();
const MOVE_KEYS = { w: [0, -1], arrowup: [0, -1], s: [0, 1], arrowdown: [0, 1], a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0] };
const ORBIT_KEYS = new Set(['q', 'e']);
addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input, textarea, select, #simple')) return;
  if (!document.getElementById('simple').hidden) return;
  const onControl = e.target.closest && e.target.closest('button, a, input, .menu');
  if (state.mode === 'intro') { if (e.key !== 'Tab' && e.key !== 'Shift' && (!onControl || e.key === 'Escape')) skipIntro(); return; }
  const k = e.key.toLowerCase();
  if ((MOVE_KEYS[k] || ORBIT_KEYS.has(k)) && !onControl) { held.add(k); e.preventDefault(); return; }
  if (k === 'v' && !onControl) { setView(!cam.map); return; }
  if (e.key === 'Escape') { if (!menu.hidden) { toggleMenu(false); menuBtn.focus(); } else closePanel(true); return; }
  if (onControl) return;
  const p = PROJECTS.find((q) => q.key === e.key);
  if (p && state.mode === 'explore') travelTo(p);
});
addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
addEventListener('blur', () => held.clear());

// where the knight may stand when steered by keys: not in buildings, not in
// the river except on the bridge, not off the edge of the valley
function canStand(x, z) {
  if (Math.abs(x) > 25 || z < -21 || z > 22) return false;
  if (inWater(x, z, 0.15) && !onBridge(x, z)) return false;
  for (const o of world.obstacles) if ((x - o.x) ** 2 + (z - o.z) ** 2 < (o.r + 0.3) ** 2) return false;
  return true;
}
let steering = false;
function readKeys() {
  let x = 0, z = 0;
  for (const k of held) { const v = MOVE_KEYS[k]; if (v) { x += v[0]; z += v[1]; } }
  if (!cam.map) {   // keys move relative to where the chase camera looks
    const c = Math.cos(cam.yaw), s = Math.sin(cam.yaw);
    [x, z] = [x * c - z * s, x * s + z * c];
  }
  knight.input.x = x; knight.input.z = z;
  knight.input.run = held.size > 0 && (window.__shift || false);
  if (x || z) {
    if (!steering) { steering = true; state.pendingStop = null; arriveFocus = false; toast(''); closePanel(); marker.visible = false; }
  } else if (steering) {
    // released next to a building: open its card
    steering = false;
    for (const s of world.stops) if (Math.hypot(knight.pos.x - s.x, knight.pos.y - s.z) < 2.2) {
      const p = PROJECTS.find((q) => q.node === s.node); if (p) openPanel(p, { focus: false });
    }
  }
}
addEventListener('keydown', (e) => { if (e.key === 'Shift') window.__shift = true; });
addEventListener('keyup', (e) => { if (e.key === 'Shift') window.__shift = false; });

// ------------------------------------------------------------ panel + HUD
const panel = document.getElementById('panel');
const pEls = ['p-title', 'p-landmark', 'p-desc', 'p-tags', 'p-link'].reduce((o, id) => (o[id] = document.getElementById(id), o), {});
let panelReturn = null;
function openPanel(p, { focus = true, returnTo = null } = {}) {
  state.openStop = p.node;
  pEls['p-landmark'].textContent = p.landmark;
  pEls['p-title'].textContent = p.title;
  pEls['p-desc'].textContent = p.desc;
  pEls['p-tags'].replaceChildren(...p.tags.map((t) => Object.assign(document.createElement('span'), { textContent: t })));
  pEls['p-link'].href = p.link.url; pEls['p-link'].textContent = p.link.label;
  panel.inert = false; panel.classList.add('open');
  sound.chime();
  // move focus into the card when it was opened from a control (menu, keys),
  // not when the knight simply walked up to a building
  if (focus) {
    const a = document.activeElement;
    if (returnTo) panelReturn = returnTo;
    else if (!panel.contains(a)) panelReturn = menu.contains(a) ? menuBtn : a;
    pEls['p-title'].focus({ preventScroll: true });
  }
}
function closePanel(restore = false) {
  if (!panel.classList.contains('open')) return;
  const hadFocus = panel.contains(document.activeElement);
  state.openStop = null; panel.classList.remove('open'); panel.inert = true;
  if (hadFocus && document.activeElement && document.activeElement.blur) document.activeElement.blur();
  if ((restore || hadFocus) && panelReturn && panelReturn !== document.body && document.contains(panelReturn)) panelReturn.focus({ preventScroll: true });
  panelReturn = null;
}
document.getElementById('p-close').addEventListener('click', () => closePanel(true));

const menu = document.getElementById('menu');
const menuBtn = document.getElementById('btn-projects');
menu.replaceChildren(...PROJECTS.map((p) => {
  const b = document.createElement('button');
  b.type = 'button'; b.innerHTML = `<span class="k">${p.key}</span>${p.title}<small>${p.landmark}</small>`;
  b.addEventListener('click', () => { toggleMenu(false); if (state.mode !== 'explore') skipIntro(); travelTo(p); });
  return b;
}));
function toggleMenu(on = menu.hidden) {
  menu.hidden = !on; menuBtn.setAttribute('aria-expanded', String(on));
  if (on) menu.querySelector('button')?.focus();
}
menuBtn.addEventListener('click', () => toggleMenu());
addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && e.target !== menuBtn) toggleMenu(false); });
document.getElementById('btn-about').addEventListener('click', () => { if (state.mode !== 'explore') skipIntro(); travelTo(PROJECTS[0]); });
const timeBtn = document.getElementById('btn-time');
const TIME_MODES = ['auto', 'Day', 'Dusk', 'Night', 'Dawn'];
function setTimeLabel() {
  if (!dayNight) return;
  timeBtn.textContent = dayNight.mode === 'auto' ? `${dayNight.label}` : dayNight.mode;
  timeBtn.title = dayNight.mode === 'auto' ? 'Time: following the day/night cycle (click to choose)' : 'Time: fixed (click to change)';
  timeBtn.setAttribute('aria-label', `Time of day: ${timeBtn.textContent}${dayNight.mode === 'auto' ? ', cycling' : ''}`);
}
timeBtn.addEventListener('click', () => {
  const i = TIME_MODES.indexOf(dayNight.mode);
  dayNight.setMode(TIME_MODES[(i + 1) % TIME_MODES.length]);
  timeBtn.classList.toggle('fixed', dayNight.mode !== 'auto');
  setTimeLabel();
});
setInterval(setTimeLabel, 1000);
const sound = new Ambience();
const soundBtn = document.getElementById('btn-sound');
function showSound() { soundBtn.setAttribute('aria-pressed', String(sound.wanted)); soundBtn.innerHTML = sound.wanted ? '&#9834; On' : '&#9834; Off'; }
soundBtn.addEventListener('click', () => { sound.setOn(!sound.wanted); showSound(); });
// a saved "on" can only start after the visitor's first click or key
if (sound.wanted) {
  const resume = () => { sound.setOn(true); removeEventListener('pointerdown', resume); removeEventListener('keydown', resume); };
  addEventListener('pointerdown', resume); addEventListener('keydown', resume);
}
showSound();
const themeBtn = document.getElementById('btn-theme');
function setTheme(mono) {
  ascii.mat.uniforms.uMono.value = mono ? 1 : 0;
  themeBtn.textContent = mono ? 'Amber' : 'Colour';
  themeBtn.setAttribute('aria-pressed', String(mono));
  try { localStorage.setItem('tsk78-theme', mono ? 'amber' : 'colour'); } catch (e) { /* storage blocked */ }
}
themeBtn.addEventListener('click', () => setTheme(!ascii.mat.uniforms.uMono.value));
try { setTheme(localStorage.getItem('tsk78-theme') === 'amber'); } catch (e) { setTheme(false); }


// ------------------------------------------------------------ intro
// the sword in the stone: grip -> wrench free -> raise -> spin -> point -> sheathe,
// then the camera pulls out to the follow view
const INTRO = { pull: 1.0, draw: 2.15, raise: 2.4, spin: 3.9, point: 5.0, sheath: 6.7, out: 7.2, end: 8.9 };
let introStep = 0;
function startIntro() {
  state.mode = 'intro'; state.introT = 0; introStep = 0;
  knight.locked = true;
  knight.yaw = Math.PI;               // face the stone (north)
  knight.backSword.visible = false; knight.handSword.visible = false;
  knight.fadeTo('idle', 0);
  document.body.classList.add('intro');
}
function swordToHand() {
  stoneSword.visible = false; knight.handSword.visible = true;
  burst.visible = true; burst.position.set(STONE_POS.x, STONE_POS.y + 0.6, STONE_POS.z); burst.scale.setScalar(0.2);
  burstLight.position.copy(burst.position).y += 0.8; burstLight.intensity = 30; shake = 0.25;
}
function swordToBack() { knight.handSword.visible = false; knight.backSword.visible = true; }
function finishIntro() {
  try { localStorage.setItem('tsk78-intro-seen', '1'); } catch (e) { /* storage blocked */ }
  state.mode = 'explore'; knight.locked = false;
  stoneSword.visible = false; knight.handSword.visible = false; knight.backSword.visible = true;
  knight.spin = 0;
  knight.fadeTo('idle', 0.4);
  document.body.classList.remove('intro'); document.body.classList.add('ready');
}
function skipIntro() {
  if (state.mode !== 'intro') return;
  if (state.introT < INTRO.out) { state.introT = INTRO.out; introStep = 99; swordToBack(); stoneSword.visible = false; knight.spin = 0; knight.fadeTo('idle', 0.2); }
}
function updateIntro(dt) {
  const t = (state.introT += dt);
  // grip and strain at the hilt -> wrench it free -> raise it -> spin ->
  // point it forward -> sheathe on the back
  if (introStep === 0 && t >= INTRO.pull) { introStep = 1; knight.fadeTo('strain', 0.3, { timeScale: 0.8 }); }
  if (introStep === 1 && t >= INTRO.draw) { introStep = 2; swordToHand(); knight.windGust(1); }
  if (introStep === 2 && t >= INTRO.raise) { introStep = 3; knight.fadeTo('raise', 0.25, { timeScale: 0.7 }); }
  if (introStep === 3 && t >= INTRO.spin) { introStep = 4; knight.fadeTo('jump', 0.2, { once: true, timeScale: 0.9 }); knight.windGust(0.7); }
  if (introStep === 4 && t >= INTRO.point) { introStep = 5; knight.fadeTo('point', 0.3, { once: true, timeScale: 1.2 }); }
  if (introStep === 5 && t >= INTRO.sheath) { introStep = 6; swordToBack(); knight.fadeTo('idle', 0.4); }
  if (t >= INTRO.spin && t < INTRO.spin + 0.9) knight.spin = Math.PI * 2 * THREE.MathUtils.smootherstep(t, INTRO.spin, INTRO.spin + 0.9);
  else if (t >= INTRO.spin + 0.9) knight.spin = 0;
  updateTrail(t > INTRO.spin && t < INTRO.spin + 0.95);
  if (t >= INTRO.end) finishIntro();
}

function introCamera(outPos, outLook) {
  const t = state.introT, k = knight.group.position;
  const a = 0.9 + t * 0.06;                                   // slow orbit
  const close = new THREE.Vector3(k.x + Math.sin(a) * 7.0, k.y + 5.0, k.z + Math.cos(a) * 7.0 - 0.6);
  const lookClose = new THREE.Vector3(k.x, k.y + 0.9, k.z - 0.6);
  const f = new THREE.Vector3(), fl = new THREE.Vector3();
  followTargets(f, fl);
  const u = THREE.MathUtils.smoothstep(t, INTRO.out, INTRO.end);
  outPos.copy(close).lerp(f, u); outLook.copy(lookClose).lerp(fl, u);
}

// ------------------------------------------------------------ boot
async function boot() {
  resize();
  const bar = (p) => { progress = Math.max(progress, p); barEl.style.width = `${Math.round(progress * 100)}%`; };
  if (!params.has('flat')) await loadPremium(renderer, (p) => bar(p * 0.25)).catch((e) => console.warn('textures', e));
  world = await buildWorld(scene, loader, CONFIG.quality, (p) => bar(0.25 + p * 0.55));
  knight = await new Knight3D().load(loader);
  scene.add(knight.group, knight.extras);
  const hero = new THREE.PointLight(0xc8d6ff, 12, 8, 1.5); hero.position.set(0.5, 2.9, 1.6); knight.group.add(hero);
  knight.canStand = canStand;
  dayNight = new DayNight({ scene, renderer, env: world.env, ascii, hero });
  dayNight.bloom = bloom; dayNight.bloomBase = CONFIG.bloom.strength;
  ascii.mat.uniforms.uFog = SHARED.uFogColor;
  dayNight.weather = world.weather;
  world.weather.onBolt = (d) => sound.thunder(d);
  const wq = { clear: 0.02, drizzle: 0.1, rain: 0.35, storm: 0.85 }[params.get('weather')];
  if (wq !== undefined) { world.weather.fixed = wq; world.weather.rain = wq; }
  timeBtn.hidden = false;
  // ?time=day|dusk|night|dawn starts at that time, held
  const tq = (params.get('time') || '').toLowerCase();
  const ph = { night: 0.02, dawn: 0.26, day: 0.45, dusk: 0.74 }[tq];
  if (ph !== undefined) { dayNight.p = ph; dayNight.setMode(tq[0].toUpperCase() + tq.slice(1)); timeBtn.classList.add('fixed'); }
  setTimeLabel();

  // stone with the sword in it
  // the stone: a scanned boulder in the textured world, KayKit otherwise
  const real = world.textured;
  const stoneGltf = await loader.loadAsync(real ? 'assets/real/boulder_01.glb' : 'assets/medieval/rock_single_E.gltf');
  const stone = stoneGltf.scene;
  if (real) { stone.scale.set(1.15, 1.25, 1.15); stone.rotation.y = 0.8; } else stone.scale.set(3.4, 4.2, 3.4);
  stone.position.set(STONE_POS.x, heightAt(STONE_POS.x, STONE_POS.z) - 0.05, STONE_POS.z);
  if (real) {   // sit the boulder's base on the ground
    const bb = new THREE.Box3().setFromObject(stone);
    stone.position.y += stone.position.y - 0.12 - bb.min.y;
  } else realify(stone, true);
  stone.traverse((m) => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; } });
  scene.add(stone);
  STONE_POS.y = real ? new THREE.Box3().setFromObject(stone).max.y - 0.12 : stone.position.y + 0.65;
  stoneSword = makeSword();
  stoneSword.rotation.z = Math.PI;                         // blade straight down into the rock
  stoneSword.position.set(STONE_POS.x, STONE_POS.y + 0.42, STONE_POS.z);
  scene.add(stoneSword);
  world.obstacles.push({ x: STONE_POS.x, z: STONE_POS.z, r: 0.9 });

  ascii.collect();
  collectColliders();
  collectLit(scene);
  if (params.has('at')) { const n = NODES[+params.get('at')] || NODES[0]; knight.pos.set(n.x + 1.5, n.z + 1.5); }
  if (params.get('view') === 'wide') { OFF.set(0, 34, 36); setView(true); }
  else if (params.get('view') === 'map') setView(true);
  knight.update(0);
  // the intro plays once per visitor (?intro replays it); never with reduced motion
  let seen = false;
  try { seen = localStorage.getItem('tsk78-intro-seen') === '1'; } catch (e) { /* storage blocked */ }
  if (reduceMotion || params.has('skip') || (seen && !params.has('intro'))) { startIntro(); finishIntro(); }
  else startIntro();
  if (reduceMotion && ph === undefined) dayNight.setMode(dayNight.label);   // hold the current time of day
  followTargets(camPos, camLook);
  if (state.mode === 'intro') introCamera(camPos, camLook);
  loaderEl.classList.add('done');
  setTimeout(() => loaderEl.remove(), 900);
  window.__worldReady = true;
  renderer.compile(scene, camera);
  last = performance.now();
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------ loop
let last = 0;
const stats = (window.__stats = { frames: 0, ms: 0 });
window.__dbg = () => ({ x: +knight.pos.x.toFixed(1), z: +knight.pos.y.toFixed(1), path: knight.path.length, arrived: !knight.moving && state.pendingStop === null && state.openStop !== null && Math.hypot(knight.pos.x - NODES[state.openStop].x, knight.pos.y - NODES[state.openStop].z) < 1.2 });
const tmpP = new THREE.Vector3(), tmpL = new THREE.Vector3();
function frame(now) {
  const f0 = performance.now();
  const raw = (now - last) / 1000; last = now;
  const dt = Math.min(0.1, raw);
  state.t += dt;
  // the intro runs on the wall clock, so slow devices don't get a longer one
  if (state.mode === 'intro') updateIntro(Math.min(0.25, raw));
  else updateTrail(false);
  if (state.mode === 'explore') readKeys();
  knight.update(dt);
  dayNight.update(dt, knight.group.position);
  SHARED.uKnight.value.copy(knight.group.position);
  if (reduceMotion) world.update(0, 0); else world.update(dt, state.t);
  sound.update(dt, {
    riverDist: Math.max(0, Math.abs(knight.pos.x - riverX(knight.pos.y)) - RIVER_HW),
    night: SHARED.uNight.value, rain: Math.min(1, SHARED.uRain.value * 2.2),
    moving: knight.moving || !!(knight.input.x || knight.input.z), running: knight.speed > 3, onBridge: onBridge(knight.pos.x, knight.pos.y),
  });

  // arrival at a project stop opens its card
  if (state.mode === 'explore' && !knight.moving && state.pendingStop !== null) {
    const s = NODES[state.pendingStop];
    if (Math.hypot(knight.pos.x - s.x, knight.pos.y - s.z) < 1.0) {
      const p = PROJECTS.find((q) => q.node === state.pendingStop);
      if (p && state.openStop !== p.node) openPanel(p, arriveFocus ? { returnTo: arriveReturn } : { focus: false });
      state.pendingStop = null; arriveFocus = false; toast('');
    }
  }

  // effects
  if (marker.visible) { markerT += dt; marker.scale.setScalar(1 + markerT * 1.5); ringMat.opacity = Math.max(0, 1 - markerT * 1.4); if (markerT > 0.8) marker.visible = false; }
  if (burst.visible) { burst.scale.multiplyScalar(1 + dt * 3.5); burstMat.opacity = 0.35 * Math.max(0, 1 - burst.scale.x / 2.6); if (burst.scale.x > 2.6) burst.visible = false; }
  burstLight.intensity *= Math.pow(0.04, dt);

  // camera
  if (state.mode !== 'intro') updateCamYaw(dt);
  if (state.mode === 'intro') introCamera(tmpP, tmpL); else followTargets(tmpP, tmpL);
  const k = state.mode === 'intro' ? 1 : Math.min(1, dt * 3.2);
  camPos.lerp(tmpP, k); camLook.lerp(tmpL, k);
  if (state.mode !== 'intro') keepCameraClear(camPos);
  camera.position.copy(camPos);
  if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake = Math.max(0, shake - dt * 0.9); }
  camera.lookAt(camLook);
  if (DEBUG_CAM) { camera.position.set(DEBUG_CAM[0], DEBUG_CAM[1], DEBUG_CAM[2]); camera.lookAt(DEBUG_CAM[3], DEBUG_CAM[4], DEBUG_CAM[5]); }

  grade.uniforms.uTime.value = now * 0.001;
  updateShafts();
  composer.render(dt);
  stats.frames++; stats.ms += performance.now() - f0;
  adaptQuality(raw);
  requestAnimationFrame(frame);
}

// step quality down when frames are slow: first resolution and glow, then
// sun shafts: aim at the sun on screen, fade when it is behind the camera,
// far off screen, low under the horizon, or behind rain clouds
// ?cam=x,y,z,lookX,lookY,lookZ pins the camera (for screenshots)
const DEBUG_CAM = params.has('cam') ? params.get('cam').split(',').map(Number) : null;
const _sunV = new THREE.Vector3();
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
  u.uTint.value.setRGB(1.0, 0.72 + 0.2 * Math.min(1, el * 3), 0.45 + 0.35 * Math.min(1, el * 3));
}

// half the grass and frozen shadows
let qLevel = 0, qTime = 0, qFrames = 0;
function adaptQuality(raw) {
  if (state.mode !== 'explore' || qLevel >= 2 || params.has('hq')) return;
  qTime += raw; qFrames++;
  if (qTime < 4) return;
  const avg = qTime / qFrames; qTime = 0; qFrames = 0;
  if (avg < 0.032) return;
  qLevel++;
  if (qLevel === 1) {
    renderer.setPixelRatio(Math.max(0.6, renderer.getPixelRatio() * 0.7));
    bloom.enabled = false;
    ao.enabled = false;
    resize();
  } else {
    if (world.env.grass) world.env.grass.geometry.instanceCount = Math.floor(world.env.grass.geometry.instanceCount / 2);
    renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
    grade.enabled = false;
  }
}

boot().catch((err) => {
  console.error(err);
  fail("The 3D world couldn't load (" + err.message + "), so here is the plain version of the portfolio.");
});

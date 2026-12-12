import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CONFIG } from './config.js';
import { AsciiPass } from './ascii.js';
import { buildWorld, NODES, nearestOnGraph, routeOnGraph, riverX, RIVER_HW, heightAt, SHARED } from './world.js';
import { Knight3D, walkHeight, makeSword } from './knight.js';
import { PROJECTS } from './projects.js';
import { DayNight } from './daynight.js';
import { createIntroFx } from './introfx.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('gl');
const loaderEl = document.getElementById('loader');
const barEl = document.getElementById('loader-bar');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------ renderer
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(CONFIG.pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.45;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, innerWidth / innerHeight, 0.1, 900);

const composer = new EffectComposer(renderer);
const ascii = new AsciiPass(scene, camera, { cell: CONFIG.cell });
ascii.ascii = !params.has('raw');
composer.addPass(ascii);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), CONFIG.bloom.strength, CONFIG.bloom.radius, CONFIG.bloom.threshold);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  // keep the world framed on portrait phones
  camera.fov = innerWidth < innerHeight ? 44 : CONFIG.camera.fov;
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

// sword in the stone
let stoneSword = null;
const STONE_POS = new THREE.Vector3(NODES[0].x, 0, NODES[0].z - 0.95);

// ------------------------------------------------------------ camera
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
const OFF = new THREE.Vector3(...CONFIG.camera.offset);
function followTargets(outPos, outLook) {
  const k = knight.group.position;
  outLook.set(k.x, k.y + 1.0, k.z);
  // at an open project stop, frame the knight and its building together
  const b = state.openStop !== null && world.buildingAt[state.openStop];
  if (b) { outLook.x += (b.x - k.x) * 0.45; outLook.z += (b.z - k.z) * 0.45; outLook.y += 1.2; }
  const off = OFF.clone().multiplyScalar(innerWidth < innerHeight ? 0.95 : 1);
  outPos.copy(outLook).add(off);
}
let shake = 0;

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

function goTo(x, z, stopNode = null) {
  const k = knight.pos;
  state.pendingStop = stopNode;
  if (stopNode !== null) { x = NODES[stopNode].x; z = NODES[stopNode].z; }
  else {
    // clicked into the river: walk to the nearest road point instead
    if (Math.abs(x - riverX(z)) < RIVER_HW + 0.3) { const n = nearestOnGraph(world.graph, x, z); x = n.x; z = n.z; }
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
  knight.setPath(pts);
  marker.position.set(x, walkHeight(x, z) + 0.05, z); marker.visible = true; markerT = 0;
  closePanel();
}

// ------------------------------------------------------------ input
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let down = null;
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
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
addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input, textarea')) return;
  if (state.mode === 'intro') { skipIntro(); return; }
  const k = e.key.toLowerCase();
  if (MOVE_KEYS[k]) { held.add(k); e.preventDefault(); return; }
  if (e.key === 'Escape') closePanel();
  const p = PROJECTS.find((q) => q.key === e.key);
  if (p && state.mode === 'explore') { goTo(0, 0, p.node); openPanel(p); }
});
addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
addEventListener('blur', () => held.clear());

// where the knight may stand when steered by keys: not in buildings, not in
// the river except on the bridge, not off the edge of the valley
function canStand(x, z) {
  if (Math.abs(x) > 46 || z < -40 || z > 42) return false;
  if (Math.abs(x - riverX(z)) < RIVER_HW + 0.15 && Math.abs(z - NODES[8].z) > 1.3) return false;
  for (const o of world.obstacles) if ((x - o.x) ** 2 + (z - o.z) ** 2 < (o.r * 0.85) ** 2) return false;
  return true;
}
let steering = false;
function readKeys() {
  let x = 0, z = 0;
  for (const k of held) { const v = MOVE_KEYS[k]; if (v) { x += v[0]; z += v[1]; } }
  knight.input.x = x; knight.input.z = z;
  knight.input.run = held.size > 0 && (window.__shift || false);
  if (x || z) {
    if (!steering) { steering = true; state.pendingStop = null; closePanel(); marker.visible = false; }
  } else if (steering) {
    // released next to a building: open its card
    steering = false;
    for (const s of world.stops) if (Math.hypot(knight.pos.x - s.x, knight.pos.y - s.z) < 2.2) {
      const p = PROJECTS.find((q) => q.node === s.node); if (p) openPanel(p);
    }
  }
}
addEventListener('keydown', (e) => { if (e.key === 'Shift') window.__shift = true; });
addEventListener('keyup', (e) => { if (e.key === 'Shift') window.__shift = false; });

// ------------------------------------------------------------ panel + HUD
const panel = document.getElementById('panel');
const pEls = ['p-title', 'p-landmark', 'p-desc', 'p-tags', 'p-link'].reduce((o, id) => (o[id] = document.getElementById(id), o), {});
let typeTimer = null;
function openPanel(p) {
  state.openStop = p.node;
  pEls['p-landmark'].textContent = p.landmark;
  pEls['p-desc'].textContent = p.desc;
  pEls['p-tags'].replaceChildren(...p.tags.map((t) => Object.assign(document.createElement('span'), { textContent: t })));
  pEls['p-link'].href = p.link.url; pEls['p-link'].textContent = p.link.label;
  clearInterval(typeTimer);
  let i = 0; pEls['p-title'].textContent = '';
  typeTimer = setInterval(() => { pEls['p-title'].textContent = p.title.slice(0, ++i); if (i >= p.title.length) clearInterval(typeTimer); }, 35);
  panel.classList.add('open'); panel.setAttribute('aria-hidden', 'false');
}
function closePanel() { state.openStop = null; panel.classList.remove('open'); panel.setAttribute('aria-hidden', 'true'); }
document.getElementById('p-close').addEventListener('click', closePanel);

const menu = document.getElementById('menu');
const menuBtn = document.getElementById('btn-projects');
menu.replaceChildren(...PROJECTS.map((p) => {
  const b = document.createElement('button');
  b.type = 'button'; b.innerHTML = `<span class="k">${p.key}</span>${p.title}<small>${p.landmark}</small>`;
  b.addEventListener('click', () => { toggleMenu(false); if (state.mode !== 'explore') skipIntro(); goTo(0, 0, p.node); openPanel(p); });
  return b;
}));
function toggleMenu(on = menu.hidden) { menu.hidden = !on; menuBtn.setAttribute('aria-expanded', String(on)); }
menuBtn.addEventListener('click', () => toggleMenu());
document.getElementById('btn-about').addEventListener('click', () => { if (state.mode !== 'explore') skipIntro(); goTo(0, 0, 2); openPanel(PROJECTS[0]); });
const timeBtn = document.getElementById('btn-time');
const TIME_MODES = ['auto', 'Day', 'Dusk', 'Night', 'Dawn'];
function setTimeLabel() {
  if (!dayNight) return;
  const cycling = dayNight.mode === 'auto' || dayNight.mode === 'hold';
  timeBtn.textContent = cycling ? `${dayNight.label}` : dayNight.mode;
  timeBtn.title = cycling ? 'Time: following the day/night cycle (click to choose)' : 'Time: fixed (click to change)';
  timeBtn.setAttribute('aria-label', `Time of day: ${timeBtn.textContent}${cycling ? ', cycling' : ''}`);
}
timeBtn.addEventListener('click', () => {
  const i = TIME_MODES.indexOf(dayNight.mode);
  dayNight.setMode(TIME_MODES[(i + 1) % TIME_MODES.length]);
  timeBtn.classList.toggle('fixed', dayNight.mode !== 'auto');
  setTimeLabel();
});
setInterval(setTimeLabel, 1000);
const themeBtn = document.getElementById('btn-theme');
function setTheme(mono) {
  ascii.mat.uniforms.uMono.value = mono ? 1 : 0;
  themeBtn.textContent = mono ? 'Amber' : 'Colour';
  themeBtn.setAttribute('aria-pressed', String(mono));
  try { localStorage.setItem('tsk78-theme', mono ? 'amber' : 'colour'); } catch (e) { /* storage blocked */ }
}
themeBtn.addEventListener('click', () => setTheme(!ascii.mat.uniforms.uMono.value));
try { setTheme(localStorage.getItem('tsk78-theme') === 'amber'); } catch (e) { setTheme(false); }

document.getElementById('fallback-list').replaceChildren(...PROJECTS.map((p) => {
  const li = document.createElement('li');
  li.appendChild(Object.assign(document.createElement('a'), { href: p.link.url, textContent: `${p.title}: ${p.desc}` }));
  return li;
}));

// ------------------------------------------------------------ intro
// He lies in the grass looking up at the visitor's own sky. We see what he
// sees, lift out of his eyes, watch him get up, walk to the stone, pull the
// sword free and sheathe it, then crane into the follow view. Shot by shot:
// storyboard/intro.md.
const T = { lift: 2.2, reveal: 3.0, glint: 3.6, look: 3.9, rise: 4.6, kneel: 5.4, stand: 6.0, walk: 6.6, glint2: 7.4,
  grip: 8.4, free: 9.5, raise: 9.6, sheathe: 10.4, crane: 10.8, back: 10.9, hud: 12.0, end: 13.0 };
const LIE = new THREE.Vector3(NODES[0].x + 0.7, 0, NODES[0].z + 3.0);   // his feet; he lies head away from the stone
const PULL = new THREE.Vector3(NODES[0].x, 0, NODES[0].z);
const WALK_TS = Math.hypot(PULL.x - LIE.x, PULL.z - LIE.z) / (T.grip - T.walk) / 1.37;   // andar covers 1.37 m/s at 1x
const SEEN_KEY = 'tsk78-intro-seen';
const intro = { fov: CONFIG.camera.fov, roll: 0, aim: new THREE.Vector3(0, 1, 0), aimFov: 50, aimRoll: 0, still: false, stillT: 0, next: 0 };
let introFx;

const EVENTS = [
  [T.glint, () => introFx.glint(0.75, 0.5)],
  [T.look, () => knight.pose.set('lieLook', 0.4)],
  [T.rise, () => knight.pose.set('sit', 0.8)],
  [T.kneel, () => knight.pose.set('kneel', 0.6)],
  [T.stand, () => { knight.pose.set(null, 0.6); knight.windGust(0.5); }],
  [T.walk, () => knight.fadeTo('walk', 0.25, { timeScale: WALK_TS })],
  [T.glint2, () => introFx.glint(0.5, 0.4)],
  [T.grip, () => { knight.pos.set(PULL.x, PULL.z); knight.yaw = Math.PI; knight.fadeTo('strain', 0.3, { timeScale: 0.8 }); knight.pose.set('grip', 0.3); }],
  [T.free, () => { swordToHand(); knight.windGust(1); }],
  [T.raise, () => { knight.pose.set(null, 0.25); knight.fadeTo('raise', 0.25, { timeScale: 0.7 }); }],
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
  introFx.start({ variant: dayNight.label, at: LIE, hilt: new THREE.Vector3(STONE_POS.x, STONE_POS.y + 0.33, STONE_POS.z) });
  document.body.classList.add('intro', 'playing');
}
function swordToHand() {
  stoneSword.visible = false; knight.handSword.visible = true;
  burst.visible = true; burst.position.set(STONE_POS.x, STONE_POS.y + 0.6, STONE_POS.z); burst.scale.setScalar(0.2);
  burstLight.position.copy(burst.position).y += 0.8; burstLight.intensity = 30; shake = 0.25;
}
function swordToBack() { knight.handSword.visible = false; knight.backSword.visible = true; }
function showHud() {
  if (!document.body.classList.contains('intro')) return;
  document.body.classList.remove('intro', 'playing'); document.body.classList.add('ready');
  introFx.fadeOut(2);
}
function finishIntro(seen) {
  state.mode = 'explore'; knight.locked = false;
  stoneSword.visible = false; knight.handSword.visible = false; knight.backSword.visible = true;
  knight.spin = 0;
  knight.fadeTo('idle', 0.4);
  showHud();
  if (dayNight.mode === 'hold') dayNight.setMode('auto');
  resize();                                         // back to the normal lens
  if (seen) try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) { /* storage blocked */ }
}
// any click or key: cut straight to the end state
function skipIntro(seen = true) {
  if (state.mode !== 'intro') return;
  knight.pos.set(PULL.x, PULL.z); knight.yaw = Math.PI;
  knight.pose.set(null, 0);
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
  return { p: V(LIE, 0.25 + 0.2 * u, 2.3 + 1.0 * u, 2.7 + 0.3 * u), l: V(LIE, -0.1, 0, 0.3 + 0.15 * u), fov: 56, roll: 0 };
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
    const u = ss(t, T.rise, T.walk);
    return { p: V(LIE, 3.3 - 0.3 * u, 0.8, -0.1 * u), l: V(LIE, 0, 0.55 + 0.5 * ss(t, T.kneel, T.walk), -0.1), fov: 35, roll: 0 };
  }
  const K = knight.group.position;
  if (t < T.grip) return { p: V(K, 1.9, 1.6, 2.3), l: V(K, -0.7, 0.85, -2.6), fov: 38, roll: 0 };
  if (t < T.sheathe) {
    const u = ss(t, T.grip, T.sheathe);
    return { p: V(PULL, -1.3 + 0.1 * u, 0.7 - 0.05 * u, -3.4 + 0.3 * u), l: V(PULL, 0, 1.2, 0), fov: 32, roll: 0 };
  }
  const s6 = { p: V(PULL, 1.6, 2.3, 3.8), l: V(PULL, 0, 1.25, 0), fov: 30, roll: 0 };
  const f = { p: new THREE.Vector3(), l: new THREE.Vector3(), fov: CONFIG.camera.fov, roll: 0 };
  followTargets(f.p, f.l);
  return blendShot(s6, f, sss(t, T.crane, T.end));
}
function introCamera(outPos, outLook) {
  const s = shotAt(Math.max(0, state.introT));
  outPos.copy(s.p); outLook.copy(s.l);
  intro.fov = s.fov * (innerWidth < innerHeight ? 44 / CONFIG.camera.fov : 1);   // portrait phones see wider
  intro.roll = s.roll;
}

// ------------------------------------------------------------ boot
async function boot() {
  resize();
  world = await buildWorld(scene, loader, CONFIG.quality, (p) => { progress = Math.max(progress, p * 0.8); barEl.style.width = `${Math.round(progress * 100)}%`; });
  knight = await new Knight3D().load(loader);
  scene.add(knight.group, knight.extras);
  const hero = new THREE.PointLight(0xc8d6ff, 12, 8, 1.5); hero.position.set(0.5, 2.9, 1.6); knight.group.add(hero);
  knight.canStand = canStand;
  dayNight = new DayNight({ scene, renderer, env: world.env, ascii, hero });
  timeBtn.hidden = false;
  // ?time=day|dusk|night|dawn starts at that time, held
  const tq = (params.get('time') || '').toLowerCase();
  const ph = { night: 0.02, dawn: 0.26, day: 0.45, dusk: 0.74 }[tq];
  if (ph !== undefined) { dayNight.p = ph; dayNight.setMode(tq[0].toUpperCase() + tq.slice(1)); timeBtn.classList.add('fixed'); }
  else { dayNight.fromClock(); dayNight.setMode('hold'); }   // the visitor's own time; held still during the intro
  setTimeLabel();

  // stone with the sword in it
  const stoneGltf = await loader.loadAsync('assets/medieval/rock_single_E.gltf');
  const stone = stoneGltf.scene; stone.scale.set(3.4, 4.2, 3.4);
  stone.position.set(STONE_POS.x, heightAt(STONE_POS.x, STONE_POS.z) - 0.05, STONE_POS.z);
  stone.traverse((m) => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; } });
  scene.add(stone);
  STONE_POS.y = stone.position.y + 0.65;
  stoneSword = makeSword();
  stoneSword.rotation.z = Math.PI;                         // blade straight down into the rock
  stoneSword.position.set(STONE_POS.x, STONE_POS.y + 0.42, STONE_POS.z);
  scene.add(stoneSword);
  world.obstacles.push({ x: STONE_POS.x, z: STONE_POS.z, r: 0.9 });

  introFx = createIntroFx(scene, SHARED);
  ascii.collect();
  if (params.get('view') === 'wide') OFF.set(0, 34, 36);
  knight.update(0);
  dayNight.update(0, knight.group.position);
  let seen = false;
  try { seen = localStorage.getItem(SEEN_KEY) === '1'; } catch (e) { /* storage blocked */ }
  if (params.has('skip') || params.has('at')) { startIntro(); skipIntro(false); }
  else if (reduceMotion) { intro.still = true; startIntro(); state.introT = 0; }   // the sky as a still, then cut
  else startIntro(seen ? T.walk : 0);             // return visitors start at the walk
  if (params.has('at')) { const n = NODES[+params.get('at')] || NODES[0]; knight.pos.set(n.x + 1.5, n.z + 1.5); knight.update(0); }
  followTargets(camPos, camLook);
  if (state.mode === 'intro') introCamera(camPos, camLook);
  loaderEl.classList.add('done');
  setTimeout(() => loaderEl.remove(), 900);
  renderer.compile(scene, camera);
  last = performance.now();
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------ loop
let last = 0;
const stats = (window.__stats = { frames: 0, ms: 0 });
window.__dbg = () => ({ mode: state.mode, introT: +state.introT.toFixed(2), x: +knight.pos.x.toFixed(1), z: +knight.pos.y.toFixed(1), path: knight.path.length, arrived: !knight.moving && state.pendingStop === null && state.openStop !== null && Math.hypot(knight.pos.x - NODES[state.openStop].x, knight.pos.y - NODES[state.openStop].z) < 1.2 });
const tmpP = new THREE.Vector3(), tmpL = new THREE.Vector3();
function frame(now) {
  const f0 = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  state.t += dt;
  if (state.mode === 'intro') updateIntro(dt);
  if (state.mode === 'explore') readKeys();
  knight.update(dt);
  dayNight.update(dt, knight.group.position);
  SHARED.uKnight.value.copy(knight.group.position);
  knight.bone('Cabeca').getWorldPosition(SHARED.uKnightHead.value);
  world.update(dt, state.t);
  introFx.update(dt, state.t, camera);

  // arrival at a project stop opens its card
  if (state.mode === 'explore' && !knight.moving && state.pendingStop !== null) {
    const s = NODES[state.pendingStop];
    if (Math.hypot(knight.pos.x - s.x, knight.pos.y - s.z) < 1.0) {
      const p = PROJECTS.find((q) => q.node === state.pendingStop);
      if (p && state.openStop !== p.node) openPanel(p);
      state.pendingStop = null;
    }
  }

  // effects
  if (marker.visible) { markerT += dt; marker.scale.setScalar(1 + markerT * 1.5); ringMat.opacity = Math.max(0, 1 - markerT * 1.4); if (markerT > 0.8) marker.visible = false; }
  if (burst.visible) { burst.scale.multiplyScalar(1 + dt * 3.5); burstMat.opacity = 0.35 * Math.max(0, 1 - burst.scale.x / 2.6); if (burst.scale.x > 2.6) burst.visible = false; }
  burstLight.intensity *= Math.pow(0.04, dt);

  // camera
  if (state.mode === 'intro') introCamera(tmpP, tmpL); else followTargets(tmpP, tmpL);
  const k = state.mode === 'intro' ? 1 : Math.min(1, dt * 3.2);
  camPos.lerp(tmpP, k); camLook.lerp(tmpL, k);
  camera.position.copy(camPos);
  if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake = Math.max(0, shake - dt * 0.9); }
  camera.lookAt(camLook);
  if (state.mode === 'intro') {
    if (Math.abs(camera.fov - intro.fov) > 1e-3) { camera.fov = intro.fov; camera.updateProjectionMatrix(); }
    if (intro.roll) camera.rotateZ(intro.roll);
  }

  composer.render(dt);
  stats.frames++; stats.ms += performance.now() - f0;
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error(err);
  loaderEl.querySelector('.msg').textContent = 'Could not load the world. ' + err.message;
});

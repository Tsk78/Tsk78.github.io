// Harness for the life modules (runemere/js/life): a stand-in valley (hilly
// terrain, a pond with a stream, cottages with chimneys, a lantern, a stone
// arch, maples, a walking player marker) drawn through the current site's
// glyph pipeline (../js/ascii.js AsciiPass + bloom), with every effect on.
//
// URL flags
//   t=0..1          time of day (progress); default 0.45
//   weather=rain    start raining (clear by default)
//   fx=a,b,c        only these effects; no=a,b to switch some off. Names:
//                   fireflies moths motes leaves smoke birds koi mist grass
//                   runes steps wisp ripples confetti trail folio sky rain
//                   valleymist
//   folio=STATE     lead (default) idle wait present read sleep celebrate intro tuck
//   cam=wide|pond|folio|close|arch|sky|east   framing (close follows the player); drag to orbit, wheel to zoom
//   rm=1            reduced motion;  tier=high|medium|low
//   raw=1           no glyph composite (plain render, debug)
//   demo=0          no scripted show (confetti, slashes, ripples on a loop)
//   still=1         player stands still;  warm=SECONDS  simulate before showing
//   hud=0           hide the panel
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { AsciiPass, SG, surfaceGlyphs, rawUniforms } from '../../js/ascii.js';
import { createLife, attachSpeechTag, PAL } from './life/index.js';

const Q = new URLSearchParams(location.search);
const list = (k) => (Q.get(k) || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const ONLY = list('fx'), NO = list('no');
const on = (name) => (ONLY.length ? ONLY.includes(name) : !NO.includes(name));
const mobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;

// ------------------------------------------------------------- renderer
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, mobile ? 1 : 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.45;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04040a);
scene.fog = new THREE.FogExp2(0x3d3f43, 0.01);
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 600);

// ---------------------------------------------------------- stand-in valley
const POND = { x: 7, z: -6, rx: 7, rz: 4.6, y: -0.25 };
const STREAM = { z: -6.5, x0: -34, x1: 1, hw: 1.1, speed: 1.0 };
const pondE = (x, z) => Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz);
const inStream = (x, z) => x > STREAM.x0 && x < STREAM.x1 + 1.5 && Math.abs(z - STREAM.z) < STREAM.hw;
function heightAt(x, z) {
  let h = 0.7 * Math.sin(x * 0.07) * Math.cos(z * 0.06) + 0.45 * Math.sin((x + z) * 0.045 + 1) + 0.25 * Math.sin(x * 0.21 + z * 0.13);
  h += Math.max(0, -z - 14) * 0.18;   // rising ground to the north
  const e = pondE(x, z);
  if (e < 1.35) h = THREE.MathUtils.lerp(-0.9, h, THREE.MathUtils.smoothstep(e, 0.85, 1.35));
  const sd = Math.abs(z - STREAM.z);
  if (x < STREAM.x1 + 2 && sd < STREAM.hw * 2.2) h = THREE.MathUtils.lerp(-0.7, h, THREE.MathUtils.smoothstep(sd, STREAM.hw * 0.8, STREAM.hw * 2.2));
  return h;
}
function waterAt(x, z) {
  if (pondE(x, z) < 1) return { y: POND.y, vx: 0, vz: 0, lake: true };
  if (inStream(x, z)) return { y: POND.y, vx: STREAM.speed, vz: Math.sin(x * 0.3) * 0.1, lake: false };
  return null;
}

const glyphMats = [];
const stdMat = (color, extra = {}) => { const m = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.9 }, extra)); glyphMats.push(m); return m; };
{ // terrain
  const S = 90, N = mobile ? 120 : 180;
  const g = new THREE.PlaneGeometry(S, S, N, N); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  g.setAttribute('aPath', new THREE.BufferAttribute(new Float32Array(p.count), 1));
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x3a4640, roughness: 1 }));
  m.userData.ground = true; m.receiveShadow = true;
  scene.add(m);
}
{ // water: pond + stream, near-black teal
  const wm = new THREE.MeshStandardMaterial({ color: 0x06201f, roughness: 0.25, metalness: 0.2 });
  const pond = new THREE.Mesh(new THREE.CircleGeometry(1, 64), wm);
  pond.scale.set(POND.rx, POND.rz, 1); pond.rotation.x = -Math.PI / 2; pond.position.set(POND.x, POND.y, POND.z);
  const stream = new THREE.Mesh(new THREE.PlaneGeometry(STREAM.x1 - STREAM.x0 + 2, STREAM.hw * 2.2), wm);
  stream.rotation.x = -Math.PI / 2; stream.position.set((STREAM.x0 + STREAM.x1) / 2 + 1, POND.y, STREAM.z);
  scene.add(pond, stream);
}
const chimneys = [], lanterns = [];
function cottage(x, z, rot = 0, w = 5, d = 4) {
  const g = new THREE.Group(), y = heightAt(x, z);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 2.6, d), stdMat(0x9a8f80));
  wall.position.y = 1.3;
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, d * 0.78, 2.2, 4, 1), stdMat(0xb08a4a));
  roof.rotation.y = Math.PI / 4; roof.scale.set(w / d * 1.05, 1, 1.05); roof.position.y = 2.6 + 1.1;
  const ch = new THREE.Mesh(new THREE.BoxGeometry(0.6, 2.2, 0.6), stdMat(0x7e7a74));
  ch.position.set(w * 0.3, 3.6, 0);
  g.add(wall, roof, ch);
  g.position.set(x, y, z); g.rotation.y = rot;
  scene.add(g);
  g.updateMatrixWorld(true);
  chimneys.push(new THREE.Vector3(w * 0.3, 4.75, 0).applyMatrix4(g.matrixWorld));
  return g;
}
cottage(-9, 4, 0.3); cottage(-16, -12, -0.4, 4.4, 3.6); cottage(16, 6, -0.9, 4.6, 3.8);
function lantern(x, z) {
  const y = heightAt(x, z);
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 0.14), stdMat(0x5b4030)); post.position.set(x, y + 1.1, z);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.34), new THREE.MeshStandardMaterial({ color: 0x221a10, emissive: 0xff9a3c, emissiveIntensity: 0.15 }));
  box.position.set(x, y + 2.35, z);
  const light = new THREE.PointLight(0xff9a3c, 0.05, 22, 1.6); light.position.set(x, y + 2.35, z); light.userData.litIntensity = 9;
  scene.add(post, box, light);
  lanterns.push({ pos: new THREE.Vector3(x, y + 2.35, z), light, box, lit: false });
}
lantern(-3, 6.5); lantern(14, -1.5);
const ARCH = new THREE.Vector3(-1, heightAt(-1, 12), 12);
{ // a stone arch (the Waystone stand-in)
  const m = stdMat(0xb8c0c8);
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.2, 0.8), m); p.position.set(ARCH.x + s * 2.2, ARCH.y + 2.1, ARCH.z); scene.add(p); }
  const l = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.9, 0.9), m); l.position.set(ARCH.x, ARCH.y + 4.6, ARCH.z); scene.add(l);
}
const STONES = [];
for (let i = 0; i < 5; i++) { // a little stone row (rune anchors)
  const a = -0.6 + i * 0.32, x = 17 + Math.cos(a) * 7, z = 14 + Math.sin(a) * 7;
  const s = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.6 + (i % 2) * 0.6, 0.5), stdMat(0x8f949a));
  s.position.set(x, heightAt(x, z) + 0.8, z); s.rotation.y = a; scene.add(s); STONES.push(new THREE.Vector3(x, heightAt(x, z), z));
}
const TREES = [];
for (const [x, z] of [[-6, -9], [2, -11.5], [-22, -3], [12, -12]]) { // maples by the water
  const y = heightAt(x, z);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 3.2, 6), stdMat(0x8b5a38)); trunk.position.set(x, y + 1.6, z);
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(2.1, 1), stdMat(0x7a3a20)); crown.position.set(x, y + 4.0, z); crown.scale.y = 0.8;
  scene.add(trunk, crown); TREES.push(new THREE.Vector3(x, y + 3.2, z));
}
// player marker: a small bone cone walking a loop (through the stream)
const PATH = [[-12, 10], [-4, 9], [4, 4], [12, 2], [17, 10], [10, 16], [0, 15], [-7, 13], [-12, 4], [-14, -2], [-10, -8], [-4, -3], [-8, 4]].map(([x, z]) => new THREE.Vector3(x, heightAt(x, z), z));
const player = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.9, 6), stdMat(0xe9e3d6, { emissive: 0x332a20 }));
scene.add(player);
const pl = { pos: new THREE.Vector3().copy(PATH[0]), i: 0, u: 0, speed: 1.6 };
function walk(dt) {
  if (Q.get('still') === '1') return;
  const a = PATH[pl.i], b = PATH[(pl.i + 1) % PATH.length], len = a.distanceTo(b);
  pl.u += (pl.speed * dt) / len;
  if (pl.u >= 1) { pl.u -= 1; pl.i = (pl.i + 1) % PATH.length; }
  pl.pos.lerpVectors(PATH[pl.i], PATH[(pl.i + 1) % PATH.length], pl.u);
  pl.pos.y = waterAt(pl.pos.x, pl.pos.z)?.y ?? heightAt(pl.pos.x, pl.pos.z);
}
walk(0);

// lights: driven by the schedule
const hemi = new THREE.HemisphereLight(0x4a5c9a, 0x0f0f14, 0.12);
const moon = new THREE.DirectionalLight(0xb8c8ff, 0.35);
const sun = new THREE.DirectionalLight(0xffd9a8, 0);
scene.add(hemi, moon, moon.target, sun, sun.target);

// ----------------------------------------------------------- glyph pipeline
const composer = new EffectComposer(renderer);
const ascii = new AsciiPass(scene, camera, { cell: 5.5, samples: 0 });
ascii.ascii = Q.get('raw') !== '1';
ascii.mat.uniforms.uLook.value = 1;                    // the current site's look v2
ascii.cellCss = mobile ? 7 : 9; ascii.knightCss = mobile ? 4 : 4.5;
SG.on.value = 1; SG.px.value = 8 * renderer.getPixelRatio();
for (const m of glyphMats) surfaceGlyphs(m, 0.06, 0.7, null);
composer.addPass(ascii);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), mobile ? 0.6 : 0.9, 0.55, 1.1);   // plan §1.3: accents bloom only
composer.addPass(bloom);
composer.addPass(new OutputPass());
ascii.collect();
rawUniforms.uGlyphs.value = 1;

// ------------------------------------------------------------------- life
const tier = Q.get('tier') || (mobile ? 'medium' : 'high');
const reducedMotion = Q.has('rm') ? Q.get('rm') === '1' : undefined;
const life = createLife({
  scene, camera, layer: ascii.ascii ? ascii.fxScene : scene, depth: ascii.ascii ? rawUniforms : null,
  heightAt, waterAt, player: { position: pl.pos }, time: { t: +(Q.get('t') ?? 0.45), dayPhase: 0 }, tier, reducedMotion,
}, {
  schedule: { lights: { ambient: hemi, moon, sun }, fog: scene.fog, background: scene.background, t: +(Q.get('t') ?? 0.45), intensity: { ambient: 6, moon: 6, sun: 5 },
    sky: on('sky') ? undefined : false, rain: on('rain') ? undefined : false, valleyMist: on('valleymist') ? undefined : false, autoRain: false },
  ambient: Object.fromEntries(['fireflies', 'moths', 'motes', 'leaves', 'smoke', 'birds', 'koi', 'mist', 'grass'].map((k) => [k, on(k) ? {} : false])),
  folio: on('folio') ? { scale: 2.2, position: PATH[2] } : false,
  magic: {},
});
window.__life = life;
const { ambient: amb, magic, folio, schedule, sound } = life;
if (!on('steps')) magic.footsteps.enabled = false;
if (Q.get('weather') === 'rain' && on('rain')) { schedule.weather.set('rain', { duration: 1e9 }); schedule.weather.rain = 1; }

// populate
if (amb.fireflies) { amb.fireflies.addZone(ARCH, 9, 80); amb.fireflies.addZone(STONES[2], 8, 70); }
for (const l of lanterns) { magic.ember(l.light); l.moths = amb.moths?.addLantern(l.pos, { lit: false }); sound.addSource({ type: 'lantern', position: l.pos }); }
for (const c of chimneys) amb.smoke?.addChimney(c);
for (const t of TREES) amb.leaves?.addTree(t, 2.2, 2.2);
if (amb.koi) amb.koi.addPond({ center: new THREE.Vector3(POND.x, 0, POND.z), rx: POND.rx, rz: POND.rz, y: POND.y, count: 7 });
if (amb.mist) amb.mist.addSource(new THREE.Vector3(STREAM.x0 + 4, POND.y, STREAM.z), 2.5, 2.5);
if (amb.birds) amb.birds.addRoost([-0.6, 0, 0.6, 1.2, -1.2, 1.8].map((dx) => new THREE.Vector3(ARCH.x + dx, ARCH.y + 5.05, ARCH.z)));
if (amb.grass) amb.grass.addField({ x: 0, z: 2, w: 60, d: 44, count: mobile ? 2600 : 6000, avoid: (x, z) => pondE(x, z) < 1.15 || Math.abs(z - STREAM.z) < STREAM.hw * 1.5 });
if (on('runes')) {
  magic.runes.add({ id: 'arch', position: new THREE.Vector3(ARCH.x, ARCH.y + 4.6, ARCH.z + 0.5), shape: 'line', dir: new THREE.Vector3(1, 0, 0), count: 9, size: 0.42, wakeRadius: 6, autoWake: true });
  STONES.forEach((s, i) => magic.runes.add({ id: `stone${i}`, position: s.clone().setY(s.y + 0.02), radius: 0.9, count: 8, shape: 'ring', size: 0.22, wakeRadius: 3.5 }));
  magic.runes.add({ id: 'pondring', position: new THREE.Vector3(POND.x, POND.y + 0.05, POND.z), radius: POND.rz + 0.6, count: 26, shape: 'ring', size: 0.3, autoWake: false });
}
sound.addSource({ type: 'falls', position: new THREE.Vector3(STREAM.x0 + 4, 0, STREAM.z) });
sound.addSource({ type: 'lake', position: new THREE.Vector3(POND.x, 0, POND.z) });
sound.addSource({ type: 'forge', position: chimneys[2] });

// Folio: leads stop to stop; the harness re-leads after each arrival
const STOPS = [PATH[2], PATH[5], PATH[8]];
let stopI = 0, relead = 0;
const tag = folio ? attachSpeechTag(folio, { camera }) : null;
if (folio) {
  const fs = Q.get('folio') || 'lead';
  folio.nextStop = STOPS[1];
  if (fs === 'intro') folio.intro(PATH[2].clone());
  else if (fs === 'lead') folio.lead(STOPS[1]);
  else if (fs === 'present') folio.present(ARCH);
  else if (fs === 'read') folio.setPanel(true);
  else folio.setState(fs);
  life.events.on('folio:arrive', () => { relead = 6; stopI = (stopI + 1) % STOPS.length; folio.nextStop = STOPS[(stopI + 1) % STOPS.length]; });
}

// ---------------------------------------------------------------- camera
const VIEWS = {
  wide: { pos: [6, 19, 27], look: [3, 0, -3] },
  pond: { pos: [POND.x + 1, 4.2, POND.z + 7.5], look: [POND.x, POND.y, POND.z - 0.5] },
  close: { player: true },
  arch: { pos: [-1, 3, 22], look: [-1, 3.5, 12] },
  sky: { pos: [0, 2, -6], look: [10, 34, 32] },
  east: { pos: [-14, 3, -2], look: [40, 5, -6] },
  folio: { follow: true },
};
const view = VIEWS[Q.get('cam')] ? Q.get('cam') : 'wide';
const orbit = { yaw: 0, pitch: 0, zoom: 1, drag: null };
const look = new THREE.Vector3();
function placeCamera(dt) {
  const v = VIEWS[view];
  let p, l;
  if (v.player) { l = pl.pos.clone().add(new THREE.Vector3(0, 1, 0)); p = l.clone().add(new THREE.Vector3(2.2, 2.0, 5.5)); }
  else if (v.follow && folio) { l = folio.position.clone().add(new THREE.Vector3(0, 0.8, 0)); p = l.clone().add(new THREE.Vector3(2.5, 2.2, 6.5)); }
  else { p = new THREE.Vector3(...v.pos); l = new THREE.Vector3(...v.look); }
  const off = p.clone().sub(l).multiplyScalar(orbit.zoom).applyAxisAngle(new THREE.Vector3(0, 1, 0), orbit.yaw);
  off.y += orbit.pitch * off.length() * 0.5;
  camera.position.copy(l).add(off);
  look.lerp(l, dt > 0 ? Math.min(1, dt * 4) : 1); if (!look.lengthSq() || dt === 0) look.copy(l);
  camera.lookAt(look);
  camera.fov = innerWidth < innerHeight ? 62 : 45; camera.updateProjectionMatrix();
}
canvas.addEventListener('pointerdown', (e) => { orbit.drag = { x: e.clientX, y: e.clientY, moved: 0 }; life.poke(); });
addEventListener('pointerup', (e) => {
  if (orbit.drag && orbit.drag.moved < 6) click(e);
  orbit.drag = null;
});
addEventListener('pointermove', (e) => {
  if (orbit.drag) { const dx = e.clientX - orbit.drag.x, dy = e.clientY - orbit.drag.y; orbit.drag.moved += Math.abs(dx) + Math.abs(dy); orbit.yaw -= dx * 0.005; orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + dy * 0.004, -0.6, 0.9); orbit.drag.x = e.clientX; orbit.drag.y = e.clientY; }
  hover(e);
});
canvas.addEventListener('wheel', (e) => { orbit.zoom = THREE.MathUtils.clamp(orbit.zoom * (1 + e.deltaY * 0.001), 0.3, 2.5); }, { passive: true });
addEventListener('keydown', () => life.poke());
// the wisp: march the cursor ray to the height field
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(e) {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const o = ray.ray.origin, d = ray.ray.direction, p = new THREE.Vector3();
  for (let s = 0.5; s < 120; s += 0.25) {
    p.copy(o).addScaledVector(d, s);
    const w = waterAt(p.x, p.z), h = w ? w.y : heightAt(p.x, p.z);
    if (p.y <= h) { p.y = h; return { p, water: !!w }; }
  }
  return null;
}
let lastRip = 0;
function hover(e) {
  if (!on('wisp')) return;
  const hit = pick(e);
  magic.wisp.setTarget(hit ? hit.p : null);
  if (hit && hit.water && on('ripples') && performance.now() - lastRip > 400) { lastRip = performance.now(); magic.ripple(hit.p.x, hit.p.z); }
}
function click(e) {
  const hit = pick(e);
  if (!hit) return;
  if (hit.water) { magic.ripple(hit.p.x, hit.p.z); amb.koi?.attract(hit.p.x, hit.p.z, 6); }
  else { magic.confetti(hit.p.clone().setY(hit.p.y + 0.6)); sound.stinger('project'); }
}

// ------------------------------------------------------------- the show
const acts = {
  rain(btn) { const r = schedule.weather.state !== 'rain'; schedule.weather.set(r ? 'rain' : 'clear', { duration: 1e9 }); btn && btn.setAttribute('aria-pressed', String(r)); },
  confetti() { magic.confetti(ARCH.clone().setY(ARCH.y + 2.5)); folio?.celebrate(); sound.stinger('project'); },
  burst() { magic.runeBurst(STONES[2].clone().setY(STONES[2].y + 1.2)); },
  ignite() {
    const l = lanterns.find((x) => !x.lit) || lanterns[0];
    l.lit = true; magic.ignite({ position: l.pos, light: l.light }); l.box.material.emissiveIntensity = 2.5; if (l.moths) l.moths.lit = true;
    const n = lanterns.filter((x) => x.lit).length; schedule.setProgress(Math.min(1, schedule.target + 0.2)); sound.setStems(n); sound.stinger('lit', n - 1);
  },
  ripple() { magic.ripple(POND.x + (Math.random() - 0.5) * 6, POND.z + (Math.random() - 0.5) * 3); },
  slash() { const c = pl.pos.clone().add(new THREE.Vector3(0, 1.1, 0)); magic.trail.slash(c.clone().add(new THREE.Vector3(-1.4, 0.9, 0.3)), c.clone().add(new THREE.Vector3(1.5, -0.5, 0.4)), { arc: 0.7 }); },
  brush() { const c = ARCH.clone().add(new THREE.Vector3(-2, 1.4, 2)); magic.trail.slash(c, c.clone().add(new THREE.Vector3(4, 0.2, 0)), { arc: 0.8, duration: 0.9, style: 'brush' }); },
  ravens() { amb.birds?.burst(ARCH.clone().setY(ARCH.y + 5), [new THREE.Vector3(1, 0, -1), new THREE.Vector3(-1, 0, -1), new THREE.Vector3(0, 0, -1)]); },
};
document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => { acts[b.dataset.act](b); life.poke(); }));
document.querySelectorAll('[data-folio]').forEach((b) => b.addEventListener('click', () => {
  const s = b.dataset.folio; life.poke();
  if (s === 'lead') { folio.setPanel(false); folio.lead(STOPS[(stopI + 1) % STOPS.length]); }
  else if (s === 'present') folio.present(ARCH);
  else if (s === 'read') folio.setPanel(true);
  else if (s === 'celebrate') folio.celebrate();
  else if (s === 'intro') folio.intro(pl.pos.clone().add(new THREE.Vector3(1.5, 0, 1)));
  else { folio.setPanel(false); folio.setState(s); }
}));
const tod = document.getElementById('tod'), todv = document.getElementById('todv');
tod.value = schedule.target; tod.addEventListener('input', () => { schedule.setProgress(+tod.value); });
document.getElementById('hudMin').addEventListener('click', (e) => { const h = document.getElementById('hud'); const m = h.classList.toggle('min'); e.currentTarget.setAttribute('aria-expanded', String(!m)); e.currentTarget.textContent = m ? '+' : '–'; });
if (Q.get('hud') === '0') document.getElementById('hud').hidden = true;
if (mobile && Q.get('hud') !== '1') document.getElementById('hud').classList.add('min');
const snd = document.getElementById('snd');
snd.addEventListener('click', () => { const m = sound.toggle(); snd.setAttribute('aria-pressed', String(!m)); snd.textContent = m ? '♪ Hear the vale?' : '♪ on'; });
// a 'rain' button reflecting ?weather=rain
if (schedule.weather.state === 'rain') document.querySelector('[data-act=rain]').setAttribute('aria-pressed', 'true');

let demoT = 0, demoI = 0;
const DEMO = ['slash', 'ripple', 'confetti', 'burst', 'ripple', 'brush', 'slash', 'ravens'];
function demo(dt) {
  if (Q.get('demo') === '0') return;
  demoT += dt;
  if (demoT > 2.6) {
    demoT = 0; const a = DEMO[demoI++ % DEMO.length];
    if ((a === 'confetti' && on('confetti')) || (a === 'burst' && on('confetti')) || ((a === 'slash' || a === 'brush') && on('trail')) || (a === 'ripple' && on('ripples')) || (a === 'ravens' && on('birds'))) acts[a]();
  }
}

// ------------------------------------------------------------------ loop
function resize() {
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
const stat = document.getElementById('stat');
let simT = 0;
function step(dt) {
  simT += dt;
  walk(dt);
  player.position.copy(pl.pos).setY(pl.pos.y + 0.45);
  if (folio && relead > 0 && (relead -= dt) <= 0 && folio.state !== 'read' && folio.state !== 'sleep') folio.lead(STOPS[(stopI + 1) % STOPS.length]);
  demo(dt);
  placeCamera(dt);
  life.update(dt);
}
// simulate ahead (Playwright: __advance(seconds) then a frame)
window.__advance = (sec, dt = 1 / 30) => { for (let t = 0; t < sec; t += dt) step(dt); };
window.__acts = acts;
placeCamera(0);
if (Q.has('warm')) window.__advance(+Q.get('warm'));
const clock = new THREE.Clock();
let frames = 0, fpsT = 0, fps = 0;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.1);
  if (!document.hidden && !window.__pause) step(dt);   // __pause: Playwright holds a moment
  composer.render();
  tag?.update();
  frames++; fpsT += dt;
  if (fpsT > 0.5) {
    fps = frames / fpsT; frames = 0; fpsT = 0;
    const st = schedule.state, info = renderer.info.render;
    todv.textContent = `${schedule.t.toFixed(2)} ${st.name}`;
    let parts = 0; for (const o of ascii.fxScene.children) parts += o.geometry?.instanceCount || 0;
    stat.textContent = `${fps.toFixed(0)} fps · ${info.calls} calls · ${parts} glyphs\nweather ${schedule.weather.state} · folio ${folio ? folio.state : '-'} · ${tier}${life.ctx.reducedMotion ? ' · reduced motion' : ''}`;
    window.__stats = { fps, calls: info.calls, glyphs: parts, folio: folio?.state, t: schedule.t };
  }
}
frame();

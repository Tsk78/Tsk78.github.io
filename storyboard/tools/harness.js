// Storyboard harness: rebuilds the site's scene from its own modules (no site
// file is changed), then exposes window.shot(spec) to pose the camera, the
// knight and the time of day for one frame. render.cjs drives it.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CONFIG } from '../../js/config.js';
import { AsciiPass } from '../../js/ascii.js';
import { buildWorld, NODES, heightAt, SHARED } from '../../js/world.js';
import { Knight3D, makeSword } from '../../js/knight.js';
import { DayNight } from '../../js/daynight.js';
import { POSES, applyPose, clearPose } from './poses.js';
import { buildSkyExtras } from './skyextras.js';

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.45;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, innerWidth / innerHeight, 0.1, 900);
const composer = new EffectComposer(renderer);
const ascii = new AsciiPass(scene, camera, { cell: CONFIG.cell });
composer.addPass(ascii);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), CONFIG.bloom.strength, CONFIG.bloom.radius, CONFIG.bloom.threshold);
composer.addPass(bloom);
composer.addPass(new OutputPass());
composer.setSize(innerWidth, innerHeight);

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const quality = { grass: 120000, blossom: 800, petals: 560, shadow: 2048, terrainSeg: 220 };
let world, knight, dayNight, stoneSword, extras, hero;
const STONE = new THREE.Vector3(NODES[0].x, 0, NODES[0].z - 0.95);

// flash at the moment the sword comes free (same look as main.js's burst)
const burstMat = new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const burst = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.0, 64), burstMat);
burst.rotation.x = -Math.PI / 2; burst.userData.raw = true; burst.visible = false; scene.add(burst);
const burstLight = new THREE.PointLight(0xffe2a0, 0, 14, 1.5); scene.add(burstLight);

let pose = null, poseW = 0;

async function boot() {
  world = await buildWorld(scene, loader, quality, () => {});
  knight = await new Knight3D().load(loader);
  scene.add(knight.group, knight.extras);
  hero = new THREE.PointLight(0xc8d6ff, 12, 8, 1.5); hero.position.set(0.5, 2.9, 1.6); knight.group.add(hero);
  dayNight = new DayNight({ scene, renderer, env: world.env, ascii, hero });

  const stone = (await loader.loadAsync('assets/medieval/rock_single_E.gltf')).scene;
  stone.scale.set(3.4, 4.2, 3.4);
  stone.position.set(STONE.x, heightAt(STONE.x, STONE.z) - 0.05, STONE.z);
  stone.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
  scene.add(stone);
  STONE.y = stone.position.y + 0.65;
  stoneSword = makeSword();
  stoneSword.rotation.z = Math.PI;
  stoneSword.position.set(STONE.x, STONE.y + 0.42, STONE.z);
  scene.add(stoneSword);

  extras = buildSkyExtras(scene, SHARED);

  // procedural pose layer: runs right after the clip mixer, before the cape
  // (bones the clip doesn't animate are reset to their bind pose first, so
  // the extra rotations don't pile up frame after frame)
  const bind = [];
  knight.root.traverse((o) => { if (o.isBone) bind.push([o, o.quaternion.clone()]); });
  const mix = knight.mixer.update.bind(knight.mixer);
  knight.mixer.update = (dt) => { for (const [o, qq] of bind) o.quaternion.copy(qq); mix(dt); if (pose) applyPose(knight, pose, poseW); };
  ascii.collect();
  window.__ready = true;
}

const PHASE = { night: 0.02, dawn: 0.26, day: 0.45, dusk: 0.74 };
const v3 = (a) => new THREE.Vector3(...a);

// spec: { time, knight: {x, z, yaw, clip, clipT, pose, poseW, rootLift, sword}, cam: {pos, look, fov, rel},
//         fx: {petals, clouds, fireflies, flash, gust}, raw, label, sub, ui }
window.shot = async (spec) => {
  const k = spec.knight || {};
  ascii.ascii = !spec.raw;
  knight.locked = true;
  knight.pos.set(k.x ?? NODES[0].x, k.z ?? NODES[0].z);
  knight.yaw = k.yaw ?? Math.PI;
  knight.spin = 0;
  knight.cape.ready = false;

  // clip at a given time
  knight.mixer.stopAllAction();
  const act = knight.action(k.clip || 'parado');
  act.reset(); act.setLoop(THREE.LoopRepeat, Infinity); act.enabled = true; act.setEffectiveWeight(1); act.play();
  act.time = k.clipT ?? 0;
  knight.current = act;
  pose = k.pose ? (typeof k.pose === 'string' ? POSES[k.pose] : k.pose) : null;
  poseW = k.poseW ?? 1;
  if (!pose) clearPose(knight);

  // sword state
  const sw = k.sword || 'stone';
  stoneSword.visible = sw === 'stone';
  knight.handSword.visible = sw === 'hand';
  knight.backSword.visible = sw === 'back';

  // time of day, held
  const p = typeof spec.time === 'number' ? spec.time : PHASE[spec.time || 'night'];
  dayNight.mode = 'auto'; dayNight.p = p;

  if (spec.fx?.glint === true) spec.fx.glint = { pos: [STONE.x, STONE.y + 0.36, STONE.z], size: 0.75 };
  extras.set(spec.fx || {}, knight, p);
  burst.visible = false; burstLight.intensity = 0;
  if (spec.fx?.flash) {
    burst.visible = true; burst.position.set(STONE.x, STONE.y + 0.6, STONE.z); burst.scale.setScalar(spec.fx.flash);
    burstLight.position.copy(burst.position).y += 0.8; burstLight.intensity = spec.fx.flashLight ?? 30;
    burstMat.opacity = 0.35 * Math.max(0, 1 - spec.fx.flash / 2.6);
  }
  if (spec.fx?.gust) knight.windGust(spec.fx.gust);

  // settle the cloth and the world for a short simulated time
  const steps = spec.settle ?? 45, dt = 1 / 30;
  let t = spec.t0 ?? 6;
  for (let i = 0; i < steps; i++) {
    act.time = (k.clipT ?? 0); // hold the clip on its frame
    knight.update(dt);
    dayNight.update(0, knight.group.position);
    SHARED.uKnight.value.copy(knight.group.position);
    world.update(dt, (t += dt));
    extras.update(dt, t);
  }

  // camera: positions relative to the knight unless rel === false
  const kp = knight.group.position.clone();
  const c = spec.cam || {};
  const rel = c.rel !== false;
  camera.fov = c.fov ?? CONFIG.camera.fov;
  camera.up.set(...(c.up || [0, 1, 0]));
  camera.position.copy(rel ? kp.clone().add(v3(c.pos)) : v3(c.pos));
  camera.lookAt(rel ? kp.clone().add(v3(c.look)) : v3(c.look));
  if (c.roll) camera.rotateZ(c.roll);
  camera.updateProjectionMatrix();

  composer.render(dt);
  document.getElementById('label').innerHTML = spec.label ? `<b>${spec.label}</b>${spec.sub ? `<span>${spec.sub}</span>` : ''}` : '';
  document.getElementById('label').style.display = spec.label ? '' : 'none';
  document.getElementById('ui').innerHTML = spec.ui || '';
  await new Promise((r) => requestAnimationFrame(() => r()));
  return { knight: kp.toArray(), stone: STONE.toArray() };
};

window.__bones = () => {
  const out = [];
  knight.root.traverse((o) => { if (o.isBone) out.push(o.name); });
  return { bones: out, clips: Object.keys(knight.clips) };
};

boot().catch((e) => { console.error(e); window.__error = String(e.stack || e); });

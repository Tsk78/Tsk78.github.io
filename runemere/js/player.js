// The reader: the main site's ronin hero (../../js/knight.js Knight3D, dressed
// by ../../js/ronin.js: kasa, katana, lacquered armour, the sash; the body
// language of ../../js/poses.js BodyLayer; the blade trail of ../../js/trail.js)
// walking the valley. Click or tap the ground to walk there, WASD / arrows to
// steer (camera-relative), Shift to run (plan §6.1). Collisions: deep water,
// cliffs, landmark colliders, the map edge.
//
// The root modules are imported, not copied. Knight3D.update() walks the main
// site's road graph on its own height field, so it is not called here: this
// file moves the reader over Runemere's terrain and runs the same per-frame
// pieces in the same order (clips with hit-stop, stance, body layer, the cut,
// the sash). BodyLayer's foot planting is pointed at Runemere's ground.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Knight3D, CLIP } from '../../js/knight.js';
import { stanceRonin, updateRonin, Sash, RM as RONIN_MAT } from '../../js/ronin.js';

const WALK = 2.0, RUN = 5.0, FAST = 7.5;   // m/s (plan free roam: walk 5, run 9; the rig's stride reads best a little slower)
// ground speed of each locomotion clip at 1x on this rig (m/s, measured on the main site)
const CLIP_SPEED = { andar: 1.76, ual_jog: 2.8, correr: 3.3 };
const angleLerp = (a, b, t) => { let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; };
const _wind = new THREE.Vector3();

// Runemere's ronin wears the reference's colours (docs/plans/runemere-dusk-look):
// navy-blue lacquered armour printed with dense small pale stitch glyphs, a
// dark navy hakama hatched with pale strokes, a woven kasa in dark golden-brown
// straw with gold strokes (not cream), a red waist band, and a red scarf
// wrapped at the neck with one short tail thrown over a shoulder. Glyph sets
// follow (js/ronin.js KIND): the plate prints - = # rows instead of 0 8 &
// digits, like laced scales, in a pale ink (main.js heroGlyphs reads `ink`),
// on a finer cell (`cell`, a multiple of heroGlyphs' cell) so the stitches
// sit close; the scarf is solid cord red (no glyph reads as a digit on it).
// [colour, emissive, glyph kind or null to keep, ink (main.js uSgInk), cell, ink brightness (uSgInkBr); the last three optional]
const HERO_COLOURS = {
  kasa: [0xa87632, 0x2a1a08, 1, 0.9, undefined, 1.2], kasaRing: [0xb4803a, 0x2c1c0a, 1, 0.9, undefined, 1.2],
  steel: [0x1c2a5c, 0x060a1c, 6, -0.6, 0.85, 1.6], lacquerPlate: [0x1a2858, 0x060a1c, 6, -0.6, 0.85, 1.6], lacquer: [0x18244e, 0x050818, 6, -0.6, 0.85, 1.6], iron: [0x1e2c60, 0x060a1c, 6, -0.6, 0.85, 1.6],
  engrave: [0xc8362a, 0x4a0e08, 6],
  sash: [0xc41e18, 0x3a0604, 4],   // the hip sash solid red like the scarf (its cloth glyphs read as "s" / "2" from behind)
  trim: [0x34509c, 0x0a1238, null, -0.3, 0.8],
  chain: [0x22388a, 0x0a1440, 5, 0.1], mail: [0x1c3280, 0x08123a, 5, 0.1],
  hakama: [0x2a44a0, 0x0a1438, 1, -0.3, 0.8], hakamaLeg: [0x28419a, 0x091336, 1, -0.3, 0.8],
};
// matte straw: the kasa's top is seen at a grazing angle with the low dusk sun
// ahead, and the standard material's specular lobe there washed any straw
// colour out to cream; a physical material with no specular keeps it brown
function matteStraw(x) {
  const m = new THREE.MeshPhysicalMaterial({ name: x.name, color: x.color, emissive: x.emissive, roughness: 1, metalness: 0, vertexColors: x.vertexColors, specularIntensity: 0 });
  m.userData = { ...x.userData };
  return m;
}
function dressColours(root) {
  const seen = new Set();
  root.traverse((m) => {
    if (!m.isMesh) return;
    if (m.name === 'Kasa' && Array.isArray(m.material)) m.material = m.material.map(matteStraw);
    for (const x of [].concat(m.material)) {
      if (!x || seen.has(x) || !x.color) continue;
      seen.add(x);
      const c = HERO_COLOURS[x.name];
      if (!c) continue;
      x.color.setHex(c[0]); if (x.emissive) x.emissive.setHex(c[1]);
      if (c[2] !== null) x.userData.sgKind = c[2];
      if (c[3] !== undefined) x.userData.rmInk = c[3];
      if (c[4] !== undefined) x.userData.rmCell = c[4];
      if (c[5] !== undefined) x.userData.rmInkBr = c[5];
    }
  });
}

// the red scarf (the reference): a thick roll wrapped round the neck and one
// short tail from a knot at the side of the neck, thrown back over the
// shoulder, simulated like the hip sash. Solid cord red (kind 4): on a ribbon
// this narrow any cloth glyph prints a single big character (it read as "2").
function addScarf(k) {
  const neck = k.bone('Pescoco');
  if (!neck) return null;
  const mat = RONIN_MAT.sash.clone(); mat.name = 'scarf'; mat.color.setHex(0xc41e18); mat.emissive.setHex(0x3a0604); mat.userData.sgKind = 4;
  const roll = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.045, 6, 16), mat);
  roll.geometry.rotateX(Math.PI / 2);
  roll.scale.set(1.08, 1, 1.15);
  k.attach('Pescoco', roll, { y: 0.0, fwd: -0.005, faceFwd: true });
  roll.userData.fine = true;
  const tails = [new Sash(7, 0.12, 0.3, mat, 0.6)];
  for (const t of tails) { t.mesh.userData.fine = true; k.extras.add(t.mesh); }
  return { neck, tails, frame: k.frame(neck), chest: k.bone('Peito') };
}
const _pin = new THREE.Vector3(), _side = new THREE.Vector3(), _c = new THREE.Vector3(), _air = new THREE.Vector3();
function stepScarf(k, sc, dt, wind) {
  const { up, r, f, s } = sc.frame;
  const fw = new THREE.Vector3(Math.sin(k.group.rotation.y), 0, Math.cos(k.group.rotation.y));
  sc.chest.getWorldPosition(_c);
  _air.set(wind.x + fw.x, wind.y * 0.6, wind.z + fw.z);
  _side.copy(f).transformDirection(sc.neck.matrixWorld);
  // the knot over the right shoulder, the tail lying back across it
  const pin = sc.neck.localToWorld(_pin.copy(up).multiplyScalar(0.01 * s).addScaledVector(r, 0.11 * s).addScaledVector(f, -0.03 * s));
  sc.tails[0].step(dt, pin, _side, _air, { c: _c, f: fw, ground: k.group.position.y, lim: -0.19 });
}

export class Player {
  constructor({ terrain, landmarks }) {
    this.terrain = terrain; this.landmarks = landmarks;
    // the reader's group sits at the world origin; the hero's own group and its
    // world-space parts (sash, trail) live inside it at world coordinates
    this.object = new THREE.Group(); this.object.name = 'reader';
    this.position = new THREE.Vector3();
    this.yaw = 0; this.speed = 0;
    this.path = [];                         // Vector2 (X, Z) waypoints
    this.input = { x: 0, z: 0, run: false };
    this.locked = false;
    this.ready = false;
    this.lookTargets = null;                // () => Vector3[]: lanterns and landmarks he glances at
    // a simple stand-in until the rig loads (and if it fails)
    const stand = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.2, 4, 8), new THREE.MeshStandardMaterial({ color: 0xc8c2b4, roughness: 0.8 }));
    stand.castShadow = true; stand.userData.fine = true;
    this.stand = stand; this.object.add(stand);
  }

  async load(manager) {
    // knight.js asks for 'assets/knight/knight.glb': resolve it from the repo root
    const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
    loader.setPath(new URL('../../', import.meta.url).href);
    const k = await new Knight3D().load(loader);
    this.k = k;
    this.root = k.root;
    k.body.ground = (x, z) => this.terrain.walkHeightAt(x, z, this.position.y);
    k.body.targets = [];
    dressColours(k.group); if (k.extras) dressColours(k.extras);
    this.scarf = addScarf(k);
    this.object.remove(this.stand);
    this.object.add(k.group, k.extras);
    this.runClip = k.clips.ual_jog ? 'ual_jog' : CLIP.run;
    this.ready = true;
    this.place();
    return this;
  }
  get kasa() { return this.k ? this.k.kasa : null; }
  get cutting() { return !!(this.k && this.k.cutState); }

  // the draw-and-cut (knight.js drawCut): the 'slash' event fires on impact
  drawCut(onDone, opts = {}) {
    if (!this.k || this.locked) { if (onDone) onDone(); return false; }
    return this.k.drawCut(onDone, opts);
  }
  cancelCut() { if (this.k) this.k.cancelCut(); }

  // turn on the spot to face yaw (arriving at a landmark); moving cancels it
  turnTo(yaw) { this.turnTarget = yaw; }
  get facingError() { return this.turnTarget === undefined || this.turnTarget === null ? 0 : Math.abs(angleLerp(this.yaw, this.turnTarget, 1) - this.yaw); }

  setVisible(v) { this.object.visible = v; }
  teleport(X, Z, yaw) {
    this.position.set(X, this.terrain.walkHeightAt(X, Z), Z);
    if (yaw !== undefined) this.yaw = yaw;
    this.path = []; this.speed = 0;
    this.place();
  }
  moveTo(X, Z, fast = false) {
    this.path = [new THREE.Vector2(X, Z)]; this.fast = fast;
  }
  stop() { this.path = []; }
  get moving() { return this.speed > 0.05; }

  // one step from (x, z) to (nx, nz), sliding along whatever blocks it
  tryMove(nx, nz) {
    const T = this.terrain, p = this.position;
    if (T.canStand(nx, nz, p.y)) { p.x = nx; p.z = nz; return true; }
    if (T.canStand(nx, p.z, p.y)) { p.x = nx; return true; }
    if (T.canStand(p.x, nz, p.y)) { p.z = nz; return true; }
    return false;
  }

  place() {
    const g = this.k ? this.k.group : this.stand;
    g.position.copy(this.position);
    if (!this.k) g.position.y += 0.88;
    g.rotation.y = this.yaw;
    g.updateMatrixWorld(true);
  }

  locomotion(dt, moving) {
    const k = this.k;
    if (!k) return;
    if (moving && this.speed > 0.1) {
      const clip = this.speed > 4.2 ? CLIP.run : this.speed > 2.6 ? this.runClip : CLIP.walk;
      k.fadeTo(clip, 0.25, { timeScale: this.speed / CLIP_SPEED[clip] });
    } else if (!k.cutState && k.current !== k.action(CLIP.idle)) k.fadeTo('idle', 0.35);
  }

  update(dt) {
    const k = this.k;
    // hit-stop: the clips and the cut's clock hold still for a beat on impact
    let mdt = dt;
    if (k) {
      if (k.hitstop > 0) { k.hitstop -= dt; mdt = 0; }
      k.pose.before(); k.mixer.update(mdt); k.pose.after(dt);
    }
    const il = Math.hypot(this.input.x, this.input.z);
    if (k && k.cutState && (this.locked || il > 0.01 || this.path.length)) k.cancelCut();
    let moving = false;
    if (!this.locked && il > 0.01) {
      this.path = [];
      const dx = this.input.x / il, dz = this.input.z / il;
      this.speed += ((this.input.run ? RUN : WALK) - this.speed) * Math.min(1, dt * 5);
      const step = this.speed * dt;
      moving = this.tryMove(this.position.x + dx * step, this.position.z + dz * step);
      this.yaw = angleLerp(this.yaw, Math.atan2(dx, dz), Math.min(1, dt * 10));
    } else if (!this.locked && this.path.length) {
      const q = this.path[0];
      const ddx = q.x - this.position.x, ddz = q.y - this.position.z, d = Math.hypot(ddx, ddz);
      const want = d > 30 ? (this.fast ? FAST : RUN) : d > 6 ? RUN * 0.8 : WALK;
      const target = d < 1.2 ? Math.max(0.8, d * 1.5) : want;
      this.speed += (target - this.speed) * Math.min(1, dt * 4);
      const step = Math.min(d, this.speed * dt);
      if (d < 0.15) { this.path.shift(); }
      else {
        moving = this.tryMove(this.position.x + (ddx / d) * step, this.position.z + (ddz / d) * step);
        this.yaw = angleLerp(this.yaw, Math.atan2(ddx, ddz), Math.min(1, dt * 9));
        if (!moving) { this.stuck = (this.stuck || 0) + dt; if (this.stuck > 0.4) { this.path = []; this.stuck = 0; } } else this.stuck = 0;
      }
    }
    if (!moving) this.speed = Math.max(0, this.speed - dt * 12);
    if (moving || this.locked) this.turnTarget = null;
    else if (this.turnTarget !== null && this.turnTarget !== undefined) {
      this.yaw = angleLerp(this.yaw, this.turnTarget, Math.min(1, dt * 5));
      if (Math.abs(angleLerp(this.yaw, this.turnTarget, 1) - this.yaw) < 0.02) this.turnTarget = null;
    }
    this.locomotion(dt, moving);
    // feet on the ground (or a deck), eased so steps up and down don't snap
    const gy = this.terrain.walkHeightAt(this.position.x, this.position.z, this.position.y);
    this.position.y += (gy - this.position.y) * Math.min(1, dt * 14);
    this.place();
    if (!k) return;
    // the body language, in Knight3D.update()'s order
    k.locked = this.locked;
    k.speed = this.speed;
    if (this.lookTargets && (!this.targetsAt || performance.now() - this.targetsAt > 3000)) {
      this.targetsAt = performance.now();
      k.body.targets = this.lookTargets();
    }
    stanceRonin(k, dt, false);
    k.body.update(dt, { speed: this.speed, yaw: k.group.rotation.y, lying: false, cutting: !!k.cutState });
    k.updateCut(mdt);
    // the scene's wind (as the main site), the sash trails by its own drag
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), t = performance.now() / 1000;
    k.gust = Math.max(0, k.gust - dt * 1.2);
    _wind.set(Math.sin(t * 1.3) * 1.2 - fx * (1 + k.gust * 14), k.gust * 10, Math.cos(t * 0.9) * 0.8 - fz * (1 + k.gust * 14));
    updateRonin(k, dt, false, _wind);
    if (this.scarf) stepScarf(k, this.scarf, dt, _wind);
  }
}

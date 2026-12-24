import * as THREE from 'three';
import { lin } from './palette.js';
import { heightAt, riverX, RIVER_HW, NODES, BRIDGE, onBridge } from './world.js';
import { PoseLayer, reach } from './poses.js';
import { dressRonin, updateRonin } from './ronin.js';

// The knight is an adult human rig (CC0 "Scitizia: people", piloto_h01) with
// plate armour, a cloth cape and a greatsword built here and bolted to its
// bones. Plate armour is rigid, so rigid parts per bone read naturally.
//
// Bone names (Portuguese): Quadril hips, Coluna spine, Peito chest, Pescoco
// neck, Cabeca head, Ombro shoulder, Braco upper arm, Antebraco forearm, Mao
// hand, Coxa thigh, Canela shin, Pe foot. _E = left, _D = right. Every bone's
// local +Y points toward its child.

// rim light (look v2): a view-facing fresnel term added as emission on every
// knight surface, so his silhouette separates from the dark world behind him.
// One shared uniform: RIM.value = 0 turns it off (the old look).
export const RIM = { value: 0 };
const RIM_COL = { value: lin('bone').multiplyScalar(1.24) };   // bone rim: the outline keeps its ink at night
function addRim(mat) {
  if (!mat || mat.userData.rim || !mat.isMeshStandardMaterial) return;
  mat.userData.rim = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uRim = RIM; sh.uniforms.uRimCol = RIM_COL;
    sh.fragmentShader = 'uniform float uRim; uniform vec3 uRimCol;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      { float fr = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        totalEmissiveRadiance += uRimCol * uRim * pow(fr, 4.0); }`);
  };
  mat.customProgramCacheKey = () => 'rim';
  mat.needsUpdate = true;
}

export const CLIP = { idle: 'parado', walk: 'andar', run: 'correr', strain: 'empurrar', raise: 'torcer', jump: 'comemorar', point: 'apontar', wave: 'acenar' };
const WALK = 1.7, RUN = 3.9, FAST = 5.2;           // m/s (at 1x the walk clip covers 1.76 m/s on this knight, measured; the run 3.3)
const HEIGHT = 1.86;
// The Blender-built knight (assets/knight/knight.glb, rebuilt by
// tools/knight/build.sh) is the default; ?model=code brings back the
// code-built armour on the plain rig. Same skeleton and clips either way.
const USE_GLB = !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('model') === 'code');
// The hero is the ronin (js/ronin.js: kasa, katana, lacquered armour) dressed
// over the GLB knight; ?hero=knight brings back the knight as built.
export const RONIN = USE_GLB && !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('hero') === 'knight');
const RIG_HEIGHT = 1.82;               // body.glb, feet to crown of the head

function angleLerp(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// ground height under the knight, with the bridge deck over the river
export function walkHeight(x, z) {
  if (onBridge(x, z, 0.3)) {
    const { s } = BRIDGE.local(x, z);
    return Math.max(heightAt(x, z), BRIDGE.deck(Math.max(-BRIDGE.L / 2, Math.min(BRIDGE.L / 2, s))));
  }
  return heightAt(x, z);
}

// ------------------------------------------------------------------ materials
const M = {
  steel: new THREE.MeshStandardMaterial({ color: 0xa3acbd, metalness: 0.3, roughness: 0.4, emissive: 0x1e2534 }),
  steelDark: new THREE.MeshStandardMaterial({ color: 0x6b7385, metalness: 0.3, roughness: 0.5, emissive: 0x111621 }),
  mail: new THREE.MeshStandardMaterial({ color: 0x24272f, metalness: 0.2, roughness: 0.8 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xe8b450, metalness: 0.5, roughness: 0.3, emissive: 0x5a3a00 }),
  crimson: new THREE.MeshStandardMaterial({ color: 0xb01a30, roughness: 0.85, emissive: 0x3a050c, side: THREE.DoubleSide }),
  leather: new THREE.MeshStandardMaterial({ color: 0x4a2c1c, roughness: 0.9 }),
  blade: new THREE.MeshStandardMaterial({ color: 0xc9d2e0, metalness: 0.5, roughness: 0.25, emissive: 0x1a2030 }),
};

// ------------------------------------------------------------------ sword
// Greatsword along +Y: grip centred on the origin, blade upward.
export const BLADE_LEN = 0.92;
export function makeSword() {
  const g = new THREE.Group();
  const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.026, BLADE_LEN, 4, 1), M.blade);
  blade.scale.z = 0.28; blade.rotation.y = Math.PI / 4;
  blade.position.y = 0.12 + BLADE_LEN / 2;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.06, 4), M.blade);
  tip.position.y = 0.12 + BLADE_LEN + 0.03; tip.scale.z = 0.28; tip.rotation.y = Math.PI / 4;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.04), M.gold); guard.position.y = 0.11;
  for (const s of [-1, 1]) { const q = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.06, 6), M.gold); q.position.set(s * 0.14, 0.13, 0); q.rotation.z = -s * 0.5; g.add(q); }
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.2, 8), M.leather);
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), M.gold); pommel.position.y = -0.11;
  g.add(blade, tip, guard, grip, pommel);
  g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  g.userData.tip = new THREE.Vector3(0, 0.12 + BLADE_LEN + 0.06, 0);
  return g;
}

// ------------------------------------------------------------------ cape cloth
class Cape {
  // twoSided: a second, reversed layer of faces instead of a DoubleSide
  // material, so the back also shows in the ASCII pass's (single-sided) mask
  constructor(cols = 6, rows = 9, width = 0.44, length = 1.02, mat = M.crimson, twoSided = false) {
    this.cols = cols; this.rows = rows; this.dx = width / (cols - 1); this.dy = length / (rows - 1);
    const n = cols * rows;
    this.n = n; this.twoSided = twoSided;
    this.p = new Float32Array(n * 3); this.q = new Float32Array(n * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3 * (twoSided ? 2 : 1)), 3));
    const idx = [];
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c; idx.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
      if (twoSided) idx.push(n + a, n + a + 1, n + a + cols, n + a + 1, n + a + cols + 1, n + a + cols);
    }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.ready = false;
  }
  pin(i, v) { this.p.set([v.x, v.y, v.z], i * 3); this.q.set([v.x, v.y, v.z], i * 3); }
  step(dt, pins, body, wind) {
    const { cols, rows, p, q } = this;
    // teleports or sudden turns: start the cloth again instead of whipping
    if (this.ready && Math.hypot(pins[0].x - p[0], pins[0].y - p[1], pins[0].z - p[2]) > 0.5) this.ready = false;
    if (!this.ready) {
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const v = pins[c].clone(); v.y -= r * this.dy; this.pin(r * cols + c, v);
      }
      this.ready = true;
    }
    const h = Math.min(dt, 1 / 30), g = -9.8 * h * h;
    for (let i = cols; i < cols * rows; i++) {
      const k = i * 3, w = i / (cols * rows);
      const ax = [wind.x, wind.y, wind.z];
      for (let a = 0; a < 3; a++) {
        const v = (p[k + a] - q[k + a]) * 0.965;
        q[k + a] = p[k + a];
        p[k + a] += v + (a === 1 ? g : 0) + ax[a] * h * h * w;
      }
    }
    for (let c = 0; c < cols; c++) this.pin(c, pins[c]);
    const fix = (i, j, rest) => {
      const a = i * 3, b = j * 3;
      const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
      const d = Math.hypot(dx, dy, dz) || 1, f = (d - rest) / d;
      const wa = i < cols ? 0 : 1, wb = j < cols ? 0 : 1, s = wa + wb || 1;
      p[a] += dx * f * wa / s; p[a + 1] += dy * f * wa / s; p[a + 2] += dz * f * wa / s;
      p[b] -= dx * f * wb / s; p[b + 1] -= dy * f * wb / s; p[b + 2] -= dz * f * wb / s;
    };
    for (let it = 0; it < 4; it++) {
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (c < cols - 1) fix(i, i + 1, this.dx);
        if (r < rows - 1) fix(i, i + cols, this.dy);
      }
      // keep the cloth behind the body and above the ground
      for (let i = cols; i < cols * rows; i++) {
        const k = i * 3;
        const rel = (p[k] - body.c.x) * body.f.x + (p[k + 2] - body.c.z) * body.f.z;
        const lim = (body.lim ?? -0.12) - 0.012 * Math.floor(i / cols);
        if (rel > lim) { p[k] -= (rel - lim) * body.f.x; p[k + 2] -= (rel - lim) * body.f.z; }
        if (p[k + 1] < body.ground + 0.03) p[k + 1] = body.ground + 0.03;
      }
    }
    const pos = this.mesh.geometry.attributes.position.array;
    pos.set(p);
    // ragged hem: pull alternating bottom vertices up a little
    for (let c = 0; c < cols; c += 2) { const k = ((rows - 1) * cols + c) * 3; pos[k + 1] += 0.07; }
    if (this.twoSided) pos.copyWithin(this.n * 3, 0, this.n * 3);
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

// ------------------------------------------------------------------ knight
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _t = new THREE.Vector3(), _p = new THREE.Vector3();
export class Knight3D {
  async load(loader) {
    const gltf = await loader.loadAsync(USE_GLB ? 'assets/knight/knight.glb' : 'assets/knight/body.glb');
    const root = gltf.scene;
    this.root = root;
    this.group = new THREE.Group();
    this.group.add(root);
    this.extras = new THREE.Group();          // world-space parts (the cape)
    this.bone = (n) => root.getObjectByName(n);

    // the body underneath becomes dark chainmail / undersuit
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      if (!USE_GLB) o.material = M.mail;
    });

    this.mixer = new THREE.AnimationMixer(root);
    this.clips = Object.fromEntries(gltf.animations.map((c) => [c.name, c]));
    this.actions = {};
    const idle = this.action(CLIP.idle); idle.play(); this.mixer.update(0.01);
    this.current = idle;

    // normalise height (the GLB's crown and plume would skew a bounding box)
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root, true);
    this.scale = HEIGHT / (USE_GLB ? RIG_HEIGHT : box.max.y - box.min.y);
    root.scale.setScalar(this.scale);
    root.updateMatrixWorld(true);

    if (USE_GLB) this.useModelParts(); else this.buildArmour();
    for (const g of [this.root, this.extras]) g.traverse((m) => { if (m.isMesh && m.userData.fine) [].concat(m.material).forEach(addRim); });

    this.pos = new THREE.Vector2(NODES[0].x, NODES[0].z);
    this.yaw = 0; this.path = []; this.speed = 0;
    this.locked = false;
    this.input = { x: 0, z: 0, run: false };   // keyboard steering (camera-relative)
    this.canStand = () => true;
    this.spin = 0;                 // extra yaw used by the intro twirl
    this.pose = new PoseLayer(root); // procedural poses (lying, getting up) over the clips
    this.grab = { at: null, w: 0, want: 0 };   // both hands on a hilt (intro): see gripAt()
    this.capeMesh = this.ronin ? null : this.root.getObjectByName('Cape');   // knight.glb's skinned cape (the ronin has none)
    this.gust = 0;
    this.lastPos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    return this;
  }

  // the bone's local frame: up = along the bone, f = character forward made
  // orthogonal to it, r = right-hand side
  frame(bone) {
    const q = new THREE.Quaternion(); bone.getWorldQuaternion(q);
    const rq = new THREE.Quaternion(); this.root.getWorldQuaternion(rq);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(rq).applyQuaternion(q.invert()).normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const r = new THREE.Vector3().crossVectors(up, fwd).normalize();
    const f = new THREE.Vector3().crossVectors(r, up).normalize();
    const ws = new THREE.Vector3(); bone.getWorldScale(ws);
    return { up, r, f, s: 1 / ws.x };
  }

  attach(boneName, mesh, { y = 0, fwd = 0, side = 0, faceFwd = false } = {}) {
    const bone = this.bone(boneName);
    const { up, r, f, s } = this.frame(bone);
    if (faceFwd) mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, up, f));
    mesh.scale.multiplyScalar(s);                 // parts are authored in metres
    mesh.position.copy(up).multiplyScalar(y * s).addScaledVector(f, fwd * s).addScaledVector(r, side * s);
    mesh.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    bone.add(mesh);
    return mesh;
  }

  buildArmour() {
    const cyl = (r1, r2, h, mat = M.steel, seg = 10) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
    const box = (x, y, z, mat = M.steel) => new THREE.Mesh(new THREE.BoxGeometry(x, y, z), mat);
    const ball = (r, mat = M.steel, k = 1) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), mat); m.scale.y = k; return m; };
    const grp = (...a) => { const g = new THREE.Group(); if (a.length) g.add(...a); return g; };

    // great helm: barrel with a rounded top, visor ridge, glowing eye slit,
    // breaths, and a gold crown
    {
      const barrel = cyl(0.122, 0.13, 0.25, M.steel, 14);
      const dome = ball(0.122, M.steel, 0.55); dome.position.y = 0.125;
      const ridge = box(0.024, 0.26, 0.03, M.steel); ridge.position.set(0, 0.0, 0.128);
      const slit = box(0.2, 0.016, 0.03, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 0.9, 1.7) }));
      slit.position.set(0, 0.035, 0.122); slit.userData.raw = true;
      const brow = box(0.23, 0.02, 0.05, M.steelDark); brow.position.set(0, 0.055, 0.115);
      const breaths = grp(); for (let i = -2; i <= 2; i++) { const b = box(0.008, 0.04, 0.02, M.steelDark); b.position.set(i * 0.022, -0.05, 0.128); breaths.add(b); }
      const crown = grp();
      crown.add(cyl(0.118, 0.124, 0.035, M.gold, 18));
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2, tall = i % 2 ? 0.055 : 0.09;
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.016, tall, 4), M.gold);
        sp.position.set(Math.sin(a) * 0.12, 0.017 + tall / 2, Math.cos(a) * 0.12); crown.add(sp);
      }
      crown.position.y = 0.16;
      this.attach('Cabeca', grp(barrel, dome, ridge, slit, brow, breaths, crown), { y: 0.1, faceFwd: true });
      this.attach('Pescoco', cyl(0.085, 0.11, 0.08, M.steelDark), { y: 0.05, faceFwd: true }); // gorget
    }
    // cuirass, faulds, tassets, tabard
    {
      const chest = cyl(0.18, 0.162, 0.32, M.steel, 14); chest.scale.z = 0.78;
      const plack = box(0.03, 0.28, 0.04, M.steel); plack.position.set(0, 0, 0.11);
      const belt = cyl(0.152, 0.152, 0.04, M.leather, 14); belt.scale.z = 0.72; belt.position.y = -0.17;
      const buckle = box(0.05, 0.04, 0.02, M.gold); buckle.position.set(0, -0.17, 0.112);
      const strap = box(0.03, 0.42, 0.012, M.leather); strap.position.set(0.02, 0.0, 0.117); strap.rotation.z = 0.62;
      this.attach('Peito', grp(chest, plack, belt, buckle, strap), { y: 0.12, faceFwd: true });
      const fauld = cyl(0.145, 0.155, 0.12, M.steelDark, 14); fauld.scale.z = 0.75;
      this.attach('Coluna', fauld, { y: 0.06, faceFwd: true });
      const skirt = cyl(0.16, 0.2, 0.2, M.steel, 14); skirt.scale.z = 0.8;
      const tabard = box(0.15, 0.42, 0.01, M.crimson); tabard.position.set(0, -0.12, 0.165);
      const tabardB = box(0.18, 0.4, 0.01, M.crimson); tabardB.position.set(0, -0.12, -0.165);
      this.attach('Quadril', grp(skirt, tabard, tabardB), { y: -0.06, faceFwd: true });
    }
    // arms
    for (const s of ['E', 'D']) {
      const paul = grp();
      for (let i = 0; i < 3; i++) { const l = ball(0.11 - i * 0.012, i ? M.steelDark : M.steel, 0.6); l.position.y = -i * 0.045; paul.add(l); }
      this.attach('Braco_' + s, paul, { y: 0.03, faceFwd: true });
      this.attach('Braco_' + s, cyl(0.062, 0.056, 0.25), { y: 0.14 });
      this.attach('Antebraco_' + s, ball(0.058, M.steel), { y: 0.0 });                // couter
      this.attach('Antebraco_' + s, cyl(0.058, 0.048, 0.23), { y: 0.12 });
      this.attach('Mao_' + s, box(0.07, 0.1, 0.09, M.steelDark), { y: 0.05, faceFwd: true });
    }
    // legs
    for (const s of ['E', 'D']) {
      this.attach('Coxa_' + s, cyl(0.092, 0.075, 0.4), { y: 0.2 });
      this.attach('Canela_' + s, ball(0.066, M.steel), { y: 0.0, fwd: 0.02 });          // poleyn
      this.attach('Canela_' + s, cyl(0.07, 0.056, 0.37), { y: 0.19 });
      this.attach('Pe_' + s, box(0.1, 0.07, 0.25, M.steelDark), { y: 0.0, fwd: 0.06, faceFwd: true });
    }

    // sword on the back: grip above the right shoulder, blade down toward
    // the left hip
    this.backSword = makeSword();
    {
      const chest = this.bone('Peito');
      const { up, r, f, s } = this.frame(chest);
      const bladeDir = up.clone().multiplyScalar(-1).addScaledVector(r, 0.45).normalize();   // r points to the character's left
      this.backSword.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), bladeDir);
      this.backSword.scale.setScalar(s);
      this.backSword.position.copy(up).multiplyScalar(0.36 * s).addScaledVector(f, -0.17 * s).addScaledVector(r, -0.13 * s);
      chest.add(this.backSword);
    }
    this.handSword = makeSword();
    this.handSword.visible = false;
    this.attach('Mao_D', this.handSword, { y: 0.07 });
    this.tipLocal = this.handSword.userData.tip.clone();

    this.cape = new Cape();
    this.extras.add(this.cape.mesh);
    // finer ASCII grid for everything that is the knight
    for (const g of [this.root, this.extras]) g.traverse((m) => { if (m.isMesh && !m.userData.raw) m.userData.fine = true; });
  }

  // knight.glb carries its own armour, cape and swords
  useModelParts() {
    this.backSword = this.root.getObjectByName('Sword_Back');
    this.handSword = this.root.getObjectByName('Sword_Hand');
    this.handSword.visible = false;
    // the export left the hand sword a metre down the arm from Mao_D; seat its
    // grip in the fist, blade along the hand (as build_knight.py meant, and as
    // the code-built knight does)
    this.handSword.position.set(0, 0.07, 0); this.handSword.quaternion.identity();
    const tip = this.root.getObjectByName('Sword_Tip');
    this.tipLocal = tip ? tip.position.clone() : new THREE.Vector3(0, 1.1, 0);
    this.root.traverse((m) => {
      if (!m.isMesh) return;
      // emissive parts (none in the silver build) keep their real colour through the ASCII pass
      if (/^glow/.test(m.material.name)) m.userData.raw = true;
      else m.userData.fine = true;
    });
    // the site has no environment map, so fully metallic plate renders near
    // black: give it a diffuse silver base and keep the trims brighter
    const lift = { steel: [0x8a9098, 0x15181d], edge: [0xc8ccd2, 0x262a30], engrave: [0xc8ccd2, 0x262a30],
      chain: [0x4a4d52, 0x0b0c0e], mail: [0x24272f, 0x07080b] };
    const seen = new Set();
    this.root.traverse((m) => {
      if (!m.isMesh || seen.has(m.material) || !lift[m.material.name]) return;
      seen.add(m.material);
      const [c, e] = lift[m.material.name];
      m.material.color.setHex(c); m.material.emissive.setHex(e); m.material.metalness = 0.3;
    });
    if (RONIN) dressRonin(this, Cape);
  }

  action(name) {
    if (!this.actions[name]) this.actions[name] = this.mixer.clipAction(this.clips[name]);
    return this.actions[name];
  }

  fadeTo(name, dur = 0.25, { once = false, timeScale = 1 } = {}) {
    const next = this.action(CLIP[name] || name);
    if (next === this.current && !once) { next.timeScale = timeScale; return next; }
    next.reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = once;
    next.timeScale = timeScale;
    next.enabled = true;
    next.play();
    if (this.current) this.current.crossFadeTo(next, dur, false);
    this.current = next;
    return next;
  }

  swordTip(out = new THREE.Vector3()) { return this.handSword.localToWorld(out.copy(this.tipLocal)); }

  setPath(points, fast = false) { this.path = points.map((p) => p.clone()); this.fast = fast; }
  get moving() { return this.path.length > 0; }
  remaining() {
    let d = 0, p = this.pos;
    for (const q of this.path) { d += p.distanceTo(q); p = q; }
    return d;
  }
  windGust(a = 1) { this.gust = Math.max(this.gust, a); }
  // put both hands on a hilt at a world point (null lets go); blends over `dur`
  gripAt(point, dur = 0.3) { if (point) this.grab.at = point.clone(); this.grab.want = point ? 1 : 0; this.grab.dur = dur; }

  // a procedural pose blending through the ground (sitting up, kneeling):
  // lift the whole skeleton until feet and knees clear it
  keepAboveGround() {
    let lift = 0;
    for (const [n, clear] of [['Pe_E', 0.07], ['Pe_D', 0.07], ['Canela_E', 0.06], ['Canela_D', 0.06]]) {
      const v = this.bone(n).getWorldPosition(_v);
      lift = Math.max(lift, heightAt(v.x, v.z) + clear - v.y);
    }
    if (lift > 0) { this.root.position.y += lift; this.root.updateMatrixWorld(true); }
  }
  holdHilt(dt) {
    const g = this.grab;
    g.w += Math.sign(g.want - g.w) * Math.min(Math.abs(g.want - g.w), dt / (g.dur || 0.3));
    if (g.w <= 0 || !g.at) return;
    const w = g.w * g.w * (3 - 2 * g.w);
    // right hand by the guard, left above it; wrists sit a hand's width short of the grip
    const toMe = _v.set(this.group.position.x - g.at.x, 0, this.group.position.z - g.at.z).normalize();
    const side = _v2.set(Math.cos(this.group.rotation.y), 0, -Math.sin(this.group.rotation.y));   // his left
    for (const [s, dy, sx] of [['D', -0.05, -1], ['E', 0.05, 1]]) {
      const t = _t.copy(g.at).addScaledVector(toMe, 0.07).addScaledVector(side, 0.035 * sx); t.y += dy;
      const elbow = this.bone('Antebraco_' + s).getWorldPosition(_p).addScaledVector(side, 0.25 * sx); elbow.y -= 0.3;
      reach(this.bone('Braco_' + s), this.bone('Antebraco_' + s), this.bone('Mao_' + s), t, elbow, w);
    }
  }

  update(dt) {
    this.pose.before();
    this.mixer.update(dt);
    this.pose.after(dt);
    const il = Math.hypot(this.input.x, this.input.z);
    if (!this.locked && il > 0) {
      // keyboard: walk (Shift runs) toward the held direction, sliding along obstacles
      this.path = [];
      const dx = this.input.x / il, dz = this.input.z / il;
      this.speed += ((this.input.run ? RUN : WALK) - this.speed) * Math.min(1, dt * 5);
      const step = this.speed * dt;
      const nx = this.pos.x + dx * step, nz = this.pos.y + dz * step;
      if (this.canStand(nx, nz)) this.pos.set(nx, nz);
      else if (this.canStand(nx, this.pos.y)) this.pos.x = nx;
      else if (this.canStand(this.pos.x, nz)) this.pos.y = nz;
      this.yaw = angleLerp(this.yaw, Math.atan2(dx, dz), Math.min(1, dt * 10));
      const running = this.speed > 2.6;
      this.fadeTo(running ? 'run' : 'walk', 0.25, { timeScale: running ? this.speed / 3.3 : this.speed / 1.76 });
    } else if (!this.locked) {
      if (this.path.length) {
        const rem = this.remaining();
        const want = rem > 8 ? (this.fast ? FAST : RUN) : WALK;
        const target = rem < 1.0 ? Math.max(0.8, rem * 1.6) : want;
        this.speed += (target - this.speed) * Math.min(1, dt * 4);
        let step = this.speed * dt;
        while (step > 0 && this.path.length) {
          const q = this.path[0], d = this.pos.distanceTo(q);
          if (d <= step) { this.pos.copy(q); this.path.shift(); step -= d; }
          else {
            const dir = q.clone().sub(this.pos).normalize();
            this.pos.addScaledVector(dir, step); step = 0;
            this.yaw = angleLerp(this.yaw, Math.atan2(dir.x, dir.y), Math.min(1, dt * 9));
          }
        }
        const running = this.speed > 2.6;
        this.fadeTo(running ? 'run' : 'walk', 0.3, { timeScale: running ? this.speed / 3.3 : this.speed / 1.76 });
        if (!this.path.length) this.speed = 0;
      } else if (this.current !== this.action(CLIP.idle)) {
        this.speed = 0;
        this.fadeTo('idle', 0.35);
      }
    }
    this.group.position.set(this.pos.x, walkHeight(this.pos.x, this.pos.y), this.pos.y);
    this.group.rotation.y = this.yaw + this.spin;
    this.group.updateMatrixWorld(true);
    if (this.pose.active) this.keepAboveGround();
    this.holdHilt(dt);

    // lying flat (intro) he is on top of the cape: hide it; the cloth starts
    // again from his shoulders once he sits up
    const lying = this.root.rotation.x < -0.6;
    if (this.capeMesh) this.capeMesh.visible = !lying;
    const fw = new THREE.Vector3(Math.sin(this.group.rotation.y), 0, Math.cos(this.group.rotation.y));
    this.gust = Math.max(0, this.gust - dt * 1.2);
    const t = performance.now() / 1000;
    const wind = new THREE.Vector3(Math.sin(t * 1.3) * 1.2 - fw.x * (1 + this.gust * 14), this.gust * 10, Math.cos(t * 0.9) * 0.8 - fw.z * (1 + this.gust * 14));
    if (this.ronin) updateRonin(this, dt, lying, wind);
    // cape: pinned across the shoulder blades, simulated in world space
    if (!this.cape) return;
    this.cape.mesh.visible = !lying;
    if (lying) this.cape.ready = false;
    const chest = this.bone('Peito');
    if (!this.capeFrame) this.capeFrame = this.frame(chest);
    const { up, r, f, s } = this.capeFrame;
    const pins = [];
    for (let c = 0; c < this.cape.cols; c++) {
      const x = (c / (this.cape.cols - 1) - 0.5) * 0.36;
      pins.push(chest.localToWorld(up.clone().multiplyScalar(0.27 * s).addScaledVector(r, x * s).addScaledVector(f, -0.13 * s)));
    }
    const c0 = chest.getWorldPosition(new THREE.Vector3());
    this.cape.step(dt, pins, { c: c0, f: fw, ground: this.group.position.y }, wind);
  }
}

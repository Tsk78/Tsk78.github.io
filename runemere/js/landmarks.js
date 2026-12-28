// Landmark registry (plan §7.2) and loader. Each slot shows a blockout until
// models/<model>.glb and models/<model>.json both exist; then the real model
// replaces it. The manifest format is in runemere/README.md.
import * as THREE from 'three';
import { toWorld, facingToYaw, PLOTS, ROW, STOPS } from './geo.js';
import { GU } from './glyphs.js';
import { standIns } from '../../js/lite.js';

// By day the props and landmarks were flat black shapes with a few pale marks
// (holes in the frame); the reference has nothing pure black, its dark things
// are covered in glyphs. The surface glyphs pick their tier and brightness
// from the lit colour, so a dark face in shade printed nothing: this adds a
// little of the material's own colour as light, scaled by the day (none at
// night, where the dark masses are right). k: how much, at full day.
// (the arch's runes are its emission: on it the lift stays low, so the stone
// prints dim dots and dashes and the lit runes still read over them)
const DAY_LIFT = { A: 0.35 };
export function dayLift(root, k = 0.85) {
  const uni = { get value() { return k * (1 - GU.uNight.value); } };
  root.traverse((m) => {
    if (!m.isMesh || m.userData.raw) return;
    for (const mat of [].concat(m.material)) {
      if (!mat || !mat.isMeshStandardMaterial || mat.userData.rmDay || mat.userData.sg) continue;
      mat.userData.rmDay = uni;
      const prev = mat.onBeforeCompile;
      mat.onBeforeCompile = (sh, r) => {
        if (prev) prev(sh, r);
        sh.uniforms.uRmDay = uni;
        sh.fragmentShader = 'uniform float uRmDay;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * uRmDay;');
      };
      const key = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
      mat.customProgramCacheKey = () => key() + '|rmday';
      mat.needsUpdate = true;
    }
  });
}

// id, model, name, stop (A-F or null), plan centre and ground z, facing (deg),
// trigger [x, y, radius] in plan metres (where the reader "arrives")
export const SLOTS = [
  { id: 'A', model: 'waystone', name: 'Waystone Arch', section: 'arrival', x: 70, y: 60, z: 11, facing: 230, trigger: [70, 60, 9] },
  { id: 'B', model: 'hearthstead', name: 'Hearthstead', section: 'about', x: 112, y: 182, z: 4, facing: 300, trigger: [114, 178, 14] },
  { id: 'C', model: 'guildrow', name: 'Guild Row', section: 'projects', x: 178, y: 230, z: 5, facing: 270, trigger: [175, 262, 20] },
  { id: 'pell', model: 'pellyard', name: 'Pell yard', section: null, x: 150, y: 228, z: 5, facing: 0, trigger: [150, 228, 7] },
  { id: 'koi', model: 'koibridge', name: 'Koi Bridge', section: null, x: 284, y: 260, z: 4, facing: 242, trigger: [284, 260, 8] },
  { id: 'D', model: 'chronicle', name: 'Chronicle Tower', section: 'chronicle', x: 330, y: 291, z: 13, facing: 235, trigger: [326, 285, 14] },
  { id: 'E', model: 'moonring', name: 'The Moonring', section: 'skills', x: 410, y: 232, z: 22, facing: 290, trigger: [410, 232, 18] },
  { id: 'F', model: 'beacon', name: 'Beacon Keep', section: 'contact', x: 428, y: 124, z: 33, facing: 180, trigger: [420, 124, 14] },
  { id: 'weir', model: 'weirbridge', name: 'Weir Bridge', section: null, x: 362, y: 104, z: 1, facing: 328, trigger: [362, 104, 8] },
  { id: 'isle', model: 'bellisle', name: 'Isle of the Drowned Bell', section: null, x: 250, y: 170, z: 2, facing: 0, trigger: [250, 170, 10] },
  { id: 'jetty', model: 'jetty', name: 'Hearth jetty', section: null, x: 150, y: 176, z: 1, facing: 0, trigger: [150, 176, 6] },
  { id: 'ink', model: 'inkhold', name: 'Inkhold', section: null, x: 205, y: 342, z: 58, facing: 270, trigger: null },
];
export const STOP_IDS = ['A', 'B', 'C', 'D', 'E', 'F'];

// --------------------------------------------------------------- blockouts
// Grey stand-ins at the right size (plan §4), in the model's own frame:
// metres, Y up, front +Z, origin at the ground contact centre.
const MAT = {
  stone: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.95 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x6b6862, roughness: 0.95 }),
  oak: new THREE.MeshStandardMaterial({ color: 0x8b5a38, roughness: 0.9 }),
  thatch: new THREE.MeshStandardMaterial({ color: 0xb08a4a, roughness: 1 }),
  red: new THREE.MeshStandardMaterial({ color: 0xc8262c, roughness: 0.7, emissive: 0x2a0406 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x4a4a50, roughness: 0.6, metalness: 0.4 }),
};
Object.entries(MAT).forEach(([k, m]) => { m.name = 'blockout_' + k; });

function box(w, h, d, mat, x = 0, y = 0, z = 0, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z); m.rotation.y = ry; return m;
}
function cyl(r0, r1, h, mat, x = 0, y = 0, z = 0, seg = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat);
  m.position.set(x, y + h / 2, z); return m;
}
// gable roof: ridge along local X
function roof(w, d, h, mat, y, x = 0, z = 0, ry = 0) {
  const s = new THREE.Shape(); s.moveTo(-d / 2, 0); s.lineTo(0, h); s.lineTo(d / 2, 0); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
  g.translate(0, 0, -w / 2); g.rotateY(Math.PI / 2);
  const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.rotation.y = ry; return m;
}
const C = (center, size, yaw = 0) => ({ type: 'box', center, size, yaw });

// each returns { group, colliders, walk, lights }
const BLOCKOUTS = {
  waystone() {
    const g = new THREE.Group();
    g.add(box(1.6, 7, 1.2, MAT.stone, -3.2), box(1.6, 7, 1.2, MAT.stone, 3.2), box(8, 1.6, 1.4, MAT.stone, 0, 7));
    return { group: g, colliders: [C([-3.2, 3.5, 0], [1.6, 7, 1.2]), C([3.2, 3.5, 0], [1.6, 7, 1.2])], lights: [{ pos: [-2.6, 2.9, 1.5], role: 'ember', range: 18 }] };
  },
  hearthstead() {
    const g = new THREE.Group();
    g.add(box(10, 1, 7, MAT.dark), box(10, 2.6, 7, MAT.oak, 0, 1), roof(10.6, 7.6, 3.9, MAT.thatch, 3.6));
    g.add(box(1.4, 9, 1.4, MAT.stone, -5.4, 0, 0.6));
    const wheel = cyl(3, 3, 0.6, MAT.oak, 0, 0, 0, 20); wheel.rotation.x = Math.PI / 2; wheel.position.set(1.5, 2.6, -4.6); g.add(wheel);
    return { group: g, colliders: [C([0, 2, 0], [10.4, 4, 7.4]), C([1.5, 2.5, -4.6], [6.4, 5, 1.2])], lights: [{ pos: [2, 2.2, 3.8], role: 'ember', range: 24 }] };
  },
  guildrow() {
    const g = new THREE.Group(), colliders = [];
    PLOTS.forEach((p, i) => {
      const dx = p.x - ROW.cx, dz = -(p.y - ROW.cy);
      const yaw = Math.atan2(-dx, -dz);        // front (+Z) faces the crescent centre
      const shop = new THREE.Group();
      shop.add(box(6, 1, 8, MAT.dark), box(6, 4.2, 8, i % 2 ? MAT.oak : MAT.stone, 0, 1), roof(8.4, 6.4, 2.8, i % 3 ? MAT.thatch : MAT.dark, 5.2, 0, 0, Math.PI / 2));
      shop.add(box(1.2, 0.8, 0.08, MAT.red, 2.2, 3.2, 4.6));   // the hanging sign
      shop.position.set(dx, 0, dz); shop.rotation.y = yaw;
      g.add(shop);
      colliders.push(C([dx, 2.5, dz], [6.2, 5, 8.2], THREE.MathUtils.radToDeg(yaw)));
    });
    // bunting posts at the ends of the street
    return { group: g, colliders, lights: [{ pos: [-3, 2.5, -32], role: 'ember', range: 30 }] };
  },
  pellyard() {
    const g = new THREE.Group();
    g.add(cyl(0.18, 0.2, 1.8, MAT.oak), box(0.9, 0.12, 0.12, MAT.oak, 0, 1.3));
    for (let i = 0; i < 4; i++) g.add(cyl(0.22, 0.22, 1.0, MAT.thatch, -3 + i * 1.6, 0, 3));
    return { group: g, colliders: [C([0, 0.9, 0], [0.5, 1.8, 0.5])] };
  },
  koibridge() {
    const g = new THREE.Group(), N = 10;
    for (let i = 0; i < N; i++) {
      const s0 = -5 + i, y = 0.9 * Math.sin(((s0 + 0.5) / 5 + 1) * Math.PI / 2) - 0.6;
      g.add(box(1.02, 0.25, 2.4, MAT.red, s0 + 0.5, y));
      if (i % 3 === 0) for (const z of [-1.1, 1.1]) g.add(box(0.15, 1.2, 0.15, MAT.red, s0 + 0.5, y, z));
    }
    for (const z of [-1.1, 1.1]) { const r = box(10, 0.12, 0.12, MAT.red, 0, 1.3, z); g.add(r); }
    return { group: g, walk: [C([0, -0.1, 0], [12, 0.2, 2.4])], lights: [{ pos: [-4.8, 1.6, 1.2], role: 'lantern', range: 12 }, { pos: [4.8, 1.6, -1.2], role: 'lantern', range: 12 }] };
  },
  chronicle() {
    const g = new THREE.Group();
    g.add(cyl(4, 4.3, 32, MAT.stone, 0, 0, 0, 20), cyl(0.01, 5, 8, MAT.dark, 0, 32, 0, 20));
    g.add(box(4, 0.4, 3, MAT.oak, 0, 27, -5.2));
    return { group: g, colliders: [C([0, 8, 0], [8.4, 16, 8.4])], lights: [{ pos: [0, 3, 5], role: 'ember', range: 26 }] };
  },
  moonring() {
    const g = new THREE.Group(), colliders = [];
    for (let k = 0; k < 9; k++) {
      const t = (2 * Math.PI * k) / 9 + 0.3, h = 2.5 + ((k * 7) % 5) * 0.42;
      const x = 14 * Math.cos(t), z = -14 * Math.sin(t);
      g.add(box(1.3, h, 0.75, MAT.stone, x, 0, z, -t + Math.PI / 2));
      colliders.push(C([x, h / 2, z], [1.3, h, 0.8], THREE.MathUtils.radToDeg(-t + Math.PI / 2)));
    }
    g.add(box(3, 0.8, 1.5, MAT.dark));
    colliders.push(C([0, 0.4, 0], [3, 0.8, 1.5]));
    return { group: g, colliders, lights: [{ pos: [0, 2, 0], role: 'ember', range: 26 }] };
  },
  beacon() {
    const g = new THREE.Group();
    g.add(box(10, 26, 10, MAT.stone));
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (i === 0 || j === 0 || i === 3 || j === 3) g.add(box(1.2, 1.2, 1.2, MAT.stone, -4.4 + i * 2.93, 26, -4.4 + j * 2.93));
    g.add(box(3, 3, 3, MAT.iron, 0, 26));
    g.add(box(6, 10, 8, MAT.oak, 0, 0, -9));           // rookery on the east side (local -Z)
    g.add(box(2, 6, 0.1, MAT.red, -2.6, 16, 5.1), box(2, 6, 0.1, MAT.red, 2.6, 16, 5.1));   // banners on the west face
    return { group: g, colliders: [C([0, 13, 0], [10.4, 26, 10.4]), C([0, 5, -9], [6.2, 10, 8.2])], lights: [{ pos: [0, 28, 0], role: 'ember', range: 40 }] };
  },
  weirbridge() {
    const g = new THREE.Group();
    g.add(box(12, 0.6, 6, MAT.stone, 0, -0.6));
    for (const z of [-2.8, 2.8]) g.add(box(12, 0.7, 0.4, MAT.stone, 0, 0, z));
    return { group: g, walk: [C([0, -0.1, 0], [14, 0.2, 5.2])], colliders: [C([0, 0.35, -2.8], [12, 0.7, 0.4]), C([0, 0.35, 2.8], [12, 0.7, 0.4])] };
  },
  bellisle() {
    const g = new THREE.Group();
    for (const [x, z] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]]) g.add(box(0.7, 5, 0.7, MAT.stone, x, -0.5, z));
    g.add(box(4.6, 0.6, 4.6, MAT.stone, 0, 4.4), cyl(0.2, 0.6, 1.1, MAT.iron, 0, 3.0));
    return { group: g, colliders: [C([0, 2, 0], [4.4, 5, 4.4])] };
  },
  jetty() {
    const g = new THREE.Group();
    g.add(box(2, 0.2, 13, MAT.oak, 0, -0.2, 6.5));
    for (let i = 0; i < 5; i++) for (const x of [-0.9, 0.9]) g.add(box(0.2, 2.2, 0.2, MAT.oak, x, -2.2, 1 + i * 3));
    return { group: g, walk: [C([0, -0.1, 6.5], [2, 0.2, 13])] };
  },
  inkhold() {
    const g = new THREE.Group();
    const H = [18, 12, 22, 9, 16, 20, 7];
    H.forEach((h, i) => g.add(box(i % 2 ? 9 : 6, h, i % 2 ? 10 : 7, MAT.dark, -24 + i * 8, 0, 0)));
    return { group: g };
  },
};

// ------------------------------------------------------------------ loader
export class Landmarks {
  constructor(ctx) {
    // ctx: { scene, terrain, loader, glyphs(root, glyphOpts), onSlot(event, slot), blockoutOnly }
    this.ctx = ctx;
    this.root = new THREE.Group(); this.root.name = 'landmarks';
    ctx.scene.add(this.root);
    this.list = SLOTS.map((s) => this.makeSlot(s));
    this.colliders = [];      // { slot, inv: Matrix4, half: Vector3 }
    this.walks = [];
    this.list.forEach((s) => this.useBlockout(s));
    // models/index.json lists the models that exist (no 404s for the rest).
    // A listed model's stand-in boxes stay hidden while it loads: they read as
    // black blocks floating over the treeline (Inkhold, on its fell, arrives
    // last); a slot whose model then fails shows its blockout again
    this.index = ctx.blockoutOnly ? Promise.resolve(null)
      : fetch('models/index.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((idx) => {
        this.available = idx && Array.isArray(idx.models) ? new Set(idx.models) : null;
        if (this.available) for (const s of this.list) if (!s.real && s.blockout && this.available.has(s.model)) s.blockout.visible = false;
        return idx;
      });
  }
  showBlockout(slot) { if (slot.blockout) slot.blockout.visible = true; }
  get(id) { return this.list.find((s) => s.id === id || s.model === id) || null; }
  get litCount() { return this.list.filter((s) => s.lit && s.stop).length; }

  makeSlot(def) {
    const position = toWorld(def.x, def.y, def.z);
    const group = new THREE.Group();
    group.name = 'slot_' + def.id;
    group.position.copy(position);
    group.rotation.y = facingToYaw(def.facing);
    this.root.add(group);
    const trig = def.trigger ? { pos: toWorld(def.trigger[0], def.trigger[1], 0), radius: def.trigger[2] } : null;
    if (trig) trig.pos.y = this.ctx.terrain.heightAt(trig.pos.x, trig.pos.z);
    return {
      id: def.id, model: def.model, name: def.name, section: def.section, stop: STOPS[def.id] ? def.id : null,
      plan: { x: def.x, y: def.y, z: def.z }, facing: def.facing, position, yaw: group.rotation.y,
      radius: trig ? trig.radius : 0, trigger: trig, group, manifest: null, real: false, lit: false, inside: false,
      anchors: { interact: [], light: [], camera: [], guide: [] }, lights: [], content: null,
    };
  }

  // local model point -> world, through the slot's placement and the manifest's extras
  localToWorld(slot, p) { return slot.group.children[0] ? slot.group.children[0].localToWorld(new THREE.Vector3(...p)) : slot.group.localToWorld(new THREE.Vector3(...p)); }

  useBlockout(slot) {
    const make = BLOCKOUTS[slot.model];
    if (!make) return;
    const b = make();
    const holder = new THREE.Group(); holder.name = 'blockout';
    holder.add(b.group);
    slot.group.add(holder);
    slot.blockout = holder;
    // no uv: the stand-ins' uvs wrap a whole cylinder or box face into 0-1, so
    // glyphs laid along them came out ten times too big; without uvs the
    // surface glyphs fall back to the model-space planes, like the ground
    holder.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.userData.landmark = true; m.geometry.deleteAttribute('uv'); } });
    slot.group.updateMatrixWorld(true);
    this.setShape(slot, { colliders: b.colliders || [], walk: b.walk || [], anchors: { light: (b.lights || []).map((l) => ({ ...l, intensity: l.intensity ?? 6, color: l.color || '#ff9a3c' })) } }, holder);
    dayLift(holder);
    this.ctx.glyphs(holder, { cell: 0.06, density: 0.7 });
  }

  // colliders, walk boxes and anchors from a manifest-like object, relative to `node`
  setShape(slot, man, node) {
    this.colliders = this.colliders.filter((c) => c.slot !== slot);
    this.walks = this.walks.filter((c) => c.slot !== slot);
    node.updateMatrixWorld(true);
    const mk = (b) => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(...b.center), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(b.yaw || 0)), new THREE.Vector3(1, 1, 1));
      const w = node.matrixWorld.clone().multiply(m);
      const s = new THREE.Vector3(); w.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
      // keep the scale in `half`, so the inverse maps to a unit-free local box
      const noScale = new THREE.Matrix4().compose(new THREE.Vector3().setFromMatrixPosition(w), new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(w)), new THREE.Vector3(1, 1, 1));
      return { slot, inv: noScale.clone().invert(), world: noScale, half: new THREE.Vector3(...b.size).multiply(s).multiplyScalar(0.5) };
    };
    for (const b of man.colliders || []) this.colliders.push(mk(b));
    for (const b of man.walk || []) this.walks.push(mk(b));
    const A = man.anchors || {};
    const conv = (a) => ({ ...a, pos: node.localToWorld(new THREE.Vector3(...a.pos)), target: a.target ? node.localToWorld(new THREE.Vector3(...a.target)) : undefined });
    slot.anchors = { interact: (A.interact || []).map(conv), light: (A.light || []).map(conv), camera: (A.camera || []).map(conv), guide: (A.guide || []).map(conv) };
    if (slot.anchors.interact[0]) { slot.trigger = { pos: slot.anchors.interact[0].pos, radius: slot.anchors.interact[0].radius || slot.radius || 8 }; slot.radius = slot.trigger.radius; }
    this.ctx.onSlot('shape', slot);
  }

  // probe models/<model>.json, then load the glb; keep the blockout on failure.
  // Up to `parallel` files download at once (the loading screen waits for all
  // of them); each is placed in its own task, a frame apart, so no two
  // models' set-up land in one long task.
  async loadModels(base, order, { parallel = 4 } = {}) {
    // models/index.json lists the models that exist (no 404s for the rest);
    // without it every slot's manifest is probed
    if (this.available === undefined) await this.index;
    if (this.available === undefined) {
      const idx = await fetch(`${base}index.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      this.available = idx && Array.isArray(idx.models) ? new Set(idx.models) : null;
    }
    let slots = order ? order.map((id) => this.get(id)).filter(Boolean) : this.list;
    if (this.available) slots = slots.filter((s) => this.available.has(s.model));
    const queue = slots.slice();
    const worker = async () => {
      for (let slot; (slot = queue.shift());) {
        try { await this.loadModel(slot, base); } catch (e) { console.warn('[runemere] model', slot.model, e.message || e); }
        if (!slot.real) this.showBlockout(slot);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(parallel, queue.length)) }, worker));
  }
  async loadModel(slot, base) {
    if (this.ctx.blockoutOnly) return;
    const res = await fetch(`${base}${slot.model}.json`, { cache: 'no-cache' }).catch(() => null);
    if (!res || !res.ok) return;
    const man = await res.json();
    // the full file straight away; the 256 px stand-in only with ?lite=1 (js/lite.js)
    const file = standIns ? man.file : man.full || man.file;
    slot.loadedLite = standIns && !!man.full;
    const prog = this.ctx.onProgress;
    const url = `${base}${file || slot.model + '.glb'}`;
    const gltf = await this.ctx.loader.loadAsync(url, prog ? (e) => prog(slot, e.loaded, e.lengthComputable ? e.total : 0, url) : undefined);
    await nextFrame();   // (a frame between the parse and the set-up)
    const model = gltf.scene;
    const holder = new THREE.Group(); holder.name = 'model_' + slot.model;
    holder.add(model);
    const s = man.scale || 1;
    holder.scale.setScalar(s);
    holder.rotation.y = THREE.MathUtils.degToRad(man.yaw || 0);
    if (man.offset) holder.position.set(...man.offset);
    if (man.snap === 'terrain') holder.position.y += this.ctx.terrain.heightAt(slot.position.x, slot.position.z) - slot.position.y;
    const G = man.glyph || {};
    const raw = new Set(G.raw || []);
    // meshes share materials (a tower's eight windows are one material), so
    // scale each material once: per mesh, eight windows would get emissive^8
    const scaled = new Set();
    model.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = true; m.receiveShadow = true; m.userData.landmark = true;
      for (const mat of [].concat(m.material)) {
        if (!mat) continue;
        if (!scaled.has(mat)) {
          scaled.add(mat);
          if (G.emissive !== undefined && mat.emissiveIntensity !== undefined) mat.emissiveIntensity *= G.emissive;
        }
        if (/^glow/i.test(mat.name) || /^glow/i.test(m.name) || raw.has(mat.name) || raw.has(m.name)) m.userData.raw = true;
      }
    });
    if (slot.blockout) { slot.group.remove(slot.blockout); disposeTree(slot.blockout); slot.blockout = null; }
    slot.group.add(holder);
    slot.manifest = man; slot.real = true; slot.modelRoot = holder;
    slot.group.updateMatrixWorld(true);
    this.setShape(slot, man, holder);
    if (!G.skip) dayLift(holder, DAY_LIFT[slot.id] ?? 0.85);
    if (!G.skip) this.ctx.glyphs(holder, { cell: G.cell || 0.035, density: G.density ?? 0.7 });
    this.ctx.onSlot('modelLoaded', slot);
  }

  // --- queries (world space)
  blocked(x, y, z, r = 0.35) {
    const p = new THREE.Vector3();
    for (const c of this.colliders) {
      p.set(x, y + 0.5, z).applyMatrix4(c.inv);
      if (Math.abs(p.x) < c.half.x + r && Math.abs(p.z) < c.half.z + r && p.y > -c.half.y - 0.5 && p.y < c.half.y + 0.3) return c;
    }
    return null;
  }
  // highest walk-box top under (x, z) that is within `reach` of y (or any if y is null)
  walkTop(x, z, y = null, reach = 1.2) {
    const p = new THREE.Vector3(); let best = null;
    for (const c of this.walks) {
      p.set(x, 0, z).applyMatrix4(c.inv);
      if (Math.abs(p.x) > c.half.x || Math.abs(p.z) > c.half.z) continue;
      const top = new THREE.Vector3(p.x, c.half.y, p.z).applyMatrix4(c.world).y;
      if (y !== null && top > y + reach) continue;
      if (best === null || top > best) best = top;
    }
    return best;
  }
}

// after the next frame (or 50 ms, in a hidden tab, where frames stop)
function nextFrame() {
  return new Promise((r) => { let done = false; const go = () => { if (!done) { done = true; setTimeout(r, 0); } }; requestAnimationFrame(go); setTimeout(go, 50); });
}

function disposeTree(o) {
  o.traverse((m) => { if (m.isMesh) m.geometry.dispose(); });
}

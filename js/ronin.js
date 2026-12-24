import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The wandering ronin: the default hero. It is the same rig and armour as the
// knight (knight.glb), re-dressed in code:
// - a wide conical straw hat (kasa) on the head bone, with UVs laid out so the
//   surface glyphs run radially (v = slant distance from the crown, u = arc
//   length around it, in metres, per sector so the density stays even)
// - the hair and the long cape hidden; two short sash tails at the back of the
//   hips, simulated like the old cape
// - the plate lacquered indigo-black, its trims and the belt turned into solid
//   red cord lacing, the tabard dark like hakama
// - a slim curved katana in the hand, and a sheathed one at the left hip
//   instead of the greatsword on the back
// ?hero=knight brings back the knight.
//
// Glyph sets: each material carries userData.sgKind, read by surfaceGlyphs's
// hero tier (js/ascii.js): 1 straw (radial strokes), 2 hat rings (dashes),
// 3 lacquered plates (8 o 0 c % &), 4 cord (solid colour, no glyph: the red
// lacing, and the katana's blade), 5 cloth (i s . :), 6 engraved steel (= - #).
// head bone scale (see dressRonin)
const HEAD_SCALE = 0.86;
export const KIND = { straw: 1, ring: 2, plate: 3, cord: 4, cloth: 5, blade: 6 };

// Palette (shared with the rest of the site): ink #07080c, night indigo
// #0b0e18, haze #2a3342, bone #e8dcc4, vermilion #e0391c, amber #ffb24a.
// The ronin is a value study: lacquer in the ink-indigo range, straw a muted
// warm middle value, bone for the glyphs and the hat's woven rings, and
// vermilion as the one saturated accent (cords, lacing and sash only).
// Every textile gets its own roughness (no uniform gloss): straw and cloth
// fully matte, cord matte, lacquer semi-gloss with a low sheen, steel the
// smoothest. Vertex colours on the kasa and the added plates carry a small
// dye/value variation from piece to piece.
export const PAL = { ink: 0x07080c, night: 0x0b0e18, haze: 0x2a3342, bone: 0xe8dcc4, vermilion: 0xe0391c, amber: 0xffb24a };
export const RM = {
  straw: new THREE.MeshStandardMaterial({ name: 'kasa', color: 0x7a6a4c, roughness: 0.95, emissive: 0x1a1408, vertexColors: true }),
  ring: new THREE.MeshStandardMaterial({ name: 'kasaRing', color: PAL.bone, roughness: 0.85, emissive: 0x241c10, vertexColors: true }),
  cord: new THREE.MeshStandardMaterial({ name: 'cord', color: PAL.vermilion, roughness: 0.9, emissive: 0x5a1006 }),
  sash: new THREE.MeshStandardMaterial({ name: 'sash', color: PAL.vermilion, roughness: 0.92, emissive: 0x3a0a03 }),
  lacquer: new THREE.MeshStandardMaterial({ name: 'lacquer', color: 0x141a2a, roughness: 0.42, metalness: 0.12, emissive: 0x05070c }),
  // the added sode and kusazuri plates: the same lacquer, vertex coloured
  plate: new THREE.MeshStandardMaterial({ name: 'lacquerPlate', color: 0x161c2c, roughness: 0.44, metalness: 0.12, emissive: 0x05070c, vertexColors: true }),
  // trims on the limbs: a lifted haze line instead of red, so the accent stays on the cords
  trim: new THREE.MeshStandardMaterial({ name: 'trim', color: 0x3a4558, roughness: 0.5, metalness: 0.15, emissive: 0x0a0d14 }),
  hakama: new THREE.MeshStandardMaterial({ name: 'hakamaLeg', color: 0x1a2034, roughness: 0.97, emissive: 0x05060c }),
  grip: new THREE.MeshStandardMaterial({ name: 'grip', color: 0x14161e, roughness: 0.9, emissive: 0x040405 }),
  tsuba: new THREE.MeshStandardMaterial({ name: 'tsuba', color: 0x5e4a2c, roughness: 0.55, metalness: 0.35, emissive: 0x120c04 }),
  blade: new THREE.MeshStandardMaterial({ name: 'katana', color: 0xdfe6f2, roughness: 0.25, metalness: 0.2, emissive: 0x3a4660 }),
};
RM.straw.userData.sgKind = KIND.straw; RM.ring.userData.sgKind = KIND.ring;
RM.cord.userData.sgKind = KIND.cord; RM.sash.userData.sgKind = KIND.cloth;
RM.lacquer.userData.sgKind = KIND.plate; RM.plate.userData.sgKind = KIND.plate; RM.grip.userData.sgKind = KIND.cloth;
RM.trim.userData.sgKind = KIND.blade; RM.hakama.userData.sgKind = KIND.cloth;
RM.tsuba.userData.sgKind = KIND.plate; RM.blade.userData.sgKind = KIND.cord;   // the blade is narrower than a glyph: a solid bright line, like the cords

// a per-piece value jitter (dye lots, lacquer coats): a colour attribute of
// one shade per piece, around 1
function tint(g, k) {
  const n = g.attributes.position.count, c = new Float32Array(n * 3).fill(k);
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

// ------------------------------------------------------------------ kasa
// Crown at the origin's +Y, brim in the XZ plane at y = 0. Two material
// groups: 0 straw, 1 the woven rings (three bands and the brim edge).
export function makeKasa({ R = 0.5, H = 0.2, sectors = 32, sub = 2 } = {}) {
  const prof = (rho) => H * (1 - rho) + 0.025 * Math.sin(Math.PI * rho);   // slightly domed cone
  const dprof = (rho) => (-H + 0.025 * Math.PI * Math.cos(Math.PI * rho)) / R;   // dy/dr
  const bands = [[0.3, 0.34], [0.64, 0.68], [0.955, 0.99]];
  // radial samples: even steps plus every band edge
  const rs = new Set([0.035]);
  for (let i = 1; i <= 18; i++) rs.add(+(0.035 + (i / 18) * 0.965).toFixed(4));
  for (const [a, b] of bands) { rs.add(a); rs.add(b); }
  const rho = [...rs].sort((a, b) => a - b);
  const slant = [0];
  for (let i = 1; i < rho.length; i++) slant.push(slant[i - 1] + Math.hypot((rho[i] - rho[i - 1]) * R, prof(rho[i]) - prof(rho[i - 1])));
  const inBand = (a, b) => bands.some(([p, q]) => a >= p - 1e-4 && b <= q + 1e-4);
  const pos = [], nor = [], uv = [], idx = [[], []];
  const dA = (Math.PI * 2) / sectors;
  for (let s = 0; s < sectors; s++) {
    const base = pos.length / 3, tc = (s + 0.5) * dA;
    for (let i = 0; i < rho.length; i++) {
      const r = rho[i] * R, y = prof(rho[i]), d = dprof(rho[i]);
      for (let j = 0; j <= sub; j++) {
        const t = s * dA + (j / sub) * dA, c = Math.cos(t), sn = Math.sin(t);
        pos.push(r * c, y, r * sn);
        const n = new THREE.Vector3(-d * c, 1, -d * sn).normalize();
        nor.push(n.x, n.y, n.z);
        uv.push((t - tc) * r, slant[i]);   // metres: across, along the radius
      }
    }
    for (let i = 0; i < rho.length - 1; i++) {
      const g = inBand(rho[i], rho[i + 1]) ? 1 : 0;
      for (let j = 0; j < sub; j++) {
        const a = base + i * (sub + 1) + j, b = a + 1, c = a + sub + 1, e = c + 1;
        idx[g].push(a, b, c, b, e, c);
      }
    }
  }
  // brim edge: a short lip below the rim
  {
    const base = pos.length / 3, n = sectors * sub;
    for (let k = 0; k <= n; k++) {
      const t = (k / n) * Math.PI * 2, c = Math.cos(t), sn = Math.sin(t);
      for (const y of [0, -0.01]) { pos.push(R * c, y, R * sn); nor.push(c, 0, sn); uv.push(t * R, slant[slant.length - 1] - y); }
    }
    for (let k = 0; k < n; k++) { const a = base + k * 2; idx[0].push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  // the crown knob
  {
    const base = pos.length / 3, n = 12, r = 0.035 * R, y0 = prof(0.035);
    pos.push(0, y0 + 0.022, 0); nor.push(0, 1, 0); uv.push(0, -0.02);
    for (let k = 0; k <= n; k++) {
      const t = (k / n) * Math.PI * 2;
      pos.push(r * Math.cos(t), y0, r * Math.sin(t)); nor.push(Math.cos(t) * 0.6, 0.8, Math.sin(t) * 0.6); uv.push((t - Math.PI) * r, 0);
    }
    for (let k = 0; k < n; k++) idx[1].push(base, base + 2 + k, base + 1 + k);
  }
  // the underside: the top surface again, a little lower, facing down (a real
  // surface rather than DoubleSide, so it is in the ASCII mask from below);
  // all straw, its rings left to the top
  {
    const nv = pos.length / 3, base = nv;
    for (let i = 0; i < nv; i++) { pos.push(pos[i * 3], pos[i * 3 + 1] - 0.006, pos[i * 3 + 2]); nor.push(-nor[i * 3], -nor[i * 3 + 1], -nor[i * 3 + 2]); uv.push(uv[i * 2], uv[i * 2 + 1]); }
    const top = [...idx[0], ...idx[1]];
    for (let t = 0; t < top.length; t += 3) idx[0].push(base + top[t], base + top[t + 2], base + top[t + 1]);
  }
  // dye variation: each woven sector a slightly different straw, the crown a
  // touch paler (sun-bleached) than the brim
  const col = [];
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], z = pos[i + 2], r = Math.hypot(x, z) / R;
    const sec = Math.floor(((Math.atan2(z, x) + Math.PI * 2) % (Math.PI * 2)) / dA);
    const h = Math.abs(Math.sin(sec * 12.9898 + 4.1) * 43758.5453) % 1;
    const k = 0.9 + 0.16 * h + 0.08 * (1 - Math.min(1, r));
    col.push(k, k * 0.98, k * 0.94);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex([...idx[0], ...idx[1]]);
  g.addGroup(0, idx[0].length, 0); g.addGroup(idx[0].length, idx[1].length, 1);
  const m = new THREE.Mesh(g, [RM.straw, RM.ring]);
  m.name = 'Kasa';
  return m;
}

// ------------------------------------------------------------------ katana
// Along +Y like makeSword: grip centred on the origin, blade upward with a
// gentle curve toward the spine (-X), edge on +X.
const KATANA = { grip: 0.13, blade: 0.76 };
function curvedBar(len, w0, w1, th, sori, { tip = true, y0 = 0 } = {}) {
  const N = 14, ring = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, y = y0 + t * len, w = w0 + (w1 - w0) * t, x = -sori * t * t;
    const k = tip && i === N ? 0.15 : 1;
    // edge, upper flat, spine (two corners), lower flat
    ring.push([[x + w * 0.5 * k, y, 0], [x + w * 0.05, y, th * 0.5 * k], [x - w * 0.5 * k, y, th * 0.35 * k], [x - w * 0.5 * k, y, -th * 0.35 * k], [x + w * 0.05, y, -th * 0.5 * k]]);
  }
  if (tip) { const l = ring[N]; for (const p of l) { p[1] += w1 * 0.6; } }   // the kissaki sweeps up to the edge
  const pos = [];
  const q = (a, b, c) => pos.push(...a, ...b, ...c);
  for (let i = 0; i < N; i++) for (let k = 0; k < 5; k++) {
    const a = ring[i][k], b = ring[i][(k + 1) % 5], c = ring[i + 1][k], d = ring[i + 1][(k + 1) % 5];
    q(a, b, c); q(b, d, c);
  }
  for (const [l, flip] of [[ring[0], true], [ring[N], false]]) for (let k = 1; k < 4; k++) flip ? q(l[0], l[k + 1], l[k]) : q(l[0], l[k], l[k + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
export function makeKatana({ blade = true } = {}) {
  const g = new THREE.Group();
  const hilt = new THREE.Group();
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, KATANA.grip * 2, 0.024), RM.grip);
  // the cord wrap: thin red diamonds up the grip
  for (let i = 0; i < 6; i++) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.033, 0.008, 0.027), RM.cord);
    w.position.y = -KATANA.grip + 0.03 + i * 0.042; w.rotation.y = 0.0; w.rotation.z = (i % 2 ? 1 : -1) * 0.35;
    hilt.add(w);
  }
  const kashira = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.014, 0.028), RM.tsuba); kashira.position.y = -KATANA.grip - 0.006;
  const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.008, 14), RM.tsuba);
  tsuba.position.y = KATANA.grip + 0.006; tsuba.scale.z = 0.8;
  const habaki = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.026, 0.014), RM.tsuba); habaki.position.y = KATANA.grip + 0.022;
  hilt.add(grip, kashira, tsuba, habaki);
  g.add(hilt);
  if (blade) {
    const b = new THREE.Mesh(curvedBar(KATANA.blade, 0.03, 0.025, 0.007, 0.03, { y0: KATANA.grip + 0.01 }), RM.blade);
    b.name = 'KatanaBlade';
    g.add(b);
  }
  g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  g.userData.tip = new THREE.Vector3(-0.03, KATANA.grip + 0.01 + KATANA.blade + 0.015, 0);
  g.userData.hilt = hilt;
  return g;
}
// the scabbard (saya), same frame as the katana: a lacquered sheath over the
// blade with a red cord (sageo) near the mouth
export function makeSaya() {
  const g = new THREE.Group();
  const s = new THREE.Mesh(curvedBar(KATANA.blade + 0.02, 0.038, 0.034, 0.024, 0.03, { tip: false, y0: KATANA.grip + 0.012 }), RM.lacquer);
  const kojiri = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.02, 0.027), RM.tsuba);
  kojiri.position.set(-0.03, KATANA.grip + KATANA.blade + 0.04, 0);
  g.add(s, kojiri);
  for (const y of [0.05, 0.1]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.009, 0.03), RM.cord);
    c.position.set(-0.001, KATANA.grip + y, 0); g.add(c);
  }
  g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  return g;
}

// ------------------------------------------------------------------ armour
// Silhouette pieces the KayKit armour lacks (see the proportions note in
// dressRonin): sode (broad lamellar shoulder guards), kusazuri (the flared
// skirt of plates) and hakama legs. Built in character space at dress time
// (he faces +Z, his left is +X, idle pose) and skinned to the rig: each piece
// says, per vertex, how much it follows which bone. So the skirt plates hang
// from the hips and only partly follow the thighs (a stride pushes them
// forward instead of swinging them out like boards), the hakama runs from
// hip to ankle bending at the knee, and the sode hang from the shoulder.
// One skinned mesh per material: the whole set is three draw calls.

// a lame: a thin plate, curved around the body (bend: depth of the curve
// across its width) and widening toward its lower edge (flare)
function lame(w, h, t, { bend = 0.03, flare = 0.015 } = {}) {
  const g = new THREE.BoxGeometry(w, h, t, 6, 1, 1);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), u = x / (w / 2);
    P.setX(i, x * (1 + (flare / w) * (0.5 - y / h)));
    P.setZ(i, P.getZ(i) - bend * u * u);
  }
  g.computeVertexNormals();
  return g;
}
const _m4 = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1), _wv = new THREE.Vector3();
// collect geometry per material, placed with a character-space matrix and
// weighted per vertex by weigh(v) -> [[bone, w], ...] (up to four bones)
class Kit {
  constructor(bones) { this.bones = bones; this.parts = new Map(); }
  add(weigh, mat, geo, pos, quat, shade = 1) {
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    geo = geo.index ? geo.toNonIndexed() : geo;
    geo.applyMatrix4(_m4.compose(pos, quat, _one));
    for (const n of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(n)) geo.deleteAttribute(n);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    if (mat.vertexColors) tint(geo, shade);
    const P = geo.attributes.position, n = P.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const ws = weigh(_wv.fromBufferAttribute(P, i));
      let sum = 0; for (const [, w] of ws) sum += w;
      ws.forEach(([b, w], j) => { si[i * 4 + j] = this.bones.indexOf(b); sw[i * 4 + j] = w / sum; });
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    this.parts.get(mat).push(geo);
  }
  // one skinned mesh per material, bound in the pose it was built in; parent
  // is the knight's group (identity at dress time, so character space is its space)
  build(parent) {
    const out = [];
    const skeleton = new THREE.Skeleton(this.bones);   // inverses from the current (dress-time) pose
    for (const [mat, geos] of this.parts) {
      const m = new THREE.SkinnedMesh(mergeGeometries(geos), mat);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      parent.add(m);
      m.bind(skeleton, new THREE.Matrix4());
      out.push(m);
    }
    return out;
  }
}
const _q1 = new THREE.Quaternion(), _e = new THREE.Euler();
const shade = (i, j = 0) => 0.86 + 0.28 * (Math.abs(Math.sin(i * 7.31 + j * 3.17 + 1.3) * 9137.5) % 1);
const sstep = THREE.MathUtils.smoothstep;

// sode: four lames hanging from the shoulder, outside the KayKit pauldron,
// each lower one a little further out, laced with two vertical red cords.
// The top lame is split between the collar bone and the upper arm, the
// lowest rides the arm: a raised arm lifts the sode's hem, not its lacing.
function addSode(kit, shoulder, arm, side, top) {
  const lames = 4, h = 0.075, step = 0.068;
  const weigh = (v) => { const f = sstep(top - v.y, 0.0, lames * step); return [[arm, 0.55 + 0.45 * f], [shoulder, 0.45 - 0.45 * f]]; };
  for (let i = 0; i < lames; i++) {
    const y = top - 0.04 - i * step, x = side * (0.405 + i * 0.027);
    const q = _q1.setFromEuler(_e.set(0, side * Math.PI / 2, side * 0.36, 'ZYX')).clone();   // facing out, lower edge flared outward
    kit.add(weigh, RM.plate, lame(0.27 + i * 0.012, h, 0.018, { bend: 0.05, flare: 0.012 }), new THREE.Vector3(x, y, -0.01), q, shade(i, side));
  }
  // the lacing: two cords down the outer face, and the cord it hangs from
  for (const z of [-0.07, 0.07]) {
    const g = new THREE.BoxGeometry(0.012, lames * step + 0.02, 0.016, 1, 4, 1);
    const q = _q1.setFromEuler(_e.set(0, 0, side * 0.36)).clone();
    kit.add(weigh, RM.cord, g, new THREE.Vector3(side * 0.462, top - 0.04 - (lames - 1) * step / 2, z), q);
  }
  kit.add(weigh, RM.cord, new THREE.BoxGeometry(0.06, 0.014, 0.2), new THREE.Vector3(side * 0.37, top + 0.005, -0.01), _q1.setFromEuler(_e.set(0, 0, side * -0.5)).clone());
}

// kusazuri: plates hung from the waist all round, each flaring outward, so
// the lower silhouette widens into a trapezoid. Each panel hangs from the
// hips; the ones over a thigh follow it more the lower they reach (up to
// 0.6 at the hem), so a stride pushes them along without the thigh cutting
// through. The back centre one rides the hips alone.
function addKusazuri(kit, hip, thighL, thighR, waistY) {
  const panels = [35, 90, 145, -35, -90, -145, 180];
  const lames = 4, h = 0.09, step = 0.083, tilt = 0.32, len = lames * step;
  for (const deg of panels) {
    const a = THREE.MathUtils.degToRad(deg), sx = Math.sin(a), cz = Math.cos(a);
    const thigh = deg === 180 ? null : sx > 0 ? thighL : thighR;
    // the side panels lift less with the stride (the thigh swings under them, not into them)
    const kMax = Math.abs(sx) > 0.9 ? 0.45 : 0.6;
    const weigh = thigh ? (v) => { const f = kMax * sstep(waistY - 0.03 - v.y, 0.0, len); return [[hip, 1 - f], [thigh, f]]; } : () => [[hip, 1]];
    const r0 = Math.abs(sx) > 0.9 ? 0.2 : 0.185;
    for (let i = 0; i < lames; i++) {
      const d = i * step, r = r0 + Math.sin(tilt) * d + 0.006 * i;
      const q = _q1.setFromEuler(_e.set(-tilt, a, 0, 'YXZ')).clone();
      const g = lame(0.19 + i * 0.016, h, 0.016, { bend: 0.025, flare: 0.016 });
      kit.add(weigh, RM.plate, g, new THREE.Vector3(sx * r, waistY - 0.05 - d * Math.cos(tilt), cz * r), q, shade(deg, i));
    }
    // two cords laced down each panel, plus the red braid at its head
    for (const off of [-0.05, 0.05]) {
      const mid = (lames - 1) * step / 2, r = r0 + Math.sin(tilt) * mid + 0.014;
      const q = _q1.setFromEuler(_e.set(-tilt, a, 0, 'YXZ')).clone();
      const g = new THREE.BoxGeometry(0.011, len, 0.012, 1, 4, 1);
      const p = new THREE.Vector3(sx * r + cz * off, waistY - 0.05 - mid * Math.cos(tilt), cz * r - sx * off);
      kit.add(weigh, RM.cord, g, p, q);
    }
  }
}

// hakama: a wide pleated trouser leg from the hip to the ankle, flaring
// toward the hem; the top follows the thigh (blended into the hips at the
// waist), the bottom the shin, with a soft bend at the knee
function addHakama(kit, hip, thigh, shin, side, { top = 0.9, knee = 0.49, bottom = 0.08 } = {}) {
  const H = top - bottom, rings = 12, seg = 16;
  const g = new THREE.CylinderGeometry(1, 1, H, seg, rings, true);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), z = P.getZ(i), y = P.getY(i) + H / 2 + bottom;   // character height
    const u = (y - bottom) / H;   // 0 hem, 1 top
    const r = 0.165 - 0.05 * u * u;   // narrow at the hip, full at the hem
    const col = Math.round(((Math.atan2(z, x) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * seg);
    const k = col % 2 ? 1.07 : 0.95;   // pleats: every other column of vertices pushed out
    const cx = side * (0.1 + 0.035 * (1 - u));
    // narrower side to side so the two legs keep a gap as they pass
    P.setXYZ(i, cx + x * r * k * 0.78, y, 0.01 + z * r * k);
  }
  g.computeVertexNormals();
  const weigh = (v) => {
    const b = sstep(v.y, knee - 0.1, knee + 0.12);    // 0 below the knee, 1 above
    const w = 0.35 * sstep(v.y, top - 0.14, top);       // the waistband settles into the hips
    return [[shin, 1 - b], [thigh, b * (1 - w)], [hip, b * w]];
  };
  kit.add(weigh, RM.hakama, g, new THREE.Vector3(), new THREE.Quaternion());
  // a reversed copy just inside, so the open hem shows cloth (single-sided
  // ASCII mask) rather than a hole when seen from below
  const inner = g.clone();
  const C = inner.attributes.position;
  for (let i = 0; i < C.count; i++) { const cx = side * (0.1 + 0.035 * (1 - (C.getY(i) - bottom) / H)); C.setX(i, cx + (C.getX(i) - cx) * 0.97); C.setZ(i, 0.01 + (C.getZ(i) - 0.01) * 0.97); }
  const I = inner.index.array; for (let t = 0; t < I.length; t += 3) { const x = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = x; }
  inner.computeVertexNormals();
  kit.add(weigh, RM.hakama, inner, new THREE.Vector3(), new THREE.Quaternion());
}

// stance: a lean, slightly stooped ronin. Small offsets over the clip
// (chest and head forward, arms held a little away from the body so the
// gap between arm and torso reads), faded out whenever another system owns
// the skeleton (lying, getting up, both hands on a hilt).
const STANCE = { spine: 0.05, chest: 0.05, head: 0.04, arm: 0.13 };
const _wq = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _oq = new THREE.Quaternion();
function turn(bone, axis, ang) {
  bone.getWorldQuaternion(_wq); bone.parent.getWorldQuaternion(_pq);
  _oq.setFromAxisAngle(axis, ang);
  bone.quaternion.copy(_pq.invert().multiply(_oq.multiply(_wq)));
  bone.updateMatrixWorld(true);
}
function applyStance(k, dt, lying) {
  const st = k.stance || (k.stance = { w: 0 });
  const want = lying || k.pose.active || k.grab.w > 0 ? 0 : 1;
  st.w += Math.sign(want - st.w) * Math.min(Math.abs(want - st.w), dt * 2.5);
  if (st.w <= 0.001) return;
  const w = st.w * st.w * (3 - 2 * st.w), yaw = k.group.rotation.y;
  const left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  turn(k.bone('Coluna'), left, STANCE.spine * w);
  turn(k.bone('Peito'), left, STANCE.chest * w);
  turn(k.bone('Cabeca'), left, STANCE.head * w);
  turn(k.bone('Braco_E'), fwd, STANCE.arm * w);
  turn(k.bone('Braco_D'), fwd, -STANCE.arm * w);
}

// ------------------------------------------------------------------ sash
// A sash tail: a verlet chain of `n` segments hung from the knot behind the
// hips, drawn as a ribbon. Air drag against the wind (not plain damping) makes
// it trail when he moves and hang when he stops; a travelling wave of side
// force, growing with the airspeed and toward the tip, makes it flutter; a
// little bending stiffness keeps it from kinking. Two-sided geometry, like the
// cape, so the back shows in the ASCII mask.
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _s = new THREE.Vector3(), _d = new THREE.Vector3();
export class Sash {
  constructor(n, width, length, mat, phase = 0) {
    this.n = n; this.w = width; this.seg = length / n; this.phase = phase;
    this.P = Array.from({ length: n + 1 }, () => new THREE.Vector3());
    this.Q = Array.from({ length: n + 1 }, () => new THREE.Vector3());
    const nv = (n + 1) * 2, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 2 * 3), 3));
    const uv = [];
    for (let k = 0; k < 2; k++) for (let i = 0; i <= n; i++) uv.push(0, i * this.seg, width, i * this.seg);
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const idx = [];
    for (let i = 0; i < n; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
      idx.push(nv + a, nv + b, nv + c, nv + b, nv + d, nv + c);
    }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.ready = false; this.t = 0;
  }
  // pin: the knot; side: across the ribbon at the knot; air: wind velocity (m/s);
  // body: { c: hip centre, f: forward, ground, lim }
  step(dt, pin, side, air, body) {
    const { P, Q, n, seg } = this;
    if (this.ready && P[0].distanceTo(pin) > 0.6) this.ready = false;
    if (!this.ready) {
      for (let i = 0; i <= n; i++) { P[i].copy(pin).addScaledVector(body.f, -0.3 * i * seg); P[i].y -= i * seg; Q[i].copy(P[i]); }
      this.ready = true;
    }
    const sub = 2, h = Math.min(dt, 1 / 30) / sub;
    for (let st = 0; st < sub; st++) {
      this.t += h;
      P[0].lerp(pin, 1 / (sub - st));   // the knot moves through the sub-steps
      Q[0].copy(P[0]);
      for (let i = 1; i <= n; i++) {
        const p = P[i], q = Q[i], u = i / n;
        _a.subVectors(p, q).divideScalar(h || 1);            // velocity
        _b.subVectors(air, _a);                               // air relative to the cloth
        const rel = _b.length();
        // drag toward the air's velocity, flutter across it, gravity
        _d.copy(_b).multiplyScalar(2.6 + 1.2 * u);
        const wave = Math.sin(this.t * 13 + this.phase - i * 0.9) + 0.5 * Math.sin(this.t * 21 + this.phase * 1.7 - i * 1.6);
        _d.addScaledVector(side, wave * Math.min(rel, 5) * 1.6 * u);
        _d.y += -9.8 + wave * Math.min(rel, 5) * 0.5 * u;
        q.copy(p);
        p.addScaledVector(_a, h * 0.995).addScaledVector(_d, h * h);
      }
      for (let it = 0; it < 5; it++) {
        for (let i = 1; i <= n; i++) {
          const a = P[i - 1], b = P[i];
          _s.subVectors(b, a); const d = _s.length() || 1, f = (d - seg) / d;
          if (i === 1) b.addScaledVector(_s, -f);
          else { a.addScaledVector(_s, f * 0.5); b.addScaledVector(_s, -f * 0.5); }
        }
        // a little bending stiffness: each node leans toward the line of the two before
        for (let i = 2; i <= n; i++) {
          _s.subVectors(P[i - 1], P[i - 2]).normalize().multiplyScalar(seg).add(P[i - 1]);
          P[i].lerp(_s, 0.06);
        }
        // behind the hips' plane (over the kusazuri) and above the ground
        for (let i = 1; i <= n; i++) {
          const p = P[i];
          const rel = (p.x - body.c.x) * body.f.x + (p.z - body.c.z) * body.f.z, lim = body.lim - 0.01 * i;
          if (rel > lim) { p.x -= (rel - lim) * body.f.x; p.z -= (rel - lim) * body.f.z; }
          if (p.y < body.ground + 0.03) p.y = body.ground + 0.03;
        }
      }
    }
    // ribbon: across = the knot's side, square to each segment, twisting a little in the flutter
    const pos = this.mesh.geometry.attributes.position.array, nv = (n + 1) * 2;
    for (let i = 0; i <= n; i++) {
      _d.subVectors(P[Math.min(n, i + 1)], P[Math.max(0, i - 1)]).normalize();
      _s.copy(side).addScaledVector(_d, -side.dot(_d)).normalize();
      _s.applyAxisAngle(_d, 0.35 * (i / n) * Math.sin(this.t * 9 + this.phase - i * 0.7));
      const hw = this.w * 0.5 * (1 - 0.25 * i / n);
      const k = i * 6;
      pos[k] = P[i].x - _s.x * hw; pos[k + 1] = P[i].y - _s.y * hw; pos[k + 2] = P[i].z - _s.z * hw;
      pos[k + 3] = P[i].x + _s.x * hw; pos[k + 4] = P[i].y + _s.y * hw; pos[k + 5] = P[i].z + _s.z * hw;
    }
    pos.copyWithin(nv * 3, 0, nv * 3);
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
  tip(out = new THREE.Vector3()) { return out.copy(this.P[this.n]); }
}

// ------------------------------------------------------------------ dressing
// Called from Knight3D.useModelParts() on the GLB knight.
export function dressRonin(k) {
  const root = k.root;
  // 1) materials: lacquer, cord, hakama; the hair goes
  // lacquer values step from ink-indigo (plate) to haze (engraved panels):
  // the plate reads as one dark mass with a little value structure inside it
  const recol = {
    steel: [0x151a28, 0x05070d, KIND.plate, 0.42],
    engrave: [0x222a3c, 0x080a12, KIND.plate, 0.5],
    chain: [0x121624, 0x040507, KIND.cloth, 0.85],
    mail: [0x0e1118, 0x030304, KIND.cloth, 0.92],
    iron: [0x1e2330, 0x07080a, KIND.plate, 0.5],
    brass: [0x5e4a2c, 0x140e05, KIND.plate, 0.55],
    edge: [PAL.vermilion, 0x5a1006, KIND.cord, 0.9],   // torso trims: red lacing (limb trims are split off below)
    leather: [PAL.vermilion, 0x4a0c04, KIND.cord, 0.9],   // the belt: red cord
  };
  const seen = new Set();
  root.traverse((m) => {
    if (!m.isMesh) return;
    for (const x of [].concat(m.material)) {
      m.userData.ronMat = x.name;
      if (x.name === 'hair') m.visible = false;
      if (seen.has(x)) continue;
      seen.add(x);
      if (x.name === 'cloth') {   // the tabard: dark hakama panels (renamed so the palette's vermilion pass skips it)
        x.name = 'hakama'; x.color.setHex(0x1a2034); x.emissive.setHex(0x05060c); x.userData.sgKind = KIND.cloth; x.roughness = 0.97; x.metalness = 0;
        continue;
      }
      const r = recol[x.name];
      if (!r) continue;
      x.color.setHex(r[0]); x.emissive.setHex(r[1]); x.userData.sgKind = r[2]; x.roughness = r[3]; x.metalness = x.name === 'steel' || x.name === 'iron' ? 0.12 : 0.05;
    }
  });
  // per-triangle edits on the skinned armour, by the bone that carries the
  // triangle (its first vertex's heaviest weight) and its bind-pose position
  const boneOf = (m, v) => {
    const SI = m.geometry.attributes.skinIndex, SW = m.geometry.attributes.skinWeight;
    let b = 0, bw = -1; for (let j = 0; j < 4; j++) { const w = SW.getComponent(v, j); if (w > bw) { bw = w; b = SI.getComponent(v, j); } }
    return m.skeleton.bones[b].name;
  };
  const TORSO = ['Peito', 'Coluna', 'Quadril'], LEG = ['Coxa_E', 'Coxa_D', 'Canela_E', 'Canela_D'];
  root.traverse((m) => {
    if (!m.isSkinnedMesh || !m.geometry.index) return;
    const P = m.geometry.attributes.position, I = m.geometry.index, mat = m.userData.ronMat;
    const drop = (t) => { const a = I.getX(t); I.setX(t + 1, a); I.setX(t + 2, a); };
    // thigh and shin plate (and the undersuit there) live inside the hakama
    // now; their knees and greaves poked through it in a stride
    for (let t = 0; t < I.count; t += 3) if (LEG.includes(boneOf(m, I.getX(t))) && LEG.includes(boneOf(m, I.getX(t + 1))) && LEG.includes(boneOf(m, I.getX(t + 2)))) drop(t);
    if (mat === 'steel' || mat === 'brass') {
      // the greatsword's scabbard is part of the armour mesh: its steel and
      // brass triangles are the only ones a hand's width behind the back
      for (let t = 0; t < I.count; t += 3) if (P.getZ(I.getX(t)) < -0.19 && P.getZ(I.getX(t + 1)) < -0.19 && P.getZ(I.getX(t + 2)) < -0.19) drop(t);
    } else if (mat === 'leather') {
      // the greatsword's baldric (the chest strap): gone with the greatsword;
      // from behind it crossed the sash into a red X
      for (let t = 0; t < I.count; t += 3) if (boneOf(m, I.getX(t)) === 'Peito') drop(t);
    } else if (mat === 'edge') {
      // trims: red lacing on the torso, a haze line on head, arms and legs,
      // so the vermilion gathers on the body's centre, the cords and the sash
      const red = [], grey = [];
      for (let t = 0; t < I.count; t += 3) (TORSO.includes(boneOf(m, I.getX(t))) ? red : grey).push(I.getX(t), I.getX(t + 1), I.getX(t + 2));
      m.geometry.setIndex([...red, ...grey]);
      m.geometry.clearGroups(); m.geometry.addGroup(0, red.length, 0); m.geometry.addGroup(red.length, grey.length, 1);
      m.material = [m.material, RM.trim];
      return;
    }
    I.needsUpdate = true;
  });
  const cape = root.getObjectByName('Cape'); if (cape) cape.visible = false;

  // 2) the kasa, riding the head bone
  // (the KayKit head is a third of a metre tall: scaled down it is 6 heads to
  // the stature instead of 5.2, and the helm sits wholly inside the crown)
  k.bone('Cabeca').scale.setScalar(HEAD_SCALE);
  k.bone('Cabeca').updateMatrixWorld(true);
  const kasa = makeKasa({ R: 0.72, H: 0.27, sectors: 36 });
  kasa.rotation.x = 0.06;        // brim dipped a touch over the eyes
  k.attach('Cabeca', kasa, { y: 0.06, fwd: 0.01, faceFwd: true });
  // chin cords: two red ties from inside the brim down to the jaw
  for (const sd of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.17, 0.008), RM.cord);
    c.position.set(sd * 0.1, -0.06, 0.03); c.rotation.z = sd * 0.22; c.rotation.x = -0.25;
    kasa.add(c);
  }
  k.kasa = kasa;
  kasa.userData.rest = { p: kasa.position.clone(), q: kasa.quaternion.clone(), f: k.frame(k.bone('Cabeca')).f, s: kasa.scale.x };

  // 3) swords: a katana in the hand, a sheathed one at the left hip
  for (const n of ['Sword_Hand', 'Sword_Back']) {
    const o = root.getObjectByName(n);
    o.children.filter((c) => c.isMesh).forEach((c) => { c.visible = false; });
  }
  root.getObjectByName('Sword_Back').visible = false;
  const hand = makeKatana();
  k.handSword.add(hand);
  k.tipLocal = hand.userData.tip.clone();
  const hip = k.bone('Quadril');
  const { up, r, f, s } = k.frame(hip);
  const belt = new THREE.Group();
  // blade pointing back and a little down, hilt forward at the left hip, edge up
  const dir = f.clone().multiplyScalar(-0.82).addScaledVector(up, -0.45).addScaledVector(r, 0.12).normalize();
  belt.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const edgeUp = new THREE.Vector3(1, 0, 0).applyQuaternion(belt.quaternion);
  belt.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(dir, Math.atan2(edgeUp.clone().cross(up).dot(dir), edgeUp.dot(up))));
  belt.scale.setScalar(s);
  belt.position.copy(up).multiplyScalar(0.06 * s).addScaledVector(r, 0.19 * s).addScaledVector(f, 0.12 * s);
  const saya = makeSaya();
  const sheathed = makeKatana({ blade: false });
  belt.add(saya, sheathed);
  hip.add(belt);
  k.backSword = sheathed;          // the intro hides it while the blade is out

  // 4) the silhouette pieces: sode, kusazuri, hakama legs (heights read off
  // the idle pose: shoulder plates top out at 1.52 m, belt at 0.99 m, knee 0.49 m)
  const bones = []; root.traverse((o) => { if (o.isBone) bones.push(o); });
  root.updateMatrixWorld(true);
  const kit = new Kit(bones);
  for (const [sd, n] of [[1, 'E'], [-1, 'D']]) {
    addSode(kit, k.bone('Ombro_' + n), k.bone('Braco_' + n), sd, 1.52);
    addHakama(kit, hip, k.bone('Coxa_' + n), k.bone('Canela_' + n), sd);
  }
  addKusazuri(kit, hip, k.bone('Coxa_E'), k.bone('Coxa_D'), 0.99);
  k.armour = kit.build(k.group);

  // 5) sash: two short tails knotted at the back of the hips, over the kusazuri
  const sash = [new Sash(12, 0.1, 0.62, RM.sash, 0), new Sash(10, 0.085, 0.46, RM.sash, 2.1)];
  for (const c of sash) k.extras.add(c.mesh);
  k.sash = sash;
  k.ronin = true;

  for (const g of [k.group, k.extras]) g.traverse((m) => { if (m.isMesh && !m.userData.raw) m.userData.fine = true; });
}

// per frame: the hat slides down over his face while he lies on his back
// (intro), and the sash tails, pinned behind the hips, are simulated in world
// space like the cape
const _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _ax = new THREE.Vector3();
export { applyStance as stanceRonin };
export function updateRonin(k, dt, lying, wind) {
  const h = k.kasa, rest = h.userData.rest;
  const w = THREE.MathUtils.smoothstep(-k.root.rotation.x, 0.35, 1.2);
  h.position.copy(rest.p).addScaledVector(rest.f, w * 0.17 * rest.s / 1).addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(rest.q), -w * 0.1 * rest.s);
  _ax.set(1, 0, 0).applyQuaternion(rest.q);
  h.quaternion.copy(rest.q).premultiply(_q.setFromAxisAngle(_ax, w * 1.45));
  const hip = k.bone('Quadril');
  if (!k.sashFrame) k.sashFrame = k.frame(hip);
  const { up, r, f, s } = k.sashFrame;
  const fw = new THREE.Vector3(Math.sin(k.group.rotation.y), 0, Math.cos(k.group.rotation.y));
  hip.getWorldPosition(_c);
  // air: the scene's wind without the knight's old 'blown back' term (the
  // drag makes the trailing now), plus gusts
  _air.set(wind.x + fw.x, wind.y * 0.6, wind.z + fw.z);
  _side.copy(r).transformDirection(hip.matrixWorld);
  k.sash.forEach((c, i) => {
    c.mesh.visible = !lying;
    if (lying) { c.ready = false; return; }
    const pin = hip.localToWorld(_pin.copy(up).multiplyScalar(0.1 * s).addScaledVector(r, (i ? 0.05 : -0.05) * s).addScaledVector(f, -0.25 * s));
    c.step(dt, pin, _side, _air, { c: _c, f: fw, ground: k.group.position.y, lim: -0.23 });
  });
}
const _air = new THREE.Vector3(), _side = new THREE.Vector3(), _pin = new THREE.Vector3();

import * as THREE from 'three';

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
export const KIND = { straw: 1, ring: 2, plate: 3, cord: 4, cloth: 5, blade: 6 };

export const RM = {
  straw: new THREE.MeshStandardMaterial({ name: 'kasa', color: 0x6a5a3e, roughness: 0.9, emissive: 0x1a1408 }),
  ring: new THREE.MeshStandardMaterial({ name: 'kasaRing', color: 0xd8c49a, roughness: 0.8, emissive: 0x221a0c }),
  cord: new THREE.MeshStandardMaterial({ name: 'cord', color: 0xe0321a, roughness: 0.7, emissive: 0x5a0e04 }),
  sash: new THREE.MeshStandardMaterial({ name: 'sash', color: 0xe2441c, roughness: 0.85, emissive: 0x3a0802 }),
  lacquer: new THREE.MeshStandardMaterial({ name: 'lacquer', color: 0x1b1f2e, roughness: 0.35, metalness: 0.2, emissive: 0x05070c }),
  grip: new THREE.MeshStandardMaterial({ name: 'grip', color: 0x1a1a22, roughness: 0.8, emissive: 0x040405 }),
  tsuba: new THREE.MeshStandardMaterial({ name: 'tsuba', color: 0x6a5a3a, roughness: 0.5, metalness: 0.4, emissive: 0x120c04 }),
  blade: new THREE.MeshStandardMaterial({ name: 'katana', color: 0xdfe6f2, roughness: 0.3, metalness: 0.15, emissive: 0x3a4660 }),
};
RM.straw.userData.sgKind = KIND.straw; RM.ring.userData.sgKind = KIND.ring;
RM.cord.userData.sgKind = KIND.cord; RM.sash.userData.sgKind = KIND.cloth;
RM.lacquer.userData.sgKind = KIND.plate; RM.grip.userData.sgKind = KIND.cloth;
RM.tsuba.userData.sgKind = KIND.plate; RM.blade.userData.sgKind = KIND.cord;   // the blade is narrower than a glyph: a solid bright line, like the cords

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
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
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

// ------------------------------------------------------------------ dressing
// Called from Knight3D.useModelParts() on the GLB knight.
export function dressRonin(k, Cape) {
  const root = k.root;
  // 1) materials: lacquer, cord, hakama; the hair goes
  const recol = {
    steel: [0x1c2132, 0x05070d, KIND.plate, 0.35],
    engrave: [0x2b3146, 0x080a12, KIND.plate, 0.4],
    chain: [0x161820, 0x040507, KIND.cloth, 0.8],
    mail: [0x121319, 0x030304, KIND.cloth, 0.9],
    iron: [0x2a2c33, 0x07080a, KIND.plate, 0.5],
    brass: [0x6a5432, 0x140e05, KIND.plate, 0.5],
    edge: [0xe0321a, 0x5a0e04, KIND.cord, 0.7],      // plate trims become red lacing
    leather: [0xc8301a, 0x400a02, KIND.cord, 0.8],   // belt and straps: red cord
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
        x.name = 'hakama'; x.color.setHex(0x1e2438); x.emissive.setHex(0x05060c); x.userData.sgKind = KIND.cloth;
        continue;
      }
      const r = recol[x.name];
      if (!r) continue;
      x.color.setHex(r[0]); x.emissive.setHex(r[1]); x.userData.sgKind = r[2]; x.roughness = r[3]; x.metalness = 0.2;
    }
  });
  // the greatsword's scabbard is part of the armour mesh: its steel and brass
  // triangles are the only ones a hand's width behind the back (bind pose)
  root.traverse((m) => {
    if (!m.isMesh || !m.geometry.index || !['steel', 'brass'].includes(m.userData.ronMat)) return;
    const P = m.geometry.attributes.position, I = m.geometry.index;
    for (let t = 0; t < I.count; t += 3) {
      const a = I.getX(t);
      if (P.getZ(a) < -0.19 && P.getZ(I.getX(t + 1)) < -0.19 && P.getZ(I.getX(t + 2)) < -0.19) { I.setX(t + 1, a); I.setX(t + 2, a); }
    }
    I.needsUpdate = true;
  });
  const cape = root.getObjectByName('Cape'); if (cape) cape.visible = false;

  // 2) the kasa, riding the head bone
  const kasa = makeKasa();
  kasa.rotation.x = 0.06;        // brim dipped a touch over the eyes
  k.attach('Cabeca', kasa, { y: 0.075, fwd: 0.01, faceFwd: true });
  // chin cords: two red ties from inside the brim down to the jaw
  for (const sd of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.17, 0.008), RM.cord);
    c.position.set(sd * 0.115, -0.07, 0.03); c.rotation.z = sd * 0.22; c.rotation.x = -0.25;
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
  const dir = f.clone().multiplyScalar(-0.86).addScaledVector(up, -0.3).addScaledVector(r, 0.1).normalize();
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

  // 4) sash: two short tails knotted at the back of the hips
  const sash = [new Cape(2, 7, 0.1, 0.58, RM.sash, true), new Cape(2, 6, 0.085, 0.44, RM.sash, true)];
  for (const c of sash) k.extras.add(c.mesh);
  k.sash = sash;
  k.ronin = true;

  for (const g of [root, k.extras]) g.traverse((m) => { if (m.isMesh && !m.userData.raw) m.userData.fine = true; });
}

// per frame: the hat slides down over his face while he lies on his back
// (intro), and the sash tails, pinned behind the hips, are simulated in world
// space like the cape
const _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _ax = new THREE.Vector3();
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
  k.sash.forEach((c, i) => {
    c.mesh.visible = !lying;
    if (lying) { c.ready = false; return; }
    const x0 = i ? 0.05 : -0.05;
    const pins = [];
    for (let j = 0; j < c.cols; j++) {
      const x = x0 + (j / (c.cols - 1) - 0.5) * c.dx * (c.cols - 1);
      pins.push(hip.localToWorld(up.clone().multiplyScalar(0.1 * s).addScaledVector(r, x * s).addScaledVector(f, -0.16 * s)));
    }
    c.step(dt, pins, { c: _c, f: fw, ground: k.group.position.y, lim: -0.05 }, wind);
  });
}

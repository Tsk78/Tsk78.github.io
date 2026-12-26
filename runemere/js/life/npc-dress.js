import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lin, mixed } from '../../../js/palette.js';

// The townsfolk's clothes, cut in code around the CC0 base rig
// (../assets/knight/body.glb), the way tools/knight/build_knight.py dresses
// the ronin: every garment is authored in the rig's bind space (rest A-pose,
// metres before the NPC's scale, y up, the figure faces +z, its left is +x)
// and weighted to the rig's own bones, so cloth bends with the clips instead
// of hanging off one joint as a rigid primitive.
//
// The design rules come from Humanoit's character skills (stylization, body,
// fitting, clothing, hair and face), read for this project's terms:
//   - silhouette first: each figure must be recognisable as a flat shape, from
//     the front and in profile, at the game's camera distance, so each gets one
//     shape nobody else has (tailcoat and top hat, peaked cowl and bell
//     sleeves, hood and shoulder cape over a seated skirt)
//   - real cut: cloth grips where the body holds it (shoulders, collar, waist)
//     and hangs free below, flaring toward the hem; nothing floats, nothing
//     follows the body like a shell
//   - thickness wherever it shows in the outline: every free edge (hem, cuff,
//     hood rim, coat front) is a closed fold with a visible return, never a
//     paper-thin open cylinder; the lining is darker, so the opening reads
//   - folds where gravity or tension explains them: they start under the
//     support (shoulder, chest, waist), grow toward the hem and differ from
//     one another, no repeated ripples
//   - a readable head: the face sits in a dark recess (hood) or under a
//     strong brim, and gets two glyph glints for eyes, so it reads at a
//     distance through the glyph pass
// Each NPC's garments share one material with vertex colours: one draw call
// for all its cloth (rigid parts that animate on their own, the Tinker's hat
// and key, stay separate meshes).

const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

// rest-pose joints of body.glb (bind space), from the file's inverse binds
const J = {
  Quadril: V(0, 0.907, 0), Coluna: V(0, 1.005, 0), Peito: V(0, 1.17, 0), Pescoco: V(0, 1.434, 0), Cabeca: V(0, 1.536, 0.004),
  Braco_E: V(0.18, 1.38, 0), Antebraco_E: V(0.374, 1.187, 0), Mao_E: V(0.546, 1.015, 0),
  Braco_D: V(-0.18, 1.38, 0), Antebraco_D: V(-0.374, 1.187, 0), Mao_D: V(-0.546, 1.015, 0),
  Coxa_E: V(0.093, 0.907, 0), Canela_E: V(0.096, 0.478, 0.008), Pe_E: V(0.098, 0.088, -0.012),
  Coxa_D: V(-0.093, 0.907, 0), Canela_D: V(-0.096, 0.478, 0.008), Pe_D: V(-0.098, 0.088, -0.012),
};
export const HEAD_CENTRE = V(0, 1.665, 0.0);

// ------------------------------------------------------------------ weights
// Each returns { boneName: weight }; skin() keeps the four largest.
const add = (w, k, x) => { if (x > 1e-4) w[k] = (w[k] || 0) + x; return w; };
function spineW(y, w = {}, k = 1) {
  const a = ss(0.95, 1.08, y), b = ss(1.08, 1.24, y), c = ss(1.42, 1.5, y);
  add(w, 'Quadril', k * (1 - a));
  add(w, 'Coluna', k * a * (1 - b));
  add(w, 'Peito', k * b * (1 - c));
  add(w, 'Pescoco', k * c);
  return w;
}
// below the waist cloth follows the thighs more the lower it hangs; `shin`
// hands the part below the knee on to the shins (a seated skirt)
function skirtW(p, { top = 0.95, reach = 0.4, follow = 0.6, shin = 0 } = {}) {
  const t = ss(top, top - reach, p.y) * follow;
  const w = spineW(p.y, {}, 1 - t);
  const side = ss(-0.09, 0.09, p.x);
  const k = shin ? ss(0.56, 0.4, p.y) * shin : 0;
  add(w, 'Coxa_E', t * side * (1 - k)); add(w, 'Coxa_D', t * (1 - side) * (1 - k));
  add(w, 'Canela_E', t * side * k); add(w, 'Canela_D', t * (1 - side) * k);
  return w;
}
// a sleeve: shoulder -> upper arm -> forearm, blended at the elbow
function armW(p) {
  const s = p.x >= 0 ? 'E' : 'D';
  const a = J['Braco_' + s], e = J['Antebraco_' + s];
  const d = e.clone().sub(a), L = d.length(); d.divideScalar(L);
  const u = p.clone().sub(a).dot(d) / L;   // 0 shoulder, 1 elbow
  const w = {};
  const sh = ss(0.22, -0.05, u);           // the cap rides on the chest too
  const el = ss(0.88, 1.12, u);
  add(w, 'Peito', sh * 0.3);
  add(w, 'Braco_' + s, (1 - sh * 0.3) * (1 - el));
  add(w, 'Antebraco_' + s, (1 - sh * 0.3) * el);
  return w;
}
// the torso of a coat or robe: chest and spine, with the shoulder cap shared
// with the upper arm so a raised arm doesn't punch through it
function torsoW(p) {
  const w = spineW(p.y);
  const cap = ss(0.15, 0.24, Math.abs(p.x)) * ss(1.24, 1.34, p.y) * 0.45;
  if (cap > 0) { for (const k in w) w[k] *= 1 - cap; add(w, (p.x >= 0 ? 'Braco_E' : 'Braco_D'), cap); }
  return w;
}
// cloth that lies over the upper arm (a cape's sides, a coat's sleeve head)
// goes with the arm as it swings or reaches forward
function nearArm(p, w, k = 0.8) {
  const s = p.x >= 0 ? 'E' : 'D', a = J['Braco_' + s], e = J['Antebraco_' + s];
  const d = e.clone().sub(a), L = d.length(); d.divideScalar(L);
  const u = clamp(p.clone().sub(a).dot(d) / L, 0, 1);
  const dist = p.distanceTo(a.clone().addScaledVector(d, u * L));
  const f = ss(0.2, 0.07, dist) * ss(0.0, 0.35, u) * k;
  if (f <= 0) return w;
  for (const key in w) w[key] *= 1 - f;
  return add(w, 'Braco_' + s, f);
}
// a hood: the crown turns with the head, the drape on the shoulders stays
function hoodW(p) {
  const h = ss(1.47, 1.58, p.y), n = ss(1.4, 1.5, p.y) * (1 - h);
  const w = {};
  add(w, 'Cabeca', h); add(w, 'Pescoco', n); add(w, 'Peito', 1 - h - n);
  return w;
}

export function skin(geo, fn, bones) {
  const P = geo.attributes.position, n = P.count;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const p = V();
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(P, i);
    const e = Object.entries(fn(p)).filter(([k]) => bones[k] !== undefined).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const s = e.reduce((a, [, x]) => a + x, 0) || 1;
    e.forEach(([k, x], j) => { si[i * 4 + j] = bones[k]; sw[i * 4 + j] = x / s; });
    if (!e.length) { si[i * 4] = bones.Quadril; sw[i * 4] = 1; }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return geo;
}

// ----------------------------------------------------------------- panels
// A cloth panel from a grid of outer points G[row][col] (rows run down the
// garment, cols across or around it). It is given a real thickness: an inner
// wall offset inward (toward `axis(p)`), in the lining colour, and a closed
// return along each free edge, so hems and openings read as folded cloth.
//   wrap: cols close around; edges: which borders are free ('top', 'bottom',
//   'left', 'right'); colour(p, r, c) for the outside, lining for the inside.
function panel(G, { wrap = false, thick = 0.012, axis, colour, lining, edges = ['bottom'], edgeColour, line = 1 } = {}) {
  const R = G.length, C = G[0].length;
  const pos = [], col = [], uv = [], idx = [];
  const radial = (p) => p.clone().sub(axis(p));
  const N = G.map((row, r) => row.map((p, c) => {
    const cp = wrap ? (c + 1) % C : Math.min(c + 1, C - 1), cm = wrap ? (c - 1 + C) % C : Math.max(c - 1, 0);
    const rp = Math.min(r + 1, R - 1), rm = Math.max(r - 1, 0);
    const n = G[r][cp].clone().sub(G[r][cm]).cross(G[rp][c].clone().sub(G[rm][c]));
    const out = radial(p);
    if (n.lengthSq() < 1e-12) return out.normalize();
    n.normalize(); if (n.dot(out) < 0) n.negate();
    return n;
  }));
  const I = G.map((row, r) => row.map((p, c) => p.clone().addScaledVector(N[r][c], -thick)));
  // arc-length uvs (metres), so glyph cells keep one size over the cloth
  const uvs = (P) => {
    const U = P.map((row) => { let a = 0; return row.map((p, c) => (c ? (a += p.distanceTo(row[c - 1])) : 0)); });
    const Vv = P.map((row) => row.map(() => 0));
    for (let c = 0; c < C; c++) { let a = 0; for (let r = 1; r < R; r++) Vv[r][c] = (a += P[r][c].distanceTo(P[r - 1][c])); }
    return [U, Vv];
  };
  const tri = (a, b, c, ref) => {
    const A = V(pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]), B = V(pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2]), Cc = V(pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2]);
    const f = B.sub(A).cross(Cc.sub(A));
    if (f.lengthSq() < 1e-14) return;
    if (f.dot(ref) < 0) idx.push(a, c, b); else idx.push(a, b, c);
  };
  const vert = (p, c3, u, v) => { pos.push(p.x, p.y, p.z); col.push(c3.r, c3.g, c3.b); uv.push(u, v); return pos.length / 3 - 1; };
  const surface = (P, sign, colourOf, keep = () => true) => {
    const [U, Vv] = uvs(P);
    const id = P.map((row, r) => row.map((p, c) => vert(p, colourOf(p, r, c), U[r][c], Vv[r][c])));
    const CC = wrap ? C : C - 1;
    for (let r = 0; r < R - 1; r++) for (let c = 0; c < CC; c++) {
      if (!keep(r, c)) continue;
      const c1 = (c + 1) % C;
      const ref = N[r][c].clone().add(N[r + 1][c1]).multiplyScalar(sign);
      tri(id[r][c], id[r + 1][c], id[r][c1], ref);
      tri(id[r][c1], id[r + 1][c], id[r + 1][c1], ref);
    }
  };
  surface(G, 1, colour);
  // the lining: a band `line` cells deep inside each free edge, where an
  // opening shows it (the material is double-sided, so elsewhere the inside
  // of the outer wall stands in for it); Infinity lines the whole panel
  const has = (e) => edges.includes(e);
  surface(I, -1, () => lining, (r, c) => line === Infinity || (has('bottom') && r >= R - 1 - line) || (has('top') && r < line)
    || (!wrap && has('left') && c < line) || (!wrap && has('right') && c >= C - 1 - line));
  // the returns along free edges
  const ec = edgeColour || ((p, r, c) => colour(p, r, c));
  const strip = (list) => {   // list of [r, c, r2, c2] : the edge cell and its inner neighbour
    let u = 0;
    const ids = list.map(([r, c, r2, c2], i) => {
      if (i) u += G[r][c].distanceTo(G[list[i - 1][0]][list[i - 1][1]]);
      const out = G[r][c].clone().sub(G[r2][c2]).normalize();
      return { o: vert(G[r][c], ec(G[r][c], r, c), u, 0), i: vert(I[r][c], ec(G[r][c], r, c), u, thick), out };
    });
    for (let k = 0; k < ids.length - 1; k++) {
      const a = ids[k], b = ids[k + 1], ref = a.out.clone().add(b.out);
      tri(a.o, a.i, b.o, ref); tri(b.o, a.i, b.i, ref);
    }
  };
  const cols = (r, r2) => { const l = []; for (let c = 0; c < C; c++) l.push([r, c, r2, c]); if (wrap) l.push([r, 0, r2, 0]); return l; };
  const rows = (c, c2) => { const l = []; for (let r = 0; r < R; r++) l.push([r, c, r, c2]); return l; };
  if (edges.includes('bottom')) strip(cols(R - 1, R - 2));
  if (edges.includes('top')) strip(cols(0, 1));
  if (!wrap && edges.includes('left')) strip(rows(0, 1));
  if (!wrap && edges.includes('right')) strip(rows(C - 1, C - 2));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const mirrorX = (G) => G.map((row) => row.map((p) => V(-p.x, p.y, p.z)).reverse());

// rings of a garment that hangs around the torso: profile rows
// { y, rx, zf, zb, z }, theta from the front (+z) round through the figure's
// left (+x) to the back (pi). `range(y)` gives [from, to] for open panels.
function ringGrid(prof, { segs = 16, range = () => [0, TAU], fold = () => 0, hem = () => 0, sub = 2 } = {}) {
  const P = resample(prof, sub);
  return P.map((q, r) => {
    const [a0, a1] = range(q.y, r, P.length);
    const row = [];
    for (let c = 0; c <= segs; c++) {
      if (a1 - a0 >= TAU - 1e-6 && c === segs) break;   // closed ring: no duplicate column
      const th = a0 + (a1 - a0) * c / segs;
      const cz = Math.cos(th), sx = Math.sin(th);
      const k = 1 + fold(th, q.y, r, P.length);
      row.push(V(q.rx * sx * k, q.y + hem(th, q.y, r, P.length), (q.z || 0) + (cz > 0 ? q.zf : q.zb) * cz * k));
    }
    return row;
  });
}
// Catmull-Rom between profile rows (keeps every key, adds sub-1 between)
function resample(prof, sub) {
  if (sub <= 1) return prof;
  const keys = Object.keys(prof[0]);
  const out = [];
  for (let i = 0; i < prof.length - 1; i++) {
    const a = prof[Math.max(i - 1, 0)], b = prof[i], c = prof[i + 1], d = prof[Math.min(i + 2, prof.length - 1)];
    for (let j = 0; j < sub; j++) {
      const t = j / sub, o = {};
      for (const k of keys) {
        const A = a[k] ?? 0, B = b[k] ?? 0, Cc = c[k] ?? 0, D = d[k] ?? 0;
        o[k] = 0.5 * (2 * B + (-A + Cc) * t + (2 * A - 5 * B + 4 * Cc - D) * t * t + (-A + 3 * B - 3 * Cc + D) * t * t * t);
      }
      out.push(o);
    }
  }
  out.push({ ...prof[prof.length - 1] });
  return out;
}
// soft gravity folds: a few uneven crests whose depth grows below `from`
function folds(n, amp, from, to, seed = 1) {
  const ph = [hash(seed) * TAU, hash(seed + 1) * TAU, hash(seed + 2) * TAU];
  return (th, y) => {
    const k = ss(from, to, y) * amp;
    if (!k) return 0;
    // a sum of three waves with uneven spacing: crests of differing size
    return k * (0.55 * Math.cos(n * th + ph[0]) + 0.3 * Math.cos((n + 2) * th + ph[1] + y * 3) + 0.15 * Math.cos((n * 2 - 1) * th + ph[2]));
  };
}
// a tube along a path (sleeves). r(s) its radius; hang(s) drops the lower
// half of the cuff (a bell sleeve's hanging lip); oval squashes it fore-aft.
function sweepGrid(path, r, { segs = 10, hang = () => 0, oval = 1 } = {}) {
  const curve = new THREE.CatmullRomCurve3(path);
  const n = Math.max(6, path.length * 2);
  const out = [];
  for (let i = 0; i <= n; i++) {
    const s = i / n, p = curve.getPointAt(s), T = curve.getTangentAt(s);
    const side = T.clone().cross(V(0, 0, 1)).normalize();   // in the arm's plane
    const row = [];
    for (let c = 0; c < segs; c++) {
      const a = c / segs * TAU;
      const d = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(V(0, 0, 1), Math.sin(a) * oval);
      const q = p.clone().addScaledVector(d, r(s));
      const h = hang(s) * Math.max(0, -d.y / Math.max(1e-3, Math.hypot(d.x, d.y, d.z)));
      q.y -= h; q.addScaledVector(T, h * 0.5);
      row.push(q);
    }
    out.push(row);
  }
  return out;
}
// one side of a hood, cut like a real one: the face rim (s = 0) and the
// centre-back seam (s = 1, on x = 0) both run top -> bottom (t); between them
// the cloth rounds out over the head (w(t) is its half width). The mirrored
// half closes the seam.
function hoodGrid({ rim, seam, w, rows = 14, cols = 9 }) {
  const R = new THREE.CatmullRomCurve3(rim), S = new THREE.CatmullRomCurve3(seam);
  const G = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, a = R.getPoint(t), b = S.getPoint(t), W = w(t);
    const p1 = V(Math.max(W * 1.02, a.x), a.y * 0.6 + b.y * 0.4, a.z - 0.06);
    const p2 = V(W * 0.8, b.y * 0.7 + a.y * 0.3, b.z);
    const row = [];
    for (let j = 0; j <= cols; j++) {
      const s = j / cols, u = 1 - s;
      row.push(a.clone().multiplyScalar(u * u * u).addScaledVector(p1, 3 * u * u * s).addScaledVector(p2, 3 * u * s * s).addScaledVector(b, s * s * s));
    }
    G.push(row);
  }
  return G;
}

function garmentMaterial(name, { rough = 0.95, emissive = null, metal = 0 } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: rough, metalness: metal, side: THREE.DoubleSide });
  if (emissive) m.emissive = emissive;
  m.name = name;
  return m;
}
// one skinned mesh from several skinned pieces, bound to the rig's skeleton
function skinnedMesh(pieces, rig, mat, name) {
  const g = mergeGeometries(pieces.map(([geo, fn]) => skin(geo, fn, rig.bones)), false);
  const m = new THREE.SkinnedMesh(g, mat);
  m.name = name;
  rig.body.parent.add(m);
  m.bind(rig.body.skeleton, rig.body.bindMatrix);
  m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
  return m;
}
export function rigOf(root) {
  let body = null;
  root.traverse((m) => { if (m.isSkinnedMesh && !body) body = m; });
  const bones = {};
  body.skeleton.bones.forEach((b, i) => { bones[b.name] = i; });
  return { body, bones };
}
const paint = (c) => () => c;

// ------------------------------------------------------------------ Tinker
// A brass automaton dressed as a town gentleman. Silhouette: the tall hat
// and the tailcoat's split tails, cut away in front so the brass body and
// legs show; padded square shoulders and a stand collar. The coat is dark
// (the brass carries the light), lined in vermilion that shows at the turned
// lapels, the cuffs and inside the tails as they swing.
export function dressTinker(root) {
  const rig = rigOf(root);
  headShape(root);
  const coat = mixed('haze', 'ink', 0.35), lining = mixed('vermilion', 'ink', 0.35), lapel = mixed('vermilion', 'ink', 0.2);
  const brass = lin('gold').lerp(lin('ash'), 0.4);
  const prof = [
    { y: 1.505, rx: 0.098, zf: 0.07, zb: 0.095 },   // stand collar, turned out at the top
    { y: 1.47, rx: 0.098, zf: 0.072, zb: 0.09 },
    { y: 1.44, rx: 0.165, zf: 0.1, zb: 0.104 },
    { y: 1.4, rx: 0.225, zf: 0.115, zb: 0.125 },
    { y: 1.36, rx: 0.256, zf: 0.125, zb: 0.14 },    // padded shoulders, near two head widths across
    { y: 1.29, rx: 0.24, zf: 0.13, zb: 0.137 },
    { y: 1.18, rx: 0.205, zf: 0.138, zb: 0.118 },
    { y: 1.05, rx: 0.182, zf: 0.122, zb: 0.116 },   // nipped waist
    { y: 0.95, rx: 0.195, zf: 0.128, zb: 0.13 },
    { y: 0.8, rx: 0.212, zf: 0.14, zb: 0.148 },
    { y: 0.63, rx: 0.222, zf: 0.15, zb: 0.17 },
    { y: 0.5, rx: 0.228, zf: 0.16, zb: 0.185 },    // tails end at the back of the knee
  ];
  const D = Math.PI / 180;
  // the front opening (half angle from the front): a V at the collar, the
  // lapels nearly meeting at the chest, buttoned at the waist, then cut away
  // in a curve to the tails
  const gap = (y) => {
    if (y > 1.4) return (32 + (y - 1.4) * 250) * D;
    if (y > 1.08) return (8 + 24 * ss(1.08, 1.4, y)) * D;
    return (8 + 112 * ss(1.06, 0.82, y)) * D;
  };
  const split = (y) => (5 * ss(0.9, 0.82, y)) * D;   // the tails part at the back seam
  // lapels: the front edge rolls outward above the waist
  const lapelOut = (th, y) => { const g = gap(y); return 0.055 * ss(1.12, 1.22, y) * (1 - ss(1.36, 1.44, y)) * Math.max(0, 1 - (th - g) / (26 * D)); };
  const fold = (th, y) => lapelOut(th, y) + folds(5, 0.035, 0.9, 0.55, 3)(th, y);
  const half = ringGrid(prof, { segs: 10, sub: 1, range: (y) => [gap(y), Math.PI - split(y)], fold: (th, y) => fold(th, y) });
  const axisY = (p) => V(0, p.y, 0);
  const colour = (p) => {
    // the lapel facing: the band beside the front edge above the waist
    const th = Math.atan2(p.x, p.z);
    const a = Math.abs(th) - gap(p.y);
    return a < 20 * D && p.y > 1.13 && p.y < 1.43 ? lapel : coat;
  };
  const opts = { thick: 0.014, axis: axisY, colour, lining, edges: ['bottom', 'left', 'right', 'top'] };
  const coatL = panel(half, opts), coatR = panel(mirrorX(half), opts);
  // sleeves to just above the wrist (the brass hand shows), with a cuff
  const sleeve = (sgn) => {
    const a = J[sgn > 0 ? 'Braco_E' : 'Braco_D'], e = J[sgn > 0 ? 'Antebraco_E' : 'Antebraco_D'], h = J[sgn > 0 ? 'Mao_E' : 'Mao_D'];
    const path = [a.clone().lerp(e, -0.04), a.clone().lerp(e, 0.5), e.clone(), e.clone().lerp(h, 0.55), e.clone().lerp(h, 0.9)];
    const r = (s) => 0.08 + 0.022 * ss(0, 0.1, s) - 0.034 * ss(0.14, 0.5, s) + 0.012 * ss(0.84, 0.92, s);   // a full sleeve head, a cuff at the wrist
    return panel(sweepGrid(path, r, { segs: 8, oval: 0.92 }), {
      thick: 0.01, wrap: true, axis: (p) => { const d = h.clone().sub(a).normalize(); return a.clone().addScaledVector(d, p.clone().sub(a).dot(d)); },
      colour: (p) => (p.distanceTo(h) < 0.12 ? lapel : coat), lining, edges: ['bottom'],
    });
  };
  const mat = garmentMaterial('npc_tinker_coat', { rough: 0.8 });
  const cloth = skinnedMesh([[coatL, (p) => nearArm(p, torsoW(p), 0.5)], [coatR, (p) => nearArm(p, torsoW(p), 0.5)], [sleeve(1), armW], [sleeve(-1), armW]], rig, mat, 'tinker_coat');
  // tails swing with the stride: the coat below the waist follows the thighs a little
  reweight(cloth.geometry, (p) => (p.y < 0.95 ? skirtW(p, { top: 0.95, reach: 0.45, follow: 0.35 }) : null), rig.bones);

  // the top hat: crown flaring slightly to the top, a proud band, a brim
  // that curls up at the sides and dips fore and aft, its edge a rolled bead
  const hatC = mixed('ink', 'haze', 0.45), band = lin('vermilion').lerp(lin('ink'), 0.15);
  const pr = [
    [0.104, -0.002], [0.15, -0.004], [0.172, -0.001], [0.179, 0.006], [0.174, 0.013], [0.15, 0.012],   // brim, under then over
    [0.112, 0.012], [0.11, 0.016],                                                                     // into the crown
    [0.111, 0.018], [0.114, 0.022], [0.114, 0.058], [0.111, 0.062],                                     // the band, proud
    [0.106, 0.064], [0.103, 0.12], [0.108, 0.195], [0.112, 0.214], [0.108, 0.223], [0.09, 0.227], [0.04, 0.229], [0, 0.23],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const hatG = new THREE.LatheGeometry(pr, 20);
  {
    const P = hatG.attributes.position, cols = [];
    for (let i = 0; i < P.count; i++) {
      const j = i % pr.length, x = P.getX(i), z = P.getZ(i), r = Math.hypot(x, z);
      if (j <= 6) {   // the brim: curl up at the sides, dip front and back
        const e = ss(0.11, 0.179, r), sx = x / (r || 1), sz = z / (r || 1);
        P.setY(i, P.getY(i) + e * e * (0.045 * sx * sx - 0.012 * sz * sz));
      }
      P.setZ(i, z * 1.08);   // oval, like the head
      const c = j >= 8 && j <= 11 ? band : hatC;
      cols.push(c.r, c.g, c.b);
    }
    hatG.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    hatG.computeVertexNormals();
  }
  const hat = new THREE.Mesh(hatG, garmentMaterial('npc_tinker_hat', { rough: 0.7 }));
  hat.name = 'tinker_hat'; hat.castShadow = true;

  // the wind-up key: a shaft through the coat's back, a collar and a
  // two-lobed bow, in one mesh
  const keyParts = [];
  const shaft = new THREE.CylinderGeometry(0.014, 0.014, 0.15, 8); shaft.rotateX(Math.PI / 2); shaft.translate(0, 0, -0.075);
  const collar = new THREE.CylinderGeometry(0.026, 0.03, 0.025, 10); collar.rotateX(Math.PI / 2); collar.translate(0, 0, -0.012);
  keyParts.push(shaft, collar);
  for (const s of [-1, 1]) {
    const lobe = new THREE.TorusGeometry(0.048, 0.013, 6, 14); lobe.scale(0.8, 1, 1); lobe.rotateY(Math.PI / 2); lobe.translate(0, s * 0.058, -0.15);
    const web = new THREE.CircleGeometry(0.04, 12); web.scale(0.8, 1, 1); web.rotateY(Math.PI / 2); web.translate(0, s * 0.058, -0.15);
    // CircleGeometry is one-sided: a mirrored copy faces the other way
    const w2 = new THREE.CircleGeometry(0.04, 12); w2.scale(0.8, 1, 1); w2.rotateY(-Math.PI / 2); w2.translate(0, s * 0.058, -0.15);
    keyParts.push(lobe, web, w2);
  }
  const keyG = mergeGeometries(keyParts.map((g) => g.index ? g.toNonIndexed() : g).map((g) => { g.deleteAttribute('uv'); return g; }), false);
  const key = new THREE.Mesh(keyG, new THREE.MeshStandardMaterial({ color: brass, roughness: 0.4, metalness: 0.6, name: 'npc_tinker_key' }));
  key.name = 'tinker_key'; key.castShadow = true;
  return { cloth, hat, key, hatY: 0.24, eyes: [V(0.046, 0.128, 0.132), V(-0.046, 0.128, 0.132)] };
}
// replace weights on the vertices where fn returns an object
function reweight(geo, fn, bones) {
  const P = geo.attributes.position, SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight, p = V();
  for (let i = 0; i < P.count; i++) {
    p.fromBufferAttribute(P, i);
    const w = fn(p); if (!w) continue;
    const e = Object.entries(w).filter(([k]) => bones[k] !== undefined).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const s = e.reduce((a, [, x]) => a + x, 0) || 1;
    for (let j = 0; j < 4; j++) { SI.setComponent(i, j, e[j] ? bones[e[j][0]] : 0); SW.setComponent(i, j, e[j] ? e[j][1] / s : 0); }
  }
  SI.needsUpdate = SW.needsUpdate = true;
}

// --------------------------------------------------------------- Scrivener
// A ghost of a scribe. Silhouette: a tall peaked cowl over a dark face
// opening, wide bell sleeves that hang at the wrist, and a full robe that
// falls from the shoulders without a waist, flaring to a ragged hem that
// stops short of the floor (it doesn't walk). A cord at the waist breaks the
// long column and gives it scale.
export function dressScrivener(root) {
  const rig = rigOf(root);
  headShape(root, { dark: mixed('ink', 'haze', 0.15) });
  const robe = mixed('moon', 'haze', 0.42), fold = mixed('moon', 'haze', 0.6), lining = mixed('haze', 'ink', 0.55), hollow = lin('ink');
  const prof = [
    { y: 1.49, rx: 0.088, zf: 0.07, zb: 0.09 },
    { y: 1.44, rx: 0.14, zf: 0.1, zb: 0.11 },
    { y: 1.375, rx: 0.228, zf: 0.122, zb: 0.13 },
    { y: 1.27, rx: 0.226, zf: 0.135, zb: 0.13 },
    { y: 1.12, rx: 0.214, zf: 0.142, zb: 0.13 },    // falls straight from the chest
    { y: 0.98, rx: 0.212, zf: 0.142, zb: 0.138 },
    { y: 0.75, rx: 0.245, zf: 0.17, zb: 0.17 },
    { y: 0.45, rx: 0.29, zf: 0.215, zb: 0.215 },
    { y: 0.18, rx: 0.33, zf: 0.262, zb: 0.27 },
    { y: 0.05, rx: 0.355, zf: 0.29, zb: 0.3 },     // the hem flares
  ];
  const F = folds(7, 0.11, 1.15, 0.2, 11);
  // a cord belt cinches it a little at 1.0
  const cinch = (y) => -0.06 * Math.exp(-(((y - 1.0) / 0.035) ** 2));
  const hemRag = (th, y, r, n) => (r === n - 1 ? 0.035 * Math.sin(th * 9 + 1.3) + 0.025 * Math.sin(th * 4 + 0.4) + 0.015 : 0);
  const G = ringGrid(prof, { segs: 16, sub: 2, fold: (th, y) => F(th, y) + cinch(y), hem: hemRag });
  const colour = (p) => {
    // a little darker in the fold valleys: reads as depth through the glyphs
    const th = Math.atan2(p.x, p.z), f = F(th, p.y);
    return f < -0.03 ? fold : robe;
  };
  const robeG = panel(G, { wrap: true, thick: 0.016, axis: (p) => V(0, p.y, 0), colour, lining, edges: ['bottom', 'top'] });
  // bell sleeves: narrow at the shoulder, wide at the wrist, the lower lip
  // hanging well past the hand
  const sleeve = (sgn) => {
    const a = J[sgn > 0 ? 'Braco_E' : 'Braco_D'], e = J[sgn > 0 ? 'Antebraco_E' : 'Antebraco_D'], h = J[sgn > 0 ? 'Mao_E' : 'Mao_D'];
    const path = [a.clone().lerp(e, -0.1).add(V(-0.02 * sgn, 0, 0)), a.clone().lerp(e, 0.5), e.clone(), e.clone().lerp(h, 0.5), h.clone().lerp(e, -0.12)];
    const r = (s) => 0.082 + 0.075 * ss(0.35, 1, s) ** 1.4;
    return panel(sweepGrid(path, r, { segs: 9, hang: (s) => 0.2 * ss(0.45, 1, s) ** 1.5, oval: 0.95 }), {
      thick: 0.013, wrap: true, axis: (p) => { const d = h.clone().sub(a).normalize(); return a.clone().addScaledVector(d, p.clone().sub(a).dot(d)); },
      colour: () => robe, lining, edges: ['bottom'],
    });
  };
  // the cowl: a deep peaked hood whose point falls back past the crown
  const hoodHalf = hoodGrid({
    rim: [V(0, 1.85, 0.17), V(0.095, 1.82, 0.182), V(0.14, 1.7, 0.176), V(0.142, 1.56, 0.155), V(0.13, 1.44, 0.14)],
    seam: [V(0, 1.85, 0.17), V(0, 1.915, 0.11), V(0, 1.955, 0.0), V(0, 1.965, -0.15), V(0, 1.95, -0.33), V(0, 1.79, -0.21), V(0, 1.6, -0.2), V(0, 1.43, -0.17)],
    // round over the skull, in at the neck, out again over the shoulders
    w: (t) => 0.12 + 0.085 * ss(0, 0.25, t) - 0.04 * ss(0.4, 0.68, t) + 0.085 * ss(0.72, 1, t), rows: 10, cols: 6,
  });
  const hoodOpts = { thick: 0.02, line: Infinity, axis: () => HEAD_CENTRE, colour: () => robe, lining: hollow, edges: ['left', 'bottom'], edgeColour: () => fold };
  const hoodL = panel(hoodHalf, hoodOpts), hoodR = panel(mirrorX(hoodHalf), { ...hoodOpts, edges: ['right', 'bottom'] });
  // the cord: a rope round the cinch, knotted in front with two hanging ends
  const cord = new THREE.TorusGeometry(1, 0.013, 4, 20); cord.rotateX(Math.PI / 2);
  { const P = cord.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i); const a = Math.atan2(x, z); const rr = Math.hypot(x, z); const k = (rr - 1); P.setXYZ(i, Math.sin(a) * (0.165 + k), 1.0 + P.getY(i), Math.cos(a) * (0.118 + k) + 0.01); } cord.computeVertexNormals(); }
  const ends = [];
  for (const [dx, len] of [[0.025, 0.36], [-0.02, 0.29]]) {
    const e = new THREE.CylinderGeometry(0.011, 0.009, len, 5, 1); e.translate(dx, 1.0 - len / 2, 0.135);
    const tassel = new THREE.ConeGeometry(0.026, 0.06, 6); tassel.translate(dx, 1.0 - len - 0.02, 0.135);
    ends.push(e, tassel);
  }
  const cordC = lin('ash').lerp(lin('ink'), 0.25);
  const cordG = mergeGeometries([cord, ...ends].map((g) => { const n = g.attributes.position.count, c = []; for (let i = 0; i < n; i++) c.push(cordC.r, cordC.g, cordC.b); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g.index ? g : g; }), false);
  const mat = garmentMaterial('npc_scrivener_robe', { rough: 1, emissive: mixed('moon', 'ink', 0.82) });
  const cloth = skinnedMesh([
    [robeG, (p) => (p.y < 0.98 ? skirtW(p, { top: 0.98, reach: 0.6, follow: 0.35 }) : torsoW(p))],
    [sleeve(1), armW], [sleeve(-1), armW], [hoodL, hoodW], [hoodR, hoodW],
    [cordG, (p) => (p.y < 0.98 ? skirtW(p, { top: 0.98, reach: 0.5, follow: 0.3 }) : spineW(p.y))],
  ], rig, mat, 'scrivener_robe');
  return { cloth, eyes: [V(0.044, 0.126, 0.13), V(-0.044, 0.126, 0.13)] };
}

// -------------------------------------------------------------- Ferrywoman
// Seated in her boat. Silhouette: a soft rounded hood whose long tail falls
// down her back, a shoulder cape to the elbow, and a long skirt draped over
// her knees to the boards. Blue-grey outer layers over a paler skirt, so
// hood and cape separate from the lap; a pale rolled trim on the hood's rim
// and the cape's edges frames her at night; the face sits in the hood's shadow.
export function dressFerrywoman(root) {
  const rig = rigOf(root);
  headShape(root);
  const cloak = mixed('haze', 'moon', 0.12), trim = mixed('ash', 'haze', 0.35), lining = mixed('indigo', 'ink', 0.4), skirtC = mixed('ash', 'haze', 0.55);
  // the skirt: from the waist, over the thighs (it follows them into the
  // seated pose) and down the shins
  const skirt = [
    { y: 1.04, rx: 0.172, zf: 0.115, zb: 0.112 },
    { y: 0.93, rx: 0.205, zf: 0.135, zb: 0.13 },
    { y: 0.76, rx: 0.232, zf: 0.16, zb: 0.15 },
    { y: 0.52, rx: 0.245, zf: 0.175, zb: 0.16 },
    { y: 0.3, rx: 0.255, zf: 0.19, zb: 0.17 },
    { y: 0.1, rx: 0.27, zf: 0.2, zb: 0.18 },
  ];
  const SF = folds(6, 0.07, 0.85, 0.2, 21);
  const skirtG = panel(ringGrid(skirt, { segs: 14, sub: 2, fold: SF }), { wrap: true, thick: 0.014, axis: (p) => V(0, p.y, 0), colour: paint(skirtC), lining: lining, edges: ['bottom'] });
  // a fitted bodice from the waist to the collar, under the cape
  const bod = [
    { y: 1.47, rx: 0.075, zf: 0.07, zb: 0.08 },
    { y: 1.4, rx: 0.16, zf: 0.1, zb: 0.1 },
    { y: 1.33, rx: 0.21, zf: 0.115, zb: 0.112 },
    { y: 1.2, rx: 0.195, zf: 0.13, zb: 0.112 },
    { y: 1.06, rx: 0.172, zf: 0.115, zb: 0.112 },
  ];
  const bodG = panel(ringGrid(bod, { segs: 12, sub: 1 }), { wrap: true, thick: 0.008, axis: (p) => V(0, p.y, 0), colour: paint(skirtC.clone().multiplyScalar(0.8)), lining, edges: ['top'] });
  // the shoulder cape: a short circle cape to the elbow, open a hand's width
  // at the throat, longer at the back
  const cape = [
    { y: 1.47, rx: 0.1, zf: 0.085, zb: 0.1 },
    { y: 1.425, rx: 0.2, zf: 0.13, zb: 0.135 },
    { y: 1.37, rx: 0.29, zf: 0.165, zb: 0.175 },    // over the shoulder caps: her arms hang inside
    { y: 1.25, rx: 0.34, zf: 0.21, zb: 0.215, z: -0.01 },
    { y: 1.12, rx: 0.37, zf: 0.245, zb: 0.25, z: -0.015 },
  ];
  const CF = folds(5, 0.06, 1.38, 1.12, 31);
  const capeHem = (th, y, r, n) => (r === n - 1 ? -0.07 * (1 - Math.cos(th)) / 2 : r === n - 2 ? -0.035 * (1 - Math.cos(th)) / 2 : 0);   // longer at the back
  const capeG = panel(ringGrid(cape, { segs: 10, sub: 2, range: () => [0.18, Math.PI], fold: CF, hem: capeHem }), { thick: 0.014, axis: (p) => V(0, p.y, 0), colour: paint(cloak), lining, edges: ['bottom', 'left'], edgeColour: paint(trim) });
  const capeGR = panel(mirrorX(ringGrid(cape, { segs: 10, sub: 2, range: () => [0.18, Math.PI], fold: CF, hem: capeHem })), { thick: 0.014, axis: (p) => V(0, p.y, 0), colour: paint(cloak), lining, edges: ['bottom', 'right'], edgeColour: paint(trim) });
  // fitted sleeves to the wrist
  const sleeve = (sgn) => {
    const a = J[sgn > 0 ? 'Braco_E' : 'Braco_D'], e = J[sgn > 0 ? 'Antebraco_E' : 'Antebraco_D'], h = J[sgn > 0 ? 'Mao_E' : 'Mao_D'];
    const path = [a.clone().lerp(e, 0.12), a.clone().lerp(e, 0.55), e.clone(), e.clone().lerp(h, 0.5), e.clone().lerp(h, 0.93)];
    return panel(sweepGrid(path, (s) => 0.072 - 0.01 * ss(0, 0.6, s), { segs: 8 }), {
      thick: 0.008, wrap: true, axis: (p) => { const d = h.clone().sub(a).normalize(); return a.clone().addScaledVector(d, p.clone().sub(a).dot(d)); },
      colour: paint(skirtC.clone().multiplyScalar(0.8)), lining, edges: ['bottom'],
    });
  };
  // the hood: rounded over the crown, a deep brow, and a tail (liripipe)
  // that hangs down her back from the crown
  const hoodHalf = hoodGrid({
    rim: [V(0, 1.84, 0.17), V(0.105, 1.805, 0.182), V(0.15, 1.68, 0.172), V(0.156, 1.55, 0.15), V(0.152, 1.44, 0.136)],
    seam: [V(0, 1.84, 0.17), V(0, 1.945, 0.04), V(0, 1.925, -0.15), V(0, 1.74, -0.25), V(0, 1.5, -0.27), V(0, 1.28, -0.24)],
    w: (t) => 0.125 + 0.08 * ss(0, 0.25, t) - 0.03 * ss(0.4, 0.66, t) + 0.07 * ss(0.72, 1, t), rows: 10, cols: 6,
  });
  const hoodOpts = { thick: 0.02, line: Infinity, axis: () => HEAD_CENTRE, colour: paint(cloak), lining: lin('ink'), edges: ['left', 'bottom'], edgeColour: paint(trim) };
  const hoodL = panel(hoodHalf, hoodOpts), hoodR = panel(mirrorX(hoodHalf), { ...hoodOpts, edges: ['right', 'bottom'] });
  const mat = garmentMaterial('npc_ferrywoman_cloth', { rough: 1 });
  const cloth = skinnedMesh([
    [skirtG, (p) => (p.y < 0.98 ? skirtW(p, { top: 0.98, reach: 0.18, follow: 1, shin: 1 }) : spineW(p.y))],
    [bodG, torsoW], [capeG, torsoW], [capeGR, torsoW], [sleeve(1), armW], [sleeve(-1), armW], [hoodL, hoodW], [hoodR, hoodW],
  ], rig, mat, 'ferrywoman_cloth');
  return { cloth };
}

// the Ferrywoman's lantern pole: a crooked pole with a hanging cage lantern
// (the flame stays a glyph), one mesh in boat space
export function lanternPole(lamp) {
  const wood = mixed('dusk', 'ink', 0.45), iron = mixed('haze', 'ink', 0.5);
  const parts = [];
  const put = (g, c) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, a = []; for (let i = 0; i < n; i++) a.push(c.r, c.g, c.b); g.setAttribute('color', new THREE.Float32BufferAttribute(a, 3)); g.deleteAttribute('uv'); parts.push(g); };
  const bot = V(lamp.x - 0.1, 0.25, lamp.z), top = V(lamp.x - 0.22, lamp.y + 0.24, lamp.z);
  const pole = new THREE.CylinderGeometry(0.022, 0.03, bot.distanceTo(top), 6);
  pole.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), top.clone().sub(bot).normalize()));
  pole.translate((bot.x + top.x) / 2, (bot.y + top.y) / 2, bot.z); put(pole, wood);
  // the crook: a bent arm out over the lantern
  const arm = new THREE.TorusGeometry(0.11, 0.014, 5, 10, Math.PI * 0.9); arm.rotateZ(Math.PI * 0.05); arm.translate(top.x + 0.11, top.y - 0.02, top.z); put(arm, wood);
  const hookX = top.x + 0.22;
  const chain = new THREE.CylinderGeometry(0.005, 0.005, 0.06, 4); chain.translate(hookX, lamp.y + 0.17, lamp.z); put(chain, iron);
  // the lantern: a cap, four posts and a base round the flame
  const cap = new THREE.ConeGeometry(0.075, 0.07, 6); cap.translate(hookX, lamp.y + 0.115, lamp.z); put(cap, iron);
  const ring = new THREE.CylinderGeometry(0.068, 0.068, 0.018, 6, 1, true); ring.translate(hookX, lamp.y + 0.075, lamp.z); put(ring, iron);
  for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + Math.PI / 4; const b = new THREE.BoxGeometry(0.01, 0.17, 0.01); b.translate(hookX + Math.cos(a) * 0.058, lamp.y - 0.01, lamp.z + Math.sin(a) * 0.058); put(b, iron); }
  const base = new THREE.CylinderGeometry(0.07, 0.055, 0.03, 6); base.translate(hookX, lamp.y - 0.105, lamp.z); put(base, iron);
  const g = mergeGeometries(parts, false); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.85, name: 'npc_ferry_pole' }));
  m.name = 'ferry_pole'; m.castShadow = true;
  return { mesh: m, lamp: V(hookX, lamp.y, lamp.z) };
}

// Reshape the rig's head on a private copy of its geometry: its spiky hair
// would poke through a hat brim or a hood, so above the brow it is pressed
// into one smooth dome (a hair mass that reads as a shape, Humanoit's hair
// rule; the Tinker's brass skull, under hat and hood the hair's outline).
// `dark` also darkens the whole head with a vertex colour (the ghost has no
// face, only eyes in the dark of the cowl); the rest stays white so the body
// material's colour shows.
export function headShape(root, { dark = null } = {}) {
  const { body, bones } = rigOf(root);
  const g = body.geometry = body.geometry.clone();
  const P = g.attributes.position, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, n = P.count;
  const c = new Float32Array(n * 3).fill(1), C = V(0, 1.64, -0.015), R = V(0.13, 0.185, 0.145), p = V(), q = V();
  for (let i = 0; i < n; i++) {
    let h = 0;
    for (let j = 0; j < 4; j++) if (SI.getComponent(i, j) === bones.Cabeca) h += SW.getComponent(i, j);
    p.fromBufferAttribute(P, i);
    if (h > 0.5 && p.y > 1.68) {
      q.copy(p).sub(C).divide(R);
      const e = Math.cbrt(Math.abs(q.x) ** 3 + Math.abs(q.y) ** 3 + Math.abs(q.z) ** 3);
      if (e > 1) {
        p.sub(C).multiplyScalar(1 / e);
        const nn = q.copy(p).divide(R).divide(R).normalize();   // the dome's own normal
        g.attributes.normal.setXYZ(i, nn.x, nn.y, nn.z);
        P.setXYZ(i, p.x + C.x, p.y + C.y, p.z + C.z);
      }
    }
    if (dark) { const k = ss(0.3, 0.8, h); c[i * 3] = 1 + (dark.r - 1) * k; c[i * 3 + 1] = 1 + (dark.g - 1) * k; c[i * 3 + 2] = 1 + (dark.b - 1) * k; }
  }
  if (dark) { g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); body.material.vertexColors = true; }
}

import * as THREE from 'three';

// Realistic buildings modelled in code and dressed with photo-scanned PBR
// materials (Poly Haven, CC0, stored at 1k as WebP: colour, normal and AO/roughness). Every
// builder returns a Group in local space: ground at y = 0, front (door) facing
// +z, so world.js can turn it to face its stop.
//
// Texture coordinates are laid in metres (box projection in the mesh's own
// space), so stone courses and roof tiles keep a real size on every surface.

const TL = new THREE.TextureLoader();
const TILE = { churchstone: 2.2, towerstone: 2.6, beam: 1.4, plaster: 2.2, slate: 1.7, tiles: 1.8, cobble: 2.2, boards: 1.8, thatch: 2.4, found: 2.4, door: 2.0 };
const TEXS = {};
const GREY = new Set(['plaster']);     // colour comes from the tint (the scan is olive)

function greyscale(t) {
  const im = t.image, cv = document.createElement('canvas');
  cv.width = im.width; cv.height = im.height;
  const x = cv.getContext('2d'); x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, cv.width, cv.height), a = d.data;
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) sum += 0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2];
  const mean = sum / (a.length / 4), k = 215 / mean;
  for (let i = 0; i < a.length; i += 4) { const l = Math.min(255, (0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2]) * k); a[i] = a[i + 1] = a[i + 2] = l; }
  x.putImageData(d, 0, 0);
  const o = new THREE.CanvasTexture(cv);
  o.wrapS = o.wrapT = THREE.RepeatWrapping; o.anisotropy = 16; o.colorSpace = THREE.SRGBColorSpace;
  return o;
}
const MATS = new Map();

// The sets are big (about 8 MB), so they stream: loadBuildingMats()
// returns at once, every material starts as a flat colour close to its
// texture's average, and each set is attached when it arrives (materials made
// later pick it up straight away). `buildingMatsReady` resolves when all are in.
const AVG = { churchstone: 0x8a8379, towerstone: 0x807c74, beam: 0x6a5440, plaster: 0xd8d2c6, slate: 0x50535a, tiles: 0xa0553c, cobble: 0x7a766e, boards: 0x76675a, thatch: 0xa48a60, found: 0x7c776e, door: 0x664e38 };
export let buildingMatsReady = Promise.resolve();
// main.js holds the sets back until the intro's first models are in, so they
// don't share the connection with them (fast-loading, idea 3)
let hold = Promise.resolve();
export function holdBuildingMats(p) { hold = p; }
export function loadBuildingMats() {
  buildingMatsReady = hold.then(() => Promise.all(Object.keys(TILE).map(async (k) => {
    const [c, n, arm] = await Promise.all(['c', 'n', 'arm'].map((s) => TL.loadAsync(`assets/tex/hq/${k}_${s}.webp`)));
    for (const t of [c, n, arm]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; }
    c.colorSpace = THREE.SRGBColorSpace;
    TEXS[k] = { c: GREY.has(k) ? greyscale(c) : c, n, arm };
    for (const [key, m] of MATS) if (key.startsWith(k + '|')) dress(m, k);
  }))).catch((e) => console.warn('building textures', e));
  return buildingMatsReady;
}
function dress(m, k) {
  const t = TEXS[k];
  m.map = t.c; m.normalMap = t.n; m.roughnessMap = t.arm; m.aoMap = t.arm;
  m.color.copy(m.userData.tint);
  m.needsUpdate = true;
}

export function pbr(k, { tint = 0xffffff, rough = 1, normal = 1.2, side = THREE.FrontSide } = {}) {
  const key = [k, tint, rough, normal, side].join('|');
  if (!MATS.has(key)) {
    const m = new THREE.MeshStandardMaterial({
      normalScale: new THREE.Vector2(normal, -normal), aoMapIntensity: 1, roughness: rough, metalness: 0, side,
      color: new THREE.Color(AVG[k]).multiply(new THREE.Color(tint)),
    });
    m.userData.tint = new THREE.Color(tint);
    m.userData.tile = TILE[k];
    m.userData.grain = k === 'beam' || k === 'boards' || k === 'door';
    MATS.set(key, m);
    if (TEXS[k]) dress(m, k);
  }
  return MATS.get(key);
}

// ------------------------------------------------------------ geometry utils
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _v = new THREE.Vector3();

// box projection in object space, in metres / tile; faces facing up or down
// get u along x and v along z (so a roof slab built with its ridge along x
// gets tile rows running along the ridge)
export function boxUV(geo, tile = 2, grain = null) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    _a.fromBufferAttribute(p, i); _b.fromBufferAttribute(p, i + 1); _c.fromBufferAttribute(p, i + 2);
    _n.subVectors(_b, _a).cross(_v.subVectors(_c, _a));
    const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z);
    for (let k = 0; k < 3; k++) {
      _v.fromBufferAttribute(p, i + k);
      let u, v;
      let swap;
      if (ay >= ax && ay >= az) { u = _v.x; v = _v.z; swap = grain === 'x'; }
      else if (ax >= az) { u = -Math.sign(_n.x) * _v.z; v = _v.y; swap = grain === 'z'; }
      else { u = Math.sign(_n.z) * _v.x; v = _v.y; swap = grain === 'x'; }
      if (swap) { const tmp = u; u = v; v = tmp; }
      uv[(i + k) * 2] = u / tile; uv[(i + k) * 2 + 1] = v / tile;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

function scaleUV(geo, su, sv) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return geo;
}

function mesh(geo, m, { uv = true, grain = null } = {}) {
  const o = new THREE.Mesh(uv ? boxUV(geo, m.userData.tile ?? 2, grain) : geo, m);
  o.castShadow = o.receiveShadow = true;
  return o;
}

function box(w, h, d, m, x = 0, y = 0, z = 0) {
  // wood grain (texture v) runs along the longest side
  const grain = m.userData.grain ? (w >= h && w >= d ? 'x' : d >= h ? 'z' : 'y') : null;
  const o = mesh(new THREE.BoxGeometry(w, h, d), m, { grain });
  o.position.set(x, y, z);
  return o;
}

// opening outline: x centre, y sill, w width, h total height, arched top
function hole({ x, y, w, h, arch = true }, path = new THREE.Path()) {
  const r = w / 2;
  path.moveTo(x - r, y); path.lineTo(x + r, y);
  if (arch) { path.lineTo(x + r, y + h - r); path.absarc(x, y + h - r, r, 0, Math.PI, false); }
  else { path.lineTo(x + r, y + h); path.lineTo(x - r, y + h); }
  path.lineTo(x - r, y);
  return path;
}

// a wall panel in the XY plane, centred on x = 0, standing on y = 0, t thick
// (centred on z = 0), optional gable rising `gable` above h, with openings
function wall(w, h, t, m, { gable = 0, holes = [] } = {}) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h);
  if (gable) s.lineTo(0, h + gable);
  s.lineTo(-w / 2, h); s.lineTo(-w / 2, 0);
  for (const o of holes) s.holes.push(hole(o));
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 12 });
  g.translate(0, 0, -t / 2);
  return mesh(g, m);
}

// glass for an opening, set back into the wall; glows warm at night
export const glass = new THREE.MeshStandardMaterial({ color: 0x0d1114, roughness: 0.12, metalness: 0.4, emissive: 0xffa04a, emissiveIntensity: 0 });
const lead = new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.6, metalness: 0.6 });
export const iron = new THREE.MeshStandardMaterial({ color: 0x232325, roughness: 0.55, metalness: 0.75 });

function pane(o, z, { bars = true } = {}) {
  const g = new THREE.Group();
  const s = new THREE.Shape(); hole(o, s);
  const p = new THREE.Mesh(new THREE.ShapeGeometry(s, 12), glass);
  p.position.z = z; g.add(p);
  if (bars) {   // leaded glazing: a few mullions and transoms
    const top = o.y + o.h - (o.arch === false ? 0 : o.w / 2);
    for (let i = 1; i < 3; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.035, o.h, 0.03), lead); b.position.set(o.x - o.w / 2 + (o.w * i) / 3, o.y + o.h / 2, z + 0.01); b.scale.y = (top - o.y) / o.h + 0.25; b.position.y = o.y + ((top - o.y) / o.h + 0.25) * o.h / 2; g.add(b); }
    for (let yy = o.y + 0.45; yy < top; yy += 0.45) { const b = new THREE.Mesh(new THREE.BoxGeometry(o.w, 0.03, 0.03), lead); b.position.set(o.x, yy, z + 0.01); g.add(b); }
  }
  return g;
}

// a plank door with iron straps, w x h, front face at z = 0
function plankDoor(w, h, arch = false) {
  const g = new THREE.Group();
  const s = new THREE.Shape(); hole({ x: 0, y: 0, w, h, arch }, s);
  const d = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: false, curveSegments: 12 });
  d.translate(0, 0, -0.08);
  g.add(mesh(d, pbr('door', { tint: 0xb8a48c })));
  for (const yy of [0.35, h * 0.55]) { const b = box(w * 0.92, 0.07, 0.02, iron, 0, yy, 0.01); b.material = iron; g.add(b); }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.012, 6, 16), iron); ring.position.set(w * 0.3, h * 0.45, 0.03); g.add(ring);
  return g;
}

// gable roof, ridge along x (length len), spanning z (width w), rising `rise`
function gableRoof(len, w, rise, m, { over = 0.45, thick = 0.16, ridgeMat = null } = {}) {
  const g = new THREE.Group();
  const a = Math.atan2(rise, w / 2), L = (w / 2 + over) / Math.cos(a);
  for (const side of [1, -1]) {
    const geo = boxUV(new THREE.BoxGeometry(len + over * 2, thick, L), m.userData.tile);
    const s = new THREE.Mesh(geo, m); s.castShadow = s.receiveShadow = true;
    s.rotation.x = side * a;
    s.position.set(0, rise - (L / 2) * Math.sin(a) + thick / 2, side * (L / 2) * Math.cos(a));
    g.add(s);
  }
  if (ridgeMat) { const r = box(len + over * 2 + 0.05, 0.16, 0.26, ridgeMat, 0, rise + thick + 0.02, 0); r.rotation.x = Math.PI / 4; r.scale.set(1, 0.8, 0.8); g.add(r); }
  return g;
}

// round tower body with a flared footing; slit windows; returns { group, top }
function roundTower(r, h, m, { slits = 4 } = {}) {
  const g = new THREE.Group();
  const tile = m.userData.tile;
  const body = new THREE.CylinderGeometry(r, r * 1.04, h, 40, 6);
  scaleUV(body, (2 * Math.PI * r) / tile, h / tile);
  const b = new THREE.Mesh(body, m); b.position.y = h / 2; b.castShadow = b.receiveShadow = true; g.add(b);
  const fm = pbr('found', { tint: 0xd0ccc4 });
  const foot = new THREE.CylinderGeometry(r * 1.06, r * 1.22, 1.6, 40, 1);
  scaleUV(foot, (2 * Math.PI * r * 1.15) / fm.userData.tile, 1.6 / fm.userData.tile);
  const f = new THREE.Mesh(foot, fm); f.position.y = -0.4; f.castShadow = f.receiveShadow = true; g.add(f);
  for (let i = 0; i < slits; i++) {
    const a = 0.6 + i * 2.3, y = 2.6 + i * (h - 4) / Math.max(1, slits - 1) * 0.8;
    const p = pane({ x: 0, y: 0, w: 0.3, h: 0.95 }, 0, { bars: false });
    p.position.set(Math.sin(a) * (r + 0.005), y, Math.cos(a) * (r + 0.005)); p.rotation.y = a;
    const sill = box(0.5, 0.08, 0.16, fm, 0, -0.04, 0.04); p.add(sill);
    g.add(p);
  }
  return g;
}

function cone(r, h, segs, m, rot = 0) {
  const geo = new THREE.ConeGeometry(r, h, segs, 4, true);
  scaleUV(geo, (2 * Math.PI * r) / m.userData.tile, Math.hypot(r, h) / m.userData.tile);
  const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; o.rotation.y = rot;
  o.material.side = THREE.DoubleSide;
  return o;
}

function plinth(w, d, m, h = 2.2, top = 0.3) { return box(w, h, d, m, 0, top - h / 2, 0); }

// =============================================================== church
// A small stone parish church: nave along x with the door in the south (+z)
// wall, a square west tower at +x with belfry and slate spire.
export function buildChurch({ door } = {}) {
  const g = new THREE.Group();
  const st = pbr('churchstone', { tint: 0xe8e2d8 }), sl = pbr('slate', { tint: 0xc8ccd2 }), fd = pbr('found', { tint: 0xc9c4ba });
  const W = 5.6, Ln = 7.2, H = 4.6, T = 0.6, R = 3.3;
  g.add(plinth(Ln + 0.6, W + 0.6, fd, 2.6, 0.35));
  // side walls (along x); south wall has the door and two windows
  const win = (x) => ({ x, y: 1.7, w: 0.95, h: 2.3 });
  const dw = 2.1, dh = 3.25;
  const south = wall(Ln, H, T, st, { holes: [win(-2.4), { x: 0, y: 0.35, w: dw, h: dh }, win(2.4)] });
  south.position.set(0, 0.35, W / 2 - T / 2); g.add(south);
  for (const x of [-2.4, 2.4]) { const p = pane(win(x), -0.12); p.position.set(0, 0.35, W / 2 - T / 2); g.add(p); }
  const north = wall(Ln, H, T, st, { holes: [win(-2.4), win(0), win(2.4)] });
  north.position.set(0, 0.35, -W / 2 + T / 2); north.rotation.y = Math.PI; g.add(north);
  for (const x of [-2.4, 0, 2.4]) { const p = pane(win(x), -0.12); p.position.set(0, 0.35, -W / 2 + T / 2); p.rotation.y = Math.PI; g.add(p); }
  // east gable with a tall window, west gable (behind the tower)
  const ew = { x: 0, y: 1.6, w: 1.3, h: 3.4 };
  const east = wall(W, H, T, st, { gable: R, holes: [ew] });
  east.position.set(-Ln / 2 + T / 2, 0.35, 0); east.rotation.y = -Math.PI / 2; g.add(east);
  const ep = pane(ew, -0.12); ep.position.copy(east.position); ep.rotation.y = -Math.PI / 2; g.add(ep);
  const west = wall(W, H, T, st, { gable: R });
  west.position.set(Ln / 2 - T / 2, 0.35, 0); west.rotation.y = Math.PI / 2; g.add(west);
  // buttresses between the windows
  for (const x of [-Ln / 2 + 0.3, -1.2, 1.2]) for (const s of [1, -1]) {
    const b = box(0.55, 3.2, 0.7, st, x, 0.35 + 1.6, s * (W / 2 + 0.3)); g.add(b);
    const cap = box(0.6, 0.12, 0.85, fd, x, 0.35 + 3.24, s * (W / 2 + 0.3)); cap.rotation.x = s * 0.35; g.add(cap);
  }
  // interior darkness behind the glass and door (a dark box inside the nave)
  const inner = new THREE.Mesh(new THREE.BoxGeometry(Ln - 2 * T - 0.02, H - 0.05, W - 2 * T - 0.02), new THREE.MeshStandardMaterial({ color: 0x0a0907, roughness: 1, side: THREE.BackSide }));
  inner.position.y = 0.35 + (H - 0.05) / 2; g.add(inner);
  // roof
  const roof = gableRoof(Ln, W, R, sl, { ridgeMat: fd }); roof.position.y = 0.35 + H; g.add(roof);
  // door: the scanned castle door if we have it, else planks
  if (door) { const d = door.clone(); d.position.set(0, 0.35, W / 2 - T + 0.08); g.add(d); }
  else { const d = plankDoor(dw, dh, true); d.position.set(0, 0.35, W / 2 - T + 0.1); g.add(d); }
  const step = box(2.8, 0.2, 0.8, fd, 0, 0.25, W / 2 + 0.4); g.add(step);
  // tower at +x
  const TW = 3.3, TH = 11, tx = Ln / 2 + TW / 2 - 0.3, bel = { x: 0, y: TH - 3.3, w: 0.85, h: 1.8 };
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const holes = [bel];
    if (i === 0) holes.push({ x: 0, y: 3.4, w: 0.45, h: 1.2 });
    const p = wall(TW, TH, 0.5, st, { holes });
    p.position.set(tx + Math.sin(a) * (TW / 2 - 0.25), 0.35, Math.cos(a) * (TW / 2 - 0.25)); p.rotation.y = a;
    // skip the inner side that would be hidden in the nave? keep: it closes the tower
    g.add(p);
    if (i === 0) { const q = pane({ x: 0, y: 3.4, w: 0.45, h: 1.2 }, -0.1, { bars: false }); q.position.copy(p.position); q.rotation.y = a; g.add(q); }
  }
  const tInner = new THREE.Mesh(new THREE.BoxGeometry(TW - 1.02, TH, TW - 1.02), new THREE.MeshStandardMaterial({ color: 0x0b0a08, roughness: 1, side: THREE.BackSide }));
  tInner.position.set(tx, 0.35 + TH / 2, 0); g.add(tInner);
  { const pt = plinth(TW + 0.6, TW + 0.6, fd, 2.6, 0.6); pt.position.x = tx; g.add(pt); }
  for (const yy of [4.6, TH - 0.15]) g.add(box(TW + 0.3, 0.3, TW + 0.3, fd, tx, 0.35 + yy, 0));
  // bell in the belfry
  const bellPts = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; bellPts.push(new THREE.Vector2(0.18 + 0.32 * t * t + (t > 0.85 ? (t - 0.85) * 0.8 : 0), 0.85 - t * 0.85)); }
  const bell = new THREE.Mesh(new THREE.LatheGeometry(bellPts, 24), new THREE.MeshStandardMaterial({ color: 0x7a5a2c, roughness: 0.35, metalness: 0.9, side: THREE.DoubleSide }));
  bell.position.set(tx, 0.35 + TH - 3.1, 0); bell.castShadow = true; g.add(bell);
  g.add(box(TW - 1, 0.2, 0.2, pbr('beam'), tx, 0.35 + TH - 2.2, 0));
  // spire with a cross
  const sp = cone((TW + 0.5) / Math.SQRT2, 6.5, 4, sl, Math.PI / 4); sp.position.set(tx, 0.35 + TH + 3.25, 0); g.add(sp);
  const crossV = box(0.08, 1.0, 0.08, iron, tx, 0.35 + TH + 6.9, 0); crossV.material = iron; g.add(crossV);
  const crossH = box(0.55, 0.08, 0.08, iron, tx, 0.35 + TH + 7.1, 0); crossH.material = iron; g.add(crossH);
  g.userData.radius = 6.4;
  return g;
}

// =============================================================== market hall
// A timber market hall: open arcade on oak posts over a cobbled floor, a
// jettied timber-framed upper floor with plaster infill, clay-tile roof,
// stalls and produce under the arcade, canvas awnings out front.
export function buildMarket({ props } = {}) {
  const g = new THREE.Group();
  const bm = pbr('beam', { tint: 0xb08a62 }), pl = pbr('plaster', { tint: 0xeee2cc }), tl = pbr('tiles', { tint: 0xe2c8b8 });
  const fd = pbr('found', { tint: 0xc9c4ba }), cb = pbr('cobble', { tint: 0xd8d4cc }), bd = pbr('boards', { tint: 0xc0a890 });
  const W = 5.4, D = 3.8, P = 2.55, U = 2.3, J = 0.35;   // width, depth, post height, upper storey, jetty
  g.add(plinth(W + 0.8, D + 0.8, fd, 2.2, 0.12));
  g.add(box(W + 0.6, 0.06, D + 0.6, cb, 0, 0.15, 0));
  // posts on stone pads around the arcade, solid back wall
  const xs = [-W / 2, -W / 6, W / 6, W / 2];
  for (const x of xs) for (const z of [D / 2, -D / 2]) {
    g.add(box(0.42, 0.3, 0.42, fd, x, 0.3, z));
    g.add(box(0.26, P, 0.26, bm, x, 0.45 + P / 2, z));
    if (z > 0) for (const s of [1, -1]) { if ((s < 0 && x === xs[0]) || (s > 0 && x === xs[3])) continue; const br = box(0.12, 0.9, 0.12, bm, x + s * 0.32, 0.45 + P - 0.35, z); br.rotation.z = -s * 0.75; g.add(br); }
  }
  for (const z of [0]) for (const x of [-W / 2, W / 2]) { g.add(box(0.42, 0.3, 0.42, fd, x, 0.3, z)); g.add(box(0.26, P, 0.26, bm, x, 0.45 + P / 2, z)); }
  const back = box(W, P, 0.3, fd, 0, 0.45 + P / 2, -D / 2 + 0.05); g.add(back);
  // floor of the upper storey: a heavy beam frame and joist ends showing
  const fy = 0.45 + P;
  g.add(box(W + 2 * J + 0.1, 0.3, D + 2 * J + 0.1, bm, 0, fy + 0.15, 0));
  for (let x = -W / 2; x <= W / 2 + 0.01; x += 0.45) g.add(box(0.14, 0.14, D + 2 * J + 0.25, bm, x, fy - 0.02, 0));
  // upper storey: plaster panels in a timber frame (studs, rails, braces)
  const uy = fy + 0.3, uw = W + 2 * J, ud = D + 2 * J;
  const panel = (len, rot, px, pz, windows) => {
    const grp = new THREE.Group();
    const holes = windows.map((x) => ({ x, y: 0.75, w: 0.7, h: 0.85, arch: false }));
    grp.add(wall(len, U, 0.16, pl, { holes }));
    for (const x of windows) { const p = pane({ x, y: 0.75, w: 0.7, h: 0.85, arch: false }, -0.03); grp.add(p); }
    const f = (w, h, x, y, rz = 0) => { const b = box(w, h, 0.2, bm, x, y, 0.03); b.rotation.z = rz; grp.add(b); };
    f(len, 0.2, 0, 0.1); f(len, 0.2, 0, U - 0.1); f(len, 0.14, 0, 0.68); f(len, 0.14, 0, 1.66);
    const n = Math.round(len / 0.9);
    for (let i = 0; i <= n; i++) f(0.18, U, -len / 2 + (len * i) / n, U / 2);
    for (let i = 0; i < n; i++) { const x = -len / 2 + (len * (i + 0.5)) / n; if (windows.some((w) => Math.abs(w - x) < 0.5)) continue; f(0.13, 0.95, x, 0.2 + 0.47, (i % 2 ? 1 : -1) * 0.75); }
    grp.position.set(px, uy, pz); grp.rotation.y = rot;
    g.add(grp);
  };
  panel(uw, 0, 0, ud / 2 - 0.08, [-1.9, 0, 1.9]);
  panel(uw, Math.PI, 0, -ud / 2 + 0.08, [-1, 1]);
  panel(ud - 0.16, Math.PI / 2, uw / 2 - 0.08, 0, [0]);
  panel(ud - 0.16, -Math.PI / 2, -uw / 2 + 0.08, 0, [0]);
  // gable ends (plaster triangles with a king post) and the tile roof, ridge along x
  const R = 2.3;
  for (const s of [1, -1]) {
    const tri = wall(ud, 0.001, 0.16, pl, { gable: R }); tri.position.set(s * (uw / 2 - 0.08), uy + U, 0); tri.rotation.y = s * Math.PI / 2; g.add(tri);
    const kp = box(0.2, R - 0.2, 0.2, bm, s * (uw / 2 - 0.02), uy + U + (R - 0.2) / 2, 0); g.add(kp);
    for (const t of [1, -1]) { const r = box(0.16, Math.hypot(ud / 2, R) - 0.1, 0.18, bm, s * (uw / 2 - 0.02), uy + U + R / 2, t * ud / 4); r.rotation.x = t * Math.atan2(ud / 2, R); g.add(r); }
  }
  const roof = gableRoof(uw, ud, R, tl, { over: 0.5, ridgeMat: tl }); roof.position.y = uy + U; g.add(roof);
  const inner = new THREE.Mesh(new THREE.BoxGeometry(uw - 0.4, U, ud - 0.4), new THREE.MeshStandardMaterial({ color: 0x0b0907, roughness: 1, side: THREE.BackSide }));
  inner.position.y = uy + U / 2; g.add(inner);
  // stall tables under the arcade
  const tables = [];
  for (const [x, z, w, d] of [[-1.6, -0.7, 1.7, 0.75], [1.6, -0.7, 1.7, 0.75], [0, 0.65, 1.5, 0.7]]) {
    g.add(box(w, 0.06, d, bd, x, 0.95, z));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.07, 0.78, 0.07, bm, x + sx * (w / 2 - 0.08), 0.56, z + sz * (d / 2 - 0.08)));
    tables.push({ x, z, w, d, y: 0.98 });
  }
  // canvas awnings over benches outside the front, either side of the entrance
  // canvas awnings over benches at the south gable end (+x); built facing +z
  // with the wall at z = 0, then turned to face +x
  const awn = (x, col) => {
    const sg = new THREE.Group();
    const geo = new THREE.PlaneGeometry(1.9, 1.5, 12, 8);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = p.getX(i) / 0.95, v = (p.getY(i) + 0.75) / 1.5; p.setZ(i, -Math.sin(v * Math.PI) * 0.08 * (1 - u * u * 0.3) - (1 - u * u) * 0.04); }
    geo.computeVertexNormals();
    const m = new THREE.MeshPhysicalMaterial({ map: stripes(col), roughness: 0.92, sheen: 0.6, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.8, side: THREE.DoubleSide });
    const a = new THREE.Mesh(geo, m); a.castShadow = a.receiveShadow = true;
    a.rotation.x = -Math.PI / 2 + 0.45; a.position.set(x, fy - 0.45, 0.65);
    sg.add(a);
    for (const sx of [-0.92, 0.92]) sg.add(box(0.07, fy - 0.85, 0.07, bm, x + sx, (fy - 0.85) / 2 + 0.15, 1.3));
    sg.add(box(1.8, 0.06, 0.6, bd, x, 0.86, 0.95));
    for (const sx of [-0.8, 0.8]) sg.add(box(0.06, 0.72, 0.5, bm, x + sx, 0.5, 0.95));
    sg.rotation.y = Math.PI / 2; sg.position.x = W / 2 + J;
    g.add(sg);
    tables.push({ x: W / 2 + J + 0.95, z: -x, w: 0.6, d: 1.8, y: 0.89, along: 'z' });
  };
  awn(-1.0, ['#6e3028', '#cfc3aa']); awn(1.0, ['#3e4a52', '#cfc3aa']);
  g.userData.tables = tables;
  g.userData.radius = 3.9;
  return g;
}

function stripes([a, b]) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? b : a; x.fillRect(i * 32, 0, 32, 64); }
  // weave noise and weathering
  const d = x.getImageData(0, 0, 256, 64);
  for (let i = 0; i < d.data.length; i += 4) { const n = (Math.random() - 0.5) * 18 + ((i / 4) % 2 ? 4 : -4); for (let k = 0; k < 3; k++) d.data[i + k] = Math.max(0, Math.min(255, d.data[i + k] * 0.92 + n)); }
  x.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// =============================================================== round towers
// kind 'roof': conical slate roof on a corbelled eave (the key tower);
// kind 'signal': crenellated top with an iron fire basket (the signal tower)
export function buildTower(kind = 'roof') {
  const g = new THREE.Group();
  const st = pbr('towerstone', { tint: 0xe4ded2 }), sl = pbr('slate', { tint: 0xc0c4ca }), fd = pbr('found', { tint: 0xc9c4ba });
  const r = 2.0, h = kind === 'roof' ? 8.2 : 9.2;
  const t = roundTower(r, h, st, { slits: 3 }); g.add(t);
  // door with a stone arch surround, facing +z
  const d = plankDoor(1.1, 2.0, true); d.position.set(0, 0.05, r + 0.02); g.add(d);
  const arch = new THREE.Mesh(boxUV(new THREE.TorusGeometry(0.66, 0.14, 8, 20, Math.PI), fd.userData.tile), fd);
  arch.position.set(0, 0.05 + 2.0 - 0.55, r + 0.04); arch.castShadow = true; g.add(arch);
  for (const s of [1, -1]) g.add(box(0.26, 1.45, 0.26, fd, s * 0.66, 0.05 + 0.72, r + 0.04));
  g.add(box(1.6, 0.18, 0.7, fd, 0, 0.05, r + 0.3));
  // corbelled band
  const band = new THREE.CylinderGeometry(r + 0.28, r + 0.02, 0.5, 40);
  scaleUV(band, (2 * Math.PI * r) / fd.userData.tile, 0.5 / fd.userData.tile);
  const bnd = new THREE.Mesh(band, fd); bnd.position.y = h + 0.25; bnd.castShadow = bnd.receiveShadow = true; g.add(bnd);
  for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; const c = box(0.22, 0.4, 0.3, fd, Math.sin(a) * (r + 0.1), h - 0.15, Math.cos(a) * (r + 0.1)); c.rotation.y = a; g.add(c); }
  if (kind === 'roof') {
    const top = new THREE.CylinderGeometry(r + 0.22, r + 0.22, 1.2, 40);
    scaleUV(top, (2 * Math.PI * r) / st.userData.tile, 1.2 / st.userData.tile);
    const tp = new THREE.Mesh(top, st); tp.position.y = h + 1.1; tp.castShadow = tp.receiveShadow = true; g.add(tp);
    const roof = cone(r + 0.75, 4.6, 40, sl); roof.position.y = h + 1.7 + 2.3; g.add(roof);
    const fin = box(0.06, 1.1, 0.06, iron, 0, h + 1.7 + 4.6 + 0.4, 0); fin.material = iron; g.add(fin);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.42, 6, 2), new THREE.MeshStandardMaterial({ color: 0x7a2a22, roughness: 0.9, side: THREE.DoubleSide }));
    flag.position.set(0.36, h + 1.7 + 4.6 + 0.7, 0); g.add(flag); g.userData.flag = flag;
    for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.3; const p = pane({ x: 0, y: 0, w: 0.5, h: 0.75 }, 0, { bars: false }); p.position.set(Math.sin(a) * (r + 0.225), h + 0.75, Math.cos(a) * (r + 0.225)); p.rotation.y = a; g.add(p); }
  } else {
    const ring = new THREE.CylinderGeometry(r + 0.22, r + 0.22, 0.9, 40, 1, true);
    scaleUV(ring, (2 * Math.PI * r) / st.userData.tile, 0.9 / st.userData.tile);
    const rg = new THREE.Mesh(ring, st); rg.position.y = h + 0.95; rg.material.side = THREE.DoubleSide; rg.castShadow = rg.receiveShadow = true; g.add(rg);
    g.add(box(r * 2, 0.12, r * 2, fd, 0, h + 0.5, 0));
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; const m = box(0.55, 0.65, 0.42, st, Math.sin(a) * (r + 0.05), h + 1.7, Math.cos(a) * (r + 0.05)); m.rotation.y = a; g.add(m); }
    // fire basket on a post
    const post = box(0.12, 1.2, 0.12, iron, 0, h + 1.1, 0); post.material = iron; g.add(post);
    const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.24, 0.42, 10, 1, true), new THREE.MeshStandardMaterial({ color: 0x1d1c1c, roughness: 0.6, metalness: 0.8, wireframe: true }));
    basket.position.y = h + 1.85; g.add(basket);
    const fire = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.7, 10), new THREE.MeshStandardMaterial({ color: 0xffa040, emissive: 0xff6a1a, emissiveIntensity: 0, roughness: 1, transparent: true, opacity: 0.92 }));
    fire.position.y = h + 2.2; g.add(fire); g.userData.fire = fire;
  }
  g.userData.radius = r + 0.6;
  return g;
}

// =============================================================== watermill
// Stone ground floor and boarded upper floor under a thatched roof; the wheel
// hangs on its -z side (world.js turns that side into the river).
export function buildMill() {
  const g = new THREE.Group();
  const fd = pbr('found', { tint: 0xd0cbc0 }), bd = pbr('boards', { tint: 0xb09a84 }), th = pbr('thatch', { tint: 0xf0e2c4 }), bm = pbr('beam', { tint: 0x9a7a5a });
  const W = 4.0, D = 3.8, z0 = 0.35, G = 2.2, U = 1.7, R = 2.4;
  const cz = z0 + D / 2;
  const base = new THREE.Group();
  const front = wall(W, G, 0.45, fd, { holes: [{ x: 0.6, y: 0, w: 1.1, h: 2.0, arch: true }] }); front.position.set(0, 0, cz + D / 2 - 0.22); base.add(front);
  const fdoor = plankDoor(1.1, 2.0, true); fdoor.position.set(0.6, 0, cz + D / 2 - 0.35); base.add(fdoor);
  const backw = wall(W, G, 0.45, fd); backw.position.set(0, 0, z0 + 0.22); base.add(backw);
  for (const s of [1, -1]) {
    const sw = wall(D, G, 0.45, fd, { holes: [{ x: 0, y: 1.0, w: 0.6, h: 0.8, arch: false }] }); sw.position.set(s * (W / 2 - 0.22), 0, cz); sw.rotation.y = s * Math.PI / 2; base.add(sw);
    const p = pane({ x: 0, y: 1.0, w: 0.6, h: 0.8, arch: false }, -0.1); p.position.copy(sw.position); p.rotation.y = sw.rotation.y; base.add(p);
  }
  { const pt = plinth(W + 0.4, D + 0.4, fd, 2.4, 0.15); pt.position.z = cz; base.add(pt); }
  g.add(base);
  // boarded upper floor, slightly jettied
  const uy = G;
  g.add(box(W + 0.4, 0.22, D + 0.4, bm, 0, uy + 0.11, cz));
  for (const [len, rot, x, z, win] of [[W + 0.3, 0, 0, cz + D / 2 + 0.07, true], [W + 0.3, Math.PI, 0, cz - D / 2 - 0.07, false], [D + 0.3, Math.PI / 2, W / 2 + 0.07, cz, true], [D + 0.3, -Math.PI / 2, -W / 2 - 0.07, cz, false]]) {
    const holes = win ? [{ x: 0, y: 0.55, w: 0.7, h: 0.75, arch: false }] : [];
    const p = wall(len, U, 0.12, bd, { holes }); p.position.set(x, uy + 0.22, z); p.rotation.y = rot; g.add(p);
    if (win) { const q = pane(holes[0], -0.03); q.position.copy(p.position); q.rotation.y = rot; g.add(q); }
    for (const s of [-1, 1]) { const c = box(0.2, U, 0.2, bm, x + Math.cos(rot) * s * len / 2, uy + 0.22 + U / 2, z - Math.sin(rot) * s * len / 2); g.add(c); }
  }
  for (const s of [1, -1]) { const tri = wall(D + 0.3, 0.001, 0.12, bd, { gable: R }); tri.position.set(s * (W / 2 + 0.07), uy + 0.22 + U, cz); tri.rotation.y = s * Math.PI / 2; g.add(tri); }
  const roof = gableRoof(D + 0.3, W + 0.3, R, th, { over: 0.55, thick: 0.4 }); roof.rotation.y = Math.PI / 2; roof.position.set(0, uy + 0.22 + U, cz); g.add(roof);
  const inner = new THREE.Mesh(new THREE.BoxGeometry(W - 0.95, G + U, D - 0.95), new THREE.MeshStandardMaterial({ color: 0x0b0907, roughness: 1, side: THREE.BackSide }));
  inner.position.set(0, (G + U) / 2, cz); g.add(inner);
  // the wheel: two rims of segments, spokes and paddles, on an axle into the wall
  const wheel = new THREE.Group();
  const WR = 1.75, WW = 0.8, N = 16, wood = pbr('boards', { tint: 0x7a6858 });
  for (const s of [-1, 1]) {
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, seg = 2 * WR * Math.sin(Math.PI / N) + 0.04;
      const b = box(seg, 0.16, 0.08, wood, 0, 0, 0); b.position.set(Math.cos(a + Math.PI / N) * WR, Math.sin(a + Math.PI / N) * WR, s * WW / 2); b.rotation.z = a + Math.PI / N + Math.PI / 2; wheel.add(b);
    }
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; const sp = box(WR, 0.1, 0.08, wood, Math.cos(a) * WR / 2, Math.sin(a) * WR / 2, s * WW / 2); sp.rotation.z = a; wheel.add(sp); }
  }
  for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; const p = box(0.06, 0.5, WW, wood, Math.cos(a) * (WR - 0.15), Math.sin(a) * (WR - 0.15), 0); p.rotation.z = a; wheel.add(p); }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, WW + 0.2, 12), iron); hub.rotation.x = Math.PI / 2; wheel.add(hub);
  wheel.position.set(0, 1.25, z0 - WW / 2 - 0.25);
  g.add(wheel);
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.0, 10), iron); axle.rotation.x = Math.PI / 2; axle.position.set(0, 1.25, z0 - 0.1); g.add(axle);
  // wooden chute bringing water onto the wheel from upstream (+x)
  const chute = new THREE.Group();
  chute.add(box(3.2, 0.06, 0.6, wood, 0, 0, 0)); for (const s of [1, -1]) chute.add(box(3.2, 0.22, 0.05, wood, 0, 0.11, s * 0.3));
  chute.position.set(-1.8, 3.05, wheel.position.z); chute.rotation.z = 0.08; g.add(chute);
  for (const x of [-3.0]) g.add(box(0.14, 3.6, 0.14, bm, x, 1.2, wheel.position.z));
  g.userData.wheel = wheel;
  g.userData.radius = 2.8;
  return g;
}

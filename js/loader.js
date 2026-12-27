// Loading screen: a swarm of glyphs builds one of the world's own objects in
// 3D while a small editor panel underneath says what the load is really doing.
//
// The top of the screen is a point cloud of a few thousand monospace glyphs
// (fewer on phones) that swirl on a curl field and settle, stage by stage, into
// an object that turns slowly in perspective. Each stage is tied to a real
// load step, so the object is finished when the world is. Each visit picks an
// object at random, never last visit's (localStorage); ?shape=NAME forces one.
//   main valley: stone (the sword in the stone), arch (the Waystone Arch),
//                kasa (the ronin's hat), torii (a gate), koi
//   Runemere:    runes (the Waystone Arch, runes lit), keep (Beacon Keep),
//                moon (a crescent over the Mere), ronin
// The panel shows the step as a function in a boot file, a short snippet of
// what that step runs (typed as the step's progress advances), a status dot,
// frame N/450 from the progress and the count of settled glyphs.
//
// main.js reports progress through window.__loadP (0..1) and the step through
// window.__loadMsg; #loader stays a live region whose .msg says the step in
// plain words. With reduced motion nothing swirls: the glyphs sit in place and
// the object fills in steps. Plain 2D canvas with a pre-rendered glyph atlas,
// no three.js, so it runs before anything else has arrived; it stops by itself
// once #loader is removed. ?loader=classic (or ?loader=N) loads the earlier
// glyph scenes from js/loader-classic.js instead.
(() => {
  const root = document.getElementById('loader');
  if (!root) return;
  const here = document.currentScript && document.currentScript.src;
  if (/[?&]loader=(classic|\d+)/.test(location.search) && here) {
    const s = document.createElement('script');
    s.src = new URL('loader-classic.js', here).href;
    document.head.appendChild(s);
    return;
  }

  const RUNE = root.dataset.world === 'runemere';
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = Math.min(innerWidth, innerHeight) < 700 || matchMedia('(pointer: coarse)').matches;
  const N = Math.min(20000, +(/[?&]glyphs=(\d+)/.exec(location.search) || [])[1] || (small ? 3600 : 7200));   // ?glyphs=N to test

  // palette (css/style.css :root, js/palette.js)
  const INK = '#07080c';
  const COLS = [[255, 178, 74], [255, 207, 90], [222, 128, 52], [58, 214, 184], [232, 220, 196]];   // amber, gold, ember, teal, bone
  const ALV = [0.16, 0.34, 0.62, 1];   // the four brightness levels in the atlas
  const GLYPHS = RUNE ? '|/\\<>^vXY+*=:;#%01' : '01{}[]()<>=+-*/;:#%';

  // ------------------------------------------------------------ the steps
  // [what main.js says, function, status, code]. Code is a short honest
  // summary of what that step runs (js/main.js boot(), runemere/js/main.js).
  const STEPS = RUNE ? {
    file: 'runemere/boot.js',
    at: [0, 0.35, 0.6, 0.85],
    list: [
      ['Raising the hills', 'raise_hills', 'raising the hills', 18, `function raiseHills() {
  const terrain = new Terrain({ mobile });
  scene.add(terrain.ground);
  // the ground prints glyphs too
  surfaceGlyphs(terrain.ground.material, 0.16, 0.55);
  scene.add(terrain.buildWater());
  progress(0.3);
}`],
      ['Filling the Mere', 'fill_mere', 'filling the mere', 41, `function fillMere() {
  const landmarks = new Landmarks({ scene, terrain });
  landmarks.list.forEach(setupLights);
  progress(0.4);
  const player = new Player({ terrain, landmarks });
  rig.setColliders(landmarks.list.map((s) => s.group));
  progress(0.5);
}`],
      ['Lighting the runes', 'light_runes', 'lighting the runes', 67, `function lightRunes() {
  ascii.collect();
  rig.apply(rig.keyPose('K0'));
  renderer.setAnimationLoop(frame);   // first frame
  progress(0.6);
  // zone 0: the arch, its runes and its lantern
  landmarks.loadModels('models/', ['A']);
}`],
      ['Waking the ronin', 'wake_ronin', 'waking the ronin', 92, `async function wakeRonin() {
  await player.load(loader.manager);
  heroGlyphs(player.object, 0.03);
  progress(0.9);
  await intro;
  progress(1);
  liftLoader();
}`],
    ],
    done: ['runemere/render.js', 'render_frame', 'rendering', 12, `function frame(t) {
  const dt = clock.getDelta();
  for (const fn of updates) fn(dt, t);
  ascii.render(renderer, scene, camera);
}`],
  } : {
    file: 'valley/boot.js',
    at: [0, 0, 0.25, 0.58, 0.8],
    list: [
      ['Opening the gate', 'fetch_three', 'fetching three.js', 1, `// three.js and the world's modules
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AsciiPass, surfaceGlyphs } from './ascii.js';
import { buildWorld } from './world.js';
import { Knight3D } from './knight.js';`],
      ['Painting the sky', 'paint_sky', 'painting the sky', 24, `async function paintSky() {
  // what the intro's first shots show, fetched side by side
  const first = ['knight.glb', 'boulder_01.glb',
    'waystone.lite.glb', 'modular_fort_01.lite.glb'];
  holdBuildingMats(Promise.all(first.map(fetchGlb)));
  await loadPremium(renderer, (p) => bar(p * 0.25));
}`],
      ['Growing the grass', 'grow_grass', 'growing the grass', 46, `async function growGrass() {
  world = await buildWorld(scene, loader, CONFIG.quality,
    (p) => bar(0.25 + p * 0.55));
  addWaystone(scene, loader, world);
}`],
      ['Calling the pixie', 'call_pixie', 'calling the pixie', 61, `function callPixie(p) {
  // past halfway through the world, she wakes
  if (p > 0.6) step('Calling the pixie');
  bar(0.25 + p * 0.55);
}`],
      ['Waking the knight', 'wake_knight', 'waking the knight', 77, `async function wakeKnight() {
  knight = await new Knight3D().load(loader);
  scene.add(knight.group, knight.extras);
  renderer.compile(scene, camera);
  loaderEl.classList.add('done');
}`],
    ],
    done: ['valley/render.js', 'render_frame', 'rendering', 12, `function frame(dt) {
  update(dt);
  composer.render(dt);   // the scene, then the glyph pass
  // every surface printed in IBM Plex Mono
}`],
  };

  // ------------------------------------------------------------ the shapes
  // Model space: x right, y down, z towards the viewer, the object within
  // about -1..1. Each shape is a list of parts; a part belongs to a stage
  // (0..3) and samples points with normals (for the light) into the cloud.
  const R2 = Math.random;
  const TAU = Math.PI * 2;
  const MK = document.createElement('canvas'); MK.width = MK.height = 256;
  const mk = MK.getContext('2d', { willReadFrequently: true });
  // a flat outline drawn in 256 px (0..256 maps to -1..1), extruded to depth d
  function ex(stage, pal, d, z, draw, opt = {}) {
    mk.setTransform(1, 0, 0, 1, 0, 0); mk.clearRect(0, 0, 256, 256);
    mk.fillStyle = '#fff'; mk.strokeStyle = '#fff';
    draw(mk);
    const px = mk.getImageData(0, 0, 256, 256).data, fill = [], edge = [];
    const on = (x, y) => x >= 0 && y >= 0 && x < 256 && y < 256 && px[(y * 256 + x) * 4 + 3] > 127;
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      if (!on(x, y)) continue;
      fill.push(x, y);
      const gx = on(x - 1, y) - on(x + 1, y), gy = on(x, y - 1) - on(x, y + 1);
      if (gx || gy) edge.push(x, y, gx, gy);
    }
    const nf = fill.length / 2, ne = edge.length / 4, side = ne * d * 128;
    const area = (opt.oneFace ? 1 : 2) * nf + side;
    return { stage, pal, area: area / 2800, ord: opt.ord, sample(out) {
      if (!nf) return;
      if (R2() * area < side && ne) {
        const k = (R2() * ne | 0) * 4, l = Math.hypot(edge[k + 2], edge[k + 3]);
        out(edge[k] / 128 - 1, edge[k + 1] / 128 - 1, z + (R2() - 0.5) * d, edge[k + 2] / l, edge[k + 3] / l, 0);
      } else {
        const k = (R2() * nf | 0) * 2, front = opt.oneFace || R2() < 0.5;
        out((fill[k] + R2()) / 128 - 1, (fill[k + 1] + R2()) / 128 - 1, z + (front ? d : -d) / 2, 0, 0, front ? 1 : -1);
      }
    } };
  }
  // a surface of revolution about a vertical axis through (cx, cz): radius r(s) for y = y0..y1
  function lathe(stage, pal, cx, cz, y0, y1, r, opt = {}) {
    let area = 0; for (let i = 0; i < 32; i++) area += r((i + 0.5) / 32);
    area = area / 32 * TAU * Math.abs(y1 - y0) * (opt.arc || 1);
    return { stage, pal, area: area * 1.1, ord: opt.ord, sample(out) {
      let s; do { s = R2(); } while (R2() * opt.rmax > r(s));
      const a = (opt.a0 || 0) + R2() * TAU * (opt.arc || 1), rr = r(s);
      if (opt.skip && opt.skip(s, a)) return;
      const dr = (r(Math.min(1, s + 0.01)) - r(Math.max(0, s - 0.01))) / 0.02 / (y1 - y0);
      const ca = Math.cos(a), sa = Math.sin(a), l = Math.hypot(1, dr);
      out(cx + ca * rr, y0 + (y1 - y0) * s, cz + sa * rr, ca / l, -dr / l, sa / l);
    } };
  }
  // a lumpy ellipsoid, cut flat below y = cut
  function blob(stage, pal, cx, cy, cz, rx, ry, rz, lump, cut = 9, opt = {}) {
    return { stage, pal, area: (rx * ry + ry * rz + rx * rz) * 4.2, ord: opt.ord, sample(out) {
      const u = R2() * 2 - 1, a = R2() * TAU, q = Math.sqrt(1 - u * u);
      const dx = q * Math.cos(a), dy = u, dz = q * Math.sin(a);
      const f = 1 + lump * (Math.sin(dx * 5.1 + dz * 2.3) * 0.6 + Math.sin(dy * 7.3 - dx * 3.1) * 0.4 + Math.sin(dz * 9 + dy * 4) * 0.25);
      let x = cx + dx * rx * f, y = cy + dy * ry * f, z = cz + dz * rz * f;
      if (y > cut) { y = cut; out(x * 0.98, y, z, 0, 1, 0); return; }
      const nx = dx / rx, ny = dy / ry, nz = dz / rz, l = Math.hypot(nx, ny, nz);
      out(x, y, z, nx / l, ny / l, nz / l);
    } };
  }
  // a tube along a polyline [[x, y, z], ...]
  function tube(stage, pal, path, rad, opt = {}) {
    let len = 0; const segs = [];
    for (let i = 1; i < path.length; i++) { const a = path[i - 1], b = path[i], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); segs.push([a, b, l]); len += l; }
    return { stage, pal, area: len * rad * TAU * 1.2 + 0.02, ord: opt.ord, sample(out) {
      let k = R2() * len, i = 0; while (i < segs.length - 1 && k > segs[i][2]) k -= segs[i++][2];
      const [a, b, l] = segs[i], f = k / l;
      const tx = (b[0] - a[0]) / l, ty = (b[1] - a[1]) / l, tz = (b[2] - a[2]) / l;
      // two vectors across the tube
      let ux = -ty, uy = tx, uz = 0; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
      if (Math.hypot(tx, ty) < 0.1) { ux = 1; uy = 0; }
      const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
      const an = R2() * TAU, c = Math.cos(an), s = Math.sin(an);
      const nx = ux * c + vx * s, ny = uy * c + vy * s, nz = uz * c + vz * s;
      out(a[0] + (b[0] - a[0]) * f + nx * rad, a[1] + (b[1] - a[1]) * f + ny * rad, a[2] + (b[2] - a[2]) * f + nz * rad, nx, ny, nz);
    } };
  }
  // free points: gen(out) places one
  const pts = (stage, pal, area, gen, opt = {}) => ({ stage, pal, area, ord: opt.ord, sample: gen });
  // a glint: a four-pointed star of points at (x, y, z)
  const glint = (stage, pal, x, y, z, s) => pts(stage, pal, 0.25, (out) => {
    const arm = R2() * 4 | 0, t = R2() ** 2.2 * s * (arm < 2 ? 1 : 0.55), w = (R2() - 0.5) * 0.012;
    const dx = arm === 0 ? t : arm === 1 ? -t : w, dy = arm === 2 ? t : arm === 3 ? -t : w;
    out(x + dx, y + dy, z + 0.05, 0, 0, 1);
  });
  const bottomUp = (x, y) => 1 - (y + 1) / 2;
  const leftRight = (x) => (x + 1) / 2;
  const box = (c, x0, y0, x1, y1) => c.fillRect(x0, y0, x1 - x0, y1 - y0);
  const poly = (c, p) => { c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.closePath(); c.fill(); };

  // the Waystone Arch: two piers, the arch and its lintel, then the lantern (valley) or the runes (Runemere)
  function arch(runes) {
    const D = 0.34;
    const parts = [
      ex(0, 'stone', D, 0, (c) => { poly(c, [36, 238, 98, 238, 94, 92, 42, 92]); box(c, 28, 226, 106, 244); }, { ord: bottomUp }),
      ex(1, 'stone', D, 0, (c) => { poly(c, [158, 238, 220, 238, 214, 92, 162, 92]); box(c, 150, 226, 228, 244); }, { ord: bottomUp }),
      ex(2, 'stone', D * 1.08, 0, (c) => {
        c.beginPath(); c.arc(128, 96, 90, Math.PI, 0); c.arc(128, 96, 36, 0, Math.PI, true); c.closePath(); c.fill();
        box(c, 22, 2, 234, 24); box(c, 112, 0, 144, 30);
        c.globalCompositeOperation = 'destination-out'; c.lineWidth = 2.2;
        for (let a = 1; a < 9; a++) { const t = Math.PI + a * Math.PI / 9; c.beginPath(); c.moveTo(128 + Math.cos(t) * 36, 96 + Math.sin(t) * 36); c.lineTo(128 + Math.cos(t) * 90, 96 + Math.sin(t) * 90); c.stroke(); }
        c.globalCompositeOperation = 'source-over';
      }, { ord: leftRight }),
    ];
    if (runes) {
      // runes cut into the arch face and the piers, lit teal
      parts.push(ex(3, 'rune', 0.02, D * 0.56, (c) => {
        c.lineWidth = 3.2; c.lineCap = 'round';
        const rune = (x, y, k) => {
          c.beginPath();
          const s = [[0, -8, 0, 8, 0, -8, 6, -3, 0, 0, 6, -3], [0, -8, 0, 8, -5, -4, 5, 4], [-4, -8, -4, 8, -4, -8, 4, 0, 4, 0, -4, 0], [0, -8, 0, 8, 0, -2, 6, -8, 0, -2, -6, -8], [-5, -8, 5, 8, 5, -8, -5, 8], [0, -8, 0, 8, 0, 0, 6, 6]][k % 6];
          for (let i = 0; i < s.length; i += 4) { c.moveTo(x + s[i], y + s[i + 1]); c.lineTo(x + s[i + 2], y + s[i + 3]); }
          c.stroke();
        };
        for (let i = 0; i < 7; i++) { const t = Math.PI + (i + 1) * Math.PI / 8; rune(128 + Math.cos(t) * 63, 96 + Math.sin(t) * 63, i); }
        for (let i = 0; i < 4; i++) { rune(68, 120 + i * 28, i + 2); rune(188, 120 + i * 28, i + 4); }
      }, { oneFace: true, ord: (x, y) => (Math.atan2(y - 0.25, x) + Math.PI) / TAU }));
      parts.push(glint(3, 'gold', 0, -0.95, D * 0.6, 0.22));
    } else {
      // the lantern hanging on the left pier
      parts.push(ex(3, 'gold', 0.12, D * 0.62, (c) => { box(c, 56, 140, 80, 168); poly(c, [52, 140, 84, 140, 68, 128]); box(c, 66, 118, 70, 128); }, { ord: bottomUp }));
      parts.push(pts(3, 'gold', 0.3, (out) => { const r = 0.05 + R2() ** 1.6 * 0.3, a = R2() * TAU; out(-0.47 + Math.cos(a) * r, 0.2 + Math.sin(a) * r, D * 0.62 + (R2() - 0.5) * 0.2, 0, 0, 1); }));
    }
    return { parts, pitch: 0.12 };
  }

  const SHAPES = {
    // the sword in the stone: the stone, the blade, the hilt, then the glint
    stone: () => ({ pitch: 0.2, parts: [
      blob(0, 'stone', 0, 0.56, 0, 0.8, 0.44, 0.55, 0.12, 0.88, { ord: leftRight }),
      ex(1, 'blade', 0.05, 0, (c) => poly(c, [120, 70, 136, 70, 135, 196, 128, 212, 121, 196]), { ord: (x, y) => (y + 1) / 2 }),
      ex(2, 'gold', 0.1, 0, (c) => { box(c, 92, 58, 164, 70); poly(c, [88, 64, 92, 56, 92, 72]); poly(c, [168, 64, 164, 56, 164, 72]); box(c, 123, 22, 133, 58); c.beginPath(); c.arc(128, 16, 9, 0, TAU); c.fill(); }, { ord: bottomUp }),
      glint(3, 'pale', 0.03, -0.32, 0.04, 0.3),
      glint(3, 'gold', 0, -0.88, 0.08, 0.16),
      pts(3, 'gold', 0.25, (out) => { const a = R2() * TAU, r = 0.6 + R2() * 0.45; out(Math.cos(a) * r, 0.25 - R2() * 0.9, Math.sin(a) * r * 0.6, 0, 0, 1); }),   // fireflies
    ] }),
    arch: () => arch(false),
    runes: () => arch(true),
    // the ronin's kasa: the crown, the brim, the weave, then the band and knot
    kasa: () => ({ pitch: 0.32, parts: [
      lathe(0, 'straw', 0, 0, -0.42, 0.02, (s) => 0.04 + s * 0.74, { rmax: 0.8, ord: (x, y, z) => (Math.atan2(z, x) + Math.PI) / TAU }),
      lathe(1, 'straw', 0, 0, 0.02, 0.1, (s) => 0.78 + s * 0.2, { rmax: 1, ord: (x, y, z) => (Math.atan2(z, x) + Math.PI) / TAU }),
      pts(2, 'ember', 0.9, (out) => {   // the weave: rings and ribs on the cone
        const a = R2() * TAU, ring = R2() < 0.6;
        const s = ring ? (1 + (R2() * 6 | 0)) / 7 : R2();
        const aa = ring ? a : Math.round(a / TAU * 24) / 24 * TAU;
        const r = 0.04 + s * 0.74 + 0.012, y = -0.42 + s * 0.44 - 0.012;
        out(Math.cos(aa) * r, y, Math.sin(aa) * r, Math.cos(aa) * 0.5, -0.86, Math.sin(aa) * 0.5);
      }, { ord: (x, y, z) => (y + 0.42) / 0.44 }),
      lathe(3, 'pale', 0, 0, -0.04, 0.0, () => 0.75, { rmax: 0.75, ord: (x, y, z) => (Math.atan2(z, x) + Math.PI) / TAU }),   // the band
      lathe(3, 'gold', 0, 0, -0.5, -0.4, (s) => 0.07 * Math.sin(Math.PI * Math.max(0.05, s)), { rmax: 0.07 }),
    ] }),
    // a gate: the pillars, the tie beam, the lintels, then the rope and plaque
    torii: () => ({ pitch: 0.15, parts: [
      lathe(0, 'stone', -0.48, 0, -0.42, 0.92, (s) => 0.075 + s * 0.012, { rmax: 0.09, ord: (x, y) => 1 - (y + 0.42) / 1.34 }),
      lathe(0, 'stone', 0.48, 0, -0.42, 0.92, (s) => 0.075 + s * 0.012, { rmax: 0.09, ord: (x, y) => 1 - (y + 0.42) / 1.34 }),
      lathe(0, 'ember', -0.48, 0, 0.82, 0.92, () => 0.12, { rmax: 0.12 }),
      lathe(0, 'ember', 0.48, 0, 0.82, 0.92, () => 0.12, { rmax: 0.12 }),
      ex(1, 'stone', 0.12, 0, (c) => { box(c, 30, 104, 226, 118); box(c, 121, 64, 135, 104); }, { ord: leftRight }),
      ex(2, 'gold', 0.18, 0, (c) => {
        c.beginPath(); c.moveTo(4, 30); c.quadraticCurveTo(128, 56, 252, 30); c.lineTo(246, 48); c.quadraticCurveTo(128, 70, 10, 48); c.closePath(); c.fill();
        box(c, 34, 66, 222, 80);
      }, { ord: leftRight }),
      tube(3, 'pale', [[-0.42, -0.12, 0.1], [-0.2, -0.04, 0.12], [0, -0.02, 0.12], [0.2, -0.04, 0.12], [0.42, -0.12, 0.1]], 0.03, { ord: leftRight }),
      pts(3, 'pale', 0.15, (out) => { const k = R2() * 4 | 0, x = -0.3 + k * 0.2; out(x + (R2() - 0.5) * 0.03, -0.02 + R2() * 0.2, 0.12, 0, 0, 1); }),
      ex(3, 'rune', 0.04, 0.06, (c) => box(c, 116, 70, 140, 100), { oneFace: true }),
    ] }),
    // a koi, swimming: the body, the fins, the tail, then the markings
    koi: () => {
      const sp = (t) => [-0.95 + t * 1.6, 0.06 * Math.sin(t * 5 - 0.6), 0.22 * Math.sin(t * 3.2 - 1.1)];
      const hgt = (t) => 0.4 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.08)), 0.75) * (1 - 0.6 * t);
      const body = (pal, stage, filter) => pts(stage, pal, 1.6, (out) => {
        const t = R2(), a = R2() * TAU, [x, y, z] = sp(t), h = hgt(t), ca = Math.cos(a), sa = Math.sin(a);
        if (filter && !filter(t, a)) return;
        out(x, y + sa * h * 0.55, z + ca * h * 0.38, 0, sa, ca);
      }, { ord: (x) => (x + 0.95) / 1.6 });
      const [tx, ty, tz] = sp(1);
      return { pitch: 0.2, parts: [
        body('straw', 0),
        pts(1, 'pale', 0.5, (out) => {   // pectoral and dorsal fins
          const k = R2() < 0.55, f = R2(), g = R2();
          if (k) { const [x, y, z] = sp(0.25); out(x + f * 0.22, y + 0.12 + f * 0.14 + g * 0.06, z + (R2() < 0.5 ? -1 : 1) * (0.1 + f * 0.12), 0, 1, 0); }
          else { const t = 0.3 + f * 0.35, [x, y, z] = sp(t); out(x, y - hgt(t) * 0.55 - g * 0.12 * Math.sin(f * Math.PI), z, 0, -1, 0); }
        }, { ord: (x) => (x + 0.95) / 1.6 }),
        pts(2, 'gold', 0.6, (out) => {   // the tail: a forked fan
          const f = R2(), lobe = R2() < 0.5 ? -1 : 1, w = R2();
          const dx = f * 0.4, dy = lobe * f * 0.36 * (0.4 + w * 0.6);
          out(tx + dx, ty + dy, tz + Math.sin(f * 2) * 0.05, 0, 0, 1);
        }, { ord: (x) => x }),
        body('rune', 3, (t, a) => Math.sin(a) < -0.35 && (Math.sin(t * 19) > 0.2 || t < 0.12)),   // markings on the back
        pts(3, 'gold', 0.05, (out) => { const [x, y, z] = sp(0.06); out(x + 0.02, y - 0.04, z + (R2() < 0.5 ? -0.07 : 0.07), 0, 0, 1); }),
      ] };
    },
    // Beacon Keep: the hill, the tower, the battlements, then the beacon
    keep: () => {
      const win = (s, a) => { const k = Math.round(a / TAU * 8); return Math.abs(a / TAU * 8 - k) < 0.12 && (Math.abs(s - 0.25) < 0.06 || Math.abs(s - 0.55) < 0.06); };
      return { pitch: 0.18, parts: [
        blob(0, 'stone', 0, 0.86, 0, 0.72, 0.2, 0.55, 0.08, 0.96, { ord: leftRight }),
        lathe(1, 'stone', 0, 0, -0.42, 0.68, (s) => 0.24 + s * 0.05, { rmax: 0.3, skip: win, ord: (x, y) => 1 - (y + 0.42) / 1.1 }),
        lathe(1, 'stone', 0, 0, -0.06, 0.04, () => 0.3, { rmax: 0.3 }),
        lathe(2, 'stone', 0, 0, -0.58, -0.42, () => 0.28, { rmax: 0.28, skip: (s, a) => Math.sin(a * 10) < 0 && s < 0.55, ord: (x, y, z) => (Math.atan2(z, x) + Math.PI) / TAU }),
        lathe(2, 'ember', 0, 0, -0.44, -0.4, () => 0.32, { rmax: 0.32 }),
        lathe(3, 'gold', 0, 0, -1, -0.6, (s) => 0.15 * Math.pow(Math.sin(Math.PI * s), 0.8) * (0.5 + s * 0.6), { rmax: 0.16, ord: (x, y) => 1 - (y + 1) / 0.4 }),
        pts(3, 'gold', 0.3, (out) => { const r = 0.2 + R2() ** 1.5 * 0.35, a = R2() * TAU; out(Math.cos(a) * r, -0.8 + Math.sin(a) * r * 0.7, (R2() - 0.5) * 0.3, 0, 0, 1); }),
      ] };
    },
    // a crescent moon over water: the moon, the water, its reflection, then stars and the far shore
    moon: () => ({ pitch: 0.28, parts: [
      pts(0, 'moon', 1.2, (out) => {
        const u = R2() * 2 - 1, a = R2() * TAU, q = Math.sqrt(1 - u * u), nx = q * Math.cos(a), ny = u, nz = q * Math.sin(a);
        if (nx * 0.82 - ny * 0.35 + nz * 0.45 < 0.18) return;   // only the sunlit side
        out(0.05 + nx * 0.36, -0.42 + ny * 0.36, nz * 0.36, nx, ny, nz);
      }, { ord: (x, y) => (Math.atan2(y + 0.42, x - 0.05) + Math.PI) / TAU }),
      pts(1, 'water', 1.4, (out) => {
        const z = -0.9 + R2() * 1.5, x = (R2() * 2 - 1) * 1.05, row = Math.round(z * 18) / 18;
        if (Math.sin(x * 9 + row * 30) < -0.2) return;
        out(x, 0.45, row, 0, -1, 0.2);
      }, { ord: (x, y, z) => (z + 0.9) / 1.5 }),
      pts(2, 'gold', 0.5, (out) => {
        const z = -0.6 + R2() * 1.1, row = Math.round(z * 18) / 18, w = 0.1 + (row + 0.6) * 0.12;
        out(0.05 + (R2() - 0.5) * w * 2, 0.44, row, 0, -1, 0.6);
      }, { ord: (x, y, z) => 1 - (z + 0.6) / 1.1 }),
      pts(3, 'pale', 0.3, (out) => {
        if (R2() < 0.5) { const x = (R2() * 2 - 1) * 1.05; out(x, 0.38 - 0.06 * Math.abs(Math.sin(x * 4 + 1)) - 0.04 * Math.sin(x * 11), -0.9, 0, 0, 1); }
        else out((R2() * 2 - 1) * 1.1, -1 + R2() * 1.1, -1, 0, 0, 1);
      }),
    ] }),
    // the ronin: the hakama, the robe, the kasa, then the katana
    ronin: () => ({ pitch: 0.1, parts: [
      ex(0, 'stone', 0.3, 0, (c) => { poly(c, [88, 168, 168, 168, 184, 248, 72, 248]); c.globalCompositeOperation = 'destination-out'; poly(c, [128, 208, 122, 250, 134, 250]); c.globalCompositeOperation = 'source-over'; }, { ord: bottomUp }),
      ex(1, 'straw', 0.34, 0, (c) => { poly(c, [100, 92, 156, 92, 170, 168, 86, 168]); poly(c, [100, 94, 84, 104, 78, 160, 90, 160, 98, 116]); poly(c, [156, 94, 172, 104, 178, 160, 166, 160, 158, 116]); box(c, 116, 74, 140, 94); }, { ord: bottomUp }),
      ex(1, 'ember', 0.36, 0, (c) => box(c, 88, 146, 168, 156), { oneFace: true }),
      lathe(2, 'straw', 0, 0, -0.84, -0.42, (s) => 0.03 + s * 0.6, { rmax: 0.63, ord: (x, y, z) => (Math.atan2(z, x) + Math.PI) / TAU }),
      tube(3, 'pale', [[0.22, 0.18, 0.2], [0.82, -0.08, -0.1]], 0.022, { ord: leftRight }),
      tube(3, 'gold', [[0.08, 0.24, 0.24], [0.22, 0.18, 0.2]], 0.03),
      glint(3, 'pale', 0.6, 0.02, -0.02, 0.18),
    ] }),
  };
  const NAMES = RUNE ? ['runes', 'keep', 'moon', 'ronin'] : ['stone', 'arch', 'kasa', 'torii', 'koi'];
  // which: ?shape=NAME, else random but not last visit's
  const KEY = RUNE ? 'swarmShape-runemere' : 'swarmShape';
  const forced = (/[?&]shape=(\w+)/.exec(location.search) || [])[1];
  let name = NAMES.includes(forced) ? forced : null;
  if (!name) {
    let last = null;
    try { last = localStorage.getItem(KEY); } catch (e) { /* storage off */ }
    const pool = NAMES.filter((n) => n !== last);
    name = pool[Math.random() * pool.length | 0];
    try { localStorage.setItem(KEY, name); } catch (e) { /* storage off */ }
  }
  root.dataset.shape = name;
  const shape = SHAPES[name]();

  // ------------------------------------------------------------ the cloud
  // per particle: its target in model space with a normal, a colour, a glyph,
  // the build value at which it is called, its screen position and velocity
  const TX = new Float32Array(N), TY = new Float32Array(N), TZ = new Float32Array(N);
  const NX = new Float32Array(N), NY = new Float32Array(N), NZ = new Float32Array(N);
  const CALL = new Float32Array(N), ORB = new Float32Array(N), SPD = new Float32Array(N);
  const X = new Float32Array(N), Y = new Float32Array(N), VX = new Float32Array(N), VY = new Float32Array(N);
  const SX = new Float32Array(N), SY = new Float32Array(N), SS = new Float32Array(N);
  const OX = new Float32Array(N), OY = new Float32Array(N);   // once called: the offset from the target, so a turning object drags no lag
  const COL = new Uint8Array(N), GLY = new Uint8Array(N), LV = new Uint8Array(N), ON = new Uint8Array(N);
  // colour mixes: amber, gold, ember, teal, bone
  const PAL = {
    stone: [0.5, 0.2, 0.18, 0.05, 0.07], straw: [0.45, 0.33, 0.12, 0.03, 0.07], ember: [0.4, 0.15, 0.45, 0, 0],
    gold: [0.2, 0.7, 0.05, 0, 0.05], blade: [0.1, 0.15, 0, 0.3, 0.45], pale: [0.05, 0.25, 0, 0.15, 0.55],
    rune: [0.05, 0.1, 0, 0.7, 0.15], water: [0.15, 0.05, 0, 0.6, 0.2], moon: [0.25, 0.4, 0, 0.05, 0.3],
  };
  const pickCol = (mix) => { let r = R2(); for (let i = 0; i < 5; i++) { r -= mix[i]; if (r <= 0) return i; } return 0; };
  {
    const parts = shape.parts, S = 4;
    // share the points among the parts by surface, each stage at least an eighth
    const stageArea = [0, 0, 0, 0];
    for (const p of parts) stageArea[p.stage] += p.area;
    const tot = stageArea.reduce((a, b) => a + b, 0);
    const stageShare = stageArea.map((a) => (a ? Math.max(0.125, a / tot) : 0));
    const shareSum = stageShare.reduce((a, b) => a + b, 0);
    let i = 0;
    const counts = parts.map((p) => Math.round(N * stageShare[p.stage] / shareSum * p.area / stageArea[p.stage]));
    let extra = N - counts.reduce((a, b) => a + b, 0); counts[0] += extra;
    parts.forEach((p, k) => {
      const mix = PAL[p.pal] || PAL.stone, start = i;
      let tries = 0;
      while (i < start + counts[k] && i < N && tries++ < counts[k] * 40) {
        p.sample((x, y, z, nx, ny, nz) => {
          if (i >= start + counts[k] || i >= N) return;
          TX[i] = x; TY[i] = y; TZ[i] = z; NX[i] = nx; NY[i] = ny; NZ[i] = nz;
          COL[i] = pickCol(mix);
          const o = p.ord ? Math.min(1, Math.max(0, p.ord(x, y, z))) : R2();
          CALL[i] = (p.stage + Math.min(0.97, 0.82 * o + 0.15 * R2())) / S;
          i++;
        });
      }
    });
    for (; i < N; i++) { const j = R2() * i | 0; TX[i] = TX[j]; TY[i] = TY[j]; TZ[i] = TZ[j]; NX[i] = NX[j]; NY[i] = NY[j]; NZ[i] = NZ[j]; COL[i] = COL[j]; CALL[i] = CALL[j]; }
    for (let k = 0; k < N; k++) { ORB[k] = 0.6 + R2() * R2() * 0.75; SPD[k] = 0.6 + R2() * 0.8; GLY[k] = R2() * GLYPHS.length | 0; }
  }

  // ------------------------------------------------------------ the page
  const css = document.createElement('style');
  css.textContent = `
#loader.sw { display: block; padding: 0; background: ${INK}; }
#loader.sw.done { transition: opacity 0.6s ease 0.8s; }   /* the finished shape holds a beat, then fades */
#loader.sw > .msg { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.sw-col { position: absolute; left: 0; right: 0; bottom: 0; margin: 0 auto; max-width: 560px; display: flex; flex-direction: column; align-items: center; }
.sw-panel { width: 100%; box-sizing: border-box; background: rgb(9 10 13 / 0.94); border-top: 1px solid rgb(232 220 196 / 0.1); font: 400 11.5px/1 var(--mono, ui-monospace, Menlo, Consolas, monospace); color: rgb(232 220 196 / 0.85); padding-bottom: env(safe-area-inset-bottom, 0px); text-align: left; }
@media (max-width: 420px) { .sw-panel { font-size: 10.5px; } .sw-head { gap: 0.45em; } }
@media (min-width: 600px) { .sw-panel { border: 1px solid rgb(232 220 196 / 0.1); border-bottom: 0; } }
.sw-head { display: flex; align-items: center; gap: 0.6em; padding: 12px 14px 11px; border-bottom: 1px solid rgb(232 220 196 / 0.07); white-space: nowrap; }
.sw-head .p { color: rgb(232 220 196 / 0.85); } .sw-head .s { color: rgb(232 220 196 / 0.4); } .sw-head .f { color: #8fe6d6; }
.sw-st { margin-left: auto; display: flex; align-items: center; gap: 7px; color: #3ad6b8; overflow: hidden; text-overflow: ellipsis; }
.sw-st i { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #3ad6b8; box-shadow: 0 0 6px #3ad6b8; }
.sw-code { padding: 6px 0; overflow: hidden; }
.sw-ln { position: relative; display: flex; height: var(--lh, 16px); line-height: var(--lh, 16px); white-space: pre; color: rgb(232 220 196 / 0.86); }
.sw-ln .n { flex: none; width: 4ch; padding-right: 2ch; text-align: right; color: rgb(232 220 196 / 0.26); }
.sw-ln .c { overflow: hidden; text-overflow: clip; }
.sw-ln.cur { background: rgb(58 214 184 / 0.09); }
.sw-ln.cur .n { color: rgb(143 230 214 / 0.9); }
.sw-ln.cur::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 2px; background: #3ad6b8; }
.sw-ln .k { color: #c9a0ff; } .sw-ln .q { color: #ffcf5a; } .sw-ln .m { color: rgb(232 220 196 / 0.38); } .sw-ln .u { color: #8fe6d6; }
.sw-cur { display: inline-block; width: 0.62em; height: 1.1em; vertical-align: -0.2em; background: #3ad6b8; animation: sw-blink 1.06s steps(1) infinite; }
.sw-foot { display: flex; align-items: center; gap: 12px; padding: 11px 14px 13px; border-top: 1px solid rgb(232 220 196 / 0.07); color: rgb(232 220 196 / 0.62); white-space: pre; }
.sw-foot .t { flex: 1; min-width: 0; overflow: hidden; color: rgb(232 220 196 / 0.3); text-align: center; }
.sw-foot .t b { font-weight: 400; color: rgb(232 220 196 / 0.75); }
.sw-col .hint-pixie { margin: 0 0 10px; }
.sw-col #loader-simple { margin: 0 0 14px; }
@keyframes sw-blink { 50% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .sw-cur { animation: none; } #loader.sw.done { transition-delay: 0s; } }
`;
  document.head.appendChild(css);
  root.classList.add('sw');
  // (the gate pass and flavour line of the classic loader are not built here; their CSS stays for ?loader=classic)
  const cv = document.createElement('canvas');
  cv.id = 'loader-art'; cv.setAttribute('aria-hidden', 'true');
  root.prepend(cv);
  const g = cv.getContext('2d');
  // a canvas takes about 3,600 glyphs a frame before Chrome starts flushing
  // it mid-frame and slows sharply, so past that a second canvas, screened
  // over the first, draws the other half
  const LAYER = 3600;
  let cv2 = null, g2 = null;
  if (N > LAYER) {
    cv2 = document.createElement('canvas'); cv2.setAttribute('aria-hidden', 'true');
    cv2.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:-1;mix-blend-mode:screen;pointer-events:none';
    cv.after(cv2); g2 = cv2.getContext('2d');
  }
  const split = cv2 ? N >> 1 : N;
  const col = document.createElement('div'); col.className = 'sw-col';
  const panel = document.createElement('div'); panel.className = 'sw-panel'; panel.setAttribute('aria-hidden', 'true');
  panel.innerHTML = '<div class="sw-head"><span class="p"></span><span class="s">&gt;</span><span class="f"></span><span class="sw-st"><i></i><span></span></span></div><div class="sw-code"></div><div class="sw-foot"><span class="fr"></span><span class="t"></span><span class="gc"></span></div>';
  for (const el of root.querySelectorAll('.hint-pixie, #loader-simple')) col.appendChild(el);
  col.appendChild(panel);
  root.appendChild(col);
  const elP = panel.querySelector('.p'), elF = panel.querySelector('.f'), elSt = panel.querySelector('.sw-st span');
  const elCode = panel.querySelector('.sw-code'), elFr = panel.querySelector('.fr'), elT = panel.querySelector('.t'), elGc = panel.querySelector('.gc');
  const msgEl = root.querySelector('.msg');

  // a little colour for the code: keywords, strings, comments, numbers
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function hl(s) {
    const ci = s.indexOf('//');
    const code = ci >= 0 ? s.slice(0, ci) : s, com = ci >= 0 ? s.slice(ci) : '';
    const re = /('[^']*'?)|\b(async|await|function|const|let|for|of|if|return|new|import|from)\b|(\b\d+(?:\.\d+)?\b)/g;
    let out = '', last = 0, mm;
    while ((mm = re.exec(code))) {
      out += esc(code.slice(last, mm.index));
      out += mm[1] ? `<span class="q">${esc(mm[1])}</span>` : mm[2] ? `<span class="k">${mm[2]}</span>` : `<span class="u">${mm[3]}</span>`;
      last = re.lastIndex;
    }
    out += esc(code.slice(last));
    return out + (com ? `<span class="m">${esc(com)}</span>` : '');
  }

  let drawn = -2;   // reduced motion: what was last drawn
  let W = 0, H = 0, dpr = 1, ROWS = 13, LH = 16, cxS = 0, cyS = 0, RS = 100, sq = 1, regionB = 0;
  const atlas = document.createElement('canvas');
  let cs = 24, SPR = 12;
  function buildAtlas() {
    SPR = small ? 11 : 12;
    cs = Math.ceil(SPR * dpr);
    atlas.width = GLYPHS.length * cs; atlas.height = COLS.length * ALV.length * cs;
    const a = atlas.getContext('2d');
    const fam = getComputedStyle(root).getPropertyValue('--mono').trim() || 'ui-monospace, Menlo, Consolas, monospace';
    a.font = `600 ${Math.round((small ? 7.5 : 8) * dpr)}px ${fam}`;
    a.textAlign = 'center'; a.textBaseline = 'middle';
    for (let ci = 0; ci < COLS.length; ci++) for (let li = 0; li < ALV.length; li++) {
      const [r, gg, b] = COLS[ci], al = ALV[li], y = (ci * ALV.length + li) * cs + cs / 2;
      for (let gi = 0; gi < GLYPHS.length; gi++) {
        const x = gi * cs + cs / 2;
        const halo = a.createRadialGradient(x, y, 0, x, y, cs / 2);
        halo.addColorStop(0, `rgba(${r},${gg},${b},${(0.2 * al).toFixed(3)})`); halo.addColorStop(1, `rgba(${r},${gg},${b},0)`);
        a.fillStyle = halo; a.fillRect(x - cs / 2, y - cs / 2, cs, cs);
        a.fillStyle = `rgba(${r},${gg},${b},${al})`; a.fillText(GLYPHS[gi], x, y + 0.5);
      }
    }
  }
  function size() {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    LH = H < 640 ? 14 : 16;
    ROWS = Math.max(5, Math.min(13, Math.floor((H * (W > H ? 0.36 : 0.33) - 84) / LH)));
    elCode.style.setProperty('--lh', LH + 'px');
    renderCode(true);
    for (const [c, x] of [[cv, g], [cv2, g2]]) if (c) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); x.setTransform(dpr, 0, 0, dpr, 0, 0); }
    regionB = col.getBoundingClientRect().top || H * 0.66;
    cxS = W / 2; cyS = regionB * 0.53;
    RS = Math.min(W * 0.4, regionB * 0.4, 320);
    sq = Math.min(1, regionB * 0.48 / (RS * 1.5));
    buildAtlas();
    if (still) drawn = -1;
  }

  // ------------------------------------------------------------ the panel
  let stepIdx = 0, stepT0 = performance.now(), doneAt = 0, typed = -1, codeKey = '';
  const curStep = () => (doneAt ? STEPS.done : STEPS.list[stepIdx]);
  function renderCode(force) {
    const st = curStep(), lines = st[4].split('\n'), total = st[4].length;
    const nType = Math.round(Math.min(1, Math.max(0, typed)) * total);
    const key = st[1] + ':' + nType + ':' + ROWS;
    if (!force && key === codeKey) return;
    codeKey = key;
    // which line the typing is on
    let left = nType, cur = 0;
    while (cur < lines.length - 1 && left > lines[cur].length) { left -= lines[cur].length + 1; cur++; }
    const first = st[3], curNo = first + cur;
    const top = Math.max(first - 2, curNo - Math.floor(ROWS * 0.6));
    let html = '';
    for (let r = 0; r < ROWS; r++) {
      const no = top + r, li = no - first;
      let txt = '';
      if (li >= 0 && li < lines.length && li <= cur) {
        const s = li < cur ? lines[li] : lines[li].slice(0, left);
        txt = hl(s) + (li === cur ? '<span class="sw-cur"></span>' : '');
      } else if (no === curNo) txt = '<span class="sw-cur"></span>';
      html += `<div class="sw-ln${no === curNo ? ' cur' : ''}"><span class="n">${no}</span><span class="c">${txt}</span></div>`;
    }
    elCode.innerHTML = html;
  }
  function renderHead() {
    const st = curStep();
    elP.textContent = doneAt ? st[0] : STEPS.file;
    elF.textContent = st[1] + '()';
    elSt.textContent = st[2];
  }
  size(); addEventListener('resize', size);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { buildAtlas(); if (still) drawn = -1; }).catch(() => {});
  renderHead();

  // pointer: the pixie, a bright mote that pushes the glyphs aside
  const pt = { x: 0, y: 0, seen: 0 };
  const mote = { x: W * 0.5, y: H * 0.3, vx: 0, vy: 0 };
  let kick = null;
  root.addEventListener('pointermove', (e) => { pt.x = e.clientX; pt.y = e.clientY; pt.seen = 3; });
  root.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; pt.x = e.clientX; pt.y = e.clientY; pt.seen = 3; kick = { x: e.clientX, y: e.clientY }; });

  // where everything starts: scattered on the vortex
  for (let i = 0; i < N; i++) {
    const a = R2() * TAU, r = RS * ORB[i] * (0.7 + R2() * 0.6);
    X[i] = cxS + Math.cos(a) * r; Y[i] = cyS + Math.sin(a) * r * sq;
  }

  new MutationObserver(() => { if (root.classList.contains('done') && !doneAt) { doneAt = performance.now(); typed = 1; renderHead(); renderCode(true); } })
    .observe(root, { attributes: true, attributeFilter: ['class'] });

  // the build value 0..1: whole stages for steps passed, plus the current
  // step's share of __loadP (or, where a step reports no progress, a slow
  // creep that never finishes it)
  function buildValue(P, now) {
    if (doneAt) return 1;
    const at = STEPS.at, k = stepIdx, n = STEPS.list.length;
    const a = at[k], b = k + 1 < n ? at[k + 1] : 1;
    const local = b > a ? Math.min(1, Math.max(0, (P - a) / (b - a))) : 0;
    const creep = 0.85 * (1 - Math.exp(-(now - stepT0) / 4000));
    const l = Math.max(local, k === n - 1 || b <= a ? creep : 0);
    typed = l;
    // the valley's fetch step builds nothing; its four steps after are the four stages
    const off = RUNE ? 0 : 1, stage = k - off;
    return stage < 0 ? 0 : Math.min(1, (stage + Math.min(0.98, l)) / 4);
  }

  // ------------------------------------------------------------ the frame
  let t0 = performance.now(), prev = t0, lastDraw = 0, shownB = 0, shownP = 0, frameNo = 0;
  let lastMsg = '', lastFr = '', lastGc = '';
  const L = [-0.45, -0.55, 0.7];   // the light, from the upper left in front
  function frame(now) {
    if (!document.body.contains(root)) return;          // main.js removed the loader
    if (still) setTimeout(() => requestAnimationFrame(frame), 250); else requestAnimationFrame(frame);
    if (!still && now - lastDraw < 31) return;          // about 30 fps
    lastDraw = now; frameNo++;
    const dt = Math.max(0, Math.min(0.05, (now - prev) / 1000)); prev = now;
    const t = (now - t0) / 1000;

    // the step, from main.js
    const m = window.__loadMsg;
    if (m && m !== lastMsg) {
      lastMsg = m;
      if (msgEl) msgEl.textContent = m;
      const n = STEPS.list.findIndex((s) => s[0] === m);
      if (n >= 0 && n !== stepIdx) { stepIdx = n; stepT0 = now; renderHead(); }
    }
    const P = Math.min(1, doneAt ? 1 : window.__loadP || 0);
    const B = buildValue(P, now);
    if (still) { shownB = Math.floor(B * 8 + 1e-6) / 8; shownP = Math.floor(P * 8 + 1e-6) / 8; if (doneAt) shownB = shownP = 1; }
    else { shownB += (B - shownB) * Math.min(1, dt * (doneAt ? 10 : 2.5)); shownP += (P - shownP) * Math.min(1, dt * 3); }
    renderCode(false);

    // the object's pose: a slow turn, in perspective
    const yaw = still ? -0.4 : -0.35 + 0.55 * Math.sin(t * 0.28), pitch = shape.pitch || 0.15;
    const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), DZ = 3.4;
    // project every target, with its light
    for (let i = 0; i < N; i++) {
      const x = TX[i], y = TY[i], z = TZ[i];
      const x1 = x * cyw + z * syw, z1 = -x * syw + z * cyw;
      const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
      const s = DZ / (DZ - z2);
      SX[i] = cxS + x1 * s * RS; SY[i] = cyS + y2 * s * RS; SS[i] = s;
      const nx = NX[i], ny = NY[i], nz = NZ[i];
      const nx1 = nx * cyw + nz * syw, nz1 = -nx * syw + nz * cyw;
      const ny2 = ny * cp - nz1 * sp, nz2 = ny * sp + nz1 * cp;
      let b = 0.22 + 0.78 * Math.max(0, nx1 * L[0] + ny2 * L[1] + nz2 * L[2]);
      if (nz2 < 0) b *= 0.55;
      LV[i] = b > 0.72 ? 3 : b > 0.48 ? 2 : b > 0.3 ? 1 : 0;
    }

    // the pixie: follows the pointer, or wanders round the object
    pt.seen -= dt;
    const tx = pt.seen > 0 ? pt.x : cxS + RS * 0.9 * Math.sin(t * 0.4), ty = pt.seen > 0 ? pt.y - 8 : cyS + RS * 0.5 * Math.sin(t * 0.8);
    mote.vx += ((tx - mote.x) * 9 - mote.vx * 4.5) * dt; mote.vy += ((ty - mote.y) * 9 - mote.vy * 4.5) * dt;
    mote.x += mote.vx * dt; mote.y += mote.vy * dt;

    let settled = 0;
    if (still) {
      for (let i = 0; i < N; i++) { X[i] = SX[i]; Y[i] = SY[i]; if (CALL[i] < shownB) settled++; }
    } else {
      const F = 1 / (RS * 0.45), CA = RS * 0.4, fin = !!doneAt, MR = 70, MR2 = MR * MR;
      const head = (shownB * 4 % 1) * TAU - Math.PI / 2;
      for (let i = 0; i < N; i++) {
        let x = X[i], y = Y[i], vx = VX[i], vy = VY[i], ax, ay;
        const a1 = x * F + t * 0.31, b1 = y * F - t * 0.23, c1 = (x + y) * F * 0.7 + t * 0.47;
        const cc = Math.cos(c1);
        const cvx = (-Math.sin(a1) * Math.sin(b1) + 0.5 * cc) * CA, cvy = -(Math.cos(a1) * Math.cos(b1) + 0.5 * cc) * CA;
        const called = CALL[i] < shownB;
        if (called && !ON[i]) { ON[i] = 1; OX[i] = x - SX[i]; OY[i] = y - SY[i]; }
        else if (!called && ON[i]) ON[i] = 0;
        if (called) {
          const ox = OX[i], oy = OY[i], d = Math.hypot(ox, oy);
          const k = fin ? 40 : 9, damp = fin ? 11 : 4.2, sw = 2.2 * Math.min(1, d / RS), fade = Math.min(1, d / (RS * 0.25));
          ax = -ox * k - vx * damp + oy * sw + cvx * fade * 1.5;
          ay = -oy * k - vy * damp - ox * sw + cvy * fade * 1.5;
          if (d < 1.5) settled++;
        } else {
          const dx = x - cxS, dy = (y - cyS) / sq, r = Math.hypot(dx, dy) + 1e-3;
          let near = ((Math.atan2(dy, dx) - head) % TAU + TAU) % TAU;
          near = Math.exp(-near * 1.1);
          // slower and tighter just ahead of the build head, so the swarm bunches up and brightens there, thinning out behind
          const rr = RS * (1 + (ORB[i] - 1) * (1 - 0.7 * near)) * (1 - 0.15 * near), v = SPD[i] * RS * (1.25 - 0.95 * near);
          const dvx = -dy / r * v + dx / r * (rr - r) * 1.4 + cvx;
          const dvy = (dx / r * v + dy / r * (rr - r) * 1.4) * sq + cvy;
          ax = (dvx - vx) * 1.8; ay = (dvy - vy) * 1.8;
          LV[i] = near > 0.6 ? 3 : near > 0.3 ? 2 : (i & 3) === 0 ? 1 : 0;
        }
        vx += ax * dt; vy += ay * dt;
        if (called) { OX[i] += vx * dt; OY[i] += vy * dt; x = SX[i] + OX[i]; y = SY[i] + OY[i]; } else { x += vx * dt; y += vy * dt; }
        X[i] = x; Y[i] = y; VX[i] = vx; VY[i] = vy;
      }
      kick = null;
    }

    // the panel's footer: frame N/450 from the progress, the track, settled / total
    const fr = `frame ${String(1 + Math.floor(shownP * 449)).padStart(3, '0')}/450`;
    if (fr !== lastFr) {
      lastFr = fr; elFr.textContent = fr;
      const n = W < 420 ? 12 : W < 600 ? 18 : 24, k = Math.round(shownP * n);
      elT.innerHTML = `[<b>${'#'.repeat(k)}</b>${'-'.repeat(n - k)}]`;
    }
    const gc = `${settled.toLocaleString('en-US')} / ${N.toLocaleString('en-US')} glyphs`;
    if (gc !== lastGc) { lastGc = gc; elGc.textContent = gc; }

    // draw: in reduced motion only when something changed
    if (still) { const key = shownB * 1000 + (doneAt ? 1 : 0); if (key === drawn) return; drawn = key; }
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = INK; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    if (g2) { g2.globalCompositeOperation = 'source-over'; g2.clearRect(0, 0, W, H); g2.globalCompositeOperation = 'lighter'; }
    const nG = GLYPHS.length;
    let ctx = g;
    for (let i = 0; i < N; i++) {
      if (i === split) ctx = g2;
      const called = CALL[i] < shownB;
      let lv = LV[i], gi = GLY[i], sz = SPR;
      if (called) {
        if (!still && OX[i] * OX[i] + OY[i] * OY[i] > 30) { lv = 3; gi = (gi + (frameNo >> 2)) % nG; }
        else if (!still && ((frameNo + i * 7) % 151) < 2) lv = 3;   // a twinkle
        sz = SPR * SS[i];
      } else if (still) { lv = 0; sz = SPR * SS[i] * 0.8; } else sz = SPR * (0.6 + 0.3 * ORB[i] / 1.45);
      const x = X[i], y = Y[i];
      if (y < -10 || y > H + 10 || x < -10 || x > W + 10) continue;
      ctx.drawImage(atlas, gi * cs, (COL[i] * 4 + lv) * cs, cs, cs, x - sz / 2, y - sz / 2, sz, sz);
    }
    // the pixie
    if (!still) {
      g.globalCompositeOperation = 'lighter';
      const mx = mote.x, my = mote.y + Math.sin(t * 2.6) * 3;
      const glow = g.createRadialGradient(mx, my, 0, mx, my, 22);
      glow.addColorStop(0, 'rgba(255,207,90,0.7)'); glow.addColorStop(0.35, 'rgba(255,178,74,0.25)'); glow.addColorStop(1, 'rgba(255,178,74,0)');
      g.fillStyle = glow; g.fillRect(mx - 22, my - 22, 44, 44);
      g.drawImage(atlas, (GLYPHS.indexOf('*') >= 0 ? GLYPHS.indexOf('*') : 0) * cs, (4 * 4 + 3) * cs, cs, cs, mx - 7, my - 7, 14, 14);
    }
  }
  requestAnimationFrame(frame);
})();

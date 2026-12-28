// Loading screen: a swarm of tiny glyphs builds one of the world's own objects
// in 3D while a small editor panel underneath says what the load is really
// doing.
//
// The top of the screen is a point cloud of tens of thousands of monospace
// glyphs (fewer on phones). The object is made in parts, one part per load
// step: each part's glyphs pour in as a comet-like stream from the lower left
// and settle into it, the parts floating apart in a tilted exploded view. When
// the load nears its end the parts drop into place one after another while the
// view swings from three-quarter to front-on, so the object is finished when
// the world is. Each visit picks an object at random, never last visit's
// (localStorage); ?shape=NAME forces one, ?glyphs=N sets the count.
//   main valley: stone (the sword in the stone), arch (the Waystone Arch),
//                kasa (the ronin's hat), torii (a gate), koi
//   Runemere:    runes (the Waystone Arch, runes lit), keep (Beacon Keep),
//                moon (a crescent over the Mere), ronin
// The panel shows the step as a function in a boot file, a short snippet of
// what that step runs (typed as the step's progress advances, with a few live
// values), a status dot, frame N/450 from the progress and the count of
// settled glyphs.
//
// main.js reports progress through window.__loadP (0..1) and the step through
// window.__loadMsg; #loader stays a live region whose .msg says the step in
// plain words. With reduced motion nothing flies: the object sits assembled
// and fills in eighths. Raw WebGL points with a glyph atlas (no three.js, so it
// runs before anything else has arrived); all the motion is worked out in the
// vertex shader, so a busy main thread only makes it step, never stall. It
// stops by itself, and frees its GL context, once #loader is removed. Without
// WebGL, or with ?loader=classic (or ?loader=N), the earlier glyph scenes in
// js/loader-classic.js run instead.
(() => {
  const root = document.getElementById('loader');
  if (!root) return;
  const here = document.currentScript && document.currentScript.src;
  const classic = () => {
    if (!here) return;
    const s = document.createElement('script');
    s.src = new URL('loader-classic.js', here).href;
    document.head.appendChild(s);
  };
  if (/[?&]loader=(classic|\d+)/.test(location.search)) { classic(); return; }
  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl', { alpha: false, antialias: false, depth: true, preserveDrawingBuffer: false, powerPreference: 'low-power' });
  if (!gl) { classic(); return; }

  // ------------------------------------------------------------ GL programs
  // (compiled first, so a GPU that can't run them falls back to the classic loader untouched)
  const VS = `
attribute vec3 aP, aN; attribute vec4 aC, aI; attribute vec3 aD;
uniform mat3 uR; uniform vec3 uOff[24]; uniform vec3 uL;
uniform vec2 uRes, uC, uSrc; uniform vec4 uMote, uKick;
uniform float uRS, uT, uB, uW, uPx, uDpr, uStill, uPass, uNG; uniform vec3 uGlow;
varying vec3 vCol; varying float vG;
const float DZ = 3.4;
void hide() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; }
void main() {
  vec3 p = uR * (aP + uOff[int(aI.x + 0.5)]);
  float s = DZ / (DZ - p.z);
  vec2 tgt = uC + p.xy * s * uRS;
  float seed = aI.z, h1 = fract(seed * 127.1), h2 = fract(seed * 311.7 + 0.37);
  float called = step(aD.x, uT);
  float f = called * clamp((uT - aD.x) / aD.z, 0.0, 1.0);
  bool settled = uStill > 0.5 || f >= 1.0;
  // pass 0 settled glyphs, 1 the stream, 2 the glow under the settled ones
  if ((uPass < 0.5 || uPass > 1.5) != settled) { hide(); return; }
  vec3 n = uR * aN;
  float dif = max(dot(n, uL), 0.0);
  float spec = pow(max(dot(reflect(-uL, n), vec3(0.0, 0.0, 1.0)), 0.0), 14.0) * aC.w;
  float sh = 0.26 + 0.95 * dif;
  if (n.z < 0.0) sh *= 0.4;                       // faces turned away stay dark
  sh *= mix(1.0, 0.55, clamp((0.6 - p.z) / 2.0, 0.0, 1.0));   // and the far side dims
  vec3 lit = aC.rgb * sh * 1.25 + vec3(1.0, 0.95, 0.86) * spec * 1.15;
  lit = mix(lit, aC.rgb * 1.15, aI.w);
  if (fract(seed * 913.0 + uT * 0.07) < 0.0025) lit = mix(lit, vec3(1.0, 0.96, 0.86), 0.7);   // a twinkle
  vec2 pos; float size = uPx * s, depth = clamp(-p.z / 3.0, -0.99, 0.99);
  if (uStill > 0.5) {
    pos = tgt;
    if (called < 0.5) lit = aC.rgb * 0.13;            // reduced motion: the rest waits as a ghost
    vG = floor(fract(seed * 17.0) * uNG);
  } else {
    // the stream: from the lower left, sweeping round into the part
    float u;
    if (called > 0.5) { float e = 1.0 - pow(1.0 - f, 3.0); u = mix(aD.y, 1.0, e); }
    else {
      u = 1.0 - (aI.y - uB) / uW;
      if (u <= 0.0) { hide(); return; }
      u = clamp(u, 0.0, 1.0) * 0.82 + 0.03 * sin(uT * 1.3 + h2 * 25.0);
      u = clamp(u, 0.0, 1.0);
    }
    vec2 p0 = uSrc + vec2(h2 - 0.5, h1 - 0.5) * uRS * vec2(0.6, 0.5);
    vec2 p1 = p0 + vec2(uRS * 1.3, -uRS * 0.15);
    vec2 p2 = tgt + vec2(-uRS * 0.7, uRS * 0.55);
    float v = 1.0 - u;
    pos = v * v * v * p0 + 3.0 * v * v * u * p1 + 3.0 * v * u * u * p2 + u * u * u * tgt;
    float spread = v * v * uRS * 0.35;
    pos += vec2(sin(uT * 1.7 + h1 * 40.0), cos(uT * 1.3 + h2 * 40.0)) * spread * (0.4 + h1);
    if (!settled) {
      float a = smoothstep(0.0, 0.18, u);
      vec3 hot = aC.rgb * (0.7 + 0.6 * h1) + 0.12;
      lit = mix(hot, lit, f * f) * a;
      size = mix(uPx * (0.75 + 0.5 * h2), size, f);
      depth = mix(-0.995, depth, f);
      vG = mod(floor(fract(seed * 17.0) * uNG) + floor(uT * 9.0 + h1 * 9.0), uNG);
    } else vG = floor(fract(seed * 17.0) * uNG);
  }
  // the pixie pushes glyphs aside; a tap scatters them
  vec2 d = pos - uMote.xy; float l = length(d) + 0.001;
  pos += d / l * max(0.0, uMote.z - l) * 0.55 * uMote.w;
  float age = uT - uKick.z;
  if (age > 0.0 && age < 3.0) {
    vec2 dk = pos - uKick.xy; float lk = length(dk) + 0.001;
    pos += dk / lk * uRS * 1.3 * (0.4 + h1) * exp(-lk / uRS) * exp(-age * 1.5) * (1.0 - exp(-age * 25.0));
  }
  vCol = min(lit, vec3(1.0));
  if (uPass > 1.5) {
    // the glow: a share of the bright glyphs (and all lit-from-within ones)
    // also lay down a big faint soft dot, under the crisp glyphs
    float lum = max(vCol.r, max(vCol.g, vCol.b));
    float g = smoothstep(0.5, 0.95, lum) * step(h2, uGlow.x) + aI.w * step(h2, 0.6);
    if (g < 0.02) { hide(); return; }
    vCol *= g * uGlow.y; vG = -1.0; size *= uGlow.z;
  }
  gl_Position = vec4(pos.x / uRes.x * 2.0 - 1.0, 1.0 - pos.y / uRes.y * 2.0, depth, 1.0);
  gl_PointSize = max(1.0, size * uDpr);
}`;
  const FS = `
precision mediump float;
uniform sampler2D uA; uniform vec2 uGrid; uniform float uAdd;
varying vec3 vCol; varying float vG;
void main() {
  vec2 cell = vec2(mod(vG, uGrid.x), floor(vG / uGrid.x));
  if (vG < -0.5) {
    vec2 q = gl_PointCoord - 0.5; float r2 = dot(q, q) * 4.0;
    float g = exp(-r2 * 3.0) * (1.0 - r2);
    if (g < 0.004) discard;
    gl_FragColor = vec4(vCol * g, 1.0); return;
  }
  float a = texture2D(uA, (cell + gl_PointCoord) / uGrid, -1.2).a;
  if (a < 0.2) discard;
  gl_FragColor = vec4(vCol * min(1.0, a * 1.6), 1.0);
}`;
  function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  const prog = gl.createProgram();
  try {
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  } catch (e) { console.warn('[loader] no GL swarm, the classic loader instead', e); classic(); return; }

  const RUNE = root.dataset.world === 'runemere';
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const touch = matchMedia('(hover: none), (pointer: coarse)').matches;
  const small = Math.min(innerWidth, innerHeight) < 700 || touch;
  const lowEnd = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 3;
  // glyph counts per device: a phone takes 16k tiny glyphs at 60 fps, an older
  // one 9k; a desktop 36k (?glyphs=N to test)
  const N = Math.max(500, Math.min(80000, +(/[?&]glyphs=(\d+)/.exec(location.search) || [])[1] || (small ? (lowEnd ? 9000 : 16000) : (lowEnd ? 20000 : 36000))));
  // the low tiers (9k / 20k glyphs, which headless browsers also get): the
  // shapes put more of their glyphs on their outlines, so they still read
  const LOW = N < 24000;
  const INK = [7, 8, 12];
  const GLYPHS = RUNE ? '|/\\<>^vXY+*=:;#%01' : '01{}[]()<>=+-*/;:#%';

  // ------------------------------------------------------------ the steps
  // [what main.js says, function, status, first line, code]. Code is a short
  // honest summary of what that step runs (js/main.js boot(),
  // runemere/js/main.js). A line ending in ` @X` shows a live value, dimmed,
  // once typed: P the load's progress, L the step's own, M mobile, G settled
  // glyphs, B the build, A the assembly.
  const STEPS = RUNE ? {
    file: 'runemere/boot.js',
    at: [0, 0.12, 0.8, 0.94],
    list: [
      ['Raising the hills', 'raise_hills', 'raising the hills', 18, `function raiseHills() {
  const terrain = new Terrain({ mobile }); @M
  scene.add(terrain.buildGround());
  scene.add(terrain.buildWater());
  // grass, groves, stones, lanterns
  buildScenery(world);
  progress(0.12); @P
}`],
      ['Raising the halls', 'raise_halls', 'raising the halls', 41, `async function raiseHalls() {
  // every file at once: the ronin, the
  // landmarks (full models), the folk
  player.load(loader.manager);
  landmarks.loadModels('models/', order);
  await loadModule('story'), loadModule('life');
  progress(0.12 + 0.68 * bytesIn()); @P
}`],
      ['Lighting the runes', 'light_runes', 'lighting the runes', 67, `async function lightRunes() {
  for (const t of textures) {
    renderer.initTexture(t); @L
    await nextFrame();
  }
  for (const part of scene.children)
    renderer.compile(part, camera, scene);
  progress(0.94); @P
}`],
      ['Waking the ronin', 'wake_ronin', 'waking the ronin', 92, `async function wakeRonin() {
  // a few frames behind the loader
  frame(); frame(); frame(); @G
  liftLoader();
  await playIntro(); @A
  progress(1);
}`],
    ],
    done: ['runemere/render.js', 'render_frame', 'rendering', 12, `function frame(t) {
  const dt = clock.getDelta();
  for (const fn of updates) fn(dt, t);
  ascii.render(renderer, scene, camera); @G
}`],
  } : {
    file: 'valley/boot.js',
    at: [0, 0, 0.15, 0.35, 0.45],
    list: [
      ['Opening the gate', 'fetch_three', 'fetching three.js', 1, `// three.js and the world's modules
import * as THREE from 'three';
import { GLTFLoader }
  from 'three/addons/loaders/GLTFLoader.js';
import { AsciiPass } from './ascii.js';
import { buildWorld } from './world.js';
import { Knight3D } from './knight.js';`],
      ['Painting the sky', 'paint_sky', 'painting the sky', 24, `async function paintSky() {
  // the intro's first shots, fetched at once
  const first = ['knight.glb',
    'boulder_01.glb', 'waystone.glb',
    'modular_fort_01.glb'];
  holdMats(Promise.all(first.map(fetchGlb)));
  await loadPremium(renderer,
    (p) => bar(p * 0.15)); @P
}`],
      ['Growing the grass', 'grow_grass', 'growing the grass', 46, `async function growGrass() {
  world = await buildWorld(scene, loader,
    CONFIG.quality,
    (p) => bar(0.15 + p * 0.2)); @P
  addWaystone(scene, loader, world);
  const rest = loadRest(); // props, textures
}`],
      ['Waking the knight', 'wake_knight', 'waking the knight', 61, `async function wakeKnight() {
  knight = await new Knight3D().load(loader);
  scene.add(knight.group, knight.extras);
  heroGlyphs(knight.group); @L
  startIntro();
  bar(0.45); @P
}`],
      ['Dressing the valley', 'dress_valley', 'dressing the valley', 77, `async function dressValley() {
  await rest; // files in: @P
  placeRest(); // glyphs, colliders
  await warmUp(); // upload, compile, draw @A
  loaderEl.classList.add('done');
}`],
    ],
    done: ['valley/render.js', 'render_frame', 'rendering', 12, `function frame(dt) {
  update(dt);
  composer.render(dt); @G
  // the scene, then the glyph pass
}`],
  };

  // ------------------------------------------------------------ the shapes
  // Model space: x right, y down, z towards the viewer, the object within
  // about -1..1. Each shape is a list of parts; a part belongs to a stage
  // (0..3), samples points with normals (for the light) into the cloud, may
  // shade them (tex: a brightness factor, for stone courses and the like)
  // and floats off by `off` in the exploded view until it drops into place.
  const R2 = Math.random;
  const TAU = Math.PI * 2;
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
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
    return { ...opt, stage, pal, area: area / 2800, sample(out) {
      if (!nf) return;
      if (opt.rim && ne && R2() < opt.rim) {   // the outline, on the front face: a crisp silhouette
        const k = (R2() * ne | 0) * 4;
        out((edge[k] + 0.5) / 128 - 1, (edge[k + 1] + 0.5) / 128 - 1, z + d / 2, 0, 0, 1);
      } else if (R2() * area < side && ne) {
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
    return { ...opt, stage, pal, area: area * 1.1, sample(out) {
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
    return { ...opt, stage, pal, area: (rx * ry + ry * rz + rx * rz) * 4.2, sample(out) {
      const u = R2() * 2 - 1, a = R2() * TAU, q = Math.sqrt(1 - u * u);
      const dx = q * Math.cos(a), dy = u, dz = q * Math.sin(a);
      const f = 1 + lump * (Math.sin(dx * 5.1 + dz * 2.3) * 0.6 + Math.sin(dy * 7.3 - dx * 3.1) * 0.4 + Math.sin(dz * 9 + dy * 4) * 0.25);
      let x = cx + dx * rx * f, y = cy + dy * ry * f, z = cz + dz * rz * f;
      if (y > cut) { y = cut; out(x * 0.98, y, z, 0, 1, 0); return; }
      const nx = dx / rx, ny = dy / ry, nz = dz / rz, l = Math.hypot(nx, ny, nz);
      out(x, y, z, nx / l, ny / l, nz / l);
    } };
  }
  // an axis-aligned box's faces (no bottom unless opt.bottom); opt.skip(x, y, z, face) cuts holes
  function boxs(stage, pal, x0, x1, y0, y1, z0, z1, opt = {}) {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const F = [[dy * dz, 0], [dy * dz, 1], [dx * dz, 2], [opt.bottom ? dx * dz : 0, 3], [dx * dy, 4], [dx * dy, 5]];
    const tot = F.reduce((a, f) => a + f[0], 0);
    return { ...opt, stage, pal, area: tot * 1.1, sample(out) {
      if (opt.edge && R2() < opt.edge) {   // the vertical corners and the top rim: a crisp silhouette
        const cx = R2() < 0.5 ? x0 : x1, cz = R2() < 0.5 ? z0 : z1, top = R2() < 0.3;
        const x = top && R2() < 0.5 ? x0 + R2() * dx : cx, z = top && x === cx ? z0 + R2() * dz : cz, y = top ? y0 : y0 + R2() * dy;
        const nx = x === x0 ? -0.7 : x === x1 ? 0.7 : 0, nz = z === z0 ? -0.7 : z === z1 ? 0.7 : 0;
        if (opt.skip && opt.skip(x, y, z, nz > 0 ? 5 : nz < 0 ? 4 : nx < 0 ? 0 : 1)) return;
        out(x, y, z, nx, top ? -0.5 : 0, nz);
        return;
      }
      let r = R2() * tot, f = 0; while (f < 5 && r > F[f][0]) r -= F[f++][0];
      let x = x0 + R2() * dx, y = y0 + R2() * dy, z = z0 + R2() * dz, n;
      if (f === 0) { x = x0; n = [-1, 0, 0]; } else if (f === 1) { x = x1; n = [1, 0, 0]; }
      else if (f === 2) { y = y0; n = [0, -1, 0]; } else if (f === 3) { y = y1; n = [0, 1, 0]; }
      else if (f === 4) { z = z0; n = [0, 0, -1]; } else { z = z1; n = [0, 0, 1]; }
      if (opt.skip && opt.skip(x, y, z, f)) return;
      out(x, y, z, n[0], n[1], n[2]);
    } };
  }
  // a tube along a polyline [[x, y, z], ...]
  function tube(stage, pal, path, rad, opt = {}) {
    let len = 0; const segs = [];
    for (let i = 1; i < path.length; i++) { const a = path[i - 1], b = path[i], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); segs.push([a, b, l]); len += l; }
    return { ...opt, stage, pal, area: len * rad * TAU * 1.2 + 0.02, sample(out) {
      let k = R2() * len, i = 0; while (i < segs.length - 1 && k > segs[i][2]) k -= segs[i++][2];
      const [a, b, l] = segs[i], f = k / l;
      const tx = (b[0] - a[0]) / l, ty = (b[1] - a[1]) / l, tz = (b[2] - a[2]) / l;
      let ux = -ty, uy = tx, uz = 0; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
      if (Math.hypot(tx, ty) < 0.1) { ux = 1; uy = 0; }
      const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
      const an = R2() * TAU, c = Math.cos(an), s = Math.sin(an);
      const nx = ux * c + vx * s, ny = uy * c + vy * s, nz = uz * c + vz * s;
      out(a[0] + (b[0] - a[0]) * f + nx * rad, a[1] + (b[1] - a[1]) * f + ny * rad, a[2] + (b[2] - a[2]) * f + nz * rad, nx, ny, nz);
    } };
  }
  // free points: gen(out) places one
  const pts = (stage, pal, area, gen, opt = {}) => ({ ...opt, stage, pal, area, sample: gen });
  // a glint: a four-pointed star of points at (x, y, z)
  const glint = (stage, pal, x, y, z, s, opt = {}) => pts(stage, pal, 0.25, (out) => {
    const arm = R2() * 4 | 0, t = R2() ** 2.2 * s * (arm < 2 ? 1 : 0.55), w = (R2() - 0.5) * 0.012;
    const dx = arm === 0 ? t : arm === 1 ? -t : w, dy = arm === 2 ? t : arm === 3 ? -t : w;
    out(x + dx, y + dy, z + 0.05, 0, 0, 1);
  }, opt);
  const bottomUp = (x, y) => 1 - (y + 1) / 2;
  const leftRight = (x) => (x + 1) / 2;
  const round = (x, y, z) => (Math.atan2(z, x) + Math.PI) / TAU;
  const box = (c, x0, y0, x1, y1) => c.fillRect(x0, y0, x1 - x0, y1 - y0);
  const poly = (c, p) => { c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.closePath(); c.fill(); };
  // shading patterns: dressed stone in courses, rough rock, wood grain, weave
  const courses = (h = 0.075, w = 0.15) => (x, y, z, nx, ny, nz) => {
    const row = Math.floor(y / h), fy = y / h - row;
    const u = Math.abs(nx) > 0.7 ? z : x, fu = u / w + row * 0.5, col = Math.floor(fu);
    if (fy < 0.14 || fu - col < 0.07) return 0.3;
    return 0.72 + 0.4 * hash(row, col);
  };
  const rock = (x, y, z) => 0.55 + 0.35 * hash(Math.floor(x * 14), Math.floor(y * 14) + Math.floor(z * 14) * 7) + 0.2 * Math.sin(x * 9 + y * 13);
  const grain = (x, y) => 0.75 + 0.25 * Math.sin(y * 60 + Math.sin(x * 40) * 2);

  // the Waystone Arch: two piers, the arch and its lintel, then the lantern (valley) or the runes (Runemere)
  function arch(runes) {
    const D = 0.34, cs = courses(0.07, 0.12);
    const parts = [
      ex(0, 'stone', D, 0, (c) => { poly(c, [36, 238, 98, 238, 94, 92, 42, 92]); box(c, 28, 226, 106, 244); }, { ord: bottomUp, tex: cs, off: [-0.42, 0.12, 0.15] }),
      ex(1, 'stone', D, 0, (c) => { poly(c, [158, 238, 220, 238, 214, 92, 162, 92]); box(c, 150, 226, 228, 244); }, { ord: bottomUp, tex: cs, off: [0.42, 0.12, -0.15] }),
      ex(2, 'stone', D * 1.08, 0, (c) => {
        c.beginPath(); c.arc(128, 96, 90, Math.PI, 0); c.arc(128, 96, 36, 0, Math.PI, true); c.closePath(); c.fill();
        box(c, 22, 2, 234, 24); box(c, 112, 0, 144, 30);
        c.globalCompositeOperation = 'destination-out'; c.lineWidth = 2.2;
        for (let a = 1; a < 9; a++) { const t = Math.PI + a * Math.PI / 9; c.beginPath(); c.moveTo(128 + Math.cos(t) * 36, 96 + Math.sin(t) * 36); c.lineTo(128 + Math.cos(t) * 90, 96 + Math.sin(t) * 90); c.stroke(); }
        c.globalCompositeOperation = 'source-over';
      }, { ord: leftRight, tex: (x, y) => 0.7 + 0.35 * hash(Math.floor(Math.atan2(y - 0.25, x) * 9), 3), off: [0, -0.5, 0] }),
      ex(2, 'gold', 0.04, D * 0.58, (c) => { box(c, 22, 20, 234, 26); }, { oneFace: true, ord: leftRight, off: [0, -0.5, 0] }),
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
      }, { oneFace: true, ord: (x, y) => (Math.atan2(y - 0.25, x) + Math.PI) / TAU, off: [0, -0.1, 0.65] }));
      parts.push(glint(3, 'gold', 0, -0.95, D * 0.6, 0.22, { off: [0, -0.1, 0.65] }));
    } else {
      // the lantern hanging on the left pier
      parts.push(ex(3, 'gold', 0.12, D * 0.62, (c) => { box(c, 56, 140, 80, 168); poly(c, [52, 140, 84, 140, 68, 128]); box(c, 66, 118, 70, 128); }, { ord: bottomUp, off: [-0.2, 0, 0.6] }));
      parts.push(pts(3, 'flame', 0.3, (out) => { const r = 0.03 + R2() ** 1.8 * 0.22, a = R2() * TAU; out(-0.47 + Math.cos(a) * r, 0.2 + Math.sin(a) * r, D * 0.62 + (R2() - 0.5) * 0.2, 0, 0, 1); }, { off: [-0.2, 0, 0.6] }));
    }
    return { parts, pitch: 0.12 };
  }

  const SHAPES = {
    // the sword in the stone: the stone, the blade, the hilt, then the glint
    stone: () => ({ pitch: 0.16, parts: [
      blob(0, 'stone', 0, 0.56, 0, 0.8, 0.44, 0.55, 0.12, 0.88, { ord: leftRight, tex: rock, off: [0, 0.38, 0] }),
      ex(1, 'silver', 0.05, 0, (c) => poly(c, [120, 70, 136, 70, 135, 196, 128, 212, 121, 196]), { ord: (x, y) => (y + 1) / 2, tex: (x) => (Math.abs(x) < 0.012 ? 1.25 : 0.85), off: [0, -0.3, 0] }),
      ex(2, 'gold', 0.1, 0, (c) => { box(c, 92, 58, 164, 70); poly(c, [88, 64, 92, 56, 92, 72]); poly(c, [168, 64, 164, 56, 164, 72]); box(c, 123, 22, 133, 58); c.beginPath(); c.arc(128, 16, 9, 0, TAU); c.fill(); }, { ord: bottomUp, tex: (x, y) => (y < -0.56 && y > -0.83 ? 0.6 + 0.4 * (Math.sin(y * 120) > 0) : 1), off: [0, -0.62, 0] }),
      glint(3, 'silver', 0.03, -0.32, 0.04, 0.3, { off: [0, -0.3, 0] }),
      glint(3, 'gold', 0, -0.88, 0.08, 0.16, { off: [0, -0.62, 0] }),
      pts(3, 'flame', 0.08, (out) => {   // fireflies: a dozen small clusters round the stone
        const k = R2() * 14 | 0, a = k * 2.4, r = 0.62 + hash(k, 1) * 0.4, q = R2() ** 2 * 0.03, b = R2() * TAU;
        out(Math.cos(a) * r + Math.cos(b) * q, 0.3 - hash(k, 2) * 0.9 + Math.sin(b) * q, Math.sin(a) * r * 0.6, 0, 0, 1);
      }),
    ] }),
    arch: () => arch(false),
    runes: () => arch(true),
    // the ronin's kasa: the crown, the brim, the weave, then the band and knot
    kasa: () => ({ pitch: 0.42, parts: [
      lathe(0, 'straw', 0, 0, -0.42, 0.02, (s) => 0.04 + s * 0.74, { rmax: 0.8, ord: round, tex: (x, y, z) => 0.75 + 0.3 * (Math.sin(Math.atan2(z, x) * 48) > 0.6 ? 0 : 1) * (0.7 + 0.3 * Math.sin(y * 70)), off: [0, -0.5, 0] }),
      lathe(1, 'straw', 0, 0, 0.02, 0.1, (s) => 0.78 + s * 0.2, { rmax: 1, ord: round, tex: (x, y, z) => 0.6 + 0.4 * (Math.sin(Math.hypot(x, z) * 90) > 0), off: [0, 0.3, 0] }),
      pts(2, 'brass', 0.9, (out) => {   // the weave: rings and ribs on the cone
        const a = R2() * TAU, ring = R2() < 0.6;
        const s = ring ? (1 + (R2() * 6 | 0)) / 7 : R2();
        const aa = ring ? a : Math.round(a / TAU * 24) / 24 * TAU;
        const r = 0.04 + s * 0.74 + 0.012, y = -0.42 + s * 0.44 - 0.012;
        out(Math.cos(aa) * r, y, Math.sin(aa) * r, Math.cos(aa) * 0.5, -0.86, Math.sin(aa) * 0.5);
      }, { ord: (x, y) => (y + 0.42) / 0.44, off: [0, -0.8, 0] }),
      lathe(3, 'silver', 0, 0, -0.04, 0.0, () => 0.75, { rmax: 0.75, ord: round, off: [0, -0.15, 0] }),   // the band
      lathe(3, 'gold', 0, 0, -0.5, -0.4, (s) => 0.07 * Math.sin(Math.PI * Math.max(0.05, s)), { rmax: 0.07, off: [0, -1.0, 0] }),
    ] }),
    // a gate: the pillars, the tie beam, the lintels, then the rope and plaque
    torii: () => ({ pitch: 0.12, parts: [
      lathe(0, 'stone', -0.48, 0, -0.42, 0.92, (s) => 0.075 + s * 0.012, { rmax: 0.09, ord: (x, y) => 1 - (y + 0.42) / 1.34, tex: grain, off: [-0.1, 0.3, 0] }),
      lathe(0, 'stone', 0.48, 0, -0.42, 0.92, (s) => 0.075 + s * 0.012, { rmax: 0.09, ord: (x, y) => 1 - (y + 0.42) / 1.34, tex: grain, off: [0.1, 0.3, 0] }),
      lathe(0, 'brass', -0.48, 0, 0.82, 0.92, () => 0.12, { rmax: 0.12, off: [-0.1, 0.3, 0] }),
      lathe(0, 'brass', 0.48, 0, 0.82, 0.92, () => 0.12, { rmax: 0.12, off: [0.1, 0.3, 0] }),
      ex(1, 'stone', 0.12, 0, (c) => { box(c, 30, 104, 226, 118); box(c, 121, 64, 135, 104); }, { ord: leftRight, tex: grain, off: [0, -0.05, 0.4] }),
      ex(2, 'gold', 0.18, 0, (c) => {
        c.beginPath(); c.moveTo(4, 30); c.quadraticCurveTo(128, 56, 252, 30); c.lineTo(246, 48); c.quadraticCurveTo(128, 70, 10, 48); c.closePath(); c.fill();
        box(c, 34, 66, 222, 80);
      }, { ord: leftRight, tex: (x, y) => (y < -0.6 && y > -0.66 ? 0.45 : 0.8 + 0.25 * Math.sin(x * 50)), off: [0, -0.5, 0] }),
      tube(3, 'silver', [[-0.42, -0.12, 0.1], [-0.2, -0.04, 0.12], [0, -0.02, 0.12], [0.2, -0.04, 0.12], [0.42, -0.12, 0.1]], 0.03, { ord: leftRight, tex: (x) => 0.7 + 0.3 * Math.sin(x * 80), off: [0, 0.05, 0.55] }),
      pts(3, 'silver', 0.15, (out) => { const k = R2() * 4 | 0, x = -0.3 + k * 0.2; out(x + (R2() - 0.5) * 0.03, -0.02 + R2() * 0.2, 0.12, 0, 0, 1); }, { off: [0, 0.05, 0.55] }),
      ex(3, 'rune', 0.04, 0.06, (c) => box(c, 116, 70, 140, 100), { oneFace: true, off: [0, -0.05, 0.4] }),
    ] }),
    // a koi, swimming: the body, the fins, the tail, then the markings
    koi: () => {
      const sp = (t) => [-0.95 + t * 1.6, 0.06 * Math.sin(t * 5 - 0.6), 0.22 * Math.sin(t * 3.2 - 1.1)];
      const hgt = (t) => 0.4 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.08)), 0.75) * (1 - 0.6 * t);
      const scales = (x, y, z) => 0.7 + 0.35 * (Math.sin(x * 70 + Math.sin(y * 70) * 1.5) > 0.3 ? 1 : 0.4);
      const body = (pal, stage, filter, opt) => pts(stage, pal, 1.6, (out) => {
        const t = R2(), a = R2() * TAU, [x, y, z] = sp(t), h = hgt(t), ca = Math.cos(a), sa = Math.sin(a);
        if (filter && !filter(t, a)) return;
        out(x, y + sa * h * 0.55, z + ca * h * 0.38, 0, sa, ca);
      }, { ord: (x) => (x + 0.95) / 1.6, tex: scales, ...opt });
      const [tx, ty, tz] = sp(1);
      return { pitch: 0.3, parts: [
        body('silver', 0),
        pts(1, 'gold', 0.5, (out) => {   // pectoral and dorsal fins
          const k = R2() < 0.55, f = R2(), g = R2();
          if (k) { const [x, y, z] = sp(0.25); out(x + f * 0.22, y + 0.12 + f * 0.14 + g * 0.06, z + (R2() < 0.5 ? -1 : 1) * (0.1 + f * 0.12), 0, 1, 0); }
          else { const t = 0.3 + f * 0.35, [x, y, z] = sp(t); out(x, y - hgt(t) * 0.55 - g * 0.12 * Math.sin(f * Math.PI), z, 0, -1, 0); }
        }, { ord: (x) => (x + 0.95) / 1.6, tex: (x) => 0.6 + 0.4 * (Math.sin(x * 90) > 0), off: [0, -0.35, 0.2] }),
        pts(2, 'gold', 0.6, (out) => {   // the tail: a forked fan
          const f = R2(), lobe = R2() < 0.5 ? -1 : 1, w = R2();
          const dx = f * 0.4, dy = lobe * f * 0.36 * (0.4 + w * 0.6);
          out(tx + dx, ty + dy, tz + Math.sin(f * 2) * 0.05, 0, 0, 1);
        }, { ord: (x) => x, tex: (x, y) => 0.55 + 0.45 * (Math.sin(Math.atan2(y - ty, x - tx) * 30) > 0), off: [0.4, 0, 0] }),
        body('brass', 3, (t, a) => Math.sin(a) < -0.35 && (Math.sin(t * 19) > 0.2 || t < 0.12), { off: [0, -0.4, 0] }),   // markings on the back
        pts(3, 'rune', 0.05, (out) => { const [x, y, z] = sp(0.06); out(x + 0.02, y - 0.04, z + (R2() < 0.5 ? -0.07 : 0.07), 0, 0, 1); }, { off: [-0.25, 0, 0.3] }),
      ] };
    },
    // Beacon Keep: the rock, the tower with its door and slits, the
    // battlements and the turret, then the beacon and the lit windows
    keep: () => {
      const T = 0.27, TOP = -0.42, BASE = 0.62;
      const slit = (x, y, z, f) => {
        if (f === 2 || f === 3) return false;
        const u = f < 2 ? z : x;
        if (Math.abs(u) < 0.03 && ((y > -0.3 && y < -0.16) || (y > 0.02 && y < 0.16))) return true;
        return f === 5 && Math.abs(x) < 0.075 && y > 0.4 && (y > 0.46 || Math.hypot(x, y - 0.46) < 0.075);
      };
      const merlons = [];
      for (let i = 0; i < 4; i++) {
        const a = -T + 0.045 + i * (2 * T - 0.09) / 3;
        merlons.push([a, -T - 0.02], [a, T + 0.02], [-T - 0.02, a], [T + 0.02, a]);
      }
      // (the rock is kept low and narrow, so the tower, not the rock, takes
      // most of the glyphs; its corners and rim and the merlons are drawn
      // crisp, so the battlements read even at 9k glyphs)
      return { pitch: 0.16, parts: [
        blob(0, 'stone', 0, 0.84, 0, LOW ? 0.66 : 0.78, LOW ? 0.2 : 0.23, 0.5, LOW ? 0.08 : 0.12, 0.96, { ord: leftRight, tex: rock, off: [0, 0.38, 0] }),
        boxs(1, 'stone', -T, T, TOP, BASE, -T, T, { skip: slit, edge: LOW ? 0.24 : 0.1, ord: (x, y) => 1 - (y - TOP) / (BASE - TOP), tex: LOW ? courses(0.1, 0.18) : courses(0.07, 0.14), off: [0, 0.02, 0] }),
        pts(1, 'brass', 0.06, (out) => { const x = (R2() - 0.5) * 0.15, y = 0.4 + R2() * 0.22; if (y < 0.46 && Math.hypot(x, y - 0.46) > 0.075) return; out(x, y, T - 0.03, 0, 0, 1); }, { tex: (x) => 0.55 + 0.45 * (Math.sin(x * 120) > -0.3), off: [0, 0.02, 0] }),   // the door
        boxs(2, 'stone', -T - 0.04, T + 0.04, TOP - 0.06, TOP + 0.02, -T - 0.04, T + 0.04, { bottom: true, ord: (x, y, z) => round(x, y, z), tex: (x, y, z) => 0.6 + 0.4 * hash(Math.floor((x + z) * 20), 1), off: [0, -0.42, 0] }),
        pts(2, 'stone', LOW ? 0.7 : 0.45, (out) => {   // the merlons
          const [mx, mz] = merlons[R2() * merlons.length | 0], f = R2() * 5 | 0, h = LOW ? 0.13 : 0.1, w = LOW ? 0.05 : 0.045;
          let x = mx + (R2() - 0.5) * 2 * w, y = TOP - 0.06 - R2() * h, z = mz + (R2() - 0.5) * 2 * w, n = [0, -1, 0];
          if (f === 0) { y = TOP - 0.06 - h; } else if (f === 1) { x = mx - w; n = [-1, 0, 0]; } else if (f === 2) { x = mx + w; n = [1, 0, 0]; } else if (f === 3) { z = mz - w; n = [0, 0, -1]; } else { z = mz + w; n = [0, 0, 1]; }
          out(x, y, z, n[0], n[1], n[2]);
        }, { ord: (x, y, z) => round(x, y, z), tex: rock, off: [0, -0.42, 0] }),
        lathe(2, 'stone', 0.13, -0.12, -0.78, TOP - 0.06, () => 0.09, { rmax: 0.09, tex: courses(0.05, 0.06), off: [0, -0.62, 0] }),   // the turret
        lathe(2, 'gold', 0.13, -0.12, -0.98, -0.78, (s) => 0.012 + s * 0.11, { rmax: 0.13, tex: (x, y, z) => 0.6 + 0.45 * (Math.sin(Math.atan2(z + 0.12, x - 0.13) * 14) > 0), off: [0, -0.62, 0] }),
        lathe(3, 'brass', -0.13, 0.12, -0.6, -0.5, (s) => 0.04 + s * 0.04, { rmax: 0.08, off: [0, -0.85, 0.1] }),   // the brazier
        pts(3, 'flame', 0.35, (out) => { const h = R2(), r = (1 - h) * 0.08 * (0.4 + R2() * 0.6), a = R2() * TAU; out(-0.13 + Math.cos(a) * r, -0.6 - h * 0.22, 0.12 + Math.sin(a) * r, 0, 0, 1); }, { ord: (x, y) => -y, off: [0, -0.85, 0.1] }),
        pts(3, 'flame', 0.2, (out) => {   // the lit slits, set back in the wall
          const f = R2() * 4 | 0, lo = R2() < 0.5, y = lo ? 0.03 + R2() * 0.12 : -0.29 + R2() * 0.12, u = (R2() - 0.5) * 0.05, d = T - 0.03;
          const p = f === 0 ? [u, y, d, 0, 0, 1] : f === 1 ? [u, y, -d, 0, 0, -1] : f === 2 ? [d, y, u, 1, 0, 0] : [-d, y, u, -1, 0, 0];
          out(p[0], p[1], p[2], p[3], p[4], p[5]);
        }, { off: [0, 0.02, 0] }),
      ] };
    },
    // a crescent moon over water: the moon, the water, its reflection, then stars and the far shore
    moon: () => ({ pitch: 0.3, parts: [
      pts(0, 'moon', 1.2, (out) => {
        const u = R2() * 2 - 1, a = R2() * TAU, q = Math.sqrt(1 - u * u), nx = q * Math.cos(a), ny = u, nz = q * Math.sin(a);
        if (nx * 0.82 - ny * 0.35 + nz * 0.45 < 0.18) return;   // only the sunlit side
        out(0.05 + nx * 0.36, -0.42 + ny * 0.36, nz * 0.36, nx, ny, nz);
      }, { ord: (x, y) => (Math.atan2(y + 0.42, x - 0.05) + Math.PI) / TAU, tex: (x, y) => 0.65 + 0.45 * (Math.sin(x * 23 + Math.sin(y * 17) * 2) * Math.sin(y * 19 - x * 7) > -0.25), off: [0, -0.3, 0] }),
      pts(1, 'water', 1.4, (out) => {
        const z = -0.9 + R2() * 1.5, x = (R2() * 2 - 1) * 0.9, row = Math.round(z * 18) / 18;
        if (Math.sin(x * 9 + row * 30) < -0.2) return;
        out(x, 0.45, row, 0, -1, 0.2);
      }, { ord: (x, y, z) => (z + 0.9) / 1.5, tex: (x, y, z) => 0.5 + 0.6 * Math.abs(Math.sin(x * 9 + z * 30)), off: [0, 0.32, 0] }),
      pts(2, 'gold', 0.5, (out) => {
        const z = -0.6 + R2() * 1.1, row = Math.round(z * 18) / 18, w = 0.1 + (row + 0.6) * 0.12;
        out(0.05 + (R2() - 0.5) * w * 2, 0.44, row, 0, -1, 0.6);
      }, { ord: (x, y, z) => 1 - (z + 0.6) / 1.1, off: [0, 0.5, 0.2] }),
      pts(3, 'silver', 0.3, (out) => {   // the far shore, then stars thinning out away from the moon
        if (R2() < 0.75) { const x = (R2() * 2 - 1) * 0.9; out(x, 0.38 - 0.06 * Math.abs(Math.sin(x * 4 + 1)) - 0.04 * Math.sin(x * 11), -0.9, 0, 0, 1); }
        else { const k = R2() * 60 | 0, a = hash(k, 3) * TAU, r = 0.5 + hash(k, 4) ** 0.7 * 0.55, q = R2() * 0.012; out(0.05 + Math.cos(a) * r * 1.4 + q, -0.42 + Math.sin(a) * r * 0.8 + q, -1, 0, 0, 1); }
      }, { off: [0, 0, -0.35] }),
    ] }),
    // the ronin: the hakama, the robe, the kasa, then the katana
    // (the outlines are drawn crisp, the legs split wide and the sleeves stand
    // off the robe, so he reads as a figure, not a block, at 9k glyphs)
    ronin: () => ({ pitch: 0.1, parts: [
      ex(0, 'stone', 0.3, 0, (c) => { poly(c, [88, 168, 168, 168, 184, 248, 72, 248]); c.globalCompositeOperation = 'destination-out'; poly(c, [128, 196, 117, 250, 139, 250]); c.globalCompositeOperation = 'source-over'; }, { rim: LOW ? 0.3 : 0.12, ord: bottomUp, tex: (x) => 0.6 + 0.4 * (Math.sin(x * 60) > -0.2), off: [0, 0.35, 0] }),
      ex(1, 'straw', 0.34, 0, (c) => {
        poly(c, [100, 92, 156, 92, 168, 168, 88, 168]); box(c, 116, 74, 140, 94);
        poly(c, [98, 94, 80, 104, 72, 160, 86, 160, 92, 118]); poly(c, [158, 94, 176, 104, 184, 160, 170, 160, 164, 118]);
        c.globalCompositeOperation = 'destination-out'; c.lineWidth = LOW ? 4 : 3;   // a gap between the sleeves and the robe
        c.beginPath(); c.moveTo(97, 112); c.lineTo(90, 162); c.moveTo(159, 112); c.lineTo(166, 162); c.stroke();
        c.globalCompositeOperation = 'source-over';
      }, { rim: LOW ? 0.3 : 0.12, ord: bottomUp, tex: (x, y) => (Math.abs(x + (y + 0.2) * 0.4) < 0.02 ? 0.35 : 0.75 + 0.3 * Math.sin(y * 40)) }),
      ex(1, 'brass', 0.36, 0, (c) => box(c, 88, 146, 168, 156), { oneFace: true }),
      lathe(2, 'straw', 0, 0, -0.84, -0.42, (s) => 0.03 + s * 0.6, { rmax: 0.63, ord: round, tex: (x, y, z) => 0.6 + 0.45 * (Math.sin(Math.atan2(z, x) * 40) > 0.5 ? 0.4 : 1) * (0.7 + 0.3 * Math.sin(y * 70)), off: [0, -0.4, 0] }),
      pts(2, 'brass', LOW ? 0.3 : 0.12, (out) => { const a = R2() * TAU; out(Math.cos(a) * 0.635, -0.42 + (R2() - 0.5) * 0.012, Math.sin(a) * 0.635, Math.cos(a) * 0.6, -0.8, Math.sin(a) * 0.6); }, { ord: round, off: [0, -0.4, 0] }),   // the brim's edge
      tube(3, 'silver', [[0.22, 0.18, 0.2], [0.82, -0.08, -0.1]], 0.022, { ord: leftRight, off: [0.35, 0, 0.35] }),
      tube(3, 'gold', [[0.08, 0.24, 0.24], [0.22, 0.18, 0.2]], 0.03, { tex: (x) => 0.55 + 0.45 * (Math.sin(x * 200) > 0), off: [0.35, 0, 0.35] }),
      glint(3, 'silver', 0.6, 0.02, -0.02, 0.18, { off: [0.35, 0, 0.35] }),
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
  const parts = shape.parts.slice(0, 24);

  // ------------------------------------------------------------ materials
  // mostly gold and amber (the reference's warm swarm), white highlights
  // flecked through, silver-white kept as the accent metal (blades, bands);
  // [rgb, specular, share]. Runes (teal), flame: lit from within.
  const MAT = {
    gold: [[[1, 0.7, 0.26], 0.9, 0.72], [[1, 0.86, 0.52], 1, 0.2], [[1, 0.97, 0.88], 1, 0.08]],
    brass: [[[0.96, 0.56, 0.2], 0.6, 0.9], [[1, 0.9, 0.7], 0.8, 0.1]],
    straw: [[[0.98, 0.7, 0.32], 0.35, 0.8], [[0.8, 0.5, 0.2], 0.25, 0.12], [[1, 0.93, 0.78], 0.5, 0.08]],
    stone: [[[1, 0.68, 0.32], 0.4, 0.6], [[0.82, 0.52, 0.25], 0.3, 0.24], [[1, 0.95, 0.84], 0.7, 0.16]],
    silver: [[[0.9, 0.91, 0.93], 1, 0.85], [[1, 0.94, 0.82], 1, 0.15]],
    water: [[[0.28, 0.58, 0.66], 0.7, 0.7], [[0.72, 0.84, 0.9], 0.9, 0.15], [[1, 0.78, 0.4], 0.6, 0.15]],
    moon: [[[1, 0.9, 0.7], 0.4, 0.75], [[1, 0.98, 0.92], 0.5, 0.25]],
    rune: [[[0.23, 0.84, 0.72], 0, 1]],
    flame: [[[1, 0.7, 0.3], 0, 0.7], [[1, 0.88, 0.6], 0, 0.3]],
  };
  const EMIT = { rune: 1, flame: 1 };

  // ------------------------------------------------------------ the cloud
  // one interleaved static buffer, sorted by the build value at which each
  // glyph is called: target xyz, normal xyz, colour rgb + specular, then
  // part, call, seed, emission. A small dynamic buffer holds, per glyph, the
  // time it was called (1e6 until then), where it was on its stream then,
  // and how long its flight takes.
  const ST = 14;
  const SB = new Float32Array(N * ST), DY = new Float32Array(N * 3), CS = new Float32Array(N);
  {
    const S = 4, tmp = new Float32Array(N * ST), call = new Float32Array(N);
    const stageArea = [0, 0, 0, 0];
    for (const p of parts) stageArea[p.stage] += p.area;
    const tot = stageArea.reduce((a, b) => a + b, 0);
    const stageShare = stageArea.map((a) => (a ? Math.max(0.06, a / tot) : 0));
    const shareSum = stageShare.reduce((a, b) => a + b, 0);
    const counts = parts.map((p) => Math.round(N * stageShare[p.stage] / shareSum * p.area / stageArea[p.stage]));
    counts[0] += N - counts.reduce((a, b) => a + b, 0);
    let i = 0;
    parts.forEach((p, k) => {
      const mat = MAT[p.pal] || MAT.stone, emit = EMIT[p.pal] || 0, start = i;
      let tries = 0;
      while (i < start + counts[k] && i < N && tries++ < counts[k] * 40) {
        p.sample((x, y, z, nx, ny, nz) => {
          if (i >= start + counts[k] || i >= N) return;
          let r = R2(), m = mat[0]; for (const mm of mat) { r -= mm[2]; if (r <= 0) { m = mm; break; } }
          const b = (p.tex ? p.tex(x, y, z, nx, ny, nz) : 1) * (0.85 + 0.3 * R2());
          const o = i * ST;
          tmp[o] = x; tmp[o + 1] = y; tmp[o + 2] = z; tmp[o + 3] = nx; tmp[o + 4] = ny; tmp[o + 5] = nz;
          tmp[o + 6] = m[0][0] * b; tmp[o + 7] = m[0][1] * b; tmp[o + 8] = m[0][2] * b; tmp[o + 9] = m[1];
          const ord = p.ord ? Math.min(1, Math.max(0, p.ord(x, y, z))) : R2();
          tmp[o + 10] = k; tmp[o + 11] = call[i] = (p.stage + Math.min(0.97, 0.82 * ord + 0.15 * R2())) / S;
          tmp[o + 12] = R2(); tmp[o + 13] = emit;
          i++;
        });
      }
    });
    for (; i < N; i++) { const j = R2() * i | 0; tmp.copyWithin(i * ST, j * ST, j * ST + ST); tmp[i * ST + 12] = R2(); call[i] = call[j]; }
    // a counting sort on the call value
    const B = 4096, cnt = new Uint32Array(B + 1);
    const bk = (c) => Math.min(B - 1, c * B | 0);
    for (let k = 0; k < N; k++) cnt[bk(call[k]) + 1]++;
    for (let k = 0; k < B; k++) cnt[k + 1] += cnt[k];
    for (let k = 0; k < N; k++) { const d = cnt[bk(call[k])]++; SB.set(tmp.subarray(k * ST, k * ST + ST), d * ST); }
    for (let k = 0; k < N; k++) { CS[k] = SB[k * ST + 11]; DY[k * 3] = 1e6; }
  }
  // how big the object draws (in units of the scale RS): the finished,
  // front-on view's box and centre, and how far the exploded views (parts
  // apart, tilted, at 0.74 scale) reach from that centre, so size() can fill
  // the stage with the finished object without the exploded one clipping
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const FIT = (() => {
    const DZ = 3.4, step = Math.max(1, N / 4000 | 0);
    function ext(v, A, cx, cy) {
      const yaw = -0.85 + 0.68 * v, pitch = (shape.pitch || 0.15) + 0.5 * (1 - v);
      const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (let k = 0; k < N; k += step) {
        const o = k * ST, p = parts[SB[o + 10] | 0], off = p.off || [0, 0, 0], kk = 1 - smooth(p.stage * 0.16, p.stage * 0.16 + 0.52, A);
        const x = SB[o] + off[0] * kk, y = SB[o + 1] + off[1] * kk, z = SB[o + 2] + off[2] * kk;
        const px = c * x + s * z, py = -sp * s * x + cp * y + sp * c * z, pz = -cp * s * x - sp * y + cp * c * z;
        const q = DZ / (DZ - pz), X = px * q, Y = py * q;
        x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y);
      }
      return { x0, x1, y0, y1 };
    }
    const F = ext(1, 1), cx = (F.x0 + F.x1) / 2, cy = (F.y0 + F.y1) / 2;
    // reach from the finished centre: left, right, up, down
    let l = cx - F.x0, r = F.x1 - cx, u = cy - F.y0, d = F.y1 - cy;
    for (const [v, A] of [[0, 0], [0.15, 0], [0.3, 0], [0.4, 0.2], [0.55, 0.45], [0.75, 0.7], [0.9, 0.88]]) {
      const E = ext(v, A), f = 0.74 + 0.26 * A;
      l = Math.max(l, (cx - E.x0) * f); r = Math.max(r, (E.x1 - cx) * f); u = Math.max(u, (cy - E.y0) * f); d = Math.max(d, (E.y1 - cy) * f);
    }
    return { w: F.x1 - F.x0, h: F.y1 - F.y0, cx, cy, l, r, u, d };
  })();

  // ------------------------------------------------------------ the page
  const css = document.createElement('style');
  css.textContent = `
#loader.sw { display: block; padding: 0; background: rgb(${INK}); z-index: 42; }
.ld-skip { z-index: 43; }
#loader.sw.done { transition: opacity 0.6s ease 0.8s; }   /* the finished shape holds a beat, then fades */
#loader.sw > .msg { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
#loader.sw #loader-art { position: absolute; inset: 0; width: 100%; height: 100%; z-index: -1; }
.sw-mote { position: absolute; left: 0; top: 0; width: 44px; height: 44px; margin: -22px 0 0 -22px; pointer-events: none; border-radius: 50%; background: radial-gradient(circle, rgb(255 236 190) 0 2.5px, rgb(255 207 90 / 0.7) 3.5px, rgb(255 178 74 / 0.22) 9px, rgb(255 178 74 / 0) 22px); will-change: transform; }
.sw-col { position: absolute; left: 0; right: 0; bottom: 0; margin: 0 auto; max-width: 560px; display: flex; flex-direction: column; align-items: center; }
.sw-panel { width: 100%; box-sizing: border-box; background: rgb(9 10 13 / 0.94); border-top: 1px solid rgb(232 220 196 / 0.1); font: 400 11.5px/1 var(--mono, ui-monospace, Menlo, Consolas, monospace); color: rgb(232 220 196 / 0.85); padding-bottom: env(safe-area-inset-bottom, 0px); text-align: left; }
@media (max-width: 420px) { .sw-panel { font-size: 10px; } .sw-head { gap: 0.45em; } }
@media (min-width: 600px) { .sw-panel { border: 1px solid rgb(232 220 196 / 0.1); border-bottom: 0; } }
.sw-head { display: flex; align-items: center; gap: 0.6em; padding: 12px 14px 11px; border-bottom: 1px solid rgb(232 220 196 / 0.07); white-space: nowrap; }
.sw-head .p { color: rgb(232 220 196 / 0.85); } .sw-head .s { color: rgb(232 220 196 / 0.4); } .sw-head .f { color: #8fe6d6; }
.sw-st { margin-left: auto; display: flex; align-items: center; gap: 7px; color: #3ad6b8; overflow: hidden; text-overflow: ellipsis; transition: color 0.4s; }
.sw-st i { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #3ad6b8; box-shadow: 0 0 6px #3ad6b8; transition: background 0.4s, box-shadow 0.4s; }
.sw-st.idle { color: rgb(143 230 214 / 0.55); }
.sw-st.idle i { background: rgb(232 220 196 / 0.28); box-shadow: none; }
.sw-code { padding: 6px 0; overflow: hidden; }
.sw-ln { position: relative; display: flex; height: var(--lh, 16px); line-height: var(--lh, 16px); white-space: pre; color: rgb(232 220 196 / 0.86); }
.sw-ln .n { flex: none; box-sizing: content-box; width: 4ch; padding-right: 2ch; text-align: right; color: rgb(232 220 196 / 0.26); }
.sw-ln .c { min-width: 0; overflow: hidden; text-overflow: clip; }
.sw-ln.cur { background: rgb(58 214 184 / 0.09); }
.sw-ln.cur .n { color: rgb(143 230 214 / 0.9); }
.sw-ln.cur::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 2px; background: #3ad6b8; }
.sw-ln .k { color: #c9a0ff; } .sw-ln .q { color: #ffcf5a; } .sw-ln .m { color: rgb(232 220 196 / 0.38); } .sw-ln .u { color: #8fe6d6; }
.sw-ln .v { color: rgb(143 230 214 / 0.42); }
.sw-cur { display: inline-block; width: 0.62em; height: 1.1em; vertical-align: -0.2em; background: #3ad6b8; animation: sw-blink 1.06s steps(1) infinite; }
.sw-foot { display: flex; align-items: center; gap: 12px; padding: 11px 14px 13px; border-top: 1px solid rgb(232 220 196 / 0.07); color: rgb(232 220 196 / 0.62); white-space: pre; }
.sw-foot .t { flex: 1; min-width: 0; overflow: hidden; color: rgb(232 220 196 / 0.3); text-align: center; }
.sw-foot .t b { font-weight: 400; color: rgb(232 220 196 / 0.75); }
#loader.sw .sw-col .hint-pixie { margin: 0 0 12px; padding: 0 16px; max-width: 100%; box-sizing: border-box; text-align: center; line-height: 1.5; }
#loader.sw .sw-col #loader-simple { position: relative; margin: 0 0 14px; }
/* the pill's room is kept from the start (it shows after 12 s), so the stage above never shrinks under the object */
#loader.sw .sw-col #loader-simple[hidden] { display: block; visibility: hidden; }
@keyframes sw-blink { 50% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .sw-cur { animation: none; } #loader.sw.done { transition-delay: 0s; } }
`;
  document.head.appendChild(css);
  root.classList.add('sw');
  cv.id = 'loader-art'; cv.setAttribute('aria-hidden', 'true');
  root.prepend(cv);
  const moteEl = document.createElement('div'); moteEl.className = 'sw-mote'; moteEl.setAttribute('aria-hidden', 'true');
  if (still) moteEl.hidden = true;
  cv.after(moteEl);
  const col = document.createElement('div'); col.className = 'sw-col';
  const panel = document.createElement('div'); panel.className = 'sw-panel'; panel.setAttribute('aria-hidden', 'true');
  panel.innerHTML = '<div class="sw-head"><span class="p"></span><span class="s">&gt;</span><span class="f"></span><span class="sw-st"><i></i><span></span></span></div><div class="sw-code"></div><div class="sw-foot"><span class="fr"></span><span class="t"></span><span class="gc"></span></div>';
  const hint = root.querySelector('.hint-pixie');
  if (hint && touch) hint.textContent = 'psst, she follows your finger \u00b7 tap to scatter the glyphs';
  for (const el of root.querySelectorAll('.hint-pixie, #loader-simple')) col.appendChild(el);
  col.appendChild(panel);
  root.appendChild(col);
  const elP = panel.querySelector('.p'), elF = panel.querySelector('.f'), elStBox = panel.querySelector('.sw-st'), elSt = panel.querySelector('.sw-st span');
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
  // the snippets without their live-value marks, and the marks by line
  const prep = (st) => {
    if (st.lines) return st;
    st.lines = []; st.vals = [];
    for (const l of st[4].split('\n')) { const m = / @([A-Z])$/.exec(l); st.lines.push(m ? l.slice(0, m.index) : l); st.vals.push(m ? m[1] : ''); }
    st.total = st.lines.reduce((a, l) => a + l.length + 1, -1);
    return st;
  };

  // ------------------------------------------------------------ GL
  gl.useProgram(prog);
  const U = {};
  for (const n of ['uR', 'uOff', 'uL', 'uRes', 'uC', 'uSrc', 'uMote', 'uKick', 'uRS', 'uT', 'uB', 'uW', 'uPx', 'uDpr', 'uStill', 'uPass', 'uAdd', 'uNG', 'uA', 'uGrid', 'uGlow']) U[n] = gl.getUniformLocation(prog, n);
  const sbuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, sbuf); gl.bufferData(gl.ARRAY_BUFFER, SB, gl.STATIC_DRAW);
  const attr = (n, size, stride, off) => { const l = gl.getAttribLocation(prog, n); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride, off); };
  attr('aP', 3, ST * 4, 0); attr('aN', 3, ST * 4, 12); attr('aC', 4, ST * 4, 24); attr('aI', 4, ST * 4, 40);
  const dbuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, dbuf); gl.bufferData(gl.ARRAY_BUFFER, DY, gl.DYNAMIC_DRAW);
  attr('aD', 3, 12, 0);
  // the glyph atlas: 8 x 4 cells of 32 px, white glyphs, mipmapped
  const AG = [8, 4], AC = 32, atlas = document.createElement('canvas');
  atlas.width = AG[0] * AC; atlas.height = AG[1] * AC;
  const tex = gl.createTexture();
  function buildAtlas() {
    const a = atlas.getContext('2d');
    a.clearRect(0, 0, atlas.width, atlas.height);
    const fam = getComputedStyle(root).getPropertyValue('--mono').trim() || 'ui-monospace, Menlo, Consolas, monospace';
    a.font = `700 30px ${fam}`; a.textAlign = 'center'; a.textBaseline = 'middle'; a.fillStyle = '#fff';
    for (let i = 0; i < GLYPHS.length; i++) a.fillText(GLYPHS[i], (i % AG[0] + 0.5) * AC, ((i / AG[0] | 0) + 0.5) * AC + 1);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    drawn = -1;
  }
  gl.uniform1i(U.uA, 0); gl.uniform2f(U.uGrid, AG[0], AG[1]); gl.uniform1f(U.uNG, GLYPHS.length);
  gl.uniform1f(U.uStill, still ? 1 : 0); gl.uniform1f(U.uW, 0.07);
  { const L = [-0.45, -0.55, 0.7], l = Math.hypot(...L); gl.uniform3f(U.uL, L[0] / l, L[1] / l, L[2] / l); }
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  gl.clearColor(INK[0] / 255, INK[1] / 255, INK[2] / 255, 1);
  let lost = false;
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });

  let drawn = -2;   // reduced motion: what was last drawn
  let W = 0, H = 0, dpr = 1, ROWS = 13, LH = 16, cxS = 0, cyS = 0, RS = 100, regionB = 0;
  function size() {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    LH = H < 640 ? 14 : 16;
    // (a landscape screen keeps fewer code rows, so the stage above gets about
    // two thirds of the height: at 1280 x 720 the object had only ~45% of it)
    ROWS = W > H ? Math.max(4, Math.min(8, Math.floor((H * 0.36 - 173) / LH))) : Math.max(5, Math.min(13, Math.floor((H * 0.33 - 84) / LH)));
    elCode.style.setProperty('--lh', LH + 'px');
    renderCode(true);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    gl.viewport(0, 0, cv.width, cv.height);
    regionB = col.getBoundingClientRect().top || H * 0.66;
    // the finished object's longer side fills ~84% of the stage's smaller
    // side, as long as the exploded view still fits inside it with a margin
    // on every side (the glyphs and their glow reach past the points: on a
    // phone the ronin's hat touched the left edge and the koi's tail the right)
    // (the finished object sits in the middle unless the exploded one needs it nudged)
    const mx = Math.max(16, W * 0.05), my = Math.max(12, regionB * 0.04);
    RS = Math.min(Math.min(W, regionB) * 0.84 / Math.max(FIT.w, FIT.h), (W - 2 * mx) / (FIT.l + FIT.r), (regionB - 2 * my) / (FIT.u + FIT.d));
    const fitIn = (mid, lo, hi) => Math.min(Math.max(mid, lo), Math.max(lo, hi));
    cxS = fitIn(W / 2, FIT.l * RS + mx, W - mx - FIT.r * RS);
    cyS = fitIn(regionB / 2, FIT.u * RS + my, regionB - my - FIT.d * RS);
    gl.uniform2f(U.uRes, W, H); gl.uniform1f(U.uDpr, dpr);
    // the glyph's cell: about 5 px on phones, 7 on desktop (the glyph itself is two thirds of that)
    // (the low tiers' sparser clouds take a slightly bigger glyph, so the object still reads)
    gl.uniform1f(U.uPx, Math.max(4.6, Math.min(7.5, RS / 30)) * Math.min(1.3, Math.max(0.8, (24000 / N) ** 0.25)));
    // the glow: share of bright glyphs, strength, size (fewer, smaller on the low tiers)
    const lo = N < 24000;
    gl.uniform3f(U.uGlow, lo ? 0.35 : 0.5, lo ? 0.15 : 0.12, lo ? 3.6 : 4.2);
    drawn = -1;
  }

  // ------------------------------------------------------------ the panel
  let stepIdx = 0, stepT0 = performance.now(), doneAt = 0, typed = -1, codeKey = '';
  let shownB = 0, shownP = 0, A = still ? 1 : 0, settled = 0;
  const curStep = () => prep(doneAt ? STEPS.done : STEPS.list[stepIdx]);
  const val = (k) => k === 'P' ? (window.__loadP || 0).toFixed(3) : k === 'L' ? Math.max(0, Math.min(1, typed)).toFixed(3)
    : k === 'M' ? String(small) : k === 'G' ? `[${settled}]` : k === 'B' ? shownB.toFixed(3) : k === 'A' ? A.toFixed(3) : '';
  function renderCode(force) {
    const st = curStep(), lines = st.lines;
    // the step's first line is always there, so the code is never empty
    const nType = Math.max(lines[0].length + 1, Math.round(Math.min(1, Math.max(0, typed)) * st.total));
    let left = nType, cur = 0;
    while (cur < lines.length - 1 && left > lines[cur].length) { left -= lines[cur].length + 1; cur++; }
    left = Math.min(left, lines[cur].length);
    const vals = st.vals.map((k, i) => (k && (i < cur || (i === cur && left >= lines[i].length)) ? val(k) : '')).join('|');
    const key = st[1] + ':' + nType + ':' + ROWS + ':' + vals;
    if (!force && key === codeKey) return;
    codeKey = key;
    const first = st[3], curNo = first + cur;
    const top = Math.max(1, first - 2, curNo - Math.floor(ROWS * 0.6));
    const vs = vals.split('|');
    let html = '';
    for (let r = 0; r < ROWS; r++) {
      const no = top + r, li = no - first;
      let txt = '';
      if (li >= 0 && li < lines.length && li <= cur) {
        const s = li < cur ? lines[li] : lines[li].slice(0, left);
        txt = hl(s) + (vs[li] ? `<span class="v">  &gt; ${esc(vs[li])}</span>` : '') + (li === cur ? '<span class="sw-cur"></span>' : '');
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
  buildAtlas();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(buildAtlas).catch(() => {});
  renderHead();

  // pointer: the pixie, a bright mote that pushes the glyphs aside
  const pt = { x: 0, y: 0, seen: 0 };
  const mote = { x: W * 0.5, y: H * 0.3, vx: 0, vy: 0 };
  let kick = [-1e4, -1e4, -10];
  const t0 = performance.now();
  root.addEventListener('pointermove', (e) => { pt.x = e.clientX; pt.y = e.clientY; pt.seen = 3; });
  root.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; pt.x = e.clientX; pt.y = e.clientY; pt.seen = 3; kick = [e.clientX, e.clientY, (performance.now() - t0) / 1000]; });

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
  const OFF = new Float32Array(24 * 3);
  let prev = t0, lastPanel = 0, frameNo = 0, called = 0, ahead = 0;
  let lastMsg = '', lastFr = '', lastGc = '', lastIdle = null;
  window.__swarm = { glyphs: N, ms: 0, fit: FIT, rs: () => [RS, cxS, cyS, regionB] };
  function frame(now) {
    if (!document.body.contains(root)) {                  // main.js removed the loader: free the GPU
      const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext();
      return;
    }
    if (still) setTimeout(() => requestAnimationFrame(frame), 250); else requestAnimationFrame(frame);
    if (lost) return;
    const c0 = performance.now();
    frameNo++;
    // easing runs on real elapsed time, so a busy main thread (one frame a
    // second while the world compiles) still shows the build where it is
    const rdt = Math.max(0, (now - prev) / 1000), dt = Math.min(0.05, rdt); prev = now;
    const t = (now - t0) / 1000;

    // the step, from main.js
    const m = window.__loadMsg;
    if (m && m !== lastMsg) {
      lastMsg = m;
      if (msgEl) msgEl.textContent = m;
      const n = STEPS.list.findIndex((s) => s[0] === m);
      if (n >= 0 && n !== stepIdx) { stepIdx = n; stepT0 = now; typed = 0; renderHead(); renderCode(true); }
    }
    const P = Math.min(1, doneAt ? 1 : window.__loadP || 0);
    const B = buildValue(P, now);
    const prevB = shownB;
    if (still) { shownB = Math.floor(B * 8 + 1e-6) / 8; shownP = Math.floor(P * 8 + 1e-6) / 8; if (doneAt) shownB = shownP = 1; }
    else {
      shownB = Math.max(shownB, shownB + (B - shownB) * (1 - Math.exp(-rdt * (doneAt ? 6 : 2.2))));
      if (doneAt && 1 - shownB < 0.002) shownB = 1;
      shownP += (P - shownP) * (1 - Math.exp(-rdt * 3));
      // the parts drop into place over the last stretch of the build, all at once when the world is in
      const At = doneAt ? 1 : smooth(0.74, 0.985, shownB);
      A += (At - A) * (1 - Math.exp(-rdt * (doneAt ? 5 : 1.6)));
    }

    // glyphs called this frame: they leave the stream for their place
    const c1 = called;
    const fin = doneAt ? 0.45 : 1;
    while (called < N && CS[called] < shownB) {
      const o = called * 3, u = still ? 1 : Math.min(1, Math.max(0, 1 - (CS[called] - prevB) / 0.07)) * 0.82;
      DY[o] = t; DY[o + 1] = u; DY[o + 2] = still ? 0.001 : (0.45 + (1 - u / 0.82) * 0.9) * (0.75 + 0.5 * R2()) * fin;
      called++;
    }
    if (called > c1) { gl.bindBuffer(gl.ARRAY_BUFFER, dbuf); gl.bufferSubData(gl.ARRAY_BUFFER, c1 * 12, DY.subarray(c1 * 3, called * 3)); }
    while (settled < called && DY[settled * 3] + DY[settled * 3 + 2] <= t) settled++;
    while (ahead < N && CS[ahead] < shownB + 0.07) ahead++;

    // the view: three-quarter from above while the parts float, swinging front-on as they land
    const v = still ? 1 : 0.3 * smooth(0, 0.75, shownB) + 0.7 * A;
    const yaw = still ? -0.32 : -0.85 + 0.68 * v + 0.07 * (1 - 0.6 * v) * Math.sin(t * 0.33);
    const pitch = (shape.pitch || 0.15) + 0.5 * (1 - v);
    const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    gl.uniformMatrix3fv(U.uR, false, [c, -sp * s, -cp * s, 0, cp, -sp, s, sp * c, cp * c]);
    parts.forEach((p, k) => {
      const o = p.off || [0, 0, 0], kk = 1 - smooth(p.stage * 0.16, p.stage * 0.16 + 0.52, A);
      OFF[k * 3] = o[0] * kk; OFF[k * 3 + 1] = o[1] * kk; OFF[k * 3 + 2] = o[2] * kk;
    });
    gl.uniform3fv(U.uOff, OFF);
    const rs = RS * (0.74 + 0.26 * A);
    gl.uniform1f(U.uRS, rs); gl.uniform2f(U.uC, cxS - FIT.cx * rs, cyS - FIT.cy * rs);
    gl.uniform2f(U.uSrc, Math.max(-W * 0.04, cxS - rs * 2.6), Math.min(regionB - rs * 0.3, cyS + rs * 1.05));
    gl.uniform1f(U.uT, t); gl.uniform1f(U.uB, shownB);

    // the pixie: follows the pointer, or wanders round the object
    pt.seen -= dt;
    const tx = pt.seen > 0 ? pt.x : cxS + Math.min(rs * 1.05, W * 0.44) * Math.sin(t * 0.4), ty = pt.seen > 0 ? pt.y - 8 : cyS + Math.min(rs * 0.55, regionB * 0.4) * Math.sin(t * 0.8);
    mote.vx += ((tx - mote.x) * 9 - mote.vx * 4.5) * dt; mote.vy += ((ty - mote.y) * 9 - mote.vy * 4.5) * dt;
    mote.x += mote.vx * dt; mote.y += mote.vy * dt;
    const my = mote.y + Math.sin(t * 2.6) * 3;
    if (!still) moteEl.style.transform = `translate(${mote.x.toFixed(1)}px,${my.toFixed(1)}px)`;
    gl.uniform4f(U.uMote, mote.x, my, 24, still ? 0 : 1);
    gl.uniform4f(U.uKick, kick[0], kick[1], kick[2], 0);

    // the panel, about ten times a second
    if (now - lastPanel > 100 || doneAt) {
      lastPanel = now;
      renderCode(false);
      const idle = !doneAt && typed >= 0.999;   // the step's code is all typed: waiting on the next
      if (idle !== lastIdle) { lastIdle = idle; elStBox.classList.toggle('idle', idle); }
      const fr = `frame ${String(1 + Math.floor(shownP * 449)).padStart(3, '0')}/450`;
      if (fr !== lastFr) {
        lastFr = fr; elFr.textContent = fr;
        const n = W < 420 ? 12 : W < 600 ? 18 : 24, k = Math.round(shownP * n);
        elT.innerHTML = `[<b>${'#'.repeat(k)}</b>${'-'.repeat(n - k)}]`;
      }
      const gc = `${(still ? called : settled).toLocaleString('en-US')} / ${N.toLocaleString('en-US')} glyphs`;
      if (gc !== lastGc) { lastGc = gc; elGc.textContent = gc; }
    }

    // draw: in reduced motion only when something changed
    if (still) { const key = shownB * 1000 + (doneAt ? 1 : 0); if (key === drawn) return; drawn = key; }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    const n1 = still ? N : called;
    // the glow first, added light under everything, so the glyphs stay crisp on top
    if (n1 > 0) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.disable(gl.DEPTH_TEST); gl.uniform1f(U.uPass, 2);
      gl.drawArrays(gl.POINTS, 0, n1);
      gl.enable(gl.DEPTH_TEST);
    }
    // settled glyphs: opaque, depth-tested, so the near side hides the far
    gl.disable(gl.BLEND); gl.depthMask(true); gl.uniform1f(U.uPass, 0); gl.uniform1f(U.uAdd, 0);
    if (n1 > 0) gl.drawArrays(gl.POINTS, 0, n1);
    // the stream and glyphs in flight: added light, over everything
    if (!still && ahead > settled) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.uniform1f(U.uPass, 1); gl.uniform1f(U.uAdd, 1);
      gl.drawArrays(gl.POINTS, settled, ahead - settled);
    }
    window.__swarm.ms = performance.now() - c0;
  }
  requestAnimationFrame(frame);
})();

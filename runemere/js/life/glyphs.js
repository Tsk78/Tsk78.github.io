import * as THREE from 'three';

// Glyph sprites: the one particle system every Runemere life and magic effect
// draws with. Each sprite is an atlas glyph on a quad (one instanced draw call
// per system), coloured in linear HDR so values above ~1.1 bloom.
//
// Sprites are written from the CPU each frame (begin / push / end). That keeps
// every effect a few lines of plain JS, and at the plan's budget (<= 6k
// particles on desktop) the upload is small.
//
// Depth: when the systems live in AsciiPass.fxScene (drawn after the glyph
// composite, over a buffer with no scene depth) they test against the mask
// pass depth texture by hand, the same way the current site's rain, petals and
// fireflies do (GFX_GLSL in js/world.js). Without AsciiPass they use the normal
// depth test. See setDepthSource().

// ------------------------------------------------------------------ palette
// sRGB tokens from plan §1.3; THREE.Color converts them to linear.
const C = (hex) => new THREE.Color(hex);
export const PAL = {
  void: C(0x04040a), ink0: C(0x0f0f14), fog1: C(0x3d3f43), fog2: C(0x6f7076),
  bone: C(0xe9e3d6), stone: C(0xb8c0c8), oak: C(0x8b5a38), thatch: C(0xb08a4a),
  moss: C(0x4d7a4a), mossTip: C(0xa3c48a), grass: C(0x3f4a44), grassTip: C(0x8f8e7f),
  teal: C(0x2f8f8a), tealGlow: C(0x5fe0d0), amber: C(0xff9a3c), amberBloom: C(0xffb050),
  red: C(0xc8262c), gold: C(0xf2b23a), slash: C(0x7fb8ff), white: C(0xffffff),
  dawn: C(0xe98a7a), dawnHi: C(0xffd9a8), ember: C(0x5a1a10), maple: C(0xe0662a),
  moon: C(0xb8c8ff), smoke: C(0x8a8a90),
};

// ------------------------------------------------------------------- atlas
// 16 x 16 cells of 64 px. Printable ASCII (codes 32-126) sits at index
// code - 32. Extra marks and the 24 Elder Futhark runes are drawn as strokes,
// so they look the same on every machine (few visitors have a runic font).
const CELL = 64, GRID = 16;
const EXTRA = ['·', '◉', '✠', 'bird0', 'bird1', 'bird2', '§', '¶', '⁊', '‖', '≡', 'ring'];
const RUNES = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
const EXTRA0 = 96, RUNE0 = 112;

// rune strokes in a unit box (x right, y down)
const RUNE_STROKES = [
  [[[.35, 0], [.35, 1]], [[.35, .32], [.75, .06]], [[.35, .58], [.75, .32]]],             // fehu
  [[[.3, 1], [.3, 0], [.72, .38], [.72, 1]]],                                              // uruz
  [[[.35, 0], [.35, 1]], [[.35, .25], [.72, .5], [.35, .75]]],                              // thurisaz
  [[[.35, 0], [.35, 1]], [[.35, .05], [.72, .3]], [[.35, .36], [.72, .61]]],              // ansuz
  [[[.32, 0], [.32, 1]], [[.32, 0], [.72, .25], [.32, .5], [.75, 1]]],                    // raido
  [[[.7, .18], [.32, .5], [.7, .82]]],                                                      // kaunan
  [[[.22, .08], [.78, .92]], [[.78, .08], [.22, .92]]],                                     // gebo
  [[[.35, 0], [.35, 1]], [[.35, 0], [.72, .2], [.35, .42]]],                                // wunjo
  [[[.28, 0], [.28, 1]], [[.72, 0], [.72, 1]], [[.28, .35], [.72, .62]]],                 // hagalaz
  [[[.5, 0], [.5, 1]], [[.28, .35], [.72, .62]]],                                           // naudiz
  [[[.5, 0], [.5, 1]]],                                                                     // isa
  [[[.46, .08], [.2, .34], [.46, .6]], [[.54, .4], [.8, .66], [.54, .92]]],               // jera
  [[[.5, 0], [.5, 1]], [[.5, 0], [.78, .18]], [[.5, 1], [.22, .82]]],                     // eihwaz
  [[[.3, 0], [.3, 1]], [[.3, 0], [.7, .26], [.7, .1]], [[.3, 1], [.7, .74], [.7, .9]]],   // perth
  [[[.5, 0], [.5, 1]], [[.5, .48], [.18, .06]], [[.5, .48], [.82, .06]]],                 // algiz
  [[[.72, 0], [.3, .38], [.7, .62], [.28, 1]]],                                             // sowilo
  [[[.5, 0], [.5, 1]], [[.18, .32], [.5, 0], [.82, .32]]],                                  // tiwaz
  [[[.3, 0], [.3, 1]], [[.3, 0], [.72, .25], [.3, .5], [.72, .75], [.3, 1]]],             // berkanan
  [[[.24, 1], [.24, 0], [.5, .32], [.76, 0], [.76, 1]]],                                    // ehwaz
  [[[.24, 0], [.24, 1]], [[.76, 0], [.76, 1]], [[.24, 0], [.76, .42]], [[.76, 0], [.24, .42]]], // mannaz
  [[[.36, 0], [.36, 1]], [[.36, 0], [.72, .32]]],                                           // laguz
  [[[.5, .18], [.78, .5], [.5, .82], [.22, .5], [.5, .18]]],                                // ingwaz
  [[[.2, 0], [.2, 1], [.8, 0], [.8, 1], [.2, 0]]],                                          // dagaz
  [[[.5, 0], [.8, .34], [.5, .68], [.2, .34], [.5, 0]], [[.34, .52], [.14, 1]], [[.66, .52], [.86, 1]]], // othala
];

export const G = {};             // glyph name -> atlas index
for (let c = 32; c < 127; c++) G[String.fromCharCode(c)] = c - 32;
EXTRA.forEach((k, i) => { G[k] = EXTRA0 + i; });
[...RUNES].forEach((r, i) => { G[r] = RUNE0 + i; });
export const RUNE_IDX = [...RUNES].map((r) => G[r]);
export const DIGIT_IDX = [...'0123456789'].map((d) => G[d]);
export const gi = (s) => [...s].map((ch) => G[ch] ?? G['?']);   // string -> indices

let ATLAS = null;
export function glyphAtlas() {
  if (ATLAS) return ATLAS;
  const c = document.createElement('canvas');
  c.width = c.height = CELL * GRID;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.strokeStyle = '#fff';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `600 ${CELL * 0.86}px "JetBrains Mono", "IBM Plex Mono", "DejaVu Sans Mono", ui-monospace, Menlo, Consolas, monospace`;
  const at = (i) => [(i % GRID) * CELL, Math.floor(i / GRID) * CELL];
  for (let code = 33; code < 127; code++) { const [x, y] = at(code - 32); g.fillText(String.fromCharCode(code), x + CELL / 2, y + CELL / 2 + CELL * 0.03); }
  const lines = (i, strokes, w = 0.085, pad = 0.14) => {
    const [x, y] = at(i), s = CELL * (1 - 2 * pad);
    g.lineWidth = CELL * w; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const st of strokes) {
      g.beginPath();
      st.forEach(([u, v], k) => (k ? g.lineTo : g.moveTo).call(g, x + CELL * pad + u * s, y + CELL * pad + v * s));
      g.stroke();
    }
  };
  // extras
  { const [x, y] = at(G['·']); g.beginPath(); g.arc(x + CELL / 2, y + CELL / 2, CELL * 0.11, 0, 7); g.fill(); }
  { const [x, y] = at(G['◉']); g.lineWidth = CELL * 0.07; g.beginPath(); g.arc(x + CELL / 2, y + CELL / 2, CELL * 0.36, 0, 7); g.stroke(); g.beginPath(); g.arc(x + CELL / 2, y + CELL / 2, CELL * 0.15, 0, 7); g.fill(); }
  lines(G['✠'], [[[.5, 0], [.5, 1]], [[0, .5], [1, .5]], [[.32, 0], [.68, 0]], [[.32, 1], [.68, 1]], [[0, .32], [0, .68]], [[1, .32], [1, .68]]], 0.09, 0.16);
  lines(G.bird0, [[[0, .3], [.22, .22], [.5, .62], [.78, .22], [1, .3]]], 0.08, 0.06);   // wings up
  lines(G.bird1, [[[0, .52], [.25, .44], [.5, .6], [.75, .44], [1, .52]]], 0.08, 0.06);  // level
  lines(G.bird2, [[[0, .82], [.24, .6], [.5, .56], [.76, .6], [1, .82]]], 0.08, 0.06);   // wings down
  for (const k of ['§', '¶']) { const [x, y] = at(G[k]); g.fillText(k, x + CELL / 2, y + CELL / 2 + CELL * 0.03); }
  lines(G['⁊'], [[[.2, .2], [.8, .2], [.45, 1]]]);
  lines(G['‖'], [[[.36, 0], [.36, 1]], [[.64, 0], [.64, 1]]]);
  lines(G['≡'], [[[.1, .25], [.9, .25]], [[.1, .5], [.9, .5]], [[.1, .75], [.9, .75]]]);
  { const [x, y] = at(G.ring); g.lineWidth = CELL * 0.06; g.beginPath(); g.arc(x + CELL / 2, y + CELL / 2, CELL * 0.4, 0, 7); g.stroke(); }
  RUNE_STROKES.forEach((st, i) => lines(RUNE0 + i, st));
  const t = new THREE.CanvasTexture(c);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
  ATLAS = t;
  return t;
}

// ------------------------------------------------------------ depth source
// Shared by every system: tDepth/uScreen point at the AsciiPass mask-pass depth
// (rawUniforms.tSceneDepth / uScreen from js/ascii.js) when systems draw in its
// fxScene; uManual = 1 turns the hand-made depth test on.
export const DEPTH = { tDepth: { value: null }, uScreen: { value: new THREE.Vector2(1, 1) }, uManual: { value: 0 } };
export function setDepthSource(rawUniforms) {
  if (!rawUniforms) { DEPTH.uManual.value = 0; return; }
  DEPTH.tDepth = rawUniforms.tSceneDepth; DEPTH.uScreen = rawUniforms.uScreen; DEPTH.uManual.value = 1;
  for (const m of LIVE) { m.uniforms.tDepth = DEPTH.tDepth; m.uniforms.uScreen = DEPTH.uScreen; m.depthTest = false; }
}
const LIVE = new Set();
export const GLOBAL = { uDim: { value: 1 } };   // idle dimming (§5.2: world dims 15% after 90 s)

// ----------------------------------------------------------- GlyphSprites
// orient: 'billboard' faces the camera; 'upright' turns about world Y only
// (grass, smoke columns); 'ground' lies flat in XZ (ripples, koi, leaves on
// water). rot spins the glyph in its own plane (radians). size is the glyph
// height in metres; minPx keeps far glyphs from vanishing below a pixel size.
export class GlyphSprites {
  constructor({ max = 256, orient = 'billboard', blending = 'add', minPx = 0, name = 'glyphs' } = {}) {
    this.max = max; this.n = 0;
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aGly = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iCol', this.aCol); g.setAttribute('iGly', this.aGly);
    g.instanceCount = 0;
    this.geometry = g;
    const mode = { billboard: 0, upright: 1, ground: 2 }[orient] ?? 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { tAtlas: { value: glyphAtlas() }, tDepth: DEPTH.tDepth, uScreen: DEPTH.uScreen, uManual: DEPTH.uManual, uMinPx: { value: minPx }, uDim: GLOBAL.uDim, uMask: { value: 0 } },
      vertexShader: /* glsl */`
        attribute vec4 iPos; attribute vec4 iCol; attribute vec2 iGly;
        uniform float uMinPx; uniform vec2 uScreen;
        varying vec2 vUv; varying vec4 vCol; varying float vG;
        void main() {
          vUv = uv; vCol = iCol; vG = iGly.x;
          float c = cos(iGly.y), s = sin(iGly.y);
          vec2 q = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
          float size = iPos.w;
          #if ${mode} == 0
            vec4 mv = modelViewMatrix * vec4(iPos.xyz, 1.0);
            if (uMinPx > 0.0) size = max(size, uMinPx * -mv.z * 2.0 / (projectionMatrix[1][1] * uScreen.y));
            mv.xy += q * size;
            gl_Position = projectionMatrix * mv;
          #elif ${mode} == 1
            vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]) + 1e-5);
            vec3 p = iPos.xyz + (right * q.x + vec3(0.0, 1.0, 0.0) * (q.y + 0.5)) * size;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          #else
            vec3 p = iPos.xyz + vec3(q.x, 0.0, -q.y) * size;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          #endif
          if (iCol.a <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // culled
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tAtlas, tDepth; uniform vec2 uScreen; uniform float uManual, uDim, uMask;
        varying vec2 vUv; varying vec4 vCol; varying float vG;
        void main() {
          if (uMask > 0.5) discard;
          if (uManual > 0.5 && gl_FragCoord.z > texture2D(tDepth, gl_FragCoord.xy / uScreen).x + 2e-5) discard;
          vec2 cell = vec2(mod(vG, 16.0), floor(vG / 16.0));
          vec2 f = clamp(vUv, 0.02, 0.98);
          // atlas rows run top-down in the canvas; flipY puts row 0 at v = 1
          float a = texture2D(tAtlas, vec2((cell.x + f.x) / 16.0, 1.0 - (cell.y + 1.0 - f.y) / 16.0)).r;
          if (a < 0.12) discard;
          gl_FragColor = vec4(vCol.rgb * a * vCol.a * uDim, ${blending === 'add' ? '1.0' : 'a * vCol.a'});
        }`,
      transparent: true, depthWrite: false, depthTest: DEPTH.uManual.value < 0.5,
      blending: blending === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
      side: THREE.DoubleSide,
    });
    LIVE.add(mat);
    this.material = mat;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.name = name;
    // AsciiPass: keep these out of the mask pass (they never write ink)
    Object.assign(this.mesh.userData, { noMask: true, glyphFx: true, raw: true });
  }
  begin() { this.n = 0; return this; }
  // c: THREE.Color (linear); k: intensity (>1.2 blooms); a: alpha 0..1
  push(x, y, z, size, c, k, a, glyph, rot = 0) {
    if (this.n >= this.max) return false;
    const i = this.n++, P = this.aPos.array, Cc = this.aCol.array, Gg = this.aGly.array;
    P[i * 4] = x; P[i * 4 + 1] = y; P[i * 4 + 2] = z; P[i * 4 + 3] = size;
    Cc[i * 4] = c.r * k; Cc[i * 4 + 1] = c.g * k; Cc[i * 4 + 2] = c.b * k; Cc[i * 4 + 3] = a;
    Gg[i * 2] = glyph; Gg[i * 2 + 1] = rot;
    return true;
  }
  end() {
    this.geometry.instanceCount = this.n;
    if (this.n) {
      this.aPos.clearUpdateRanges?.(); this.aPos.needsUpdate = true;
      this.aCol.needsUpdate = true; this.aGly.needsUpdate = true;
    }
  }
  dispose() { this.mesh.removeFromParent(); this.geometry.dispose(); this.material.dispose(); LIVE.delete(this.material); }
}

// ------------------------------------------------------------------ helpers
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
// cheap smooth 3D value noise and a curl-ish drift field built from it
const hash3 = (x, y, z) => { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); };
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w) * 2 - 1;
}
export function curl(x, y, z, out) {
  const e = 0.35;
  const n1 = noise3(x, y + e, z) - noise3(x, y - e, z), n2 = noise3(x, y, z + e) - noise3(x, y, z - e);
  const n3 = noise3(x + e, y, z) - noise3(x - e, y, z);
  out.x = n1 - n2 * 0.5; out.y = (n2 - n3) * 0.35; out.z = n3 - n1 * 0.5;
  return out;
}
export const reducedMotionQuery = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

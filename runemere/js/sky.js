// Time of day (plan §1.3, re-lit to docs/plans/runemere-dusk-look): t moves
// with progress (lit landmarks / 5), eased over 6 s.
//   t 0     golden hour at the arrival: the sun on the ridge, gold glyph clouds
//   t 0.16  sunset: violet sky, the clouds' rims still gold
//   t 0.34-0.62  night: deep blue, stars, a big glyph moon, moonlit clouds
//   t 0.82  the hour before dawn: violet and rose, valley mist
//   t 1     day: a clear blue sky with white glyph clouds
// It drives the sky dome (gradient, sun, moon, stars and the glyph clouds),
// the key light (sun or moon), the ambient light, the fog, and `look`: shared
// colour uniforms the grass, ground, ranges and cherry groves read.
//
// The glyph clouds: one cell per glyph on an azimuth/elevation grid fixed to
// the sky (odd rows offset half a cell, so the glyphs pack like bricks), so
// turning the camera never moves or pops them. The cloud field is evaluated
// once per cell (fieldRT, about 600 x 105 texels), then a second pass reads it
// round each cell into the cell map (cloudRT), both by render(), not per
// pixel; the dome reads a cell's distance into the cloud,
// sunlit share, outward edge direction and light-facing side from it and
// draws: an arc per outline cell bulging outward (they chain into scallops),
// a burning band of bold glyphs inside it, thick and gold on the sun side,
// and glyphs of mixed kind and size inside, jittered in their cells, a quarter
// of the cells left empty, bright toward the light and faint deep in.
// Anchored billows (FORM_GROUPS) put a huge mass and a long bank over the
// pilgrim path toward the low sun and cumulus heaps round the rest of the sky;
// clumps and wisps too small to read are dropped.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { rawMaterial, GU, index as gIndex } from './glyphs.js';
import { HEX } from '../../js/palette.js';

const C = (h) => new THREE.Color(typeof h === 'string' ? HEX[h] : h);
// key frames. sky: top, mid, horizon, glow (round the sun or moon low down),
// fog; amb: hemisphere sky, ground, strength; key: colour, strength; cloud:
// lit colour, gain (past 1 blooms), shade, body fill; stars, night (lanterns,
// stars, life); sun/moon: plan azimuth (deg CCW from east) and elevation.
// look: grass base and tips, blossom lit and shade, hedge, ground grass and
// path tints, near range and far range.
const KEYS = [
  { t: 0.0, top: C('duskTop'), mid: C('duskMid'), hor: C('duskRose'), glow: C(0xffb35a), fog: C(0x6b4a7a), fogD: 0.0017, mist: 0.3,
    amb: [C(0x9a78c8), C(0x4a2c1c), 1.55], key: [C(0xffb46a), 3.2], cLit: C('duskGold'), cK: 2.1, cShade: C('duskShade'), cFill: 0.32, cover: 0.22, forms: 1, burn: 1.3,
    stars: 0, night: 0.1, sun: [57, 18.8], moon: [30, -14],
    grass: C(0x3d6a2a), tip: C(0xf0c060), bl: C('sakura'), bs: C('sakuraDeep'), hedge: C('hedge'), gG: C(0x5a7a2a), gP: C(0x5e3c2c), rN: C(0x4a2c62), rF: C(0x84587e) },
  { t: 0.16, top: C(0x170c3c), mid: C(0x452470), hor: C(0xd8707a), glow: C(0xff9a5a), fog: C(0x4a3466), fogD: 0.0018, mist: 0.4,
    amb: [C(0x7a60b0), C(0x2a1a18), 1.45], key: [C(0xff9a6a), 2.2], cLit: C(0xffa860), cK: 1.7, cShade: C(0x2c2058), cFill: 0.3, cover: 0.22, forms: 1, burn: 1.3,
    stars: 0.12, night: 0.45, sun: [55, 16.2], moon: [40, -6],
    grass: C(0x345a2c), tip: C(0xd89060), bl: C(0xe878c0), bs: C(0x6a2070), hedge: C(0xb83a22), gG: C(0x5a6a3a), gP: C(0x5a4038), rN: C(0x40285a), rF: C(0x7a5288) },
  { t: 0.34, top: C(0x030820), mid: C('nightSky'), hor: C(0x1c3070), glow: C(0x9ab4ff), fog: C(0x121c3a), fogD: 0.0020, mist: 0.6,
    amb: [C(0x4a64b8), C(0x0a1820), 1.5], key: [C(0xb8ccff), 2.5], cLit: C(0xc8d8ff), cK: 0.85, cShade: C(0x101a3c), cFill: 0.32, cover: 0.2, forms: 0.75, burn: 0.25,
    stars: 1, night: 1, sun: [48, -20], moon: [58.5, 17.5],
    grass: C(0x1a4a48), tip: C(0x6ae0c8), bl: C(0xa090ff), bs: C(0x3a2a9a), hedge: C(0x6a2a3a), gG: C(0x2a4a4a), gP: C(0x2c3442), rN: C(0x141c38), rF: C(0x2a3460) },
  { t: 0.62, top: C(0x030820), mid: C('nightSky'), hor: C(0x1a2c66), glow: C(0x9ab4ff), fog: C(0x121c3a), fogD: 0.0020, mist: 0.6,
    amb: [C(0x4a64b8), C(0x0a1820), 1.5], key: [C(0xc0d0ff), 2.6], cLit: C(0xc8d8ff), cK: 0.85, cShade: C(0x101a3c), cFill: 0.32, cover: 0.2, forms: 0.75, burn: 0.25,
    stars: 1, night: 1, sun: [60, -30], moon: [52.5, 19],
    grass: C(0x1a4a48), tip: C(0x6ae0c8), bl: C(0xa090ff), bs: C(0x3a2a9a), hedge: C(0x6a2a3a), gG: C(0x2a4a4a), gP: C(0x2c3442), rN: C(0x141c38), rF: C(0x2a3460) },
  { t: 0.82, top: C(0x0c1036), mid: C(0x2a2a66), hor: C(0x9a6a9a), glow: C(0xffa888), fog: C(0x2e2a4a), fogD: 0.0026, mist: 1.0,
    amb: [C(0x6a6aa8), C(0x1a1418), 1.45], key: [C(0xb0b8e8), 1.9], cLit: C(0xf0c8d8), cK: 1.3, cShade: C(0x22224a), cFill: 0.35, cover: 0.22, forms: 0.8, burn: 0.6,
    stars: 0.4, night: 0.7, sun: [70, -6], moon: [55, 8],
    grass: C(0x2a4a44), tip: C(0xa0a8c0), bl: C(0xd08ad8), bs: C(0x50307a), hedge: C(0x8a3a3a), gG: C(0x4a5a4a), gP: C(0x4a3c44), rN: C(0x302c50), rF: C(0x6a5a80) },
  { t: 1.0, top: C(0x0c3aa8), mid: C(0x2a6ede), hor: C(0x88bcf0), glow: C(0xfff0d0), fog: C(0x82a4d6), fogD: 0.0008, mist: 0.1,
    amb: [C(0xb0ccff), C(0x5a6a2a), 1.4], key: [C(0xfff0d6), 2.7], cLit: C(0xffffff), cK: 0.95, cShade: C(0xa4b6dc), cFill: 0.36, cover: 0.24, forms: 0.85, burn: 0.3,
    stars: 0, night: 0, sun: [140, 52], moon: [90, -20],
    grass: C(0x4a9a2a), tip: C(0xc8f070), bl: C(0xff9ad0), bs: C(0xc04a98), hedge: C(0xf06a1e), gG: C(0x5a9a30), gP: C(0x5a4030), rN: C(0x2e5a8a), rF: C(0x6a90c8) },
];
const COLS = ['top', 'mid', 'hor', 'glow', 'fog', 'cLit', 'cShade', 'grass', 'tip', 'bl', 'bs', 'hedge', 'gG', 'gP', 'rN', 'rF'];
const NUMS = ['fogD', 'mist', 'cK', 'cFill', 'stars', 'night', 'cover', 'forms', 'burn'];
const ease = (x) => x * x * (3 - 2 * x);
const _ld = new THREE.Vector3(), _lx = new THREE.Vector3(), _ly = new THREE.Vector3(), _ls = new THREE.Vector3();
// named times for ?time= (main.js)
export const TIMES = { dusk: 0, golden: 0, sunset: 0.16, night: 0.48, moon: 0.48, predawn: 0.82, dawn: 0.9, day: 1, noon: 1 };
const dirOf = (az, el, out) => {
  const a = THREE.MathUtils.degToRad(az), e = THREE.MathUtils.degToRad(el);
  return out.set(Math.cos(a) * Math.cos(e), Math.sin(e), -Math.sin(a) * Math.cos(e)).normalize();
};

// The anchored cloud forms: groups of round billows fixed in the sky. Each
// group: [azimuth (deg CCW from east), bounding radius (deg), billows], the
// billows [x, y, radius] in degrees, x = (azimuth - the group's) * cos(el),
// +x to the left, y the elevation.
// The first, seen down the pilgrim path toward the low sun (at -1, 18.8): one
// huge billowing mass over the left and the top of the sky, its lower edge
// arching over the sun, and a long bank rising from the ridge on the right.
const DUSK_FORM = [58, 62, [
  // the main mass: a lumpy underside low on the left, swelling up and over the sun
  [8.5, 13, 3], [12.5, 16.5, 3.8], [7.5, 19.5, 3],
  [38, 15, 5.5], [31, 16.5, 5.5], [24, 18.5, 5.2], [17, 21, 4.6], [11, 23.5, 4.2], [5, 26, 3.8], [0, 28, 3.6], [-5, 30, 3.4], [-9.5, 33, 3.2],
  [35, 24, 7], [27, 26, 7], [19, 29, 6.5], [12, 32, 6], [5, 35, 5.5], [-1, 37.5, 5], [-6.5, 40, 4.4],
  [33, 35, 8], [24, 38, 8], [15, 41, 7.5], [7, 45, 6.5], [0, 48, 5.5],
  [29, 47, 8.5], [19, 51, 8], [10, 55, 7], [24, 59, 7.5], [40, 42, 7],
  // the bank on the right, low and long, its top billowing up toward the right edge
  [-13, 14.5, 3.6], [-18, 15.5, 4.2], [-24, 15, 4.8], [-30, 16.5, 5.2], [-37, 16, 5.4], [-44, 17.5, 5.6],
  [-21, 20, 3.8], [-27, 22, 4.6], [-34, 23.5, 5.2], [-41, 24.5, 5.6], [-31, 28.5, 4.2], [-38, 30.5, 4.8], [-46, 29, 5.4],
]];
// a cumulus heap for the rest of the sky: a flat-ish base row at el0, rows
// of bigger billows stacked over it, narrowing and leaning (seeded, so it never changes)
function heap(az, el0, w, rows, lean, seed) {
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const out = [];
  let y = el0, cx = 0, rw = w;
  for (let k = 0; k < rows; k++) {
    const r = 3.2 + 0.9 * k + rnd() * 1.2, n = Math.max(1, Math.round(rw / (r * 1.5)));
    for (let i = 0; i < n; i++) out.push([+(cx + (n === 1 ? 0 : (i / (n - 1) - 0.5) * rw) + (rnd() - 0.5) * r * 0.6).toFixed(1), +(y + (rnd() - 0.5) * r * 0.5).toFixed(1), +(r * (0.85 + 0.3 * rnd())).toFixed(1)]);
    y += r * 0.95; cx += lean * r + (rnd() - 0.5) * r * 0.8; rw *= 0.62 + 0.18 * rnd();
  }
  let ext = 0; for (const [x, yy, r] of out) ext = Math.max(ext, Math.hypot(x, yy - el0 - (y - el0) / 2) + r * 2.6);
  return [az, ext, out];
}
const FORM_GROUPS = [DUSK_FORM,
  heap(152, 13, 40, 5, 0.5, 11), heap(232, 11, 48, 4, -0.45, 23), heap(318, 15, 36, 5, 0.35, 37),
  heap(8, 27, 22, 3, -0.3, 41), heap(108, 31, 22, 3, 0.4, 53), heap(275, 34, 24, 2, 0.2, 67)];
// flattened for the shader: the billows, and per group (azimuth, bounding radius, end index)
const FORMS = FORM_GROUPS.flatMap((g) => g[2]);
let _end = 0;
const FORM_GRP = FORM_GROUPS.map(([az, ext, b]) => new THREE.Vector3(az, ext, (_end += b.length)));
// sky direction -> the cloud plane: distance from the zenith in proportion to
// the zenith angle (no seam, and clouds keep their size from the horizon up)
const LAYER_GLSL = /* glsl */`
  const mat2 TURN = mat2(0.342, -0.940, 0.940, 0.342);
  vec2 layer(vec3 d) { float z = acos(clamp(d.y, -1.0, 1.0)); return TURN * normalize(d.xz + 1e-5) * z * 7.5; }
  vec3 unlayer(vec2 p) { vec2 v = transpose(TURN) * p / 7.5; float z = max(length(v), 1e-4); v /= z; return vec3(v.x * sin(z), cos(z), v.y * sin(z)); }
`;
// the cloud field (pass 1 of the cell map)
const CLOUD_GLSL = LAYER_GLSL + /* glsl */`
  float ch(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float cn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(ch(i), ch(i + vec2(1, 0)), f.x), mix(ch(i + vec2(0, 1)), ch(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p, int oct) { float s = 0.0, a = 0.5, t = 0.0; for (int i = 0; i < 5; i++) { if (i >= oct) break; s += a * cn(p); t += a; p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1; a *= 0.5; } return s / t; }
  uniform float uTime, uCover, uForms;
  // round lobes (1 - the distance to the nearest jittered point): the cauliflower tops of cumulus
  float lobes(vec2 p) {
    vec2 i = floor(p), f = fract(p); float d = 1.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y)), c = i + o;
      vec2 j = vec2(ch(c), ch(c + 17.3)) * 0.8 + 0.1;
      d = min(d, length(o + j - f) * (0.75 + 0.5 * ch(c + 3.1)));
    }
    return 1.0 - d;
  }
  float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
  // the big forms: unions of round billows (FORM_GROUPS, above) placed in the
  // sky in degrees. A ring of clear sky round them, so they stand alone.
  uniform vec3 uForm[NFORM]; uniform vec3 uFormGrp[NGRP];
  float formX(vec3 d) {
    float el = asin(clamp(d.y, -1.0, 1.0)), az = degrees(atan(-d.z, d.x)), ce = cos(el), x = 9.0;
    int i0 = 0;
    for (int g = 0; g < NGRP; g++) {
      vec3 G = uFormGrp[g]; int i1 = int(G.z + 0.5);
      vec2 q = vec2((mod(az - G.x + 180.0, 360.0) - 180.0) * ce, degrees(el));
      if (abs(q.x) < G.y && q.y < 85.0) {
        q += (vec2(cn(q * 0.3 + 2.3 + float(g)), cn(q * 0.3 + 9.7)) - 0.5) * 3.2 + (vec2(cn(q * 0.8 + 5.1), cn(q * 0.8 - 3.3)) - 0.5) * 1.2;   // (warped: billows, not circles)
        for (int i = 0; i < NFORM; i++) { if (i < i0) continue; if (i >= i1) break; x = min(x, length(q - uForm[i].xy) / uForm[i].z); }
      }
      i0 = i1;
    }
    return x;
  }
  // (broad shape, lobe detail): > 0 inside a cloud. Big billowing masses
  // (low octaves, domain-warped) plus the forms, thinned overhead so the
  // towers stand in the middle of the sky, not as a lid
  vec2 cloudParts(vec3 d, int oct) {
    vec2 p = layer(d);
    vec2 q = p + vec2(uTime * 0.004, uTime * 0.0015);
    vec2 w = vec2(cn(q * 0.3 + 3.7), cn(q * 0.3 - 8.3)) - 0.5;
    float s = fbm(q * 0.17 + w * 1.2, 2);
    float broad = (s - 0.5) * 2.2 + uCover - 0.74 - smoothstep(6.5, 2.5, length(p)) * 0.35;
    // inside the forms the cloud is solid (the noise only shades it); round them, a ring of clear sky
    float fx = formX(d), fw = smoothstep(1.3, 0.6, fx) * uForms;
    broad = mix(broad, 0.45 + (s - 0.5) * 0.5, fw) - 0.3 * uForms * smoothstep(1.15, 1.45, fx) * smoothstep(2.6, 1.9, fx);
    float det = oct > 3 ? lobes(q * 0.9 + w * 0.5) * 0.7 + lobes(q * 2.2 + 5.0) * 0.3 : 0.45;
    return vec2(broad, (det - 0.45) * 0.8);
  }
  // the lobes bite into the broad shape and bulge only a little past it, so they
  // scallop its outline instead of scattering loose clumps round it
  float cloudD(vec3 d, int oct) { vec2 c = cloudParts(d, oct); return min(c.x + c.y, c.x + 0.05); }
`;

export class Sky {
  constructor(scene, { mobile = false } = {}) {
    this.scene = scene; this.mobile = mobile;
    this.t = 0; this.from = 0; this.to = 0; this.k = 1; this.dur = 6;
    this.moonDir = new THREE.Vector3(); this.sunDir = new THREE.Vector3(); this.keyDir = new THREE.Vector3(0, 1, 0);
    this.night = 1;
    this.fog = new THREE.FogExp2(0x10131c, 0.006);
    scene.fog = this.fog;
    scene.background = new THREE.Color(0x04040a);

    this.hemi = new THREE.HemisphereLight(0x5a6a96, 0x1a1612, 1.2);
    scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xb8c8ff, 1.2);
    this.key.castShadow = true;
    // the shadow box: 64 m across round the reader. The ronin is under half a
    // metre thick, so his shadow needs fine texels to read at all: at the old
    // 90 m box a phone's 1024 map gave 9 cm texels and the soft filter washed
    // his legs out, leaving the kasa's oval floating beside him
    const S = mobile ? 1536 : 2048, HALF = 32;
    this.key.shadow.mapSize.set(S, S);
    const sc = this.key.shadow.camera; sc.left = -HALF; sc.right = HALF; sc.top = HALF; sc.bottom = -HALF; sc.near = 1; sc.far = 400;
    // bias in shadow depth (0..1 over 399 m): -0.0006 was 24 cm, so nothing
    // within knee height of the ground cast a shadow and the ronin's shadow
    // began well clear of his feet; 6 cm, with the normal offset keeping the
    // terrain and walls clean at a low sun
    this.key.shadow.bias = -0.00015; this.key.shadow.normalBias = 0.05;
    this.shadowTexel = 2 * HALF / S;
    scene.add(this.key, this.key.target);

    // shared colour uniforms for the rest of the world (grass, ground, ranges, groves)
    this.look = {};
    for (const k of COLS) this.look[k] = { value: new THREE.Color() };
    for (const k of NUMS) this.look[k] = { value: 0 };
    this.look.uKeyDir = { value: this.keyDir }; this.look.uKeyCol = { value: new THREE.Color() };
    this.look.uSunDir = { value: this.sunDir }; this.look.uMoonDir = { value: this.moonDir };
    this.look.uSun = { value: 0 }; this.look.uMoon = { value: 0 };

    // the cloud cell map: one texel per sky glyph cell. Grid x runs to the
    // right on screen (decreasing azimuth), y up.
    this.cloudRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.cellU = { uCell: { value: new THREE.Vector2(0.0105, 0.0165) }, uGrid: { value: new THREE.Vector2(4, 4) }, uPx: { value: 0.0012 } };
    // pass 1, the field: the cloud shape (broad, lobe detail) at every cell
    // centre, evaluated once per cell; pass 2 reads its neighbours from it
    this.fieldRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    const SKY_CELL = /* glsl */`
        uniform vec2 uCell, uGrid; uniform vec3 uSunD, uMoonD; uniform float uSunK, uMoonK; varying vec2 vUv;
        vec3 cellDir(vec2 g) {
          float e = -0.05 + g.y * uCell.y;
          float az = -(g.x - uGrid.x * 0.5) * uCell.x / max(cos(e), 0.05);
          return vec3(cos(az) * cos(e), sin(e), -sin(az) * cos(e));   // az: plan, CCW from east
        }
        // clear sky round the low sun (it sits in a gap, as at golden hour) and a little round the moon
        float gapAt(vec3 d) {
          float s = acos(clamp(dot(d, normalize(uSunD)), -1.0, 1.0)), m = acos(clamp(dot(d, normalize(uMoonD)), -1.0, 1.0));
          return (smoothstep(0.1, 0.045, s) * 0.8 + smoothstep(0.26, 0.08, s) * 0.15) * uSunK + smoothstep(0.075, 0.045, m) * uMoonK * 0.5;
        }`;
    const cellUniforms = { ...this.cellU, uSunD: { value: this.sunDir }, uMoonD: { value: this.moonDir }, uSunK: this.look.uSun, uMoonK: this.look.uMoon };
    const quadVS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    this.fieldQuad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { ...cellUniforms, uTime: GU.uTime, uCover: this.look.cover, uForms: this.look.forms, uForm: { value: FORMS.map(([x, y, r]) => new THREE.Vector3(x, y, r)) }, uFormGrp: { value: FORM_GRP } },
      defines: { OCT: mobile ? 4 : 5, NFORM: FORMS.length, NGRP: FORM_GRP.length },
      vertexShader: quadVS,
      fragmentShader: CLOUD_GLSL + SKY_CELL + /* glsl */`
        void main() {
          vec3 d = cellDir(floor(vUv * uGrid) + 0.5);
          vec2 c = cloudParts(d, OCT);
          gl_FragColor = vec4(c.x - gapAt(d), c.y, 0.0, 0.0);
        }`,
      depthTest: false, depthWrite: false,
    }));
    // pass 2, the cell map: per glyph cell (odd rows half a cell over) its distance
    // into the cloud, light, outline direction and the side facing the light
    this.cloudQuad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { ...cellUniforms, tField: { value: this.fieldRT.texture } },
      vertexShader: quadVS,
      fragmentShader: LAYER_GLSL + SKY_CELL + /* glsl */`
        uniform sampler2D tField;
        vec2 F(vec2 g) { return texture2D(tField, g / uGrid).xy; }
        float dens(vec2 g) { vec2 c = F(g); return min(c.x + c.y, c.x + 0.05); }
        float broadAt(vec2 g) { return F(g).x; }
        vec2 gridOf(vec3 d) { float e = asin(clamp(d.y, -1.0, 1.0)); return vec2(-atan(-d.z, d.x) * cos(e) / uCell.x + uGrid.x * 0.5, (e + 0.05) / uCell.y); }
        float broadDir(vec3 d) { return max(0.0, broadAt(gridOf(d))); }
        void main() {
          vec2 g = floor(vUv * uGrid) + 0.5;
          g.x += 0.5 * mod(floor(g.y), 2.0);   // (odd rows sit half a cell over: the glyphs pack like bricks, not a grid)
          float e = -0.05 + g.y * uCell.y;
          float az = -(g.x - uGrid.x * 0.5) * uCell.x / max(cos(e), 0.05);
          if (abs(az) > 3.1416 || e > 1.25) { gl_FragColor = vec4(-9.0, 0.0, 0.0, 0.0); return; }
          vec3 d = cellDir(g);
          vec2 c0 = F(g);
          float D = min(c0.x + c0.y, c0.x + 0.05);
          // the edge direction on screen: density one cell right and one cell up
          vec2 gr = vec2(dens(g + vec2(1.0, 0.0)) - D, dens(g + vec2(0.0, 1.0)) - D);
          // drop small clumps and wisps: a lone blob's broad shape barely tops the threshold
          // anywhere within three cells; a thin wisp has few of those cells inside it
          float pk = c0.x, n = 0.0;
          for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854, b = broadAt(g + vec2(cos(a), sin(a)) * 3.2); pk = max(pk, b); n += step(0.0, b); }
          D = mix(D, min(D, -0.02), max(smoothstep(0.08, 0.035, pk), smoothstep(2.6, 1.6, n) * smoothstep(0.2, 0.12, pk)));
          // (as a distance in cells: the rim band and the outline keep their width whatever the gradient)
          float dist = clamp(D / max(length(gr), 0.004), -6.0, 40.0);
          float ang = atan(-gr.y, -gr.x * 1.2);   // the outward normal, in round (not cell) units
          // the side the light falls on, from the cloud's broad shape (no lobes), two cells either way
          vec2 gs = vec2(broadAt(g + vec2(2.0, 0.0)) - broadAt(g - vec2(2.0, 0.0)), broadAt(g + vec2(0.0, 2.0)) - broadAt(g - vec2(0.0, 2.0)));
          // light: march three steps toward the sun (or the moon) across the layer
          vec3 L3 = normalize(mix(uMoonD, uSunD, uSunK));
          vec2 p = layer(d), lp = layer(vec3(L3.x, max(L3.y, 0.02), L3.z));
          vec2 L = normalize(lp - p + 1e-4);
          float o = broadDir(unlayer(p + L * 0.5)) + broadDir(unlayer(p + L * 1.3)) * 0.8 + broadDir(unlayer(p + L * 2.8)) * 0.6 + max(0.0, D) * 0.4;
          float lit = exp(-o * 0.7);
          // the side facing the light gets the rim (gs points into the cloud)
          float azB = atan(-L3.z, L3.x), elB = asin(clamp(L3.y, -1.0, 1.0));
          float dAz = mod(azB - az + 3.1416, 6.2832) - 3.1416;
          vec2 Lg = normalize(vec2(-dAz * cos(e), elB - e) + 1e-5);
          float face = clamp(dot(-normalize(gs * 0.7 + normalize(gr + 1e-5) * length(gs) * 0.3 + 1e-6), Lg) * 0.5 + 0.5, 0.0, 1.0);
          gl_FragColor = vec4(dist, lit, ang, face);
        }`,
      depthTest: false, depthWrite: false,
    }));
    this.cloudAge = 1e9;

    this.uni = {
      uTop: { value: new THREE.Color() }, uMid: this.look.mid, uHor: { value: new THREE.Color() }, uFogC: { value: new THREE.Color() }, uGlow: this.look.glow,
      uMoon: { value: this.moonDir }, uSun: { value: this.sunDir }, uDawn: { value: 0 }, uSunK: this.look.uSun, uMoonK: this.look.uMoon,
      uStars: this.look.stars, uCLit: this.look.cLit, uCShade: this.look.cShade, uCK: this.look.cK, uCFill: this.look.cFill, uBurn: this.look.burn,
      tCloud: { value: this.cloudRT.texture }, ...this.cellU,
      uMoonG: { value: [gIndex('.'), gIndex(':'), gIndex('c'), gIndex('s'), gIndex('o'), gIndex('8'), gIndex('#'), gIndex('@')] },
      // inside the clouds, small to big; the bold glyphs of the lit rim
      uFill: { value: [...".:*~cs()o08@"].map(gIndex) },
      uBold: { value: [..."08o@()cs69Oe"].map(gIndex) },
    };
    const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), rawMaterial({
      uniforms: this.uni, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: /* glsl */`varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */`
        uniform vec3 uTop, uMid, uHor, uFogC, uGlow, uMoon, uSun, uCLit, uCShade; uniform float uDawn, uSunK, uMoonK, uStars, uCK, uCFill, uBurn;
        uniform float uMoonG[8]; uniform float uFill[12]; uniform float uBold[12];
        // a glyph scaled by sc and nudged by up to a third of a cell, kept inside its own cell (r: two hashes)
        float cellGlyph(float gi, vec2 f, vec2 gC, float sc, vec2 r) {
          vec2 lim = max(vec2(0.0), 0.5 - vec2(0.27, 0.34) * sc);
          vec2 fg = (vec2(f.x, 1.0 - f.y) - 0.5 - clamp((r - 0.5) * 0.7, -lim, lim)) / sc + 0.5;
          return glyphG(gi, fg, gC / sc) * step(0.0, fg.x) * step(fg.x, 1.0) * step(0.0, fg.y) * step(fg.y, 1.0);
        }
        uniform sampler2D tCloud; uniform vec2 uCell, uGrid; uniform float uPx;
        varying vec3 vD;
        // a moon mare: a soft blob in disc units
        float mare(vec2 p, vec2 c, vec2 r) { vec2 q = (p - c) / r; return 1.0 - smoothstep(0.55, 1.0, dot(q, q)); }
        void main() {
          RM_MASK_CLEAR
          vec3 d = normalize(vD);
          float el = d.y;
          // gradient: horizon, a mid band, the zenith; fog colour below the horizon
          vec3 col = mix(uHor, uMid, smoothstep(0.0, 0.32, el));
          col = mix(col, uTop, smoothstep(0.25, 0.95, el));
          vec3 dh = normalize(vec3(d.x, 0.0, d.z));
          // the glow round the sun (or the moon) low over the ridge
          vec3 bd = normalize(mix(uMoon, uSun, uSunK));
          float side = max(0.0, dot(dh, normalize(vec3(bd.x, 0.0, bd.z))));
          float lowB = smoothstep(0.5, -0.1, bd.y);
          col += uGlow * (pow(side, 3.0) * exp(-max(el, 0.0) * 5.0) * (0.12 + 0.22 * uSunK) * lowB + pow(side, 24.0) * exp(-max(el - bd.y, 0.0) * 9.0) * 0.25 * lowB);
          col = mix(uFogC, col, smoothstep(-0.03, 0.06, el));
          float az = atan(-d.z, d.x), e = asin(clamp(el, -1.0, 1.0));
          // stars: round dots a pixel or two across, about one per 12 square
          // degrees, a few bright enough to bloom
          if (uStars > 0.01) {
            vec2 sg = vec2(-az * cos(e), e) / 0.055;
            vec2 sc = floor(sg);
            float h = rmHash(sc + 1.7), h2 = rmHash(sc + 8.1);
            vec2 sp = sc + 0.2 + 0.6 * vec2(rmHash(sc + 3.3), rmHash(sc + 5.9));
            float r = length(sg - sp) * 0.055 / uPx;           // device pixels from the star
            float rad = 0.8 + 1.5 * h2 * h2;
            float tw = 0.75 + 0.25 * sin(uTime * (1.0 + h2 * 3.0) + h * 40.0);
            float dot1 = (1.0 - smoothstep(rad - 0.6, rad + 0.6, r)) + exp(-r / rad * 1.6) * 0.25;
            col += vec3(0.84, 0.88, 1.0) * step(0.18, h) * dot1 * (0.55 + 0.95 * h2) * tw * smoothstep(0.03, 0.12, el) * uStars;
          }
          // the moon: a disc of letters, dense on the bright highlands and thin
          // on the dark maria, with a fine halo of rays
          vec3 md = normalize(uMoon);
          float ang = acos(clamp(dot(d, md), -1.0, 1.0));
          const float MR = 0.04;
          if (uMoonK > 0.01 && md.y > -0.1 && ang < MR * 3.2) {
            vec3 mu = normalize(cross(md, vec3(0.0, 1.0, 0.0))), mv = cross(mu, md);   // right, up
            vec2 mp = vec2(dot(d, mu), dot(d, mv)) / MR;
            float r = length(mp);
            if (r < 1.04) {
              vec2 mg = mp * vec2(8.0, 6.0) + 20.0;
              vec2 mc = floor(mg), mf = fract(mg);
              vec2 cp = (mc - 20.0 + 0.5) / vec2(8.0, 6.0);
              float cr = length(cp);
              float m = max(max(max(mare(cp, vec2(-0.32, 0.36), vec2(0.3, 0.24)), mare(cp, vec2(0.2, 0.4), vec2(0.17, 0.15))),
                                max(mare(cp, vec2(0.36, 0.05), vec2(0.22, 0.18)), mare(cp, vec2(-0.55, -0.08), vec2(0.24, 0.4)))),
                            max(max(mare(cp, vec2(-0.15, -0.45), vec2(0.18, 0.13)), mare(cp, vec2(0.62, -0.12), vec2(0.12, 0.14))), mare(cp, vec2(0.74, 0.32), vec2(0.1, 0.09))));
              m *= 0.75 + 0.5 * rmNoise(mc * 0.7);
              float limb = 0.62 + 0.38 * sqrt(max(0.0, 1.0 - cr * cr));
              float lum = limb * (1.0 - 0.7 * clamp(m, 0.0, 1.0)) * (0.85 + 0.3 * rmNoise(mc * 1.7 + 4.0));
              lum *= 1.0 - 0.35 * step(0.86, rmHash(mc + 2.2));       // a few craters
              float disc = 1.0 - smoothstep(0.97, 1.03, r);
              col = mix(col, mix(vec3(0.16, 0.2, 0.34), vec3(0.62, 0.66, 0.78), lum * lum), disc * uMoonK * 0.85);
              float gi = uMoonG[int(clamp(lum * 8.5 - 0.5, 0.0, 7.0))];
              col += vec3(0.95, 0.97, 1.0) * glyphG(gi, vec2(mf.x, 1.0 - mf.y), mg) * step(cr, 1.0) * (0.25 + 1.0 * lum) * uMoonK;
            }
            // the halo: thin rays, dashed, of many lengths
            float a = atan(mp.y, mp.x) / 6.2832 * 96.0;
            float ri = floor(a + 0.5), hr = rmHash(vec2(ri, 3.7)), hr2 = rmHash(vec2(ri, 9.1));
            float wpx = abs(a - ri) / 96.0 * 6.2832 * r * MR / uPx;   // device pixels off the ray
            float len = 1.12 + 0.35 + 1.4 * hr * hr;
            float dash = step(0.3, rmHash(vec2(ri, floor(r * 9.0))));
            float ray = (1.0 - smoothstep(0.35, 1.1, wpx)) * smoothstep(1.06, 1.14, r) * (1.0 - smoothstep(1.12, len, r)) * dash * (0.3 + 0.7 * hr2);
            col += vec3(0.72, 0.82, 1.0) * ray * 0.6 * uMoonK;
            col += vec3(0.45, 0.55, 0.85) * (exp(-max(ang - MR, 0.0) * 40.0) * 0.16 + exp(-ang * 12.0) * 0.05) * uMoonK;
          }
          // the sun: a crisp round white disc with a tight warm halo; the ridge hides its lower half at sunset
          vec3 sd = normalize(uSun);
          float sa = acos(clamp(dot(d, sd), -1.0, 1.0));
          const float SR = 0.032;
          float sunVis = uSunK * smoothstep(-0.12, 0.02, sd.y);
          float disc = 1.0 - smoothstep(SR - uPx * 0.9, SR + uPx * 0.9, sa);
          col = mix(col, mix(vec3(1.0, 0.98, 0.93), uGlow, 0.12) * 1.05, disc * sunVis);
          col += uGlow * sunVis * (exp(-max(sa - SR, 0.0) * 55.0) * 0.3 + exp(-sa * 7.0) * 0.2);
          // the glyph clouds
          {
            float gy = (e + 0.05) / uCell.y, eRow = (floor(gy) + 0.5) * uCell.y - 0.05;   // (the row's own elevation: columns don't shear within a row)
            vec2 g = vec2(-az * cos(eRow) / uCell.x + uGrid.x * 0.5 - 0.5 * mod(floor(gy), 2.0), gy);
            vec2 gC = vec2(-az * cos(e) / uCell.x, gy);   // (continuous: for glyph mip gradients and line widths, no seams at cell or row edges)
            vec2 cid = floor(g), f = fract(g);
            vec4 c = texelFetch(tCloud, ivec2(clamp(cid, vec2(0.0), uGrid - 1.0)), 0);
            vec4 s = texture2D(tCloud, vec2(-az * cos(e) / uCell.x + uGrid.x * 0.5, gy) / uGrid);   // smooth, for the soft body
            float fade = smoothstep(0.0, 0.06, el);
            // close to the sun the clouds are held back, or they burn to white
            float nearSun = smoothstep(0.3, 0.05, sa) * sunVis;
            // forward scattering: thin cloud near the light glows
            float fw = pow(max(0.0, dot(d, bd)), 12.0) * smoothstep(-0.05, 0.1, bd.y);
            float body = smoothstep(-0.3, 2.5, s.x) * fade;
            vec3 rose = mix(uCShade * 3.0, uHor, 0.45);   // the middle tone: rose at dusk, pale blue by day
            vec3 bc = mix(mix(uCShade * 1.5 + uGlow * 0.04, rose, 0.3), mix(rose, uCLit * uCK, 0.45), clamp(s.y * s.w * 1.3, 0.0, 1.0) * (1.0 - nearSun));
            col = mix(col, bc, body * uCFill);
            col += uCLit * fw * smoothstep(-1.5, 0.0, s.x) * (1.0 - smoothstep(0.0, 1.5, s.x)) * 0.18 * fade * uSunK * (1.0 - nearSun);   // a silver lining next to the light
            // the burning rim: a continuous band of light just inside the outline on the side toward the light, under the glyphs
            float sideS = clamp(s.y * (0.2 + 0.8 * s.w) * 1.15, 0.0, 1.0);
            float band = smoothstep(-0.8, 0.3, s.x) * (1.0 - smoothstep(0.8, 1.6 + 4.0 * sideS, s.x));
            col += uCLit * uCK * band * sideS * sideS * (0.06 + 0.12 * uBurn) * fade * (1.0 - nearSun);
            if (c.x > -0.45 && fade > 0.0) {
              float h = rmHash(cid + 0.37), h2 = rmHash(cid + 9.1), h3 = fract(h * 7.31 + h2 * 3.17), h5 = fract(h2 * 11.37 + h * 5.3);
              vec2 hj = fract(vec2(h, h2) * vec2(17.13, 23.71) + h3);
              float lit = c.y, face = c.w, dc = c.x;
              // 0 in shade .. 1 on the side toward the light
              float sunSide = clamp(lit * (0.2 + 0.8 * face) * 1.15, 0.0, 1.0);
              // the rim: a band of bold glyphs inside the outline, thick toward the light
              float rimS = max(sunSide, (face - 0.35) * 1.3 * smoothstep(0.02, 0.2, lit));   // (the light-facing side burns a few cells deep, not only its first row)
              float rimW = 1.4 + 4.6 * smoothstep(0.05, 0.5, rimS);
              vec3 gold = uCLit * uCK;
              float ink = 0.0, tone = 0.0, br = 0.0;
              if (dc < 0.55) {
                // the outline: one arc per cell bulging out of the cloud, so
                // neighbouring cells chain into scallops
                float na = c.z + (h3 - 0.5) * 0.9; vec2 n = vec2(cos(na), sin(na));   // (turned a little at random: drawn by hand)
                vec2 P = vec2(f.x - 0.5, (f.y - 0.5) * 1.2);
                vec2 q = P + n * 0.22 - (vec2(h, h2) - 0.5) * 0.1;
                float R = 0.38 + 0.08 * h3;
                float w = 0.06 + 0.12 * sunSide;
                float aa = length(fwidth(gC)) * 0.7 + 1e-4;
                ink = (1.0 - smoothstep(w - aa, w + aa, abs(length(q) - R))) * smoothstep(0.1, 0.4, dot(normalize(q), n));
                tone = 0.15 + 0.85 * sunSide;
                br = 0.55 + 1.0 * sunSide;
              } else {
                float inRim = 1.0 - smoothstep(rimW - 0.5, rimW + 0.5, dc + (h5 - 0.5) * 1.5);
                float deep = smoothstep(rimW, rimW + 9.0, dc);
                float gi = -1.0, sc = 1.0;
                if (inRim > 0.5) {
                  // big bold glyphs of every kind, packed, burning on the lit side
                  float sr = clamp(rimS * 1.35 + 0.08, 0.0, 1.0);
                  if (h < 0.93) gi = uBold[int(h2 * 11.99)];
                  sc = 0.62 + 0.38 * h5;
                  tone = (0.2 + 0.8 * sr) * (0.85 + 0.15 * h3);
                  br = 0.6 + 1.1 * sr;
                } else {
                  // the inside: glyphs of mixed kind and size, a quarter of the cells empty (more deep in), brighter toward the light
                  float qv = clamp(lit * (0.3 + 0.45 * face) * (1.0 - 0.45 * deep) + 0.3 + (h3 - 0.5) * 0.35, 0.0, 1.0);
                  if (h < 0.68 + 0.14 * qv) gi = uFill[int(clamp(qv * 6.0 + h2 * 7.0 - 1.5, 0.0, 11.0))];
                  sc = 0.45 + 0.55 * h5 * (0.55 + 0.45 * qv);
                  tone = qv * 0.85;
                  br = 0.2 + 0.75 * qv;
                }
                if (gi >= 0.0) ink = cellGlyph(gi, f, gC, sc, hj);
              }
              if (ink > 0.0) {
                vec3 cc = tone < 0.32 ? mix(uCShade * 2.2 + uCLit * 0.08, rose, smoothstep(0.0, 0.32, tone)) : mix(rose, gold, smoothstep(0.32, 0.75, tone));
                cc += uCLit * fw * uCK * 0.35 * sunSide;
                cc *= 1.0 + uBurn * smoothstep(0.55, 1.0, tone) * (1.0 - nearSun);   // the lit rim burns past the bloom threshold
                cc *= 1.0 - 0.55 * nearSun;
                col += min(cc * br, vec3(2.6)) * ink * fade;
              }
            }
          }
          gl_FragColor = vec4(col * uLight, 1.0);
        }`,
    }));
    // centred on the camera, so the sun, the moon and the clouds sit where their directions say (no parallax)
    dome.onBeforeRender = (r, s, cam) => { dome.position.copy(cam.position); dome.updateMatrixWorld(); };
    dome.userData.raw = true; dome.frustumCulled = false; dome.renderOrder = -10;
    dome.name = 'sky';
    this.dome = dome;
    scene.add(dome);
    this.apply(0);
  }

  // the sky glyph cell size: `cellPx` device pixels wide (x1.6 tall) at a
  // reference field of view, so cells stay put as the lens zooms
  setCell(cellPx, heightPx, portrait) {
    const radPerPx = THREE.MathUtils.degToRad(portrait ? 60 : 45) / Math.max(1, heightPx);
    const cx = cellPx * radPerPx, cy = cellPx * 1.2 * radPerPx;   // (near the glyphs' own proportions)
    this.cellU.uCell.value.set(cx, cy); this.cellU.uPx.value = radPerPx;
    const nx = Math.ceil(2 * Math.PI / cx), ny = Math.ceil(1.32 / cy);
    this.cellU.uGrid.value.set(nx, ny);
    this.cloudRT.setSize(nx, ny); this.fieldRT.setSize(nx, ny);
    this.cloudAge = 1e9;
  }

  // refresh the cloud cell map (cheap: one texel per glyph cell), every few
  // frames while the clouds drift and every frame while the light moves
  render(renderer) {
    this.cloudAge++;
    if (this.cloudAge < (this.k < 1 ? 1 : 4)) return;
    this.cloudAge = 0;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.fieldRT);
    this.fieldQuad.render(renderer);
    renderer.setRenderTarget(this.cloudRT);
    this.cloudQuad.render(renderer);
    renderer.setRenderTarget(prev);
  }

  set(t, seconds = 6) {
    this.from = this.t; this.to = Math.max(0, Math.min(1, t)); this.k = 0; this.dur = Math.max(0.001, seconds);
  }

  apply(t) {
    let a = KEYS[0], b = KEYS[KEYS.length - 1];
    for (let i = 0; i + 1 < KEYS.length; i++) if (t >= KEYS[i].t && t <= KEYS[i + 1].t) { a = KEYS[i]; b = KEYS[i + 1]; break; }
    const u = b.t > a.t ? ease((t - a.t) / (b.t - a.t)) : 0;
    const L = (x, y) => x.clone().lerp(y, u), N = (x, y) => x + (y - x) * u;
    for (const k of COLS) this.look[k].value.copy(a[k]).lerp(b[k], u);
    for (const k of NUMS) this.look[k].value = N(a[k], b[k]);
    this.uni.uTop.value.copy(this.look.top.value); this.uni.uHor.value.copy(this.look.hor.value);
    const fogC = this.look.fog.value;
    this.uni.uFogC.value.copy(fogC);
    this.fog.color.copy(fogC); this.fog.density = this.look.fogD.value;
    GU.uFogColor.value.copy(fogC); GU.uFogDensity.value = this.fog.density;
    this.hemi.color.copy(L(a.amb[0], b.amb[0])); this.hemi.groundColor.copy(L(a.amb[1], b.amb[1]));
    this.hemi.intensity = N(a.amb[2], b.amb[2]);
    this.key.color.copy(L(a.key[0], b.key[0])); this.key.intensity = N(a.key[1], b.key[1]);
    this.look.uKeyCol.value.copy(this.key.color).multiplyScalar(this.key.intensity / 3);
    this.mist = this.look.mist.value;
    dirOf(N(a.sun[0], b.sun[0]), N(a.sun[1], b.sun[1]), this.sunDir);
    dirOf(N(a.moon[0], b.moon[0]), N(a.moon[1], b.moon[1]), this.moonDir);
    // which body lights the world: the sun while it's up, else the moon
    const sunK = THREE.MathUtils.smoothstep(this.sunDir.y, -0.06, 0.05);
    const moonK = THREE.MathUtils.smoothstep(this.moonDir.y, -0.08, 0.04) * (1 - sunK * 0.9);
    this.look.uSun.value = sunK; this.look.uMoon.value = moonK;
    this.uni.uDawn.value = sunK;
    this.night = this.look.night.value;
    GU.uNight.value = this.night;
    GU.uMoonDir.value.copy(this.moonDir);
    const lightDir = sunK > 0.5 ? this.sunDir : this.moonDir;
    this.keyDir.copy(lightDir).setY(Math.max(0.12, lightDir.y)).normalize();
    this.t = t;
  }

  update(dt, focus) {
    if (this.k < 1) {
      this.k = Math.min(1, this.k + dt / this.dur);
      this.apply(this.from + (this.to - this.from) * ease(this.k));
    }
    // the key light and its shadow box follow the reader
    if (focus) {
      this.key.target.position.copy(focus);
      this.key.position.copy(focus).addScaledVector(this.keyDir, 160);
      // a lower sun or moon still lights from at least 14 degrees up, so shadows stay short
      if (this.key.position.y - focus.y < 40) this.key.position.y = focus.y + 40;
      // snap the box to whole shadow texels across the light, so shadow edges
      // hold still while the reader walks instead of crawling
      const d = _ld.subVectors(this.key.position, focus).normalize();
      _lx.set(0, 1, 0).cross(d).normalize(); _ly.crossVectors(d, _lx);
      const t = this.shadowTexel, a = focus.dot(_lx), b = focus.dot(_ly);
      _ls.copy(_lx).multiplyScalar(Math.round(a / t) * t - a).addScaledVector(_ly, Math.round(b / t) * t - b);
      this.key.position.add(_ls); this.key.target.position.add(_ls);
    }
  }
}

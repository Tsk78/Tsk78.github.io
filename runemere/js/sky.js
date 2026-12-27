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
// the sky (so turning the camera never moves or pops them). The cloud field
// is evaluated once per cell into a small map (cloudRT, about 600 x 130
// texels) by render(), not per pixel; the dome reads a cell's density,
// sunlit share and edge direction from it and draws: curl glyphs ( ) c o ~
// along the edges, a sparse glyph fill inside, gold on the sun side and
// violet in shade, over a soft body of colour.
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
    amb: [C(0x9a78c8), C(0x4a2c1c), 1.55], key: [C(0xffb46a), 3.2], cLit: C('duskGold'), cK: 1.9, cShade: C('duskShade'), cFill: 0.38, cover: 0.26,
    stars: 0, night: 0.1, sun: [52, 13], moon: [30, -14],
    grass: C(0x3d6a2a), tip: C(0xf0c060), bl: C('sakura'), bs: C('sakuraDeep'), hedge: C('hedge'), gG: C(0x5a7a2a), gP: C(0x8a5a3e), rN: C(0x4a2c62), rF: C(0x84587e) },
  { t: 0.16, top: C(0x170c3c), mid: C(0x452470), hor: C(0xd8707a), glow: C(0xff9a5a), fog: C(0x4a3466), fogD: 0.0018, mist: 0.4,
    amb: [C(0x7a60b0), C(0x2a1a18), 1.45], key: [C(0xff9a6a), 2.2], cLit: C(0xffa860), cK: 1.7, cShade: C(0x2c2058), cFill: 0.18, cover: 0.26,
    stars: 0.2, night: 0.45, sun: [50, 5], moon: [34, -2],
    grass: C(0x345a2c), tip: C(0xd89060), bl: C(0xe878c0), bs: C(0x6a2070), hedge: C(0xb83a22), gG: C(0x5a6a3a), gP: C(0x9a7a6a), rN: C(0x40285a), rF: C(0x7a5288) },
  { t: 0.34, top: C(0x030820), mid: C('nightSky'), hor: C(0x1c3070), glow: C(0x9ab4ff), fog: C(0x121c3a), fogD: 0.0020, mist: 0.6,
    amb: [C(0x4a64b8), C(0x0a1820), 1.5], key: [C(0xb8ccff), 2.5], cLit: C(0xc8d8ff), cK: 1.15, cShade: C(0x101a3c), cFill: 0.1, cover: 0.3,
    stars: 1, night: 1, sun: [48, -20], moon: [42, 15],
    grass: C(0x1a4a48), tip: C(0x6ae0c8), bl: C(0xa090ff), bs: C(0x3a2a9a), hedge: C(0x6a2a3a), gG: C(0x2a4a4a), gP: C(0x4a5a6a), rN: C(0x141c38), rF: C(0x2a3460) },
  { t: 0.62, top: C(0x030820), mid: C('nightSky'), hor: C(0x1a2c66), glow: C(0x9ab4ff), fog: C(0x121c3a), fogD: 0.0020, mist: 0.6,
    amb: [C(0x4a64b8), C(0x0a1820), 1.5], key: [C(0xc0d0ff), 2.6], cLit: C(0xc8d8ff), cK: 1.15, cShade: C(0x101a3c), cFill: 0.1, cover: 0.3,
    stars: 1, night: 1, sun: [60, -30], moon: [55, 24],
    grass: C(0x1a4a48), tip: C(0x6ae0c8), bl: C(0xa090ff), bs: C(0x3a2a9a), hedge: C(0x6a2a3a), gG: C(0x2a4a4a), gP: C(0x4a5a6a), rN: C(0x141c38), rF: C(0x2a3460) },
  { t: 0.82, top: C(0x0c1036), mid: C(0x2a2a66), hor: C(0x9a6a9a), glow: C(0xffa888), fog: C(0x2e2a4a), fogD: 0.0026, mist: 1.0,
    amb: [C(0x6a6aa8), C(0x1a1418), 1.45], key: [C(0xb0b8e8), 1.9], cLit: C(0xf0c8d8), cK: 1.3, cShade: C(0x22224a), cFill: 0.16, cover: 0.28,
    stars: 0.4, night: 0.7, sun: [70, -6], moon: [70, 10],
    grass: C(0x2a4a44), tip: C(0xa0a8c0), bl: C(0xd08ad8), bs: C(0x50307a), hedge: C(0x8a3a3a), gG: C(0x4a5a4a), gP: C(0x7a6a7a), rN: C(0x302c50), rF: C(0x6a5a80) },
  { t: 1.0, top: C(0x1f56c8), mid: C('dayBlue'), hor: C(0xb4d2f2), glow: C(0xfff2d8), fog: C(0x9ab4d8), fogD: 0.0011, mist: 0.15,
    amb: [C(0xb0ccff), C(0x5a6a2a), 1.4], key: [C(0xfff0d6), 2.7], cLit: C(0xffffff), cK: 1.5, cShade: C(0x9cb0d4), cFill: 0.55, cover: 0.34,
    stars: 0, night: 0, sun: [140, 52], moon: [90, -20],
    grass: C(0x4a9a2a), tip: C(0xc8f070), bl: C(0xff9ad0), bs: C(0xc04a98), hedge: C(0xf06a1e), gG: C(0x5a9a30), gP: C(0xa89878), rN: C(0x4a6a86), rF: C(0x8aa4c4) },
];
const COLS = ['top', 'mid', 'hor', 'glow', 'fog', 'cLit', 'cShade', 'grass', 'tip', 'bl', 'bs', 'hedge', 'gG', 'gP', 'rN', 'rF'];
const NUMS = ['fogD', 'mist', 'cK', 'cFill', 'stars', 'night', 'cover'];
const ease = (x) => x * x * (3 - 2 * x);
// named times for ?time= (main.js)
export const TIMES = { dusk: 0, golden: 0, sunset: 0.16, night: 0.48, moon: 0.48, predawn: 0.82, dawn: 0.9, day: 1, noon: 1 };
const dirOf = (az, el, out) => {
  const a = THREE.MathUtils.degToRad(az), e = THREE.MathUtils.degToRad(el);
  return out.set(Math.cos(a) * Math.cos(e), Math.sin(e), -Math.sin(a) * Math.cos(e)).normalize();
};

// the cloud field, shared by the cell map
const CLOUD_GLSL = /* glsl */`
  float ch(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float cn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(ch(i), ch(i + vec2(1, 0)), f.x), mix(ch(i + vec2(0, 1)), ch(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p, int oct) { float s = 0.0, a = 0.5, t = 0.0; for (int i = 0; i < 5; i++) { if (i >= oct) break; s += a * cn(p); t += a; p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1; a *= 0.5; } return s / t; }
  uniform float uTime, uCover;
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
  // sky direction -> the cloud plane: distance from the zenith in proportion to
  // the zenith angle (no seam, and clouds keep their size from the horizon up)
  // (turned so the arrival's view toward the low sun gets a lone tower with sky round it)
  const mat2 TURN = mat2(0.342, -0.940, 0.940, 0.342);
  vec2 layer(vec3 d) { float z = acos(clamp(d.y, -1.0, 1.0)); return TURN * normalize(d.xz + 1e-5) * z * 7.5; }
  // > 0 inside a cloud. Big billowing masses (low octaves, domain-warped),
  // cauliflower detail on top, thinned overhead so the towers stand in the
  // middle of the sky, not as a lid
  float cloudD(vec2 p, int oct) {
    vec2 q = p + vec2(uTime * 0.004, uTime * 0.0015);
    vec2 w = vec2(cn(q * 0.3 + 3.7), cn(q * 0.3 - 8.3)) - 0.5;
    float s = fbm(q * 0.24 + w * 1.0, 2);
    float det = oct > 3 ? lobes(q * 0.9 + w * 0.5) * 0.7 + lobes(q * 2.2 + 5.0) * 0.3 : 0.5;
    float r = length(p);
    return (s - 0.5) * 2.0 + (det - 0.45) * 0.75 - uCover - smoothstep(8.3, 3.7, r) * 0.45;
  }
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
    const S = mobile ? 1024 : 2048;
    this.key.shadow.mapSize.set(S, S);
    const sc = this.key.shadow.camera; sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 400;
    this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.04;
    scene.add(this.key, this.key.target);

    // shared colour uniforms for the rest of the world (grass, ground, ranges, groves)
    this.look = {};
    for (const k of COLS) this.look[k] = { value: new THREE.Color() };
    for (const k of NUMS) this.look[k] = { value: 0 };
    this.look.uKeyDir = { value: this.keyDir }; this.look.uKeyCol = { value: new THREE.Color() };
    this.look.uSunDir = { value: this.sunDir }; this.look.uMoonDir = { value: this.moonDir };
    this.look.uSun = { value: 0 }; this.look.uMoon = { value: 0 };

    // the cloud cell map: one texel per sky glyph cell
    this.cloudRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.cellU = { uCell: { value: new THREE.Vector2(0.0105, 0.0165) }, uGrid: { value: new THREE.Vector2(4, 4) } };
    this.cloudQuad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { ...this.cellU, uTime: GU.uTime, uCover: this.look.cover, uSunD: { value: this.sunDir }, uMoonD: { value: this.moonDir }, uSunK: this.look.uSun },
      defines: { OCT: mobile ? 4 : 5 },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: CLOUD_GLSL + /* glsl */`
        uniform vec2 uCell, uGrid; uniform vec3 uSunD, uMoonD; uniform float uSunK; varying vec2 vUv;
        vec3 cellDir(vec2 g) {
          float e = -0.05 + g.y * uCell.y;
          float az = (g.x - uGrid.x * 0.5) * uCell.x / max(cos(e), 0.05);
          return vec3(cos(az) * cos(e), sin(e), -sin(az) * cos(e));   // az: plan, CCW from east
        }
        void main() {
          vec2 g = floor(vUv * uGrid) + 0.5;
          float e = -0.05 + g.y * uCell.y;
          float az = (g.x - uGrid.x * 0.5) * uCell.x / max(cos(e), 0.05);
          if (abs(az) > 3.1416 || e > 1.25) { gl_FragColor = vec4(-1.0, 0.0, 0.0, 0.0); return; }
          vec3 d = cellDir(g);
          vec2 p = layer(d);
          // a clear gap round the low sun (it sits in it, as at golden hour)
          float gap = smoothstep(0.32, 0.08, acos(clamp(dot(d, normalize(uSunD)), -1.0, 1.0))) * uSunK * 0.35;
          float D = cloudD(p, OCT) - gap;
          // the edge direction on screen: density one cell right and one cell up
          float Dx = cloudD(layer(cellDir(g + vec2(1.0, 0.0))), OCT) - gap, Dy = cloudD(layer(cellDir(g + vec2(0.0, 1.0))), OCT) - gap;
          vec2 gr = vec2(Dx - D, Dy - D);
          float ang = atan(gr.y, gr.x);
          // the side the light falls on, from the cloud's broad shape (no lobes), two cells either way
          vec2 gs = vec2(cloudD(layer(cellDir(g + vec2(2.0, 0.0))), 3) - cloudD(layer(cellDir(g - vec2(2.0, 0.0))), 3),
                         cloudD(layer(cellDir(g + vec2(0.0, 2.0))), 3) - cloudD(layer(cellDir(g - vec2(0.0, 2.0))), 3));
          // light: march two steps toward the sun (or the moon) across the layer
          vec3 L3 = normalize(mix(uMoonD, uSunD, uSunK));
          vec2 lp = layer(vec3(L3.x, max(L3.y, 0.02), L3.z));
          vec2 L = normalize(lp - p + 1e-4);
          // (three steps out to ~20 degrees: the side toward the light is lit broadly, not just its rim)
          float o = max(0.0, cloudD(p + L * 0.5, 3)) * 1.0 + max(0.0, cloudD(p + L * 1.3, 3)) * 0.8 + max(0.0, cloudD(p + L * 2.8, 3)) * 0.6 + max(0.0, D) * 0.4;
          float lit = exp(-o * 1.0);
          // the side facing the light gets the rim (the gradient points into the cloud)
          // (in the cell grid: x along azimuth, y up)
          float azB = atan(-L3.z, L3.x), elB = asin(clamp(L3.y, -1.0, 1.0));
          float dAz = mod(azB - az + 3.1416, 6.2832) - 3.1416;
          vec2 Lg = normalize(vec2(dAz * cos(e), elB - e) + 1e-5);
          float face = clamp(dot(-normalize(gs * 0.7 + normalize(gr + 1e-5) * length(gs) * 0.3 + 1e-5), Lg) * 0.5 + 0.5, 0.0, 1.0);
          gl_FragColor = vec4(D, lit, ang, face);
        }`,
      depthTest: false, depthWrite: false,
    }));
    this.cloudAge = 1e9;

    this.uni = {
      uTop: { value: new THREE.Color() }, uMid: this.look.mid, uHor: { value: new THREE.Color() }, uFogC: { value: new THREE.Color() }, uGlow: this.look.glow,
      uMoon: { value: this.moonDir }, uSun: { value: this.sunDir }, uDawn: { value: 0 }, uSunK: this.look.uSun, uMoonK: this.look.uMoon,
      uStars: this.look.stars, uCLit: this.look.cLit, uCShade: this.look.cShade, uCK: this.look.cK, uCFill: this.look.cFill,
      tCloud: { value: this.cloudRT.texture }, ...this.cellU,
      uStarG: { value: [gIndex('.'), gIndex('·'), gIndex('*'), gIndex('+')] },
      uMoonG: { value: [gIndex('.'), gIndex(':'), gIndex('c'), gIndex('s'), gIndex('o'), gIndex('8'), gIndex('#'), gIndex('@')] },
      uCurl: { value: [gIndex(')'), gIndex('c'), gIndex('~'), gIndex('?'), gIndex('('), gIndex('o'), gIndex('~'), gIndex('e')] },
      uFill: { value: [gIndex('.'), gIndex(':'), gIndex('~'), gIndex('s'), gIndex('c'), gIndex('o'), gIndex('c'), gIndex('@'), gIndex('e')] },
      uRay: { value: [gIndex('-'), gIndex('╱'), gIndex('│'), gIndex('╲')] },
    };
    const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), rawMaterial({
      uniforms: this.uni, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: /* glsl */`varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */`
        uniform vec3 uTop, uMid, uHor, uFogC, uGlow, uMoon, uSun, uCLit, uCShade; uniform float uDawn, uSunK, uMoonK, uStars, uCK, uCFill;
        uniform float uStarG[4]; uniform float uMoonG[8]; uniform float uCurl[8]; uniform float uFill[9]; uniform float uRay[4];
        uniform sampler2D tCloud; uniform vec2 uCell, uGrid;
        varying vec3 vD;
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
          // stars: one glyph per cell on an az/el grid
          {
            vec2 g = vec2(az / 0.0105 * cos(e), e / 0.0165);
            vec2 cid = floor(g), f = fract(g);
            float h = rmHash(cid), h2 = rmHash(cid + 7.3);
            float star = step(0.955, h) * smoothstep(0.03, 0.2, el) * uStars;
            float tw = 0.6 + 0.4 * sin(uTime * (1.0 + h2 * 3.0) + h2 * 40.0);
            float sg = uStarG[h2 < 0.5 ? 0 : h2 < 0.8 ? 1 : h2 < 0.95 ? 2 : 3];
            col += vec3(0.82, 0.85, 1.0) * star * tw * (0.35 + 0.65 * h2) * glyphG(sg, vec2(f.x, 1.0 - f.y), g) * 1.1;
          }
          // the moon: a big disc of letters with a ring of rays
          vec3 md = normalize(uMoon);
          float ang = acos(clamp(dot(d, md), -1.0, 1.0));
          const float MR = 0.062;
          if (uMoonK > 0.01 && md.y > -0.08) {
            vec3 mu = normalize(cross(vec3(0.0, 1.0, 0.0), md)), mv = cross(md, mu);
            vec2 mp = vec2(dot(d, mu), dot(d, mv)) / MR;
            if (ang < MR * 1.05) {
              vec2 mg = mp * vec2(10.0, 6.5) + 20.0;
              vec2 mc = floor(mg), mf = fract(mg);
              float r = length((mc - 20.0 + 0.5) / vec2(10.0, 6.5));
              float lit = (1.0 - smoothstep(0.88, 1.0, r)) * (0.6 + 0.4 * sqrt(max(0.0, 1.0 - r * r)));
              float mare = smoothstep(0.55, 0.75, rmNoise(mc * 0.32 + 3.0));
              lit *= 0.85 - 0.45 * mare + 0.25 * rmNoise(mc * 1.3);
              float gi = uMoonG[int(clamp(lit * 8.0, 0.0, 7.0))];
              col = mix(col, vec3(0.3, 0.36, 0.55) * 0.5, (1.0 - smoothstep(0.9, 1.02, length(mp))) * uMoonK);
              col += vec3(0.92, 0.94, 1.0) * glyphG(gi, vec2(mf.x, 1.0 - mf.y), mg) * step(0.08, lit) * (0.35 + 1.1 * lit) * uMoonK;
            } else if (ang < MR * 2.6) {
              // rays: radial strokes, sparse, fading out
              vec2 rg = vec2(az / 0.0105 * cos(e), e / 0.0165);
              vec2 rc = floor(rg), rf = fract(rg);
              vec2 cd = vec2(dot(d, mu), dot(d, mv));
              float a = atan(cd.y, cd.x);
              float k = mod(floor((a + 3.1416 / 8.0) / (3.1416 / 4.0)), 4.0);
              float on = step(0.5, rmHash(rc + 3.1)) * smoothstep(MR * 2.6, MR * 1.1, ang);
              col += vec3(0.7, 0.8, 1.0) * on * glyphG(uRay[int(k)], vec2(rf.x, 1.0 - rf.y), rg) * 0.5 * uMoonK;
            }
            col += vec3(0.45, 0.55, 0.85) * exp(-ang * 8.0) * 0.12 * uMoonK;
          }
          // the sun: a hot disc with a wide glow (it blooms)
          vec3 sd = normalize(uSun);
          float sa = acos(clamp(dot(d, sd), -1.0, 1.0));
          col += uGlow * uSunK * (smoothstep(0.034, 0.03, sa) * 4.0 + exp(-sa * 10.0) * 0.3 + exp(-sa * 30.0) * 0.7) * smoothstep(-0.12, 0.02, sd.y);
          // the glyph clouds
          {
            float gy = (e + 0.05) / uCell.y, eRow = (floor(gy) + 0.5) * uCell.y - 0.05;   // (the row's own elevation: columns don't shear within a row)
            vec2 g = vec2(az * cos(eRow) / uCell.x + uGrid.x * 0.5, gy);
            vec2 cid = floor(g), f = fract(g);
            vec4 c = texelFetch(tCloud, ivec2(clamp(cid, vec2(0.0), uGrid - 1.0)), 0);
            vec4 s = texture2D(tCloud, g / uGrid);           // smooth, for the soft body
            float fade = smoothstep(0.0, 0.06, el);
            // forward scattering: thin cloud near the light glows
            float fw = pow(max(0.0, dot(d, bd)), 12.0) * smoothstep(-0.05, 0.1, bd.y);
            float body = smoothstep(0.0, 0.22, s.x) * fade;
            vec3 bc = mix(uCShade * 1.5 + uGlow * 0.04, uCShade * 1.2 + uCLit * 0.4, s.y);
            col = mix(col, bc, body * uCFill);
            col += uCLit * fw * smoothstep(-0.05, 0.0, s.x) * (1.0 - smoothstep(0.0, 0.1, s.x)) * 0.18 * fade * uSunK;   // a silver lining next to the light
            if (c.x > 0.0 && fade > 0.0) {
              float h = rmHash(cid + 0.37), h2 = rmHash(cid + 9.1);
              float lit = c.y, face = c.w;
              // the rim: a band a few cells deep inside the outline, dense and
              // bright where it faces the light; the rest of the cloud sparse and dim
              float edge = 1.0 - smoothstep(0.06, 0.2, c.x);
              // each lobe lit on the side toward the light, dimmer deep in the cloud's own shadow
              float rimLit = clamp(lit * lit * (0.45 + 0.7 * face) + 0.3 * face * face * lit * edge, 0.0, 1.0);
              float gi, br;
              vec3 cc;
              if (c.x < 0.05) {
                // the outline itself: curls turned to face out of the cloud
                float k = mod(floor((c.z + 3.1416) / (6.2832 / 8.0) + 0.5), 8.0);
                gi = uCurl[int(k)];
                if (h2 > 0.75) gi = uFill[h2 > 0.88 ? 5 : 4];
                rimLit = lit * (0.2 + 0.8 * face);   // (the outline burns only on the side toward the light)
                br = 0.45 + 0.9 * rimLit;
              } else {
                float dens = 0.42 + 0.55 * smoothstep(0.1, 0.6, rimLit);
                br = h > dens ? 0.0 : mix(0.22, 1.0, rimLit);
                // big round glyphs where it's lit, small marks in the shade
                float tier = rimLit * 0.75 + h2 * 0.35;
                gi = uFill[int(clamp(tier * 8.99, 0.0, 8.0))];
              }
              vec3 rose = mix(uCShade * 3.0, uHor, 0.45);   // the middle tone: rose at dusk, pale blue by day
              cc = rimLit < 0.28 ? mix(uCShade * 2.2 + uCLit * 0.06, rose, smoothstep(0.05, 0.28, rimLit)) : mix(rose, uCLit * uCK, smoothstep(0.28, 0.6, rimLit));
              cc += uCLit * fw * uCK * 0.4 * edge * rimLit;
              cc *= 1.0 + 1.6 * edge * rimLit * rimLit * uSunK;   // the sunlit rim burns past the bloom threshold
              col += cc * br * glyphG(gi, vec2(f.x, 1.0 - f.y) * 0.94 + 0.03, g) * fade;
            }
          }
          gl_FragColor = vec4(col * uLight, 1.0);
        }`,
    }));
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
    this.cellU.uCell.value.set(cx, cy);
    const nx = Math.ceil(2 * Math.PI / cx), ny = Math.ceil(1.32 / cy);
    this.cellU.uGrid.value.set(nx, ny);
    this.cloudRT.setSize(nx, ny);
    this.cloudAge = 1e9;
  }

  // refresh the cloud cell map (cheap: one texel per glyph cell), every few
  // frames while the clouds drift and every frame while the light moves
  render(renderer) {
    this.cloudAge++;
    if (this.cloudAge < (this.k < 1 ? 1 : 4)) return;
    this.cloudAge = 0;
    const prev = renderer.getRenderTarget();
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
    }
  }
}

// Runemere's own glyph atlas, for shaders that draw their glyphs themselves
// (water, grass, sky, particles). Digits and marks come from the monospace
// font; Elder Futhark runes are drawn as strokes, so they never depend on a
// font that has the Runic block. 8 columns x 8 rows of 64 px cells.
import * as THREE from 'three';
import { rawUniforms } from '../../js/ascii.js';

const RUNES = {
  'ᚠ': [[[0.38, 0.1], [0.38, 0.92]], [[0.38, 0.36], [0.72, 0.14]], [[0.38, 0.58], [0.72, 0.36]]],
  'ᚢ': [[[0.32, 0.92], [0.32, 0.1], [0.7, 0.36], [0.7, 0.92]]],
  'ᚦ': [[[0.36, 0.1], [0.36, 0.92]], [[0.36, 0.3], [0.68, 0.51], [0.36, 0.72]]],
  'ᚨ': [[[0.36, 0.1], [0.36, 0.92]], [[0.36, 0.14], [0.7, 0.36]], [[0.36, 0.4], [0.7, 0.62]]],
  'ᚱ': [[[0.34, 0.1], [0.34, 0.92]], [[0.34, 0.1], [0.66, 0.3], [0.34, 0.5], [0.68, 0.92]]],
  'ᚲ': [[[0.66, 0.2], [0.36, 0.5], [0.66, 0.8]]],
  'ᚷ': [[[0.26, 0.14], [0.74, 0.88]], [[0.74, 0.14], [0.26, 0.88]]],
  'ᚹ': [[[0.36, 0.1], [0.36, 0.92]], [[0.36, 0.1], [0.66, 0.3], [0.36, 0.5]]],
  'ᚺ': [[[0.3, 0.1], [0.3, 0.92]], [[0.7, 0.1], [0.7, 0.92]], [[0.3, 0.36], [0.7, 0.62]]],
  'ᚾ': [[[0.5, 0.1], [0.5, 0.92]], [[0.3, 0.38], [0.7, 0.62]]],
  'ᛁ': [[[0.5, 0.1], [0.5, 0.92]]],
  'ᛃ': [[[0.44, 0.14], [0.24, 0.38], [0.44, 0.6]], [[0.56, 0.4], [0.76, 0.62], [0.56, 0.86]]],
  'ᛇ': [[[0.5, 0.1], [0.5, 0.92]], [[0.5, 0.1], [0.72, 0.28]], [[0.5, 0.92], [0.28, 0.74]]],
  'ᛉ': [[[0.5, 0.1], [0.5, 0.92]], [[0.5, 0.42], [0.24, 0.14]], [[0.5, 0.42], [0.76, 0.14]]],
  'ᛋ': [[[0.66, 0.12], [0.34, 0.4], [0.66, 0.6], [0.34, 0.88]]],
  'ᛏ': [[[0.5, 0.1], [0.5, 0.92]], [[0.24, 0.36], [0.5, 0.1], [0.76, 0.36]]],
};
// line strokes drawn edge to edge, so neighbouring cells join
const STROKES = { '│': [[[0.5, 0.0], [0.5, 1.0]]], '╱': [[[0.08, 0.96], [0.92, 0.04]]], '╲': [[[0.08, 0.04], [0.92, 0.96]]] };

export const CHARS = '0123456789' + Object.keys(RUNES).join('') + '│╱╲' +
  "|/\\!iı',`.·:;*^vY¥oO@#8sc=+x-~¶§✠%&" + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' + 'aenrtu' + '()?{}';   // (the curls last: the glyph clouds, sky.js)
export const COLS = 16, ROWS = Math.ceil([...CHARS].length / COLS);
const LIST = [...CHARS];
export const index = (ch) => LIST.indexOf(ch);
export const RUNE0 = 10, RUNE_N = Object.keys(RUNES).length;

let tex = null;
export function glyphAtlas() {
  if (tex) return tex;
  const s = 64, c = document.createElement('canvas');
  c.width = COLS * s; c.height = ROWS * s;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineCap = 'round'; g.lineJoin = 'round';
  LIST.forEach((ch, i) => {
    const x0 = (i % COLS) * s, y0 = Math.floor(i / COLS) * s;
    const lines = RUNES[ch] || STROKES[ch];
    if (lines) {
      g.lineWidth = s * (STROKES[ch] ? 0.1 : 0.09);
      for (const pl of lines) {
        g.beginPath();
        pl.forEach(([u, v], k) => (k ? g.lineTo : g.moveTo).call(g, x0 + u * s, y0 + v * s));
        g.stroke();
      }
      return;
    }
    const serif = /[¶§✠]/.test(ch);
    g.font = `${/[A-Z]/.test(ch) ? 600 : 500} ${s * 0.86}px ${serif ? '"EB Garamond", Georgia, serif' : '"JetBrains Mono", "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace'}`;
    g.fillText(ch, x0 + s / 2, y0 + s / 2 + s * 0.04);
  });
  tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = 4; tex.colorSpace = THREE.NoColorSpace;
  return tex;
}
// redraw once the web fonts arrive (the first frame may use a fallback)
export function refreshAtlasWhenFontsLoad() {
  if (!document.fonts) return;
  document.fonts.ready.then(() => { if (!tex) return; const old = tex; tex = null; const t = glyphAtlas(); old.image = t.image; old.needsUpdate = true; tex = old; });
}

// shared uniforms for every raw glyph shader (main.js drives them)
export const GU = {
  uMask: rawUniforms.uMask,
  uTime: { value: 0 },
  uNight: { value: 1 },             // 1 = full night
  uLight: { value: 1 },             // overall brightness of self-lit glyph things
  uFogColor: { value: new THREE.Color(0x07080d) },
  uFogDensity: { value: 0.006 },
  uMoonDir: { value: new THREE.Vector3(0.6, 0.3, 0.2).normalize() },
  uCamPx: { value: 8 },             // a glyph's target width on screen, in device pixels
  tGlyph: { value: null }, uGlyphCols: { value: COLS }, uGlyphRows: { value: ROWS },
};

export const GLYPH_GLSL = /* glsl */`
  uniform float uMask, uTime, uNight, uLight, uFogDensity, uCamPx, uGlyphCols, uGlyphRows;
  uniform vec3 uFogColor, uMoonDir; uniform sampler2D tGlyph;
  float rmHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float rmNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(rmHash(i), rmHash(i + vec2(1, 0)), f.x), mix(rmHash(i + vec2(0, 1)), rmHash(i + vec2(1, 1)), f.x), f.y); }
  vec2 glyphUv(float gi, vec2 f) {
    float c = mod(gi, uGlyphCols), r = floor(gi / uGlyphCols);
    return vec2((c + clamp(f.x, 0.0, 1.0)) / uGlyphCols, 1.0 - (r + clamp(f.y, 0.0, 1.0)) / uGlyphRows);
  }
  // f: position inside the cell (0-1, y down); g: the continuous cell coordinate
  // (for mip gradients that don't jump at cell borders)
  float glyphG(float gi, vec2 f, vec2 g) {
    vec2 dx = dFdx(g) / vec2(uGlyphCols, -uGlyphRows), dy = dFdy(g) / vec2(uGlyphCols, -uGlyphRows);
    return textureGrad(tGlyph, glyphUv(gi, f), dx, dy).r;
  }
  float glyph(float gi, vec2 f) { return texture2D(tGlyph, glyphUv(gi, f)).r; }
  vec3 rmFog(vec3 c, float depth) { float f = 1.0 - exp(-uFogDensity * uFogDensity * depth * depth); return mix(c, uFogColor, clamp(f, 0.0, 1.0)); }
  // the mask pass: tell the composite to keep these colours as they are
  #define RM_MASK_CLEAR if (uMask > 0.5) { gl_FragColor = vec4(vec3(0.2), 1.0); return; }
`;

export function rawMaterial({ vertexShader, fragmentShader, uniforms = {}, ...rest }) {
  GU.tGlyph.value = glyphAtlas();
  return new THREE.ShaderMaterial({
    uniforms: { ...GU, ...uniforms },
    vertexShader, fragmentShader: GLYPH_GLSL + fragmentShader,
    ...rest,
  });
}

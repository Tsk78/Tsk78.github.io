import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// ASCII pass. Chosen surfaces (the river and the knight) get full glyph
// treatment; everything else is posterised with an ordered dither under a
// fine grid of glyphs picked from each cell's brightness (uAll, ?dither=).
//
// Mask values: 0 raw, 0.5 knight (finer grid), 0.7 water (glyphs from ripple
// and flow data), 0.85 landmark (never fades to blank), 1 plain ASCII.
//
// Two renders per frame:
//   colour pass - the scene as normally lit
//   mask pass   - ASCII objects white, raw objects black (same depth)
// The composite picks, per pixel, glyph or raw colour.

const GLYPHS = ' .,:;-=+*xX%#@';      // brightness ramp
const EXTRA = 'oO0~';                 // water: drops and ripples
const ATLAS = GLYPHS + EXTRA;

export const rawUniforms = { uMask: { value: 0 } }; // shared by all raw materials

function glyphAtlas() {
  const n = ATLAS.length, s = 48;
  const c = document.createElement('canvas');
  c.width = n * s; c.height = s;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `700 ${s * 0.92}px "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace`;
  for (let i = 0; i < n; i++) g.fillText(ATLAS[i], i * s + s / 2, s / 2 + s * 0.04);
  const t = new THREE.CanvasTexture(c);
  t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

const COMPOSITE = {
  uniforms: {
    tColor: { value: null }, tMask: { value: null }, tGlyph: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) }, uCell: { value: new THREE.Vector2(8, 12) },
    uCount: { value: GLYPHS.length }, uMono: { value: 0 }, uMonoCol: { value: new THREE.Color(1.0, 0.62, 0.12) },
    uGain: { value: 3.4 }, uAtlasN: { value: ATLAS.length },
    uWaterCol: { value: new THREE.Color(0.62, 0.76, 1.0) }, uWaterDeep: { value: new THREE.Color(0.006, 0.014, 0.04) },
    uFog: { value: new THREE.Color(0.03, 0.04, 0.08) },
    uAll: { value: 0.9 }, uAllCell: { value: 1.0 }, uLevels: { value: 6 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tColor, tMask, tGlyph;
    uniform vec2 uRes, uCell; uniform float uCount, uAtlasN, uMono, uGain, uAll, uAllCell, uLevels; uniform vec3 uMonoCol, uWaterCol, uWaterDeep, uFog;
    varying vec2 vUv;
    float glyph(float gi, vec2 f) { return texture2D(tGlyph, vec2((gi + f.x) / uAtlasN, 1.0 - f.y)).r; }
    float bayer(vec2 p) {
      vec2 q = mod(floor(p), 4.0);
      float m[16];
      m[0]=0.;m[1]=8.;m[2]=2.;m[3]=10.;m[4]=12.;m[5]=4.;m[6]=14.;m[7]=6.;m[8]=3.;m[9]=11.;m[10]=1.;m[11]=9.;m[12]=15.;m[13]=7.;m[14]=13.;m[15]=5.;
      int k = int(q.y * 4.0 + q.x);
      float v = 0.0;
      for (int j = 0; j < 16; j++) if (j == k) v = m[j];
      return (v + 0.5) / 16.0;
    }
    // everything that isn't a special ASCII surface: posterised, ordered-dithered
    // colour under a fine grid of glyphs picked from the cell's brightness
    vec3 dithered(vec3 raw, vec2 px, float sky) {
      vec3 g = sqrt(max(raw, 0.0));                    // dither in a perceptual-ish space
      vec3 q = floor(g * uLevels + bayer(px * 0.5)) / uLevels;
      vec3 dith = q * q;
      if (sky > 0.5) return mix(raw, dith, 0.8);
      vec2 cs = max(uCell * uAllCell, vec2(3.0, 5.0));
      vec2 f = fract(px / cs);
      vec2 c0 = (floor(px / cs) + 0.5) * cs / uRes;
      vec3 cc = texture2D(tColor, c0).rgb;
      float lum = dot(cc, vec3(0.299, 0.587, 0.114));
      // local detail (cell centre vs. this pixel's neighbourhood) and a little
      // per-cell jitter vary the characters across flat surfaces
      vec3 cn = texture2D(tColor, c0 + vec2(cs.x, 0.0) / uRes).rgb;
      float det = abs(lum - dot(cn, vec3(0.299, 0.587, 0.114)));
      float lk = lum * uGain * 0.7;
      float lv = clamp(lk / (1.0 + lk) * 1.35 + det * 1.5 + (fract(sin(dot(floor(px / cs), vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.16, 0.0, 1.0);
      float gi = floor(lv * (uCount - 1.0) + 0.5);
      float gl = glyph(gi, f);
      vec3 hue = cc / max(max(cc.r, max(cc.g, cc.b)), 1e-4);
      vec3 ink = cc * 1.25 + hue * lv * 0.35;
      // keep a dim dithered image under the glyphs, so shapes still read
      return mix(dith, dith * 0.28 + ink * gl, uAll);
    }
    void main() {
      vec2 px = vUv * uRes;
      float mpx = texture2D(tMask, vUv).r;
      bool knight = mpx > 0.4 && mpx < 0.6;
      bool water = mpx >= 0.6 && mpx < 0.78;
      vec2 cs = knight ? uCell * 0.5 : uCell;
      vec2 cell = floor(px / cs);
      vec2 c0 = (cell + 0.5) * cs / uRes;
      vec2 o = cs * 0.25 / uRes;
      vec2 f = fract(px / cs);
      // average the cell's data over the samples that share this pixel's surface
      vec4 acc = vec4(0.0); float w = 0.0;
      for (int i = 0; i < 4; i++) {
        vec2 q = c0 + o * vec2(i == 0 || i == 2 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0);
        float mq = texture2D(tMask, q).r;
        float m = step(0.25, mq) * (1.0 - step(0.09, abs(mq - mpx)));
        acc += texture2D(tColor, q) * m; w += m;
      }
      vec4 cd = w > 0.0 ? acc / w : texture2D(tColor, vUv);
      vec3 raw = texture2D(tColor, vUv).rgb;
      if (uMono > 0.5) raw = uMonoCol * dot(raw, vec3(0.3, 0.55, 0.15)) * 1.6;
      if (mpx > 0.15 && mpx < 0.25) { gl_FragColor = vec4(raw, 1.0); return; }      // clear: real colour
      if (mpx < 0.25) { gl_FragColor = vec4(uAll > 0.0 ? dithered(raw, px, step(0.05, mpx)) : raw, 1.0); return; }

      vec3 ascii;
      if (water) {
        // r drop/ripple size, g flow streak, b reflected brightness, a fog
        float rip = cd.r, flo = cd.g, br = cd.b, fogf = cd.a;
        float gi; float lit;
        if (rip > 0.8) { gi = uCount + 2.0; lit = 1.15; }          // 0
        else if (rip > 0.58) { gi = uCount + 1.0; lit = 1.0; }     // O
        else if (rip > 0.36) { gi = uCount; lit = 0.9; }           // o
        else if (rip > 0.2) { gi = 1.0; lit = 0.75; }              // .
        else if (flo > 0.5) { gi = 6.0; lit = 0.7; }               // =
        else if (flo > 0.3) { gi = uCount + 3.0; lit = 0.6; }      // ~
        else if (flo > 0.16) { gi = 5.0; lit = 0.5; }              // -
        else {
          float lv = pow(clamp((br - 0.22) * 1.3, 0.0, 1.0), 0.85);
          gi = floor(lv * (uCount - 1.0) + 0.5); lit = 0.25 + 0.9 * lv;
        }
        vec3 col = uWaterCol * (lit * (0.55 + 0.7 * clamp(br, 0.0, 1.4)));
        col = mix(col, uMonoCol * lit * 1.2, uMono);
        ascii = col * glyph(gi, f) + uWaterDeep * (0.6 + br);
        ascii = mix(ascii, uFog, fogf);
      } else {
        vec3 cc = cd.rgb;
        float lum = dot(cc, vec3(0.299, 0.587, 0.114));
        float lv = pow(clamp((lum * uGain - 0.06) / 0.94, 0.0, 1.0), 0.75);
        // the knight and landmarks never sink into blank glyphs
        float floorLv = knight ? 0.34 : ((mpx > 0.78 && mpx < 0.95) ? 0.24 : 0.0);
        lv = max(lv, floorLv * step(0.5, w));
        float gi = floor(lv * (uCount - 1.0) + 0.5);
        vec3 hue = cc / max(max(cc.r, max(cc.g, cc.b)), 1e-4);
        vec3 colGlyph = mix(hue * (0.35 + 1.9 * lv) + cc * 0.6, uMonoCol * (0.25 + 1.7 * lv), uMono);
        ascii = colGlyph * glyph(gi, f) + cc * 0.035;
      }
      gl_FragColor = vec4(ascii, 1.0);
    }`,
};

export class AsciiPass extends Pass {
  constructor(scene, camera, opts = {}) {
    super();
    this.scene = scene; this.camera = camera;
    this.cellCss = opts.cell || 7;
    this.enabled = true;
    this.ascii = true;          // false = show the plain render (debug)
    const rtOpts = { type: THREE.HalfFloatType, depthBuffer: true, samples: opts.samples || 0 };   // MSAA on the colour pass
    this.colorRT = new THREE.WebGLRenderTarget(1, 1, rtOpts);
    this.maskRT = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true });
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(COMPOSITE.uniforms),
      vertexShader: COMPOSITE.vertexShader, fragmentShader: COMPOSITE.fragmentShader,
      depthTest: false, depthWrite: false,
    });
    this.mat.uniforms.tGlyph.value = glyphAtlas();
    this.quad = new FullScreenQuad(this.mat);
    this.white = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    this.swaps = [];
    this.needsSwap = true;
  }

  // ASCII surfaces are opt-in: userData.water, .fine (knight), .landmark or
  // .ascii. Everything else is raw: raw shader materials blank themselves via
  // uMask, other materials are swapped to black for the mask pass.
  collect() {
    this.swaps = [];
    const grey = (v) => new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(v, v, v, THREE.LinearSRGBColorSpace), fog: false });
    this.black = this.black || grey(0);
    this.maskMats = this.maskMats || { fine: grey(0.5), water: grey(0.7), landmark: grey(0.85), ascii: grey(1), clear: grey(0.2) };
    this.hidden = [];
    this.scene.traverse((o) => {
      if (!o.isMesh && !o.isPoints) return;
      const u = o.userData;
      if (u.noMask) { this.hidden.push(o); return; }
      const kind = u.clear ? 'clear' : u.raw ? null : u.fine ? 'fine' : u.water ? 'water' : u.landmark ? 'landmark' : u.ascii ? 'ascii' : null;
      if (!kind) {
        if (!(o.material.uniforms && o.material.uniforms.uMask)) {
          // alpha-cut cards (leaves) keep their cut-out, or the surface behind
          // them would lose its mask through the gaps
          const m = o.material;
          u.maskMat = m.alphaTest > 0 && m.map ? new THREE.MeshBasicMaterial({ color: 0, map: m.map, alphaTest: m.alphaTest, side: m.side, fog: false }) : this.black;
          this.swaps.push(o);
        }
        return;
      }
      u.maskMat = this.maskMats[kind];
      this.swaps.push(o);
    });
  }

  setSize(w, h) {
    this.colorRT.setSize(w, h); this.maskRT.setSize(w, h);
    this.mat.uniforms.uRes.value.set(w, h);
    const pr = w / Math.max(1, window.innerWidth);
    const cw = this.cellCss * pr;
    this.mat.uniforms.uCell.value.set(Math.round(cw), Math.round(cw * 1.6));
  }

  render(renderer, writeBuffer) {
    const bg = this.scene.background;
    renderer.setRenderTarget(this.colorRT);
    renderer.clear();
    renderer.render(this.scene, this.camera);

    if (this.ascii) {
      // mask pass
      const mats = this.swaps.map((m) => m.material);
      this.swaps.forEach((m) => { m.material = m.userData.maskMat || this.white; });
      const fog = this.scene.fog; this.scene.fog = null; this.scene.background = null;
      const hid = this.hidden.filter((o) => o.visible);
      hid.forEach((o) => { o.visible = false; });
      rawUniforms.uMask.value = 1;
      renderer.setRenderTarget(this.maskRT);
      renderer.setClearColor(this.skyMark || (this.skyMark = new THREE.Color().setRGB(0.1, 0.1, 0.1, THREE.LinearSRGBColorSpace)), 1); renderer.clear();   // sky marker
      renderer.render(this.scene, this.camera);
      renderer.setClearColor(0x000000, 1);
      rawUniforms.uMask.value = 0;
      hid.forEach((o) => { o.visible = true; });
      this.swaps.forEach((m, i) => { m.material = mats[i]; });
      this.scene.fog = fog; this.scene.background = bg;
    }

    this.mat.uniforms.tColor.value = this.colorRT.texture;
    this.mat.uniforms.tMask.value = this.ascii ? this.maskRT.texture : null;
    if (!this.ascii) { this.mat.uniforms.tMask.value = this.blackTex || (this.blackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)); this.blackTex.needsUpdate = true; }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}

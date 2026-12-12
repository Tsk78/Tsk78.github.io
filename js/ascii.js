import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Selective ASCII: solid objects become coloured glyphs; "raw" objects
// (grass, blossom strokes, petals, effects, sky) keep their real pixels.
//
// Two renders per frame:
//   colour pass - the scene as normally lit
//   mask pass   - ASCII objects white, raw objects black (same depth)
// The composite picks, per pixel, glyph or raw colour.

const GLYPHS = ' .,:;-=+*xX%#@';

export const rawUniforms = { uMask: { value: 0 } }; // shared by all raw materials

function glyphAtlas() {
  const n = GLYPHS.length, s = 48;
  const c = document.createElement('canvas');
  c.width = n * s; c.height = s;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `700 ${s * 0.92}px "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace`;
  for (let i = 0; i < n; i++) g.fillText(GLYPHS[i], i * s + s / 2, s / 2 + s * 0.04);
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
    uGain: { value: 3.4 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tColor, tMask, tGlyph;
    uniform vec2 uRes, uCell; uniform float uCount, uMono, uGain; uniform vec3 uMonoCol;
    varying vec2 vUv;
    void main() {
      vec2 px = vUv * uRes;
      float mpx = texture2D(tMask, vUv).r;
      // the knight is masked at 0.5 and gets a grid twice as fine
      vec2 cs = (mpx > 0.25 && mpx < 0.75) ? uCell * 0.5 : uCell;
      vec2 cell = floor(px / cs);
      vec2 c0 = (cell + 0.5) * cs / uRes;
      vec2 o = cs * 0.25 / uRes;
      // average the cell's lit colour (only where it is an ASCII surface)
      vec3 acc = vec3(0.0); float w = 0.0;
      for (int i = 0; i < 4; i++) {
        vec2 q = c0 + o * vec2(i == 0 || i == 2 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0);
        float m = step(0.25, texture2D(tMask, q).r);
        acc += texture2D(tColor, q).rgb * m; w += m;
      }
      vec3 cc = w > 0.0 ? acc / w : vec3(0.0);
      float lum = dot(cc, vec3(0.299, 0.587, 0.114));
      float lv = pow(clamp((lum * uGain - 0.06) / 0.94, 0.0, 1.0), 0.75);
      // the knight (0.5) and project buildings (0.85) never sink into blank
      // glyphs, so they keep a silhouette in the dark
      float floorLv = (mpx > 0.25 && mpx < 0.75) ? 0.34 : ((mpx > 0.75 && mpx < 0.95) ? 0.24 : 0.0);
      lv = max(lv, floorLv * step(0.5, w));
      float gi = floor(lv * (uCount - 1.0) + 0.5);
      vec2 f = fract(px / cs);
      float g = texture2D(tGlyph, vec2((gi + f.x) / uCount, 1.0 - f.y)).r;
      vec3 hue = cc / max(max(cc.r, max(cc.g, cc.b)), 1e-4);
      vec3 colGlyph = mix(hue * (0.35 + 1.9 * lv) + cc * 0.6, uMonoCol * (0.25 + 1.7 * lv), uMono);
      vec3 ascii = colGlyph * g + cc * 0.035;
      vec3 raw = texture2D(tColor, vUv).rgb;
      if (uMono > 0.5) raw = uMonoCol * dot(raw, vec3(0.3, 0.55, 0.15)) * 1.6;
      gl_FragColor = vec4(mix(raw, ascii, step(0.25, mpx)), 1.0);
    }`,
};

export class AsciiPass extends Pass {
  constructor(scene, camera, opts = {}) {
    super();
    this.scene = scene; this.camera = camera;
    this.cellCss = opts.cell || 7;
    this.enabled = true;
    this.ascii = true;          // false = show the plain render (debug)
    const rtOpts = { type: THREE.HalfFloatType, depthBuffer: true };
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

  // ASCII objects are every mesh not flagged userData.raw
  collect() {
    this.swaps = [];
    this.black = this.black || new THREE.MeshBasicMaterial({ color: 0x000000, fog: false });
    this.landmarkMat = this.landmarkMat || new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.85, 0.85, 0.85, THREE.LinearSRGBColorSpace), fog: false });
    this.grey = this.grey || new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.5, 0.5, 0.5, THREE.LinearSRGBColorSpace), fog: false });
    this.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData.raw) {
        // raw shader materials blank themselves via uMask; plain ones are swapped to black
        if (!o.material.isShaderMaterial) { o.userData.maskMat = this.black; this.swaps.push(o); }
        return;
      }
      if (o.userData.fine) o.userData.maskMat = this.grey;
      else if (o.userData.landmark) o.userData.maskMat = this.landmarkMat;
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
      rawUniforms.uMask.value = 1;
      renderer.setRenderTarget(this.maskRT);
      renderer.setClearColor(0x000000, 1); renderer.clear();
      renderer.render(this.scene, this.camera);
      rawUniforms.uMask.value = 0;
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

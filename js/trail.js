import * as THREE from 'three';
import { rawUniforms } from './ascii.js';
import { glsl } from './palette.js';

// The blade's ribbon trail (the draw-and-cut on arriving at a stop, js/knight.js).
//
// A triangle strip between the blade's base and tip over the last 0.15 s,
// rebuilt every frame from the sampled positions with a Catmull-Rom curve, so
// a swing seen at 30 fps still draws a smooth arc of `SEG` segments. It is
// printed, not painted: the strip carries a row of '-', '=' and '~' glyphs
// along its length, moon-white at the blade and cooling to teal as it fades.
// Additive and drawn with the glyph effects (FxPass, before the bloom), with
// the same hand-made depth test against the scene as the sparks. One draw.

const SEG = 20, LIFE = 0.15, MAXS = 24;
const GLYPHS = '-=~=-~=-';

function glyphStrip() {
  const n = GLYPHS.length, s = 64;
  const c = document.createElement('canvas');
  c.width = n * s; c.height = s;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `700 ${s * 0.9}px "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace`;
  for (let i = 0; i < n; i++) g.fillText(GLYPHS[i], i * s + s / 2, s / 2 + s * 0.04);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  return t;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3();
function catmull(out, p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return out.set(0, 0, 0)
    .addScaledVector(p0, -0.5 * t3 + t2 - 0.5 * t)
    .addScaledVector(p1, 1.5 * t3 - 2.5 * t2 + 1)
    .addScaledVector(p2, -1.5 * t3 + 2 * t2 + 0.5 * t)
    .addScaledVector(p3, 0.5 * t3 - 0.5 * t2);
}

export class BladeTrail {
  constructor() {
    const n = (SEG + 1) * 2;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage));   // age 0..1, across 0..1
    const idx = [];
    for (let i = 0; i < SEG; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.uRep = { value: 6 };
    this.uGain = { value: 1 };
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tG: { value: glyphStrip() }, uRep: this.uRep, uGain: this.uGain, tSceneDepth: rawUniforms.tSceneDepth, uScreen: rawUniforms.uScreen },
      vertexShader: /* glsl */`
        attribute vec2 aT; varying vec2 vT;
        void main() { vT = aT; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tG, tSceneDepth; uniform vec2 uScreen; uniform float uRep, uGain; varying vec2 vT;
        void main() {
          if (gl_FragCoord.z > texture2D(tSceneDepth, gl_FragCoord.xy / uScreen).x + 2e-5) discard;
          float age = vT.x;
          // glyphs along the arc; the row is widest near the blade's tip
          float gl = texture2D(tG, vec2(age * uRep, mix(0.15, 0.85, vT.y))).r;
          float edge = smoothstep(0.0, 0.25, vT.y) * (0.35 + 0.65 * smoothstep(0.2, 1.0, vT.y));
          float k = (1.0 - age) * (1.0 - age) * edge;
          vec3 col = mix(${glsl('teal', 1.0)}, mix(${glsl('moon', 1.0)}, ${glsl('bone', 1.0)}, 0.5), 1.0 - age) * 2.0;
          // a faint sheet under the glyphs, so the arc still reads where they are sparse
          gl_FragColor = vec4(col * k * uGain * (gl + 0.05), 1.0);
        }`,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.userData.raw = true;
    this.mesh.visible = false;
    this.S = [];      // samples { t, base, tip }
    this.on = false;  // sampling the blade
    this.t = 0;
  }
  start() { this.S.length = 0; this.on = true; }
  stop() { this.on = false; }
  // call every frame with the clock and, while on, the blade's base and tip
  update(dt, base, tip) {
    this.t += dt;
    const S = this.S;
    if (this.on && base && tip) {
      const last = S[S.length - 1];
      if (!last || this.t - last.t > 1e-4) S.push({ t: this.t, base: base.clone(), tip: tip.clone() });
      else { last.base.copy(base); last.tip.copy(tip); }
      if (S.length > MAXS) S.shift();
    }
    while (S.length && this.t - S[0].t > LIFE) S.shift();
    this.mesh.visible = S.length > 1;
    if (!this.mesh.visible) return;
    const pos = this.mesh.geometry.attributes.position.array, at = this.mesh.geometry.attributes.aT.array;
    const t0 = S[0].t, t1 = S[S.length - 1].t, span = Math.max(1e-4, t1 - t0);
    let len = 0;
    for (let i = 0; i <= SEG; i++) {
      // i = 0 at the blade (newest), SEG at the tail
      const tt = t1 - span * (i / SEG);
      let j = S.length - 2; while (j > 0 && S[j].t > tt) j--;
      const s0 = S[Math.max(0, j - 1)], s1 = S[j], s2 = S[j + 1], s3 = S[Math.min(S.length - 1, j + 2)];
      const u = Math.min(1, Math.max(0, (tt - s1.t) / Math.max(1e-4, s2.t - s1.t)));
      catmull(_a, s0.base, s1.base, s2.base, s3.base, u);
      catmull(_b, s0.tip, s1.tip, s2.tip, s3.tip, u);
      if (i) len += _b.distanceTo(new THREE.Vector3(pos[(i - 1) * 6 + 3], pos[(i - 1) * 6 + 4], pos[(i - 1) * 6 + 5]));
      pos.set([_a.x, _a.y, _a.z, _b.x, _b.y, _b.z], i * 6);
      const age = Math.min(1, (this.t - tt) / LIFE);
      at.set([age, 0, age, 1], i * 4);
    }
    // glyphs about 7 cm apart along the tip's arc
    this.uRep.value = Math.max(1, len / 0.07) / GLYPHS.length;
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aT.needsUpdate = true;
  }
}

import * as THREE from 'three';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { rawUniforms } from './ascii.js';
import { rgb, glsl } from './palette.js';

// Glowing glyph effects (look v2).
//
//   FxPass      draws the glyph particles (rain, petals, fireflies, the
//               bursts below) after the ASCII composite, mist and AO but
//               before the bloom, so the bright ones glow. Each particle
//               still tests itself against the scene depth by hand.
//   GlyphBursts gold and white digit confetti with yellow spark streaks:
//               the sword leaving the stone, a project stop opening.
//   halos       a small warm core on every lantern flame that the bloom
//               spreads into a soft glow at night (the flame itself keeps its
//               real colour: main.js marks it userData.clear).
//
// Colours are HDR (above 1) on purpose: the bloom threshold sits just under
// the brightest bone-white glyphs, so only these and other emitters glow.

const CHARS = '0123456789:*+|';
const GI = Object.fromEntries([...CHARS].map((c, i) => [c, i]));

function digitAtlas() {
  const n = CHARS.length, s = 64;
  const c = document.createElement('canvas');
  c.width = n * s; c.height = s;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `700 ${s * 0.92}px "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace`;
  for (let i = 0; i < n; i++) g.fillText(CHARS[i], i * s + s / 2, s / 2 + s * 0.04);
  const t = new THREE.CanvasTexture(c);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

// the manual depth test shared with the world's glyph particles
const DEPTH_GLSL = /* glsl */`
  uniform sampler2D tSceneDepth; uniform vec2 uScreen;
  bool gHidden() { return gl_FragCoord.z > texture2D(tSceneDepth, gl_FragCoord.xy / uScreen).x + 2e-5; }
`;

export class FxPass extends Pass {
  constructor(camera, ascii) {
    super();
    this.scene = new THREE.Scene();
    this.camera = camera; this.ascii = ascii;
    this.needsSwap = false;
  }
  render(renderer, writeBuffer, readBuffer) {
    if (!this.ascii.ascii || !this.scene.children.length) return;
    rawUniforms.tSceneDepth.value = this.ascii.maskRT.depthTexture;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    const ac = renderer.autoClear; renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = ac;
  }
}

// ------------------------------------------------------------ bursts
const MAX = 480;
const PAL = {
  // palette gold, bone, amber pushed past the bloom threshold; sparks are gold run hot
  gold: rgb('gold', 4.4), white: rgb('bone', 4.6), spark: rgb('gold', 5.2).map((v, i) => v + [0, 0.6, 0.4][i]), amber: rgb('amber', 4.4),
};

export class GlyphBursts {
  constructor() {
    const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
    this.aP = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);   // xyz, size
    this.aC = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);   // rgb, glyph
    this.aV = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);   // velocity, streak (0) or tumble angle
    for (const a of [this.aP, this.aC, this.aV]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iP', this.aP); g.setAttribute('iC', this.aC); g.setAttribute('iV', this.aV);
    g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tA: { value: digitAtlas() }, uN: { value: CHARS.length }, tSceneDepth: rawUniforms.tSceneDepth, uScreen: rawUniforms.uScreen },
      vertexShader: /* glsl */`
        attribute vec4 iP, iC, iV; varying vec2 vUv; varying vec4 vC;
        void main() {
          vUv = uv; vC = iC;
          vec4 c = viewMatrix * vec4(iP.xyz, 1.0);
          // near the lens a glyph keeps a modest size on screen and fades, so a
          // burst right in front of a close camera doesn't white out the frame
          float sz = iP.w * clamp(-c.z / 5.0, 0.3, 1.0);
          vC.rgb *= smoothstep(0.6, 2.0, -c.z);
          vec2 ax, ay;
          if (iV.w < -0.5) {
            // spark: a '|' stretched along its motion on screen
            vec3 vv = (viewMatrix * vec4(iV.xyz, 0.0)).xyz;
            vec2 d = length(vv.xy) > 1e-3 ? normalize(vv.xy) : vec2(0.0, 1.0);
            float len = clamp(length(iV.xyz) * 0.05, 1.0, 4.0);
            ay = d * sz * len; ax = vec2(-d.y, d.x) * sz * 0.7;
          } else {
            // confetti: spins in the screen plane and tumbles (squashed by cos)
            float a = iV.w, s = cos(a * 1.7);
            ax = vec2(cos(a), sin(a)) * sz * 0.62 * s; ay = vec2(-sin(a), cos(a)) * sz;
          }
          c.xy += ax * position.x + ay * position.y;
          gl_Position = projectionMatrix * c;
        }`,
      fragmentShader: DEPTH_GLSL + /* glsl */`
        uniform sampler2D tA; uniform float uN; varying vec2 vUv; varying vec4 vC;
        void main() {
          if (gHidden()) discard;
          float g = texture2D(tA, vec2((vC.w + vUv.x) / uN, vUv.y)).r;
          if (g < 0.04) discard;
          gl_FragColor = vec4(vC.rgb * g, 1.0);
        }`,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.userData.raw = true;
    this.P = [];
  }

  // pos: centre; up: launch bias; n: count; mix: share of sparks
  burst(pos, { n = 90, speed = 4.5, up = 3.5, spread = 0.35, sparks = 0.35, size = 0.22, life = 1.9, gain = 1, palette = ['gold', 'gold', 'white'] } = {}) {
    for (let i = 0; i < n && this.P.length < MAX; i++) {
      const spark = Math.random() < sparks;
      const a = Math.random() * Math.PI * 2, e = Math.random() * 0.9 + 0.1, v = speed * (0.4 + Math.random() * 0.8) * (spark ? 1.5 : 1);
      const col = PAL[spark ? 'spark' : palette[Math.floor(Math.random() * palette.length)]].map((v) => v * gain);
      this.P.push({
        x: pos.x + (Math.random() - 0.5) * spread, y: pos.y + (Math.random() - 0.5) * spread, z: pos.z + (Math.random() - 0.5) * spread,
        vx: Math.cos(a) * v * (1 - e * 0.6), vy: up * (0.5 + Math.random()) + v * e, vz: Math.sin(a) * v * (1 - e * 0.6),
        life: life * (0.6 + Math.random() * 0.6) * (spark ? 0.55 : 1), age: 0,
        size: spark ? size * 0.55 : size * (0.7 + Math.random() * 0.8),
        g: spark ? GI['|'] : Math.random() < 0.12 ? GI[':'] : Math.floor(Math.random() * 10),
        c: col, spark, rot: Math.random() * 6.28, spin: (Math.random() - 0.5) * 14,
      });
    }
  }

  update(dt) {
    const P = this.P;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.age += dt;
      if (p.age >= p.life) { P[i] = P[P.length - 1]; P.pop(); continue; }
      const drag = Math.pow(p.spark ? 0.35 : 0.18, dt);
      p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag - (p.spark ? 7 : 3.2) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
    }
    const ap = this.aP.array, ac = this.aC.array, av = this.aV.array;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], j = i * 4, k = p.age / p.life;
      // a bright flash at birth, then a slow fade; confetti twinkles as it turns
      const b = (1 - k) * (1 - k) * (1 + 1.5 * Math.max(0, 1 - p.age * 6)) * (p.spark ? 1 : 0.75 + 0.25 * Math.abs(Math.cos(p.rot * 1.7)));
      ap[j] = p.x; ap[j + 1] = p.y; ap[j + 2] = p.z; ap[j + 3] = p.size;
      ac[j] = p.c[0] * b; ac[j + 1] = p.c[1] * b; ac[j + 2] = p.c[2] * b; ac[j + 3] = p.g;
      av[j] = p.vx; av[j + 1] = p.vy; av[j + 2] = p.vz; av[j + 3] = p.spark ? -1 : p.rot;
    }
    this.mesh.geometry.instanceCount = P.length;
    this.mesh.visible = P.length > 0;
    if (P.length) { this.aP.needsUpdate = true; this.aC.needsUpdate = true; this.aV.needsUpdate = true; }
  }
}

// ------------------------------------------------------------ lantern halos
// A small warm core at each flame; lamp is the shared 0..1 'lamps on' value.
// A lantern can be marked waiting (userData.mark(i, 0)): it burns a little low
// and breathes, 0.25 Hz, until marked read (1). Never more than a third under
// full, so the frame keeps its key light. column: 40 extra motes that rise as
// glyphs over one spot (userData.column) in the map view; they are part of the
// dust's draw, so they cost no draw call.
export function lanternHalos(points, lamp, { column = false } = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap((p) => [p.x, p.y, p.z]), 3));
  g.setAttribute('aPh', new THREE.Float32BufferAttribute(points.map((_, i) => i * 2.1), 1));
  const lit = new THREE.Float32BufferAttribute(points.map(() => 1), 1), want = points.map(() => 1);
  g.setAttribute('aLit', lit);
  const uBreath = { value: 1 }, uCol = { value: new THREE.Vector4(0, 0, 0, 0) };
  const uTime = { value: 0 };
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { uLamp: lamp, uTime, uBreath, tSceneDepth: rawUniforms.tSceneDepth, uScreen: rawUniforms.uScreen, uPx: { value: 1 } },
    vertexShader: /* glsl */`attribute float aPh, aLit; uniform float uTime, uLamp, uPx, uBreath; varying float vF;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vF = uLamp * (0.9 + 0.06 * sin(uTime * 7.0 + aPh * 2.0) + 0.04 * sin(uTime * 13.0 + aPh));
        vF *= mix(0.8 + 0.13 * uBreath * sin(uTime * 1.5708 + aPh), 1.0, aLit);
        // the halo stays a few pixels across however far the lantern is, and
        // a lantern right by the lens dims and stops growing (it filled the frame)
        vF *= mix(0.4, 1.0, smoothstep(1.2, 4.0, -mv.z));
        gl_PointSize = uPx * clamp(240.0 / -mv.z, 10.0, 30.0);
        mv.xyz *= 1.0 - 0.3 / max(length(mv.xyz), 0.6);   // just in front of its own flame and cage, for the depth test
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: DEPTH_GLSL + /* glsl */`varying float vF;
      void main() { if (vF < 0.01 || gHidden()) discard;
        float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
        float k = exp(-d * d * 9.0) * 0.8 + exp(-d * d * 60.0) * 1.2;
        gl_FragColor = vec4(${glsl('amber', 2.6)} * k * vF, 1.0); }`,
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  pts.frustumCulled = false; pts.userData.raw = true;
  // look v4: dust in each lantern's pool, a dozen warm motes rising slowly
  // through the light within a metre of the flame and fading at the edge of
  // the pool, so the light reads as air with something in it
  const D = 12, dp = [], dr = [];
  points.forEach((p, i) => { for (let k = 0; k < D; k++) { dp.push(p.x, p.y, p.z); dr.push(Math.random(), Math.random(), Math.random(), i * 2.1); } });
  if (column) for (let k = 0; k < 40; k++) { dp.push(0, 0, 0); dr.push(Math.random(), k / 40, Math.random(), -1); }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3));
  dg.setAttribute('aR', new THREE.Float32BufferAttribute(dr, 4));
  const dust = new THREE.Points(dg, new THREE.ShaderMaterial({
    uniforms: { uLamp: lamp, uTime, uCol, uBreath, tSceneDepth: rawUniforms.tSceneDepth, uScreen: rawUniforms.uScreen, uPx: pts.material.uniforms.uPx },
    vertexShader: /* glsl */`attribute vec4 aR; uniform float uTime, uLamp, uPx, uBreath; uniform vec4 uCol; varying float vF, vG;
      void main() {
        vG = step(aR.w, -0.5);
        if (vG > 0.5) {   // the column over the next stop
          if (uCol.w < 0.5) { vF = 0.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; return; }
          float h = fract(aR.y + uTime * 0.05 * uBreath), an = aR.x * 6.2832;
          vec4 mc = modelViewMatrix * vec4(uCol.xyz + vec3(cos(an) * 0.3 * aR.z, 1.6 + h * 7.0, sin(an) * 0.3 * aR.z), 1.0);
          vF = 0.95 * smoothstep(0.0, 0.1, h) * (1.0 - h); gl_PointSize = uPx * clamp(300.0 / -mc.z, 6.0, 11.0);
          gl_Position = projectionMatrix * mc; return;
        }
        float a = aR.x * 6.2832 + uTime * (0.15 + 0.2 * aR.y), r = 0.25 + 0.85 * aR.z;
        float y = fract(aR.y + uTime * (0.025 + 0.03 * aR.x));            // rises, then starts again at the bottom
        vec3 p = position + vec3(cos(a) * r, -1.1 + y * 1.9, sin(a) * r);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vF = uLamp * smoothstep(0.0, 0.15, y) * (1.0 - smoothstep(0.75, 1.0, y)) * (1.0 - smoothstep(0.6, 1.1, r)) * (0.6 + 0.4 * sin(uTime * 3.0 + aR.w + aR.x * 9.0));
        gl_PointSize = uPx * clamp(9.0 / -mv.z, 1.5, 3.5);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: DEPTH_GLSL + /* glsl */`varying float vF, vG;
      void main() { if (vF < 0.02 || gHidden()) discard;
        if (vG > 0.5) { vec2 q = abs(gl_PointCoord - 0.5); if (min(q.x, q.y) > 0.09) discard; gl_FragColor = vec4(${glsl('gold', 1.0)} * vF, 1.0); return; }   // a '+'
        float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
        gl_FragColor = vec4(${glsl('amber', 0.9)} * (1.0 - d * d) * vF, 1.0); }`,
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  dust.frustumCulled = false; dust.userData.raw = true;
  pts.add(dust);
  pts.userData.tick = (t, px, still = false) => {
    uTime.value = t; pts.material.uniforms.uPx.value = px; uBreath.value = still ? 0 : 1;
    for (let i = 0; i < want.length; i++) if (lit.array[i] !== want[i]) {   // (only while one is changing)
      const d = want[i] - lit.array[i]; lit.array[i] = Math.abs(d) < 0.01 ? want[i] : lit.array[i] + d * 0.08; lit.needsUpdate = true;
    }
  };
  pts.userData.mark = (i, v) => { want[i] = v; };
  pts.userData.points = points;
  pts.userData.column = (p) => { if (p) uCol.value.set(p.x, p.y, p.z, 1); else uCol.value.w = 0; };
  return pts;
}

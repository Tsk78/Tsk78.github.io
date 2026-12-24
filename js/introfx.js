import * as THREE from 'three';
import { glsl, lin, mixed } from './palette.js';
import { rawUniforms } from './ascii.js';

// Sky dressing for the intro, chosen by the visitor's time of day. Everything
// is raw (keeps its real pixels through the ASCII pass) and fades out once
// the intro hands over.
//   clouds    - soft billboards high over the valley (day; tinted at dawn and dusk)
//   petals    - cherry petals drifting down over the knight (day)
//   fireflies - a warm swarm round the knight (night)
//   glint     - a four-point flare on the hilt of the sword in the stone

const MASK = /* glsl */`uniform float uMask;`;
const rnd = (() => { let s = 99; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

export function createIntroFx(scene, SHARED) {
  const group = new THREE.Group(); group.visible = false; scene.add(group);
  const fade = { value: 0 };     // 0..1, shared by every piece

  // ---- clouds
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: { uMask: rawUniforms.uMask, uTime: SHARED.uTime, uTint: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uAlpha: fade },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: MASK + /* glsl */`uniform float uTime, uAlpha; uniform vec3 uTint, uShade; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * n(p); p *= 2.03; a *= 0.5; } return s; }
      void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0); return; }
        vec2 p = vUv - 0.5; float r = length(p * vec2(1.0, 1.6));
        float d = fbm(vUv * 4.0 + vec2(uTime * 0.01, 0.0));
        float a = smoothstep(0.42, 0.1, r + (0.5 - d) * 0.45) * smoothstep(0.5, 0.36, max(abs(p.x), abs(p.y))) * uAlpha;
        gl_FragColor = vec4(mix(uShade, uTint, smoothstep(0.35, 0.8, d + p.y * 0.6)), a); }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const clouds = [];
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cloudMat);
    const az = (i / 9) * Math.PI * 2 + rnd() * 0.5, r = 70 + rnd() * 120;
    m.userData = { raw: true, off: new THREE.Vector3(Math.cos(az) * r, 90 + rnd() * 50, Math.sin(az) * r), s: 50 + rnd() * 60 };
    m.frustumCulled = false;
    group.add(m); clouds.push(m);
  }

  // ---- petals
  const NP = 140;
  const pg = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(0.17, 0.13));
  const pA = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4); pA.setUsage(THREE.DynamicDrawUsage);
  pg.setAttribute('iP', pA); pg.instanceCount = NP;
  const petals = new THREE.Mesh(pg, new THREE.ShaderMaterial({
    uniforms: { uMask: rawUniforms.uMask, uLight: SHARED.uLight, uFade: fade },
    vertexShader: /* glsl */`attribute vec4 iP; uniform float uFade; void main(){ float c = cos(iP.w), s = sin(iP.w);
      // shrink petals that drift right past the lens, or they fill the frame
      float near = smoothstep(1.2, 3.0, distance(cameraPosition, iP.xyz));
      vec3 v = vec3(position.x * c - position.y * s * 0.4, position.y * c * 0.6, position.x * s + position.y * c * 0.5) * uFade * near;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(v + iP.xyz, 1.0); }`,
    fragmentShader: MASK + /* glsl */`uniform float uLight; void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
      gl_FragColor = vec4(${glsl('blossom', 1.2)} * mix(1.0, uLight, 0.12), 1.0); }`,
    side: THREE.DoubleSide,
  }));
  petals.userData.raw = true; petals.frustumCulled = false; group.add(petals);
  const P = Array.from({ length: NP }, () => ({ x: (rnd() - 0.5) * 9, y: 0.6 + rnd() * 7.4, z: (rnd() - 0.5) * 9, ph: rnd() * 6.28, sp: rnd() * 6.28 }));

  // ---- fireflies
  const NF = 60;
  const fp = new Float32Array(NF * 3), fph = new Float32Array(NF);
  for (let i = 0; i < NF; i++) { const a = rnd() * 6.28, r = 1.4 + rnd() * 5.0; fp.set([Math.cos(a) * r, 0.3 + rnd() * (i % 3 ? 2.2 : 4.5), Math.sin(a) * r], i * 3); fph[i] = rnd() * 100; }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.BufferAttribute(fp, 3)); fg.setAttribute('aPh', new THREE.BufferAttribute(fph, 1));
  const flies = new THREE.Points(fg, new THREE.ShaderMaterial({
    uniforms: { uMask: rawUniforms.uMask, uTime: SHARED.uTime, uOn: fade },
    vertexShader: /* glsl */`attribute float aPh; uniform float uTime; varying float vA;
      void main(){ vec3 p = position + vec3(sin(uTime * 0.4 + aPh) * 0.5, sin(uTime * 0.7 + aPh * 1.3) * 0.25, cos(uTime * 0.5 + aPh) * 0.5);
        vA = 0.25 + 0.75 * pow(max(0.0, sin(uTime * 1.2 + aPh * 3.0)), 2.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = 2.0 + 18.0 / max(0.8, -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: MASK + /* glsl */`uniform float uOn; varying float vA;
      void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0); return; }
        float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard;
        float core = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(${glsl('gold', 1.1)} * vA * uOn * core * core * 1.6, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  flies.userData.raw = true; flies.frustumCulled = false; group.add(flies);

  // ---- glint: a camera-facing quad, drawn in the shader
  const glintMat = new THREE.ShaderMaterial({
    uniforms: { uMask: rawUniforms.uMask, uCol: { value: new THREE.Color() }, uK: { value: 0 } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: MASK + /* glsl */`uniform vec3 uCol; uniform float uK; varying vec2 vUv;
      void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0); return; }
        float r = length(vUv);
        float core = exp(-r * r * 40.0), halo = exp(-r * 5.0) * 0.35;
        float rays = (exp(-abs(vUv.x) * 60.0) + exp(-abs(vUv.y) * 60.0)) * (1.0 - r);
        gl_FragColor = vec4(uCol * (core * 2.0 + halo + max(rays, 0.0)) * uK, 1.0); }`,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  });
  const glint = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glintMat);
  glint.userData.raw = true; glint.frustumCulled = false; glint.renderOrder = 10; group.add(glint);
  let glintT = 1, glintDur = 0.5, glintSize = 0.75;

  const anchor = new THREE.Vector3();
  let fadeTo = 0, fadeRate = 1;
  return {
    group,
    glintMesh: glint,   // look v2 moves it in with the glyph effects, so it blooms
    // variant: 'Night' | 'Dawn' | 'Day' | 'Dusk' (DayNight.label)
    start({ variant, at, hilt }) {
      anchor.copy(at);
      glint.position.copy(hilt);
      const low = variant === 'Dawn' || variant === 'Dusk';
      clouds.forEach((m) => { m.visible = variant !== 'Night'; });
      cloudMat.uniforms.uTint.value.copy(low ? mixed('amber', 'bone', 0.55) : mixed('bone', 'moon', 0.3));
      cloudMat.uniforms.uShade.value.copy(low ? mixed('haze', 'dusk', 0.35).multiplyScalar(2.2) : lin('moon'));
      petals.visible = variant === 'Day';
      flies.visible = variant === 'Night';
      glintMat.uniforms.uCol.value.copy(variant === 'Night' ? mixed('moon', 'bone', 0.5) : mixed('gold', 'bone', 0.5));
      group.visible = true; fade.value = 1; fadeTo = 1;
    },
    glint(size = 0.75, dur = 0.5) { glintT = 0; glintDur = dur; glintSize = size; },
    fadeOut(sec = 1.5) { fadeTo = 0; fadeRate = 1 / sec; },
    update(dt, t, camera) {
      if (!group.visible) return;
      fade.value += Math.sign(fadeTo - fade.value) * Math.min(Math.abs(fadeTo - fade.value), dt * fadeRate);
      if (fade.value <= 0 && fadeTo === 0) { group.visible = false; return; }
      for (const m of clouds) {
        m.position.set(anchor.x + m.userData.off.x + t * 0.6, m.userData.off.y, anchor.z + m.userData.off.z);
        m.scale.set(m.userData.s * 1.8, m.userData.s, 1);
        m.lookAt(anchor.x, 0, anchor.z);
      }
      if (petals.visible) {
        const a = pA.array;
        P.forEach((q, i) => {
          q.y -= 0.35 * dt; q.x += (Math.sin(t * 1.7 + q.ph) * 0.5 + 0.4) * dt; q.z += Math.cos(t * 1.3 + q.ph) * 0.3 * dt; q.sp += dt * 3;
          if (q.y < 0.6) { q.y = 8; q.x = (rnd() - 0.5) * 9; q.z = (rnd() - 0.5) * 9; }
          a.set([anchor.x + q.x, anchor.y + q.y, anchor.z + q.z, q.sp], i * 4);
        });
        pA.needsUpdate = true;
      }
      flies.position.copy(anchor);
      // glint: a quick swell and fade
      glintT += dt / glintDur;
      const k = glintT < 1 ? Math.sin(Math.PI * glintT) : 0;
      glint.visible = k > 0;
      glintMat.uniforms.uK.value = k;
      glint.scale.setScalar(glintSize * (0.6 + 0.4 * k));
      glint.quaternion.copy(camera.quaternion);
    },
  };
}

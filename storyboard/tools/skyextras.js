import * as THREE from 'three';
import { rawUniforms } from '../../js/ascii.js';

// Prototype-only sky dressing for the "looking up" shot. None of this exists
// in the site yet; each piece maps to a proposed addition in intro.md:
//   clouds    - a few soft raw billboards high above the valley (day, tinted at dawn/dusk)
//   petals    - a local emitter of cherry petals drifting over the knight (day)
//   fireflies - a dense cluster hovering round the knight (night)
//   glint     - a star-shaped flare on the sword hilt that calls him over

const mask = /* glsl */`uniform float uMask;`;
const rnd = (() => { let s = 99; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

export function buildSkyExtras(scene, SHARED) {
  const group = new THREE.Group(); scene.add(group);

  // ---- clouds
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: { uMask: rawUniforms.uMask, uTime: SHARED.uTime, uTint: { value: new THREE.Color(1, 1, 1) }, uShade: { value: new THREE.Color(0.6, 0.66, 0.8) }, uAlpha: { value: 1 } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: mask + /* glsl */`uniform float uTime, uAlpha; uniform vec3 uTint, uShade; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * n(p); p *= 2.03; a *= 0.5; } return s; }
      void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0); return; }
        vec2 p = vUv - 0.5; float r = length(p * vec2(1.0, 1.6));
        float d = fbm(vUv * 4.0 + vec2(uTime * 0.01, 0.0));
        float a = smoothstep(0.42, 0.1, r + (0.5 - d) * 0.45) * smoothstep(0.5, 0.36, max(abs(p.x), abs(p.y))) * uAlpha;
        vec3 c = mix(uShade, uTint, smoothstep(0.35, 0.8, d + p.y * 0.6));
        gl_FragColor = vec4(c, a); }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const clouds = [];
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cloudMat);
    m.userData.raw = true; m.frustumCulled = false;
    { const az = (i / 9) * Math.PI * 2 + rnd() * 0.5, r = 70 + rnd() * 120; m.userData.off = new THREE.Vector3(Math.cos(az) * r, 90 + rnd() * 50, Math.sin(az) * r); }
    m.userData.s = 50 + rnd() * 60;
    group.add(m); clouds.push(m);
  }

  // ---- petals: instanced quads, falling and fluttering in a box round the knight
  const NP = 140;
  const pg = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(0.17, 0.13));
  const pA = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4); pA.setUsage(THREE.DynamicDrawUsage);
  pg.setAttribute('iP', pA); pg.instanceCount = NP;
  const petals = new THREE.Mesh(pg, new THREE.ShaderMaterial({
    uniforms: { uMask: rawUniforms.uMask, uLight: SHARED.uLight },
    vertexShader: /* glsl */`attribute vec4 iP; void main(){ float c = cos(iP.w), s = sin(iP.w);
      vec3 v = vec3(position.x * c - position.y * s * 0.4, position.y * c * 0.6, position.x * s + position.y * c * 0.5);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(v + iP.xyz, 1.0); }`,
    fragmentShader: mask + /* glsl */`uniform float uLight; void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
      gl_FragColor = vec4(vec3(1.0, 0.5, 0.68) * mix(1.0, uLight, 0.12), 1.0); }`,
    side: THREE.DoubleSide,
  }));
  petals.userData.raw = true; petals.frustumCulled = false; group.add(petals);
  const P = Array.from({ length: NP }, () => ({ x: (rnd() - 0.5) * 9, y: 2 + rnd() * 6, z: (rnd() - 0.5) * 9, ph: rnd() * 6.28, sp: rnd() * 6.28 }));

  // ---- fireflies: a local swarm, brighter and bigger than the valley's
  const NF = 60;
  const fp = new Float32Array(NF * 3), fph = new Float32Array(NF);
  for (let i = 0; i < NF; i++) { const a = rnd() * 6.28, r = 1.4 + rnd() * 5.0; fp.set([Math.cos(a) * r, 0.3 + rnd() * (i % 3 ? 2.2 : 4.5), Math.sin(a) * r], i * 3); fph[i] = rnd() * 100; }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.BufferAttribute(fp, 3)); fg.setAttribute('aPh', new THREE.BufferAttribute(fph, 1));
  const flies = new THREE.Points(fg, new THREE.ShaderMaterial({
    uniforms: { uMask: rawUniforms.uMask, uTime: SHARED.uTime, uOn: { value: 0 } },
    vertexShader: /* glsl */`attribute float aPh; uniform float uTime; varying float vA;
      void main(){ vec3 p = position + vec3(sin(uTime * 0.4 + aPh) * 0.5, sin(uTime * 0.7 + aPh * 1.3) * 0.25, cos(uTime * 0.5 + aPh) * 0.5);
        vA = 0.25 + 0.75 * pow(max(0.0, sin(uTime * 1.2 + aPh * 3.0)), 2.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = 2.0 + 18.0 / max(0.8, -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: mask + /* glsl */`uniform float uOn; varying float vA;
      void main(){ if (uMask > 0.5) { gl_FragColor = vec4(0.0); return; }
        float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard;
        float core = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vec3(1.0, 0.9, 0.45) * vA * uOn * (core * core * 1.6), 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  flies.userData.raw = true; flies.frustumCulled = false; group.add(flies);

  // ---- glint on the sword in the stone
  const gc = document.createElement('canvas'); gc.width = gc.height = 128;
  const g2 = gc.getContext('2d');
  const grd = g2.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.15, 'rgba(255,240,200,0.6)'); grd.addColorStop(1, 'rgba(255,220,160,0)');
  g2.fillStyle = grd; g2.fillRect(0, 0, 128, 128);
  g2.fillStyle = 'rgba(255,250,235,0.9)'; g2.fillRect(62, 0, 4, 128); g2.fillRect(0, 62, 128, 4);
  const glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(gc), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  glint.userData.raw = true; glint.visible = false; group.add(glint);

  let anchor = new THREE.Vector3(), knightRef = null;
  return {
    set(fx, knight, p) {
      knightRef = knight;
      anchor.set(knight.pos.x, knight.group.position.y, knight.pos.y);
      const day = p > 0.3 && p < 0.7, low = (p > 0.2 && p <= 0.3) || (p >= 0.7 && p < 0.8);
      clouds.forEach((m) => { m.visible = !!fx.clouds; });
      cloudMat.uniforms.uTint.value.set(low ? 0xffc79a : 0xffffff);
      cloudMat.uniforms.uShade.value.set(low ? 0x8a5a78 : 0x9fb0cc);
      petals.visible = !!fx.petals;
      flies.material.uniforms.uOn.value = fx.fireflies ? 1 : 0;
      flies.position.copy(anchor);
      glint.visible = !!fx.glint;
      if (fx.glint) { glint.position.set(...fx.glint.pos); glint.scale.setScalar(fx.glint.size || 0.9); }
    },
    update(dt, t) {
      for (const m of clouds) {
        m.position.set(anchor.x + m.userData.off.x + t * 0.6, m.userData.off.y, anchor.z + m.userData.off.z);
        m.scale.set(m.userData.s * 1.8, m.userData.s, 1);
        m.lookAt(anchor.x, 0, anchor.z);
      }
      const a = pA.array;
      P.forEach((q, i) => {
        q.y -= 0.35 * dt; q.x += (Math.sin(t * 1.7 + q.ph) * 0.5 + 0.4) * dt; q.z += Math.cos(t * 1.3 + q.ph) * 0.3 * dt; q.sp += dt * 3;
        if (q.y < 1.6) { q.y = 8; q.x = (rnd() - 0.5) * 9; }
        a.set([anchor.x + q.x, anchor.y + q.y, anchor.z + q.z, q.sp], i * 4);
      });
      pA.needsUpdate = true;
    },
  };
}

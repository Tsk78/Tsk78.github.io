// Idea 1, shan-shui "three distances": three far ranges stand behind the
// fells, each one paler and lower in contrast than the one in front, so the
// eye steps back plane by plane instead of jumping from the black ridge to
// the sky. One merged ring mesh (a draw call in the colour pass and one in
// the mask pass); it keeps its own colours through the glyph composite, like
// the sky, with a lit crest and fine glyph hatching along the slopes (violet and
// plum at dusk, blue-grey by day, dark blue under the moon; sky.js look).
import * as THREE from 'three';
import { rawMaterial, index } from '../glyphs.js';
import { fbm } from './place.js';

const CENTRE = [240, 180];   // the valley's middle (plan)
// radius from the centre (m), base and peak height, roughness, seed
const LAYERS = [
  { r: 560, h0: 130, h1: 230, f: 7.0, s: 3 },
  { r: 800, h0: 190, h1: 300, f: 5.0, s: 11 },
  { r: 960, h0: 230, h1: 360, f: 3.2, s: 23 },
];

export function makeRanges({ sky, mobile }) {
  const N = mobile ? 160 : 288;
  const pos = [], aL = [], aV = [], aS = [], idx = [];
  LAYERS.forEach((L, li) => {
    const a0 = pos.length / 3;
    const tops = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const u = Math.cos(a), w = Math.sin(a);
      // a ridged profile: fbm folded into peaks, looped round the ring
      const nx = u * L.f + L.s, ny = w * L.f - L.s;
      const ridge = 1 - Math.abs(fbm(nx, ny) * 2 - 1);
      tops.push(L.h0 + (L.h1 - L.h0) * (ridge * ridge * 0.8 + fbm(nx * 3.1, ny * 3.1) * 0.35));
    }
    const arc = (Math.PI * 2 * L.r) / N;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const u = Math.cos(a), w = Math.sin(a), top = tops[i];
      // the profile's slope here (rise over run along the ring): the hatching follows it
      const sl = (tops[Math.min(N, i + 1)] - tops[Math.max(0, i - 1)]) / (arc * 2);
      const x = CENTRE[0] + u * L.r, z = -(CENTRE[1] + w * L.r);
      pos.push(x, -80, z, x, top, z);
      aL.push(li, li); aV.push(0, 1); aS.push(sl, sl);
      if (i) { const b = a0 + (i - 1) * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aL', new THREE.Float32BufferAttribute(aL, 1));
  geo.setAttribute('aV', new THREE.Float32BufferAttribute(aV, 1));
  geo.setAttribute('aS', new THREE.Float32BufferAttribute(aS, 1));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const L = sky.look;
  const mat = rawMaterial({
    uniforms: { uHor: sky.uni.uHor, uFogC: sky.uni.uFogC, uTop: sky.uni.uTop, uRN: L.rN, uRF: L.rF, uGlow: L.glow, uKeyCol: L.uKeyCol, uSunD: L.uSunDir, uMoonD: L.uMoonDir, uSunK: L.uSun,
      uHatch: { value: [index('╱'), index('/'), index('╲'), index('\\'), index('│'), index('|'), index('-'), index("'")] } },
    side: THREE.DoubleSide, fog: false,
    vertexShader: /* glsl */`
      attribute float aL, aV, aS; varying float vL, vV, vS; varying vec3 vW;
      void main() { vL = aL; vV = aV; vS = aS; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uHor, uFogC, uTop, uRN, uRF, uGlow, uKeyCol, uSunD, uMoonD; uniform float uSunK; uniform float uHatch[8];
      varying float vL, vV, vS; varying vec3 vW;
      void main() {
        RM_MASK_CLEAR
        // near range darkest and most saturated, far range closest to the
        // horizon sky (aerial perspective), so each reads as its own plane
        float k = vL / 2.0;
        vec3 c = mix(uRN, uRF, k * 0.8);
        float el = vW.y;
        vec2 rel = vec2(vW.x - ${CENTRE[0].toFixed(1)}, -vW.z - ${CENTRE[1].toFixed(1)});
        float ang = atan(rel.y, rel.x), R = length(rel);
        // facets: a ridged noise across the face, lit on the side toward the sun or moon
        vec2 q = vec2(ang * R / 60.0, el / 45.0);
        float ridge = rmNoise(q * 1.0 + vL * 7.0) * 0.6 + rmNoise(q * 2.7 + 3.0) * 0.4;
        vec3 bd = normalize(mix(uMoonD, uSunD, uSunK));
        vec2 toB = normalize(vec2(bd.x, -bd.z));
        float facing = dot(normalize(rel), toB);            // >0: this face of the ring looks at the light (we see its back)
        float slopeSide = sign(vS + (ridge - 0.5) * 0.8);
        float lit = clamp(0.5 + 0.5 * slopeSide * (facing < 0.0 ? 1.0 : -1.0) * 0.8 + (ridge - 0.5) * 0.6, 0.0, 1.0);
        c *= 0.7 + 0.4 * lit;
        // the foot of each range sinks into haze, as a mist belt would cut it
        vec3 haze = mix(uFogC, uHor, 0.55);
        c = mix(haze, c, smoothstep(0.0, 90.0 + 40.0 * k, el) * (0.85 - 0.25 * k));
        // a lit crest: a hairline along the top edge, brighter toward the light
        float crest = 1.0 - smoothstep(0.0, 1.6 * fwidth(vV), 1.0 - vV);
        vec3 dir = normalize(vW - cameraPosition);
        float towardB = pow(max(0.0, dot(normalize(vec2(dir.x, dir.z)), normalize(vec2(bd.x, bd.z)))), 4.0);
        c += mix(vec3(0.5, 0.55, 0.75) * 0.06, uGlow * 0.5, towardB * uSunK) * crest * (1.0 - 0.5 * k);
        // fine glyph hatching over the whole face, along the slope: dense on
        // the near range, thinning with distance
        {
          vec2 cell = vec2(3.6 + 3.5 * vL, 5.8 + 5.0 * vL);   // (the near range densest: the reference's ridge is covered in marks)
          vec2 g = vec2(ang * R / cell.x, vW.y / cell.y);
          vec2 cid = floor(g), f = fract(g);
          float h = rmHash(cid + vL * 13.0), h2 = rmHash(cid + 5.7);
          float down = clamp(1.0 - vV, 0.0, 1.0);
          float s = mix(vS * 1.6, (h2 - 0.5) * 3.0, smoothstep(0.1, 0.8, down) * 0.6) + (ridge - 0.5) * 1.5;
          int gi = abs(s) < 0.25 ? (h2 < 0.5 ? 6 : 7) : abs(s) > 2.0 ? (h2 < 0.5 ? 4 : 5) : s > 0.0 ? (h2 < 0.6 ? 0 : 1) : (h2 < 0.6 ? 2 : 3);
          float on = step(0.12 + 0.25 * vL, h) * smoothstep(1.0, 0.75, vV);
          float ink = glyphG(uHatch[gi], vec2(f.x, 1.0 - f.y), g) * on;
          vec3 ic = mix(c * (1.5 + 1.2 * lit), vec3(0.92, 0.9, 0.98) * (0.45 + 0.45 * lit), 0.55 - 0.25 * k) + uKeyCol * 0.06 * lit;   // pale, near white on the near range
          c = mix(c, ic, ink * (0.8 - 0.35 * k) * smoothstep(0.0, 60.0, el));
        }
        gl_FragColor = vec4(c * uLight, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'ranges'; mesh.userData.raw = true; mesh.frustumCulled = false;
  // drawn before the sky dome (which then skips these pixels by depth), and
  // left out of the mask pass, so the composite draws no outline strokes on them
  mesh.renderOrder = -11; mesh.userData.noMask = true;
  return { mesh };
}

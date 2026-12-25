// Idea 1, shan-shui "three distances": three far ranges stand behind the
// fells, each one paler and lower in contrast than the one in front, so the
// eye steps back plane by plane instead of jumping from the black ridge to
// the stars. One merged ring mesh (a draw call in the colour pass and one in
// the mask pass); it keeps its own colours through the glyph composite, like
// the sky, with a thin moonlit crest and sparse dots that thin with distance.
import * as THREE from 'three';
import { rawMaterial, index } from '../glyphs.js';
import { fbm } from './place.js';

const CENTRE = [240, 180];   // the valley's middle (plan)
// radius from the centre (m), base and peak height, roughness, seed
const LAYERS = [
  { r: 640, h0: 140, h1: 230, f: 7.0, s: 3 },
  { r: 800, h0: 190, h1: 300, f: 5.0, s: 11 },
  { r: 960, h0: 230, h1: 360, f: 3.2, s: 23 },
];

export function makeRanges({ sky, mobile }) {
  const N = mobile ? 160 : 288;
  const pos = [], aL = [], aV = [], idx = [];
  LAYERS.forEach((L, li) => {
    const a0 = pos.length / 3;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const u = Math.cos(a), w = Math.sin(a);
      // a ridged profile: fbm folded into peaks, looped round the ring
      const nx = u * L.f + L.s, ny = w * L.f - L.s;
      const ridge = 1 - Math.abs(fbm(nx, ny) * 2 - 1);
      const top = L.h0 + (L.h1 - L.h0) * (ridge * ridge * 0.8 + fbm(nx * 3.1, ny * 3.1) * 0.35);
      const x = CENTRE[0] + u * L.r, z = -(CENTRE[1] + w * L.r);
      pos.push(x, -80, z, x, top, z);
      aL.push(li, li); aV.push(0, 1);
      if (i) { const b = a0 + (i - 1) * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aL', new THREE.Float32BufferAttribute(aL, 1));
  geo.setAttribute('aV', new THREE.Float32BufferAttribute(aV, 1));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const mat = rawMaterial({
    uniforms: { uHor: sky.uni.uHor, uFogC: sky.uni.uFogC, uTop: sky.uni.uTop },
    side: THREE.DoubleSide, fog: false,
    vertexShader: /* glsl */`
      attribute float aL, aV; varying float vL, vV; varying vec3 vW;
      void main() { vL = aL; vV = aV; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uHor, uFogC, uTop; varying float vL, vV; varying vec3 vW;
      void main() {
        RM_MASK_CLEAR
        // near range darkest, far range closest to the horizon sky (aerial perspective)
        // (darker than the lifted horizon band behind, so each reads as a silhouette)
        float k = vL / 2.0;
        vec3 sky = mix(uFogC, uHor, 0.6);
        vec3 c = mix(uFogC * 0.3, sky * 1.1, 0.15 + 0.55 * k);
        // the foot of each range sinks into haze, as a mist belt would cut it
        float el = vW.y;
        c = mix(sky * 1.15, c, smoothstep(10.0, 90.0 + 40.0 * k, el));
        // a moonlit crest: a hairline along the top edge
        float crest = 1.0 - smoothstep(0.0, 1.6 * fwidth(vV), 1.0 - vV);
        c += vec3(0.55, 0.6, 0.78) * crest * 0.05 * uNight * (1.0 - 0.6 * k);
        // sparse dots (far woods and scree), fewer on each range further off:
        // pale specks under the moon, dark specks by day
        {
          vec2 g = vec2(atan(vW.z + ${CENTRE[1].toFixed(1)}, vW.x - ${CENTRE[0].toFixed(1)}) * (150.0 - 30.0 * vL), vW.y / (6.0 + 2.0 * vL));
          float h = rmHash(floor(g) + vL * 13.0);
          float on = step(0.84 + 0.05 * vL, h) * smoothstep(0.95, 0.55, vV) * glyphG(${index('·').toFixed(1)}, fract(g), g);
          c = mix(c, c * 0.6, on * (1.0 - uNight));
          c += vec3(0.75, 0.8, 0.95) * on * 0.03 * uNight * (1.0 - 0.4 * k);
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

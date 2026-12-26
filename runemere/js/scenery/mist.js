// Idea 9, cinema (atmosphere in depth): cinematographers put haze in a set
// so each plane further back is a little veiled, and shan-shui painters
// leave bands of empty mist between hills. Long low banks of mist lie over
// the Mere, along the river valleys and in the hollows of the fells, and a
// broad belt cuts across the feet of the far slopes. Each bank is a soft
// veil printed with drifting ~ - = glyphs, faded where it meets the ground
// (a soft depth test), so it never shows a hard edge.
// One instanced draw in the glyph-effects layer. Desktop only: wide
// transparent quads are fill-rate the phones should keep for the world.
import * as THREE from 'three';
import { rawUniforms } from '../../../js/ascii.js';
import { glsl } from '../../../js/palette.js';
import { LAKE, RIVERS, WORLD } from '../geo.js';
import { GU, GLYPH_GLSL, glyphAtlas, index as gIndex } from '../glyphs.js';
import { rng } from './place.js';

export function makeMist({ placer, camera, sky }) {
  const r = rng(9090);
  const B = [];   // x, y(height), z, width | height, seed, alpha
  const bank = (x, y, up, w, h, a) => B.push([x, placer.height(x, y) + up, -y, w, h, r() * 100, a]);
  // the Mere: banks just above the water, staggered across it
  for (let i = 0; i < 9; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 0.75;
    const x = LAKE.cx + Math.cos(a) * LAKE.rx * d, y = LAKE.cy + Math.sin(a) * LAKE.ry * d;
    B.push([x, LAKE.level + 0.8 + r() * 1.2, -y, 40 + r() * 50, 3 + r() * 2.5, r() * 100, 0.8]);
  }
  // the river valleys
  for (const rv of Object.values(RIVERS)) {
    for (let i = 1; i < rv.pts.length; i += 2) {
      const [x, y] = rv.pts[i];
      if (x < -20 || x > WORLD.w + 40) continue;
      bank(x, y, 1.2, 22 + r() * 20, 2.5 + r() * 1.5, 0.6);
    }
  }
  // (the big banks in the fells' hollows and the belt over the far slopes
  // are gone: seen against the far ranges and the sky, which the soft depth
  // test can't see, they read as grey boxes that swung as the camera moved)
  for (let i = 0; i < 0; i++) {
    const a = r() * 6.283, out = 25 + r() * 95;
    const cx = 240 + Math.cos(a) * (300 + out), cy = 180 + Math.sin(a) * (230 + out);
    const x = Math.max(-130, Math.min(WORLD.w + 130, cx)), y = Math.max(-130, Math.min(WORLD.h + 130, cy));
    bank(x, y, 4 + r() * 10, 70 + r() * 90, 7 + r() * 8, 0.75);
  }
  const data = new Float32Array(B.length * 4), data2 = new Float32Array(B.length * 4);
  B.forEach((b, i) => { data.set(b.slice(0, 4), i * 4); data2.set([b[4], b[5], b[6], 0], i * 4); });
  const quad = new THREE.PlaneGeometry(1, 1); quad.translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index; geo.attributes.position = quad.attributes.position; geo.attributes.uv = quad.attributes.uv;
  geo.setAttribute('iA', new THREE.InstancedBufferAttribute(data, 4));
  geo.setAttribute('iB', new THREE.InstancedBufferAttribute(data2, 4));
  geo.instanceCount = B.length;
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...GU, tGlyph: { value: glyphAtlas() }, tSceneDepth: rawUniforms.tSceneDepth, uScreen: rawUniforms.uScreen,
      uNF: { value: new THREE.Vector2(camera.near, camera.far) }, uFogC: sky.uni.uFogC, uAmt: { value: 1 } },
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: /* glsl */`
      attribute vec4 iA, iB; varying vec2 vUv, vG; varying float vDepth, vA, vSeed;
      void main() {
        vec3 base = iA.xyz;
        vec3 toCam = cameraPosition - base; toCam.y = 0.0;
        vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + 1e-5);
        vec3 p = base + right * position.x * iA.w + vec3(0.0, position.y * iB.x, 0.0);
        vUv = uv; vA = iB.z; vSeed = iB.y;
        // glyph cells in metres along the bank, sized to the bank
        float cw = max(0.8, iA.w / 70.0);
        vG = vec2(position.x * iA.w / cw, position.y * iB.x / (cw * 1.4));
        vec4 mv = viewMatrix * vec4(p, 1.0); vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: GLYPH_GLSL + /* glsl */`
      uniform sampler2D tSceneDepth; uniform vec2 uScreen, uNF; uniform vec3 uFogC; uniform float uAmt;
      varying vec2 vUv, vG; varying float vDepth, vA, vSeed;
      float lin(float z) { float n = uNF.x, f = uNF.y; return 2.0 * n * f / (f + n - (z * 2.0 - 1.0) * (f - n)); }
      void main() {
        float sd = lin(texture2D(tSceneDepth, gl_FragCoord.xy / uScreen).x);
        // the fade into the ground widens with distance, where depth is coarse
        float soft = clamp((sd - vDepth) / (4.0 + vDepth * 0.06), 0.0, 1.0);
        if (soft <= 0.0) discard;
        // a soft band: thick in the middle, feathered at the ends and edges
        float prof = pow(sin(3.1416 * vUv.y), 1.6) * smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x);
        float drift = uTime * 0.25;
        float n = rmNoise(vec2(vG.x * 0.09 + drift + vSeed, vG.y * 0.35 + vSeed)) * 0.65 + rmNoise(vec2(vG.x * 0.27 - drift * 1.7, vG.y * 0.8 - vSeed)) * 0.35;
        float dens = smoothstep(0.35, 0.8, n) * prof;
        // the near banks thin out, so the reader walks through them, not into a wall
        dens *= smoothstep(6.0, 22.0, vDepth);
        vec2 g = vec2(vG.x + drift * 1.4, vG.y);
        float h = rmHash(floor(g) + vSeed);
        float gi = h < 0.5 ? ${gIndex('~').toFixed(1)} : h < 0.8 ? ${gIndex('-').toFixed(1)} : ${gIndex('=').toFixed(1)};
        float gl = step(0.45, dens + h * 0.25) * glyphG(gi, vec2(fract(g.x), 1.0 - fract(g.y)), g);
        vec3 veil = mix(uFogC, ${glsl('moon')}, 0.12 + 0.18 * uNight);
        vec3 ink = mix(${glsl('moon')}, ${glsl('bone')}, 0.4) * (0.1 + 0.06 * uNight);
        // mostly the drifting glyphs, with only a breath of veil, so a bank
        // never shows as a flat grey shape
        float a = (dens * dens * 0.08 + gl * dens * 0.55) * vA * soft * soft * uAmt;
        vec3 col = mix(veil * 1.6, ink, gl);
        gl_FragColor = vec4(col, a);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'mist-banks'; mesh.frustumCulled = false; mesh.userData.raw = true; mesh.userData.glyphFx = true;
  return { fx: [mesh], count: B.length, uniforms: mat.uniforms };
}

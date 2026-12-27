// Idea 10, game environment art (detail hand-off between levels of detail):
// the glyph grass is a tile that follows the reader and ends about 40 m out,
// so beyond it the meadows went bare. A sparse layer of larger tufts (v Y ^
// ! glyphs) covers every meadow of the valley and takes over just where the
// grass fades, so the texture carries on into the middle distance and only
// thins with the fog. A few are wildflowers in the blossom tint by day.
// One instanced draw in the glyph-effects layer; placement reads the same
// density field as the grass (0 on paths, water, rock and landmarks).
import * as THREE from 'three';
import { rawUniforms } from '../../../js/ascii.js';
import { glsl } from '../../../js/palette.js';
import { WORLD } from '../geo.js';
import { GU, GLYPH_GLSL, glyphAtlas, index as gIndex } from '../glyphs.js';
import { rng } from './place.js';

export function makeTufts({ placer, field, mobile, tile, look }) {
  const r = rng(31337);
  const N = mobile ? 4000 : 14000;
  // the grass field's density (CPU copy of the half-float texture), else our own test
  let dens = null;
  if (field && field.tex && field.tex.image && field.tex.image.data) {
    const img = field.tex.image, d = img.data, fh = THREE.DataUtils.fromHalfFloat;
    dens = (x, y) => {
      const i = Math.floor(((x - field.x0) / field.w) * img.width), j = Math.floor(((y - field.y0) / field.h) * img.height);
      if (i < 0 || j < 0 || i >= img.width || j >= img.height) return 0;
      return fh(d[(j * img.width + i) * 4 + 1]);
    };
  }
  const strokes = ['v', 'v', 'Y', '^', '!', "'", 'v', 'i'].map(gIndex), flower = gIndex('*');
  const A = new Float32Array(N * 4), Bv = new Float32Array(N * 4);
  let n = 0;
  for (let k = 0; k < N * 6 && n < N; k++) {
    const x = 2 + r() * (WORLD.w - 4), y = 2 + r() * (WORLD.h - 4);
    const dv = dens ? dens(x, y) : (placer.ok(x, y, { path: 1, slope: 0.3, landmark: 0 }) ? 0.8 : 0);
    if (r() > dv) continue;
    // never on the path or a landmark's threshold (the field's 2 m texels blur that edge)
    if (field && field.paths && field.paths.bareGap(x, y) < 0.8) continue;
    const fl = r() < 0.14;
    A.set([x, placer.height(x, y) - 0.04, -y, (0.32 + r() * 0.36) * (fl ? 0.7 : 1)], n * 4);
    Bv.set([fl ? flower : strokes[Math.floor(r() * strokes.length)], r(), fl ? 1 : 0, 0], n * 4);
    n++;
  }
  const quad = new THREE.PlaneGeometry(1, 1, 1, 1); quad.translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index; geo.attributes.position = quad.attributes.position; geo.attributes.uv = quad.attributes.uv;
  geo.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4));
  geo.setAttribute('iB', new THREE.InstancedBufferAttribute(Bv, 4));
  geo.instanceCount = n;
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...GU, tGlyph: { value: glyphAtlas() }, tSceneDepth: rawUniforms.tSceneDepth, uScreen: rawUniforms.uScreen,
      uReader: { value: new THREE.Vector3() }, uTile: { value: tile }, uBright: { value: 1 },
      uGrass: look.grass, uTip: look.tip, uFlower: look.hedge },
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: /* glsl */`
      attribute vec4 iA, iB; uniform vec3 uReader; uniform float uTile, uTime; uniform vec2 uScreen;
      varying vec2 vUv; varying float vGi, vH, vDepth, vFade, vFl, vR;
      void main() {
        vec3 base = iA.xyz;
        float rd = length(base.xz - uReader.xz);
        // take over where the grass tile fades (36 % to 50 % of its width)
        vFade = smoothstep(uTile * 0.33, uTile * 0.47, rd);
        vec3 toCam = cameraPosition - base; toCam.y = 0.0;
        vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + 1e-5);
        float h = iA.w;
        float d0 = -(viewMatrix * vec4(base, 1.0)).z;
        // no smaller than ~3 px tall, so far tufts stay whole glyphs instead of flicker
        float px = 2.0 * d0 / (projectionMatrix[1][1] * uScreen.y);
        h = max(h, 3.0 * px);
        float sway = sin(base.x * 0.11 + base.z * 0.07 + uTime * 1.3) * 0.08 * position.y;
        vec3 p = base + right * (position.x * h * 0.45 + sway * h) + vec3(0.0, position.y * h, 0.0);
        vUv = uv; vGi = iB.x; vH = position.y; vFl = iB.z; vR = iB.y;
        vec4 mv = viewMatrix * vec4(p, 1.0); vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
        if (vFade < 0.01 || vDepth > 320.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: GLYPH_GLSL + /* glsl */`
      uniform sampler2D tSceneDepth; uniform vec2 uScreen; uniform float uBright; uniform vec3 uGrass, uTip, uFlower;
      varying vec2 vUv; varying float vGi, vH, vDepth, vFade, vFl, vR;
      void main() {
        if (gl_FragCoord.z > texture2D(tSceneDepth, gl_FragCoord.xy / uScreen).x + 1e-5) discard;
        float a = glyph(vGi, vec2(vUv.x, 1.0 - vUv.y));
        if (a < 0.3) discard;
        // the time of day's grass (sky.js look): warm green and gold at dusk, teal under the moon
        vec3 c = uGrass * (0.15 + 0.3 * vH) + uTip * smoothstep(0.4, 1.0, vH) * (0.35 + 0.3 * vR);
        // wildflowers: the autumn reds and oranges, half-lit by night
        c = mix(c, uFlower * (1.1 + 0.5 * vR) * (1.0 - 0.5 * uNight), vFl);
        // the far field sinks into the dark like the rest of the floor
        c *= uBright * (1.0 - 0.75 * smoothstep(60.0, 220.0, vDepth));
        gl_FragColor = vec4(rmFog(c, vDepth), a * vFade);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'tufts'; mesh.frustumCulled = false; mesh.userData.raw = true; mesh.userData.glyphFx = true;
  return { fx: [mesh], count: n, uniforms: mat.uniforms };
}

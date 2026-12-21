// Glyph grass (plan §1.3, §8.3 C): one stroke glyph per blade (| / \ ! i),
// instanced in a square tile that wraps around the reader, so the same
// instances always cover the ground nearby. Each blade reads the ground
// height and a grass density (0 on paths, water, rock and landmarks) from
// the terrain's field texture. Drawn after the glyph composite (RM.fxScene),
// depth-tested by hand against the scene, so blades never add outline strokes.
import * as THREE from 'three';
import { rawUniforms } from '../../js/ascii.js';
import { GU, GLYPH_GLSL, glyphAtlas, index as gIndex } from './glyphs.js';

export function makeGrass({ field, count = 40000, tile = 80 }) {
  const quad = new THREE.PlaneGeometry(1, 1, 1, 2); quad.translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index; geo.attributes.position = quad.attributes.position; geo.attributes.uv = quad.attributes.uv;
  const seed = new Float32Array(count * 4);
  const strokes = ['|', '|', '/', '\\', 'ı', '│', '|', "'", '/', '|'].map(gIndex);
  for (let i = 0; i < count; i++) {
    seed[i * 4] = Math.random(); seed[i * 4 + 1] = Math.random(); seed[i * 4 + 2] = Math.random();
    seed[i * 4 + 3] = strokes[Math.floor(Math.random() * strokes.length)];
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  geo.instanceCount = count;
  const uni = {
    ...GU, tGlyph: { value: glyphAtlas() },
    tField: { value: field.tex }, uField: { value: new THREE.Vector4(field.x0, field.y0, field.w, field.h) },
    uCenter: { value: new THREE.Vector2() }, uTile: { value: tile }, uReader: { value: new THREE.Vector3() },
    uBase: { value: new THREE.Color(0x3f4a44) }, uTip: { value: new THREE.Color(0x8f8e7f) }, uBright: { value: 1 },
    tSceneDepth: rawUniforms.tSceneDepth, uScreen: rawUniforms.uScreen,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: /* glsl */`
      uniform sampler2D tField; uniform vec4 uField; uniform vec2 uCenter; uniform float uTile, uTime; uniform vec3 uReader;
      attribute vec4 aSeed;
      varying vec2 vUv; varying float vGi, vH, vFade, vLit, vDepth;
      float h1(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        vec2 off = (fract(aSeed.xy - uCenter / uTile + 0.5) - 0.5) * uTile;
        vec2 wxz = uCenter + off;
        vec2 fuv = vec2((wxz.x - uField.x) / uField.z, (-wxz.y - uField.y) / uField.w);
        vec4 f = texture2D(tField, fuv);
        float dist = length(off);
        float dens = f.g * step(0.0, fuv.x) * step(fuv.x, 1.0) * step(0.0, fuv.y) * step(fuv.y, 1.0);
        vFade = smoothstep(uTile * 0.5, uTile * 0.36, dist);
        float keep = step(aSeed.z, dens) * step(0.01, vFade);
        float hgt = (0.2 + 0.38 * h1(aSeed.x * 91.7)) * (0.55 + 0.6 * dens) * keep;
        float wid = hgt * 0.55;      // a glyph keeps its proportions (cells are 1:1.6)
        // billboard around the vertical axis
        vec3 base = vec3(wxz.x, f.r - 0.03, wxz.y);
        vec3 toCam = cameraPosition - base; toCam.y = 0.0;
        vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + 1e-5);
        float y = position.y;
        // wind: a slow wave across the valley plus flutter; the reader parts the grass
        float wv = sin(wxz.x * 0.11 + wxz.y * 0.07 + uTime * 1.3) * 0.5 + sin(uTime * 3.1 + aSeed.y * 40.0) * 0.15;
        vec2 bend = vec2(0.8, 0.35) * wv * 0.22;
        vec2 away = wxz - uReader.xz; float ad = length(away);
        bend += normalize(away + 1e-4) * smoothstep(1.4, 0.2, ad) * 0.45;
        vec3 p = base + right * position.x * wid + vec3(bend.x * y * y * hgt, y * hgt, bend.y * y * y * hgt);
        vUv = uv; vGi = aSeed.w; vH = y;
        vLit = smoothstep(7.0, 0.0, length(p - uReader));
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
        if (keep < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: GLYPH_GLSL + /* glsl */`
      uniform sampler2D tSceneDepth; uniform vec2 uScreen; uniform vec3 uBase, uTip; uniform float uBright;
      varying vec2 vUv; varying float vGi, vH, vFade, vLit, vDepth;
      void main() {
        if (gl_FragCoord.z > texture2D(tSceneDepth, gl_FragCoord.xy / uScreen).x + 1e-5) discard;
        float a = glyph(vGi, vec2(vUv.x, 1.0 - vUv.y));
        if (a < 0.3) discard;
        // dark at the root, only the tips catch light (plan: the grass layer)
        vec3 c = mix(uBase * 0.25, uTip, pow(vH, 2.2)) * uBright * (0.55 + vLit * 1.6) * (0.35 + 0.65 * vFade);
        c += vec3(1.0, 0.6, 0.25) * vLit * vLit * 0.12 * vH;
        gl_FragColor = vec4(rmFog(c, vDepth), a * vFade);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.name = 'grass';
  mesh.userData.raw = true; mesh.userData.glyphFx = true;
  return {
    mesh,
    update(focus) { uni.uCenter.value.set(focus.x, focus.z); uni.uReader.value.copy(focus); },
    uniforms: uni,
  };
}

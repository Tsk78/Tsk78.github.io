import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// The Tinker's body: a man in a tailcoat and top hat (models/life/tinker.glb,
// built by tools/npc/tinker from MakeHuman's CC0 base mesh, face targets and
// suit; see models/life/CREDITS.txt). The mesh is skinned to the same rig as
// the other townsfolk (assets/knight/body.glb: same bone names and rest
// pose), so that file's walk, wave and point clips drive him as they are. The
// joints are his own, though (a man's shoulders, upper arm and neck, an elbow
// that rests a little bent: tools/npc/tinker/skeleton.py); the clips only turn
// bones, so they carry over.
//
// One material draws all of him from one atlas. A vertex colour says what each
// surface is, and the shader takes it from there:
//   r  cloth: a twill weave bumped into the normal (it fades with distance)
//             and a soft rim of fuzz against the light
//   g  skin:  light wraps past the terminator and comes back warm (blood under
//             the skin), with a soft sheen at grazing angles. The head (skin and
//             hair) also reads a second, small texture laid over its part of
//             the atlas (tinker_skin_*.webp): the slopes of a height field in
//             r and g (pores, the lines of a face near fifty, single strands of
//             hair, brow and moustache) and roughness in b (an oily brow and
//             nose, drier cheeks). Its mipmaps average the slopes away, so the
//             detail fades with distance by itself.
//   b  gloss: polished leather, the wet of the eye (which also carries a
//             small catchlight), the hat's silk plush (about a half: a soft
//             sheen); 1 is metal (the watch chain)
// The hat is its own rigid mesh on the head bone, so it can be tipped.
//
//   const t = await loadTinker({ mobile });   // { root, hat (its pivot), head, material, lift, crown }

const here = (p) => new URL(p, import.meta.url).href;
export const TINKER_FILES = { model: here('../../models/life/tinker.glb'), atlas1k: here('../../models/life/tinker_1k.webp'), atlas2k: here('../../models/life/tinker_2k.webp'),
  skin1k: here('../../models/life/tinker_skin_1k.webp'), skin2k: here('../../models/life/tinker_skin_2k.webp') };

export function tinkerMaterial(map, skin = null, rect = [0.5, 0, 0.5, 0.79], gmax = 0.8) {
  // (a little of his own colour stays after dark, as the other townsfolk keep theirs)
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.88, metalness: 0, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.07 });
  m.name = 'npc_tinker';
  const uSkin = { value: skin }, uSkinRect = { value: new THREE.Vector4(...rect) }, uSkinK = { value: skin ? gmax * 2 : 0 };
  m.userData.tk = { uSkin, uSkinRect, uSkinK };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTkSkin: uSkin, uTkSkinRect: uSkinRect, uTkSkinK: uSkinK });
    sh.vertexShader = 'attribute vec4 aMask; varying vec3 vTkMask; varying vec3 vTkP;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vTkMask = aMask.rgb; vTkP = position * length(modelMatrix[0].xyz);`);
    sh.fragmentShader = `varying vec3 vTkMask; varying vec3 vTkP;
      uniform sampler2D uTkSkin; uniform vec4 uTkSkinRect; uniform float uTkSkinK;
      vec3 tkSkin = vec3(0.5, 0.5, 0.56);     // the head's detail texel: slope along u, slope along v, roughness
      float tkHead = 0.0;
      // a 2/1 twill: diagonal ribs crossed by the weft, about 1.3 mm a thread
      float tkWeave(vec3 p) {
        vec2 q = vec2(p.x + p.z * 0.8, p.y) * 4800.0;
        return 0.6 * sin(q.x + q.y) + 0.4 * sin(q.x * 0.5 - q.y * 1.5);
      }
` + sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        tkHead = step(0.05, vTkMask.g) * step(0.001, uTkSkinK);
        if (uTkSkinK > 0.0) tkSkin = texture2D(uTkSkin, (vMapUv - uTkSkinRect.xy) / uTkSkinRect.zw).rgb;    // (read outside the branch on his mask: its mip level needs whole derivatives)
        roughnessFactor = mix(roughnessFactor, 0.52, vTkMask.g);
        roughnessFactor = mix(roughnessFactor, tkSkin.b, tkHead);
        roughnessFactor = mix(roughnessFactor, 0.14, vTkMask.b);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = step(0.97, vTkMask.b);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        // silk plush (the hat, gloss about a half) is black first: a low warm sun must not turn it to copper
        material.specularColor *= 1.0 - 0.65 * step(0.45, vTkMask.b) * step(vTkMask.b, 0.55);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (tkHead > 0.5) {
          // pores, lines and strands: the surface leans by the stored slopes along the atlas's u and v
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          vec2 dux = dFdx(vMapUv), duy = dFdy(vMapUv);
          float uvd = dux.x * duy.y - duy.x * dux.y;
          if (abs(uvd) > 1e-14) {
            vec3 tu = (dpx * duy.y - dpy * dux.y) / uvd, tv = (dpy * dux.x - dpx * duy.x) / uvd;
            tu -= normal * dot(normal, tu); tv -= normal * dot(normal, tv);
            vec2 sl = (tkSkin.rg - 0.5) * uTkSkinK;
            // (texels smaller than a pixel average their slopes away in the mipmaps: the detail fades by itself)
            normal = normalize(normal - sl.x * normalize(tu) - sl.y * normalize(tv));
          }
        }
        if (vTkMask.r > 0.02) {
          // the weave, as a bump; gone once a thread is under a pixel
          float tkFade = 1.0 - smoothstep(0.25, 0.9, fwidth(vTkP.y) * 4800.0 / 6.2832);
          if (tkFade > 0.0) {
            float tkH = tkWeave(vTkP);
            vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
            vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
            float det = dot(dpx, r1);
            vec3 grad = sign(det) * (dFdx(tkH) * r1 + dFdy(tkH) * r2);
            normal = normalize(abs(det) * normal - 0.00016 * vTkMask.r * tkFade * grad);
          }
        }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          float tkNV = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          float tkRim = pow(1.0 - tkNV, 3.0);
          #if NUM_DIR_LIGHTS > 0
          if (vTkMask.g > 0.01) {
            for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
              float nl = dot(normal, directionalLights[i].direction);
              float wrap = clamp((nl + 0.5) / 1.5, 0.0, 1.0);
              // what the skin scatters: mostly past the terminator, and red
              vec3 sc = (wrap - clamp(nl, 0.0, 1.0)) * vec3(0.9, 0.3, 0.18) + wrap * (1.0 - wrap) * vec3(0.3, 0.05, 0.0);
              reflectedLight.directDiffuse += vTkMask.g * sc * directionalLights[i].color * diffuseColor.rgb * RECIPROCAL_PI * 0.8;
            }
          }
          #endif
          reflectedLight.indirectDiffuse *= 1.0 + tkRim * (0.7 * vTkMask.g + 1.1 * vTkMask.r);
          if (vTkMask.b > 0.9 && vTkMask.b < 0.96) {
            // the eye is wet: it carries a small bright window of whatever light there is, up and to one side
            vec3 tkH = normalize(normalize(vec3(-0.4, 0.22, 0.9)) + normalize(vViewPosition));
            float tkC = pow(max(dot(normal, tkH), 0.0), 260.0) * 7.0 + pow(max(dot(normal, tkH), 0.0), 30.0) * 0.15;
            vec3 tkAmb = irradiance;
            #if NUM_DIR_LIGHTS > 0
            for (int i = 0; i < NUM_DIR_LIGHTS; i++) tkAmb += directionalLights[i].color * 0.4;
            #endif
            reflectedLight.directSpecular += tkC * tkAmb * RECIPROCAL_PI;
          }
        }`);
  };
  m.customProgramCacheKey = () => 'tinker';
  return m;
}

// Call after the world's surface glyphs have been put on his material
// (RM.glyph.apply / surfaceGlyphs, at density 1: the hero's tier). He is printed
// like the hero, finer glyphs over his own colours, but the ground under the
// glyphs keeps nearly all of his lit colour and the ink is held back, so the
// weave, the silk and the leather still read as what they are; skin and eyes
// are left unprinted (at night the print's ink is brighter than a face in
// shadow, and speckled it) and his hair mostly so, so a face stays a face. His atlas
// packs every surface at its own scale, so the glyphs are laid by position,
// not by uv.
export function tinkerGlyphs(material, { base = 0.9, ink = 0.55, skin = 1, hair = 0.6 } = {}) {
  const x = material; if (!x.userData.sg || x.userData.tkGlyphs) return;
  x.userData.tkGlyphs = true;
  x.userData.sgu.value = 0;
  const prev = x.onBeforeCompile;
  x.onBeforeCompile = (sh, r) => {
    prev(sh, r);
    sh.uniforms.uSgBase = { value: base }; sh.uniforms.uSgInk = { value: 0.8 }; sh.uniforms.uSgInkBr = { value: ink };
    let f = sh.fragmentShader.replace('if (uSgOn > 0.5) {', 'vec3 tkPre = gl_FragColor.rgb;\n      if (uSgOn > 0.5) {');
    const end = f.lastIndexOf('}');
    f = f.slice(0, end) + `  if (uSgOn > 0.5) gl_FragColor.rgb = mix(gl_FragColor.rgb, tkPre, clamp(max(${skin.toFixed(2)} * smoothstep(0.3, 0.9, vTkMask.g), ${hair.toFixed(2)} * smoothstep(0.0, 0.1, vTkMask.g)) + ${skin.toFixed(2)} * step(0.9, vTkMask.b) * step(vTkMask.b, 0.96), 0.0, 1.0));\n}` + f.slice(end + 1);
    sh.fragmentShader = f;
  };
  const key = x.customProgramCacheKey(); x.customProgramCacheKey = () => key + '|tk';
  x.needsUpdate = true;
}

// { root (the rig and both meshes, in the rig's bind space), hat, body, material, lift, crown }
export async function loadTinker({ mobile = false, manager } = {}) {
  const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
  const tex = new THREE.TextureLoader(manager);
  const [g, map, skin] = await Promise.all([loader.loadAsync(TINKER_FILES.model), tex.loadAsync(mobile ? TINKER_FILES.atlas1k : TINKER_FILES.atlas2k),
    tex.loadAsync(mobile ? TINKER_FILES.skin1k : TINKER_FILES.skin2k).catch(() => null)]);    // (without it he is only smoother)
  map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = mobile ? 2 : 8;
  if (skin) { skin.flipY = false; skin.colorSpace = THREE.NoColorSpace; skin.anisotropy = mobile ? 2 : 4; }
  const ex0 = g.scene.userData || {}, sk = ex0.skin || {};
  const material = tinkerMaterial(map, skin, sk.rect, sk.gmax);
  const root = g.scene; root.name = 'tinker_rig';
  let body = null, hat = null;
  root.traverse((m) => {
    if (!m.isMesh) return;
    const geo = m.geometry;
    if (geo.attributes.color) { geo.setAttribute('aMask', geo.attributes.color); geo.deleteAttribute('color'); }
    m.material = material; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    if (m.isSkinnedMesh) { body = m; m.name = 'tinker_body'; } else { hat = m; m.name = 'tinker_hat'; }
  });
  // the hat rides the head bone (the rig is still in its bind pose here), on a
  // pivot at the middle of its brim, so tipping it turns it about the brow
  const head = root.getObjectByName('Cabeca');
  root.updateMatrixWorld(true);
  let pivot = null;
  if (head && hat) {
    const box = new THREE.Box3().setFromObject(hat);
    pivot = new THREE.Group(); pivot.name = 'tinker_hat_pivot';
    pivot.position.set((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
    root.add(pivot); pivot.updateMatrixWorld(true);
    pivot.attach(hat); head.attach(pivot);
  }
  const ex = g.scene.userData || {};
  return { root, body, hat: pivot, head, material, lift: ex.lift || 0, crown: ex.headTop || 1.68, height: ex.height || 1.82 };
}

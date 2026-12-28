// Colour and personality for the landmark buildings
// (docs/plans/runemere-buildings). The models came in as dark, grey atlases;
// behind the glyph pass they read as near-black masses printed in bone. Two
// things change that, both cheap:
//
// 1. Each material gets a colour grade in place (no new materials, so the
//    stand-in -> full texture swap in js/lite.js still lines up): its texture's
//    value runs through a three-stop gradient of the building's own colours,
//    up-facing faces above a height take a roof gradient, green texels moss,
//    and strongly coloured texels (lacquer, paint) keep their hue. The surface
//    glyphs then take the part's own hue for their ink (as the hero's do), so
//    a terracotta roof prints terracotta strokes, not white ones. Window glass
//    and other emitters glow brighter as the night comes in.
// 2. A few dressing props per building - banners and awnings, flower boxes,
//    crates, paper lanterns, signs, washing lines, rune rings, smoke - all in
//    four instanced draws for the whole valley (cloth, solid, round, glyph fx).
//
// Everything is placed in each model's own frame (the manifest's space, the
// same as its anchors), once the model has loaded.
import * as THREE from 'three';
import { rawUniforms } from '../../../js/ascii.js';
import { GU, GLYPH_GLSL, glyphAtlas, index as gIndex } from '../glyphs.js';
import { toWorld, PLOTS } from '../geo.js';
import { dayLift } from '../landmarks.js';

const C = (hex) => new THREE.Color(hex);   // sRGB hex -> linear working colour

// ------------------------------------------------------------ the palettes
// g: [dark, mid, light] gradient for the texture's value; k: how much of it
// replaces the texture; lv: the texture's value range stretched over it;
// keep: saturated texels keep their own colour; roof: { y: [from, to] metres
// above the base, g, k } for up-facing faces; moss: [colour, k] for green
// texels; ink / hue / base / own: glyph ink mix, how much the ink takes the
// part's hue, the surface under the glyphs, and how much of the lit colour
// takes the part's hue; glow: [day, night] emissive scale; em: emissive colour.
const STONE_WARM = [0x3a2620, 0x9a7458, 0xd8b088];
// inkBr: the glyphs' brightness (SG.inkBr is 1.3): bright, warm ink washes out to cream through the
// tone mapping, so pale walls print a little dimmer and keep their hue
const DEF = { k: 0.85, lv: [0.12, 0.62], keep: 0.6, ink: 0.7, hue: 0.85, base: 0.34, own: 0.5, inkBr: 0.95, nlift: 0.07 };
// nlift: a little of the part's colour as light at night (moonlit, so the buildings read as colour, not black)
const PAL = {
  // the arch: warm sandstone; its runes are its emission and stay readable
  A: { '*': { g: [0x4a2e20, 0xb07a48, 0xe8c088], k: 0.72, inkBr: 0.9, ink: 0.6, hue: 0.85, base: 0.34 } },
  // Hearthstead, the showpiece: terracotta roof, cream plaster, oxblood timber,
  // honey stone, green ivy and warm windows
  B: {
    thatch: { g: [0x4a1006, 0xb83c18, 0xf07030], k: 0.97, lv: [0.1, 0.55], ink: 0.85, hue: 0.95, base: 0.42, own: 0.65 },
    plaster: { g: [0x8a5a36, 0xe0b878, 0xf8dca8], k: 0.92, inkBr: 0.75, ink: 0.62, hue: 0.85, base: 0.4, own: 0.55 },
    timber: { g: [0x260a04, 0x7a2814, 0xc05a2a], k: 0.95, ink: 0.8, hue: 0.95, base: 0.4, own: 0.6 },
    stone: { g: [0x3a2418, 0xa06e40, 0xe0b070], k: 0.88, ink: 0.7, hue: 0.9, base: 0.36, own: 0.55, moss: [0x5a8a2a, 0.8] },
    iron: { g: [0x1e1620, 0x4a3a48, 0xa88a58], k: 0.8, ink: 0.55 },
    leaf: { g: [0x1a4410, 0x3e9a22, 0xa8e050], k: 0.97, ink: 0.85, hue: 1, own: 0.7 },
    glow: { em: 0xffa040, glow: [0.45, 0.95] },
  },
  // Guild Row: warm plaster and timber; each hall's roof takes its own colour (SHOP)
  C: {
    guild_atlas: { g: [0x22140c, 0x7a5434, 0xb89060], k: 0.8, inkBr: 0.8, base: 0.3, keep: 0.85, roof: { y: [4.6, 5.6], g: [0x301008, 0xb04a2a, 0xe0804a], k: 1 }, shops: true, ink: 0.68, base: 0.36 },
    cobbles: { g: [0x2e2626, 0x7a6a60, 0xb8a088], k: 0.6, ink: 0.45, base: 0.3 },
    bunting_red: { g: [0x601008, 0xe0391c, 0xff8050], k: 1, lv: [0, 0.6], ink: 0.9, hue: 1 },
    bunting_bone: { g: [0x806030, 0xffcf5a, 0xfff0b0], k: 1, lv: [0, 0.8], ink: 0.85, hue: 1 },
  },
  // Chronicle Tower: scholarly - honeyed limestone, a verdigris copper roof, lit windows
  D: {
    chronicle_tower: { g: [0x2a1610, 0x8a5a3a, 0xc08850], k: 0.9, hue: 0.95, inkBr: 0.8, base: 0.28, keep: 0.7, roof: { y: [30, 32.5], g: [0x0a3434, 0x1e9a86, 0x7ae0c4], k: 1 }, moss: [0x2aa08a, 0.7], ink: 0.72, base: 0.34 },
    window_glass: { em: 0xffb050, glow: [0.6, 1.6] },
    lamp_glow: { em: 0xffb24a, glow: [0.6, 1.5] },
  },
  // the Moonring: cool silver and violet stone, a moon motif over the altar
  E: { moonring: { g: [0x2a1e50, 0x8a78d0, 0xd8d4ff], k: 0.9, ink: 0.8, hue: 0.95, base: 0.36, own: 0.6, moss: [0x4a6ac0, 0.6], glow: [0.8, 1.6], nlift: 0.18 } },
  // Beacon Keep: honey-grey stone, red and gold heraldry, a lit brazier
  F: {
    beacon_keep: { g: [0x281a14, 0x86603a, 0xb89058], k: 0.9, hue: 0.95, inkBr: 0.8, base: 0.28, keep: 0.75, roof: { y: [25.5, 27], g: [0x3a1a10, 0x8a4a2a, 0xd08a50], k: 0.6 }, moss: [0x5a7a3a, 0.6], ink: 0.7, base: 0.34 },
    heraldry: { g: [0x5a0a08, 0xd0281c, 0xffc860], k: 0.55, keep: 1, lv: [0.05, 0.8], ink: 0.9, hue: 1, base: 0.45, own: 0.7 },
    window_glass: { em: 0xffa848, glow: [0.6, 1.6] },
  },
  // Inkhold: ink-blue ruin, moss in the cracks, teal runes
  ink: { inkhold: { g: [0x0a0e2e, 0x2a3a88, 0x6a8ad0], k: 0.92, lv: [0.15, 0.75], ink: 0.85, hue: 0.95, base: 0.3, own: 0.65, moss: [0x2a8a5a, 0.9], nlift: 0.12 } },
  // the drowned bell's isle: green-grey stone, vermilion timbers, a bronze bell
  isle: {
    isle: { g: [0x163a32, 0x4a8a74, 0x9ad0b0], k: 0.9, inkBr: 0.8, base: 0.28, keep: 0.6, moss: [0x5a9a3a, 0.85], ink: 0.75, hue: 0.95, base: 0.34,
      red: { from: 0xa08a68, g: [0x5a0e08, 0xd03a1c, 0xff8a50], k: 0.85 } },
    bell: { g: [0x3a2008, 0xb07a2a, 0xffd070], k: 0.95, ink: 0.9, hue: 1, own: 0.7 },
  },
  // Koi Bridge: vermilion lacquer, dark timber, warm lanterns
  koi: {
    lacquer: { g: [0x5a0a06, 0xe0391c, 0xff8a50], k: 0.85, keep: 0.9, ink: 0.9, hue: 1, own: 0.7, base: 0.45 },
    timber: { g: [0x2a1208, 0x7a4424, 0xc0804a], k: 0.85, ink: 0.7 },
    stone: { g: STONE_WARM, k: 0.75, moss: [0x4a8a3a, 0.7] },
    iron: { g: [0x1a1a1e, 0x4a4040, 0xa08a60], k: 0.7 },
    glow: { em: 0xffb24a, glow: [0.7, 1.6] },
  },
};
// Guild Row's eight halls, each its own colour (roof, awning, banner, sign)
const SHOP = [0xe0391c, 0x2a9a88, 0xffb24a, 0x5a5ab8, 0xd8705e, 0x4f8a3a, 0x8a2a78, 0x3a7ad6];

// ------------------------------------------------- material colour grade
const GRADE_VS = ['#include <begin_vertex>', `#include <begin_vertex>
  vBgW = (modelMatrix * vec4(transformed, 1.0)).xyz; vBgN = normalize(mat3(modelMatrix) * objectNormal);`];
const GRADE_FS = /* glsl */`
  {
    vec3 t = diffuseColor.rgb;
    float L = sqrt(max(dot(t, vec3(0.299, 0.587, 0.114)), 0.0));
    L = clamp((L - uBgLv.x) / (uBgLv.y - uBgLv.x), 0.0, 1.0);
    vec3 g = L < 0.5 ? mix(uBgLo, uBgMid, L * 2.0) : mix(uBgMid, uBgHi, L * 2.0 - 1.0);
    float mx = max(t.r, max(t.g, t.b)), mn = min(t.r, min(t.g, t.b));
    float sat = (mx - mn) / max(mx, 1e-4);
    float h = vBgW.y - uBgY0;
    #ifdef BG_ROOF
      float roof = smoothstep(0.35, 0.7, vBgN.y) * smoothstep(uBgRoofY.x, uBgRoofY.y, h) * uBgRoofK;
      vec3 rMid = uBgRMid;
      #ifdef BG_SHOPS
        // the nearest hall's own colour
        float bd = 1e9; vec3 sc = uBgRMid;
        for (int i = 0; i < 8; i++) { vec2 d = vBgW.xz - uBgShopP[i]; float dd = dot(d, d); if (dd < bd) { bd = dd; sc = uBgShopC[i]; } }
        rMid = sc;
        // the plaster (the atlas's light texels) is painted in it, the timber keeps its brown
        float wall = smoothstep(0.45, 0.75, L) * (1.0 - roof);
        g = mix(g, mix(sc * 0.75, uBgHi, 0.25), wall * 0.85);
      #endif
      float Lr = clamp(L * 1.4 + 0.3, 0.0, 1.0);   // roofs are dark in the atlases: lift them into the colour
      vec3 gr = Lr < 0.5 ? mix(uBgRLo * (rMid / max(max(rMid.r, max(rMid.g, rMid.b)), 1e-3)), rMid * 0.75, Lr * 2.0) : mix(rMid * 0.75, uBgRHi, (Lr * 2.0 - 1.0) * 0.3);
      g = mix(g, gr, roof);
    #endif
    #ifdef BG_MOSS
      float green = smoothstep(0.04, 0.16, (t.g - max(t.r, t.b)) / max(mx, 1e-3));
      g = mix(g, uBgMoss * (0.45 + 0.9 * L), green * uBgMossK);
    #endif
    #ifdef BG_RED
      // texels near a reference colour (the isle's timbers) take a second gradient
      float near = 1.0 - smoothstep(0.06, 0.16, length(sqrt(t) - uBgRedRef));
      g = mix(g, L < 0.5 ? mix(uBgRedLo, uBgRedMid, L * 2.0) : mix(uBgRedMid, uBgRedHi, L * 2.0 - 1.0), near * uBgRedK);
    #endif
    float keep = smoothstep(0.35, 0.7, sat) * uBgKeep;
    vec3 own = t * (1.6 + 0.6 * sat);
    diffuseColor.rgb = mix(mix(t, g, uBgK), own, keep);
  }`;
// the glyph ink and the surface under it take the part's own hue (as the hero's: main.js HERO_HUE)
const HUE = ['vec3 hue = outgoingLight / max(mx, 1e-4);', `vec3 hue = mix(outgoingLight / max(mx, 1e-4), diffuseColor.rgb / max(max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), 1e-4), uBgHue);
        outgoingLight = mix(outgoingLight, hue * lum * 1.15, uBgOwn);`];

function shopUniforms() {
  const P = [], Cc = [];
  PLOTS.forEach((p, i) => { const w = toWorld(p.x, p.y, 0); P.push(new THREE.Vector2(w.x, w.z)); Cc.push(C(SHOP[i % SHOP.length])); });
  while (P.length < 8) { P.push(new THREE.Vector2(1e5, 1e5)); Cc.push(C(SHOP[0])); }
  return { uBgShopP: { value: P.slice(0, 8) }, uBgShopC: { value: Cc.slice(0, 8) } };
}

export function gradeMaterial(mat, spec, y0) {
  if (!mat || mat.userData.rmBld) return;
  const s = { ...DEF, ...spec };
  const U = {
    uBgLo: { value: C(s.g ? s.g[0] : 0) }, uBgMid: { value: C(s.g ? s.g[1] : 0) }, uBgHi: { value: C(s.g ? s.g[2] : 0) },
    uBgLv: { value: new THREE.Vector2(...s.lv) }, uBgK: { value: s.g ? s.k : 0 }, uBgKeep: { value: s.keep }, uBgY0: { value: y0 },
    uBgRoofY: { value: new THREE.Vector2(...(s.roof ? s.roof.y : [0, 1])) }, uBgRoofK: { value: s.roof ? s.roof.k : 0 },
    uBgRLo: { value: C(s.roof ? s.roof.g[0] : 0) }, uBgRMid: { value: C(s.roof ? s.roof.g[1] : 0) }, uBgRHi: { value: C(s.roof ? s.roof.g[2] : 0) },
    uBgMoss: { value: C(s.moss ? s.moss[0] : 0) }, uBgMossK: { value: s.moss ? s.moss[1] : 0 },
    uBgRedRef: { value: s.red ? new THREE.Vector3(...C(s.red.from).toArray().map(Math.sqrt)) : new THREE.Vector3() },
    uBgRedLo: { value: C(s.red ? s.red.g[0] : 0) }, uBgRedMid: { value: C(s.red ? s.red.g[1] : 0) }, uBgRedHi: { value: C(s.red ? s.red.g[2] : 0) }, uBgRedK: { value: s.red ? s.red.k : 0 },
    uBgHue: { value: s.hue }, uBgOwn: { value: s.own }, uBgNLift: { value: s.nlift }, uBgGlow: { value: new THREE.Vector2(...(s.glow || [1, 1])) },
    uSgInk: { value: s.ink }, uSgBase: { value: s.base }, uSgInkBr: { value: s.inkBr },
    ...(s.shops ? shopUniforms() : {}),
  };
  if (s.em !== undefined && mat.emissive) mat.emissive.set(s.em);
  const defs = [s.g && 'BG_GRADE', s.roof && 'BG_ROOF', s.shops && 'BG_SHOPS', s.moss && 'BG_MOSS', s.red && 'BG_RED', s.glow && 'BG_GLOW'].filter(Boolean);
  mat.userData.rmBld = U;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    const sgU = { uSgInk: U.uSgInk, uSgBase: U.uSgBase, uSgInkBr: U.uSgInkBr };
    Object.assign(sh.uniforms, U);
    if (!mat.userData.sg) { delete sh.uniforms.uSgInk; delete sh.uniforms.uSgBase; delete sh.uniforms.uSgInkBr; } else Object.assign(sh.uniforms, sgU);
    const head = defs.map((d) => `#define ${d}\n`).join('') + `uniform vec3 uBgLo, uBgMid, uBgHi, uBgRLo, uBgRMid, uBgRHi, uBgMoss, uBgRedRef, uBgRedLo, uBgRedMid, uBgRedHi; uniform vec2 uBgLv, uBgRoofY, uBgGlow;
      uniform float uBgK, uBgKeep, uBgY0, uBgRoofK, uBgMossK, uBgRedK, uBgHue, uBgOwn, uBgNLift, uNight;
      ${s.shops ? 'uniform vec2 uBgShopP[8]; uniform vec3 uBgShopC[8];' : ''}
      varying vec3 vBgW; varying vec3 vBgN;\n`;
    sh.uniforms.uNight = GU.uNight;
    sh.vertexShader = 'varying vec3 vBgW; varying vec3 vBgN;\n' + sh.vertexShader.replace(...GRADE_VS);
    let fs = head + sh.fragmentShader;
    if (s.g) fs = fs.replace('#include <map_fragment>', '#include <map_fragment>\n' + GRADE_FS).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * uBgNLift * uNight;');
    if (s.glow) fs = fs.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= mix(uBgGlow.x, uBgGlow.y, uNight) * (0.94 + 0.06 * sin(dot(vBgW, vec3(1.3, 0.7, 2.1)) + uBgY0));');
    if (mat.userData.sg) fs = fs.replace(...HUE);
    sh.fragmentShader = fs;
  };
  const key = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  const tag = '|bld:' + defs.join(',') + (mat.userData.sg ? ':sg' : '');
  mat.customProgramCacheKey = () => key() + tag;
  mat.needsUpdate = true;
}

function gradeSlot(slot) {
  const pal = PAL[slot.id];
  if (!pal || !slot.modelRoot) return;
  const y0 = slot.modelRoot.getWorldPosition(new THREE.Vector3()).y;
  const seen = new Set();
  slot.modelRoot.traverse((m) => {
    if (!m.isMesh) return;
    for (const mat of [].concat(m.material)) {
      if (!mat || seen.has(mat)) continue;
      seen.add(mat);
      const spec = pal[mat.name] || pal['*'];
      if (spec) gradeMaterial(mat, spec, y0);
    }
  });
}

// ------------------------------------------------------------------ props
// Four instanced meshes for the whole valley, filled as the models arrive.
const CAP = { cloth: 160, solid: 260, round: 360, fx: 700 };

function clothMesh() {
  const g = new THREE.PlaneGeometry(1, 1, 2, 6).translate(0, -0.5, 0);   // hangs from its top edge
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
  mat.name = 'bld_cloth';
  const m = new THREE.InstancedMesh(g, mat, CAP.cloth);
  // aCloth: sway amplitude (m), phase, stripe count (0: plain), stripe colour index
  m.geometry.setAttribute('aCloth', new THREE.InstancedBufferAttribute(new Float32Array(CAP.cloth * 4), 4));
  m.geometry.setAttribute('aCol2', new THREE.InstancedBufferAttribute(new Float32Array(CAP.cloth * 3), 3));
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = GU.uTime;
    sh.vertexShader = 'uniform float uTime; attribute vec4 aCloth; attribute vec3 aCol2; varying vec3 vCol2; varying vec2 vCuv; varying float vStripes;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float hang = -position.y;   // 0 at the top edge, 1 at the hem
      float w = sin(uTime * 1.7 + aCloth.y + position.x * 2.0) * 0.6 + sin(uTime * 2.9 + aCloth.y * 1.3) * 0.4;
      transformed.z += w * aCloth.x * hang * hang;
      transformed.x += sin(uTime * 1.1 + aCloth.y) * aCloth.x * 0.3 * hang;
      vCol2 = aCol2; vCuv = uv; vStripes = aCloth.z;`);
    sh.fragmentShader = 'varying vec3 vCol2; varying vec2 vCuv; varying float vStripes;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      if (vStripes > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vCol2, step(0.5, fract(vCuv.x * vStripes)));
      else if (vStripes < -0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vCol2, step(0.78, vCuv.y) + step(vCuv.y, 0.1));   // a border at top and hem`);
  };
  mat.customProgramCacheKey = () => 'bldcloth';
  return m;
}
function solidMesh() {
  const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);   // origin at the base
  g.deleteAttribute('uv');
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true });
  mat.name = 'bld_solid';
  mat.customProgramCacheKey = () => 'bldsolid';
  return new THREE.InstancedMesh(g, mat, CAP.solid);
}
function roundMesh(mobile) {
  const g = new THREE.IcosahedronGeometry(0.5, mobile ? 0 : 1);   // (phones: 20 triangles a blossom, not 80)
  g.deleteAttribute('uv');
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true });
  mat.name = 'bld_round';
  const m = new THREE.InstancedMesh(g, mat, CAP.round);
  // aGlow: paper lanterns light up at night (emissive in their own colour)
  m.geometry.setAttribute('aGlow', new THREE.InstancedBufferAttribute(new Float32Array(CAP.round), 1));
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRmNightR = GU.uNight;
    sh.vertexShader = 'attribute float aGlow; varying float vGlow;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGlow = aGlow;');
    sh.fragmentShader = 'uniform float uRmNightR; varying float vGlow;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vGlow * (0.25 + 1.6 * uRmNightR);');
  };
  mat.customProgramCacheKey = () => 'bldround';
  return m;
}

// glyph sprites: lantern halos, runes, rune rings, smoke puffs, water lanterns
// kind (iA.z): 0 glow (halo + core glyph), 1 rune (pulses), 2 orbit (iB: radius,
// speed, tilt), 3 smoke (iB: rise height, period), 4 floating lantern (bobs)
function fxMesh() {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index; geo.attributes.position = quad.attributes.position; geo.attributes.uv = quad.attributes.uv;
  const att = (n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(CAP.fx * n), n); a.setUsage(THREE.StaticDrawUsage); return a; };
  geo.setAttribute('iPos', att(4)); geo.setAttribute('iA', att(4)); geo.setAttribute('iB', att(4)); geo.setAttribute('iCol', att(4));
  geo.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...GU, tGlyph: { value: glyphAtlas() }, tSceneDepth: rawUniforms.tSceneDepth, uScreen: rawUniforms.uScreen },
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec4 iPos, iA, iB, iCol; uniform vec2 uScreen; uniform float uTime, uNight;
      varying vec2 vUv; varying float vDepth, vGi, vKind, vA, vHalo; varying vec3 vCol;
      void main() {
        vec3 p = iPos.xyz; float seed = iPos.w, kind = iA.z, size = iA.y, a = 1.0;
        if (kind > 1.5 && kind < 2.5) {   // orbit
          float ang = seed + uTime * iB.y;
          p += vec3(cos(ang) * iB.x, sin(ang * 2.0 + seed) * iB.z, sin(ang) * iB.x);
          a = 0.75 + 0.25 * sin(uTime * 1.3 + seed * 3.0);
        } else if (kind > 2.5 && kind < 3.5) {   // smoke
          float t = fract(uTime / iB.y + seed);
          p += vec3(sin(t * 5.0 + seed * 7.0) * 0.25 + t * t * iB.z, t * iB.x, cos(t * 4.0 + seed * 5.0) * 0.25 + t * t * iB.w);
          size *= 0.6 + 1.6 * t;
          a = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.4, 1.0, t));
        } else if (kind > 3.5) {   // floating lantern
          p.y += sin(uTime * 0.9 + seed * 4.0) * 0.06;
          p.x += sin(uTime * 0.13 + seed) * 0.4; p.z += cos(uTime * 0.11 + seed * 2.0) * 0.4;
        } else if (kind > 0.5) {   // rune
          a = 0.7 + 0.3 * sin(uTime * 1.1 + seed * 2.3);
        }
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        float px = 2.0 * d / (projectionMatrix[1][1] * uScreen.y);
        float s = max(size, 4.0 * px);
        vec4 cc = projectionMatrix * vec4(mv.xy, mv.z + min(0.6, size), 1.0);
        mv.xy += position.xy * s;
        vUv = uv; vDepth = d; vGi = iA.x; vKind = kind; vHalo = iA.w;
        // iCol.w: 0 always on, 1 night only (lanterns), 0.5 brighter at night
        float night = mix(1.0, mix(0.35 + 0.65 * uNight, uNight, step(0.75, iCol.w)), step(0.25, iCol.w));
        vA = a * night; vCol = iCol.rgb;
        gl_Position = projectionMatrix * mv;
        gl_Position.z = cc.z / cc.w * gl_Position.w;
      }`,
    fragmentShader: GLYPH_GLSL + /* glsl */`
      uniform sampler2D tSceneDepth; uniform vec2 uScreen;
      varying vec2 vUv; varying float vDepth, vGi, vKind, vA, vHalo; varying vec3 vCol;
      void main() {
        if (gl_FragCoord.z > texture2D(tSceneDepth, gl_FragCoord.xy / uScreen).x + 1e-5) discard;
        vec2 c = vUv - 0.5;
        float r = length(c) * 2.0;
        float inner = 1.0 - vHalo * 0.5;   // with a halo the glyph keeps the middle part
        vec2 f = c / inner + 0.5;
        float g = (abs(c.x) < inner * 0.5 && abs(c.y) < inner * 0.5) ? glyph(vGi, vec2(f.x, 1.0 - f.y)) : 0.0;
        float halo = exp(-r * r * 5.0) * 0.4 * vHalo;
        vec3 col = vCol * (g * 1.6 + halo) * vA * uLight;
        if (dot(col, col) < 1e-6) discard;
        gl_FragColor = vec4(rmFog(col, vDepth * 0.6), 1.0);
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.name = 'bld-fx'; m.frustumCulled = false; m.userData.raw = true; m.userData.glyphFx = true;
  return m;
}

class Props {
  constructor({ scene, fxScene, glyphs, mobile }) {
    this.mobile = mobile;
    this.cloth = clothMesh(); this.solid = solidMesh(); this.round = roundMesh(mobile); this.fx = fxMesh();
    for (const m of [this.cloth, this.solid, this.round]) {
      m.count = 0; m.userData.landmark = true; m.userData.scenery = true; m.receiveShadow = true;
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(m.instanceMatrix.count * 3), 3);
      m.frustumCulled = false;   // spread over the whole valley; one draw each
      scene.add(m);
    }
    this.solid.castShadow = !mobile; this.cloth.castShadow = !mobile;
    this.cloth.name = 'bld-cloth'; this.solid.name = 'bld-solid'; this.round.name = 'bld-round';
    fxScene.add(this.fx);
    for (const m of [this.cloth, this.solid, this.round]) dayLift(m, 0.6);
    for (const m of [this.cloth, this.solid, this.round]) {   // a little of their own colour as light, so dusk leaves no black blobs
      const prev = m.material.onBeforeCompile;
      // (cloth more: an awning's underside is in its own shade, and printed nothing but black)
      const k = m === this.cloth ? '0.4' : '0.16';
      m.material.onBeforeCompile = (sh, r) => { prev.call(m.material, sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * ' + k + ';'); };
    }
    glyphs(this.cloth, { cell: 0.03, density: 0.8 });
    glyphs(this.solid, { cell: 0.035, density: 0.75 });
    glyphs(this.round, { cell: 0.03, density: 0.75 });
    for (const m of [this.cloth, this.solid, this.round]) gradeMaterial(m.material, { hue: 0.95, own: 0.8, ink: 0.85, base: 0.6 }, 0);
    this.nFx = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3(); this._e = new THREE.Euler();
  }
  // local transform in a frame (the model's), as a world matrix
  mat(frame, p, s, yaw = 0, pitch = 0, roll = 0) {
    this._e.set(pitch, yaw, roll, 'YXZ');
    this._m.compose(this._v.set(...p), this._q.setFromEuler(this._e), this._s.set(...s));
    return frame ? this._m.premultiply(frame) : this._m;
  }
  push(mesh, M, col) {
    const i = mesh.count;
    if (i >= mesh.instanceMatrix.count) return -1;
    mesh.setMatrixAt(i, M); mesh.setColorAt(i, C(col));
    mesh.count = i + 1;
    mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
    return i;
  }
  box(frame, p, s, col, yaw = 0, pitch = 0, roll = 0) { return this.push(this.solid, this.mat(frame, p, s, yaw, pitch, roll), col); }
  ball(frame, p, s, col, glow = 0) {
    const i = this.push(this.round, this.mat(frame, p, typeof s === 'number' ? [s, s, s] : s), col);
    if (i >= 0) { const a = this.round.geometry.attributes.aGlow; a.setX(i, glow); a.needsUpdate = true; }
    return i;
  }
  // a hanging cloth: top edge centre at p, w x h; sway in metres at the hem
  cloth_(frame, p, w, h, col, { yaw = 0, pitch = 0, sway = 0.12, stripes = 0, col2 = col, phase = Math.random() * 6 } = {}) {
    const i = this.push(this.cloth, this.mat(frame, p, [w, h, 1], yaw, pitch), col);
    if (i < 0) return i;
    const a = this.cloth.geometry.attributes.aCloth, b = this.cloth.geometry.attributes.aCol2, c2 = C(col2);
    a.setXYZW(i, sway, phase, stripes, 0); b.setXYZ(i, c2.r, c2.g, c2.b); a.needsUpdate = true; b.needsUpdate = true;
    return i;
  }
  // a glyph sprite at world point P (see fxMesh for kinds)
  glyph(P, { ch = 'o', size = 0.3, kind = 0, halo = 0, col = 0xffb24a, k = 1, night = 0, b = [0, 0, 0, 0], seed = Math.random() * 6.28 } = {}) {
    if (this.nFx >= CAP.fx) return;
    const g = this.fx.geometry, i = this.nFx++;
    const cc = C(col).multiplyScalar(k);
    g.attributes.iPos.setXYZW(i, P.x, P.y, P.z, seed);
    g.attributes.iA.setXYZW(i, typeof ch === 'number' ? ch : gIndex(ch), size, kind, halo);
    g.attributes.iB.setXYZW(i, ...b);
    g.attributes.iCol.setXYZW(i, cc.r, cc.g, cc.b, night);
    for (const n of ['iPos', 'iA', 'iB', 'iCol']) g.attributes[n].needsUpdate = true;
    g.instanceCount = this.nFx;
  }
}

// ------------------------------------------------------- dressing helpers
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const RUNES = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛉᛋᛏ';
const rune = (i) => RUNES[((i % RUNES.length) + RUNES.length) % RUNES.length];
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// A paper lantern on a short bracket: body (round, glows at night) and a halo
function paperLantern(P, F, p, col = 0xe0391c, size = 0.42) {
  P.ball(F, p, [size, size * 1.25, size], col, 1);
  P.box(F, [p[0], p[1] + size * 0.6, p[2]], [size * 0.55, 0.06, size * 0.55], 0x2a1a14);
  P.box(F, [p[0], p[1] - size * 0.68, p[2]], [size * 0.5, 0.05, size * 0.5], 0x2a1a14);
  P.glyph(V(...p).applyMatrix4(F), { ch: 'o', size: size * 2.2, halo: 1, col: 0xffa040, k: 0.9, night: 1 });
}
// A flower box: a planter with a row of blossoms, along local X
function flowerBox(P, F, p, len, yaw, cols, rnd) {
  P.box(F, p, [len, 0.26, 0.34], 0x6a3a1e, yaw);
  const n = Math.max(3, Math.round(len / 0.22));
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n - 0.5, dz = (rnd() - 0.5) * 0.14;
    const x = p[0] + c * u * len + s * dz, z = p[2] - s * u * len + c * dz;
    P.ball(F, [x, p[1] + 0.34 + rnd() * 0.08, z], 0.34 + rnd() * 0.12, i % 3 === 1 ? 0x5aa832 : cols[Math.floor(rnd() * cols.length)]);
  }
}
function crates(P, F, p, yaw, rnd, n = 3) {
  for (let i = 0; i < n; i++) {
    const s = 0.5 + rnd() * 0.25, top = i === n - 1 && n > 2;
    P.box(F, [p[0] + (top ? 0.2 : i * 0.7 * Math.cos(yaw)), p[1] + (top ? 0.62 : 0), p[2] + (top ? 0 : -i * 0.7 * Math.sin(yaw))], [s, s, s], [0x8a5a30, 0x7a4a26, 0x9a6a3a][i % 3], yaw + (rnd() - 0.5) * 0.4);
  }
}
// a washing line between two posts with cloths pegged on it (local points a, b)
function washingLine(P, F, a, b, cols, rnd) {
  const dx = b[0] - a[0], dz = b[2] - a[2], L = Math.hypot(dx, dz), yaw = Math.atan2(-dz, dx);
  for (const q of [a, b]) P.box(F, [q[0], q[1], q[2]], [0.1, 2.0, 0.1], 0x5a3a22);
  P.box(F, [(a[0] + b[0]) / 2, a[1] + 1.9, (a[2] + b[2]) / 2], [L, 0.025, 0.025], 0xd8c8a8, yaw);
  const n = Math.max(2, Math.floor(L / 0.9));
  for (let i = 0; i < n; i++) {
    const u = (i + 0.6) / (n + 0.2);
    const w = 0.45 + rnd() * 0.3, h = 0.5 + rnd() * 0.4;
    P.cloth_(F, [a[0] + dx * u, a[1] + 1.88, a[2] + dz * u], w, h, cols[i % cols.length], { yaw, sway: 0.1, stripes: i % 2 ? 0 : 5, col2: 0xe8dcc4 });
  }
}
// a small rune sign on a post: a board and three runes on it
function runeSign(P, F, p, yaw, board, glyphCol, seed = 0) {
  P.box(F, [p[0], p[1], p[2]], [0.1, 1.3, 0.1], 0x4a2e1a, yaw);
  P.box(F, [p[0], p[1] + 1.05, p[2]], [0.9, 0.42, 0.06], board, yaw);
  const fx = Math.cos(yaw), fz = -Math.sin(yaw), nx = Math.sin(yaw), nz = Math.cos(yaw);
  for (let i = 0; i < 3; i++) {
    const u = (i - 1) * 0.26;
    P.glyph(V(p[0] + fx * u + nx * 0.06, p[1] + 1.26, p[2] + fz * u + nz * 0.06).applyMatrix4(F), { ch: rune(seed + i * 5), size: 0.22, kind: 1, col: glyphCol, k: 1.1, night: 0.5, seed: seed + i });
  }
}
// a ring of runes orbiting a centre (world point)
function runeRing(P, c, r, n, col, { speed = 0.08, size = 0.5, tilt = 0, k = 1.2, night = 0.5, start = 0 } = {}) {
  for (let i = 0; i < n; i++) P.glyph(c, { ch: rune(start + i * 3), size, kind: 2, col, k, night, b: [r, speed, tilt, 0], seed: (i / n) * Math.PI * 2 });
}
function smoke(P, c, n = 10, { rise = 5, period = 7, drift = [0.6, 0.3], col = 0xc8bca8, k = 0.4, size = 0.45 } = {}) {
  for (let i = 0; i < n; i++) P.glyph(c, { ch: '()~so.:'[i % 7], size, kind: 3, col, k, b: [rise, period, drift[0], drift[1]], seed: i / n });
}

// ----------------------------------------------------- per-building dress
// F: the model's frame (modelRoot.matrixWorld); coordinates in its own space
const DRESS = {
  // Hearthstead: the showpiece (front +Z, door at [2.1, 0, 3.4], chimney at [-5.3, 9.1, -0.3])
  B(P, F, slot, rnd) {
    const FL = [0xff8fc8, 0xffcf5a, 0xe0391c, 0xffffff, 0xd8705e, 0xb05ad8];
    // flower boxes under the front windows and along the side
    flowerBox(P, F, [-2.6, 1.05, 3.62], 1.6, 0, FL, rnd);
    flowerBox(P, F, [-0.2, 1.05, 3.62], 1.2, 0, FL, rnd);
    flowerBox(P, F, [5.15, 1.0, 1.2], 1.4, Math.PI / 2, FL, rnd);
    // planters by the door, a bench, barrels, crates, a firewood stack
    for (const [x, z] of [[1.0, 4.4], [3.3, 4.4]]) {
      P.box(F, [x, 0, z], [0.5, 0.45, 0.5], 0x9a4a24);
      for (let i = 0; i < 5; i++) P.ball(F, [x + (rnd() - 0.5) * 0.3, 0.6 + rnd() * 0.25, z + (rnd() - 0.5) * 0.3], 0.36 + rnd() * 0.1, i % 2 ? 0x5aa832 : FL[Math.floor(rnd() * FL.length)]);
    }
    crates(P, F, [6.2, 0, 3.6], 0.3, rnd, 3);
    P.box(F, [-0.7, 0, 4.25], [1.5, 0.42, 0.45], 0x8a5430);   // bench
    for (let i = 0; i < 6; i++) P.box(F, [-6.4, 0.18 + Math.floor(i / 3) * 0.32, 2.2 + (i % 3) * 0.32 + (i > 2 ? 0.16 : 0)], [1.4, 0.3, 0.3], i % 2 ? 0x8a5030 : 0xa06438);   // firewood
    // paper lanterns at the door and the porch corner
    paperLantern(P, F, [1.25, 2.55, 3.95], 0xe0391c);
    paperLantern(P, F, [3.0, 2.55, 3.95], 0xffb24a);
    // a pennant on the ridge and a hanging sign by the door
    P.box(F, [4.6, 6.2, 0], [0.07, 2.2, 0.07], 0x3a2416);
    P.cloth_(F, [4.75, 8.3, 0], 1.0, 0.6, 0xe0391c, { yaw: Math.PI / 2, pitch: 0, sway: 0.15, stripes: -1, col2: 0xffcf5a });
    P.box(F, [4.4, 2.6, 3.9], [0.9, 0.06, 0.06], 0x3a2416);
    P.cloth_(F, [4.6, 2.57, 3.92], 0.62, 0.5, 0x2a9a88, { sway: 0.05, stripes: -1, col2: 0xffcf5a });
    P.glyph(V(4.6, 2.3, 3.98).applyMatrix4(F), { ch: 'ᚺ', size: 0.32, kind: 1, col: 0xffcf5a, k: 1.2, night: 0.5 });
    runeSign(P, F, [6.0, 0, 5.4], 0.2, 0x6a3a1e, 0xffcf5a, 3);
    // a washing line off the west gable
    washingLine(P, F, [-6.2, 0, -1.6], [-9.6, 0, 2.4], [0xffffff, 0x3a7ad6, 0xe0391c, 0xffcf5a, 0xff8fc8], rnd);
    // the vegetable patch by the mill race: rows of greens and pumpkins
    for (let i = 0; i < 4; i++) P.ball(F, [7.5 + i * 0.7, 0.2, -2.4 + rnd() * 0.3], [0.5, 0.36, 0.5], 0xff7a2e);
    // climbing roses at the front corners
    for (const x of [-4.95, 4.95]) for (let i = 0; i < 9; i++) P.ball(F, [x + (rnd() - 0.5) * 0.3, 0.3 + i * 0.28, 3.55 + rnd() * 0.15], 0.3 + rnd() * 0.12, i % 3 ? 0x5aa832 : (x < 0 ? 0xff8fc8 : 0xe0391c));
    // window glow spilling out at night
    for (const p of [[-2.6, 2.2, 3.7], [-0.2, 2.2, 3.7], [5.1, 2.2, 1.2]]) P.glyph(V(...p).applyMatrix4(F), { ch: '·', size: 1.6, halo: 1, col: 0xffa040, k: 0.6, night: 1 });
  },
  // Guild Row: each hall's awning, banner, sign and goods in its colour
  C(P, F, slot, rnd) {
    const L = slot.anchors.light;   // the lanterns by each door (world)
    const inv = new THREE.Matrix4().copy(F).invert();
    const bodies = [];
    slot.modelRoot.traverse((m) => { const k = /P(\d)_body/.exec(m.name); if (k) bodies[+k[1] - 1] = new THREE.Box3().setFromObject(m); });
    // the halls' own centres for the roof colours (geo.js's plots are only close)
    slot.modelRoot.traverse((m) => { const U = m.material && m.material.userData && m.material.userData.rmBld; if (U && U.uBgShopP) bodies.forEach((bx, i) => { if (bx && i < 8) { const c = bx.getCenter(new THREE.Vector3()); U.uBgShopP.value[i].set(c.x, c.z); } }); });
    const ray = new THREE.Raycaster();
    L.forEach((a, i) => {
      const b = bodies[i];
      if (!b) return;
      const col = SHOP[i % SHOP.length];
      const ctr = b.getCenter(new THREE.Vector3());
      const lp = a.pos.clone().applyMatrix4(inv), cp = ctr.clone().applyMatrix4(inv);
      const n = new THREE.Vector3(lp.x - cp.x, 0, lp.z - cp.z).normalize();   // front normal (local)
      const yaw = Math.atan2(n.x, n.z);
      const t = new THREE.Vector3(n.z, 0, -n.x);   // along the front
      const base = lp.y - 2.18;
      const front = lp.clone().addScaledVector(n, -0.15);
      // a striped awning over the door, tilted out (not where the hall has its own porch roof)
      const aw = front.clone().addScaledVector(t, i % 2 ? 1.2 : -1.2);
      const hits = [0.3, 0.9, 1.5].some((o) => { ray.set(aw.clone().addScaledVector(n, o).setY(base + 0.9).applyMatrix4(F), new THREE.Vector3(0, 1, 0)); ray.far = 3.6; return ray.intersectObject(slot.modelRoot, true).some((h) => !/bunting/.test(h.object.name)); });
      // (six slats of the solid mesh in the hall's colour and bone: a thin cloth seen from below printed black)
      // (the hall's colour lifted toward bone: the blue and green slats printed near-black at dusk)
      const lite = new THREE.Color(col).lerp(new THREE.Color(0xf4e8d0), 0.35).getHex();
      if (!hits) for (let k = 0; k < 6; k++) {
        const c = aw.clone().addScaledVector(t, (k - 2.5) * 0.44).addScaledVector(n, 0.6);
        P.box(F, [c.x, base + 2.75, c.z], [0.44, 0.05, 1.3], k % 2 ? 0xf4e8d0 : lite, yaw, 0.45);
      }
      // a banner hanging from a bracket on the other side
      const bn = front.clone().addScaledVector(t, i % 2 ? -1.6 : 1.6).addScaledVector(n, 0.35);
      P.box(F, [bn.x, base + 4.15, bn.z], [0.06, 0.06, 0.7], 0x2a1a10, yaw);
      P.cloth_(F, [bn.x, base + 4.1, bn.z], 0.55, 1.6, col, { yaw: yaw + Math.PI / 2, sway: 0.1, stripes: -1, col2: 0xffcf5a });
      // goods at the door: crates or a flower tub
      const g = front.clone().addScaledVector(n, 0.9).addScaledVector(t, i % 2 ? -0.6 : 0.6);
      if (i % 3 === 0) crates(P, F, [g.x, base, g.z], yaw, rnd, 2);
      else {
        P.box(F, [g.x, base, g.z], [0.55, 0.4, 0.55], 0x8a4a26, yaw);
        for (let k = 0; k < 5; k++) P.ball(F, [g.x + (rnd() - 0.5) * 0.35, base + 0.55 + rnd() * 0.2, g.z + (rnd() - 0.5) * 0.35], 0.36, k % 2 ? 0x5aa832 : [0xff8fc8, 0xffcf5a, 0xffffff][k % 3]);
      }
      // the hall's rune over the door, glowing at night
      P.glyph(front.clone().setY(base + 3.65).addScaledVector(n, 0.12).applyMatrix4(F), { ch: rune(i * 3 + 1), size: 0.5, kind: 1, col, k: 1.5, night: 0.5 });
      paperLantern(P, F, front.clone().addScaledVector(n, 0.5).addScaledVector(t, i % 2 ? 2.4 : -2.4).setY(base + 2.6).toArray(), i % 2 ? 0xffb24a : 0xe0391c, 0.36);
    });
    // bunting-lit lanterns across the street: a few floating halos
  },
  // Chronicle Tower: a slow rune ring round the belfry, warm window spill, a reading lamp
  D(P, F, slot, rnd) {
    const top = V(0, 25.2, 0).applyMatrix4(F);
    runeRing(P, top, 6.4, 14, 0x3ad6b8, { speed: 0.07, size: 0.75, tilt: 0.25, k: 1.3 });
    runeRing(P, V(0, 4.5, 0).applyMatrix4(F), 5.6, 10, 0xffcf5a, { speed: -0.05, size: 0.5, tilt: 0.12, k: 0.9, start: 5 });
    // banners on the door side
    for (const [x, z, c] of [[-4.2, 3.0, 0x2a9a88], [-3.0, 4.2, 0xffcf5a]]) P.cloth_(F, [x, 5.6, z], 0.8, 2.6, c, { yaw: Math.PI / 4 * -1, sway: 0.08, stripes: -1, col2: 0xe0391c });
    // books and crates by the door
    crates(P, F, [-5.8, 0, 3.0], -0.8, rnd, 3);
    flowerBox(P, F, [-3.0, 0, 5.4], 1.4, -Math.PI / 4, [0xffcf5a, 0x3ad6b8, 0xffffff], rnd);
    runeSign(P, F, [-6.8, 0, 6.0], -Math.PI / 4, 0x2a6a60, 0xffcf5a, 7);
  },
  // the Moonring: a crescent over the altar, a ring of pale runes at knee height
  E(P, F, slot, rnd) {
    const alt = V(0, 0, 0).applyMatrix4(F);
    P.glyph(alt.clone().setY(alt.y + 6.5), { ch: ')', size: 3.2, kind: 1, halo: 1, col: 0xc8d0ff, k: 1.3, night: 0.5 });
    runeRing(P, alt.clone().setY(alt.y + 1.2), 9.5, 18, 0xb8a8ff, { speed: 0.04, size: 0.6, tilt: 0.15, k: 1.1, night: 0.5 });
    runeRing(P, alt.clone().setY(alt.y + 2.2), 2.2, 6, 0xe0e8ff, { speed: -0.12, size: 0.35, tilt: 0.3, k: 1.3, night: 0.5, start: 9 });
    // violet pennants on two of the stones and silver offerings at the altar
    for (let i = 0; i < 6; i++) { const a = i * 1.05; P.ball(F, [Math.cos(a) * 1.9, 0.15, Math.sin(a) * 1.3], 0.22, i % 2 ? 0xc8d0ff : 0x8a6ad8, 0.6); }
  },
  // Beacon Keep: gold pennants on the battlements, brazier sparks, banners lit at night
  F(P, F, slot, rnd) {
    for (const [x, z] of [[5.3, 5.3], [-5.3, 5.3], [5.3, -5.3], [-5.3, -5.3]]) {
      P.box(F, [x, 26.2, z], [0.08, 3.0, 0.08], 0x3a2416);
      P.cloth_(F, [x + 0.05, 29.1, z], 1.4, 0.6, x * z > 0 ? 0xffcf5a : 0xe0391c, { yaw: Math.PI / 2, sway: 0.2, stripes: -1, col2: 0xe0391c });
    }
    const b = V(0, 29.9, 0).applyMatrix4(F);
    smoke(P, b.clone().setY(b.y + 1.2), 10, { rise: 9, period: 6, drift: [1.2, 0.4], col: 0x9a8a80, k: 0.35, size: 0.7 });
    for (let i = 0; i < 8; i++) P.glyph(b, { ch: i % 2 ? '*' : '·', size: 0.25, kind: 3, col: 0xffcf5a, k: 2.2, night: 0.5, b: [5, 2.4, 0.3, 0.2], seed: i / 8 });
    // a gold rune over the door and lanterns on either side
    P.glyph(V(-6.2, 4.6, 0).applyMatrix4(F), { ch: 'ᛏ', size: 0.8, kind: 1, halo: 1, col: 0xffcf5a, k: 1.3, night: 0.5 });
    paperLantern(P, F, [-6.3, 2.8, 1.6], 0xe0391c, 0.4);
    paperLantern(P, F, [-6.3, 2.8, -1.6], 0xe0391c, 0.4);
    crates(P, F, [-7.4, 0, 3.6], 0, rnd, 3);
  },
  // Inkhold: teal runes glowing in the ink-blue walls, mist-like smoke from the broken hall
  ink(P, F, slot, rnd) {
    const box = new THREE.Box3().setFromObject(slot.modelRoot);
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const inv = new THREE.Matrix4().copy(F).invert();
    const lc = c.clone().applyMatrix4(inv);
    for (let i = 0; i < 22; i++) {
      const x = lc.x + (rnd() - 0.5) * s.x * 0.85, y = 2 + rnd() * s.y * 0.5, z = lc.z + s.z * 0.5 * (rnd() < 0.7 ? 1 : -1) * (0.55 + rnd() * 0.3);
      P.glyph(V(x, y, z).applyMatrix4(F), { ch: rune(i * 7), size: 1.1 + rnd() * 0.9, kind: 1, halo: i % 4 === 0 ? 1 : 0, col: 0x3ad6b8, k: 1.4, night: 0.5, seed: i });
    }
    runeRing(P, c.clone().setY(box.max.y + 2), 8, 12, 0x3ad6b8, { speed: 0.03, size: 1.2, tilt: 0.6, k: 1.1, night: 0.5 });
  },
  // the drowned bell's isle: floating paper lanterns on the water, a vermilion banner
  isle(P, F, slot, rnd) {
    const c = slot.modelRoot.getWorldPosition(new THREE.Vector3());
    const wy = c.y + 2.05;   // the Mere's surface (the model sits 2 m down)
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + rnd() * 0.5, r = 9 + rnd() * 6;
      const p = V(c.x + Math.cos(a) * r, wy + 0.18, c.z + Math.sin(a) * r);
      P.glyph(p, { ch: 'o', size: 0.9, kind: 4, halo: 1, col: i % 3 ? 0xffa040 : 0xe0391c, k: 1.5, night: 0.5, seed: i * 1.7 });
    }
  },
  // Koi Bridge: lanterns along the rails and a ribbon on each post
  koi(P, F, slot, rnd) {
    for (const x of [-2.4, 0, 2.4]) {
      P.cloth_(F, [x, 1.95, 1.2], 0.18, 0.9, x === 0 ? 0xffcf5a : 0xe0391c, { sway: 0.12 });
      P.cloth_(F, [x, 1.95, -1.2], 0.18, 0.9, x === 0 ? 0xe0391c : 0xffcf5a, { sway: 0.12 });
    }
    for (const x of [-4.75, 4.75]) P.glyph(V(x, 1.76, 0.55).applyMatrix4(F), { ch: 'o', size: 1.1, halo: 1, col: 0xffa040, k: 1.3, night: 1 });
  },
};

export function dressBuildings({ scene, fxScene, landmarks, on, glyphs, mobile, params }) {
  if (params && (params.get('bld') === '0' || params.get('scenery') === '0')) return null;
  const P = new Props({ scene, fxScene, glyphs, mobile });
  const done = new Set();
  const dress = (slot) => {
    if (!slot || !slot.real || !slot.modelRoot || done.has(slot.id)) return;
    done.add(slot.id);
    gradeSlot(slot);
    const fn = DRESS[slot.id];
    if (!fn) return;
    slot.modelRoot.updateMatrixWorld(true);
    try { fn(P, slot.modelRoot.matrixWorld, slot, rng(slot.id.charCodeAt(0) * 977 + 13)); } catch (e) { console.warn('[runemere] dress', slot.id, e); }
  };
  for (const s of landmarks.list) dress(s);
  on('modelLoaded', dress);
  return (window.__rmBuildings = { props: P, dress, palettes: PAL });
}

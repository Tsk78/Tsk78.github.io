import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { lin, mixed, VALUE } from './palette.js';

// ASCII pass. Chosen surfaces (the river and the knight) get full glyph
// treatment; everything else is posterised with an ordered dither under a
// fine grid of glyphs picked from each cell's brightness (uAll, ?dither=).
//
// Mask values: 0 raw, 0.012 ground (green = road), 0.035 foliage (grass, leaves, blossom), 0.1 sky, 0.2 clear,
// 0.22 ground, grass, leaves and bark that print their own glyphs (look v3, see foliageGlyphs; drawn like clear), 0.3 / 0.33 surface: knight / landmark (look v2: glyphs drawn by the material, see surfaceGlyphs), 0.5 knight (finer grid), 0.7 water (glyphs from ripple
// and flow data), 0.85 landmark (never fades to blank), 1 plain ASCII.
//
// Two renders per frame:
//   colour pass - the scene as normally lit
//   mask pass   - ASCII objects white, raw objects black (same depth)
// The composite picks, per pixel, glyph or raw colour.

const GLYPHS = ' .,:;-=+*xX%#@';      // brightness ramp
const EXTRA = 'oO0~';                 // water: drops and ripples
const EDGES = '|/\\_-';               // look v2: outline strokes, drawn as lines (not font glyphs)
const LETTERS = 'isoc08&';             // look v2: letters and digits mixed into the hero's surface glyphs
const MORE = "[]^v'";                  // look v4: material vocabularies (stone blocks, roof courses, grain ticks)
const ATLAS = GLYPHS + EXTRA + EDGES + LETTERS + MORE;

export const rawUniforms = {   // shared by all raw materials
  uMask: { value: 0 },
  // look v2 glyph particles (rain, petals, fireflies): drawn after the composite
  // from the pass's fxScene, as atlas glyphs, depth-tested by hand
  uGlyphs: { value: 0 }, tGlyphA: { value: null }, uGAN: { value: 1 }, tSceneDepth: { value: null }, uScreen: { value: new THREE.Vector2(1, 1) },
  uCellPx: { value: new THREE.Vector2(8, 12) },   // the composite's glyph cell in px (the pond prints its reflection on the same grid)
};

const ATLAS_TEX = {};
// weight 700 with bold strokes for the old look and the glyph particles;
// weight 400 with hairline strokes for glyphs printed on surfaces. Look v2's
// composite passes `line`, the cell width in device pixels: weight 400 with
// outline strokes about one device pixel wide, so they read crisp and thin
// like type at any cell size (instead of 16 % of the cell).
function glyphAtlas(thin = false, line = 0) {
  const lw = line ? Math.min(0.12, Math.max(0.06, 1.0 / line)) : thin ? 0.075 : 0.16;
  const key = line ? 'line' + lw.toFixed(3) : thin ? 'thin' : 'bold';
  if (ATLAS_TEX[key]) return ATLAS_TEX[key];
  if (line) thin = true;
  const n = ATLAS.length, s = 64;
  const c = document.createElement('canvas');
  c.width = n * s; c.height = s;
  const g = c.getContext('2d');
  const font = `${thin ? 400 : 700} ${s * 0.92}px "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace`;
  const draw = () => {
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = font;
    const e0 = GLYPHS.length + EXTRA.length;
    for (let i = 0; i < e0; i++) g.fillText(ATLAS[i], i * s + s / 2, s / 2 + s * 0.04);
    // outline strokes run edge to edge (corner to corner for the diagonals) so
    // neighbouring cells join into one continuous line
    const pad = s * 0.03, L = [[0.5, pad, 0.5, s - pad], [pad, s - pad, s - pad, pad], [pad, pad, s - pad, s - pad], [pad, s * 0.86, s - pad, s * 0.86], [pad, s * 0.5, s - pad, s * 0.5]];
    g.strokeStyle = '#fff'; g.lineWidth = s * lw; g.lineCap = 'butt';
    L.forEach(([x0, y0, x1, y1], k) => {
      const ox = (e0 + k) * s;
      g.beginPath(); g.moveTo(ox + (x0 === 0.5 ? s / 2 : x0), y0); g.lineTo(ox + (x1 === 0.5 ? s / 2 : x1), y1); g.stroke();
    });
    const l0 = e0 + EDGES.length;
    for (let i = l0; i < n; i++) g.fillText(ATLAS[i], i * s + s / 2, s / 2 + s * 0.04);
  };
  draw();
  const t = new THREE.CanvasTexture(c);
  // mipmapped so thin strokes average down instead of being skipped in small
  // cells (look v2 samples with explicit gradients; the old look stays on level 0)
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = THREE.NoColorSpace;
  // the web font may still be on its way: redraw once it is in
  if (document.fonts && document.fonts.check && !document.fonts.check(font)) document.fonts.load(font).then(() => { draw(); t.needsUpdate = true; }).catch(() => {});
  ATLAS_TEX[key] = t;
  return t;
}

// ---------------------------------------------------------- surface glyphs
// Hero surfaces (the knight, landmarks) print their glyphs in their own
// space, so characters stick to the armour and stone as they move instead of
// swimming in a screen grid. The lit surface stays visible underneath, dimmed
// and partly desaturated, so form, carving and normal-map detail read through;
// the glyphs sit on it like ink, in the surface's own colour pulled towards
// bone. Glyphs follow the mesh UVs where the mesh has usable ones (cells keep
// a fixed size in metres from a measured texel density), else the plane the
// normal faces most (triplanar). The mask marks these surfaces 'surface' so
// the composite leaves them as they are and only adds silhouette strokes.
// SG.v = 2 brings back the earlier version (glyphs on black, bold, triplanar).
export const SG = {
  on: { value: 0 }, atlas: { value: null }, thin: { value: null }, atlasN: { value: ATLAS.length }, count: { value: GLYPHS.length },
  px: { value: 8 }, gain: { value: 4.0 }, black: { value: 0.07 }, bone: { value: lin('bone') },
  v: { value: 3 }, base: { value: 0.25 }, ink: { value: 0.35 }, lift: { value: 1.15 }, fill: { value: 0.8 }, inkBr: { value: 1.3 },
  // look v4 (v: 4, set by the main site's worldGlyphs; the hero tier and Runemere keep v3):
  // the glyphs are the material. wk scales world glyph size (0.75: 6 px instead of 8),
  // irr is the light (surface brightness over its albedo) at which glyph density
  // runs from dens.x (shade) to dens.y (lit), strk turns on the structure strokes
  // read from the normal maps (desktop), dbg shows the light (1) or structure (2)
  wk: { value: 1 }, irr: { value: new THREE.Vector2(0.1, 2.5) }, dens: { value: new THREE.Vector2(0.3, 0.92) }, strk: { value: 0 }, strkT: { value: 0.55 }, dbg: { value: 0 }, floor: { value: 0.28 }, cool: { value: lin('moon') }, coolK: { value: 0.5 },
};
// metres per UV unit over a mesh (sqrt of 3D area / UV area), or 0 when its
// UVs are missing, collapsed (palette textures) or wildly uneven
export function uvDensity(mesh) {
  const g = mesh.geometry, P = g.attributes.position, U = g.attributes.uv;
  if (!P || !U) return 0;
  const idx = g.index, n = idx ? idx.count : P.count;
  const s = new THREE.Vector3(); mesh.updateWorldMatrix(true, false); mesh.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), ua = new THREE.Vector2(), ub = new THREE.Vector2(), uc = new THREE.Vector2();
  let A = 0, B = 0; const r = [];
  const step = Math.max(1, Math.floor(n / 3 / 4000)) * 3;
  for (let i = 0; i + 2 < n; i += step) {
    const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
    a.fromBufferAttribute(P, i0).multiply(s); b.fromBufferAttribute(P, i1).multiply(s); c.fromBufferAttribute(P, i2).multiply(s);
    ua.fromBufferAttribute(U, i0); ub.fromBufferAttribute(U, i1); uc.fromBufferAttribute(U, i2);
    const a3 = b.sub(a).cross(c.sub(a)).length() / 2;
    const a2 = Math.abs((ub.x - ua.x) * (uc.y - ua.y) - (uc.x - ua.x) * (ub.y - ua.y)) / 2;
    A += a3; B += a2; if (a3 > 1e-8) r.push(a2 / a3);
  }
  if (B < 1e-7 || A < 1e-8) return 0;
  r.sort((x, y) => x - y);
  const q1 = r[Math.floor(r.length * 0.2)], q3 = r[Math.floor(r.length * 0.8)];
  if (!(q1 > 0) || q3 / q1 > 6) return 0;      // too uneven: glyph sizes would jump
  return Math.sqrt(A / B);
}
export function surfaceGlyphs(mat, cell = 0.05, density = 1, mesh = null) {
  if (!mat || mat.userData.sg || !(mat.isMeshStandardMaterial || mat.isMeshLambertMaterial || mat.isMeshPhongMaterial)) return;
  SG.atlas.value = glyphAtlas(); SG.thin.value = glyphAtlas(true);
  const mpu = mesh ? uvDensity(mesh) : 0;
  mat.userData.sg = { value: cell }; mat.userData.sgd = { value: density }; mat.userData.sgu = { value: mpu };
  mat.userData.sgk = { value: mat.userData.sgKind || 0 };   // hero tier only: the material's glyph set (js/ronin.js KIND)
  mat.userData.sgm = mat.userData.sgm || { value: 0 };      // v4: the material's vocabulary when the shader can't tell (see sgMaterialKind)
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, { uSgOn: SG.on, tSg: SG.atlas, tSgT: SG.thin, uSgN: SG.atlasN, uSgCount: SG.count, uSgGain: SG.gain, uSgBlack: SG.black, uSgBone: SG.bone, uSgCell: mat.userData.sg, uSgDen: mat.userData.sgd, uSgPx: SG.px, uSgV: SG.v, uSgBase: SG.base, uSgInk: SG.ink, uSgMpu: mat.userData.sgu, uSgLift: SG.lift, uSgFill: SG.fill, uSgInkBr: SG.inkBr, uSgKind: mat.userData.sgk, uSgWk: SG.wk, uSgIrr: SG.irr, uSgDens: SG.dens, uSgStrk: SG.strk, uSgStrkT: SG.strkT, uSgDbg: SG.dbg, uSgMat: mat.userData.sgm, uSgFloor: SG.floor, uSgCool: SG.cool, uSgCoolK: SG.coolK });
    sh.vertexShader = 'varying vec3 vSgP; varying vec3 vSgN; varying vec2 vSgUv;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vSgP = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
      vSgN = normal; vSgUv = uv;`);
    sh.fragmentShader = `uniform float uSgOn, uSgN, uSgCount, uSgGain, uSgBlack, uSgCell, uSgDen, uSgPx, uSgV, uSgBase, uSgInk, uSgMpu, uSgLift, uSgFill, uSgInkBr, uSgKind; uniform vec3 uSgBone; uniform sampler2D tSg, tSgT;
      uniform float uSgWk, uSgStrk, uSgStrkT, uSgDbg, uSgMat, uSgFloor; uniform vec2 uSgIrr, uSgDens; uniform vec3 uSgCool; uniform float uSgCoolK;
      varying vec3 vSgP; varying vec3 vSgN; varying vec2 vSgUv;
` + sh.fragmentShader.replace('#include <fog_fragment>', `#include <fog_fragment>
      if (uSgOn > 0.5) {
        bool v3 = uSgV > 2.5;
        vec3 outgoingLight = max(gl_FragColor.rgb, 0.0);   // a lit colour below zero made hue blow up (bloom white-out)
        vec3 an = abs(vSgN);
        float plane = an.x > an.y && an.x > an.z ? 0.0 : an.z > an.y ? 1.0 : 2.0;
        bool useUv = v3 && uSgMpu > 0.0;
        vec2 suv = useUv ? vSgUv * uSgMpu
                 : plane == 0.0 ? vec2(vSgP.z * sign(vSgN.x), vSgP.y)
                 : plane == 1.0 ? vec2(-vSgP.x * sign(vSgN.z), vSgP.y) : vSgP.xz;
        if (useUv) plane = 0.0;
        // cells grow in powers of two so a glyph stays about uSgPx device
        // pixels wide on screen (like mip levels): far surfaces keep whole
        // glyphs instead of averaging into noise
        float mpp = max(length(dFdx(vViewPosition)), length(dFdy(vViewPosition)));
        // (v3 also halves them, up to twice, when the camera is very close)
        // (the hero's dressed materials, uSgKind > 0, keep smaller glyphs: three quarters of uSgPx)
        // (v4: world surfaces use uSgWk of it, so their glyphs are finer than before)
        bool v4 = uSgV > 3.5 && uSgDen < 0.999;
        float sgLod = exp2(max(v3 ? -2.0 : 0.0, ceil(log2(uSgPx * (uSgDen > 0.999 && uSgKind > 0.5 ? 0.75 : v4 ? uSgWk : 1.0) * mpp / uSgCell))));
        vec2 g = suv / (vec2(uSgCell, uSgCell * 1.6) * sgLod);
        vec2 sf = fract(g);
        float lum = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
        float lk = lum * uSgGain * 0.8, lv = lk / (1.0 + lk);
        float hero = step(0.999, uSgDen);
        if (hero > 0.5) lv = max(lv, 0.3);          // the hero never sinks into the dark
        // one glyph per cell (from a hash of the cell and its plane), so the
        // characters stay whole; light picks the tier and the brightness
        float h = fract(sin(dot(floor(g) + plane * 17.0, vec2(12.9898, 78.233))) * 43758.5453);
        // three tiers by light, mixing font glyphs with the atlas's line
        // strokes (18 |, 19 /, 20 \\, 22 -) for a hatched, drawn look
        // v3: a square-root curve so shadowed faces still carry dim glyphs
        float lt = v3 ? min(1.0, sqrt(lv) * uSgLift) : lv;
        float tier = v3 ? (lt < 0.42 ? 0.0 : lt < 0.76 ? 1.0 : 2.0) : (lt < 0.33 ? 0.0 : lt < 0.58 ? 1.0 : 2.0);
        float gi;
        if (hero > 0.5) {
          // the hero mixes letters and digits in, like a printed figure: '.:i-' / '+=/soc' / '|X08&#'
          const float H0[4] = float[4](1.0, 3.0, 23.0, 22.0);
          const float H1[6] = float[6](7.0, 6.0, 19.0, 24.0, 25.0, 26.0);
          const float H2[6] = float[6](18.0, 10.0, 27.0, 28.0, 29.0, 12.0);
          gi = tier == 0.0 ? H0[int(h * 3.999)] : tier == 1.0 ? H1[int(h * 5.999)] : H2[int(h * 5.999)];
          if (uSgKind > 0.5) {
            // per-material sets (kind: 1 straw, 2 hat rings, 3 lacquered plate, 5 cloth, 6 blade),
            // six picks per light tier; the line strokes run along the UVs
            const float HK[108] = float[108](
              18., 19., 20., 18., 3., 22.,  18., 19., 20., 18., 9., 19.,   10., 18., 19., 20., 7., 18.,   // 1 straw: radial | / \\ X +
              22., 5., 1., 22., 22., 3.,    22., 6., 22., 7., 22., 6.,     6., 22., 7., 22., 12., 6.,     // 2 rings: - = +
              1., 26., 25., 3., 1., 26.,    25., 26., 27., 28., 11., 25.,  28., 27., 29., 11., 28., 12.,  // 3 plate: c o 0 8 % &
              1., 1., 1., 1., 1., 1.,       1., 1., 1., 1., 1., 1.,        1., 1., 1., 1., 1., 1.,        // 4 cord (solid, unused)
              1., 3., 23., 1., 3., 23.,     23., 24., 3., 18., 23., 1.,    23., 24., 18., 26., 23., 24.,  // 5 cloth: . : i s |
              5., 6., 1., 5., 6., 1.,       6., 12., 22., 6., 22., 6.,     12., 11., 6., 12., 6., 22.);   // 6 blade: - = #
            gi = HK[int(clamp(uSgKind - 1.0, 0.0, 5.0)) * 18 + int(tier) * 6 + int(h * 5.999)];
          }
        } else {
          float k = floor(h * 4.0);
          gi = tier == 0.0 ? (k < 1.0 ? 1.0 : k < 3.0 ? 3.0 : 22.0)
             : tier == 1.0 ? (k < 1.0 ? 7.0 : k < 2.0 ? 6.0 : k < 3.0 ? 19.0 : v3 ? 3.0 : 20.0)   // v3: no '\\' (it knits into chevrons with '/')
             : (k < 2.0 ? 18.0 : k < 3.0 ? 10.0 : 12.0);
        }
        // look v4 (world surfaces): the light, as brightness over albedo so dark
        // timber and pale plaster under the same lamp read alike, sets glyph
        // density and tier; the material picks the vocabulary; and edges in its
        // normal map (mortar, seams, tile courses) become strokes along the edge
        float irr4 = lum / max(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)), 0.03);
        float lit4 = smoothstep(uSgIrr.x, uSgIrr.y, irr4);
        float strk4 = 0.0, sm4 = 0.0;
        if (v4) {
          float mk = uSgMat;
          #ifdef TP_KIND
            mk = float(tpKind);
          #endif
          float t4 = lit4 < 0.3 ? 0.0 : lit4 < 0.7 ? 1.0 : 2.0;
          // four picks per light tier for each material:
          // 0 other, 1 stone, 2 roof, 3 timber, 4 plaster, 5 rock, 6 leaves, 7 slate
          const float MV[96] = float[96](
            1., 3., 2., 1.,    3., 6., 4., 34.,    6., 7., 12., 3.,       // other:   . : ,  | : = ; '  | = + # :
            1., 3., 34., 4.,   6., 30., 31., 3.,   12., 30., 31., 6.,     // stone:   . : ' ;  | = [ ] :  | # [ ] =
            1., 17., 1., 34.,  32., 33., 17., 32., 32., 33., 6., 33.,     // roof:    . ~ '  | ^ v ~  | ^ v =
            1., 34., 3., 34.,  18., 34., 3., 18.,  18., 3., 6., 18.,      // timber:  . ' :  | | ' :  | | : =
            0., 1., 2., 0.,    1., 2., 3., 1.,     3., 4., 1., 2.,        // plaster: sparse . , : ;
            1., 2., 4., 1.,    4., 11., 3., 2.,    11., 12., 13., 4.,     // rock:    . , ;  | ; % :  | % # @
            2., 34., 1., 2.,   33., 34., 32., 33., 33., 32., 8., 34.,     // leaves:  , ' .  | v ' ^  | v ^ *
            1., 5., 1., 34.,   5., 22., 6., 5.,    6., 22., 12., 6.);     // slate:   . -  | - =  | = #
          gi = MV[int(clamp(mk, 0.0, 7.0)) * 12 + int(t4) * 4 + int(h * 3.999)];
          #if defined(TP_STRUCT) || defined(USE_NORMALMAP_TANGENTSPACE)
          if (uSgStrk > 0.5) {
            // the cell's centre on the surface, from this pixel through the screen
            // derivatives of the glyph plane (exact on flat faces, so every pixel
            // of a cell makes the same choice); the normal map is read there and
            // a quarter cell to either side
            mat2 S = mat2(dFdx(suv), dFdy(suv));
            vec2 cw = vec2(uSgCell, uSgCell * 1.6) * sgLod;
            vec2 dc = (floor(g) + 0.5 - g) * cw, dq = cw * 0.25;
            vec2 gr = vec2(0.0);
            #ifdef TP_STRUCT
              vec3 wx = dFdx(vTpW), wy = dFdy(vTpW);
              if (abs(determinant(S)) > 1e-14) {
                mat2 Si = inverse(S);
                vec3 eu = wx * Si[0].x + wy * Si[0].y, ev = wx * Si[1].x + wy * Si[1].y;   // metres of world per metre of glyph plane
                vec3 wc = vTpW + eu * dc.x + ev * dc.y, o1 = eu * dq.x + ev * dq.y;
                vec3 na = tpStructN(tpKind, wc + o1 * step(0.75, uSgStrk), tpWt, tpN0), nb = uSgStrk > 0.75 ? tpStructN(tpKind, wc - o1, tpWt, tpN0) : na;
                vec3 da = na - tpN0 * dot(na, tpN0), db = nb - tpN0 * dot(nb, tpN0);
                vec3 dd = dot(da, da) > dot(db, db) ? da : db;
                gr = vec2(dot(dd, normalize(eu)), dot(dd, normalize(ev)));
              }
            #else
              // (meshes with real UVs: the glyph plane runs along the normal map's own axes)
              vec2 nx = dFdx(vNormalMapUv), ny = dFdy(vNormalMapUv);
              if (useUv && abs(determinant(S)) > 1e-14) {
                mat2 Si = inverse(S);
                vec2 nu = nx * Si[0].x + ny * Si[0].y, nv = nx * Si[1].x + ny * Si[1].y;   // normal-map uv per metre of glyph plane
                vec2 uc = vNormalMapUv + nu * dc.x + nv * dc.y, q1 = nu * dq.x + nv * dq.y;
                vec2 ta = (texture2D(normalMap, uc + q1 * step(0.75, uSgStrk)).xy * 2.0 - 1.0) * normalScale;
                vec2 tb = uSgStrk > 0.75 ? (texture2D(normalMap, uc - q1).xy * 2.0 - 1.0) * normalScale : ta;
                gr = dot(ta, ta) > dot(tb, tb) ? ta : tb;
              }
            #endif
            sm4 = length(gr);
            strk4 = smoothstep(uSgStrkT, uSgStrkT * 1.5, sm4);
            if (strk4 > 0.0) {
              // the stroke runs across the slope, in glyph space (cells are 1:1.6)
              vec2 e = vec2(-gr.y, gr.x / 1.6);
              float a = atan(abs(e.y), abs(e.x));
              gi = a < 0.4 ? 22.0 : a > 1.17 ? 18.0 : e.x * e.y > 0.0 ? 19.0 : 20.0;
            }
          }
          #endif
        }
        vec2 auv = vec2((gi + sf.x) / uSgN, 1.0 - sf.y);
        vec2 gx = vec2(dFdx(g.x) / uSgN, -dFdx(g.y)), gy = vec2(dFdy(g.x) / uSgN, -dFdy(g.y));
        float ga = v3 ? textureGrad(tSgT, auv, gx, gy).r : textureGrad(tSg, auv, gx, gy).r;
        ga *= v4 ? 1.0 : v3 ? smoothstep(0.08, 0.2, lt) : smoothstep(uSgBlack, uSgBlack + 0.12, lv);
        float h2 = fract(h * 91.7 + 0.37);
        float mx = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
        vec3 hue = outgoingLight / max(mx, 1e-4);
        float sat = 1.0 - min(hue.r, min(hue.g, hue.b));
        if (v4) {
          // v4: lit faces fill most cells, shade few, the dark none (strokes keep
          // the structure); the surface under the glyphs is only a trace of
          // itself, and the ink is the material's colour, saturated, pulled
          // towards bone (sepia stone, amber where a lantern falls, blue under the moon)
          ga *= max(step(h2, mix(uSgDens.x, uSgDens.y, lit4) * min(1.0, uSgDen + 0.3)), strk4);
          vec3 base = mix(vec3(lum), outgoingLight, 0.6) * uSgBase * 0.72;
          vec3 ink = mix(hue * hue, uSgBone, 0.4 + 0.2 * (1.0 - smoothstep(0.3, 0.7, sat)));
          ink = mix(ink, uSgCool * max(1.0, dot(ink, vec3(0.333)) / max(dot(uSgCool, vec3(0.333)), 1e-3)), uSgCoolK * (1.0 - lit4));   // warm in the light, cool in the shade
          float alb4 = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          float br = (uSgFloor + (1.0 - uSgFloor) * lit4 * lit4) * uSgInkBr * clamp(sqrt(alb4 * 4.0), 0.6, 1.1) * (1.0 + 0.25 * strk4);
          gl_FragColor.rgb = base * (1.0 - 0.6 * ga) + ink * br * ga;
          if (uSgDbg > 0.5) {
            // bands (they survive tone mapping): black, blue, green, yellow, red, white;
            // 1: light (irr) at 0.25 0.5 1 2 4; 2: normal-map slope at 0.3 0.5 0.7 0.9 1.2 (left half light, right half slope)
            float v = uSgDbg < 1.5 || (uSgDbg > 2.5 && gl_FragCoord.x < 640.0) ? irr4 / 0.25 : sm4 / 0.3;
            float bnd = v < 1.0 ? 0.0 : uSgDbg < 1.5 || (uSgDbg > 2.5 && gl_FragCoord.x < 640.0) ? floor(log2(v)) + 1.0 : (sm4 < 0.5 ? 1.0 : sm4 < 0.7 ? 2.0 : sm4 < 0.9 ? 3.0 : sm4 < 1.2 ? 4.0 : 5.0);
            gl_FragColor.rgb = bnd < 0.5 ? vec3(0.0) : bnd < 1.5 ? vec3(0.0, 0.0, 0.6) : bnd < 2.5 ? vec3(0.0, 0.5, 0.0) : bnd < 3.5 ? vec3(0.5, 0.5, 0.0) : bnd < 4.5 ? vec3(0.6, 0.0, 0.0) : vec3(0.8);
          }
        } else if (v3) {
          // some cells stay empty so the stone between reads; fewer in shadow
          ga *= step(h2, mix(uSgFill + (1.0 - uSgFill) * lt, 1.0, hero) * min(1.0, uSgDen + 0.3));
          // the lit surface underneath: dimmed, half desaturated
          // (the hero keeps its colour; landmarks sit back, dimmer and greyer)
          vec3 base = mix(vec3(lum), outgoingLight, hero > 0.5 ? 0.95 : 0.55) * uSgBase * (hero > 0.5 ? 1.0 : 0.72);
          // ink: the surface's own colour pulled towards bone (strong colours keep their hue)
          vec3 ink = mix(uSgBone, hue, uSgInk + 0.5 * smoothstep(0.45, 0.8, sat));
          float br = (hero > 0.5 ? 0.3 + 0.9 * lt : 0.06 + 0.9 * lt * lt) * uSgInkBr;
          gl_FragColor.rgb = base * (1.0 - 0.5 * ga) + ink * br * ga;
          // hero cords (kind 4): solid lines in their own colour, barely shaded
          if (hero > 0.5 && abs(uSgKind - 4.0) < 0.5) gl_FragColor.rgb = hue * (0.42 + 0.5 * lt) * vec3(1.0, 0.9, 0.9);
          // straw and lacquer (kinds 1, 3): a darker ground so the strokes stand out like the reference's
          else if (hero > 0.5 && (abs(uSgKind - 1.0) < 0.5 || abs(uSgKind - 3.0) < 0.5)) gl_FragColor.rgb = base * 0.45 * (1.0 - ga) + ink * br * 1.15 * ga;
          // hat rings (kind 2): a dashed line around the brim, in bone
          else if (hero > 0.5 && abs(uSgKind - 2.0) < 0.5) {
            float dash = step(0.38, fract(suv.x / (uSgCell * sgLod * 0.9)));
            gl_FragColor.rgb = base * 0.4 + uSgBone * (0.35 + 0.75 * lt) * dash * uSgInkBr;
          }
          // the dressed hero (kasa straw and rings, lacquer, cloth) stays under
          // the bloom threshold: his ink is crisp, only real emitters glow
          if (hero > 0.5 && uSgKind > 0.5) { float hl = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114)); gl_FragColor.rgb *= min(1.0, 0.9 / max(hl, 1e-4)); }
        } else {
          ga *= step(h2, uSgDen * (0.4 + 0.6 * lv) + hero);
          vec3 ink = mix(uSgBone, hue, 0.08 + 0.82 * smoothstep(0.5, 0.8, sat));
          float br = hero > 0.5 ? 0.45 + 1.1 * lv : 0.1 + 1.0 * lv * lv;
          gl_FragColor.rgb = ink * (br * ga + 0.07 * lv * hero);   // faint fill gives the knight mass
        }
      }`);
  };
  const key = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
  mat.customProgramCacheKey = () => key + '|sg';
  mat.needsUpdate = true;
}

// Depth-edge test shared by the composite and the edge pass. Inverse view
// depth is linear in screen space across any plane, so its second derivative
// is zero on flat surfaces and spikes at silhouettes and creases - which is
// exactly where an outline belongs. Samples sit on the cell's corners and edge
// midpoints, so the diagonals match the slant of '/' and '\' in a 1:1.6 cell.
const EDGE_GLSL = /* glsl */`
    float invZ(vec2 uv) { return -1.0 / perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar); }
    struct Ring { float lap, zc, jump, h, v, d1, d2, under; };
    Ring ring(vec2 c0, vec2 cs) {
      vec2 eu = cs * 0.5 / uRes;
      float z0 = invZ(c0 + eu * vec2(-1., -1.)), z1 = invZ(c0 + eu * vec2(0., -1.)), z2 = invZ(c0 + eu * vec2(1., -1.));
      float z3 = invZ(c0 + eu * vec2(-1., 0.)), zc = invZ(c0), z5 = invZ(c0 + eu * vec2(1., 0.));
      float z6 = invZ(c0 + eu * vec2(-1., 1.)), z7 = invZ(c0 + eu * vec2(0., 1.)), z8 = invZ(c0 + eu * vec2(1., 1.));
      float zm = max(zc, max(max(max(z0, z1), max(z2, z3)), max(max(z5, z6), max(z7, z8))));   // nearest sample
      float zn = min(zc, min(min(min(z0, z1), min(z2, z3)), min(min(z5, z6), min(z7, z8))));   // farthest
      Ring r;
      // signed: negative when this cell's centre is nearer than its ring, so
      // only the near side of a silhouette (and convex corners) draws - one
      // cell thick instead of two or three
      r.lap = -(z0 + z1 + z2 + z3 + z5 + z6 + z7 + z8 - 8.0 * zc) / max(zm, 1e-5);
      r.zc = zc;
      r.jump = (zm - zn) / max(zm, 1e-5);   // relative depth step across the cell: large at silhouettes, small on creases
      r.h = abs(z3 + z5 - 2.0 * zc); r.v = abs(z1 + z7 - 2.0 * zc);
      r.d1 = abs(z0 + z8 - 2.0 * zc); r.d2 = abs(z2 + z6 - 2.0 * zc);
      r.under = z7 > z1 ? 1.0 : 0.0;
      return r;
    }
    // stroke across the direction that bends the most: 0 '|', 1 '/', 2 '\\', 3 '_' (under a nearer surface), 4 '-'
    float orient(Ring r) {
      float o = 0.0, best = r.h;
      if (r.v > best) { best = r.v; o = r.under > 0.5 ? 3.0 : 4.0; }
      if (r.d1 > best * 1.15) { best = r.d1; o = 2.0; }
      if (r.d2 > best * 1.15) o = 1.0;
      return o;
    }
    float orientScore(Ring r, float o) { return o < 0.5 ? r.h : o < 1.5 ? r.d2 : o < 2.5 ? r.d1 : r.v; }
`;

// Edge pass (look v2): one texel per glyph cell. Picks each cell's outline
// stroke from the depth ring, with memory of the last frame so strokes stop
// popping and crawling when the view is (nearly) still:
//  - hysteresis: a stroke that was on stays on down to 65 % of the threshold;
//  - the stroke keeps its direction unless another one clearly bends more;
//  - strength eases in and out over a couple of frames;
//  - creases inside one surface need a larger bend than silhouettes, so
//    interior edges stay rare.
// All of it fades out with camera motion (uMotion), when history would smear.
const EDGE_PASS = {
  uniforms: {
    tDepth: { value: null }, tMask: { value: null }, tPrev: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) }, uCell: { value: new THREE.Vector2(8, 12) }, uGrid: { value: new THREE.Vector2(1, 1) },
    uNear: { value: 0.1 }, uFar: { value: 900 }, uEdgeT: { value: 0.022 }, uMotion: { value: 1 }, uHist: { value: 0 },
    uInterior: { value: 1.8 }, uHyst: { value: 0.65 }, uEase: { value: 0.5 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    #include <packing>
    uniform sampler2D tDepth, tMask, tPrev; uniform vec2 uRes, uCell, uGrid;
    uniform float uNear, uFar, uEdgeT, uMotion, uHist, uInterior, uHyst, uEase;
    varying vec2 vUv;
    ${EDGE_GLSL}
    void main() {
      vec2 cell = floor(vUv * uGrid);
      vec2 c0 = (cell + 0.5) * uCell / uRes;
      float mc = texture2D(tMask, c0).r;
      float fol = step(0.02, mc) * step(mc, 0.05);
      Ring r = ring(c0, uCell);
      // silhouette: the mask class changes across the cell, or depth jumps
      float md = 0.0;
      for (int i = 0; i < 4; i++) {
        vec2 d = vec2(i == 0 ? -1.0 : i == 1 ? 1.0 : 0.0, i == 2 ? -1.0 : i == 3 ? 1.0 : 0.0) * uCell * 0.5 / uRes;
        md = max(md, step(0.015, abs(texture2D(tMask, c0 + d).r - mc)));
      }
      float sil = max(md, smoothstep(0.05, 0.18, r.jump));
      float k = (fol > 0.5 ? 3.0 : 1.0) * mix(uInterior, 1.0, sil);
      vec4 prev = texture2D(tPrev, (cell + 0.5) / uGrid);
      float keep = uHist * (1.0 - uMotion);            // how much the last frame counts
      float on = step(0.08, prev.r) * keep;
      float lo = mix(1.0, uHyst, on);
      float s = smoothstep(uEdgeT * k * lo, uEdgeT * k * 2.5, r.lap);
      s *= mix(1.0, 0.3, smoothstep(18.0, 70.0, 1.0 / max(r.zc, 1e-5)));   // far outlines recede
      float o = orient(r), po = floor(prev.g * 4.0 + 0.5);
      if (on > 0.0 && s > 0.0 && po != o) {
        // keep the old direction while it still bends nearly as much
        bool vert = o > 2.5 && po > 2.5;                  // '_' and '-' are one direction
        if (vert || orientScore(r, po) > orientScore(r, o) * 0.7) o = po;
      }
      if (s <= 0.0) o = po;                             // fading out: keep its glyph
      if (po == o) s = mix(s, prev.r, uEase * keep);
      gl_FragColor = vec4(s, o / 4.0, r.lap, 1.0);
    }`,
};

// ---------------------------------------------------------- ground and foliage glyphs
// The ground, leaves and bark print their own glyphs too (on when worldGlyphs
// runs: look v3 with world glyphs), each with its own vocabulary, so nothing
// outside the hero falls to black:
//   ground: dim shaded earth with sparse ticks (. , ; / ~) in world space; the
//           road is lighter, with denser pebble glyphs (: - = o) and a faint
//           drawn edge, so it still reads as a path
//   leaf:   the leaf card's real colour, darkened, with thin light strokes
//           (/ \ | i ~) laid in the card's own UVs
//   bark:   dark brown with sepia contour hatching: a chain of elongated cells
//           (Voronoi borders) running along each branch
// The mask marks these 'fg' (0.22, drawn like 'clear'), so the composite
// leaves them as they are. The grass draws its own glyph blades (world.js).
export const FG = {
  on: { value: 0 }, cell: { value: 0.16 }, base: { value: 0.18 }, ink: { value: 1.0 }, gain: { value: 3.0 },
  leafBase: { value: 0.22 }, barkBase: { value: 0.18 }, grass: { value: 0.55 }, bark: { value: mixed('bone', 'ember', 0.3).multiplyScalar(0.62) },   // sepia: bone warmed towards ember
  sob: { value: 1 },  // v4 ground: read the texture's steps too (strokes; desktop)
  v4: { value: 0 },   // look v4 ground: gravel read from the ground texture instead of a hashed lattice (lookV4)
};
SG.look4 = lookV4;   // reached through SG so callers need no new import
// Look v4 on the main site (called by its worldGlyphs, once): surfaces print
// the v4 glyphs and the bases under all glyphs drop to the value structure in
// js/palette.js VALUE. Flags still win (?sgv=3 keeps v3; ?sgbase=, ?fgbase=,
// ?fgleaf=, ?fgbark=, ?base= as before; ?sgwk= world glyph size, ?sgstrk=0|0.5|1
// structure strokes, ?sgdbg=1|2 light or structure debug, ?fglat=1 the old ground lattice).
// Runemere shares this file and stays on v3 with its own values.
export function lookV4(params, mobile, pass) {
  if (SG.v.value !== 3 || params.has('sgv')) return;
  SG.v.value = 4;
  SG.wk.value = +(params.get('sgwk') || (mobile ? 1 : 0.75));
  // (phones read one normal-map sample per cell instead of two, keep more and
  // brighter glyphs in the shade, where desktop has the second sample's strokes)
  SG.strk.value = params.has('sgstrk') ? +params.get('sgstrk') : mobile ? 0.5 : 1;
  if (mobile) { SG.dens.value.x = 0.45; SG.floor.value = 0.36; }
  if (params.has('sgfloor')) SG.floor.value = +params.get('sgfloor');   // glyph brightness in the dark
  if (params.has('sgcool')) SG.coolK.value = +params.get('sgcool');   // how far shade glyphs lean to moon blue
  if (params.has('sgshade')) SG.dens.value.x = +params.get('sgshade');  // share of cells with a glyph in the dark
  if (params.has('sgdbg')) SG.dbg.value = +params.get('sgdbg');
  if (!params.has('sgbase')) SG.base.value = VALUE.sgBase;
  if (!params.has('fgbase')) FG.base.value = VALUE.fgBase;
  if (!params.has('fgleaf')) FG.leafBase.value = VALUE.leafBase;
  if (!params.has('fgbark')) FG.barkBase.value = VALUE.barkBase;
  if (!params.has('fgcell')) FG.cell.value = 0.1;
  if (!params.has('fggrass')) FG.grass.value = VALUE.grass;
  FG.v4.value = params.get('fglat') === '1' ? 0 : 1;
  FG.sob.value = mobile ? 0 : 1;
  if (!params.has('base')) pass.mat.uniforms.uBase.value = VALUE.base;
}
// Near-lens fade for foliage: leaves and grass within a couple of metres of
// the camera thin out to ~35% (a screen-door dither, the same pattern in the
// colour and mask passes) so a crown or a blade by the lens frames the shot
// without hiding him. d is the fragment's view depth in metres.
export const NEAR_FADE_GLSL = /* glsl */`
  void nearFade(float d) {
    float keep = mix(0.35, 1.0, smoothstep(0.9, 2.8, d));
    if (keep < 1.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > keep) discard;
  }
`;
// the same for a built-in material (leaf cards and their mask copies)
export function nearFadeChunk(sh) {
  sh.vertexShader = 'varying float vNearD;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vNearD = -mvPosition.z;');
  sh.fragmentShader = 'varying float vNearD;\n' + NEAR_FADE_GLSL + sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  nearFade(vNearD);');
}

export function foliageGlyphs(mat, kind, mesh = null) {
  if (!mat || mat.userData.fg || !(mat.isMeshStandardMaterial || mat.isMeshLambertMaterial || mat.isMeshPhongMaterial)) return;
  SG.atlas.value = glyphAtlas(); SG.thin.value = glyphAtlas(true);
  // leaves: glyph cells sized in metres when the UVs allow it, else a few per card
  const mpu = kind === 'leaf' && !mat.userData.fgCard && mesh ? uvDensity(mesh) : 0;
  mat.userData.fg = kind; mat.userData.fgMpu = { value: mpu };
  const K = { ground: 0, leaf: 1, bark: 2 }[kind] ?? 0;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    if (K === 1) nearFadeChunk(sh);
    Object.assign(sh.uniforms, { uFgV4: FG.v4, uFgSob: FG.sob, uFgOn: FG.on, tSgT: SG.thin, uSgN: SG.atlasN, uSgPx: SG.px, uSgBone: SG.bone,
      uFgCell: FG.cell, uFgBase: FG.base, uFgInk: FG.ink, uFgGain: FG.gain, uFgLeafBase: FG.leafBase, uFgBarkBase: FG.barkBase, uFgBark: FG.bark, uFgMpu: mat.userData.fgMpu });
    sh.vertexShader = 'varying vec3 vFgW; varying vec2 vFgUv;\n' + sh.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>
      { vec4 fgw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          fgw = instanceMatrix * fgw;
        #endif
        vFgW = (modelMatrix * fgw).xyz; vFgUv = uv; }`);
    sh.fragmentShader = `#define FG_KIND ${K}
      uniform float uFgV4, uFgSob, uFgOn, uSgN, uSgPx, uFgCell, uFgBase, uFgInk, uFgGain, uFgLeafBase, uFgBarkBase, uFgMpu; uniform vec3 uSgBone, uFgBark; uniform sampler2D tSgT;
      varying vec3 vFgW; varying vec2 vFgUv;
      float fgHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      // one thin atlas glyph in a cell grid g (cell units); gradients from g itself
      float fgGlyph(float gi, vec2 g) {
        vec2 sf = fract(g);
        vec2 auv = vec2((gi + sf.x) / uSgN, 1.0 - sf.y);
        return textureGrad(tSgT, auv, vec2(dFdx(g.x) / uSgN, -dFdx(g.y)), vec2(dFdy(g.x) / uSgN, -dFdy(g.y))).r;
      }
` + sh.fragmentShader.replace('#include <fog_fragment>', `#include <fog_fragment>
      if (uFgOn > 0.5) {
        vec3 lit = gl_FragColor.rgb;
        float lum = dot(lit, vec3(0.299, 0.587, 0.114));
        float lk = lum * uFgGain;
        float lt = sqrt(lk / (1.0 + lk));                 // 0..1, lifted so shade still carries glyphs
        vec3 hue = lit / max(max(lit.r, max(lit.g, lit.b)), 1e-4);
      #if FG_KIND == 0
        // ground: cells on the world plane, doubling in size with distance so a
        // glyph stays about uSgPx device pixels wide (geometric mean of the two
        // screen axes: the ground is seen at a grazing angle)
        float mpp = sqrt(length(dFdx(vFgW)) * length(dFdy(vFgW)));
        float lod = exp2(max(0.0, ceil(log2(uSgPx * mpp / uFgCell))));
        vec2 g = vFgW.xz / (vec2(uFgCell, uFgCell * 1.25) * lod);
        vec2 id = floor(g);
        float h = fgHash(id + lod * 7.0), h2 = fract(h * 91.7 + 0.37);
        float road = smoothstep(0.3, 0.7, vPath);
        float k = floor(h * 6.0);
        // grass ground: . , ; / ~ |   road: . : - = o ~
        float gi = road > 0.5 ? (k < 1.0 ? 1.0 : k < 2.0 ? 3.0 : k < 3.0 ? 5.0 : k < 4.0 ? 6.0 : k < 5.0 ? 14.0 : 17.0)
                              : (k < 2.0 ? 1.0 : k < 3.0 ? 2.0 : k < 4.0 ? 4.0 : k < 5.0 ? 19.0 : 17.0);
        float ga = fgGlyph(gi, g) * step(h2, mix(0.45 + 0.35 * lt, 0.85, road)) * smoothstep(0.04, 0.16, lt);
      #ifdef TERRAIN_REAL
        if (uFgV4 > 0.5) {
          // v4: gravel, not wallpaper. The ground's own texture, blurred to the
          // cell, is read at the cell's centre and four neighbours: where it
          // steps (a stone's rim, a crack) the cell draws a stroke along the
          // step; a bright spot (a stone) gets o or a dot; flat ground mostly
          // stays empty (about two thirds of cells on the road, more off it).
          // Each glyph sits a little off its cell centre, so no lattice shows.
          vec2 csz = vec2(uFgCell, uFgCell * 1.25) * lod;
          vec2 cc = (id + 0.5) * csz;
          float L0 = tGroundLum(cc, wPath, 2.0);
          vec2 G = vec2(0.0); float avg;
          if (uFgSob < 0.5) avg = tGroundLum(cc, wPath, 4.5);   // phone: one coarser read for the stones, no strokes
          else {
            float lx0 = tGroundLum(cc - vec2(csz.x * 0.6, 0.0), wPath, 2.0), lx1 = tGroundLum(cc + vec2(csz.x * 0.6, 0.0), wPath, 2.0);
            float lz0 = tGroundLum(cc - vec2(0.0, csz.y * 0.6), wPath, 2.0), lz1 = tGroundLum(cc + vec2(0.0, csz.y * 0.6), wPath, 2.0);
            G = vec2(lx1 - lx0, lz1 - lz0);
            avg = (lx0 + lx1 + lz0 + lz1) * 0.25;
          }
          float rel = (L0 - avg) / max(avg, 0.02), gm = length(G) / max(avg, 0.02);
          vec2 jit = (vec2(fgHash(id + 3.1), fgHash(id + 7.7)) - 0.5) * 0.36;
          vec2 gj = g - jit;
          float fill = mix(0.22, 0.36, road) * (0.4 + 0.6 * lt);
          gi = 1.0; float keep = step(h2, fill);
          if (gm > 0.5) {
            vec2 e = vec2(-G.y, G.x / 1.25);
            float a = atan(abs(e.y), abs(e.x));
            gi = a < 0.4 ? 22.0 : a > 1.17 ? 18.0 : e.x * e.y > 0.0 ? 19.0 : 20.0;
            keep = step(h2, mix(0.35, 0.8, road) * smoothstep(0.5, 1.1, gm));
          } else if (rel > 0.18) {
            gi = road > 0.5 && rel > 0.32 ? 14.0 : h < 0.5 ? 1.0 : 34.0;
            keep = step(h2, mix(0.3, 0.75, road));
          } else if (uFgSob < 0.5 && rel < -0.15) {
            // (phone: a dark spot, a crack or a gap between stones, gets a short stroke at random)
            gi = h < 0.33 ? 19.0 : h < 0.66 ? 20.0 : 22.0;
            keep = step(h2, mix(0.3, 0.7, road));
          } else if (road < 0.5) gi = h < 0.4 ? 1.0 : h < 0.7 ? 2.0 : 34.0;
          ga = fgGlyph(gi, gj) * keep * smoothstep(0.04, 0.16, lt);
        }
      #endif
        vec3 base = mix(vec3(lum), lit, 0.45) * uFgBase;
        vec3 ink = mix(uSgBone, hue, mix(0.55, 0.3, road)) * (0.12 + 0.95 * lt * lt + 0.1 * road) * uFgInk;
        // the road's edge: a faint drawn line where the path fades into grass
        float pe = 1.0 - smoothstep(0.6, 1.8, abs(vPath - 0.5) / max(fwidth(vPath), 1e-5));
        gl_FragColor.rgb = base * (1.0 - 0.5 * ga) + ink * ga + uSgBone * pe * (0.05 + 0.25 * lt) * step(0.002, vPath);
      #elif FG_KIND == 1
        // leaf: the leaf's colour, darkened, with thin light strokes in its own UVs
        vec2 uv0 = uFgMpu > 0.0 ? vFgUv * uFgMpu / 0.09 : vFgUv * vec2(3.0, 2.0);
        float mpp = max(length(dFdx(uv0)), length(dFdy(uv0)));
        float lod = exp2(max(0.0, ceil(log2(mpp * uSgPx))));
        vec2 g = uv0 / lod;
        float h = fgHash(floor(g) + lod * 3.0), h2 = fract(h * 91.7 + 0.37);
        float k = floor(h * 5.0);
        float gi = lt < 0.45 ? (k < 2.0 ? 2.0 : k < 4.0 ? 19.0 : 20.0) : (k < 1.0 ? 19.0 : k < 2.0 ? 20.0 : k < 3.0 ? 18.0 : k < 4.0 ? 23.0 : 17.0);
        float ga = fgGlyph(gi, g) * step(h2, 0.5 + 0.4 * lt) * smoothstep(0.06, 0.2, lt);
        vec3 ink = mix(hue, uSgBone, 0.35) * (0.12 + 1.1 * lt * lt) * uFgInk;
        // (the leaf under the strokes: half desaturated, so foliage stays quiet and the accents carry the colour)
        gl_FragColor.rgb = mix(vec3(lum), lit, 0.55) * uFgLeafBase * (1.0 - 0.5 * ga) + ink * ga;
      #else
        // bark: dark wood under sepia contour hatching. The UVs run around the
        // branch (u) and along each section (v), so a stretched Voronoi of
        // cells drawn by their borders gives a chain of loops along the limb
        vec2 p = vFgUv * vec2(7.0, 1.6);
        vec2 ip = floor(p), fp = fract(p);
        float d1 = 8.0, d2 = 8.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 o = vec2(float(i), float(j));
          vec2 c = ip + o; c.x = mod(c.x, 7.0);            // wraps round the branch
          vec2 q = o + vec2(fgHash(c), fgHash(c + 17.3)) * 0.8 + 0.1 - fp;
          q.x *= 1.7;                                     // cells long along the limb
          float d = dot(q, q);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
        float e = sqrt(d2) - sqrt(d1);
        float fw = max(fwidth(e), 1e-4);
        float line = 1.0 - smoothstep(0.6, 1.6, e / fw);
        // when the cells shrink under a pixel, the lines fade to an even tone
        float far = smoothstep(0.12, 0.35, max(fwidth(p.x), fwidth(p.y)));
        line = mix(line, 0.3, far);
        vec3 ink = uFgBark * (0.12 + 0.9 * lt) * uFgInk;
        gl_FragColor.rgb = lit * uFgBarkBase + ink * line;
      #endif
      }`);
  };
  const key = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
  mat.customProgramCacheKey = () => key + '|fg' + K + (mpu > 0 ? 'm' : '');
  mat.needsUpdate = true;
}

const COMPOSITE = {
  uniforms: {
    tColor: { value: null }, tMask: { value: null }, tGlyph: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) }, uCell: { value: new THREE.Vector2(8, 12) }, uKCell: { value: new THREE.Vector2(4, 6) },
    uCount: { value: GLYPHS.length }, uMono: { value: 0 }, uMonoCol: { value: lin('amber') },   // the 'Amber' palette button
    uGain: { value: 3.4 }, uAtlasN: { value: ATLAS.length },
    uWaterCol: { value: lin('teal') }, uWaterDeep: { value: lin('tealDeep') },
    uFog: { value: lin('indigo') },
    uAll: { value: 0.9 }, uAllCell: { value: 1.0 }, uLevels: { value: 6 },
    // look v2 (?look=v2): black negative space + depth-edge outline glyphs
    uLook: { value: 0 }, uRaw: { value: 0 }, tDepth: { value: null }, uNear: { value: 0.1 }, uFar: { value: 900 },
    uBlack: { value: 0.36 }, uEdgeT: { value: 0.022 }, uBone: { value: lin('bone') },
    uSky: { value: 0.55 },
    tEdge: { value: null }, uGrid: { value: new THREE.Vector2(1, 1) }, uEdgeRT: { value: 0 },
    uBase: { value: 0.1 }, uSharp: { value: 1 }, uStroke: { value: 1 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    #include <packing>
    uniform sampler2D tColor, tMask, tGlyph, tDepth;
    uniform vec2 uRes, uCell, uKCell; uniform float uCount, uAtlasN, uMono, uGain, uAll, uAllCell, uLevels; uniform vec3 uMonoCol, uWaterCol, uWaterDeep, uFog;
    uniform float uLook, uRaw, uNear, uFar, uBlack, uEdgeT, uSky, uSgV, uBase; uniform vec3 uBone;
    varying vec2 vUv;
    const float EDGE0 = ${GLYPHS.length + EXTRA.length}.0;   // atlas index of '|'
    ${EDGE_GLSL}
    // per-pixel edge test (the knight's own grid and ?dcell=); the main cell
    // grid reads the edge pass instead (edgeCell), which is steadier
    vec2 edgeAt(vec2 c0, vec2 cs, float k) {
      Ring r = ring(c0, cs);
      float s = smoothstep(uEdgeT * k, uEdgeT * k * 2.5, r.lap);
      s *= mix(1.0, 0.3, smoothstep(18.0, 70.0, 1.0 / max(r.zc, 1e-5)));   // far outlines recede
      if (s <= 0.0) return vec2(0.0);
      return vec2(s, EDGE0 + orient(r));
    }
    uniform sampler2D tEdge; uniform vec2 uGrid; uniform float uEdgeRT;
    vec2 edgeCell(vec2 px) {
      vec4 e = texture2D(tEdge, (floor(px / uCell) + 0.5) / uGrid);
      return vec2(e.r, EDGE0 + floor(e.g * 4.0 + 0.5));
    }
    uniform float uSharp, uStroke;
    vec2 gCs;   // cell size in px for the glyph being drawn (sets the atlas mip level)
    float glyph(float gi, vec2 f) {
      vec2 uv = vec2((gi + f.x) / uAtlasN, 1.0 - f.y);
      if (uLook < 0.5) return textureLod(tGlyph, uv, 0.0).r;
      // gradients from the cell size, not dFdx: fract() jumps at cell borders.
      // uSharp < 1 reads a finer mip level so thin strokes stay crisp instead
      // of blurring over two pixels; cells are locked to the screen grid, so
      // this cannot shimmer
      float k = gi >= EDGE0 && gi < EDGE0 + 4.5 ? uStroke : 1.0;   // hairline strokes cover less, so they burn a little brighter
      return min(1.0, textureGrad(tGlyph, uv, vec2(uSharp / (gCs.x * uAtlasN), 0.0), vec2(0.0, uSharp / gCs.y)).r * k);
    }
    float bayer(vec2 p) {
      vec2 q = mod(floor(p), 4.0);
      float m[16];
      m[0]=0.;m[1]=8.;m[2]=2.;m[3]=10.;m[4]=12.;m[5]=4.;m[6]=14.;m[7]=6.;m[8]=3.;m[9]=11.;m[10]=1.;m[11]=9.;m[12]=15.;m[13]=7.;m[14]=13.;m[15]=5.;
      int k = int(q.y * 4.0 + q.x);
      float v = 0.0;
      for (int j = 0; j < 16; j++) if (j == k) v = m[j];
      return (v + 0.5) / 16.0;
    }
    // look v2: glyphs on black. Shadows are crushed to nothing, lit areas get a
    // sparse brightness glyph, and depth edges get an oriented stroke.
    // palette (look v2): bone white for everything except strong colour, which
    // survives as an accent (lanterns, windows, the vermilion cape)
    vec3 accent(vec3 hue) {
      float sat = 1.0 - min(hue.r, min(hue.g, hue.b));
      return mix(uBone, hue, 0.06 + 0.84 * smoothstep(0.55, 0.85, sat));
    }
    vec3 looked(vec3 raw, vec2 px, float sky, float fol, float gnd) {
      vec2 cs = max(uCell * uAllCell, vec2(3.0, 5.0));
      gCs = cs;
      vec2 f = fract(px / cs);
      vec2 c0 = (floor(px / cs) + 0.5) * cs / uRes;
      vec3 cc = texture2D(tColor, c0).rgb;
      float lum = dot(cc, vec3(0.299, 0.587, 0.114));
      float lk = lum * uGain * 0.8;
      float lv = lk / (1.0 + lk);
      vec3 hue = cc / max(max(cc.r, max(cc.g, cc.b)), 1e-4);
      if (sky > 0.5) return max(raw, 0.0) * uSky;   // sky: dimmed, smooth (no ordered dither); keeps the moon, stars and dusk glow
      vec2 ed = uEdgeRT > 0.5 && cs == uCell ? edgeCell(px) : edgeAt(c0, cs, fol > 0.5 ? 3.0 : 1.0);
      // unclassified things (not ground, not foliage) keep a dim shaded base
      // under their glyphs instead of falling to flat black, so shadowed walls
      // still read as form (uBase 0 brings the black negative space back)
      vec3 base = gnd + fol < 0.5 ? mix(vec3(dot(raw, vec3(0.299, 0.587, 0.114))), raw, 0.6) * uBase : vec3(0.0);
      if (uLook > 1.5) return vec3(ed.x, ed.y / uAtlasN, texture2D(tDepth, vUv).x * 0.3);   // ?look=v2dbg: edge strength, glyph
      if (ed.x > 0.0) {
        // grass and leaves keep their own colour and stay quieter than built shapes
        vec3 col = fol > 0.5 ? mix(uBone, hue, 0.7) * (0.08 + 1.1 * lv) : accent(hue) * (0.42 + 1.2 * lv);
        return base + col * glyph(ed.y, f) * ed.x;
      }
      float road = 0.0;
      if (gnd > 0.5) {
        // the ground's mask carries the road (green channel): stroke the road's
        // edges, so paths read as drawn lanes even from the map view
        vec2 dx = vec2(cs.x, 0.0) / uRes, dy = vec2(0.0, cs.y) / uRes;
        road = texture2D(tMask, c0).g;
        float pl = texture2D(tMask, c0 - dx).g, pr = texture2D(tMask, c0 + dx).g;
        float pd = texture2D(tMask, c0 - dy).g, pu = texture2D(tMask, c0 + dy).g;
        if (road > 0.5 && min(min(pl, pr), min(pd, pu)) < 0.5) {
          float gx = pr - pl, gy = pu - pd;
          float gr = abs(gx) > abs(gy) * 1.8 ? EDGE0 : (abs(gy) > abs(gx) * 1.8 ? EDGE0 + 4.0 : (gx * gy > 0.0 ? EDGE0 + 2.0 : EDGE0 + 1.0));
          return accent(hue) * (0.22 + 0.9 * lv) * glyph(gr, f);
        }
      }
      float t = (lv - uBlack) / (1.0 - uBlack);
      if (t <= 0.0) {
        // ground just under the cut keeps a faint dot texture instead of going
        // flat black (every cell on the road, every other cell off it);
        // walls and everything else stay black
        float b = (lv - uBlack * 0.45) / (uBlack * 0.55);
        vec2 cl = floor(px / cs);
        if (gnd < 0.5 || b <= 0.0 || (road < 0.5 && mod(cl.x + cl.y, 2.0) > 0.5)) return base;
        return (accent(hue) * 0.55 + vec3(lum)) * (0.1 + 0.25 * b + 0.12 * road) * glyph(road > 0.5 ? 2.0 : 1.0, f);
      }
      // fill stays sparse: mid tones land on . , : ; and only highlights get dense glyphs
      float gi = clamp(floor(pow(t, 1.4) * (uCount - 1.0) + 0.5), 1.0, uCount - 1.0);
      vec3 ink = (fol > 0.5 ? hue : accent(hue)) * (0.12 + 0.8 * t) + vec3(lum) * 0.25;
      return base + ink * glyph(gi, f);
    }
    // everything that isn't a special ASCII surface: posterised, ordered-dithered
    // colour under a fine grid of glyphs picked from the cell's brightness
    vec3 dithered(vec3 raw, vec2 px, float sky) {
      if (uLook > 0.5) return looked(raw, px, sky, 0.0, 0.0);
      vec3 g = sqrt(max(raw, 0.0));                    // dither in a perceptual-ish space
      vec3 q = floor(g * uLevels + bayer(px * 0.5)) / uLevels;
      vec3 dith = q * q;
      if (sky > 0.5) return mix(raw, dith, 0.8);
      vec2 cs = max(uCell * uAllCell, vec2(3.0, 5.0));
      vec2 f = fract(px / cs);
      vec2 c0 = (floor(px / cs) + 0.5) * cs / uRes;
      vec3 cc = texture2D(tColor, c0).rgb;
      float lum = dot(cc, vec3(0.299, 0.587, 0.114));
      // local detail (cell centre vs. this pixel's neighbourhood) and a little
      // per-cell jitter vary the characters across flat surfaces
      vec3 cn = texture2D(tColor, c0 + vec2(cs.x, 0.0) / uRes).rgb;
      float det = abs(lum - dot(cn, vec3(0.299, 0.587, 0.114)));
      float lk = lum * uGain * 0.7;
      float lv = clamp(lk / (1.0 + lk) * 1.35 + det * 1.5 + (fract(sin(dot(floor(px / cs), vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.16, 0.0, 1.0);
      float gi = floor(lv * (uCount - 1.0) + 0.5);
      float gl = glyph(gi, f);
      vec3 hue = cc / max(max(cc.r, max(cc.g, cc.b)), 1e-4);
      vec3 ink = cc * 1.25 + hue * lv * 0.35;
      // keep a dim dithered image under the glyphs, so shapes still read
      return mix(dith, dith * 0.28 + ink * gl, uAll);
    }
    void main() {
      vec2 px = vUv * uRes;
      float mpx = texture2D(tMask, vUv).r;
      bool knight = mpx > 0.4 && mpx < 0.6;
      bool water = mpx >= 0.6 && mpx < 0.78;
      vec2 cs = knight ? (uLook > 0.5 ? uKCell : uCell * 0.5) : uCell;
      gCs = cs;
      vec2 cell = floor(px / cs);
      vec2 c0 = (cell + 0.5) * cs / uRes;
      vec2 o = cs * 0.25 / uRes;
      vec2 f = fract(px / cs);
      // average the cell's data over the samples that share this pixel's surface
      vec4 acc = vec4(0.0); float w = 0.0;
      for (int i = 0; i < 4; i++) {
        vec2 q = c0 + o * vec2(i == 0 || i == 2 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0);
        float mq = texture2D(tMask, q).r;
        float m = step(0.25, mq) * (1.0 - step(0.09, abs(mq - mpx)));
        acc += texture2D(tColor, q) * m; w += m;
      }
      vec4 cd = w > 0.0 ? acc / w : texture2D(tColor, vUv);
      vec3 raw = texture2D(tColor, vUv).rgb;
      if (uRaw > 0.5) { gl_FragColor = vec4(raw, 1.0); return; }
      if (uMono > 0.5) raw = uMonoCol * dot(raw, vec3(0.3, 0.55, 0.15)) * 1.6;
      if (mpx > 0.15 && mpx < 0.25) { gl_FragColor = vec4(raw, 1.0); return; }      // clear: real colour
      if (mpx > 0.25 && mpx < 0.35) {      // surface glyphs (drawn by the material itself), plus outline strokes
        gCs = uCell;
        vec2 sc0 = (floor(px / uCell) + 0.5) * uCell / uRes;
        vec2 ed = uEdgeRT > 0.5 ? edgeCell(px) : edgeAt(sc0, uCell, 1.0);
        // outline only where the surface meets something else (its silhouette)
        float inside = 1.0;
        for (int i = 0; i < 4; i++) {
          vec2 d = vec2(i == 0 ? -1.0 : i == 1 ? 1.0 : 0.0, i == 2 ? -1.0 : i == 3 ? 1.0 : 0.0) * uCell * 0.5 / uRes;
          float mq = texture2D(tMask, sc0 + d).r;
          inside *= step(0.25, mq) * step(mq, 0.35);
        }
        vec3 col = raw;
        if (mpx > 0.315 && uSgV < 2.5) inside = 0.0;      // v2: landmarks keep every outline (arches, wall tops)
        // v3: the shaded stone carries the form, so only silhouettes get strokes, softer on landmarks
        if (ed.x > 0.0 && inside < 0.5) col = max(col, uBone * (mpx > 0.315 ? (uSgV < 2.5 ? 0.6 : 0.45) : 0.95) * ed.x * glyph(ed.y, fract(px / uCell)));
        gl_FragColor = vec4(col, 1.0); return;
      }
      if (mpx < 0.25 && uLook > 0.5) { gl_FragColor = vec4(looked(raw, px, step(0.05, mpx), step(0.02, mpx) * step(mpx, 0.05), step(0.004, mpx) * step(mpx, 0.02)), 1.0); return; }
      if (mpx < 0.25) { gl_FragColor = vec4(uAll > 0.0 ? dithered(raw, px, step(0.05, mpx)) : raw, 1.0); return; }

      if (water && uLook > 0.5) { gl_FragColor = vec4(raw, 1.0); return; }   // look v2: the water draws its own glyphs (js/world.js)
      vec3 ascii;
      if (water) {
        // r drop/ripple size, g flow streak, b reflected brightness, a fog
        float rip = cd.r, flo = cd.g, br = cd.b, fogf = cd.a;
        float gi; float lit;
        if (rip > 0.8) { gi = uCount + 2.0; lit = 1.15; }          // 0
        else if (rip > 0.58) { gi = uCount + 1.0; lit = 1.0; }     // O
        else if (rip > 0.36) { gi = uCount; lit = 0.9; }           // o
        else if (rip > 0.2) { gi = 1.0; lit = 0.75; }              // .
        else if (flo > 0.5) { gi = 6.0; lit = 0.7; }               // =
        else if (flo > 0.3) { gi = uCount + 3.0; lit = 0.6; }      // ~
        else if (flo > 0.16) { gi = 5.0; lit = 0.5; }              // -
        else {
          // v2: calm water is mostly dark teal; only reflections carry glyphs
          float lv = uLook > 0.5 ? pow(clamp((br - 0.38) * 1.7, 0.0, 1.0), 1.1) : pow(clamp((br - 0.22) * 1.3, 0.0, 1.0), 0.85);
          gi = floor(lv * (uCount - 1.0) + 0.5); lit = 0.25 + 0.9 * lv;
        }
        vec3 col = uWaterCol * (lit * (0.55 + 0.7 * clamp(br, 0.0, 1.4)));
        col = mix(col, uMonoCol * lit * 1.2, uMono);
        ascii = col * glyph(gi, f) + uWaterDeep * (0.6 + br) * (uLook > 0.5 ? 0.7 : 1.0);
        ascii = mix(ascii, uFog, fogf);
      } else {
        vec3 cc = cd.rgb;
        float lum = dot(cc, vec3(0.299, 0.587, 0.114));
        float lv = pow(clamp((lum * uGain - 0.06) / 0.94, 0.0, 1.0), 0.75);
        // the knight and landmarks never sink into blank glyphs
        float floorLv = knight ? 0.34 : ((mpx > 0.78 && mpx < 0.95) ? 0.24 : 0.0);
        lv = max(lv, floorLv * step(0.5, w));
        float gi = floor(lv * (uCount - 1.0) + 0.5);
        vec3 hue = cc / max(max(cc.r, max(cc.g, cc.b)), 1e-4);
        vec3 colGlyph = mix(hue * (0.35 + 1.9 * lv) + cc * 0.6, uMonoCol * (0.25 + 1.7 * lv), uMono);
        ascii = colGlyph * glyph(gi, f) + cc * 0.035;
        if (uLook > 0.5) {
          // no floor and no colour wash: shadowed armour goes black like
          // everything else, lit plates keep sparse glyphs, and the outline
          // carries the silhouette
          float lv0 = pow(clamp((lum * uGain - 0.06) / 0.94, 0.0, 1.0), 0.75);
          float t = (lv0 - uBlack * 0.8) / (1.0 - uBlack * 0.8);
          float gk = clamp(floor(pow(max(t, 0.0), 1.2) * (uCount - 1.0) + 0.5), 1.0, uCount - 1.0);
          ascii = t > 0.0 ? mix(hue * (0.3 + 1.6 * t) + cc * 0.5, uMonoCol * (0.25 + 1.7 * t), uMono) * glyph(gk, f) : vec3(0.0);
          vec2 ed = edgeAt(c0, cs, knight ? 0.6 : 1.0);
          if (ed.x > 0.0) ascii = mix(ascii, mix(uBone, hue, 0.15) * ((knight ? 1.0 : 0.6) + 1.2 * lv0) * glyph(ed.y, f), ed.x);   // the knight's outline reads even at night
        }
      }
      gl_FragColor = vec4(ascii, 1.0);
    }`,
};

export class AsciiPass extends Pass {
  constructor(scene, camera, opts = {}) {
    super();
    this.scene = scene; this.camera = camera;
    this.cellCss = opts.cell || 7;
    this.enabled = true;
    this.ascii = true;          // false = show the plain render (debug)
    const rtOpts = { type: THREE.HalfFloatType, depthBuffer: true, samples: opts.samples || 0 };   // MSAA on the colour pass
    this.colorRT = new THREE.WebGLRenderTarget(1, 1, rtOpts);
    this.maskRT = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true });
    this.maskRT.depthTexture = new THREE.DepthTexture(1, 1);   // look v2 reads it for edge glyphs
    this.mat = new THREE.ShaderMaterial({
      uniforms: Object.assign(THREE.UniformsUtils.clone(COMPOSITE.uniforms), { uSgV: SG.v }),
      vertexShader: COMPOSITE.vertexShader, fragmentShader: COMPOSITE.fragmentShader,
      depthTest: false, depthWrite: false,
    });
    this.mat.uniforms.tGlyph.value = glyphAtlas();
    // look v2 edge pass: one texel per glyph cell, ping-ponged so each frame
    // can see the last one's strokes (see EDGE_PASS)
    const eOpts = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.edgeRT = [new THREE.WebGLRenderTarget(1, 1, eOpts), new THREE.WebGLRenderTarget(1, 1, eOpts)];
    this.edgeMat = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.clone(EDGE_PASS.uniforms), vertexShader: EDGE_PASS.vertexShader, fragmentShader: EDGE_PASS.fragmentShader, depthTest: false, depthWrite: false });
    this.edgeQuad = new FullScreenQuad(this.edgeMat);
    this.edgeMat.uniforms.uEdgeT.value = this.mat.uniforms.uEdgeT.value;
    this.camPrev = new THREE.Matrix4(); this.camHas = false;
    rawUniforms.tGlyphA.value = glyphAtlas(); rawUniforms.uGAN.value = ATLAS.length;
    this.fxScene = new THREE.Scene();   // look v2: glyph particles, drawn over the composite
    this.quad = new FullScreenQuad(this.mat);
    this.white = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    this.shadowsOnce = true;    // the mask pass reuses the colour pass's shadow maps (false: draws them again, as before)
    this.swaps = [];
    this.needsSwap = true;
  }

  // ASCII surfaces are opt-in: userData.water, .fine (knight), .landmark or
  // .ascii. Everything else is raw: raw shader materials blank themselves via
  // uMask, other materials are swapped to black for the mask pass.
  collect() {
    this.swaps = [];
    const grey = (v) => new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(v, v, v, THREE.LinearSRGBColorSpace), fog: false });
    this.black = this.black || grey(0);
    this.leafMark = this.leafMark || new THREE.Color().setRGB(0.035, 0.035, 0.035, THREE.LinearSRGBColorSpace);
    this.maskMats = this.maskMats || { fine: grey(0.5), water: grey(0.7), landmark: grey(0.85), ascii: grey(1), clear: grey(0.2), surface: grey(0.3), surfaceL: grey(0.33), fg: grey(0.22) };
    const gm = (r) => new THREE.ShaderMaterial({
      vertexShader: 'attribute float aPath; varying float vP; void main(){ vP = aPath; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying float vP; void main(){ gl_FragColor = vec4(${r}, clamp(vP, 0.0, 1.0), 0.0, 1.0); }`,
    });
    this.groundMask = this.groundMask || gm('0.012');
    this.groundMaskFg = this.groundMaskFg || gm('0.22');   // the ground prints its own glyphs (foliageGlyphs)
    this.fgLeafMark = this.fgLeafMark || new THREE.Color().setRGB(0.22, 0.22, 0.22, THREE.LinearSRGBColorSpace);
    this.leafMasks = this.leafMasks || new Map();
    this.hidden = [];
    let count = 0;
    this.scene.traverse((o) => {
      if (!o.isMesh && !o.isPoints) return;
      count++;
      const u = o.userData;
      if (u.noMask) { this.hidden.push(o); return; }
      const fg = FG.on.value > 0.5 && [].concat(o.material).some((m) => m && m.userData.fg);
      if (u.ground) { u.maskMat = fg ? this.groundMaskFg : this.groundMask; this.swaps.push(o); return; }
      const sg = SG.on.value > 0.5 && [].concat(o.material).some((m) => m && m.userData.sg);
      const card = (m) => m && m.alphaTest > 0 && m.map;
      const kind = u.clear ? 'clear' : fg && !card(o.material) ? 'fg' : sg ? (u.fine ? 'surface' : 'surfaceL') : u.raw ? null : u.fine ? 'fine' : u.water ? 'water' : u.landmark ? 'landmark' : u.ascii ? 'ascii' : null;
      if (!kind) {
        if (!(o.material.uniforms && o.material.uniforms.uMask)) {
          // alpha-cut cards (leaves) keep their cut-out, or the surface behind
          // them would lose its mask through the gaps
          const m = o.material;
          // (leaf cards write the 'foliage' mask value, 0.035, so look v2 can keep their outlines quiet)
          if (m.alphaTest > 0 && m.map) {
            // (cards that print their own glyphs are marked 'fg' instead; props
            // can be collected before worldGlyphs reaches them, so check again)
            const mark = fg && m.userData.fg ? this.fgLeafMark : this.leafMark;
            if (!this.leafMasks.has(m) || !this.leafMasks.get(m).color.equals(mark)) {
              const lm = new THREE.MeshBasicMaterial({ color: mark, map: m.map, alphaTest: m.alphaTest, side: m.side, fog: false });
              // the texture only cuts the card out; its colour must not scale the mask value
              lm.onBeforeCompile = (sh) => {
                sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.a *= texture2D(map, vMapUv).a;');
                if (m.userData.fg === 'leaf') nearFadeChunk(sh);   // (matches the colour pass)
              };
              lm.customProgramCacheKey = () => 'leafmask' + (m.userData.fg === 'leaf' ? '|nf' : '');
              this.leafMasks.set(m, lm);
            }
            u.maskMat = this.leafMasks.get(m);
          } else u.maskMat = this.black;
          this.swaps.push(o);
        }
        return;
      }
      u.maskMat = this.maskMats[kind];
      this.swaps.push(o);
    });
    this.count = count;
  }

  // props stream in after boot; anything added since the last collect() would
  // draw into the mask with its own colours, so check now and then
  recollectIfChanged() {
    let n = 0;
    this.scene.traverse((o) => { if (o.isMesh || o.isPoints) n++; });
    if (n !== this.count) this.collect();
  }

  setSize(w, h) {
    this.colorRT.setSize(w, h); this.maskRT.setSize(w, h);
    // three's setSize resizes the colour texture but not the depth texture, so
    // after the first resize (a quality step lowering the pixel ratio) the mask
    // pass drew into a target whose depth was the old size: the depth read as
    // empty, and the mist put the whole frame 80 m away (white at noon). The
    // same object is kept (the mist and the sparks hold it) and remade at the new size.
    const dt = this.maskRT.depthTexture, mw = this.maskRT.width, mh = this.maskRT.height;
    if (dt.image.width !== mw || dt.image.height !== mh) { dt.dispose(); dt.image.width = mw; dt.image.height = mh; dt.needsUpdate = true; }
    rawUniforms.uScreen.value.set(w, h);
    this.mat.uniforms.uRes.value.set(w, h);
    const pr = w / Math.max(1, window.innerWidth);
    const cw = this.cellCss * pr;
    this.mat.uniforms.uCell.value.set(Math.round(cw), Math.round(cw * 1.6));
    rawUniforms.uCellPx.value.copy(this.mat.uniforms.uCell.value);
    const kw = (this.knightCss || this.cellCss * 0.7) * pr;
    this.mat.uniforms.uKCell.value.set(Math.max(3, Math.round(kw)), Math.max(5, Math.round(kw * 1.6)));
    const c = this.mat.uniforms.uCell.value, gw = Math.ceil(w / c.x), gh = Math.ceil(h / c.y);
    this.edgeRT.forEach((t) => t.setSize(gw, gh));
    this.mat.uniforms.uGrid.value.set(gw, gh);
    const eu = this.edgeMat.uniforms;
    eu.uGrid.value.set(gw, gh); eu.uCell.value.copy(c); eu.uRes.value.set(w, h); eu.uHist.value = 0;   // history is stale after a resize
    // look v2: thin type and hairline outline strokes sized to the cell (#14)
    if (this.mat.uniforms.uLook.value > 0.5 && this.lineAtlas !== false) { this.mat.uniforms.tGlyph.value = glyphAtlas(true, c.x); this.mat.uniforms.uSharp.value = 0.5; this.mat.uniforms.uStroke.value = 1.35; }
  }

  // look v2: cell outline strokes for this frame, from the depth ring and the
  // last frame's strokes. Camera motion (position and turn, per frame) fades
  // the history out, since cells then show different things than before.
  renderEdges(renderer) {
    const eu = this.edgeMat.uniforms, u = this.mat.uniforms;
    const cw = this.camera.matrixWorld, e = cw.elements, p = this.camPrev.elements;
    let motion = 1;
    if (this.camHas) {
      const dp = Math.hypot(e[12] - p[12], e[13] - p[13], e[14] - p[14]);
      const fz = Math.min(1, Math.max(-1, e[8] * p[8] + e[9] * p[9] + e[10] * p[10]));
      const px = Math.min(1, Math.max(-1, e[0] * p[0] + e[1] * p[1] + e[2] * p[2]));
      const ang = Math.acos(Math.min(fz, px));
      // in cells: a turn of one cell's angle, or a step that shifts near things by about a cell
      const cellAng = (this.camera.fov * Math.PI / 180) * u.uCell.value.y / Math.max(1, u.uRes.value.y);
      motion = THREE.MathUtils.clamp((ang / cellAng + dp * 1.5) - 0.15, 0, 1);
    }
    this.camPrev.copy(cw); this.camHas = true;
    const [src, dst] = this.edgeRT;
    eu.tDepth.value = this.maskRT.depthTexture; eu.tMask.value = this.maskRT.texture; eu.tPrev.value = src.texture;
    eu.uNear.value = this.camera.near; eu.uFar.value = this.camera.far; eu.uEdgeT.value = u.uEdgeT.value;
    eu.uMotion.value = motion;
    renderer.setRenderTarget(dst);
    this.edgeQuad.render(renderer);
    eu.uHist.value = 1;
    this.edgeRT = [dst, src];
    u.tEdge.value = dst.texture; u.uEdgeRT.value = 1;
  }

  render(renderer, writeBuffer) {
    const now = performance.now();
    if (this.ascii && this.count !== undefined && now - (this.lastCheck || 0) > 500) { this.lastCheck = now; this.recollectIfChanged(); }
    const bg = this.scene.background;
    const info = renderer.info.render, pf = this.perf || (this.perf = {}), c0 = info.calls, t0 = info.triangles;
    renderer.setRenderTarget(this.colorRT);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    pf.color = info.calls - c0; pf.colorTris = info.triangles - t0;

    if (this.ascii) {
      // mask pass
      const mats = this.swaps.map((m) => m.material);
      this.swaps.forEach((m) => { m.material = m.userData.maskMat || this.white; });
      const fog = this.scene.fog; this.scene.fog = null; this.scene.background = null;
      const hid = this.hidden.filter((o) => o.visible);
      hid.forEach((o) => { o.visible = false; });
      rawUniforms.uMask.value = 1;
      renderer.setRenderTarget(this.maskRT);
      renderer.setClearColor(this.skyMark || (this.skyMark = new THREE.Color().setRGB(0.1, 0.1, 0.1, THREE.LinearSRGBColorSpace)), 1); renderer.clear();   // sky marker
      // the colour pass has just drawn this frame's shadow maps and no mask
      // material reads them: without this, three would draw them all again
      const sm = renderer.shadowMap, smAuto = sm.autoUpdate, smNeeds = sm.needsUpdate;
      if (this.shadowsOnce) { sm.autoUpdate = false; sm.needsUpdate = false; }
      const c1 = info.calls, t1 = info.triangles;
      renderer.render(this.scene, this.camera);
      pf.mask = info.calls - c1; pf.maskTris = info.triangles - t1;
      sm.autoUpdate = smAuto; sm.needsUpdate = smNeeds;
      renderer.setClearColor(0x000000, 1);
      rawUniforms.uMask.value = 0;
      hid.forEach((o) => { o.visible = true; });
      this.swaps.forEach((m, i) => { m.material = mats[i]; });
      this.scene.fog = fog; this.scene.background = bg;
    }

    const u = this.mat.uniforms;
    if (this.ascii && u.uLook.value > 0.5 && this.edgePass !== false) this.renderEdges(renderer); else u.uEdgeRT.value = 0;
    u.tDepth.value = this.maskRT.depthTexture; u.uNear.value = this.camera.near; u.uFar.value = this.camera.far;
    u.uRaw.value = this.ascii ? 0 : 1;
    this.mat.uniforms.tColor.value = this.colorRT.texture;
    this.mat.uniforms.tMask.value = this.ascii ? this.maskRT.texture : null;
    if (!this.ascii) { this.mat.uniforms.tMask.value = this.blackTex || (this.blackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)); this.blackTex.needsUpdate = true; }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
    if (this.ascii && this.fxScene.children.length) {
      rawUniforms.tSceneDepth.value = this.maskRT.depthTexture;
      const ac = renderer.autoClear; renderer.autoClear = false;
      renderer.render(this.fxScene, this.camera);
      renderer.autoClear = ac;
    }
  }
}

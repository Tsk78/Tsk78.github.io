// Idea 7, cartography (contour lines): the ground carries faint contour
// lines, one every 4 m of height and a stronger index line every 20 m, so a
// hillside shows its shape (spurs, hollows, the steepness in the spacing)
// instead of one even field of dashes. The lines only lift the light under
// the surface glyphs, so they come out as threads of brighter glyphs, not as
// drawn strokes. They fade with distance before they would alias.
//
// The same hook reads a light-pool map (the lanterns, idea 8): a small
// texture over the valley, baked once, that warms the ground round each
// lantern. One texture read per ground pixel, no extra draw calls.
import * as THREE from 'three';
import { WORLD } from '../geo.js';
import { lin } from '../../../js/palette.js';
import { GU } from '../glyphs.js';

const PF_RANGE = 4;   // terrain.js path field: a byte encodes -4..4 m
const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); blank.needsUpdate = true;
export const GROUND = {
  uCtOn: { value: 1 }, uCtStep: { value: 4 }, uCtAmt: { value: 0.35 },
  tPool: { value: blank }, uPool: { value: new THREE.Vector4(0, 0, 1, 1) }, uPoolAmt: { value: 0 },
  uBoneC: { value: lin('bone') }, uAmberC: { value: lin('amber') },
  // the time of day's ground (sky.js look binds these): grass and path tints, and how much they apply
  uGG: { value: lin('moss') }, uGP: { value: lin('ash') }, uGTint: { value: 0 }, uGHill: { value: lin('haze') },
  // the ground's own surface-glyph look (overrides SG for it alone): more of its colour shows, and its ink takes its hue
  uSgBase: { value: 0.25 }, uSgInk: { value: 0.35 },
  // the key light (sky.js look): the high fells shade their facets by it
  uRmSunD: { value: new THREE.Vector3(0, 1, 0) }, uRmMoonD: { value: new THREE.Vector3(0, 1, 0) }, uRmSunK: { value: 1 },
};
// sky.js look: the ground follows the time of day
export function tintGround(look) { GROUND.uGG = look.gG; GROUND.uGP = look.gP; GROUND.uGHill = look.rN; GROUND.uGTint.value = 1; GROUND.uSgBase.value = 0.6; GROUND.uSgInk.value = 0.8;
  if (look.uSunDir) { GROUND.uRmSunD = look.uSunDir; GROUND.uRmMoonD = look.uMoonDir; GROUND.uRmSunK = look.uSun; } }

// the path's glyphs (the reference): dark earth strewn with small pale
// flecks, instead of the field's sparse crosses and bars. Edits the
// surface-glyph block (js/ascii.js surfaceGlyphs) already in the shader: on
// the path its cells are smaller and their rows staggered, each is a small
// mark (. , ' and a short -, never the edge-to-edge strokes that joined into
// bricks), about half print, and the ink is pale (bone, a trace of the
// earth's hue), still lit a little in the dark. The high fells get sparse,
// faint marks on a dark mass. Elsewhere nothing changes.
const DASH = [
  ['vec2 g = suv / (vec2(uSgCell, uSgCell * 1.6) * sgLod);',
   'float rmPathK = step(0.5, rmGP), rmHillK = smoothstep(14.0, 30.0, vCtW.y) * (1.0 - rmPathK);\n' +
   // off the path the cells are sized per axis, from how fast each axis of the
   // glyph plane runs across the screen: one size for both (from the faster
   // axis) stretched the glyphs on the foreshortened field and the steep fells
   // into long dashes and slashes; now they stay short, fine marks to the horizon
   '        vec2 rmC0 = vec2(uSgCell, uSgCell * 1.6) * mix(1.0, 0.5, rmHillK), rmSd = max(abs(dFdx(suv)), abs(dFdy(suv)));\n' +
   '        vec2 rmCell = rmC0 * exp2(clamp(ceil(log2(uSgPx * mix(0.8, 0.6, rmHillK) * rmSd / rmC0)), -1.0, 12.0));\n' +
   '        vec2 g = suv / mix(rmCell, vec2(uSgCell, uSgCell * 1.6) * sgLod * 0.5, rmPathK);\n' +
   '        g.x += rmPathK * fract(floor(g.y) * 0.618034);   // the path\'s rows staggered, so the flecks scatter instead of lining up'],
  ['vec2 auv = vec2((gi + sf.x) / uSgN, 1.0 - sf.y);',
   'if (rmPathK > 0.5) { float hk = fract(h * 7.13); gi = hk < 0.34 ? 1.0 : hk < 0.6 ? 2.0 : hk < 0.84 ? 34.0 : 5.0; }   // small flecks: . , \' -\n        else if (rmHillK > 0.5) { float hk = fract(h * 5.31); gi = hk < 0.22 ? 19.0 : hk < 0.42 ? 20.0 : hk < 0.7 ? 34.0 : hk < 0.86 ? 1.0 : 2.0; }   // short marks: / \\ \' . , (more slashes chained into zigzags)\n        vec2 auv = vec2((gi + sf.x) / uSgN, 1.0 - sf.y);'],
  ['ga *= v4 ? 1.0 : v3 ? smoothstep(0.08, 0.2, lt) : smoothstep(uSgBlack, uSgBlack + 0.12, lv);',
   'float gaPath = ga * step(fract(h * 91.7 + 0.37), 0.62), gaHill = ga * step(fract(h * 91.7 + 0.37), 0.5);\n        ga *= v4 ? 1.0 : v3 ? smoothstep(0.08, 0.2, lt) : smoothstep(uSgBlack, uSgBlack + 0.12, lv);'],
  ['gl_FragColor.rgb = base * (1.0 - 0.5 * ga) + ink * br * ga;',
   'gl_FragColor.rgb = base * (1.0 - 0.5 * ga) + ink * br * ga;\n          gl_FragColor.rgb = mix(gl_FragColor.rgb, base * (1.0 - 0.2 * gaPath) + mix(uSgBone, hue, 0.2) * (0.45 - 0.2 * uNight + 0.8 * lt) * gaPath, rmPathK);\n          { float rmGrassK = (1.0 - smoothstep(0.05, 0.3, rmGP)) * (1.0 - rmHillK) * uGTint; vec3 dh = diffuseColor.rgb / max(max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), 1e-4);\n            gl_FragColor.rgb = mix(gl_FragColor.rgb, dh * dot(gl_FragColor.rgb, vec3(0.333)) * 1.2, 0.55 * rmGrassK); }   // the field between blades stays green under violet light\n          gl_FragColor.rgb = mix(gl_FragColor.rgb, base * 0.75 * (1.0 - 0.3 * gaHill) + mix(vec3(0.85), hue, 0.6) * (0.12 + 0.4 * lt) * gaHill, rmHillK);   // the fells: a dark mass with sparse, faint marks\n          gl_FragColor.rgb = max(mix(vec3(dot(gl_FragColor.rgb, vec3(0.333))), gl_FragColor.rgb, 1.0 + 0.5 * rmHillK), 0.0);   // the ridge keeps a saturated hue (blue-teal by day)'],
];
function pathDashes(sh) {
  let fs = sh.fragmentShader;
  if (!fs.includes(DASH[0][0])) return;
  for (const [a, b] of DASH) { if (!fs.includes(a)) { console.warn('[runemere] ground dashes: surface-glyph shader changed'); return; } fs = fs.replace(a, b); }
  sh.fragmentShader = fs;
}

export function shadeGround(mat) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    pathDashes(sh);
    const pf = mat.userData.rmPath;
    Object.assign(sh.uniforms, GROUND, { uNight: GU.uNight, tRmPath: { value: pf ? pf.tex : blank }, uRmPath: { value: pf ? pf.rect : new THREE.Vector4(0, 0, 0, 0) } });
    if (GROUND.uGTint.value > 0) { sh.uniforms.uSgBase = GROUND.uSgBase; sh.uniforms.uSgInk = GROUND.uSgInk; }
    sh.vertexShader = 'attribute float aPath;\nvarying vec3 vCtW; varying float vGPath;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCtW = (modelMatrix * vec4(position, 1.0)).xyz; vGPath = aPath;');
    sh.fragmentShader = `uniform float uCtOn, uCtStep, uCtAmt, uPoolAmt, uNight, uGTint, uRmSunK; uniform vec3 uRmSunD, uRmMoonD; uniform vec4 uPool, uRmPath; uniform sampler2D tPool, tRmPath; uniform vec3 uBoneC, uAmberC, uGG, uGP, uGHill;
      varying vec3 vCtW; varying float vGPath;
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      // the path, per pixel from the terrain's half-metre distance field (soft, straight edges); else the mesh's own
      float rmGP = vGPath;
      if (uRmPath.z > 0.0) {
        vec2 rpu = (vec2(vCtW.x, -vCtW.z) - uRmPath.xy) / uRmPath.zw;
        float gap = texture2D(tRmPath, rpu).r * ${(2 * PF_RANGE).toFixed(1)} - ${PF_RANGE.toFixed(1)};
        float fw = max(fwidth(gap), 0.02);
        rmGP = 1.0 - smoothstep(-0.3 - fw, 0.2 + fw, gap);
      }
      {
        // warm grass and a pale warm path at dusk, green by day, teal under the moon (keeps the field's variation)
        float gl = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        vec3 tint = mix(uGG * (0.62 + gl * 6.0), uGP * (0.45 + gl * 5.5), smoothstep(0.08, 0.5, rmGP));   // (the grass ground a little brighter, so the field between blades reads green)
        // the high fells take the far ranges' colour (violet at dusk, blue-grey by day), so they read as mountains
        tint = mix(tint, uGHill * (0.5 + gl * 2.0), smoothstep(14.0, 42.0, vCtW.y) * 0.9);
        diffuseColor.rgb = mix(diffuseColor.rgb, tint, uGTint);
      }`).replace('#include <fog_fragment>', `
      {
        // contours: a line about 5 px wide (a band of brighter glyphs) wherever the height crosses a step
        float hgt = vCtW.y, fw = max(fwidth(hgt), 1e-4);
        float d = abs(fract(hgt / uCtStep + 0.5) - 0.5) * uCtStep;
        float di = abs(fract(hgt / (uCtStep * 5.0) + 0.5) - 0.5) * uCtStep * 5.0;
        float line = 1.0 - smoothstep(1.0 * fw, 2.5 * fw, d);
        float idx = 1.0 - smoothstep(1.5 * fw, 3.5 * fw, di);
        // gone where lines would crowd closer than a few pixels, and under water
        float keep = (1.0 - smoothstep(uCtStep * 0.05, uCtStep * 0.14, fw)) * smoothstep(0.2, 0.8, hgt) * (1.0 - smoothstep(10.0, 18.0, hgt)) * uCtOn;   // (not on the high fells, where they stacked into terraces)
        float ct = max(line * 0.6, idx) * keep;
        // (scaled by the ground's own colour: the glyph layer reads light over
        // albedo, so this lifts the glyph tier the same on dark and pale ground)
        gl_FragColor.rgb += (diffuseColor.rgb + uBoneC * 0.02) * uCtAmt * ct;
        // lantern light pools
        vec2 pu = (vec2(vCtW.x, -vCtW.z) - uPool.xy) / uPool.zw;
        float pool = texture2D(tPool, pu).r * step(0.0, pu.x) * step(pu.x, 1.0) * step(0.0, pu.y) * step(pu.y, 1.0);
        gl_FragColor.rgb += (diffuseColor.rgb + 0.02) * uAmberC * pool * uPoolAmt * uNight;
        // aerial light on the high fells: they glow faintly in the sky's colour, so their glyphs read against it
        gl_FragColor.rgb += uGHill * smoothstep(12.0, 40.0, vCtW.y) * 0.1 * uGTint;
        // the fells' facets: dark on the faces turned from the sun (or moon), lit on its
        // side, so the ridge reads as peaks and valleys instead of one flat sheet
        vec3 fn = normalize(cross(dFdx(vCtW), dFdy(vCtW))); fn *= sign(fn.y + 1e-4);
        float face = dot(fn, normalize(mix(uRmMoonD, uRmSunD, uRmSunK)));
        gl_FragColor.rgb *= mix(1.0, 0.45 + 1.0 * smoothstep(-0.15, 0.75, face), smoothstep(14.0, 32.0, vCtW.y) * uGTint);
      }
      #include <fog_fragment>`);
  };
  const key = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.customProgramCacheKey = () => key() + '|rmground';
  mat.needsUpdate = true;
}

// bake the lantern pools: plan points [x, y] -> a 2 m texel map over the valley
export function bakePools(points, radius = 6) {
  const step = 2, x0 = -10, y0 = -10, nx = Math.ceil((WORLD.w + 20) / step), ny = Math.ceil((WORLD.h + 20) / step);
  const data = new Uint8Array(nx * ny * 4);
  const R = Math.ceil(radius * 1.6 / step);
  for (const [px, py] of points) {
    const ci = Math.round((px - x0) / step), cj = Math.round((py - y0) / step);
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
      if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
      const d = Math.hypot(x0 + i * step - px, y0 + j * step - py) / radius;
      const v = Math.exp(-d * d * 2.2) * 255;
      const k = (j * nx + i) * 4;
      data[k] = Math.min(255, data[k] + v); data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, nx, ny, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  GROUND.tPool.value = tex; GROUND.uPool.value.set(x0 - step / 2, y0 - step / 2, nx * step, ny * step);
  return tex;
}

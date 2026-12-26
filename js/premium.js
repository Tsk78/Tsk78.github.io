import * as THREE from 'three';

// Realistic surfaces: photo-scanned PBR textures (Poly Haven, CC0), HDR sky
// lighting and the shader patches that put them on the terrain and on the
// low-poly KayKit models.
//
// The KayKit models are coloured by one palette texture: each face's UV points
// at a swatch. The swatch tells us what the face is meant to be (stone wall,
// clay roof, timber, plaster, rock, leaves), so a triplanar shader can lay the
// matching real texture over it in world space, with its normal map.

export const TEX = {};          // name -> { c: colour, n: normal, mean: average luminance }
export const ENV = {};          // name -> PMREM texture

const SETS = ['grass', 'trail', 'rock', 'mud', 'blocks', 'roof', 'wood', 'planks'];
const HDRI = ['night', 'dawn', 'park', 'sunset'];
const LUM = new THREE.Vector3(0.2126, 0.7152, 0.0722);

function loadImage(url) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('could not load ' + url));
    im.src = url;
  });
}

// average luminance of a colour texture, in linear light
function meanLum(im) {
  const c = document.createElement('canvas'); c.width = c.height = 16;
  const g = c.getContext('2d'); g.drawImage(im, 0, 0, 16, 16);
  const d = g.getImageData(0, 0, 16, 16).data;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) {
    const lin = (v) => Math.pow(v / 255, 2.2);
    s += 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
  }
  return s / 256;
}

function makeTex(im, srgb, aniso) {
  const t = new THREE.Texture(im);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

// The HDRIs are stored as PNG (the hosts we deploy to all serve PNG) with
// e = sqrt(v / (v + 1)) per channel; v = e^2 / (1 - e^2) decodes them. The sun
// is clamped out, because our own key light plays the sun, and every map is
// normalised to the same average brightness: DayNight scales it.
function decodeHDRI(im) {
  const w = im.width, h = im.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, w, h).data;
  const out = new Float32Array(w * h * 4);
  let sum = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const si = (y * w + x) * 4, di = ((h - 1 - y) * w + x) * 4;   // rows bottom-up
    for (let k = 0; k < 3; k++) {
      const e = Math.min(d[si + k] / 255, 0.996), e2 = e * e;
      out[di + k] = Math.min(e2 / (1 - e2), 16);
    }
    out[di + 3] = 1;
    sum += (0.2126 * out[di] + 0.7152 * out[di + 1] + 0.0722 * out[di + 2]) * Math.cos((y / h - 0.5) * Math.PI);
  }
  const avg = sum / (w * h * 0.6366);
  for (let i = 0; i < out.length; i += 4) { out[i] /= avg; out[i + 1] /= avg; out[i + 2] /= avg; }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export async function loadPremium(renderer, onProgress) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  let done = 0;
  const total = SETS.length * 2 + HDRI.length;
  const tick = () => onProgress?.(++done / total);
  await Promise.all(SETS.map(async (n) => {
    const [c, nm] = await Promise.all([loadImage(`assets/tex/${n}_c.webp`).then((x) => (tick(), x)), loadImage(`assets/tex/${n}_n.webp`).then((x) => (tick(), x))]);
    TEX[n] = { c: makeTex(c, true, aniso), n: makeTex(nm, false, aniso), mean: meanLum(c) };
  }));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const ims = HDRI.map((n) => loadImage(`assets/hdri/${n}.png`));   // fetched side by side, decoded in turn
  for (const [i, n] of HDRI.entries()) {
    const im = await ims[i];
    const eq = decodeHDRI(im);
    ENV[n] = pmrem.fromEquirectangular(eq).texture;
    eq.dispose();
    tick();
  }
  pmrem.dispose();
}

// -------------------------------------------------------------- shared GLSL
const TRI_GLSL = /* glsl */`
  varying vec3 vTpW; varying vec3 vTpN;
  vec3 tpWeights(vec3 n) { vec3 w = pow(abs(n), vec3(4.0)); return w / (w.x + w.y + w.z); }
  vec4 tpSample(sampler2D t, vec3 p, vec3 w) {
    return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z;
  }
  // triplanar normal map, "UDN" blend (Ben Golus), returns a world normal
  vec3 tpNormal(sampler2D t, vec3 p, vec3 w, vec3 N, float k) {
    vec2 tx = (texture2D(t, p.zy).xy * 2.0 - 1.0) * k;
    vec2 ty = (texture2D(t, p.xz).xy * 2.0 - 1.0) * k;
    vec2 tz = (texture2D(t, p.xy).xy * 2.0 - 1.0) * k;
    vec3 nx = vec3(N.x, tx.y + N.y, tx.x + N.z);
    vec3 ny = vec3(ty.x + N.x, N.y, ty.y + N.z);
    vec3 nz = vec3(tz.x + N.x, tz.y + N.y, N.z);
    return normalize(nx * w.x + ny * w.y + nz * w.z);
  }`;

const TRI_VERT = /* glsl */`
  #include <project_vertex>
  vec4 tpw = vec4(transformed, 1.0);
  vec3 tpn = objectNormal;
  #ifdef USE_INSTANCING
    tpw = instanceMatrix * tpw; tpn = mat3(instanceMatrix) * tpn;
  #endif
  tpw = modelMatrix * tpw; vTpW = tpw.xyz;
  vTpN = normalize(mat3(modelMatrix) * tpn);`;

// -------------------------------------------------------------- KayKit models
// swatch (row * 8 + column) -> surface kind
//   1 stone wall  2 clay roof  3 timber  4 plaster  5 rock  6 leaves  7 slate
const SWATCH = { 2: 1, 18: 1, 25: 2, 6: 3, 5: 3, 1: 4, 13: 4, 17: 6, 3: 7 };

const KIND_GLSL = (rocky) => /* glsl */`
  vec3 tpN0 = normalize(vTpN);
  vec3 tpWt = tpWeights(tpN0);
  vec3 tpNw = tpN0; float tpRough = roughness; float tpAmt = 0.0;
  {
    vec2 cell = floor(vec2(vMapUv.x * 8.0, vMapUv.y * 4.0));
    float id = cell.y * 8.0 + cell.x;
    vec3 pal = diffuseColor.rgb;
    float pl = dot(pal, vec3(0.2126, 0.7152, 0.0722));
    // real surfaces are rarely brighter than ~60% albedo
    pal *= min(1.0, 0.48 / max(pl, 1e-3)); pl = min(pl, 0.48);
    vec3 tc = vec3(1.0); float mean = 1.0, strength = 0.0, hueMix = 0.0;
    ${Object.entries(SWATCH).map(([id, k], i) => `${i ? 'else ' : ''}if (abs(id - ${id}.0) < 0.5) tpKind = ${k};`).join('\n    ')}
    if (${rocky ? 'true' : 'false'} && tpKind == 1) tpKind = 5;
    if (tpKind == 1) {        // dressed stone
      vec3 p = vTpW * 0.42; tc = tpSample(tBlocksC, p, tpWt).rgb; mean = uMeans.x; strength = 1.0; hueMix = 0.55;
      tpNw = tpNormal(tBlocksN, p, tpWt, tpN0, 1.0); tpRough = 0.88; tpAmt = 1.0;
    } else if (tpKind == 2 || tpKind == 7) {   // tiles
      vec3 p = vTpW * 0.55; tc = tpSample(tRoofC, p, tpWt).rgb; mean = uMeans.y; strength = 1.0; hueMix = tpKind == 7 ? 0.8 : 0.15;
      tpNw = tpNormal(tRoofN, p, tpWt, tpN0, 1.0); tpRough = 0.72; tpAmt = 1.0;
    } else if (tpKind == 3) { // timber
      vec3 p = vTpW * 0.8; tc = tpSample(tWoodC, p, tpWt).rgb; mean = uMeans.z; strength = 1.0; hueMix = 0.85;
      tpNw = tpNormal(tWoodN, p, tpWt, tpN0, 0.8); tpRough = 0.8; tpAmt = 1.0;
    } else if (tpKind == 4) { // lime plaster over stone
      vec3 p = vTpW * 0.3; tc = tpSample(tBlocksC, p, tpWt).rgb; mean = uMeans.x; strength = 0.28; hueMix = 0.0; pal *= 0.8;
      tpNw = tpNormal(tBlocksN, p, tpWt, tpN0, 0.25); tpRough = 0.92; tpAmt = 1.0;
    } else if (tpKind == 5) { // rock
      vec3 p = vTpW * 0.3; tc = tpSample(tRockC, p, tpWt).rgb; mean = uMeans.w; strength = 1.0; hueMix = 0.75; pl *= 0.6;
      tpNw = tpNormal(tRockN, p, tpWt, tpN0, 1.2); tpRough = 0.82; tpAmt = 1.0;
    } else if (tpKind == 6) { // leaves: break up the flat green
      vec3 p = vTpW * 0.9; tc = tpSample(tRockC, p, tpWt).rgb; mean = uMeans.w; strength = 0.7; hueMix = 0.0;
      pal = vec3(0.045, 0.085, 0.03) * (0.5 + pl * 1.6);   // natural conifer green, keep the model's shading
      tpNw = tpNormal(tRockN, p, tpWt, tpN0, 1.5); tpRough = 0.9; tpAmt = 1.0;
    }
    if (tpKind > 0) {
      vec3 detail = tc / max(mean, 1e-3);
      vec3 a1 = pal * mix(vec3(1.0), detail, strength);
      vec3 a2 = tc * (pl / max(mean, 1e-3));
      diffuseColor.rgb = mix(a1, a2, hueMix);
    }
  }`;

// Look v4 reads each surface's normal map again at the centre of every glyph
// cell (js/ascii.js surfaceGlyphs): where it tilts hard (mortar, plank seams,
// tile courses) the cell draws a stroke along the edge. TP_KIND tells the
// glyphs which material they sit on (the swatch kinds above; 0 other).
const STRUCT_KAYKIT = /* glsl */`
  #define TP_KIND 1
  #define TP_STRUCT 1
  vec3 tpStructN(int k, vec3 wp, vec3 w, vec3 N) {
    if (k == 1) return tpNormal(tBlocksN, wp * 0.42, w, N, 1.0);
    if (k == 2 || k == 7) return tpNormal(tRoofN, wp * 0.55, w, N, 1.0);
    if (k == 3) return tpNormal(tWoodN, wp * 0.8, w, N, 0.8);
    if (k == 5) return tpNormal(tRockN, wp * 0.3, w, N, 1.2);
    return N;
  }`;
const TRI_KIND = { blocks: 1, roof: 2, wood: 3, planks: 3, rock: 5 };

const kaykitMats = new Map();
export function realMaterial(src, rocky = false) {
  const key = src.uuid + (rocky ? 'r' : 'b');
  if (kaykitMats.has(key)) return kaykitMats.get(key);
  if (!TEX.blocks || !src.map) return src;
  const m = src.clone();
  m.roughness = 0.85; m.metalness = 0;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      tBlocksC: { value: TEX.blocks.c }, tBlocksN: { value: TEX.blocks.n },
      tRoofC: { value: TEX.roof.c }, tRoofN: { value: TEX.roof.n },
      tWoodC: { value: TEX.wood.c }, tWoodN: { value: TEX.wood.n },
      tRockC: { value: TEX.rock.c }, tRockN: { value: TEX.rock.n },
      uMeans: { value: new THREE.Vector4(TEX.blocks.mean, TEX.roof.mean, TEX.wood.mean, TEX.rock.mean) },
    });
    sh.vertexShader = 'varying vec3 vTpW; varying vec3 vTpN;\n' + sh.vertexShader.replace('#include <project_vertex>', TRI_VERT);
    sh.fragmentShader = 'uniform sampler2D tBlocksC, tBlocksN, tRoofC, tRoofN, tWoodC, tWoodN, tRockC, tRockN; uniform vec4 uMeans;\n' + TRI_GLSL + '\n' + STRUCT_KAYKIT + '\n'
      + sh.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\nint tpKind = 0;\n' + KIND_GLSL(rocky))
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tpRough;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (tpAmt > 0.0) normal = normalize((viewMatrix * vec4(tpNw, 0.0)).xyz);');
  };
  m.customProgramCacheKey = () => 'kaykit-real-' + (rocky ? 'r' : 'b');
  kaykitMats.set(key, m);
  return m;
}

// swap every KayKit mesh under root to its realistic material
export function realify(root, rocky = false) {
  root.traverse((o) => { if (o.isMesh && o.material && o.material.map) o.material = realMaterial(o.material, rocky); });
}

// -------------------------------------------------------------- terrain
// Splat of four ground layers chosen per vertex: grass, the gravel trail, mud
// at the water's edge and rock on the cliff. Wet ground darkens and turns
// glossy in the rain.
// Look v4's ground glyphs (js/ascii.js foliageGlyphs) read the ground's own
// brightness around each glyph cell, so stones and cracks in the gravel pick
// the glyphs instead of a hashed pattern. bias blurs the read to cell scale.
const TERRAIN_LUM = /* glsl */`
  #define TERRAIN_REAL 1
  float tGroundLum(vec2 xz, float wp, float bias) {
    float t = dot(texture2D(tTrailC, xz * 0.3, bias).rgb, vec3(0.299, 0.587, 0.114));
    if (wp > 0.98) return t;
    float g = dot(texture2D(tGrassC, xz * 0.21, bias).rgb, vec3(0.299, 0.587, 0.114));
    return mix(g, t, wp);
  }`;

export function terrainMaterial(SHARED) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  if (!TEX.grass) return m;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      tGrassC: { value: TEX.grass.c }, tGrassN: { value: TEX.grass.n },
      tTrailC: { value: TEX.trail.c }, tTrailN: { value: TEX.trail.n },
      tMudC: { value: TEX.mud.c }, tMudN: { value: TEX.mud.n },
      tRockC: { value: TEX.rock.c }, tRockN: { value: TEX.rock.n },
      uPathGlow: SHARED.uPathGlow, uRain: SHARED.uRain,
    });
    sh.vertexShader = 'attribute float aPath; attribute vec2 aSplat; varying float vPath; varying vec2 vSplat; varying vec3 vTpW; varying vec3 vTpN;\n'
      + sh.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPath = aPath; vSplat = aSplat;')
        .replace('#include <project_vertex>', TRI_VERT);
    sh.fragmentShader = 'uniform sampler2D tGrassC, tGrassN, tTrailC, tTrailN, tMudC, tMudN, tRockC, tRockN; uniform float uPathGlow, uRain; varying float vPath; varying vec2 vSplat;\n'
      + TRI_GLSL + '\n' + TERRAIN_LUM + '\n'
      + sh.fragmentShader
        .replace('#include <map_fragment>', /* glsl */`
          vec2 gp = vTpW.xz;
          // grass at two scales so the tiling never shows
          vec3 g1 = texture2D(tGrassC, gp * 0.21).rgb, g2 = texture2D(tGrassC, gp * 0.047 + 0.31).rgb;
          vec3 grass = mix(g1, g2, 0.5) * vec3(0.62, 0.86, 0.6);
          vec3 trail = texture2D(tTrailC, gp * 0.3).rgb * vec3(0.72, 0.66, 0.58);
          vec3 mud = texture2D(tMudC, gp * 0.28).rgb * 0.8;
          vec3 tpN0 = normalize(vTpN); vec3 tpWt = tpWeights(tpN0);
          vec3 rp = vTpW * 0.18;
          vec3 rock = tpSample(tRockC, rp, tpWt).rgb;
          // height-aware blend: stones of the trail poke through the grass edge
          float th = dot(trail, vec3(0.33));
          float wPath = clamp((vPath - 0.5) * 2.2 + (th - 0.35) * 2.0 * (1.0 - abs(vPath - 0.5) * 2.0) + 0.5, 0.0, 1.0);
          wPath = smoothstep(0.15, 0.85, wPath) * step(0.01, vPath);
          float wMud = smoothstep(0.1, 0.9, vSplat.x + (dot(mud, vec3(0.33)) - 0.25) * 0.6);
          float wRock = smoothstep(0.15, 0.75, vSplat.y);
          vec3 col = mix(grass, trail, wPath);
          col = mix(col, mud, wMud * (1.0 - wPath * 0.6));
          col = mix(col, rock, wRock);
          float wet = clamp(uRain * 1.4, 0.0, 1.0);
          col *= 1.0 - 0.35 * wet;
          diffuseColor.rgb *= col;`)
        .replace('#include <roughnessmap_fragment>', /* glsl */`
          float roughnessFactor = mix(mix(mix(0.97, 0.9, wPath), 0.55, wMud), 0.8, wRock);
          roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.45, wet);`)
        .replace('#include <normal_fragment_maps>', /* glsl */`
          {
            vec3 N = tpN0;
            vec3 T = normalize(vec3(1.0, 0.0, 0.0) - N * N.x);
            vec3 B = cross(T, N);
            vec3 ng = texture2D(tGrassN, gp * 0.21).xyz * 2.0 - 1.0;
            vec3 nt = texture2D(tTrailN, gp * 0.3).xyz * 2.0 - 1.0;
            vec3 nm = texture2D(tMudN, gp * 0.28).xyz * 2.0 - 1.0;
            vec3 tn = mix(mix(ng * vec3(0.7, 0.7, 1.0), nt * vec3(1.3, 1.3, 1.0), wPath), nm, wMud);
            vec3 nw = normalize(T * tn.x + B * tn.y + N * tn.z);
            nw = normalize(mix(nw, tpNormal(tRockN, rp, tpWt, N, 1.4), wRock));
            normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
          }`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.022, 0.019, 0.014) * wPath * uPathGlow;');
  };
  m.customProgramCacheKey = () => 'terrain-real';
  return m;
}

// a plain material with one real texture laid on triplanar (for procedural
// meshes whose UVs are not worth trusting: bridge, lanterns, bark)
const triMats = new Map();
export function triMaterial(set, { scale = 0.5, color = 0xffffff, rough = 0.85, bump = 1.0 } = {}) {
  const key = [set, scale, color, rough, bump].join('|');
  if (triMats.has(key)) return triMats.get(key);
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough });
  if (TEX[set]) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.tC = { value: TEX[set].c }; sh.uniforms.tN = { value: TEX[set].n };
      sh.vertexShader = 'varying vec3 vTpW; varying vec3 vTpN;\n' + sh.vertexShader.replace('#include <project_vertex>', TRI_VERT);
      sh.fragmentShader = 'uniform sampler2D tC, tN;\n' + TRI_GLSL + `
        #define TP_KIND 1
        #define TP_STRUCT 1
        vec3 tpStructN(int k, vec3 wp, vec3 w, vec3 N) { return tpNormal(tN, wp * ${scale.toFixed(3)}, w, N, ${bump.toFixed(3)}); }
      ` + sh.fragmentShader
        .replace('#include <map_fragment>', `int tpKind = ${TRI_KIND[set] || 0};
          vec3 tpN0 = normalize(vTpN); vec3 tpWt = tpWeights(tpN0); vec3 tpP = vTpW * ${scale.toFixed(3)};
          diffuseColor.rgb *= tpSample(tC, tpP, tpWt).rgb;`)
        .replace('#include <normal_fragment_maps>', `normal = normalize((viewMatrix * vec4(tpNormal(tN, tpP, tpWt, tpN0, ${bump.toFixed(3)}), 0.0)).xyz);`);
    };
    m.customProgramCacheKey = () => 'tri-' + key;
  }
  triMats.set(key, m);
  return m;
}

// every lit material gets the sky's light; DayNight sets the strength
let litMats = null;
export function collectLit(scene) {
  const set = new Set();
  scene.traverse((o) => {
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) if (m.isMeshStandardMaterial) set.add(m);
  });
  litMats = [...set];
}
export function setEnvIntensity(k) { if (litMats) for (const m of litMats) m.envMapIntensity = k; }

// -------------------------------------------------------------- final grade
// After tone mapping: a gentle filmic S-curve, cool shadows / warm highlights,
// a soft vignette and fine film grain. Kept subtle on purpose.
export const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uAmount: { value: 1 } },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime, uAmount; uniform vec2 uRes; varying vec2 vUv;
    float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // split tone
      vec3 tone = mix(vec3(0.96, 1.0, 1.06), vec3(1.05, 1.0, 0.94), smoothstep(0.15, 0.8, l));
      vec3 g = c * tone;
      // S-curve around mid grey
      g = mix(g, g * g * (3.0 - 2.0 * g), 0.22);
      // vignette
      vec2 q = vUv - 0.5; q.x *= uRes.x / uRes.y;
      g *= mix(1.0, smoothstep(1.05, 0.25, length(q)), 0.55);
      // grain, stronger in the shadows
      float n = hash(vUv * uRes + fract(uTime * 7.13) * 100.0) - 0.5;
      g += n * 0.035 * (1.0 - l * 0.7);
      gl_FragColor = vec4(mix(c, g, uAmount), 1.0);
    }`,
};

// -------------------------------------------------------------- sun shafts
// Screen-space light shafts: march from each pixel toward the sun's position
// on screen, gathering the bright sky seen through gaps in trees and roofs, so
// light streams out from behind silhouettes. Runs on the linear HDR image
// before tone mapping.
export const ShaftsShader = {
  uniforms: { tDiffuse: { value: null }, uSun: { value: new THREE.Vector2(0.5, 0.8) }, uStrength: { value: 0 }, uThr: { value: 1.0 }, uAspect: { value: 1.7 }, uTint: { value: new THREE.Color(1.0, 0.82, 0.6) } },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform vec2 uSun; uniform float uStrength, uThr, uAspect; uniform vec3 uTint; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (uStrength > 0.001) {
        const int N = 56;
        vec2 d = (uSun - vUv) * (0.92 / float(N));
        vec2 p = vUv + d * fract(sin(dot(vUv, vec2(12.9898, 78.233))) * 43758.5453);
        float acc = 0.0, w = 1.0;
        for (int i = 0; i < N; i++) {
          p += d;
          vec3 s = texture2D(tDiffuse, clamp(p, 0.001, 0.999)).rgb;
          acc += smoothstep(uThr, uThr * 2.4, dot(s, vec3(0.2126, 0.7152, 0.0722))) * w;
          w *= 0.968;
        }
        acc /= float(N);
        float fall = exp(-length((vUv - uSun) * vec2(uAspect, 1.0)) * 1.6);
        c += uTint * acc * uStrength * (0.25 + 1.6 * fall);
      }
      gl_FragColor = vec4(c, 1.0);
    }`,
};

// -------------------------------------------------------------- ambient occlusion
// GTAO with the things that should not cast it left out of its normal/depth
// pass: raw shader effects (grass blades, sky, rain, petals), the water and
// alpha-cut leaf cards (drawn as solid quads they would smudge the trees).
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
export class SceneAOPass extends GTAOPass {
  overrideVisibility() {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      cache.set(o, o.visible);
      const m = o.material;
      if (o.isPoints || o.isLine || o.userData.raw || o.userData.water || (m && (m.isShaderMaterial || m.alphaTest > 0))) o.visible = false;
    });
  }
}

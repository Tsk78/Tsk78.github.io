// Glyph grass (plan §1.3, §8.3 C): one stroke glyph per blade (| / \ ! i),
// instanced in a square tile that wraps around the reader, so the same
// instances always cover the ground nearby. Each blade reads the ground
// height and a grass density (0 on paths, water, rock and landmarks) from
// the terrain's field texture, and keeps off the path's full width (and the
// landmark thresholds) by the terrain's finer path field. Drawn after the glyph composite (RM.fxScene),
// depth-tested by hand against the scene, so blades never add outline strokes.
// Blades are dark moss with only their tips catching light; the reader parts
// them in a small circle and leaves a wake that rises again over a few seconds.
//
// Along the water: pampas and susuki reeds (a dark stem, two arching leaves,
// a sepia plume printed with , ; : glyphs) on the river banks, the Mere's
// shore and round the plunge pool, and bamboo stands either side of the falls
// (a dark green culm with pale = node rings and a few lit leaves). Placement
// comes from the terrain (field.plants); both sets are instanced strips, one
// draw call each, swaying in the wind and leaning away from the reader.
import * as THREE from 'three';
import { rawUniforms } from '../../js/ascii.js';
import { glsl } from '../../js/palette.js';
import { GU, GLYPH_GLSL, glyphAtlas, index as gIndex } from './glyphs.js';

const TRAIL = 10;          // wake points behind the reader
const PF_RANGE = 4;        // terrain.js path field: a byte encodes -4..4 m

// the mid ring (beyond the blade tile): RING times the tile, fewer and taller blades
const RING = 2.4;

function bladeGeo(count) {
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
  return geo;
}

// ringCount: blades in the mid ring, which carries the grass's texture on from
// where the near tile fades (about 30 m on desktop, 20 m on a phone) out to
// RING times that, so the field doesn't turn into a flat green slab
export function makeGrass({ field, count = 40000, tile = 80, ringCount = Math.round(count * 0.3) }) {
  const phone = count < 20000;
  const geo = bladeGeo(count);
  const trail = Array.from({ length: TRAIL }, () => new THREE.Vector4(1e5, 1e5, 0, 0));
  const uni = {
    ...GU, tGlyph: { value: glyphAtlas() },
    tField: { value: field.tex }, uField: { value: new THREE.Vector4(field.x0, field.y0, field.w, field.h) },
    uCenter: { value: new THREE.Vector2() }, uTile: { value: tile }, uReader: { value: new THREE.Vector3() }, uTrail: { value: trail },
    uBase: { value: new THREE.Color(0x4f6a3a) }, uTip: { value: new THREE.Color(0x4f6a3a).lerp(new THREE.Color(0xe8dcc4), 0.5) }, uBright: { value: 1 },
    tSceneDepth: rawUniforms.tSceneDepth, uScreen: rawUniforms.uScreen,
    // the terrain's path field (g: metres past the bare strip and the landmark thresholds)
    tPath: { value: field.paths ? field.paths.tex : null }, uPath: { value: field.paths ? field.paths.rect : new THREE.Vector4(0, 0, 0, 0) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: /* glsl */`
      uniform sampler2D tField, tPath; uniform vec4 uField, uPath; uniform vec2 uCenter; uniform float uTile, uTime; uniform vec3 uReader;
      uniform vec4 uTrail[${TRAIL}];
      attribute vec4 aSeed;
      varying vec2 vUv; varying float vGi, vH, vFade, vLit, vDepth, vEdge;
      float h1(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        // two in five blades crowd a small square round the reader (it wraps
        // with him too), so the near field is a thick carpet to the path's edge
        #ifdef RING
          float inner = 0.0, tl = uTile * ${RING.toFixed(2)};
        #else
          float inner = step(h1(aSeed.y * 57.3 + 3.1), 0.4);
          float tl = uTile * mix(1.0, 0.3, inner);
        #endif
        vec2 off = (fract(aSeed.xy * mix(1.0, 3.7, inner) - uCenter / tl + 0.5) - 0.5) * tl;
        vec2 wxz = uCenter + off;
        vec2 fuv = vec2((wxz.x - uField.x) / uField.z, (-wxz.y - uField.y) / uField.w);
        vec4 f = texture2D(tField, fuv);
        float dist = length(off);
        float dens = f.g * step(0.0, fuv.x) * step(fuv.x, 1.0) * step(0.0, fuv.y) * step(fuv.y, 1.0);
        vFade = smoothstep(uTile * 0.5, uTile * 0.36, dist);
        #ifdef RING
          // takes over as the near tile fades out, and fades itself at its own edge
          vFade = smoothstep(uTile * 0.36, uTile * 0.5, dist) * smoothstep(tl * 0.5, tl * 0.36, dist);
        #endif
        // none on the path (its full width and a margin) or a landmark's threshold: the
        // field texture is too coarse (2 m) to hold that edge, the path field (0.5 m) does
        float gap = uPath.z > 0.0 ? texture2D(tPath, (vec2(wxz.x, -wxz.y) - uPath.xy) / uPath.zw).g * ${(2 * PF_RANGE).toFixed(1)} - ${PF_RANGE.toFixed(1)} : 9.0;
        float keep = step(aSeed.z, dens) * step(0.01, vFade) * step(0.3 + 0.5 * h1(aSeed.z * 13.1), gap);
        vEdge = 1.0 - smoothstep(0.6, 2.6, gap);    // the blades along the path's edge catch the light (the reference's bright rim)
        // fine, knee-high blades (about half a metre, the odd one taller)
        float hgt = (0.2 + 0.3 * h1(aSeed.x * 91.7) + 0.12 * step(0.92, h1(aSeed.y * 7.7))) * (0.7 + 0.45 * dens) * keep;
        #ifdef RING
          hgt *= 1.9;   // fewer blades, each taller and wider, so far off they still print as strokes
        #endif
        // the reader parts the blades in a small circle; his wake lies them
        // over along the way he came, and they rise again as it fades
        vec2 away = wxz - uReader.xz; float ad = length(away);
        vec2 push = normalize(away + 1e-4) * smoothstep(0.85, 0.15, ad) * 0.75;
        float lie = smoothstep(0.85, 0.2, ad) * 0.35;
        for (int k = 0; k < ${TRAIL}; k++) {
          vec2 d = wxz - uTrail[k].xy; float dl = length(d);
          float w = smoothstep(0.6, 0.1, dl) * uTrail[k].z;
          push += normalize(d + 1e-4) * 0.35 * w;
          lie = max(lie, w * 0.4);
        }
        hgt *= 1.0 - lie;
        #ifdef RING
          float wid = hgt * 0.55;
        #else
          float wid = hgt * 0.42;
        #endif      // a narrow cell: the glyph's stroke reads as a fine blade
        // billboard around the vertical axis
        vec3 base = vec3(wxz.x, f.r - 0.03, wxz.y);
        vec3 toCam = cameraPosition - base; toCam.y = 0.0;
        vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + 1e-5);
        float y = position.y;
        // wind: a slow wave across the valley plus flutter
        float wv = sin(wxz.x * 0.11 + wxz.y * 0.07 + uTime * 1.3) * 0.5 + sin(uTime * 3.1 + aSeed.y * 40.0) * 0.15;
        vec2 bend = vec2(0.8, 0.35) * wv * 0.22 + push;
        vec3 p = base + right * position.x * wid + vec3(bend.x * y * y * hgt, y * hgt, bend.y * y * y * hgt);
        vUv = uv; vGi = aSeed.w; vH = y;
        vLit = smoothstep(6.0, 0.0, length(p - uReader));
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
        if (keep < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: GLYPH_GLSL + /* glsl */`
      uniform sampler2D tSceneDepth; uniform vec2 uScreen; uniform vec3 uBase, uTip; uniform float uBright;
      varying vec2 vUv; varying float vGi, vH, vFade, vLit, vDepth, vEdge;
      void main() {
        if (gl_FragCoord.z > texture2D(tSceneDepth, gl_FragCoord.xy / uScreen).x + 1e-5) discard;
        float a = glyph(vGi, vec2(vUv.x, 1.0 - vUv.y));
        if (a < 0.3) discard;
        // lush blades, darker at the root, the top third catching the light (sunlit yellow tips by day and dusk)
        // (by day, a lime tip, the blades go a deeper green and only the tips and the path's rim catch the sun)
        float dayG = clamp((uTip.g - uTip.r) * 4.0, 0.0, 1.0) * (1.0 - uNight);
        vec3 baseC = mix(uBase, uBase * vec3(0.5, 0.78, 0.45), dayG);
        vec3 tipC = mix(uTip, mix(uTip, uBase * vec3(0.9, 1.3, 0.6), 0.45), dayG * (1.0 - vEdge * 0.7));
        float tip = smoothstep(mix(0.5, 0.62, dayG), 1.0, vH);
        vec3 c = baseC * (0.35 + 0.85 * vH) + tipC * tip * (0.3 + 0.6 * tip) * (0.75 + vLit * 0.6 + vEdge * 0.9);
        // under the moon: darker and greyer, not a teal slab
        float gl = dot(c, vec3(0.3, 0.55, 0.15));
        c = mix(c, vec3(gl) * vec3(0.74, 0.86, 0.95), 0.7 * uNight) * (1.0 - 0.5 * uNight);
        #ifdef RING
          c *= uBright * 0.85;
        #else
          c *= uBright * (0.35 + 0.65 * vFade);
        #endif
        c += vec3(1.0, 0.6, 0.25) * vLit * vLit * 0.06 * tip;
        gl_FragColor = vec4(rmFog(c, vDepth), a * vFade);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.name = 'grass';
  mesh.userData.raw = true; mesh.userData.glyphFx = true;
  if (ringCount > 0) {
    const rmat = new THREE.ShaderMaterial({ uniforms: uni, vertexShader: mat.vertexShader, fragmentShader: mat.fragmentShader, transparent: true, depthTest: false, depthWrite: false, defines: { RING: 1 } });
    const ring = new THREE.Mesh(bladeGeo(ringCount), rmat);
    ring.frustumCulled = false; ring.name = 'grass-ring';
    ring.userData.raw = true; ring.userData.glyphFx = true;
    mesh.add(ring);
  }

  // main.js adds `mesh` to the fx scene: the reeds and bamboo ride along as children
  const plants = field.plants ? makePlants(field.plants, uni, phone) : [];
  for (const m of plants) mesh.add(m);

  // the wake: a point every 0.25 m he walks, fading over 2.5 s
  let last = null, head = 0;
  return {
    mesh,
    update(focus) {
      const now = performance.now() / 1000;
      uni.uCenter.value.set(focus.x, focus.z); uni.uReader.value.copy(focus);
      if (!last || Math.hypot(focus.x - last.x, focus.z - last.z) > 0.25) {
        trail[head].set(focus.x, focus.z, 1, now); head = (head + 1) % TRAIL;
        last = { x: focus.x, z: focus.z };
      }
      for (const p of trail) p.z = Math.max(0, 1 - (now - p.w) / 2.5);
    },
    uniforms: uni,
  };
}

// ------------------------------------------------------- reeds and bamboo
// a strip along a part: x = side (-1, 1), y = t along the part (0..1), z = part id
function stripGeo(parts) {
  const v = [], idx = [];
  for (const [segs, part] of parts) {
    const a0 = v.length / 3;
    for (let i = 0; i <= segs; i++) v.push(-1, i / segs, part, 1, i / segs, part);
    for (let i = 0; i < segs; i++) { const a = a0 + i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  return g;
}

// shared: wind sway, a lean away from the reader, the camera-facing width
const COMMON = /* glsl */`
  attribute vec4 iOff; attribute vec2 iRnd; uniform float uTime; uniform vec3 uReader; uniform vec2 uScreen;
  varying float vT, vPart, vSide, vR, vDepth, vLen, vLit;
  float hh(float n) { return fract(sin(n * 91.37 + iRnd.y * 47.1) * 43758.5453); }
  vec2 sway(float h) {
    float ph = iOff.x * 0.31 + iOff.z * 0.23;
    vec2 w = vec2(sin(uTime * 1.1 + ph) * 0.6 + sin(uTime * 2.7 + ph * 1.7) * 0.15, sin(uTime * 0.9 + ph * 1.3) * 0.25);
    vec2 away = iOff.xz - uReader.xz; float kd = length(away);
    vec2 push = kd < 1.0 ? normalize(away + 1e-4) * (1.0 - kd) * 0.8 : vec2(0.0);
    return (w * WIND + push) * h * h;
  }
  void finish(vec3 w, vec3 tg, float hw, float side) {
    float d = -(viewMatrix * vec4(w, 1.0)).z;
    float px = 2.0 * d / (projectionMatrix[1][1] * uScreen.y);
    hw = max(hw, 0.5 * px);
    tg = length(tg) > 1e-5 ? normalize(tg) : vec3(0.0, 1.0, 0.0);
    vec3 sv = normalize(cross(tg, normalize(cameraPosition - w)) + 1e-5);
    w += sv * side * hw;
    vSide = side; vR = iRnd.y;
    vLit = smoothstep(7.0, 0.0, length(w - uReader));
    vec4 mv = viewMatrix * vec4(w, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv;
  }`;

const REED_VERT = '#define WIND 0.16\n' + COMMON + /* glsl */`
  // part 0: stem, 1: plume (on the stem's last third), 2 / 3: leaves
  vec3 pt(float t, float part) {
    float H = iOff.w, a = iRnd.x;
    if (part < 1.5) {
      float h = part < 0.5 ? t * 0.7 : 0.66 + t * 0.34;
      vec3 p = iOff.xyz + vec3(0.0, h * H, 0.0);
      vec2 s = sway(h) * H; p.x += s.x; p.z += s.y;
      float nod = (0.08 + 0.12 * iRnd.y) * h * h * h * H;     // the plume nods over
      p.x += cos(a) * nod; p.z += sin(a) * nod; p.y -= nod * 0.4;
      return p;
    }
    float side = part < 2.5 ? -1.0 : 1.0, la = a + side * (0.9 + 0.5 * hh(part));
    vec2 dir = vec2(cos(la), sin(la));
    float len = H * (0.45 + 0.15 * hh(part + 3.0));
    vec3 p = iOff.xyz + vec3(dir.x * t * len * 0.7, sin(t * 2.2) * len * 0.42, dir.y * t * len * 0.7);
    vec2 s = sway(t * 0.5) * H * 0.5; p.x += s.x; p.z += s.y;
    return p;
  }
  void main() {
    float side = position.x, t = position.y, part = position.z;
    vec3 w = pt(t, part);
    vec3 tg = pt(min(t + 0.06, 1.0), part) - pt(max(t - 0.06, 0.0), part);
    float hw = part < 0.5 ? 0.007 * (1.0 - 0.4 * t)
             : part < 1.5 ? 0.008 + 0.04 * pow(sin(3.1416 * clamp(t * 1.05, 0.0, 1.0)), 0.6) * (0.7 + 0.5 * iRnd.y)
             : 0.012 * (1.0 - t * 0.9);
    vT = t; vPart = part; vLen = iOff.w;
    finish(w, tg, hw, side);
  }`;

const BAMBOO_VERT = '#define WIND 0.05\n' + COMMON + /* glsl */`
  // part 0: the culm; parts 1..6: leaves near the top
  vec3 culm(float h) {
    vec3 p = iOff.xyz + vec3(0.0, h * iOff.w, 0.0);
    vec2 s = sway(h) * iOff.w; p.x += s.x; p.z += s.y;
    float lean = 0.05 + 0.06 * iRnd.y;
    p.x += cos(iRnd.x) * lean * h * h * iOff.w; p.z += sin(iRnd.x) * lean * h * h * iOff.w;
    return p;
  }
  vec3 pt(float t, float part) {
    if (part < 0.5) return culm(t);
    float h0 = 0.5 + 0.48 * hh(part);
    float la = iRnd.x + hh(part + 7.0) * 6.283;
    vec2 dir = vec2(cos(la), sin(la));
    float len = 0.35 + 0.2 * hh(part + 2.0);
    return culm(h0) + vec3(dir.x * t * len, -t * t * len * 0.55 + t * len * 0.15, dir.y * t * len);
  }
  void main() {
    float side = position.x, t = position.y, part = position.z;
    vec3 w = pt(t, part);
    vec3 tg = pt(min(t + 0.05, 1.0), part) - pt(max(t - 0.05, 0.0), part);
    float hw = part < 0.5 ? 0.04 * (1.0 - 0.3 * t) : 0.032 * sin(3.1416 * clamp(t, 0.0, 1.0)) + 0.002;
    vT = t; vPart = part; vLen = iOff.w;
    finish(w, tg, hw, side);
  }`;

const FRAG_HEAD = GLYPH_GLSL + /* glsl */`
  uniform sampler2D tSceneDepth; uniform vec2 uScreen; uniform float uBright;
  varying float vT, vPart, vSide, vR, vDepth, vLen, vLit;
  bool hidden() { return gl_FragCoord.z > texture2D(tSceneDepth, gl_FragCoord.xy / uScreen).x + 1e-5; }
  vec4 finishColor(vec3 c) {
    c *= uBright * (1.0 - 0.85 * smoothstep(30.0, 70.0, vDepth));   // the far field sinks to black like the grass
    return vec4(rmFog(c, vDepth), 1.0);
  }`;

const REED_FRAG = FRAG_HEAD + /* glsl */`
  void main() {
    if (hidden()) discard;
    vec3 M = ${glsl('moss')};
    vec3 sepia = mix(${glsl('bone')}, ${glsl('ember')}, 0.3);
    vec3 c;
    if (vPart < 0.5) c = mix(M * 0.1, mix(M, sepia, 0.5) * 0.3, vT * vT);             // dark stem, warming toward the plume
    else if (vPart < 1.5) {
      // the plume: soft sepia printed with small glyphs in its own (side, t) cells
      vec2 g = vec2((vSide * 0.5 + 0.5) * 2.0, vT * 9.0 * (0.8 + 0.4 * vR));
      float h = rmHash(floor(g) + vR * 31.0);
      float gi = h < 0.3 ? ${gIndex(',').toFixed(1)} : h < 0.55 ? ${gIndex(';').toFixed(1)} : h < 0.75 ? ${gIndex(':').toFixed(1)} : h < 0.88 ? ${gIndex("'").toFixed(1)} : ${gIndex('i').toFixed(1)};
      float on = glyph(gi, fract(g));
      c = sepia * (0.02 + 1.1 * on) * (0.6 + 0.6 * smoothstep(0.1, 0.9, vT)) * (0.75 + 0.5 * fract(vR * 7.7)) * (0.7 + 0.6 * vLit);
    } else c = mix(M * 0.1, mix(M, ${glsl('bone')}, 0.35) * 0.8, smoothstep(0.55, 1.0, vT));   // leaves: dark, lit at the tips
    gl_FragColor = finishColor(c);
  }`;

const BAMBOO_FRAG = FRAG_HEAD + /* glsl */`
  void main() {
    if (hidden()) discard;
    vec3 green = mix(${glsl('moss')}, ${glsl('teal')}, 0.12);
    vec3 c;
    if (vPart < 0.5) {
      // the culm: dark green, a lit edge, and = rings at each node
      float y = vT * vLen;
      float seg = 0.38 + 0.08 * vR;
      float ny = fract(y / seg + vR * 3.0);
      float ring = (1.0 - smoothstep(0.0, 0.014, abs(ny - 0.03) * seg)) + (1.0 - smoothstep(0.0, 0.014, abs(ny - 0.075) * seg));
      float rim = smoothstep(0.35, 1.0, vSide);
      c = green * (0.06 + 0.3 * rim) + mix(green, ${glsl('bone')}, 0.45) * 0.6 * min(ring, 1.0);
      c *= 0.65 + 0.5 * smoothstep(0.0, 0.7, vT);
    } else {
      float mid = 1.0 - smoothstep(0.08, 0.3, abs(vSide));
      c = green * 0.1 + mix(green, ${glsl('bone')}, 0.3) * 0.5 * mid * smoothstep(0.0, 0.25, vT);
    }
    gl_FragColor = finishColor(c);
  }`;

function makePlants(P, gu, phone) {
  const out = [];
  const make = (arr, rnd, max, geo, vert, frag, name) => {
    let cnt = arr.length / 4;
    if (!cnt) return;
    // phones keep an even share of the stems
    const keep = Math.min(1, max / cnt), off = [], rr = [];
    for (let i = 0; i < cnt; i++) if (keep >= 1 || ((i * 0.618034) % 1) < keep) { off.push(...arr.slice(i * 4, i * 4 + 4)); rr.push(rnd[i * 2], rnd[i * 2 + 1]); }
    cnt = off.length / 4;
    const ig = new THREE.InstancedBufferGeometry().copy(geo);
    ig.instanceCount = cnt;
    ig.setAttribute('iOff', new THREE.InstancedBufferAttribute(new Float32Array(off), 4));
    ig.setAttribute('iRnd', new THREE.InstancedBufferAttribute(new Float32Array(rr), 2));
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...GU, tGlyph: gu.tGlyph, uReader: gu.uReader, uBright: gu.uBright, tSceneDepth: gu.tSceneDepth, uScreen: gu.uScreen },
      vertexShader: vert, fragmentShader: frag, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    });
    const m = new THREE.Mesh(ig, mat);
    m.name = name; m.frustumCulled = false; m.userData.raw = true; m.userData.glyphFx = true;
    out.push(m);
  };
  make(P.reeds, P.reedRnd, phone ? 450 : 1400, stripGeo([[6, 0], [8, 1], [4, 2], [4, 3]]), REED_VERT, REED_FRAG, 'reeds');
  make(P.bamboo, P.bambooRnd, phone ? 40 : 120, stripGeo([[10, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [2, 6]]), BAMBOO_VERT, BAMBOO_FRAG, 'bamboo');
  return out;
}

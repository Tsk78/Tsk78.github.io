// Cherry rows (docs/plans/runemere-dusk-look): rows of cherry trees frame the
// paths on both sides, from the arrival on, with a band of red and orange
// autumn shrubs behind them and petals in the air round the reader.
//
// Pilgrim and approach paths (and the first leg of every other path) run up
// an avenue: two regular rows paired across the path, closing toward the
// vanishing point with the sky left open over the road, and big orange
// autumn shrubs where the avenue bends or ends.
//
// Trunks fork low and again under the crown; they are dark and printed with
// pale glyph strokes that brighten toward the silhouette, with branch stubs
// running up into the crown. The crowns are some three hundred small blossom
// cards on the shell of the clump spheres, printed from a flower atlas (clusters of five-petal
// flowers: pink petals, light outlines, dark gaps), alpha-tested, lit as one
// volume (normals from the clump centre), pink in the light and magenta in
// shade by day and dusk, violet and blue under the moon (sky.js look). Crowns
// and shrubs keep their own colours through the glyph composite (mask "clear").
//
// Draw calls: tree variants x (trunk, crown) + shrubs + petals, each in the
// colour and mask passes; no shadow casting.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PATHS } from '../geo.js';
import { PATH_VIS } from '../terrain.js';
import { rawMaterial, index as gIndex } from '../glyphs.js';
import { rng } from './place.js';

const UP = new THREE.Vector3(0, 1, 0);

// a trunk that forks low into limbs, and each limb forks again under the
// crown (the reference's dark, branching trunks); returns the geometry and
// the clump spheres at the twig ends
function trunk(r, seed) {
  const parts = [], clumps = [];
  const limb = (from, dir, len, r0, r1) => {
    const g = new THREE.CylinderGeometry(r1, r0, len, 5, 1, true);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir));
    g.translate(from.x, from.y, from.z);
    parts.push(g);
    return from.clone().addScaledVector(dir, len);
  };
  const lean = (r() - 0.5) * 0.25;
  const h0 = 1.35 + r() * 0.4;
  const top = limb(new THREE.Vector3(0, 0, 0), new THREE.Vector3(-Math.sin(lean), Math.cos(lean), 0), h0, 0.28, 0.19);
  const n = 3 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.8, tilt = 0.4 + r() * 0.35, len = 1.25 + r() * 0.5;
    const dir = new THREE.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt));
    const mid = limb(top, dir, len, 0.16, 0.1);
    // two twigs from each limb's end, splayed apart
    for (const sgn of [-1, 1]) {
      const a2 = a + sgn * (0.45 + r() * 0.35), t2 = Math.min(1.2, tilt + 0.1 + r() * 0.3), l2 = 0.8 + r() * 0.5;
      const d2 = new THREE.Vector3(Math.cos(a2) * Math.sin(t2), Math.cos(t2), Math.sin(a2) * Math.sin(t2));
      const end = limb(mid, d2, l2, 0.09, 0.045);
      clumps.push({ c: end.clone().add(new THREE.Vector3(0, 0.4, 0)), r: 1.0 + r() * 0.3 });
    }
    clumps.push({ c: mid.clone().add(new THREE.Vector3(0, 0.95, 0)), r: 1.0 + r() * 0.25 });
  }
  // branch stubs: thinner limbs from lower on the trunk that run up into the
  // underside of the crown, so the fork shows between trunk and blossom
  const ns = 2 + Math.floor(r() * 2);
  for (let i = 0; i < ns; i++) {
    const a = r() * Math.PI * 2, tilt = 0.6 + r() * 0.3, len = 1.1 + r() * 0.5;
    const from = new THREE.Vector3(-Math.sin(lean) * h0 * 0.72, h0 * 0.72, 0);
    limb(from, new THREE.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt)), len, 0.1, 0.035);
  }
  // the crown's core, so the clumps join into one rounded mass
  const cc = new THREE.Vector3();
  clumps.forEach((k) => cc.add(k.c)); cc.divideScalar(clumps.length);
  clumps.push({ c: cc.add(new THREE.Vector3(0, 0.35, 0)), r: 1.75 });
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return { geo: g, clumps };
}

// the trunks: dark bark printed with pale glyph strokes that run along the
// wood and brighten toward the silhouette, so a trunk reads as a dark shape
// outlined in glyphs (the reference), not a black cut-out
function barkMaterial(look) {
  return rawMaterial({
    uniforms: { uKeyDir: look.uKeyDir, uKeyCol: look.uKeyCol, uLit: look.bl,
      uBarkG: { value: [gIndex('|'), gIndex('|'), gIndex('/'), gIndex('\\'), gIndex(':'), gIndex("'")] } },
    vertexShader: /* glsl */`
      varying vec3 vP, vN, vWP; varying float vDepth;
      void main() {
        vP = position;
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWP = w.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vec4 mv = viewMatrix * w; vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uKeyDir, uKeyCol, uLit; uniform float uBarkG[6];
      varying vec3 vP, vN, vWP; varying float vDepth;
      void main() {
        RM_MASK_CLEAR
        vec3 N = normalize(vN), V = normalize(cameraPosition - vWP);
        float rim = pow(1.0 - abs(dot(N, V)), 1.5);
        float l = clamp(dot(N, normalize(uKeyDir)) * 0.5 + 0.5, 0.0, 1.0);
        // glyph cells on the plane the normal faces most (the wood runs up)
        vec3 an = abs(N);
        vec2 suv = an.x > an.z ? vec2(vP.z, vP.y) : vec2(vP.x, vP.y);
        vec2 g = suv / vec2(0.075, 0.12);
        float h = rmHash(floor(g) + (an.x > an.z ? 7.0 : 0.0));
        float gi = uBarkG[int(h * 5.99)];
        float ink = glyphG(gi, vec2(fract(g.x), 1.0 - fract(g.y)), g) * step(0.55 - 0.4 * rim, fract(h * 13.7));
        vec3 bark = vec3(0.03, 0.022, 0.032) * (0.7 + 0.6 * l);
        vec3 ic = mix(vec3(0.62, 0.56, 0.66), uLit, 0.25) * (0.06 + 0.16 * l + 0.55 * rim) + uKeyCol * 0.03 * l;
        vec3 c = mix(bark, ic, ink * 0.55 * smoothstep(60.0, 25.0, vDepth));
        gl_FragColor = vec4(rmFog(c * uLight, vDepth), 1.0);
      }`,
  });
}

// the blossom texture: one tileable field of small five-petal flowers in
// loose clusters with holes between them (the reference's crowns are
// see-through: dark gaps, branches and sky between the flowers). One texel
// holds R petal, G outline, B flower centre, A coverage (petals and their
// outlines only, so the holes are alpha-cut). A card prints it at one, two or
// four repeats, picked per pixel so a flower never draws much larger than
// FLOWER_PX on screen (like mip levels): near crowns stay fine-grained instead
// of swelling into big discs.
const TEX = 256, FLOWER = 0.13;   // texture size; a flower's diameter as a fraction of it
let flowerTex = null;
function flowerAtlas() {
  if (flowerTex) return flowerTex;
  const S = TEX, r = rng(4242);
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return [c, c.getContext('2d')]; };
  const [, A] = mk(), [, P] = mk(), [, O] = mk(), [, C] = mk();
  for (const x of [A, P, O, C]) { x.fillStyle = '#000'; x.fillRect(0, 0, S, S); x.fillStyle = '#fff'; x.strokeStyle = '#fff'; }
  const petals = (x, cx, cy, rad, rot, stroke) => {
    for (let k = 0; k < 5; k++) {
      const a = rot + (k / 5) * Math.PI * 2;
      x.save(); x.translate(cx + Math.cos(a) * rad * 0.5, cy + Math.sin(a) * rad * 0.5); x.rotate(a);
      x.beginPath(); x.ellipse(0, 0, rad * 0.52, rad * 0.36, 0, 0, Math.PI * 2);
      if (stroke) x.stroke(); else x.fill();
      x.restore();
    }
  };
  // clusters of flowers, wrapped round the edges so the field tiles
  const fl = [];
  for (let c = 0; c < 9; c++) {
    const cx = r() * S, cy = r() * S, n = 3 + Math.floor(r() * 4), spread = 14 + r() * 12;
    for (let i = 0; i < n; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * spread;
      fl.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d, S * FLOWER * 0.5 * (0.6 + r() * 0.75), r() * 6.283]);
    }
  }
  const wrap = [-S, 0, S];
  for (const [x0, y0, rad, rot] of fl) for (const ox of wrap) for (const oy of wrap) {
    const x = x0 + ox, y = y0 + oy;
    if (x < -rad * 1.3 || y < -rad * 1.3 || x > S + rad * 1.3 || y > S + rad * 1.3) continue;
    const lw = Math.max(1.4, rad * 0.16);
    // a flower over the ones before it: clear what it covers, then draw it;
    // the outline is the flower's outer contour only (stroke, then the fill
    // over it), so it reads as one five-lobed shape with a pale edge
    for (const X of [P, O, C]) { X.fillStyle = '#000'; X.strokeStyle = '#000'; X.lineWidth = lw; petals(X, x, y, rad, rot, true); petals(X, x, y, rad, rot, false); X.fillStyle = '#fff'; X.strokeStyle = '#fff'; }
    A.lineWidth = lw; petals(A, x, y, rad, rot, false); petals(A, x, y, rad, rot, true);
    O.lineWidth = lw; petals(O, x, y, rad, rot, true);
    O.fillStyle = '#000'; petals(O, x, y, rad, rot, false); O.fillStyle = '#fff';
    petals(P, x, y, rad, rot, false);
    C.beginPath(); C.arc(x, y, rad * 0.2, 0, Math.PI * 2); C.fill();
  }
  const out = new Uint8Array(S * S * 4);
  const dA = A.getImageData(0, 0, S, S).data, dP = P.getImageData(0, 0, S, S).data, dO = O.getImageData(0, 0, S, S).data, dC = C.getImageData(0, 0, S, S).data;
  for (let i = 0; i < S * S; i++) { out[i * 4] = dP[i * 4]; out[i * 4 + 1] = dO[i * 4]; out[i * 4 + 2] = dC[i * 4]; out[i * 4 + 3] = Math.max(dA[i * 4], dP[i * 4]); }
  flowerTex = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
  flowerTex.flipY = false; flowerTex.generateMipmaps = true;
  flowerTex.wrapS = flowerTex.wrapT = THREE.RepeatWrapping;
  flowerTex.minFilter = THREE.LinearMipmapLinearFilter; flowerTex.magFilter = THREE.LinearFilter;
  flowerTex.needsUpdate = true;
  return flowerTex;
}

// blossom cards on the shell of the clump spheres: each card sits on its
// clump's surface facing outward (a little jittered), and a card that would
// fall inside a neighbouring clump is dropped, so the crown is one rounded
// skin of small cards (the union of the clumps) rather than overlapping
// layers: little overdraw, no scraps floating past the silhouette. Position,
// a crown normal, uv, a per-card seed, and how far out in the crown the card
// sits (cards low and inside the crown are shaded).
function cards(clumps, per, size, r, flat = 1) {
  const pos = [], nor = [], uv = [], seed = [], inn = [];
  const centre = new THREE.Vector3();
  clumps.forEach((k) => centre.add(k.c)); centre.divideScalar(clumps.length);
  let far = 0; clumps.forEach((k) => { far = Math.max(far, k.c.distanceTo(centre) + k.r); });
  const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v = new THREE.Vector3(), n = new THREE.Vector3(), f = new THREE.Vector3();
  const Z = new THREE.Vector3(0, 0, 1), SQ = new THREE.Vector3(1, 0.7, 1);
  const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  for (const k of clumps) {
    // cards in proportion to the clump's surface
    const want = Math.round(per * (k.r * k.r) / 1.1), tries = want * 6;
    for (let i = 0, got = 0; i < tries && got < want; i++) {
      const d = new THREE.Vector3(r() * 2 - 1, (r() * 2 - 1) * flat, r() * 2 - 1);
      if (d.lengthSq() > 1 || d.lengthSq() < 0.01) continue;
      d.normalize();
      const p = k.c.clone().addScaledVector(d, k.r * (0.86 + 0.14 * r()));
      let inside = false;
      for (const o of clumps) if (o !== k && p.distanceTo(o.c) < o.r * 0.9) { inside = true; break; }
      if (inside) continue;
      got++;
      n.copy(p).sub(centre).multiply(SQ).normalize().addScaledVector(d, 0.6).addScaledVector(UP, 0.3).normalize();
      // facing out along the shell, tilted a little and turned about itself
      f.copy(d).add(v.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.9)).normalize();
      q.setFromUnitVectors(Z, f); q2.setFromAxisAngle(Z, r() * 6.283); q.multiply(q2);
      const s = size * (0.8 + r() * 0.4), sd = r();
      const out = THREE.MathUtils.clamp(p.distanceTo(centre) / far, 0, 1) * (0.75 + 0.25 * (0.5 + 0.5 * d.y));
      const vs = corners.map(([a, b]) => v.set(a * s, b * s, 0).applyQuaternion(q).add(p).toArray());
      for (const j of [0, 1, 2, 0, 2, 3]) {
        pos.push(...vs[j]); nor.push(n.x, n.y, n.z); uv.push(corners[j][0] + 0.5, corners[j][1] + 0.5); seed.push(sd); inn.push(out);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
  g.setAttribute('aOut', new THREE.Float32BufferAttribute(inn, 1));
  return g;
}

// the crown (and shrub) material: round, ragged-edged blossom cards printed
// from the flower field (alpha-tested, no blending), lit as one volume. Deep
// magenta in shade, pink where the light falls, pale outlines; the holes show
// the branches and the sky.
const FLOWER_PX = 13;   // the largest a flower draws on screen, in device pixels
function bloomMaterial(look, { lit, shade, kind = 0 }) {
  return rawMaterial({
    uniforms: { uLit: lit, uShade: shade, uKeyDir: look.uKeyDir, uKeyCol: look.uKeyCol, uKind: { value: kind }, tFlower: { value: flowerAtlas() } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      uniform float uTime; attribute float aSeed, aOut; varying vec2 vUv; varying vec3 vN; varying float vSeed, vDepth, vTint, vOut; varying vec3 vWP;
      void main() {
        vUv = uv; vSeed = aSeed; vOut = aOut;
        vec4 w = instanceMatrix * vec4(position, 1.0);
        float ph = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.17;
        w.x += sin(uTime * 1.2 + ph + position.y) * 0.03 * position.y;
        w = modelMatrix * w;
        vWP = w.xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vTint = fract(sin(ph * 12.9898) * 43758.5453);
        vec4 mv = viewMatrix * w; vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uLit, uShade, uKeyDir, uKeyCol; uniform float uKind; uniform sampler2D tFlower;
      varying vec2 vUv; varying vec3 vN; varying float vSeed, vDepth, vTint, vOut; varying vec3 vWP;
      void main() {
        // the card's outline: a plain disc (round crowns, no torn lobes)
        vec2 cq = vUv - 0.5;
        float cl = length(cq) * 2.0;
        if (cl > 0.94) discard;
        // flower repeats: 1, 2 or 4 across the card, so a flower stays under
        // FLOWER_PX on screen; patches of the coarser level dither into the
        // finer one across the change, so there is no seam
        vec2 du = dFdx(vUv), dv = dFdy(vUv);
        float d = max(length(du), length(dv));
        float kf = log2(${FLOWER.toFixed(3)} / max(d * ${FLOWER_PX.toFixed(1)}, 1e-5));
        float k0 = clamp(floor(kf), 0.0, 2.0);
        float hk = rmHash(floor(vUv * exp2(k0) * 5.0) + vSeed * 31.0);
        float rep = exp2(clamp(floor(kf + hk), 0.0, 2.0));
        vec2 uvT = vUv * rep + vec2(vSeed * 7.31, fract(vSeed * 13.7) * 5.17);
        vec4 f = texture2D(tFlower, uvT);   // (textureGrad would hide the odd blurred texel where the repeat changes; plain sampling is much cheaper)
        // far away the mips average the holes: lower the cut so a far crown keeps its body
        float lod = log2(max(d * rep * ${TEX.toFixed(1)}, 1.0));
        // cards seen edge-on smear into streaks: drop them (the crown has plenty)
        vec3 fn = normalize(cross(dFdx(vWP), dFdy(vWP)));
        if (f.a < clamp(0.5 - 0.06 * lod, 0.32, 0.5) || vDepth < 1.2 || abs(dot(fn, normalize(cameraPosition - vWP))) < 0.28) discard;
        RM_MASK_CLEAR
        vec3 N = normalize(vN);
        float l = clamp(dot(N, normalize(uKeyDir)) * 0.6 + 0.45, 0.0, 1.0);
        float rim = pow(1.0 - abs(dot(N, normalize(cameraPosition - vWP))), 2.0);
        // blossom: pushed toward deep magenta (the reference's crowns), less so under the moon
        float mg = (1.0 - uKind) * 0.55 * smoothstep(0.55, 0.85, uLit.r);
        float mx = max(uLit.r, max(uLit.g, uLit.b));
        vec3 litC = mix(uLit, vec3(0.92, 0.32, 0.78) * mx, mg);
        vec3 shC = mix(uShade, vec3(0.42, 0.04, 0.36), mg);
        // each card a little lighter or darker, inner cards in the crown's shade
        float v = (0.8 + 0.35 * fract(vSeed * 53.1)) * mix(0.45, 1.0, smoothstep(0.35, 0.95, vOut));
        vec3 litc = litC * (0.85 + 0.3 * vTint) * v;
        // petals a deep fill, outlines and the centre light: the flower reads
        // as a pale drawn shape over magenta, like a printed glyph
        vec3 petal = mix(shC * 0.55 * v, mix(shC, litc, 0.75) * 0.6, l * l);
        vec3 line = mix(litc, vec3(1.0, 0.86, 0.96), 0.4 - 0.25 * uKind) * (0.6 + 0.4 * l);
        vec3 c = mix(shC * 0.18, petal, f.r);
        // (the thin outlines and centres fade out as the flowers shrink on
        // screen, before the mips smear them into a pale wash)
        float fine = 1.0 - smoothstep(1.0, 2.6, lod);
        c = mix(c, line * 0.9, f.b * 0.7 * fine);
        c = mix(c, line, f.g * fine * (0.6 + 0.4 * vOut));
        c += uKeyCol * rim * l * 0.15;
        c = max(mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.3), 0.0);
        // stays under the bloom threshold by day
        c *= min(1.0, 0.78 / max(max(c.r, max(c.g, c.b)), 1e-4));
        gl_FragColor = vec4(rmFog(c * uLight, vDepth), 1.0);
      }`,
  });
}

export function makeCherries({ placer, glyphs, mobile, look }) {
  const r = rng(7171);
  const spots = [], shrubs = [];
  const near = new Map();   // a 4 m grid of what's planted, for spacing (and the groves)
  const key = (x, y) => `${Math.round(x / 4)},${Math.round(y / 4)}`;
  const free = (x, y, d) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of near.get(`${Math.round(x / 4) + i},${Math.round(y / 4) + j}`) || []) if (Math.hypot(q[0] - x, q[1] - y) < d) return false;
    return true;
  };
  const mark = (x, y) => { const k = key(x, y); if (!near.has(k)) near.set(k, []); near.get(k).push([x, y]); };
  const step = mobile ? 9 : 6.5;
  // the avenue (the reference): from the arrival up to Hearthstead the path
  // runs between two rows of separate trees, paired across the path at even
  // spacing, trunks well clear of the walking surface (the row's offset is
  // taken from the path's visible half-width), far enough apart that the
  // crowns leave the sky open over the road, with a second, sparser row
  // staggered behind and the shrub band behind that
  // (every other path gets the avenue along its first leg)
  const AVENUE = { approach: 1, pilgrim: 1 };
  const aStep = mobile ? 7.6 : 6.6;
  for (const [name, P] of Object.entries(PATHS)) {
    if (name === 'row' || name === 'jetty') continue;
    for (let i = 1; i < P.pts.length; i++) {
      const ave = !!AVENUE[name] || i === 1;
      const row0 = Math.max(ave ? 6.2 : 6.0, P.w / 2 + PATH_VIS + (ave ? 3.8 : 3.6));
      const [x0, y0] = P.pts[i - 1], [x1, y1] = P.pts[i];
      const L = Math.hypot(x1 - x0, y1 - y0), tx = (x1 - x0) / L, ty = (y1 - y0) / L;
      // autumn trees where the avenue bends or ends (the reference's orange
      // at the vanishing point): big orange shrubs either side, behind the row
      if (ave) for (const side of [-1, 1]) for (const lat of [row0 + 2.5, row0 + 7]) {
        const x = x1 - tx * 1.5 - ty * lat * side, y = y1 - ty * 1.5 + tx * lat * side;
        if (placer.ok(x, y, { path: PATH_VIS + 2.5, slope: 0.5, landmark: 1 })) shrubs.push([x, y, 1.9 + r() * 0.6, r()]);
      }
      const st = ave ? aStep : step;
      for (let s = ave ? st * 0.5 : r() * step; s < L; s += ave ? st : step * (0.8 + r() * 0.4)) {
        for (const side of [-1, 1]) {
          const rows = [[row0, 'tree'], [row0 + 6, 'tree2'], [row0 + 11, 'shrub']];
          for (const [lat0, kind] of rows) {
            if (kind === 'tree2' && r() < (ave ? (mobile ? 0.6 : 0.4) : (mobile ? 0.75 : 0.5))) continue;
            const lat = lat0 + r() * (ave && kind === 'tree' ? 0.4 : 2.0);
            const al = kind === 'tree2' && ave ? st * 0.5 : ave ? (r() - 0.5) * 0.5 : (r() - 0.5) * step * 0.5;
            const x = x0 + tx * (s + al) - ty * lat * side, y = y0 + ty * (s + al) + tx * lat * side;
            if (kind === 'shrub') {
              if (!placer.ok(x, y, { path: 1.5, slope: 0.5, landmark: 1 })) continue;
              shrubs.push([x, y, 0.8 + r() * 0.6, r()]);
              if (!mobile && r() < 0.7) { const x2 = x + tx * 2.2, y2 = y + ty * 2.2; if (placer.ok(x2, y2, { path: 1.5, slope: 0.5, landmark: 1 })) shrubs.push([x2, y2, 0.7 + r() * 0.5, r()]); }
              continue;
            }
            if (!placer.ok(x, y, { path: PATH_VIS + 2.8, slope: 0.45, landmark: 3 }) || !free(x, y, ave ? 5.2 : 5.0)) continue;
            spots.push([x, y, ave ? 0.88 + r() * 0.12 : 0.85 + r() * 0.3, r()]); mark(x, y);
          }
        }
      }
    }
  }
  const out = [];
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Cc = new THREE.Color();
  const variants = (mobile ? [1, 2] : [1, 2, 3]).map((s) => { const rr = rng(100 + s * 17); const t = trunk(rr, s); return { ...t, crown: cards(t.clumps, mobile ? 22 : 30, mobile ? 0.8 : 0.74, rr) }; });
  const crownMat = bloomMaterial(look, { lit: look.bl, shade: look.bs });
  const barkMat = barkMaterial(look);
  barkMat.name = 'cherry-bark';
  variants.forEach((v, vi) => {
    const list = spots.filter((_, i) => i % variants.length === vi);
    if (!list.length) return;
    const tm = new THREE.InstancedMesh(v.geo, barkMat, list.length);
    const cm = new THREE.InstancedMesh(v.crown, crownMat, list.length);
    list.forEach(([x, y, s], i) => {
      q.setFromAxisAngle(UP, r() * 6.283);
      P.set(x, placer.height(x, y) - 0.15, -y); S.set(s, s * (0.9 + r() * 0.2), s);
      M.compose(P, q, S); tm.setMatrixAt(i, M); cm.setMatrixAt(i, M);
    });
    for (const m of [tm, cm]) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.castShadow = false; m.userData.scenery = true; }
    tm.name = 'cherry-trunks-' + vi; cm.name = 'cherry-crowns-' + vi;
    cm.userData.raw = true; tm.userData.raw = true;
    out.push(tm, cm);
  });
  // the autumn shrub band
  if (shrubs.length) {
    const sr = rng(55);
    const sg = cards([{ c: new THREE.Vector3(0, 0.55, 0), r: 0.75 }, { c: new THREE.Vector3(0.55, 0.45, 0.2), r: 0.55 }, { c: new THREE.Vector3(-0.5, 0.4, -0.15), r: 0.55 }], mobile ? 20 : 30, 0.42, sr, 0.7);
    const hedgeLit = { value: new THREE.Color() }, hedgeShade = { value: new THREE.Color() };
    const sm = bloomMaterial(look, { lit: hedgeLit, shade: hedgeShade, kind: 1 });
    const hm = new THREE.InstancedMesh(sg, sm, shrubs.length);
    shrubs.forEach(([x, y, s], i) => {
      q.setFromAxisAngle(UP, sr() * 6.283);
      P.set(x, placer.height(x, y) - 0.1, -y); S.set(s * 1.3, s, s * 1.3);
      M.compose(P, q, S); hm.setMatrixAt(i, M);
    });
    hm.instanceMatrix.needsUpdate = true; hm.computeBoundingSphere();
    hm.name = 'autumn-shrubs'; hm.userData.raw = true; hm.userData.scenery = true;
    out.push(hm);
    // the sky's hedge colour turned toward orange (it reads red over the grass)
    const hsl = {};
    out.update = () => {
      look.hedge.value.getHSL(hsl);
      hedgeLit.value.setHSL(0.072, Math.min(1, hsl.s * 1.05), Math.min(0.6, hsl.l * 1.12)).lerp(look.hedge.value, 0.15);
      hedgeShade.value.copy(hedgeLit.value).multiplyScalar(0.3).lerp(look.bs.value, 0.12);
    };
  }
  return { meshes: out, count: spots.length, shrubs: shrubs.length, spots, update: out.update || (() => {}) };
}

// petals in the air round the reader: instanced quads in a box that wraps
// with him, falling and drifting downwind. Each is a five-petal blossom or a
// single petal, white-outlined over a pink fill (the reference's drifting
// petal shapes); half of them stay in a smaller box round the reader. Near
// the camera a petal is capped in screen size (never a big white oval), and
// none draw within 3 m of it.
export function makePetals({ mobile, look }) {
  const N = mobile ? 90 : 240;
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index; geo.attributes.position = quad.attributes.position; geo.attributes.uv = quad.attributes.uv;
  const s = new Float32Array(N * 4);
  for (let i = 0; i < N * 4; i++) s[i] = Math.random();
  geo.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 4));
  geo.instanceCount = N;
  const uni = { uCenter: { value: new THREE.Vector3() }, uLit: look.bl, uShade: look.bs };
  const mat = rawMaterial({
    uniforms: uni, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      uniform float uTime; attribute vec4 aS; uniform vec3 uCenter; varying vec2 vUv; varying float vDepth, vK, vShape;
      void main() {
        bool nearBox = fract(aS.x * 7.31) < 0.5;
        float B = nearBox ? 9.0 : 26.0, H = nearBox ? 4.0 : 7.0;
        float t = uTime;
        vec2 drift = vec2(0.7, 0.3) * t + vec2(sin(t * 1.3 + aS.w * 30.0), cos(t * 1.1 + aS.x * 20.0)) * 0.4;
        vec2 o = uCenter.xz - B * 0.5;
        vec3 p = vec3(o.x + mod(aS.x * B + drift.x - o.x, B), uCenter.y - 0.6 + mod(aS.y * H - (0.45 + aS.w * 0.35) * t, H), o.y + mod(aS.z * B + drift.y - o.y, B));
        // a tumbling petal: a quad spinning round a random axis
        float a = t * (1.2 + aS.w * 1.6) + aS.x * 6.28;
        vec3 ax = normalize(vec3(aS.y - 0.5, aS.z - 0.5, aS.w - 0.5) + 1e-3);
        vShape = step(0.3, fract(aS.z * 5.7));          // 1: a whole blossom, 0: one petal
        float sz = (0.09 + 0.06 * aS.w) * (vShape > 0.5 ? 1.2 : 0.9);
        // capped in screen size: at most ~2% of the view's height across
        float dz = max(-(viewMatrix * vec4(p, 1.0)).z, 0.1);
        sz = min(sz, dz * 0.018 / max(projectionMatrix[1][1] * 0.5, 0.3));
        vec3 v = vec3(position.xy * vec2(sz, sz * (vShape > 0.5 ? 1.0 : 0.7)), 0.0);
        v = v * cos(a) + cross(ax, v) * sin(a) + ax * dot(ax, v) * (1.0 - cos(a));
        vUv = uv; vK = aS.w;
        vec4 mv = viewMatrix * vec4(p + v, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uLit, uShade; varying vec2 vUv; varying float vDepth, vK, vShape;
      void main() {
        vec2 q = vUv - 0.5;
        float d;
        if (vShape > 0.5) {
          // five round petals: a polar rose
          float r = length(q), an = atan(q.y, q.x);
          d = r / (0.3 + 0.17 * cos(5.0 * an)) - 1.0;
        } else d = length(q * vec2(1.0, 1.5)) / 0.48 - 1.0 + 0.25 * smoothstep(0.1, 0.5, q.x) * (1.0 - smoothstep(0.0, 0.08, abs(q.y)));   // a petal with a notch
        if (d > 0.0 || vDepth < 3.0) discard;
        RM_MASK_CLEAR
        float fw = fwidth(d) * 2.5 + 0.12;
        float edge = smoothstep(-fw, -fw * 0.4, d);
        // pink, with a light pink outline (not white: they sat over the bloom threshold by day)
        vec3 fill = uLit * (0.6 + 0.2 * vK);
        vec3 c = mix(fill, mix(uLit, vec3(1.0, 0.9, 0.96), 0.45) * 0.8, edge);
        c *= min(1.0, 0.75 / max(max(c.r, max(c.g, c.b)), 1e-4));
        gl_FragColor = vec4(rmFog(c * uLight, vDepth), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.name = 'petals'; mesh.userData.raw = true;
  return { mesh, update: (focus) => uni.uCenter.value.copy(focus), count: N };
}

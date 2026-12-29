// The glyph book: the loading screen's scene, drawn as tens of thousands of
// tiny glyphs (js/loader.js sets it up). A loose cloud of glowing glyphs
// condenses into a leather book with a rune-circle emblem; the book lies back
// and opens; then the world's own places rise out of its pages one after
// another, each filling the frame (points baked off the real models, with
// their normals: tools/glyph-book/bake.mjs), each dissolving into embers as a
// page turns and the next grows. Paper lanterns rise round it the whole time,
// some close to the eye, more of them as the load goes on. When the world is
// ready everything lifts apart and fades into it.
//
// The places are lit here, per glyph: a warm key from the upper left, a violet
// fill from the right and a gold rim at the silhouette; the glyph itself is
// picked by how bright it is (sparse glyphs in shadow, dense ones in light).
// Each baked point is drawn two or three times, nudged across its own
// surface, so a place reads as a solid wall of glyphs. The light then blooms:
// the frame is drawn into a texture, its glowing parts are blurred at a
// quarter and an eighth of the size, and added back.
//
// It runs in a Web Worker on an OffscreenCanvas wherever it can, so the page's
// own work never stops it; elsewhere the same code runs on the page
// (self.GlyphBook). All motion is worked out in the vertex shader from a
// handful of uniforms: a frame allocates nothing and uploads only those. The
// clock is its own and steps at most 1/15 s a frame, the camera follows on
// springs, so a late frame never makes anything jump.
(function () {
  'use strict';
  const IN_WORKER = typeof window === 'undefined';
  const TAU = Math.PI * 2;
  const raf = (typeof requestAnimationFrame === 'function') ? (f) => requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16);

  const VS = `
precision highp float;
attribute vec3 aP; attribute vec4 aQ; attribute vec3 aN;
uniform mat4 uVP; uniform vec3 uEye;
uniform float uMaxPx, uScale, uSceneSize, uBookSize, uT, uOpen, uStand, uSwarm, uTurn, uMound, uIn, uOut, uExit, uLant, uPass, uDup, uPx, uStill, uNG, uLift, uSpread, uPageDim, uFore;
uniform vec4 uAnim; uniform vec3 uAxis;
uniform vec3 uPal[16];
varying vec3 vC; varying float vG;
float h(float s, float k) { return fract(sin(s * k) * 43758.5453); }
void hide() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; }
vec3 rotZ(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
vec3 rotX(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
vec3 rotAxis(vec3 p, vec3 k, float a) { float c = cos(a), s = sin(a); return p * c + cross(k, p) * s + k * dot(k, p) * (1.0 - c); }
float ease(float x) { return x * x * (3.0 - 2.0 * x); }
// the loose cloud the glyphs gather from: gold at the core, violet at the edge
vec3 cloud(float s, float spin, out float edge) {
  vec3 d = normalize(vec3(h(s, 12.9), h(s, 78.2), h(s, 39.4)) - 0.5 + 1e-3);
  float r = 0.15 + 1.85 * pow(h(s, 91.7), 0.8);
  edge = r / 2.0;
  vec3 q = d * r * vec3(1.25, 0.85, 1.0);
  float a = spin * (1.4 - edge);
  q.xz = vec2(cos(a) * q.x - sin(a) * q.z, sin(a) * q.x + cos(a) * q.z);
  q.y += 0.06 * sin(uT * 0.9 + s * 40.0);
  return q;
}
void main() {
  float kind = aQ.z, s = aQ.y, o = aQ.w;
  float code = mod(aQ.x, 256.0), flg = floor(aQ.x / 256.0);
  float cls = floor(code / 32.0), br = mod(code, 32.0) / 31.0;
  vec3 p = aP;
  vec3 col = mix(uPal[int(cls) * 2], uPal[int(cls) * 2 + 1], pow(br, 1.5));
  float size = 1.0, fly = 0.0, tone = br;
  float h1 = h(s, 127.1), h2 = h(s, 311.7), h3 = h(s, 74.7);
  bool lit = false;
  float ink = 0.0;
  if (kind < 2.5) {
    // the book: 0 the right half, 1 the cover and left pages (they swing on the spine), 2 the turning page
    // flat faces know which way they face (the cover down, the pages up), so the far side is never seen through the near one
    vec3 nf = aN;
    if (kind > 0.5 && kind < 1.5) { p = rotZ(p, 3.14159265 * (1.0 - ease(uOpen))); nf = rotZ(nf, 3.14159265 * (1.0 - ease(uOpen))); }
    if (kind > 1.5) {
      if (uTurn <= 0.0 || uTurn >= 1.0) { hide(); return; }
      float a = 3.14159265 * ease(uTurn) * (1.0 + 0.18 * sin(3.14159265 * uTurn) * (p.x / 1.55 - 0.5));
      p = rotZ(p, min(a, 3.14159265));
      p.y += sin(3.14159265 * uTurn) * 0.05;
    }
    p.x -= 0.81 * (1.0 - ease(uOpen));
    float st = ease(uStand);
    p = rotX(p, 1.32 * st); nf = rotX(nf, 1.32 * st);
    p.y += 0.95 * st; p.z -= 0.1 * st;
    size = uBookSize;
    if (kind < 1.5 && dot(nf, nf) > 0.5 && dot(nf, uEye - p) < 0.0) { hide(); return; }
    // the page under a place steps back: its text dims and its glyphs shrink, so the lines stay lines; the
    // paper (and the page block's edges) thin out
    ink = cls < 0.5 && flg > 2.5 ? 1.0 : 0.0;
    bool paper = cls < 0.5 && flg < 0.5 && aN.y > 0.9;
    if (paper) { size *= 0.75; col *= 0.85; }
    if (uPageDim > 0.0 && cls < 0.5) {
      if (ink > 0.5) { col *= 1.0 - 0.35 * uPageDim; size *= 1.0 - 0.35 * uPageDim; }
      else if (flg < 0.5) { col *= 1.0 - 0.55 * uPageDim; if (h(s, 23.1) < (paper ? 0.94 : 0.7) * uPageDim) { hide(); return; } }
    }
    if (flg > 1.5 && flg < 2.5 && uPageDim > 0.5) { hide(); return; }   // (the spine, seen through the gutter under a place)
    if (uStill < 0.5 && uSwarm < 1.0) {
      float f = clamp((uSwarm * 1.6 - o * 0.6), 0.0, 1.0);
      float edge; vec3 c = cloud(s, uT * 0.35, edge) + vec3(0.0, 0.95, 0.0);
      float e = 1.0 - pow(1.0 - f, 3.0);
      vec3 mid = mix(c, p, 0.5) + vec3(sin(s * 31.0), 0.3, cos(s * 17.0)) * 0.35;
      p = (1.0 - e) * (1.0 - e) * c + 2.0 * (1.0 - e) * e * mid + e * e * p;
      vec3 sw = mix(vec3(1.0, 0.86, 0.56), vec3(0.5, 0.36, 0.95), smoothstep(0.25, 0.9, edge));
      col = mix(sw * (0.75 + 0.5 * h2), col, f * f);
      fly = 1.0 - f;
    }
  } else if (kind < 3.5) {
    // grass on the pages, growing out from the middle
    float r = length(p.xz / vec2(1.0, 0.68));
    float g = clamp((uMound * 1.5 - r) / 0.5, 0.0, 1.0);
    if (g <= 0.0) { hide(); return; }
    p.y = mix(-0.02, p.y, g);
    p.x += 0.012 * sin(uT * 1.3 + p.z * 9.0) * step(0.02, p.y);
    size *= g;
    col *= 0.7 - 0.35 * uPageDim;
    if (h(s, 29.3) < 0.8 * uPageDim) { hide(); return; }
  } else if (kind < 5.5) {
    // the paper lanterns: o is the lantern's number, aP its glyph's place on it
    float fore = step(uFore, o);   // the last few drift up close to the eye
    if (o >= uLant + 1.0 && fore < 0.5) { hide(); return; }
    float fade = fore > 0.5 ? 1.0 : clamp(uLant - o + 1.0, 0.0, 1.0);
    float per = (15.0 + 9.0 * h(o + 1.0, 17.3)) * (1.0 + 0.6 * fore);
    float ph = fract(uT / per + h(o + 1.0, 91.1));
    if (uStill > 0.5) ph = 0.12 + 0.76 * h(o + 1.0, 33.3);
    vec2 base = (vec2(h(o + 1.0, 43.1), h(o + 1.0, 57.7)) - 0.5) * vec2(3.0, 1.9);
    float y = 0.05 + ph * (3.4 + 1.4 * h(o + 1.0, 21.9));
    vec2 out2 = normalize(base + 1e-3) * ph * (0.9 + 0.8 * h(o + 1.0, 64.2));
    vec3 c = vec3(base.x + out2.x + 0.18 * sin(uT * 0.31 + o * 2.1) * ph, y + uLift * (2.0 + o * 0.05), base.y + out2.y + 0.15 * cos(uT * 0.27 + o));
    if (fore > 0.5) {
      // close lanterns: off to the sides, between the eye and the place, rising from below the frame
      float sd = h(o + 1.0, 71.3) < 0.5 ? -1.0 : 1.0;
      c = vec3(sd * (1.1 + 1.0 * h(o + 1.0, 13.9)) + 0.2 * sin(uT * 0.2 + o), -1.2 + ph * 5.2 + uLift * 2.0, 1.7 + 1.1 * h(o + 1.0, 29.1));
    }
    float sway = 0.12 * sin(uT * 0.8 + o * 1.7);
    vec3 q = aP; q.xy = vec2(cos(sway) * q.x - sin(sway) * q.y, sin(sway) * q.x + cos(sway) * q.y);
    p = c + q * (0.85 + 0.3 * h(o + 1.0, 11.1)) * (1.0 + 0.25 * fore);
    float flick = 0.85 + 0.15 * sin(uT * 7.0 + o * 3.0) * sin(uT * 4.3 + o);
    float a = smoothstep(0.0, 0.07, ph) * (1.0 - smoothstep(0.78, 1.0, ph)) * fade * (1.0 - uExit * 0.5);
    // the inner flame (flagged) burns white-gold; the paper glows round it
    if (flg > 0.5) { col = vec3(1.0, 0.86, 0.55) * (0.8 + 0.25 * flick); size = 1.15; }
    else col *= vec3(0.5, 0.36, 0.26);   // (paper glyphs pile up where they overlap: each adds a little)
    col *= a * flick;
    size *= 1.0 + 0.3 * fore;
    if (flg < 0.5 && kind < 4.5 && uPass < 2.5) {
      // the paper: soft dots, so the lantern reads as a glowing drum, not a box of glyphs
      vC = col * vec3(0.11, 0.065, 0.04); vG = -1.0;
      vec4 cq = uVP * vec4(p, 1.0);
      gl_Position = cq; gl_PointSize = uPx * 2.6 * size / cq.w; return;
    }
    if (kind > 4.5) {
      // the lantern's halo: one big soft dot
      vC = col * vec3(1.0, 0.62, 0.3) * 0.3; vG = -1.0;
      vec4 cp = uVP * vec4(p, 1.0);
      gl_Position = cp; gl_PointSize = uPx * 26.0 / cp.w; return;
    }
  } else if (kind < 6.5) {
    // dust: faint glyphs drifting in a deep box, for the parallax
    p.y = mod(p.y + uT * (0.02 + 0.04 * h1) + 2.0, 7.0) - 2.0;
    p.x += 0.25 * sin(uT * 0.05 + s * 30.0);
    col *= 1.0 - uExit;
  } else {
    // a place: o is when its glyph is called, bottom first
    lit = true;
    vec3 n = aN;
    float am = uAnim.x;
    if (am > 0.5 && cls > 6.5) { float a = uT * 0.7; p = uAnim.yzw + rotAxis(p - uAnim.yzw, uAxis, a); n = rotAxis(n, uAxis, a); }
    float crease = step(2.0, flg), two = mod(flg, 2.0);
    if (uDup > 0.5) {
      // the extra copies: nudged across their own surface (along the crease, for crease glyphs)
      vec3 t1 = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0)));
      vec3 t2 = cross(n, t1);
      float a = h(s + uDup * 7.13, 19.7) * 6.2832, r = uSpread * (0.45 + 0.55 * h(s + uDup * 3.1, 41.3));
      p += (t1 * cos(a) + t2 * sin(a)) * r * (1.0 - 0.6 * crease);
      s += uDup * 17.31; h1 = h(s, 127.1); h2 = h(s, 311.7); h3 = h(s, 74.7);
    }
    p *= uScale;
    size = uSceneSize * (1.0 + 0.15 * crease);
    // light: warm key from the upper left, violet fill from the right, gold rim
    vec3 V = normalize(uEye - p);
    if (two > 0.5 && dot(n, V) < 0.0) n = -n;
    float facing = dot(n, V);
    vec3 K = normalize(vec3(-0.55, 0.78, 0.62)), F = normalize(vec3(0.85, 0.15, -0.1));
    float key = max(dot(n, K), 0.0), fill = max(dot(n, F), 0.0);
    float rim = pow(1.0 - clamp(facing, 0.0, 1.0), 3.0);
    float ao = 0.62 + 0.38 * smoothstep(0.0, 0.5, aP.y);
    tone = clamp((0.14 + br * (0.16 + 0.9 * key)) * ao + 0.16 * crease, 0.0, 1.0);
    if (cls > 4.5 && cls < 5.5) tone = 0.85 + 0.15 * br;
    vec3 dark = uPal[int(cls) * 2], bright = uPal[int(cls) * 2 + 1];
    col = mix(dark, bright, pow(tone, 1.15));
    col += vec3(0.3, 0.2, 0.62) * fill * (1.0 - key) * 0.5;
    col += vec3(1.0, 0.7, 0.36) * rim * (0.25 + 0.4 * br) * 0.6;
    col *= 1.0 + 0.25 * crease;
    if (uStill < 0.5) {
      if (uIn < 1.0) {
        float f = clamp((uIn * 1.3 - o) / 0.3, 0.0, 1.0);
        if (f <= 0.0) { hide(); return; }
        float e = 1.0 - pow(1.0 - f, 3.0);
        float a = h1 * 6.2832 - (1.0 - e) * 2.4, r = 0.15 + 1.05 * h2;
        vec3 src = vec3(cos(a) * r, 0.02, sin(a) * r * 0.65);
        vec3 mid = vec3(mix(src.x, p.x, 0.6), max(p.y, 0.25) + 0.45 + 0.4 * h3, mix(src.z, p.z, 0.6));
        p = (1.0 - e) * (1.0 - e) * src + 2.0 * (1.0 - e) * e * mid + e * e * p;
        col = mix(vec3(1.0, 0.84, 0.5) * (0.8 + 0.5 * h3), col, f * f);
        size *= smoothstep(0.0, 0.2, f);
        fly = 1.0 - f;
      }
      if (uOut > 0.0) {
        float g = clamp((uOut * 1.35 - (1.0 - o) * 0.35 - h3 * 0.15) / 0.5, 0.0, 1.0);
        if (g >= 1.0) { hide(); return; }
        // solid glyphs can't fade (they would go dark against the sky), so they thin out instead
        if (h(s, 55.3) < g * 0.9) { hide(); return; }
        float e = g * g;
        float a = h1 * 6.2832 + e * 2.0;
        p += vec3(cos(a) * 0.5, 0.7 + 0.9 * h2, sin(a) * 0.4) * e;
        col = mix(col, vec3(1.0, 0.75, 0.4), smoothstep(0.0, 0.4, g)) * (1.0 - g);
        size *= 1.0 - 0.7 * g;
        fly = g;
      }
    }
    // the far side of a solid is never seen (a glyph facing away, once it has landed)
    if (fly < 0.05 && dot(n, n) > 0.5 && facing < -0.12) { hide(); return; }
  }
  if (uExit > 0.0 && (kind < 3.5 || kind > 6.5)) {
    // the world is ready: everything lifts apart towards the viewer and fades
    float e = clamp(uExit * 1.5 - h2 * 0.5, 0.0, 1.0); e = e * e;
    if (e >= 0.98 || h(s, 61.7) < e) { hide(); return; }   // (thin out, never go dark)
    vec3 d = normalize(p - vec3(0.0, 0.5, 0.0) + (vec3(h1, h2, h3) - 0.5) * 0.3);
    p += (d * 1.1 + vec3(0.0, 0.6, 0.0) + (uEye - p) * 0.12) * e;
    col *= 1.0 - e;
    fly = max(fly, e);
  }
  if (uPass > 2.5) {
    // the depth splats: a bigger invisible disc a little behind each glyph of a
    // surface, so the glyphs of the far side don't show through the gaps
    if (fly > 0.05) { hide(); return; }
    vec4 cz = uVP * vec4(p + normalize(p - uEye) * 0.05, 1.0);
    vC = vec3(0.0); vG = -2.0;
    gl_Position = cz; gl_PointSize = uPx * size * 2.4 / cz.w; return;
  }
  vec4 cp = uVP * vec4(p, 1.0);
  // a rare twinkle, and glyphs in flight flicker through the set
  if (fract(s * 913.0 + uT * 0.05) < 0.002) col = mix(col, vec3(1.0, 0.97, 0.88), 0.7);
  vC = min(col, vec3(1.0));
  // the glyph: by brightness on a lit place (the atlas runs sparse to dense), else at random
  float lum = max(col.r, max(col.g, col.b));
  vG = lit ? floor(clamp(lum * 0.7 + h(s, 17.0) * 0.38 - 0.04, 0.0, 0.999) * uNG) : floor(h(s, 17.0) * uNG);
  if (ink > 0.5) vG = floor((0.25 + 0.5 * h(s, 17.0)) * uNG);   // (text: glyphs of middling ink, so a line is even)
  if (fly > 0.02) vG = mod(vG + floor(uT * 10.0 + h1 * 9.0), uNG);
  gl_Position = cp;
  gl_PointSize = clamp(uPx * size / cp.w, 1.0, uMaxPx);   // (a glyph close to the eye stays a glyph, not a blot)
}`;
  const FS = `
precision mediump float;
uniform sampler2D uA; uniform vec2 uGrid;
varying vec3 vC; varying float vG;
void main() {
  if (vG < -1.5) { vec2 q = gl_PointCoord - 0.5; if (dot(q, q) > 0.25) discard; gl_FragColor = vec4(0.0); return; }
  if (vG < -0.5) {
    vec2 q = gl_PointCoord - 0.5; float r2 = dot(q, q) * 4.0;
    float g = exp(-r2 * 4.0) * (1.0 - r2);
    if (g < 0.003) discard;
    gl_FragColor = vec4(vC * g, 0.0); return;
  }
  vec2 cell = vec2(mod(vG, uGrid.x), floor(vG / uGrid.x));
  float a = texture2D(uA, (cell + gl_PointCoord) / uGrid).a;
  if (a < 0.25) discard;
  float k = min(1.0, a * 1.5);
  gl_FragColor = vec4(vC * k, 1.0);
}`;
  // the backdrop: deep violet, a glow behind the book, a vignette, fine grain, and the progress line
  const BVS = `attribute vec2 aV; varying vec2 vU; void main() { vU = aV * 0.5 + 0.5; gl_Position = vec4(aV, 0.0, 1.0); }`;
  const BFS = `
precision mediump float;
uniform vec2 uRes; uniform float uT, uProg, uFade, uLineY, uCy, uK;
varying vec2 vU;
float hs(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 px = vU * uRes; float m = min(uRes.x, uRes.y);
  vec2 q = (px - vec2(uRes.x * 0.5, uRes.y * uCy)) / m;
  float r = length(q * vec2(0.85, 0.7));
  vec3 c = vec3(0.018, 0.010, 0.032);
  c += vec3(0.30, 0.11, 0.55) * exp(-r * r * 4.0) * 0.55;
  c += vec3(0.16, 0.05, 0.26) * exp(-r * 2.2) * 0.3;
  c += vec3(0.16, 0.08, 0.03) * exp(-dot(q - vec2(0.0, -0.18), q - vec2(0.0, -0.18)) * 9.0) * 0.4;
  vec2 v = vU - 0.5;
  c *= 1.0 - 0.75 * smoothstep(0.25, 0.85, length(v * vec2(1.0, 1.15)));
  c += (hs(px + fract(uT) * 91.0) - 0.5) * 0.012;
  // the progress line: a hairline of gold that fills, its head glowing
  float w = min(uRes.x * 0.42, 340.0 * uK * (uRes.x > uRes.y ? 1.0 : 0.8));
  float x = px.x - (uRes.x - w) * 0.5, dy = abs(px.y - uLineY) / uK;
  float glow = 0.0;
  if (x > -40.0 && x < w + 40.0) {
    float in1 = step(0.0, x) * step(x, w);
    float lit = step(x, w * uProg);
    float line = in1 * smoothstep(1.4, 0.3, dy);
    c += line * mix(vec3(0.12, 0.07, 0.18), vec3(1.0, 0.78, 0.42), lit);
    vec2 hd = vec2((x - w * uProg) / uK, dy);
    float g = exp(-dot(hd, hd) / 60.0) * step(0.002, uProg);
    c += vec3(1.0, 0.7, 0.35) * g * 0.6; glow = g;
  }
  gl_FragColor = vec4(c * uFade, glow * 0.6);
}`;
  // bloom: the bright part down to a quarter, blurred, an eighth, blurred, added back; alpha is where a glyph covers the backdrop
  const QVS = `attribute vec2 aV; varying vec2 vU; void main() { vU = aV * 0.5 + 0.5; gl_Position = vec4(aV, 0.0, 1.0); }`;
  const DOWN = `
precision mediump float;
uniform sampler2D uS; uniform vec2 uTx; uniform float uMask;
varying vec2 vU;
vec3 tap(vec2 o) { vec3 c = texture2D(uS, vU + o * uTx).rgb; return c * mix(1.0, smoothstep(0.6, 1.0, max(c.r, max(c.g, c.b))), uMask); }
void main() { gl_FragColor = vec4((tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.25, 1.0); }`;
  const BLUR = `
precision mediump float;
uniform sampler2D uS; uniform vec2 uD;
varying vec2 vU;
void main() {
  vec3 c = texture2D(uS, vU).rgb * 0.227;
  c += (texture2D(uS, vU + uD * 1.385).rgb + texture2D(uS, vU - uD * 1.385).rgb) * 0.316;
  c += (texture2D(uS, vU + uD * 3.231).rgb + texture2D(uS, vU - uD * 3.231).rgb) * 0.070;
  gl_FragColor = vec4(c, 1.0);
}`;
  const COMP = `
precision mediump float;
uniform sampler2D uS, uB1, uB2; uniform float uK;
varying vec2 vU;
void main() {
  vec3 c = texture2D(uS, vU).rgb;
  vec3 b = texture2D(uB1, vU).rgb * 1.1 + texture2D(uB2, vU).rgb * 1.5;
  c += b * uK;
  c = c / (1.0 + max(c - 1.0, 0.0) * 0.6);   // (a soft shoulder, so bright glyphs don't clip flat)
  gl_FragColor = vec4(c, texture2D(uS, vU).a);   // (laid over the backdrop where a glyph covers it)
}`;

  // [dark, bright] per class: 0 stone, 1 wood/leather, 2 foliage, 3 pale, 4 water, 5 lit, 6 rune, 7 the scene's moving part
  const PAL = [
    [0.3, 0.2, 0.56], [1.0, 0.82, 0.52],
    [0.36, 0.16, 0.36], [1.0, 0.6, 0.28],
    [0.08, 0.3, 0.26], [0.6, 0.9, 0.42],
    [0.38, 0.3, 0.58], [0.96, 0.86, 0.7],
    [0.16, 0.22, 0.6], [0.5, 0.8, 1.0],
    [0.85, 0.4, 0.12], [1.0, 0.86, 0.55],
    [0.1, 0.6, 0.55], [0.5, 1.0, 0.9],
    [0.3, 0.12, 0.2], [1.0, 0.72, 0.8],
  ];
  const ANIM_COL = { spin: [[0.14, 0.05, 0.13], [1.0, 0.66, 0.34]] };

  function GlyphBook(canvas, atlas, cfg, post) {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: true, preserveDrawingBuffer: false, powerPreference: 'low-power', desynchronized: true });
    if (!gl) throw new Error('no webgl');
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const mkProg = (v, f) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.bindAttribLocation(p, 0, v === VS ? 'aP' : 'aV'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; };
    const prog = mkProg(VS, FS), bprog = mkProg(BVS, BFS);
    const U = {}, BU = {};
    for (const n of ['uMaxPx', 'uScale', 'uSceneSize', 'uBookSize', 'uVP', 'uEye', 'uT', 'uOpen', 'uStand', 'uSwarm', 'uTurn', 'uMound', 'uIn', 'uOut', 'uExit', 'uLant', 'uPass', 'uDup', 'uPx', 'uStill', 'uNG', 'uLift', 'uSpread', 'uPageDim', 'uFore', 'uAnim', 'uAxis', 'uPal', 'uA', 'uGrid']) U[n] = gl.getUniformLocation(prog, n);
    for (const n of ['uRes', 'uT', 'uProg', 'uFade', 'uLineY', 'uCy', 'uK']) BU[n] = gl.getUniformLocation(bprog, n);

    const SPEED = cfg.speed || 1;   // (?bookspeed=N, for tests)
    const still = !!cfg.still, small = !!cfg.small, low = small && !!cfg.lowEnd;   // (the low tier is for older phones only)
    const R = Math.random;
    // ------------------------------------------------------------ counts
    const NBOOK = small ? (low ? 12000 : 20000) : 30000;
    const NMOUND = small ? 1500 : 3500;
    const NLANT = small ? 12 : 20, NFORE = small ? 3 : 5, NLP = small ? 110 : 170;
    const NDUST = small ? 900 : 2200;
    const SCAP = 13500;           // room per scene (lo + hi points)
    const MAXS = 10;
    const ST = 10;                // floats per point: x y z, code, seed, kind, order, nx ny nz
    const base = { book: 0, mound: NBOOK, lant: NBOOK + NMOUND, halo: NBOOK + NMOUND + NLANT * NLP, dust: NBOOK + NMOUND + NLANT * NLP + NLANT };
    base.scenes = base.dust + NDUST;
    const CAP = base.scenes + MAXS * SCAP;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, CAP * ST * 4, gl.STATIC_DRAW);
    const lP = gl.getAttribLocation(prog, 'aP'), lQ = gl.getAttribLocation(prog, 'aQ'), lN = gl.getAttribLocation(prog, 'aN');
    const bindPoints = () => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(lP); gl.vertexAttribPointer(lP, 3, gl.FLOAT, false, ST * 4, 0);
      gl.enableVertexAttribArray(lQ); gl.vertexAttribPointer(lQ, 4, gl.FLOAT, false, ST * 4, 12);
      gl.enableVertexAttribArray(lN); gl.vertexAttribPointer(lN, 3, gl.FLOAT, false, ST * 4, 28);
    };
    const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const lV = gl.getAttribLocation(bprog, 'aV');

    // ------------------------------------------------------------ the book (book space: spine on x = 0, pages on y = 0)
    {
      const A = new Float32Array(NBOOK * ST);
      let i = 0;
      const put = (x, y, z, cls, br, kind, ord, nx = 0, ny = 0, nz = 0, flg = 0) => {
        if (i >= NBOOK) return; const o = i * ST;
        A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = flg * 256 + cls * 32 + Math.round(Math.max(0, Math.min(1, br)) * 31); A[o + 4] = R() * 100; A[o + 5] = kind; A[o + 6] = ord;
        A[o + 7] = nx; A[o + 8] = ny; A[o + 9] = nz; i++;
      };
      // pages PW x 2PD on each side, the boards BW x 2BD a little bigger, the page block TH thick
      const PW = 1.55, PD = 1.05, BW = 1.64, BD = 1.12, TH = 0.12, BT = 0.035;
      const pageY = (u) => -0.045 * Math.exp(-u * 8) + 0.03 * Math.sin(Math.min(1, u / PW) * Math.PI) * (1 - 0.4 * u / PW);
      // the text on a page: its glyphs sit in character cells along ruled lines, set in words, paragraphs
      // with an indented first line and a short last one, inside the margins. The lines are set wide apart
      // (seen low across the page under a place, they would close up into a speckled floor), with one glyph
      // per cell, so a line reads as a line of text even from low down
      const LINE = 0.095, CH = 0.036;
      const textCells = (side) => {
        const out = [], x0 = side > 0 ? 0.17 : -(PW - 0.12), x1 = side > 0 ? PW - 0.12 : -0.17;
        const rows = Math.floor((2 * PD - 0.26) / LINE), cols = Math.floor((x1 - x0) / CH);
        let hs = side > 0 ? 7 : 3;
        const rnd = () => { hs = (hs * 16807) % 2147483647; return hs / 2147483647; };
        for (let r = 0; r < rows; r++) {
          const para = r % 7;
          if (para === 6) continue;                                        // (a blank line between paragraphs)
          const z = -PD + 0.13 + (r + 0.5) * LINE;
          let c = para === 0 ? 3 : 0;                                      // (an indent)
          const end = para === 5 ? Math.floor(cols * (0.3 + 0.45 * rnd())) : cols;
          while (c < end) {
            const len = 2 + Math.floor(rnd() * rnd() * 9);
            for (let k = 0; k < len && c < end; k++, c++) out.push([x0 + (c + 0.5) * CH, z]);
            c++;                                                           // (the space after a word)
          }
        }
        return out;
      };
      const cells = { 1: textCells(1), '-1': textCells(-1) };
      const emblem = (u, z) => {   // the rune circle on the cover: three rings, a band of runes, an eight-point star; brightness or -1
        const r = Math.hypot(u, z), a = Math.atan2(z, u);
        if (Math.abs(r - 0.5) < 0.012 || Math.abs(r - 0.4) < 0.008 || Math.abs(r - 0.54) < 0.006) return 1;
        if (r > 0.41 && r < 0.49) {
          const k = Math.round(a / (TAU / 16)), da = a - k * TAU / 16, rr = r - 0.45;
          const t = da * 0.45;
          if ((Math.abs(t) < 0.005 && Math.abs(rr) < 0.028) || (Math.abs(t - rr * (k % 2 ? 0.8 : -0.8)) < 0.005 && Math.abs(rr) < 0.022) || (k % 3 === 0 && Math.abs(rr + 0.012) < 0.004 && Math.abs(t) < 0.014)) return 0.95;
        }
        const st = Math.abs(Math.cos(a * 4)) ** 8 * 0.3 + Math.abs(Math.cos(a * 4 + Math.PI / 4)) ** 10 * 0.14 + 0.05;
        if (r < st) return 0.82 + 0.18 * (1 - r / 0.35);
        if (Math.abs(r - 0.22) < 0.006 || Math.abs(r - 0.12) < 0.005) return 0.9;
        return -1;
      };
      const frame = (u, z) => {   // two tooled frames, and a vine of small dots between them
        const du = BW - u, dz = BD - Math.abs(z);
        if (u < 0.12) return -1;
        const d = Math.min(du, dz);
        if (Math.abs(d - 0.07) < 0.007 || Math.abs(d - 0.14) < 0.005) return 0.9;
        if (d > 0.08 && d < 0.13) { const along = du < dz ? z : u; if (Math.abs(Math.sin(along * 40)) > 0.92 && Math.abs(d - 0.105) < 0.012) return 0.75; }
        return -1;
      };
      const corner = (u, z) => {   // gilt corner pieces: a quarter disc with a curl
        const cu = BW - u, cz = BD - Math.abs(z);
        if (cu > 0.3 || cz > 0.3) return -1;
        const r = Math.hypot(cu, cz);
        if (r < 0.22 && cu + cz > 0.0) { if (r > 0.2 || Math.abs(r - 0.13) < 0.008 || (cu < 0.03 || cz < 0.03)) return 0.95; return 0.55; }
        return -1;
      };
      const n = NBOOK;
      const shares = [['rPage', 0.13], ['rEdge', 0.09], ['rBoard', 0.06], ['cover', 0.38], ['lPage', 0.13], ['lEdge', 0.08], ['spine', 0.06], ['turn', 0.05], ['lBoardIn', 0.02]];
      for (const [what, sh2] of shares) {
        const k = Math.round(n * sh2);
        let ci = 0;
        for (let j = 0; j < k; j++) {
          const r1 = R(), r2 = R();
          if (what === 'rPage' || what === 'lPage' || what === 'turn') {
            // first a glyph in every cell of the text (gold on a dim page; flag 3), then the paper
            const side = what === 'lPage' ? -1 : 1, kind = what === 'lPage' ? 1 : what === 'turn' ? 2 : 0;
            const cl = cells[side], ink = ci < cl.length;
            const x = ink ? cl[ci][0] + (R() - 0.5) * 0.004 : side * r1 * PW, z = ink ? cl[ci][1] + (R() - 0.5) * 0.004 : (r2 * 2 - 1) * PD;
            ci++;
            const u = side * x, y = what === 'turn' ? 0.004 : pageY(u);
            const br = ink ? 0.8 + 0.18 * R() : 0.26 + 0.1 * R();
            put(x, y, z, 0, br * (0.75 + 0.25 * Math.min(1, u * 5)), kind, R() * 0.7 + 0.3 * (1 - u / PW), 0, 1, 0, ink ? 3 : 0);
          } else if (what === 'rEdge' || what === 'lEdge') {
            // the page block's edges: stacked leaves, a line of glyphs per few leaves, gilt
            const side = what === 'lEdge' ? -1 : 1, kind = side > 0 ? 0 : 1;
            const leaf = Math.floor(r1 * 10), y = -TH + 0.006 + leaf * (TH - 0.008) / 10 + (R() - 0.5) * 0.003;
            const br = 0.5 + 0.35 * (leaf % 2) + 0.1 * R();
            if (R() < 0.62) put(side * (PW + 0.004), y, (r2 * 2 - 1) * PD, 0, br, kind, R(), side, 0, 0);
            else { const zs = R() < 0.5 ? -1 : 1; put(side * r2 * PW, y, zs * (PD + 0.004), 0, br * 0.9, kind, R(), 0, 0, zs); }
          } else if (what === 'rBoard') {
            // the back board: its rim, gilt, and its outer face (seen when the book stands)
            const q = R();
            if (q < 0.55) put(r1 * BW, -TH - BT, (r2 * 2 - 1) * BD, 4, 0.3 + 0.1 * R(), 0, R(), 0, -1, 0);
            else if (q < 0.8) put(BW, -TH - R() * BT, (r2 * 2 - 1) * BD, 0, 0.75 + 0.2 * R(), 0, R(), 1, 0, 0);
            else { const zs = R() < 0.5 ? -1 : 1; put(r1 * BW, -TH - R() * BT, zs * BD, 0, 0.7 + 0.2 * R(), 0, R(), 0, 0, zs); }
          } else if (what === 'lBoardIn') {
            // the front board's rim, gilt
            const zs = R() < 0.5 ? -1 : 1;
            if (R() < 0.5) put(-BW, -TH - R() * BT, (r2 * 2 - 1) * BD, 0, 0.75 + 0.2 * R(), 1, R(), -1, 0, 0);
            else put(-r1 * BW, -TH - R() * BT, zs * BD, 0, 0.7 + 0.2 * R(), 1, R(), 0, 0, zs);
          } else if (what === 'cover') {
            // the front board: its outer face (y = -TH - BT) is the cover once it is shut
            let u = 0.02 + r1 * (BW - 0.02), z = (r2 * 2 - 1) * BD;
            const cy = -TH - BT - 0.002;
            // a third of the cover's glyphs go to the gold tooling, so its fine lines read
            if (R() < 0.34) for (let tries = 0; tries < 50; tries++) {
              u = 0.02 + R() * (BW - 0.02); z = (R() * 2 - 1) * BD;
              if (emblem(u - BW / 2 - 0.02, z) >= 0 || frame(u, z) >= 0 || corner(u, z) >= 0) break;
            }
            const e = emblem(u - BW / 2 - 0.02, z), f = frame(u, z), c = corner(u, z);
            if (e >= 0) put(-u, cy - 0.004, z, 5, e, 1, 0.75 + 0.25 * R(), 0, -1, 0);
            else if (c >= 0) put(-u, cy - 0.003, z, 0, c * (0.9 + 0.1 * R()), 1, 0.6 + 0.3 * R(), 0, -1, 0, c > 0.9 ? 1 : 0);
            else if (f >= 0) put(-u, cy - 0.002, z, 0, f * (0.9 + 0.1 * R()), 1, 0.6 + 0.3 * R(), 0, -1, 0, 1);
            else {
              // leather: deep blue-violet with a grain, a soft sheen, darker towards the edges
              const edge = Math.min(BW - u, BD - Math.abs(z), u);
              const grain = 0.4 + 0.1 * Math.sin(u * 40 + Math.sin(z * 30) * 2) + 0.1 * R() + 0.14 * Math.exp(-((u - 0.55) ** 2 + (z + 0.3) ** 2) * 2) - 0.12 * Math.exp(-edge * 18);
              put(-u, cy, z, 4, grain, 1, R() * 0.9, 0, -1, 0);
            }
          } else if (what === 'spine') {
            // the spine: rounded leather with five raised gilt bands
            const a = Math.PI + r1 * Math.PI, rr = (TH + BT) * 0.62, z = (r2 * 2 - 1) * BD;
            const band = [-0.78, -0.4, 0, 0.4, 0.78].some((b) => Math.abs(z - b * BD) < 0.035);
            const ry = -(TH + BT) / 2, bump = band ? 0.012 : 0;
            put(Math.cos(a) * (rr + bump) * 0.7, ry + Math.sin(a) * (rr + bump), z, band ? 0 : 4, band ? 0.85 + 0.1 * R() : 0.3 + 0.1 * R(), 0, R(), Math.cos(a), Math.sin(a), 0, 2);
          }
        }
      }
      while (i < NBOOK) { const u = R() * PW; put(u, pageY(u), (R() * 2 - 1) * PD, 0, 0.3, 0, R(), 0, 1, 0); }
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferSubData(gl.ARRAY_BUFFER, base.book * ST * 4, A);
    }
    // ------------------------------------------------------------ grass, lanterns, dust
    {
      const A = new Float32Array((NMOUND + NLANT * NLP + NLANT + NDUST) * ST);
      let i = 0;
      const put = (x, y, z, cls, br, kind, ord, flg = 0) => { const o = i * ST; A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = flg * 256 + cls * 32 + Math.round(Math.max(0, Math.min(1, br)) * 31); A[o + 4] = R() * 100; A[o + 5] = kind; A[o + 6] = ord; i++; };
      for (let k = 0; k < NMOUND; k++) {
        const a = R() * TAU, r = Math.sqrt(R()), x = Math.cos(a) * r * 1.0, z = Math.sin(a) * r * 0.68;
        const blade = R() < 0.35 ? R() * 0.05 : 0;
        put(x, 0.004 + 0.05 * (1 - r * r) + blade, z, 2, 0.35 + 0.35 * R() + blade * 3 + (R() < 0.04 ? 0.4 : 0), 3, 0);
      }
      for (let L = 0; L < NLANT; L++) {
        for (let k = 0; k < NLP; k++) {
          // a paper lantern: a rounded drum of paper ribbed top to bottom, dark rims, a flame inside
          const q = R(), w = 0.08, hh = 0.11;
          if (q < 0.16) {   // the flame: a small bright teardrop low inside
            const u = R(), a = R() * TAU, rr = 0.022 * Math.sqrt(R()) * (1 - u * 0.7);
            put(Math.cos(a) * rr, -hh * 0.55 + u * 0.07, Math.sin(a) * rr, 5, 1, 4, L, 1);
          } else if (q < 0.26) {   // the rims, top and bottom
            const a = R() * TAU, top = R() < 0.5 ? 1 : -1;
            put(Math.cos(a) * w * 0.92, top * hh, Math.sin(a) * w * 0.92, 5, 0.18, 4, L);
          } else {
            const u = R() * 2 - 1, a = R() * TAU;
            const bulge = 1 + 0.22 * (1 - u * u);
            const rib = 0.82 + 0.18 * Math.abs(Math.cos(a * 4));
            const bright = (0.38 + 0.62 * Math.exp(-(u + 0.25) * (u + 0.25) * 2.2)) * rib * (0.85 + 0.15 * R());
            put(Math.cos(a) * w * bulge, u * hh, Math.sin(a) * w * bulge, 5, bright, 4, L);
          }
        }
      }
      for (let L = 0; L < NLANT; L++) put(0, 0, 0, 5, 1, 5, L);
      for (let k = 0; k < NDUST; k++) {
        const gold = R() < 0.25;
        put((R() * 2 - 1) * 6.5, R() * 7 - 2, -6 + R() * 8.5, gold ? 5 : 0, gold ? 0.25 + 0.3 * R() : 0.4 + 0.5 * R(), 6, 0);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, base.mound * ST * 4, A);
    }

    // ------------------------------------------------------------ the scene packs
    const scenes = [];   // { id, name, n, anim, off, ext }
    const jobs = [];     // decode + upload, a slice per frame
    let order = [];
    function readPack(ab) {
      const dv = new DataView(ab);
      if (dv.getUint32(0, true) !== 0x324b4247) throw new Error('not a scene pack');
      const jl = dv.getUint32(4, true);
      const head = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 8, jl)));
      let total = 0; for (const s of head.scenes) total += s.n;
      const o = 8 + jl;
      return { head, pos: new Uint32Array(ab, o, total), nrm: new Uint8Array(ab, o + total * 4, total), col: new Uint8Array(ab, o + total * 5, total) };
    }
    // the octahedral normals (16 x 16), decoded once
    const OCT = new Float32Array(256 * 3);
    for (let k = 0; k < 256; k++) {
      let x = (k & 15) / 15 * 2 - 1, y = (k >> 4) / 15 * 2 - 1, z = 1 - Math.abs(x) - Math.abs(y);
      if (z < 0) { const ox = x; x = (1 - Math.abs(y)) * Math.sign(ox || 1); y = (1 - Math.abs(ox)) * Math.sign(y || 1); }
      const l = Math.hypot(x, y, z) || 1; OCT[k * 3] = x / l; OCT[k * 3 + 1] = y / l; OCT[k * 3 + 2] = z / l;
    }
    function queuePack(pk, hi) {
      const B = pk.head.box;
      let from = 0;
      pk.head.scenes.forEach((s, k) => {
        if (k >= MAXS) return;
        let sc = scenes[k];
        if (!sc) sc = scenes[k] = { id: s.id, name: s.name, n: 0, anim: s.anim || null, off: base.scenes + k * SCAP, scale: 1.1, ext: s.ext || [1.35, 1.7, 0.95], samp: new Float32Array(SAMP * 3), ns: 0 };
        const take = Math.min(s.n, SCAP - sc.n, hi ? Infinity : (low ? 3500 : s.n));
        jobs.push({ sc, pk, B, from, count: take, done: 0 });
        from += s.n;
      });
      if (!hi) {
        // this visit's order: shuffled, and not opening on last visit's first
        order = scenes.map((_, k) => k);
        for (let k = order.length - 1; k > 0; k--) { const j = R() * (k + 1) | 0; [order[k], order[j]] = [order[j], order[k]]; }
        const fi = scenes.findIndex((s) => s.id === cfg.first);   // (?bookscene=ID, for tests)
        if (fi >= 0) { order.splice(order.indexOf(fi), 1); order.unshift(fi); }
        const li = fi >= 0 ? -1 : scenes.findIndex((s) => s.id === cfg.last);
        if (li >= 0 && order[0] === li && order.length > 1) { order.push(order.shift()); }
        post({ type: 'first', id: scenes[order[0]].id });
      }
    }
    const scratch = new Float32Array(1000 * ST);
    const SAMP = 320;   // (a random sample of each place's points, kept for the framing)
    function runJobs(budget) {
      const t0 = performance.now();
      while (jobs.length && performance.now() - t0 < budget) {
        const j = jobs[0], n = Math.min(1000, j.count - j.done), B = j.B;
        for (let k = 0; k < n; k++) {
          const src = j.from + j.done + k, v = j.pk.pos[src], c = j.pk.col[src], nb = j.pk.nrm[src] * 3, o = k * ST;
          const x = B[0] + (v & 1023) / 1023 * (B[3] - B[0]), y = B[1] + ((v >>> 10) & 1023) / 1023 * (B[4] - B[1]), z = B[2] + ((v >>> 20) & 1023) / 1023 * (B[5] - B[2]);
          const flg = (v >>> 30) & 3;
          scratch[o] = x; scratch[o + 1] = y; scratch[o + 2] = z; scratch[o + 3] = flg * 256 + c; scratch[o + 4] = R() * 100; scratch[o + 5] = 7;
          scratch[o + 6] = Math.min(0.999, y / 1.9 * 0.72 + R() * 0.26);
          scratch[o + 7] = OCT[nb]; scratch[o + 8] = OCT[nb + 1]; scratch[o + 9] = OCT[nb + 2];
          const sc = j.sc, r = sc.ns < SAMP ? sc.ns : (R() * (sc.ns + 1)) | 0;   // (reservoir sampling)
          if (r < SAMP) { sc.samp[r * 3] = x; sc.samp[r * 3 + 1] = y; sc.samp[r * 3 + 2] = z; }
          sc.ns++;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferSubData(gl.ARRAY_BUFFER, (j.sc.off + j.sc.n) * ST * 4, scratch.subarray(0, n * ST));
        j.sc.n += n; j.done += n;
        if (j.done >= j.count) jobs.shift();
      }
    }
    const packUrl = (k) => cfg.packs + cfg.world + '-' + k + '.bin';
    fetch(packUrl('lo')).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then((ab) => {
      queuePack(readPack(ab), false);
      if (!small) return fetch(packUrl('hi')).then((r) => (r.ok ? r.arrayBuffer() : null)).then((ab2) => { if (ab2) queuePack(readPack(ab2), true); });
    }).catch((e) => { post({ type: 'log', msg: 'scene pack: ' + e }); });

    // ------------------------------------------------------------ the atlas
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.useProgram(prog);
    gl.uniform1i(U.uA, 0); gl.uniform2f(U.uGrid, cfg.grid[0], cfg.grid[1]); gl.uniform1f(U.uNG, cfg.ng);
    gl.uniform1f(U.uStill, still ? 1 : 0); gl.uniform1f(U.uBookSize, small ? 1.4 : 1.2);
    gl.uniform1f(U.uFore, NLANT - NFORE);
    const palF = new Float32Array(48); PAL.forEach((c, k) => palF.set(c, k * 3));
    gl.uniform3fv(U.uPal, palF);

    // ------------------------------------------------------------ bloom
    // the frame goes to a texture (with depth) over black; its alpha says where a glyph covers the backdrop
    let bloomOn = !low && !cfg.noBloom;
    const fx = {};
    if (bloomOn) {
      try {
        fx.down = mkProg(QVS, DOWN); fx.blur = mkProg(QVS, BLUR); fx.comp = mkProg(QVS, COMP);
        fx.u = {};
        for (const [p, names] of [[fx.down, ['uS', 'uTx', 'uMask']], [fx.blur, ['uS', 'uD']], [fx.comp, ['uS', 'uB1', 'uB2', 'uK']]]) for (const nm of names) fx.u[nm + (p === fx.down ? 'd' : p === fx.blur ? 'b' : 'c')] = gl.getUniformLocation(p, nm);
        fx.lV = [gl.getAttribLocation(fx.down, 'aV'), gl.getAttribLocation(fx.blur, 'aV'), gl.getAttribLocation(fx.comp, 'aV')];
        const mkTex = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
        fx.t = [mkTex(), mkTex(), mkTex(), mkTex(), mkTex()];   // the frame, quarter a/b, eighth a/b
        fx.f = fx.t.map(() => gl.createFramebuffer());
        fx.depth = gl.createRenderbuffer();
      } catch (e) { bloomOn = false; post({ type: 'log', msg: 'no bloom: ' + e }); }
    }
    function sizeBloom() {
      if (!bloomOn) return;
      const w = canvas.width, h = canvas.height;
      fx.sz = [[w, h], [Math.max(1, w >> 2), Math.max(1, h >> 2)], [Math.max(1, w >> 2), Math.max(1, h >> 2)], [Math.max(1, w >> 3), Math.max(1, h >> 3)], [Math.max(1, w >> 3), Math.max(1, h >> 3)]];
      fx.t.forEach((t, k) => {
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, fx.sz[k][0], fx.sz[k][1], 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fx.f[k]);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        if (k === 0) {
          gl.bindRenderbuffer(gl.RENDERBUFFER, fx.depth);
          gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fx.depth);
        }
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { bloomOn = false; post({ type: 'log', msg: 'no bloom: framebuffer incomplete' }); }
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    function fsq(progIdx) {
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      const l = fx.lV[progIdx]; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function runBloom(k) {
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(false);
      gl.disableVertexAttribArray(lQ); gl.disableVertexAttribArray(lN);
      gl.activeTexture(gl.TEXTURE0);
      // down to a quarter, keeping only what glows
      gl.useProgram(fx.down); gl.uniform1i(fx.u.uSd, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fx.f[1]); gl.viewport(0, 0, fx.sz[1][0], fx.sz[1][1]);
      gl.bindTexture(gl.TEXTURE_2D, fx.t[0]); gl.uniform2f(fx.u.uTxd, 1 / fx.sz[0][0], 1 / fx.sz[0][1]); gl.uniform1f(fx.u.uMaskd, 1); fsq(0);
      // blur it (across, then down)
      gl.useProgram(fx.blur); gl.uniform1i(fx.u.uSb, 0);
      const blur = (src, dst, lvl, dx, dy) => { gl.bindFramebuffer(gl.FRAMEBUFFER, fx.f[dst]); gl.viewport(0, 0, fx.sz[lvl][0], fx.sz[lvl][1]); gl.bindTexture(gl.TEXTURE_2D, fx.t[src]); gl.uniform2f(fx.u.uDb, dx / fx.sz[lvl][0], dy / fx.sz[lvl][1]); fsq(1); };
      blur(1, 2, 1, 1, 0); blur(2, 1, 1, 0, 1);
      // an eighth, from the blurred quarter, blurred: the wide halo
      gl.useProgram(fx.down);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fx.f[3]); gl.viewport(0, 0, fx.sz[3][0], fx.sz[3][1]);
      gl.bindTexture(gl.TEXTURE_2D, fx.t[1]); gl.uniform2f(fx.u.uTxd, 0.5 / fx.sz[1][0], 0.5 / fx.sz[1][1]); gl.uniform1f(fx.u.uMaskd, 0); fsq(0);
      gl.useProgram(fx.blur);
      blur(3, 4, 3, 1.3, 0); blur(4, 3, 3, 0, 1.3);
      // back onto the canvas: the frame plus both glows
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
      backdrop();
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(fx.comp); gl.uniform1i(fx.u.uSc, 0); gl.uniform1i(fx.u.uB1c, 1); gl.uniform1i(fx.u.uB2c, 2); gl.uniform1f(fx.u.uKc, k);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, fx.t[1]);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, fx.t[3]);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fx.t[0]);
      fsq(2);
      gl.disable(gl.BLEND);
      for (const l of fx.lV) gl.disableVertexAttribArray(l);
    }

    // ------------------------------------------------------------ view
    let W = cfg.w, H = cfg.h, dpr = cfg.dpr, drawnKey = -2;
    const VP = new Float32Array(16), V = new Float32Array(16), P = new Float32Array(16);
    let fovY = 0.7, pxScale = 1, aspect = 1, lineY = 40;
    // (res: the share of full resolution drawn; the slow tiers draw fewer pixels, see the frame)
    let res = 1;
    function resize(w, h, d) {
      W = w; H = h; dpr = d;
      canvas.width = Math.round(W * dpr * res); canvas.height = Math.round(H * dpr * res);
      gl.viewport(0, 0, canvas.width, canvas.height);
      aspect = W / H;
      fovY = aspect < 1 ? 0.9 : 0.68;
      // the glyph's world size: tiny, for a fine grain (a little bigger on phones, which draw fewer)
      const glyph = small ? 0.034 : 0.03;
      pxScale = glyph * canvas.height / 2 / Math.tan(fovY / 2);
      lineY = (cfg.lineFromBottom || 64) * dpr * res;
      drawnKey = -1;
      sizeBloom();
    }
    function perspective(out, fy, a, n, f) {
      const t = 1 / Math.tan(fy / 2);
      out.fill(0); out[0] = t / a; out[5] = t; out[10] = (f + n) / (n - f); out[11] = -1; out[14] = 2 * f * n / (n - f);
    }
    const eye = [0, 0, 0];
    function lookAt(out, ex, ey, ez, tx, ty, tz) {
      let zx = ex - tx, zy = ey - ty, zz = ez - tz; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
      let xx = zz, xy = 0, xz = -zx; l = Math.hypot(xx, xz) || 1; xx /= l; xz /= l;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
      out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
      out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
      out[12] = -(xx * ex + xy * ey + xz * ez); out[13] = -(yx * ex + yy * ey + yz * ez); out[14] = -(zx * ex + zy * ey + zz * ez); out[15] = 1;
    }
    function mul(out, a, b) {
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    resize(W, H, dpr);

    // ------------------------------------------------------------ the story
    // intro (own clock): the cloud condenses into the shut book, holds, then the book lies back and opens
    const T_COND = 3.0, T_HOLD = 1.0, T_OPEN = 2.4;
    const T_IN = 3.0, T_SHOW = 5.4, T_OUT = 2.0, T_TURN = 1.6;
    let clock = cfg.at || 0, pval = 0, progShown = 0, lantShown = 2, msgSince = 0;
    // the exit runs on its own clock, which moves only while the page answers (a heartbeat each 100 ms):
    // the page fades #loader on the world's frames (js/reveal.js), so if it stalls the two wait together
    let done = false, exitMs = 0, lastHb = 0, exitK = 0;
    let cur = -1, curAt = 0, prev = -1, prevAt = 0, turnAt = -10, idx = 0, pageDim = 0;
    let ptrX = 0, ptrY = 0, ptrSX = 0, ptrSY = 0;
    const S = { open: 0, stand: 1, swarm: 0, mound: 0 };
    const ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
    function nextScene() {
      if (!order.length) return;
      const k = order[idx % order.length];
      if (!scenes[k] || scenes[k].n < 500) return;
      prev = cur; prevAt = clock;
      cur = k; curAt = clock + (prev >= 0 ? T_OUT * 0.55 : 0);
      if (prev >= 0) turnAt = clock + T_OUT * 0.35;
      idx++;
      post({ type: 'scene', name: scenes[k].name });
    }

    // ------------------------------------------------------------ messages from the page
    let alive = true;
    function msg(d) {
      if (d.type === 'p') { if (d.p > pval) { pval = d.p; msgSince = clock; } }
      else if (d.type === 'size') resize(d.w, d.h, d.dpr);
      else if (d.type === 'ptr') { ptrX = d.x; ptrY = d.y; }
      else if (d.type === 'done') { if (!done) { done = true; lastHb = performance.now(); pval = 1; } }
      else if (d.type === 'hb') lastHb = performance.now();
      else if (d.type === 'stop') { alive = false; }
    }

    // ------------------------------------------------------------ the frame
    let lastDraw = 0;
    const stats = { frames: 0, maxGap: 0, over50: 0, over33: 0, sum: 0, long: [] };
    let lastStat = performance.now(), step30 = small, lateRun = 0;
    // when frames run slow (the page is busy on the same GPU) the loader does less, rather than stutter:
    // tier 1 steps down to a steady 20 fps, tier 2 also draws each place with one copy fewer and fewer pixels, tier 3 fewer still
    let tier = cfg.tier != null ? cfg.tier : 0, winSum = 0, winN = 0, tierAt = 0;   // (?booktier=N pins it, for tests)
    // tiers 2 and 3 draw at 80% and 62% of the resolution: the canvas is scaled up by the page, a
    // little softer, the same picture; on a GPU shared with a busy page, fewer pixels leave it more room
    function setRes() { const r = [1, 1, 0.8, 0.62][tier] || 1; if (r !== res) { res = r; resize(W, H, dpr); } }
    setRes();
    function sceneUniforms(sc, inK, outK) {
      gl.uniform1f(U.uIn, inK); gl.uniform1f(U.uOut, outK); gl.uniform1f(U.uScale, sc.scale);
      const a = sc.anim;
      if (a && a.type === 'spin') { gl.uniform4f(U.uAnim, 1, a.c[0], a.c[1], a.c[2]); const l = Math.hypot(a.axis[0], a.axis[1], a.axis[2]) || 1; gl.uniform3f(U.uAxis, a.axis[0] / l, a.axis[1] / l, a.axis[2] / l); }
      else gl.uniform4f(U.uAnim, 0, 0, 0, 0);
    }
    const animPal = new Float32Array(6);
    const palLoc14 = gl.getUniformLocation(prog, 'uPal[14]');
    function frame(now) {
      if (!alive) { const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); return; }
      raf(frame);
      if ((tier > 0 && now - lastDraw < 47) || (step30 && now - lastDraw < 30)) return;   // phones: a steady 30 fps
      if (lastDraw) {
        const g = now - lastDraw;
        stats.frames++; stats.sum += g; if (g > stats.maxGap) stats.maxGap = g; if (g > 50) stats.over50++; if (g > 34) stats.over33++;
        if (g > 100 && stats.long.length < 600) stats.long.push([Math.round(performance.timeOrigin + now - g), Math.round(g)]);   // (long gaps, for the tests)
        // a desktop that can't hold 60 drops to a steady 30
        if (!step30) { lateRun = g > 24 ? lateRun + 1 : Math.max(0, lateRun - 0.25); if (lateRun > 20) step30 = true; }
        winSum += Math.min(g, 400); winN++;
        if (winSum > 1500) { if (tier < 3 && cfg.tier == null && winSum / winN > [48, 60, 75][tier] && now - tierAt > 2000) { tier++; tierAt = now; setRes(); } winSum = 0; winN = 0; }
      }
      const rdt = lastDraw ? (now - lastDraw) / 1000 : 1 / 60;
      rdtMs = rdt * 1000;
      lastDraw = now;
      // the clock: real time, but a late frame moves it on by at most 1/15 s, so motion slows through a hitch instead of jumping
      const dt = Math.max(0, Math.min(rdt, 1 / 15)) * SPEED;
      clock += dt;
      if (now - lastStat > 1000) { lastStat = now; post({ type: 'stats', frames: stats.frames, maxGap: Math.round(stats.maxGap), over50: stats.over50, over33: stats.over33, fps: Math.round(1000 * stats.frames / Math.max(1, stats.sum)), mode: tier > 0 ? 20 : step30 ? 30 : 60, tier, glyphs: drawnGlyphs, long: stats.long, clock: +clock.toFixed(2), scene: cur, exitK, bloom: bloomOn }); }
      if (jobs.length) runJobs(small ? 2.5 : 3.5);
      update(dt);
      if (still) { const key = Math.round(progShown * 16) + W * 7 + H + (cur >= 0 ? 1000 : 0) + (done ? 5000 : 0); if (key === drawnKey) return; drawnKey = key; }
      draw();
      post({ type: 'f', n: stats.frames });
    }
    // the camera follows its marks on critically damped springs: it never jumps, and never stops dead
    const cam = { d: 0, dv: 0, ty: 0, tyv: 0, el: 0, elv: 0, init: false };
    const damp = (k, target, time, dt) => {
      const o = 2 / time, x = o * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
      const ch = cam[k] - target, tmp = (cam[k + 'v'] + o * ch) * dt;
      cam[k + 'v'] = (cam[k + 'v'] - o * tmp) * e;
      cam[k] = target + (ch + tmp) * e;
    };
    // where to stand for a place: fitted to a sample of its own points as the camera sees them now (yaw and
    // elevation), so nothing is cropped: about three quarters of the frame's height on a wide screen; on a
    // narrow one about four fifths of its width, and a wide, low place is seen from higher, so it also fills more height
    function framing(sc, yaw, el) {
      const e = sc.ext, s = sc.scale, th = Math.tan(fovY / 2), port = aspect < 1;
      const hh = e[1] * s, ty = hh * (port ? 0.5 : 0.47);
      const kx = 1 / ((port ? 0.86 : 0.82) * th * aspect), ky = 1 / ((port ? 0.62 : 0.76) * th);
      const sa = Math.sin(yaw), ca = Math.cos(yaw), se = Math.sin(el), ce = Math.cos(el);
      const sp = sc.samp, n = Math.min(sc.ns, SAMP);
      let d = 2.2;
      if (!n) d = Math.max(d, hh / 2 * ky + e[2] * s * 0.7);
      for (let k = 0; k < n; k++) {
        const x = sp[k * 3] * s, y = sp[k * 3 + 1] * s - ty, z = sp[k * 3 + 2] * s;
        const xc = x * ca - z * sa, yc = -x * sa * se + y * ce - z * ca * se, w = x * sa * ce + y * se + z * ca * ce;
        const need = w + Math.max(Math.abs(xc) * kx, Math.abs(yc) * ky);
        if (need > d) d = need;
      }
      return [d, ty];
    }
    // how high to look from at a place: a little above it, and higher for a wide, low place on a narrow screen
    const placeEl = (sc) => (aspect < 1 ? 0.2 + 0.22 * Math.max(0, Math.min(1, (sc.ext[0] / sc.ext[1] - 0.6) / 0.6)) : 0.2);
    let rdtMs = 16, hold = !!cfg.hold;
    function update(dt) {
      const t = clock;
      // progress shown: eases up to the real one, and creeps a little while a step runs long
      const creep = Math.min(0.06, 0.06 * (1 - Math.exp(-(t - msgSince) / 10)));
      const target = done ? 1 : Math.min(0.995, pval + creep * (1 - pval));
      progShown += (Math.max(progShown, target) - progShown) * (1 - Math.exp(-dt * 2.5));
      if (still) progShown = done ? 1 : Math.floor(pval * 8) / 8;
      lantShown += ((3 + progShown * (NLANT - NFORE - 3)) - lantShown) * (1 - Math.exp(-dt * 0.8));
      if (still) {
        S.swarm = 1; S.stand = 0; S.open = 1; S.mound = 1;
        if (cur < 0 && order.length && scenes[order[0]] && scenes[order[0]].n > 500 && !jobs.length) { cur = order[0]; post({ type: 'scene', name: scenes[cur].name }); }
        lantShown = (NLANT - NFORE) * (0.3 + 0.7 * progShown);
      } else {
        S.swarm = Math.min(1, t / T_COND);
        const to = (t - T_COND - T_HOLD) / T_OPEN;
        S.stand = 1 - ease(to);
        S.open = ease(to * 1.15 - 0.15);
        if (done && to < 1) { S.swarm = 1; }
        // the chain: the first place rises once the book lies open, then each holds a while
        if (to > 0.85) {
          if (cur < 0) nextScene();
          else if (!done && !hold && order.length > 1 && t - curAt > T_IN + T_SHOW && scenes[order[idx % order.length]] && scenes[order[idx % order.length]].n >= 500) nextScene();
        }
        S.mound = cur >= 0 ? Math.min(1, (t - curAt) / 2.2 + (idx > 1 ? 1 : 0)) : 0;
      }
      pageDim += ((cur >= 0 ? 1 : 0) - pageDim) * (1 - Math.exp(-dt * 0.8));
      if (still) pageDim = cur >= 0 ? 1 : 0;   // (a still frame is drawn once a place is up: no time to ease)
      // the camera: low and close on the shut book, back and higher once it opens, then on each place in turn
      const o = still ? 1 : ease((t - T_COND - T_HOLD) / T_OPEN);
      ptrSX += (ptrX - ptrSX) * (1 - Math.exp(-dt * 2)); ptrSY += (ptrY - ptrSY) * (1 - Math.exp(-dt * 2));
      // (a phone fits the open book's width, edge to edge; a wide screen its height)
      const fit = aspect < 1 ? 1.62 / (Math.tan(fovY / 2) * aspect) : 1.9 / Math.tan(fovY / 2) / Math.min(1.25, aspect * 0.75);
      const dOpen = Math.max(fit, aspect < 1 ? 5.6 : 5.0), dShut = dOpen * (aspect < 1 ? 0.72 : 0.82);
      const intro = still ? 1 : ease(t / (T_COND + 0.5));
      let dT = (dShut + (dOpen - dShut) * o) * (1.25 - 0.25 * intro);
      let tyT = 0.95 * (1 - o) + (aspect < 1 ? 1.25 : 0.72) * o;
      let elT = still ? 0.5 : 0.12 + 0.38 * o;
      const sc = cur >= 0 ? scenes[cur] : null;
      const camYaw = still ? 0.2 : (0.34 * (1 - o) + 0.24 * Math.sin(t * 0.055 + 0.6)) + ptrSX * 0.08;
      if (sc && (still || t - curAt > -T_OUT * 0.5)) { elT = placeEl(sc); const f = framing(sc, camYaw, elT); dT = f[0] * 1.03; tyT = f[1]; }   // (1.03: room for the breathing below)
      if (!cam.init || still) { cam.d = dT; cam.ty = tyT; cam.el = elT; cam.init = true; }
      const slow = sc ? 2.2 : 0.5;   // (it follows the intro closely, and glides between places)
      damp('d', dT, slow, dt); damp('ty', tyT, slow, dt); damp('el', elT, slow, dt);
      let d = cam.d * (1 + (still ? 0 : 0.03 * Math.sin(t * 0.09)));
      let camEl = cam.el + (still ? 0 : 0.04 * Math.sin(t * 0.07)) - ptrSY * 0.05;
      let ty = cam.ty;
      if (done) {
        if (performance.now() - lastHb < 350) exitMs += Math.min(100, rdtMs);
        exitK = still ? 1 : Math.max(0, Math.min(1, (exitMs - 250) / 1900));
        const e = ease(exitK);
        d *= 1 - 0.28 * e; ty += 0.25 * e; camEl -= 0.05 * e;
      }
      eye[0] = Math.sin(camYaw) * Math.cos(camEl) * d; eye[1] = ty + Math.sin(camEl) * d; eye[2] = Math.cos(camYaw) * Math.cos(camEl) * d;
      lookAt(V, eye[0], eye[1], eye[2], 0, ty, 0);
      perspective(P, fovY, aspect, 0.3, 60);
      mul(VP, P, V);
    }
    // the backdrop (with bloom on, drawn on the canvas under the frame, so the glow takes only the glyphs' own light)
    function backdrop() {
      gl.useProgram(bprog);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.disableVertexAttribArray(lQ); gl.disableVertexAttribArray(lN);
      gl.enableVertexAttribArray(lV); gl.vertexAttribPointer(lV, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(BU.uRes, canvas.width, canvas.height); gl.uniform1f(BU.uT, clock); gl.uniform1f(BU.uProg, progShown);
      gl.uniform1f(BU.uFade, 1 - 0.35 * ease(exitK)); gl.uniform1f(BU.uLineY, lineY); gl.uniform1f(BU.uCy, aspect < 1 ? 0.55 : 0.52); gl.uniform1f(BU.uK, res);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    let drawnGlyphs = 0;
    function draw() {
      const t = clock;
      const fb = bloomOn ? fx.f[0] : null;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!fb) backdrop();
      // the points
      gl.useProgram(prog); bindPoints();
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniformMatrix4fv(U.uVP, false, VP); gl.uniform3f(U.uEye, eye[0], eye[1], eye[2]);
      gl.uniform1f(U.uT, t); gl.uniform1f(U.uPx, pxScale);
      gl.uniform1f(U.uOpen, S.open); gl.uniform1f(U.uStand, S.stand); gl.uniform1f(U.uSwarm, S.swarm); gl.uniform1f(U.uMound, S.mound);
      gl.uniform1f(U.uTurn, still ? 0 : (t - turnAt) / T_TURN); gl.uniform1f(U.uExit, ease(exitK) * (still ? 0 : 1));
      gl.uniform1f(U.uLant, lantShown); gl.uniform1f(U.uLift, done && !still ? Math.pow(Math.max(0, exitK), 2) : 0);
      gl.uniform1f(U.uPageDim, pageDim);
      // which places are up: the one going and the one coming
      const live = [];
      if (cur >= 0 && scenes[cur]) {
        let inK = still ? 1 : Math.min(1, Math.max(0, (t - curAt) / T_IN));
        if (done && !still) inK = Math.min(1, inK + exitMs / 600);
        live.push([scenes[cur], inK, 0]);
      }
      if (!still && prev >= 0 && scenes[prev] && t - prevAt < T_OUT + 0.1) live.push([scenes[prev], 1, Math.min(1, (t - prevAt) / T_OUT)]);
      // copies of each place's glyphs: three on a desktop, four on a phone (it has fewer points), one fewer when frames run slow
      const dups = Math.max(1, (low ? 3 : small ? 4 : 3) - (tier > 1 ? 1 : 0));
      const spread = small ? 0.021 : 0.017;
      gl.uniform1f(U.uSceneSize, 1.0); gl.uniform1f(U.uMaxPx, 9 * dpr * res);
      let n = 0;
      // 3 depth splats (no colour), 0 the solid glyphs (depth-tested); 1 the lanterns and dust (added light)
      for (const pass of [3, 0, 1]) {
        if (pass === 3) { gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.colorMask(false, false, false, false); }
        else if (pass === 0) { gl.colorMask(true, true, true, true); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); }
        else { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); gl.depthMask(false); }   // (light added; the coverage in alpha kept)
        gl.uniform1f(U.uPass, pass);
        gl.uniform1f(U.uDup, 0); gl.uniform1f(U.uIn, 1); gl.uniform1f(U.uOut, 0); gl.uniform4f(U.uAnim, 0, 0, 0, 0);
        // (the book needs no splats: its faces know which way they face, and the pages are flat)
        if (pass === 0) { gl.drawArrays(gl.POINTS, base.book, NBOOK + NMOUND); n += NBOOK + NMOUND; }
        else if (pass === 1) { gl.drawArrays(gl.POINTS, base.lant, NLANT * NLP + NLANT + NDUST); n += NLANT * NLP + NLANT + NDUST; continue; }
        gl.uniform1f(U.uSpread, spread);
        for (const [sc, inK, outK] of live) {
          if (!sc.n) continue;
          sceneUniforms(sc, inK, outK);
          if (sc.anim && palLoc14) { const c = ANIM_COL[sc.anim.type]; if (c) { animPal.set(c[0], 0); animPal.set(c[1], 3); gl.uniform3fv(palLoc14, animPal); } }
          // (the place going, already thinning out, gets one copy)
          for (let k = 0; k < (pass === 3 || outK > 0 ? 1 : dups); k++) { gl.uniform1f(U.uDup, k); gl.drawArrays(gl.POINTS, sc.off, sc.n); n += sc.n; }
        }
        if (live.length) gl.uniform3fv(U.uPal, palF);
      }
      gl.colorMask(true, true, true, true);
      if (fb) runBloom(1 - 0.5 * ease(exitK));
      drawnGlyphs = n;
    }
    raf(frame);
    return { msg };
  }

  if (IN_WORKER) {
    let gb = null;
    self.onmessage = (e) => {
      const d = e.data;
      if (d.type === 'init') {
        try { gb = GlyphBook(d.canvas, d.atlas, d.cfg, (m) => self.postMessage(m)); self.postMessage({ type: 'ready' }); }
        catch (err) { self.postMessage({ type: 'fail', err: String(err && err.message || err) }); }
      } else if (gb) gb.msg(d);
    };
  } else self.GlyphBook = GlyphBook;
})();

// The glyph book: the loading screen's scene, drawn as tens of thousands of
// tiny glyphs (js/loader.js sets it up). A loose cloud of glowing glyphs
// condenses into a leather book with a rune-circle emblem; the book lies back
// and opens; then the world's own places rise out of its pages one after
// another (points baked off the real models, tools/glyph-book/bake.mjs),
// each dissolving into embers as a page turns and the next grows. Paper
// lanterns rise off the pages the whole time, more of them as the load goes
// on. When the world is ready everything lifts apart and fades into it.
//
// It runs in a Web Worker on an OffscreenCanvas wherever it can, so the page's
// own work (models parsed, textures uploaded, shaders compiled) never stops
// it; elsewhere the same code runs on the page (self.GlyphBook). All motion
// is worked out in the vertex shader from a handful of uniforms: a frame does
// no allocation and uploads nothing but those. The clock is its own and
// advances at most 1/20 s a frame, so a stall never makes it jump.
(function () {
  'use strict';
  const IN_WORKER = typeof window === 'undefined';
  const TAU = Math.PI * 2;
  const raf = (typeof requestAnimationFrame === 'function') ? (f) => requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16);

  const VS = `
precision highp float;
attribute vec3 aP; attribute vec4 aQ;
uniform mat4 uVP; uniform vec3 uEye;
uniform float uScale, uSceneSize, uBookSize, uT, uOpen, uStand, uSwarm, uTurn, uMound, uIn, uOut, uExit, uLant, uPass, uDup, uPx, uStill, uNG, uLift;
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
  float cls = floor(aQ.x / 32.0), br = mod(aQ.x, 32.0) / 31.0;
  vec3 p = aP;
  vec3 col = mix(uPal[int(cls) * 2], uPal[int(cls) * 2 + 1], pow(br, kind > 6.5 ? 1.25 : 1.5));
  float size = 1.0, emit = (cls > 4.5 && cls < 6.5) ? 1.0 : 0.0, fly = 0.0;
  float h1 = h(s, 127.1), h2 = h(s, 311.7), h3 = h(s, 74.7);
  if (kind < 2.5) {
    // the book: 0 the right half, 1 the cover and left pages (they swing on the spine), 2 the turning page
    // flat faces know which way they face (the cover down, the pages up), so the far side is never seen through the near one
    vec3 nf = aP.y < -0.15 ? vec3(0.0, -1.0, 0.0) : aP.y > -0.045 ? vec3(0.0, 1.0, 0.0) : vec3(0.0);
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
    if (kind < 1.5 && dot(nf, uEye - p) < 0.0) { hide(); return; }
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
  } else if (kind < 5.5) {
    // the paper lanterns: o is the lantern's number, aP its glyph's place on it
    if (o >= uLant + 1.0) { hide(); return; }
    float fade = clamp(uLant - o + 1.0, 0.0, 1.0);
    float per = 15.0 + 9.0 * h(o + 1.0, 17.3);
    float ph = fract(uT / per + h(o + 1.0, 91.1));
    if (uStill > 0.5) ph = 0.12 + 0.76 * h(o + 1.0, 33.3);
    vec2 base = (vec2(h(o + 1.0, 43.1), h(o + 1.0, 57.7)) - 0.5) * vec2(2.7, 1.7);
    float y = 0.05 + ph * (3.4 + 1.4 * h(o + 1.0, 21.9));
    vec2 out2 = normalize(base + 1e-3) * ph * (0.9 + 0.8 * h(o + 1.0, 64.2));
    vec3 c = vec3(base.x + out2.x + 0.18 * sin(uT * 0.31 + o * 2.1) * ph, y + uLift * (2.0 + o * 0.05), base.y + out2.y + 0.15 * cos(uT * 0.27 + o));
    float sway = 0.12 * sin(uT * 0.8 + o * 1.7);
    vec3 q = aP; q.xy = vec2(cos(sway) * q.x - sin(sway) * q.y, sin(sway) * q.x + cos(sway) * q.y);
    p = c + q * (0.85 + 0.3 * h(o + 1.0, 11.1));
    float flick = 0.85 + 0.15 * sin(uT * 7.0 + o * 3.0) * sin(uT * 4.3 + o);
    float a = smoothstep(0.0, 0.07, ph) * (1.0 - smoothstep(0.78, 1.0, ph)) * fade * (1.0 - uExit * 0.5);
    col *= a * flick;
    emit = 1.0;
    if (kind > 4.5) {
      // the lantern's halo: one big soft dot
      if (uPass < 1.5) { hide(); return; }
      vC = col * vec3(1.0, 0.62, 0.3) * 0.5; vG = -1.0;
      vec4 cp = uVP * vec4(p, 1.0);
      gl_Position = cp; gl_PointSize = uPx * 22.0 / cp.w; return;
    }
  } else if (kind < 6.5) {
    // dust: faint glyphs drifting in a deep box, for the parallax
    p.y = mod(p.y + uT * (0.02 + 0.04 * h1) + 2.0, 7.0) - 2.0;
    p.x += 0.25 * sin(uT * 0.05 + s * 30.0);
    col *= 1.0 - uExit;
  } else {
    // a scene: o is when its glyph is called, bottom first
    float am = uAnim.x;
    if (am > 0.5 && cls > 6.5) {
      if (am < 1.5) p = uAnim.yzw + rotAxis(p - uAnim.yzw, uAxis, uT * 0.7);
      else {   // petals: drift down from the blossom and round again
        float fall = mod(uT * (0.08 + 0.06 * h1) + h2 * 3.0, 1.0);
        p.y = mix(p.y, 0.0, fall);
        p.x += 0.35 * fall * sin(uT * 0.7 + s * 20.0) + 0.3 * fall;
        p.z += 0.2 * fall * cos(uT * 0.5 + s * 13.0);
        size *= 1.0 - 0.6 * fall;
      }
    }
    p *= uScale;
    if (uDup > 0.5) p += (vec3(h(s, 5.1), h(s, 8.3), h(s, 2.9)) - 0.5) * 0.024;
    size = uSceneSize;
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
        if (uPass < 0.5 && h(s, 55.3) < g * 0.9) { hide(); return; }
        float e = g * g;
        float a = h1 * 6.2832 + e * 2.0;
        p += vec3(cos(a) * 0.5, 0.7 + 0.9 * h2, sin(a) * 0.4) * e;
        col = mix(col, vec3(1.0, 0.75, 0.4), smoothstep(0.0, 0.4, g)) * (1.0 - g);
        size *= 1.0 - 0.7 * g;
        fly = g;
      }
    }
  }
  if (uExit > 0.0 && (kind < 3.5 || kind > 6.5)) {
    // the world is ready: everything lifts apart towards the viewer and fades
    float e = clamp(uExit * 1.5 - h2 * 0.5, 0.0, 1.0); e = e * e;
    if (e >= 0.98 || (uPass < 0.5 && h(s, 61.7) < e)) { hide(); return; }   // (thin out, never go dark)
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
    gl_Position = cz; gl_PointSize = uPx * size * 2.3 / cz.w; return;
  }
  vec4 cp = uVP * vec4(p, 1.0);
  float lum = max(col.r, max(col.g, col.b));
  if (uPass > 1.5) {
    // the glow under the glyphs: every lit glyph and a share of the bright ones
    float g = emit * step(h3, 0.45) + smoothstep(0.75, 1.0, lum) * step(h3, 0.12);
    if (g < 0.02 || lum < 0.02) { hide(); return; }
    vC = col * g * (emit > 0.5 ? 0.07 : 0.035); vG = -1.0;
    gl_Position = cp; gl_PointSize = uPx * size * (emit > 0.5 ? 5.0 : 3.5) / cp.w; return;
  }
  // a rare twinkle, and glyphs in flight flicker through the set
  if (fract(s * 913.0 + uT * 0.05) < 0.002) col = mix(col, vec3(1.0, 0.97, 0.88), 0.7);
  vC = min(col, vec3(1.0));
  vG = floor(h(s, 17.0) * uNG);
  if (fly > 0.02) vG = mod(vG + floor(uT * 10.0 + h1 * 9.0), uNG);
  gl_Position = cp;
  gl_PointSize = max(1.0, uPx * size / cp.w);
}`;
  const FS = `
precision mediump float;
uniform sampler2D uA; uniform vec2 uGrid; uniform float uPass;
varying vec3 vC; varying float vG;
void main() {
  if (vG < -1.5) { vec2 q = gl_PointCoord - 0.5; if (dot(q, q) > 0.25) discard; gl_FragColor = vec4(0.0); return; }
  if (vG < -0.5) {
    vec2 q = gl_PointCoord - 0.5; float r2 = dot(q, q) * 4.0;
    float g = exp(-r2 * 4.0) * (1.0 - r2);
    if (g < 0.003) discard;
    gl_FragColor = vec4(vC * g, 1.0); return;
  }
  vec2 cell = vec2(mod(vG, uGrid.x), floor(vG / uGrid.x));
  float a = texture2D(uA, (cell + gl_PointCoord) / uGrid).a;
  if (a < 0.25) discard;
  gl_FragColor = vec4(vC * min(1.0, a * 1.5), 1.0);
}`;
  // the backdrop: deep violet, a glow behind the book, a vignette, fine grain, and the progress line
  const BVS = `attribute vec2 aV; varying vec2 vU; void main() { vU = aV * 0.5 + 0.5; gl_Position = vec4(aV, 0.0, 1.0); }`;
  const BFS = `
precision mediump float;
uniform vec2 uRes; uniform float uT, uProg, uFade, uLineY, uCy;
varying vec2 vU;
float hs(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 px = vU * uRes; float m = min(uRes.x, uRes.y);
  vec2 q = (px - vec2(uRes.x * 0.5, uRes.y * uCy)) / m;
  float r = length(q * vec2(0.85, 0.7));
  vec3 c = vec3(0.018, 0.010, 0.032);
  c += vec3(0.30, 0.11, 0.55) * exp(-r * r * 4.0) * 0.55;
  c += vec3(0.16, 0.05, 0.26) * exp(-r * 2.2) * 0.3;
  c += vec3(0.16, 0.08, 0.03) * exp(-dot(q - vec2(0.0, -0.18), q - vec2(0.0, -0.18)) * 9.0) * 0.5;
  vec2 v = vU - 0.5;
  c *= 1.0 - 0.75 * smoothstep(0.25, 0.85, length(v * vec2(1.0, 1.15)));
  c += (hs(px + fract(uT) * 91.0) - 0.5) * 0.012;
  // the progress line: a hairline of gold that fills, its head glowing
  float w = min(uRes.x * 0.42, 340.0 * uRes.y / max(uRes.y, 1.0) * (uRes.x > uRes.y ? 1.0 : 0.8));
  float x = px.x - (uRes.x - w) * 0.5, dy = abs(px.y - uLineY);
  if (x > -40.0 && x < w + 40.0) {
    float in1 = step(0.0, x) * step(x, w);
    float lit = step(x, w * uProg);
    float line = in1 * smoothstep(1.4, 0.3, dy);
    c += line * mix(vec3(0.12, 0.07, 0.18), vec3(1.0, 0.78, 0.42), lit);
    vec2 hd = vec2(x - w * uProg, dy);
    c += vec3(1.0, 0.7, 0.35) * exp(-dot(hd, hd) / 60.0) * 0.6 * step(0.002, uProg);
  }
  gl_FragColor = vec4(c * uFade, 1.0);
}`;

  // [dark, bright] per class: 0 stone, 1 wood/leather, 2 foliage, 3 pale, 4 water, 5 lit, 6 rune, 7 the scene's moving part
  const PAL = [
    [0.13, 0.08, 0.26], [1.0, 0.8, 0.5],
    [0.16, 0.07, 0.16], [1.0, 0.62, 0.3],
    [0.05, 0.12, 0.12], [0.62, 0.86, 0.42],
    [0.22, 0.16, 0.3], [1.0, 0.94, 0.8],
    [0.06, 0.1, 0.3], [0.5, 0.82, 1.0],
    [0.85, 0.42, 0.14], [1.0, 0.86, 0.55],
    [0.1, 0.6, 0.55], [0.5, 1.0, 0.9],
    [0.3, 0.12, 0.2], [1.0, 0.72, 0.8],
  ];
  const ANIM_COL = { spin: [[0.16, 0.07, 0.16], [1.0, 0.66, 0.34]], petal: [[0.35, 0.12, 0.22], [1.0, 0.76, 0.82]] };

  function GlyphBook(canvas, atlas, cfg, post) {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: true, preserveDrawingBuffer: false, powerPreference: 'low-power', desynchronized: true });
    if (!gl) throw new Error('no webgl');
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const mkProg = (v, f) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; };
    const prog = mkProg(VS, FS), bprog = mkProg(BVS, BFS);
    const U = {}, BU = {};
    for (const n of ['uScale', 'uSceneSize', 'uBookSize', 'uVP', 'uEye', 'uT', 'uOpen', 'uStand', 'uSwarm', 'uTurn', 'uMound', 'uIn', 'uOut', 'uExit', 'uLant', 'uPass', 'uDup', 'uPx', 'uStill', 'uNG', 'uLift', 'uAnim', 'uAxis', 'uPal', 'uA', 'uGrid']) U[n] = gl.getUniformLocation(prog, n);
    for (const n of ['uRes', 'uT', 'uProg', 'uFade', 'uLineY', 'uCy']) BU[n] = gl.getUniformLocation(bprog, n);

    const SPEED = cfg.speed || 1;   // (?bookspeed=N, for tests)
    const still = !!cfg.still, small = !!cfg.small, low = small && !!cfg.lowEnd;   // (the low tier is for older phones only)
    const R = Math.random;
    // ------------------------------------------------------------ counts
    const NBOOK = small ? (low ? 10000 : 18000) : 26000;
    const NMOUND = small ? 2000 : 4500;
    const NLANT = small ? 10 : 18, NLP = small ? 70 : 120;
    const NDUST = small ? 900 : 2500;
    const SCAP = 9000;            // room per scene (lo + hi points)
    const MAXS = 10;
    const ST = 7;                 // floats per point: x y z, code, seed, kind, order
    const base = { book: 0, mound: NBOOK, lant: NBOOK + NMOUND, halo: NBOOK + NMOUND + NLANT * NLP, dust: NBOOK + NMOUND + NLANT * NLP + NLANT };
    base.scenes = base.dust + NDUST;
    const CAP = base.scenes + MAXS * SCAP;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, CAP * ST * 4, gl.STATIC_DRAW);
    const lP = gl.getAttribLocation(prog, 'aP'), lQ = gl.getAttribLocation(prog, 'aQ');
    const bindPoints = () => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(lP); gl.vertexAttribPointer(lP, 3, gl.FLOAT, false, ST * 4, 0); gl.enableVertexAttribArray(lQ); gl.vertexAttribPointer(lQ, 4, gl.FLOAT, false, ST * 4, 12); };
    const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const lV = gl.getAttribLocation(bprog, 'aV');

    // ------------------------------------------------------------ the book (book space: spine on x = 0, pages on y = 0)
    {
      const A = new Float32Array(NBOOK * ST);
      let i = 0;
      const put = (x, y, z, cls, br, kind, ord) => {
        if (i >= NBOOK) return; const o = i * ST;
        A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = cls * 32 + Math.round(Math.max(0, Math.min(1, br)) * 31); A[o + 4] = R() * 100; A[o + 5] = kind; A[o + 6] = ord; i++;
      };
      const PW = 1.55, PD = 1.05, BW = 1.62, BD = 1.1;
      const textAt = (x, z, side) => {   // lines of tiny text on a page, with margins
        const u = side * x;
        if (u < 0.12 || u > PW - 0.12 || Math.abs(z) > PD - 0.12) return 0.68;
        const row = Math.floor((z + PD) / 0.062), fz = (z + PD) / 0.062 - row;
        const word = Math.sin(u * 23 + row * 7.1) + Math.sin(u * 51 + row * 2.3) * 0.6;
        return fz > 0.35 && fz < 0.75 && word > -0.6 ? 0.3 : 0.72;
      };
      const emblem = (u, z) => {   // the rune circle on the cover: two rings, eight runes, a star; returns brightness or -1
        const r = Math.hypot(u, z), a = Math.atan2(z, u);
        if (Math.abs(r - 0.46) < 0.012 || Math.abs(r - 0.37) < 0.008) return 1;
        if (r > 0.38 && r < 0.45) {
          const k = Math.round(a / (TAU / 8)), da = a - k * TAU / 8, rr = r - 0.415;
          const t = da * 0.415;
          if ((Math.abs(t) < 0.006 && Math.abs(rr) < 0.03) || (Math.abs(t - rr * (k % 2 ? 0.8 : -0.8)) < 0.006 && Math.abs(rr) < 0.025)) return 0.95;
        }
        const st = Math.abs(Math.cos(a * 4)) ** 6 * 0.26 + 0.06;
        if (r < st) return 0.85 + 0.15 * (1 - r / 0.32);
        if (Math.abs(r - 0.2) < 0.006) return 0.9;
        return -1;
      };
      const frame = (u, z) => (Math.abs(u - BW + 0.08) < 0.008 || Math.abs(Math.abs(z) - BD + 0.08) < 0.008) && u > 0.06;
      const n = NBOOK;
      const shares = [['rPage', 0.22], ['rEdge', 0.08], ['rBoard', 0.04], ['cover', 0.28], ['lPage', 0.22], ['lEdge', 0.07], ['spine', 0.03], ['turn', 0.06]];
      for (const [what, sh2] of shares) {
        const k = Math.round(n * sh2);
        for (let j = 0; j < k; j++) {
          const r1 = R(), r2 = R();
          if (what === 'rPage' || what === 'lPage' || what === 'turn') {
            const side = what === 'lPage' ? -1 : 1, u = r1 * PW, z = (r2 * 2 - 1) * PD;
            const dip = -0.035 * Math.exp(-u * 9);
            const y = what === 'turn' ? 0.004 : dip;
            put(side * u, y, z, 0, textAt(side * u, z, side) * (0.9 + 0.2 * R()) * (0.75 + 0.25 * Math.min(1, u * 5)), what === 'lPage' ? 1 : what === 'turn' ? 2 : 0, R() * 0.7 + 0.3 * (1 - u / PW));
          } else if (what === 'rEdge' || what === 'lEdge') {
            const side = what === 'lEdge' ? -1 : 1, y = -0.12 + r1 * 0.12, kind = side > 0 ? 0 : 1, stripe = 0.55 + 0.35 * (Math.sin(y * 900) > 0);
            if (R() < 0.6) put(side * PW, y, (r2 * 2 - 1) * PD, 3, stripe * 0.8, kind, R());
            else put(side * r2 * PW, y, (R() < 0.5 ? -1 : 1) * PD, 3, stripe * 0.7, kind, R());
          } else if (what === 'rBoard') {
            const y = -0.16 + R() * 0.04;
            if (R() < 0.5) put(r1 * BW, -0.16, (r2 * 2 - 1) * BD, 4, 0.2, 0, R());
            else put(BW, y, (r2 * 2 - 1) * BD, 4, 0.35, 0, R());
          } else if (what === 'cover') {
            // the left board: its outer face (y = -0.16) is the cover once it is shut
            let u = 0.02 + r1 * (BW - 0.02), z = (r2 * 2 - 1) * BD;
            if (R() < 0.1) { put(-BW, -0.16 + R() * 0.04, z, 4, 0.3, 1, R()); continue; }
            // a quarter of the cover's glyphs go to the gold tooling, so its fine lines read
            if (R() < 0.28) for (let tries = 0; tries < 40; tries++) {
              u = 0.02 + R() * (BW - 0.02); z = (R() * 2 - 1) * BD;
              if (emblem(u - BW / 2 - 0.02, z) >= 0 || frame(u, z)) break;
            }
            const e = emblem(u - BW / 2 - 0.02, z);
            const corner = (u > BW - 0.2 && Math.abs(z) > BD - 0.2) && (Math.abs(u - (BW - 0.2)) < 0.01 || Math.abs(Math.abs(z) - (BD - 0.2)) < 0.01 || (u - (BW - 0.2)) + (Math.abs(z) - (BD - 0.2)) < 0.03);
            if (e >= 0) put(-u, -0.165, z, 5, e, 1, 0.75 + 0.25 * R());
            else if (frame(u, z) || corner) put(-u, -0.165, z, 0, 0.85 + 0.15 * R(), 1, 0.6 + 0.3 * R());
            else {
              // leather: deep blue-violet with a grain and a soft sheen across it
              const grain = 0.46 + 0.1 * Math.sin(u * 40 + Math.sin(z * 30) * 2) + 0.12 * R() + 0.12 * Math.exp(-((u - 0.5) ** 2 + (z + 0.3) ** 2) * 2);
              put(-u, -0.16, z, 4, grain, 1, R() * 0.9);
            }
          } else if (what === 'spine') {
            const a = Math.PI + r1 * Math.PI, rr = 0.1;
            put(Math.cos(a) * rr * 0.6, -0.06 + Math.sin(a) * rr, (r2 * 2 - 1) * BD, 1, 0.2 + 0.2 * (Math.abs(Math.sin(r2 * 18)) > 0.9), 0, R());
          }
        }
      }
      while (i < NBOOK) put((R() * 2 - 1) * PW, 0, (R() * 2 - 1) * PD, 3, 0.6, 0, R());
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferSubData(gl.ARRAY_BUFFER, base.book * ST * 4, A);
    }
    // ------------------------------------------------------------ grass, lanterns, dust
    {
      const A = new Float32Array((NMOUND + NLANT * NLP + NLANT + NDUST) * ST);
      let i = 0;
      const put = (x, y, z, cls, br, kind, ord, seed) => { const o = i * ST; A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = cls * 32 + Math.round(Math.max(0, Math.min(1, br)) * 31); A[o + 4] = seed === undefined ? R() * 100 : seed; A[o + 5] = kind; A[o + 6] = ord; i++; };
      for (let k = 0; k < NMOUND; k++) {
        const a = R() * TAU, r = Math.sqrt(R()), x = Math.cos(a) * r * 1.0, z = Math.sin(a) * r * 0.68;
        const blade = R() < 0.35 ? R() * 0.05 : 0;
        put(x, 0.004 + 0.06 * (1 - r * r) + blade, z, 2, 0.45 + 0.4 * R() + blade * 3 + (R() < 0.04 ? 0.4 : 0), 3, 0);
      }
      for (let L = 0; L < NLANT; L++) {
        for (let k = 0; k < NLP; k++) {
          // a paper lantern: a rounded box, glowing most at the middle and the open bottom
          const u = R() * 2 - 1, a = R() * TAU, w = 0.075, hh = 0.1;
          const sx = Math.cos(a), sz = Math.sin(a), m = Math.max(Math.abs(sx), Math.abs(sz));
          const bulge = 1 + 0.18 * (1 - u * u);
          const y = u * hh, bright = 0.45 + 0.55 * (1 - Math.abs(u)) * (0.8 + 0.2 * R());
          if (R() < 0.12) put((R() - 0.5) * w * 1.4, -hh, (R() - 0.5) * w * 1.4, 5, 1, 4, L);
          else put(sx / m * w * bulge, y, sz / m * w * bulge, 5, bright, 4, L);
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
    const scenes = [];   // { id, name, n, anim, off }
    const jobs = [];     // decode + upload, a slice per frame
    let order = [], packFailed = false;
    function readPack(ab) {
      const dv = new DataView(ab);
      if (dv.getUint32(0, true) !== 0x314b4247) throw new Error('not a scene pack');
      const jl = dv.getUint32(4, true);
      const head = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 8, jl)));
      let total = 0; for (const s of head.scenes) total += s.n;
      return { head, pos: new Uint32Array(ab, 8 + jl, total), col: new Uint8Array(ab, 8 + jl + total * 4, total) };
    }
    function queuePack(pk, hi) {
      const B = pk.head.box;
      let from = 0;
      pk.head.scenes.forEach((s, k) => {
        if (k >= MAXS) return;
        let sc = scenes[k];
        if (!sc) {
          // a narrow or low place is drawn bigger, up to what the page and the frame hold
          const e = s.ext || [1.35, 1.7, 0.95];
          sc = scenes[k] = { id: s.id, name: s.name, n: 0, anim: s.anim || null, off: base.scenes + k * SCAP, scale: Math.max(1, Math.min(1.35, 1.6 / e[0], 1.15 / e[2], 2.2 / e[1])) };
        }
        const take = Math.min(s.n, SCAP - sc.n, hi ? Infinity : (low ? 3000 : s.n));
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
    const scratch = new Float32Array(1500 * ST);
    function runJobs(budget) {
      const t0 = performance.now();
      while (jobs.length && performance.now() - t0 < budget) {
        const j = jobs[0], n = Math.min(1500, j.count - j.done), B = j.B;
        for (let k = 0; k < n; k++) {
          const src = j.from + j.done + k, v = j.pk.pos[src], c = j.pk.col[src], o = k * ST;
          const x = B[0] + (v & 1023) / 1023 * (B[3] - B[0]), y = B[1] + ((v >>> 10) & 1023) / 1023 * (B[4] - B[1]), z = B[2] + ((v >>> 20) & 1023) / 1023 * (B[5] - B[2]);
          scratch[o] = x; scratch[o + 1] = y; scratch[o + 2] = z; scratch[o + 3] = c; scratch[o + 4] = R() * 100; scratch[o + 5] = 7;
          scratch[o + 6] = Math.min(0.999, y / 1.9 * 0.72 + R() * 0.26);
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
    }).catch((e) => { packFailed = true; post({ type: 'log', msg: 'scene pack: ' + e }); });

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
    gl.uniform1f(U.uStill, still ? 1 : 0); gl.uniform1f(U.uSceneSize, small ? 1.3 : 1.1); gl.uniform1f(U.uBookSize, small ? 1.4 : 1.2);
    const palF = new Float32Array(48); PAL.forEach((c, k) => palF.set(c, k * 3));
    gl.uniform3fv(U.uPal, palF);

    // ------------------------------------------------------------ view
    let W = cfg.w, H = cfg.h, dpr = cfg.dpr, drawnKey = -2;
    const VP = new Float32Array(16), V = new Float32Array(16), P = new Float32Array(16);
    let fovY = 0.7, pxScale = 1, aspect = 1, lineY = 40;
    function resize(w, h, d) {
      W = w; H = h; dpr = d;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      aspect = W / H;
      fovY = aspect < 1 ? 0.9 : 0.68;
      // the glyph's world size: tiny, for a fine grain (a little bigger on phones, which draw fewer)
      const glyph = small ? 0.03 : 0.025;
      pxScale = glyph * canvas.height / 2 / Math.tan(fovY / 2);
      lineY = (cfg.lineFromBottom || 64) * dpr;
      drawnKey = -1;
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
    const T_IN = 2.8, T_SHOW = 5.2, T_OUT = 1.9, T_TURN = 1.5;
    let clock = 0, pval = 0, progShown = 0, lantShown = 2, msgSince = 0, lastP = 0;
    // the exit runs on its own clock, which moves only while the page answers (a heartbeat each 100 ms):
    // the page fades #loader on the world's frames (js/reveal.js), so if it stalls the two wait together
    let done = false, doneAt = 0, exitMs = 0, lastHb = 0, exitK = 0;
    let cur = -1, curAt = 0, prev = -1, prevAt = 0, turnAt = -10, idx = 0;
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
      else if (d.type === 'done') { if (!done) { done = true; doneAt = clock; lastHb = performance.now(); pval = 1; } }
      else if (d.type === 'hb') lastHb = performance.now();
      else if (d.type === 'stop') { alive = false; }
    }

    // ------------------------------------------------------------ the frame
    let last = performance.now(), lastDraw = 0;
    const stats = { frames: 0, maxGap: 0, over50: 0, over33: 0, start: performance.now(), sum: 0, long: [] };
    let lastStat = performance.now(), step30 = small, lateRun = 0;
    // when frames run slow (the page is busy on the same GPU) the loader does less, rather than stutter:
    // tier 1 draws each place once instead of twice, tier 2 also steps down to a steady 20 fps
    let tier = 0, winSum = 0, winN = 0, tierAt = 0;
    function drawRange(first, count) {
      if (count <= 0) return;
      gl.drawArrays(gl.POINTS, first, count);
    }
    function sceneUniforms(sc, inK, outK) {
      gl.uniform1f(U.uIn, inK); gl.uniform1f(U.uOut, outK); gl.uniform1f(U.uScale, sc.scale);
      const a = sc.anim;
      if (a && a.type === 'spin') { gl.uniform4f(U.uAnim, 1, a.c[0], a.c[1], a.c[2]); const l = Math.hypot(a.axis[0], a.axis[1], a.axis[2]) || 1; gl.uniform3f(U.uAxis, a.axis[0] / l, a.axis[1] / l, a.axis[2] / l); }
      else if (a && a.type === 'petal') gl.uniform4f(U.uAnim, 2, 0, 0, 0);
      else gl.uniform4f(U.uAnim, 0, 0, 0, 0);
    }
    const animPal = new Float32Array(6);
    const palLoc14 = gl.getUniformLocation(prog, 'uPal[14]');
    function frame(now) {
      if (!alive) { const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); return; }
      raf(frame);
      const gap = now - last;
      if ((tier > 1 && now - lastDraw < 47) || (step30 && now - lastDraw < 30)) return;   // phones: a steady 30 fps
      last = now;
      if (lastDraw) {
        const g = now - lastDraw;
        stats.frames++; stats.sum += g; if (g > stats.maxGap) stats.maxGap = g; if (g > 50) stats.over50++; if (g > 34) stats.over33++;
        if (g > 400 && stats.long.length < 300) stats.long.push([Math.round(performance.timeOrigin + now - g), Math.round(g)]);   // (long gaps, for the tests)
        // a desktop that can't hold 60 drops to a steady 30
        if (!step30) { lateRun = g > 24 ? lateRun + 1 : Math.max(0, lateRun - 0.25); if (lateRun > 20) step30 = true; }
        winSum += Math.min(g, 400); winN++;
        if (winSum > 1500) { if (tier < 2 && winSum / winN > (tier ? 60 : 48) && now - tierAt > 2000) { tier++; tierAt = now; } winSum = 0; winN = 0; }
      }
      const rdt = lastDraw ? (now - lastDraw) / 1000 : 1 / 60;
      rdtMs = rdt * 1000;
      lastDraw = now;
      const dt = Math.max(0, Math.min(rdt, 0.05)) * SPEED;
      clock += dt;
      if (now - lastStat > 1000) { lastStat = now; post({ type: 'stats', frames: stats.frames, maxGap: Math.round(stats.maxGap), over50: stats.over50, over33: stats.over33, fps: Math.round(1000 * stats.frames / Math.max(1, stats.sum)), mode: tier > 1 ? 20 : step30 ? 30 : 60, tier, glyphs: drawnGlyphs, long: stats.long, clock: +clock.toFixed(2), scene: cur, exitK }); }
      if (jobs.length) runJobs(small ? 3 : 4);
      update(dt);
      if (still) { const key = Math.round(progShown * 16) + W * 7 + H + (cur >= 0 ? 1000 : 0) + (done ? 5000 : 0); if (key === drawnKey) return; drawnKey = key; }
      draw();
    }
    let camD = 5, camYaw = 0, camEl = 0.4, tx = 0, ty = 0.8, rdtMs = 16;
    function update(dt) {
      const t = clock;
      // progress shown: eases up to the real one, and creeps a little while a step runs long
      const creep = Math.min(0.06, 0.06 * (1 - Math.exp(-(t - msgSince) / 10)));
      const target = done ? 1 : Math.min(0.995, pval + creep * (1 - pval));
      progShown += (Math.max(progShown, target) - progShown) * (1 - Math.exp(-dt * 2.5));
      if (still) progShown = done ? 1 : Math.floor(pval * 8) / 8;
      lantShown += ((2 + progShown * (NLANT - 2)) - lantShown) * (1 - Math.exp(-dt * 0.8));
      if (still) {
        S.swarm = 1; S.stand = 0; S.open = 1; S.mound = 1;
        if (cur < 0 && order.length && scenes[order[0]] && scenes[order[0]].n > 500 && !jobs.length) { cur = order[0]; post({ type: 'scene', name: scenes[cur].name }); }
        lantShown = NLANT * (0.3 + 0.7 * progShown);
      } else {
        S.swarm = Math.min(1, t / T_COND);
        const to = (t - T_COND - T_HOLD) / T_OPEN;
        S.stand = 1 - ease(to);
        S.open = ease(to * 1.15 - 0.15);
        if (done && to < 1) { S.swarm = 1; }
        // the chain: the first place rises once the book lies open, then each holds a while
        if (to > 0.85) {
          if (cur < 0) nextScene();
          else if (!done && order.length > 1 && t - curAt > T_IN + T_SHOW && scenes[order[idx % order.length]] && scenes[order[idx % order.length]].n >= 500) nextScene();
        }
        S.mound = cur >= 0 ? Math.min(1, (t - curAt) / 2.2 + (idx > 1 ? 1 : 0)) : 0;
      }
      // the camera: slow drift round the book; low and close on the shut book, higher once it opens
      const o = still ? 1 : ease((t - T_COND - T_HOLD) / T_OPEN);
      ptrSX += (ptrX - ptrSX) * (1 - Math.exp(-dt * 2)); ptrSY += (ptrY - ptrSY) * (1 - Math.exp(-dt * 2));
      // (a phone fits the open book's width, edge to edge; a wide screen its height)
      const fit = aspect < 1 ? 1.62 / (Math.tan(fovY / 2) * aspect) : 1.9 / Math.tan(fovY / 2) / Math.min(1.25, aspect * 0.75);
      const dOpen = Math.max(fit, aspect < 1 ? 5.6 : 5.0), dShut = dOpen * (aspect < 1 ? 0.72 : 0.82);
      const intro = still ? 1 : ease(t / (T_COND + 0.5));
      let d = (dShut + (dOpen - dShut) * o) * (1.25 - 0.25 * intro) * (1 + (still ? 0 : 0.025 * Math.sin(t * 0.09)));
      camYaw = still ? 0.2 : (0.34 * (1 - o) + 0.22 * Math.sin(t * 0.055 + 0.6)) + ptrSX * 0.08;
      camEl = (still ? 0.5 : 0.12 + 0.38 * o + 0.04 * Math.sin(t * 0.07)) - ptrSY * 0.05;
      tx = 0; ty = 0.95 * (1 - o) + (aspect < 1 ? 1.25 : 0.72) * o;
      if (done) {
        if (performance.now() - lastHb < 350) exitMs += Math.min(100, rdtMs);
        exitK = still ? 1 : Math.max(0, Math.min(1, (exitMs - 250) / 1900));
        const e = ease(exitK);
        d *= 1 - 0.28 * e; ty += 0.25 * e; camEl -= 0.05 * e;
      }
      eye[0] = tx + Math.sin(camYaw) * Math.cos(camEl) * d; eye[1] = ty + Math.sin(camEl) * d; eye[2] = Math.cos(camYaw) * Math.cos(camEl) * d;
      lookAt(V, eye[0], eye[1], eye[2], tx, ty, 0);
      perspective(P, fovY, aspect, 0.4, 60);
      mul(VP, P, V);
    }
    let drawnGlyphs = 0;
    const PASSES = still ? [0, 2, 1] : [3, 0, 2, 1];
    function draw() {
      const t = clock;
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      // the backdrop
      gl.useProgram(bprog);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.disableVertexAttribArray(lP); gl.disableVertexAttribArray(lQ);
      gl.enableVertexAttribArray(lV); gl.vertexAttribPointer(lV, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(BU.uRes, canvas.width, canvas.height); gl.uniform1f(BU.uT, t); gl.uniform1f(BU.uProg, progShown);
      gl.uniform1f(BU.uFade, 1 - 0.35 * ease(exitK)); gl.uniform1f(BU.uLineY, lineY); gl.uniform1f(BU.uCy, aspect < 1 ? 0.55 : 0.52);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disableVertexAttribArray(lV);
      // the points
      gl.useProgram(prog); bindPoints();
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniformMatrix4fv(U.uVP, false, VP); gl.uniform3f(U.uEye, eye[0], eye[1], eye[2]);
      gl.uniform1f(U.uT, t); gl.uniform1f(U.uPx, pxScale);
      gl.uniform1f(U.uOpen, S.open); gl.uniform1f(U.uStand, S.stand); gl.uniform1f(U.uSwarm, S.swarm); gl.uniform1f(U.uMound, S.mound);
      gl.uniform1f(U.uTurn, still ? 0 : (t - turnAt) / T_TURN); gl.uniform1f(U.uExit, ease(exitK) * (still ? 0 : 1));
      gl.uniform1f(U.uLant, lantShown); gl.uniform1f(U.uLift, done && !still ? Math.pow(Math.max(0, exitK), 2) : 0);
      // which places are up: the one going and the one coming
      const live = [];
      if (cur >= 0 && scenes[cur]) {
        let inK = still ? 1 : Math.min(1, Math.max(0, (t - curAt) / T_IN));
        if (done && !still) inK = Math.min(1, inK + exitMs / 600);
        live.push([scenes[cur], inK, 0]);
      }
      if (!still && prev >= 0 && scenes[prev] && t - prevAt < T_OUT + 0.1) live.push([scenes[prev], 1, Math.min(1, (t - prevAt) / T_OUT)]);
      const dups = low || tier > 0 ? 1 : 2;
      let n = 0;
      for (const pass of PASSES) {
        // 3 depth splats (no colour), 0 the solid glyphs (depth-tested), 2 their glow (added light); 1 the lanterns and dust
        if (pass === 3) { gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.colorMask(false, false, false, false); }
        else if (pass === 0) { gl.colorMask(true, true, true, true); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); }
        else { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); }
        gl.uniform1f(U.uPass, pass);
        gl.uniform1f(U.uDup, 0); gl.uniform1f(U.uIn, 1); gl.uniform1f(U.uOut, 0); gl.uniform4f(U.uAnim, 0, 0, 0, 0);
        if (pass !== 1) { drawRange(base.book, NBOOK + NMOUND); n += NBOOK + NMOUND; }
        if (pass === 1) { drawRange(base.lant, NLANT * NLP + NLANT + NDUST); n += NLANT * NLP + NDUST; }
        if (pass === 2) drawRange(base.halo, NLANT);
        if (pass === 1) continue;
        for (const [sc, inK, outK] of live) {
          sceneUniforms(sc, inK, outK);
          if (sc.anim && palLoc14) { const c = ANIM_COL[sc.anim.type]; if (c) { animPal.set(c[0], 0); animPal.set(c[1], 3); gl.uniform3fv(palLoc14, animPal); } }
          for (let k = 0; k < (pass === 2 || pass === 3 ? 1 : dups); k++) { gl.uniform1f(U.uDup, k); drawRange(sc.off, sc.n); n += sc.n; }
        }
        if (live.length) gl.uniform3fv(U.uPal, palF);
      }
      gl.colorMask(true, true, true, true);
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

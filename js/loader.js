// Loading screen: a little dithered night scene drawn on a low-resolution
// canvas (plain 2D, no three.js, so it runs before anything else has
// arrived). A moon, stars, parallax hills with a castle, falling petals and
// the pixie, who follows the pointer (or wanders when left alone) and leaves
// sparkles; tapping bursts petals. Loading progress lights the lanterns
// along the near hill, left to right. It stops by itself once #loader is
// gone. main.js reports progress through window.__loadP (0..1) and the
// current step through window.__loadMsg.
(() => {
  const root = document.getElementById('loader');
  if (!root) return;
  const cv = document.createElement('canvas');
  cv.id = 'loader-art'; cv.setAttribute('aria-hidden', 'true');
  root.prepend(cv);
  const g = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const PX = 4;                        // CSS px per dithered pixel
  let W = 0, H = 0, img = null;
  function size() {
    W = Math.max(80, Math.ceil(innerWidth / PX)); H = Math.max(60, Math.ceil(innerHeight / PX));
    cv.width = W; cv.height = H; img = g.createImageData(W, H);
  }
  size(); addEventListener('resize', size);

  // 4x4 Bayer thresholds
  const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
  const LV = 4;                        // levels per channel after dithering
  const q = (v, th) => Math.min(255, Math.floor(Math.max(0, v) * LV + th) / LV * 255);

  // pointer / pixie
  const pt = { x: 0.5, y: 0.45, seen: 0 };
  const fairy = { x: 0.3, y: 0.4, vx: 0, vy: 0 };
  root.addEventListener('pointermove', (e) => { pt.x = e.clientX / innerWidth; pt.y = e.clientY / innerHeight; pt.seen = 3; });
  const petals = [];
  for (let i = 0; i < 70; i++) petals.push({ x: Math.random(), y: Math.random(), s: 0.4 + Math.random(), w: Math.random() * 6 });
  const sparks = [];
  root.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const x = e.clientX / innerWidth, y = e.clientY / innerHeight;
    for (let i = 0; i < 40; i++) { const a = Math.random() * 6.28, v = 0.05 + Math.random() * 0.25; sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.1, life: 1, pink: true }); }
  });

  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const hill = (x, f, a, o, t) => o + a * (Math.sin(x * f + t) * 0.6 + Math.sin(x * f * 2.3 + 1.7 + t * 0.7) * 0.25 + Math.sin(x * f * 5.1 + 4.1) * 0.15);
  const msgEl = root.querySelector('.msg');
  let lastMsg = '', t0 = performance.now(), prev = t0, shown = 0;

  function frame(now) {
    if (!document.body.contains(root)) return;        // main.js removed the loader
    const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
    const t = (now - t0) / 1000;
    const P = Math.min(1, window.__loadP || 0);
    shown += (P - shown) * Math.min(1, dt * 4);
    if (msgEl && window.__loadMsg && window.__loadMsg !== lastMsg) { lastMsg = window.__loadMsg; msgEl.textContent = lastMsg; }

    // pixie: follow the pointer, or wander a lazy figure-eight
    pt.seen -= dt;
    const tx = pt.seen > 0 ? pt.x + 0.03 : 0.5 + 0.3 * Math.sin(t * 0.45), ty = pt.seen > 0 ? pt.y - 0.04 : 0.38 + 0.12 * Math.sin(t * 0.9);
    fairy.vx += ((tx - fairy.x) * 9 - fairy.vx * 4.5) * dt; fairy.vy += ((ty - fairy.y) * 9 - fairy.vy * 4.5) * dt;
    fairy.x += fairy.vx * dt; fairy.y += fairy.vy * dt;
    const fx = fairy.x, fy = fairy.y + Math.sin(t * 2.6) * 0.008;
    if (!still && Math.random() < 0.9) sparks.push({ x: fx + (Math.random() - 0.5) * 0.01, y: fy + (Math.random() - 0.5) * 0.01, vx: (Math.random() - 0.5) * 0.04 - fairy.vx * 0.1, vy: 0.03 + Math.random() * 0.05, life: 1 });
    for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 0.05 * dt; s.life -= dt * 0.8; }
    while (sparks.length && sparks[0].life <= 0) sparks.shift();
    if (sparks.length > 400) sparks.splice(0, sparks.length - 400);
    for (const p of petals) { p.y += dt * 0.035 * p.s; p.x += dt * (0.02 + 0.015 * Math.sin(t + p.w)); if (p.y > 1.02) { p.y = -0.02; p.x = Math.random() * 1.2 - 0.1; } if (p.x > 1.05) p.x -= 1.1; }

    const d = img.data, asp = W / H;
    const mx = 0.74, my = 0.24, mr = 0.075;
    const lanterns = 9;
    for (let y = 0; y < H; y++) {
      const v = y / H;
      for (let x = 0; x < W; x++) {
        const u = x / W, th = B[(y & 3) * 4 + (x & 3)];
        // sky (palette): indigo to haze, with a vermilion-amber afterglow at the horizon
        let r = 0.04 + 0.12 * v * v, gg = 0.05 + 0.1 * v, b = 0.09 + 0.14 * v;
        if (v > 0.4) { const k = Math.min(1, (v - 0.4) * 3.2); r += 0.52 * k; gg += 0.2 * k; b += 0.07 * k; }   // warm band at the horizon
        // stars
        const hs = hash(x, y);
        if (hs > 0.996 && v < 0.6) { const tw = 0.6 + 0.4 * Math.sin(t * 3 + hs * 900); r += tw; gg += tw; b += tw; }
        // moon with a soft glow and a couple of darker seas
        const dx = (u - mx) * asp, dy = v - my, dm = Math.hypot(dx, dy);
        if (dm < mr) {
          const sea = Math.hypot(dx + 0.02, dy - 0.015) < 0.025 || Math.hypot(dx - 0.025, dy + 0.02) < 0.017 ? 0.8 : 1;
          r = 1.0 * sea; gg = 0.93 * sea; b = 0.85 * sea;
        } else { const gl = 0.22 / (1 + ((dm - mr) * 22) ** 2); r += gl; gg += gl * 0.85; b += gl * 0.9; }
        // far range with a castle on it
        const h1 = hill(u, 5, 0.05, 0.63, 0);
        const cx = Math.abs(u - 0.28);
        const castle = (cx < 0.07 && v > h1 - 0.07) || (cx > 0.055 && cx < 0.07 && v > h1 - 0.1) || (cx < 0.012 && v > h1 - 0.13) ||
          (cx < 0.07 && v > h1 - 0.082 && v < h1 - 0.07 && Math.floor(u * 140) % 2 === 0);
        if (v > h1 || castle) {
          r = 0.1; gg = 0.05; b = 0.17;
          if (castle && Math.abs(u - 0.255) < 0.004 && Math.abs(v - (h1 - 0.04)) < 0.008) { r = 1; gg = 0.7; b = 0.3; }   // a lit window
        }
        // middle hills (slow parallax)
        const h2 = hill(u, 3.2, 0.06, 0.74, still ? 0 : t * 0.03);
        if (v > h2) { r = 0.05; gg = 0.09; b = 0.1; }
        // near hill with grass tips swaying, and the progress lanterns
        const h3 = hill(u, 2.1, 0.05, 0.86, 1.3) - 0.012 * Math.max(0, Math.sin(x * 1.7 + t * 2.2 + Math.sin(x * 0.3))) * (hash(x, 7) > 0.4 ? 1 : 0);
        if (v > h3) { const k = (v - h3) * 3; r = 0.03; gg = 0.07 - k * 0.04; b = 0.05; }
        for (let i = 0; i < lanterns; i++) {
          const lu = (i + 0.5) / lanterns, lit = shown * lanterns > i + 0.5;
          const lv = hill(lu, 2.1, 0.05, 0.86, 1.3) - 0.03;
          const ld = Math.hypot((u - lu) * asp, v - lv);
          if (Math.abs(u - lu) * asp < 0.003 && v > lv && v < lv + 0.03) { r = 0.25; gg = 0.2; b = 0.18; }       // post
          if (lit) { const gl = 0.5 / (1 + (ld * 60) ** 2); r += gl; gg += gl * 0.65; b += gl * 0.2; if (ld < 0.006) { r = 1.2; gg = 0.85; b = 0.4; } }
          else if (ld < 0.005) { r = 0.3; gg = 0.25; b = 0.3; }
        }
        // the pixie's glow
        const fd = Math.hypot((u - fx) * asp, v - fy);
        const fg = 0.9 / (1 + (fd * 45) ** 2);
        r += fg; gg += fg * 0.55; b += fg * 0.85;
        if (fd < 0.009) { r = 1.4; gg = 1.25; b = 1.3; }
        const i4 = (y * W + x) * 4;
        d[i4] = q(r, th); d[i4 + 1] = q(gg, th); d[i4 + 2] = q(b, th); d[i4 + 3] = 255;
      }
    }
    // wings: two flickering pink ovals either side of her
    const flap = 0.5 + 0.5 * Math.sin(t * 30);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 26; k++) {
        const a = (k / 26) * 6.28, wx = Math.round((fx * W) + side * (3 + 3 * Math.cos(a)) * (0.5 + 0.5 * flap)), wy = Math.round(fy * H - 2 + 2.2 * Math.sin(a));
        put(d, wx, wy, 255, 207, 90);   // palette gold
      }
    }
    for (const p of petals) put(d, Math.round(p.x * W), Math.round(p.y * H), 230, 171, 145, p.s > 1 ? 2 : 1);   // palette blossom
    for (const s of sparks) if (s.life > 0 && hash(s.x * 999, t * 10) < s.life + 0.2) put(d, Math.round(s.x * W), Math.round(s.y * H), s.pink ? 230 : 232, s.pink ? 171 : 220, s.pink ? 145 : 196);   // blossom / bone
    g.putImageData(img, 0, 0);
    if (!still) requestAnimationFrame(frame);
    else setTimeout(() => requestAnimationFrame(frame), 400);   // still scene, but keep the lanterns and message current
  }
  function put(d, x, y, r, gg, b, s = 1) {
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
      const xx = x + i, yy = y + j;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const k = (yy * W + xx) * 4; d[k] = r; d[k + 1] = gg; d[k + 2] = b;
    }
  }
  requestAnimationFrame(frame);
})();

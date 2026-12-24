// Loading screen, in the world's own glyph language: monospace characters on
// ink, in the palette's bone, teal and amber only. A waterfall pours teal
// glyphs down a dark cliff into a pool; a ronin in a straw kasa stands on a
// rock watching it, a stone lantern burns amber beside him, and a small amber
// mote (the pixie) follows the pointer, or wanders when left alone. Tapping
// throws a spray of sparks. Loading progress is a line of glyphs (# = -) under
// the message. Plain 2D canvas, no three.js, so it runs before anything else
// has arrived; it stops by itself once #loader is gone. main.js reports
// progress through window.__loadP (0..1) and the current step through
// window.__loadMsg.
(() => {
  const root = document.getElementById('loader');
  if (!root) return;
  const cv = document.createElement('canvas');
  cv.id = 'loader-art'; cv.setAttribute('aria-hidden', 'true');
  root.prepend(cv);
  const g = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // palette (css/style.css :root, js/palette.js)
  const INK = '#07080c', BONE = [232, 220, 196], TEAL = [58, 214, 184], AMBER = [255, 178, 74], ASH = [163, 154, 136];
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

  // the progress line, as text under the message (the old bar stays for main.js)
  const track = root.querySelector('.track');
  const line = document.createElement('div');
  line.className = 'gline'; line.setAttribute('aria-hidden', 'true');
  if (track) track.after(line);
  const N_LINE = 32;

  let W = 0, H = 0, CW = 10, CH = 16, cols = 0, rows = 0, dpr = 1;
  function size() {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    CW = W < 700 ? 8 : 10; CH = Math.round(CW * 1.6);
    cols = Math.ceil(W / CW); rows = Math.ceil(H / CH);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.font = `500 ${Math.round(CH * 0.82)}px "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
  }
  size(); addEventListener('resize', size);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(size).catch(() => {});

  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // pointer / pixie
  const pt = { x: 0.5, y: 0.45, seen: 0 };
  const mote = { x: 0.45, y: 0.4, vx: 0, vy: 0 };
  root.addEventListener('pointermove', (e) => { pt.x = e.clientX / innerWidth; pt.y = e.clientY / innerHeight; pt.seen = 3; });
  const sparks = [];
  root.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const x = e.clientX / innerWidth, y = e.clientY / innerHeight;
    for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, v = 0.05 + Math.random() * 0.22; sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.08, life: 1, ch: '*+.'[i % 3] }); }
  });

  // the scene, in screen fractions (u right, v down). The fall is right of
  // centre; the ronin stands left of it on a rock at the pool's edge.
  const FALL = { u: 0.64, w: 0.05, top: 0.1, foot: 0.64 };
  const POOL = 0.66;
  const RONIN = { u: 0.34, v: 0.66 };   // his feet
  const cliffTop = (u) => 0.1 + 0.05 * Math.sin(u * 7.1 + 0.6) + 0.035 * Math.sin(u * 17.3) + (u < 0.15 ? (0.15 - u) * 0.6 : 0);
  // the ronin's silhouette in his own units (height 1 = kasa top to feet)
  function ronin(dx, dy) {   // dx, dy in units of his height, 0,0 at the feet, dy up
    if (dy > 0.78 && dy < 0.98) {   // kasa: a wide shallow cone
      const half = 0.36 * (1 - (dy - 0.78) / 0.2);
      if (Math.abs(dx) < half) return dy < 0.81 ? 'rim' : 'kasa';
    }
    if (dy > 0.7 && dy <= 0.78 && Math.abs(dx) < 0.07) return 'body';                        // head under the hat
    if (dy > 0.38 && dy <= 0.7 && Math.abs(dx + (dy - 0.38) * 0.05) < 0.11 + (0.7 - dy) * 0.15) return dy > 0.46 && dy < 0.5 ? 'sash' : 'body';
    if (dy > 0 && dy <= 0.38 && Math.abs(dx) < 0.13 + dy * 0.05) return 'body';               // hakama
    if (dy > 0.45 && dy < 0.62 && dx > 0.12 && dx < 0.42 && Math.abs(dy - (0.5 + (dx - 0.12) * 0.35)) < 0.018) return 'blade';   // sheathed katana
    return null;
  }

  const msgEl = root.querySelector('.msg');
  let lastMsg = '', t0 = performance.now(), prev = t0, shown = 0, lastDraw = 0, lastLine = '';

  function frame(now) {
    if (!document.body.contains(root)) return;        // main.js removed the loader
    if (!still) requestAnimationFrame(frame); else setTimeout(() => requestAnimationFrame(frame), 400);
    if (!still && now - lastDraw < 32) return;         // about 30 fps is plenty for glyphs
    lastDraw = now;
    const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
    const t = still ? 0 : (now - t0) / 1000;
    const P = Math.min(1, window.__loadP || 0);
    shown += (P - shown) * Math.min(1, dt * 4 + (still ? 1 : 0));
    if (msgEl && window.__loadMsg && window.__loadMsg !== lastMsg) { lastMsg = window.__loadMsg; msgEl.textContent = lastMsg; }

    // progress line: # done, a leading =, - to go
    const k = Math.round(shown * N_LINE);
    const ln = '#'.repeat(k) + (k < N_LINE ? '=' : '') + '-'.repeat(Math.max(0, N_LINE - k - 1));
    if (ln !== lastLine) { lastLine = ln; line.innerHTML = `<b>${ln.slice(0, k)}</b>${ln.slice(k)}`; }

    // the mote: follows the pointer, or wanders a lazy figure-eight near him
    pt.seen -= dt;
    const tx = pt.seen > 0 ? pt.x + 0.02 : 0.44 + 0.14 * Math.sin(t * 0.45), ty = pt.seen > 0 ? pt.y - 0.03 : 0.46 + 0.07 * Math.sin(t * 0.9);
    mote.vx += ((tx - mote.x) * 9 - mote.vx * 4.5) * dt; mote.vy += ((ty - mote.y) * 9 - mote.vy * 4.5) * dt;
    mote.x += mote.vx * dt; mote.y += mote.vy * dt;
    if (!still && Math.random() < 0.35) sparks.push({ x: mote.x, y: mote.y, vx: (Math.random() - 0.5) * 0.03 - mote.vx * 0.1, vy: 0.03 + Math.random() * 0.04, life: 0.8, ch: '.' });
    for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 0.06 * dt; s.life -= dt * 0.9; }
    while (sparks.length && sparks[0].life <= 0) sparks.shift();
    if (sparks.length > 240) sparks.splice(0, sparks.length - 240);

    g.fillStyle = INK; g.fillRect(0, 0, W, H);
    const ar = W / H, rh = 0.24;   // the ronin is a quarter of the screen tall
    const lantern = { u: RONIN.u - 0.1 / ar * 1.6, v: POOL - 0.005 };
    for (let r = 0; r < rows; r++) {
      const v = (r + 0.5) / rows;
      for (let c = 0; c < cols; c++) {
        const u = (c + 0.5) / cols, h = hash(c, r);
        let ch = '', col = null, a = 0;
        const top = cliffTop(u);
        const fx = (u - FALL.u) / FALL.w;
        // sky: a few stars
        if (v < top) { if (h > 0.985) { ch = h > 0.996 ? '+' : '.'; col = BONE; a = 0.25 + 0.3 * Math.sin(t * 2 + h * 50) ** 2; } }
        // the fall: teal glyph streams running down, brightest in the middle
        else if (Math.abs(fx) < 1 && v < FALL.foot + 0.02) {
          const speed = 0.55 + 0.25 * hash(c, 7), q = Math.floor((v - t * speed) * rows * 0.5 + hash(c, 3) * 50);
          const hq = hash(c, q);
          ch = hq < 0.25 ? '|' : hq < 0.45 ? ':' : hq < 0.6 ? "'" : hq < 0.7 ? '!' : hq < 0.78 ? '.' : '';
          col = TEAL; a = (1 - fx * fx) * (0.55 + 0.45 * hash(q, c)) * smooth(top, top + 0.06, v);
          if (Math.abs(fx) > 0.82 && h > 0.5) { ch = '|'; col = BONE; a *= 0.6; }   // lit edges
        }
        // cliff face either side: dim rock with a lit outline
        else if (v < POOL) {
          const edge = Math.abs(v - top) * rows < 0.9;
          const side = Math.abs(fx) < 1.6;
          if (edge) { const s = cliffTop(u + 0.01) - cliffTop(u - 0.01); ch = s > 0.004 ? '\\' : s < -0.004 ? '/' : '_'; col = ASH; a = 0.5; }
          else if (side && h > 0.4) { ch = h > 0.8 ? '|' : ':'; col = TEAL; a = 0.18; }   // spray on the rock by the fall
          else if (h > 0.72) { ch = h > 0.93 ? ';' : h > 0.85 ? ':' : '.'; col = ASH; a = 0.13 + 0.1 * (1 - v); }
        }
        // the pool: foam where the fall lands, teal ripples, the fall's reflection
        else {
          const dv = v - POOL, foam = Math.abs(fx) < 1.6 && dv < 0.05;
          if (foam) { const hq = hash(c + Math.floor(t * 8), r); ch = hq < 0.3 ? 'o' : hq < 0.5 ? 'O' : hq < 0.7 ? '~' : hq < 0.8 ? '*' : ''; col = hq < 0.5 ? BONE : TEAL; a = 0.75 - dv * 8; }
          else {
            const wv = Math.sin(u * 40 + t * 1.3 + Math.sin(v * 30)) + Math.sin(u * 13 - t * 0.7 + v * 50);
            const refl = Math.abs(fx) < 1 ? 0.5 * Math.exp(-dv * 6) : 0;
            if (wv > 1.1 || h > 0.9 - refl) { ch = wv > 1.5 ? '~' : refl > 0.1 && h > 0.5 ? '|' : '-'; col = TEAL; a = 0.18 + 0.3 * Math.exp(-dv * 5) + refl * 0.6; }
          }
        }
        // the ronin on his rock, the lantern beside him
        const rx = (u - RONIN.u) * ar / rh, ry = (RONIN.v - v) / rh;
        const part = ry > -0.02 && ry < 1.0 && Math.abs(rx) < 0.5 ? ronin(rx, ry) : null;
        if (part) {
          if (part === 'rim') { ch = '='; col = BONE; a = 0.95; }
          else if (part === 'kasa') { ch = rx < -0.05 ? '/' : rx > 0.05 ? '\\' : '^'; col = BONE; a = 0.8; }
          else if (part === 'sash') { ch = '='; col = AMBER; a = 0.7; }
          else if (part === 'blade') { ch = '-'; col = BONE; a = 0.75; }
          else { ch = h > 0.55 ? '#' : h > 0.25 ? '%' : '&'; col = ASH; a = 0.42 + 0.25 * Math.max(0, -rx * 3); }   // lit from the lantern side
        } else if (ry <= 0 && ry > -0.07 && Math.abs(rx) < 0.42 - ry * 2) { ch = h > 0.5 ? '#' : '='; col = ASH; a = 0.3; }   // his rock
        // lantern: a stone post with an amber flame
        const lx = (u - lantern.u) * ar / rh, ly = (lantern.v - v) / rh;
        if (Math.abs(lx) < 0.05 && ly > 0 && ly < 0.26) { ch = ly > 0.18 && ly < 0.23 ? '*' : '|'; col = ly > 0.18 && ly < 0.23 ? AMBER : ASH; a = ly > 0.18 && ly < 0.23 ? 0.8 + 0.2 * Math.sin(t * 9 + c) : 0.45; }
        else if (!part && Math.abs(lx) < 0.08 && Math.abs(ly - 0.27) < 0.02) { ch = '^'; col = ASH; a = 0.45; }
        // amber light round the lantern and the mote
        const lg = Math.exp(-((lx) ** 2 + (ly - 0.2) ** 2) * 60) * 0.5;
        if (lg > 0.05 && !ch && h > 0.5) { ch = '.'; col = AMBER; a = lg; }
        if (ch && col && a > 0.02) { g.fillStyle = rgba(col, Math.min(1, a)); g.fillText(ch, c * CW + CW / 2, r * CH + CH / 2); }
      }
    }
    // sparks and the mote, drawn off-grid like the pixie in the world
    for (const s of sparks) if (s.life > 0) { g.fillStyle = rgba(AMBER, Math.min(1, s.life)); g.fillText(s.ch, s.x * W, s.y * H); }
    const mx = mote.x * W, my = mote.y * H + Math.sin(t * 2.6) * 3;
    const glow = g.createRadialGradient(mx, my, 0, mx, my, 16);
    glow.addColorStop(0, rgba(AMBER, 0.55)); glow.addColorStop(1, rgba(AMBER, 0));
    g.fillStyle = glow; g.fillRect(mx - 16, my - 16, 32, 32);
    g.fillStyle = rgba(BONE, 1); g.fillText('*', mx, my);
    const flap = Math.sin(t * 30) > 0;
    g.fillStyle = rgba(BONE, 0.7); g.fillText(flap ? '\\' : '(', mx - CW * 0.7, my - 2); g.fillText(flap ? '/' : ')', mx + CW * 0.7, my - 2);
  }
  requestAnimationFrame(frame);
})();

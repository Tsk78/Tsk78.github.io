// The classic loading screen (?loader=classic, or ?loader=N for scene N),
// loaded on demand by js/loader.js. Kept as it was before the glyph swarm.
//
// Loading screen, in the world's own glyph language: monospace characters on
// ink, in the palette's colours (bone, teal, vermilion, amber, gold, moss).
// Each visit picks one of several small scenes at random, never the one shown
// last time (remembered in localStorage); ?loader=N forces scene N:
//   0 the falls: a teal waterfall, the ronin on a rock, a stone lantern
//   1 the bridge: the ronin crossing an arched bridge over glyph water, koi below
//   2 the gate: a vermilion torii under the moon, maple leaves falling past it
//   3 the market: a lantern-lit stall in the rain, the ronin waiting beside it
//   4 the pond: a heron on one leg in the pool under a small waterfall
//   5 the stone: the sword in the stone at dusk, fireflies over the grass
// In every scene a small amber mote (the pixie) follows the pointer, or
// wanders when left alone, and tapping throws a spray of sparks. Loading
// progress is a line of glyphs (# = -) under the message. Plain 2D canvas, no
// three.js, so it runs before anything else has arrived; it stops by itself
// once #loader is gone. main.js reports progress through window.__loadP (0..1)
// and the current step through window.__loadMsg.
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
  const VERM = [224, 57, 28], GOLD = [255, 207, 90], MOSS = [79, 106, 58], MOON = [169, 182, 214], DUSK = [200, 100, 58], BLOSSOM = [230, 171, 145], HAZE = [42, 51, 66];
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

  // Runemere (#loader data-world="runemere") always shows its own scene: the
  // Mere at night, the Waystone Arch's runes and the keep on the ridge
  const RUNE = root.dataset.world === 'runemere';
  // which scene: ?loader=N, else random but not last visit's
  const SCENES = 6;
  let pick = -1;
  const forced = /[?&]loader=(\d+)/.exec(location.search);
  if (RUNE) pick = 6;
  else if (forced) pick = Math.min(SCENES - 1, +forced[1]);
  else {
    let last = -1;
    try { last = +(localStorage.getItem('loaderScene') ?? -1); } catch (e) { /* storage off */ }
    pick = Math.floor(Math.random() * (SCENES - (last >= 0 && last < SCENES ? 1 : 0)));
    if (last >= 0 && last < SCENES && pick >= last) pick++;
    try { localStorage.setItem('loaderScene', String(pick)); } catch (e) { /* storage off */ }
  }
  root.dataset.scene = String(pick);

  // the progress line, as text under the message (the old bar stays for main.js)
  const track = root.querySelector('.track');
  const line = document.createElement('div');
  line.className = 'gline'; line.setAttribute('aria-hidden', 'true');
  if (track) track.after(line);
  const N_LINE = 32;
  const FLAVOUR = [
    'the falls never stop for anyone',
    'the koi know the way across',
    'leaves fall past the gate',
    'the market stays open in the rain',
    'the heron is patient; so is the road',
    'fireflies keep watch over the stone',
    'the runes remember every name',
  ];
  const flav = document.createElement('p');
  flav.className = 'flavour'; flav.setAttribute('aria-hidden', 'true');
  flav.textContent = FLAVOUR[pick];
  line.after(flav);

  // the gate pass: each real step of the load writes itself down, and the pass
  // is stamped as the world opens. It only reports. #loader is a live region,
  // so .msg keeps saying the current step and the drawn list is hidden from it.
  const STEPS = RUNE ? ['Raising the hills', 'Raising the halls', 'Lighting the runes', 'Waking the ronin']
    : ['Painting the sky', 'Growing the grass', 'Waking the knight', 'Dressing the valley'];
  let read = 0, been = false;
  if (RUNE) { try { been = localStorage.getItem('rm-been') === '1'; localStorage.setItem('rm-been', '1'); } catch (e) { /* storage off */ } }
  else try { read = JSON.parse(localStorage.getItem('tsk78-visited') || '[]').length; been = read > 0 || localStorage.getItem('tsk78-intro-seen') === '1'; } catch (e) { /* storage off */ }
  const pass = document.createElement('div');
  pass.className = 'gate'; pass.setAttribute('aria-hidden', 'true');
  pass.innerHTML = `<p>${RUNE ? (been ? 'back across the arch' : 'a second valley, a new load') : been ? (read ? `welcome back, ${read} of 6 read` : 'welcome back') : 'first visit'}</p>${STEPS.map((s) => `<div><span>${s}</span><i></i></div>`).join('')}<pre class="stamp">.---.\n|   |\n|   |</pre>`;
  if (track) { track.before(pass); root.classList.add('has-gate'); }
  const rows4 = [...pass.querySelectorAll('div')];
  function writeStep(n) { rows4.forEach((r, i) => { r.className = i < n ? 'ok' : i === n ? 'now' : ''; r.lastChild.textContent = i < n ? 'done' : i === n ? '...' : ''; }); }

  new MutationObserver(() => { if (root.classList.contains('done')) writeStep(STEPS.length); }).observe(root, { attributes: true, attributeFilter: ['class'] });   // (before the next paint, however busy the page is)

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
  const fract = (x) => x - Math.floor(x);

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

  // per-frame state shared by the scenes
  let t = 0, ar = 1;
  const O = { ch: '', col: null, a: 0 };   // the cell being drawn
  const put = (ch, col, a) => { O.ch = ch; O.col = col; O.a = a; };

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
  // draw him if this cell is part of him; lit is the side the light comes from (-1 left, 1 right)
  function drawRonin(u, v, h, ru, rv, rh, lit, dim = 1) {
    const rx = (u - ru) * ar / rh, ry = (rv - v) / rh;
    if (ry < -0.02 || ry > 1.0 || Math.abs(rx) > 0.5) return false;
    const part = ronin(rx, ry);
    if (!part) return false;
    if (part === 'rim') put('=', BONE, 0.95 * dim);
    else if (part === 'kasa') put(rx < -0.05 ? '/' : rx > 0.05 ? '\\' : '^', BONE, 0.8 * dim);
    else if (part === 'sash') put('=', AMBER, 0.7 * dim);
    else if (part === 'blade') put('-', BONE, 0.75 * dim);
    else put(h > 0.55 ? '#' : h > 0.25 ? '%' : '&', ASH, (0.42 + 0.25 * Math.max(0, rx * lit * 3)) * dim);
    return true;
  }
  const stars = (h, a0 = 0.25) => { if (h > 0.985) put(h > 0.996 ? '+' : '.', BONE, a0 + 0.3 * Math.sin(t * 2 + h * 50) ** 2); };
  // a moon disc at (mu, mv), radius R in screen heights
  function moon(u, v, h, mu, mv, R) {
    const d = Math.hypot((u - mu) * ar, v - mv);
    if (d > R * 1.7) return false;
    if (d > R) { if (h > 0.9 - (1.7 - d / R) * 0.25) { put('.', MOON, 0.18 * (1.7 - d / R)); return true; } return false; }
    if (d > R * 0.88) { put('o', BONE, 0.7); return true; }
    const n = Math.sin((u * ar - mu * ar) * 31 / R * 0.1 + v * 17) + Math.sin(v * 43 / R * 0.1 + u * ar * 23);
    put(n > 1.1 ? '%' : h > 0.5 ? ':' : '.', n > 1.1 ? MOON : BONE, 0.35 + 0.2 * h);
    return true;
  }
  // animated off-grid particles: pure functions of time so reduced motion is a still frame
  function particle(i, sp, sx) {
    const y = fract(hash(i, 2) + t * sp * (0.6 + 0.8 * hash(i, 3)));
    const x = fract(hash(i, 1) + t * sx * hash(i, 4)) + 0.03 * Math.sin(t * 1.3 + i * 2.1);
    return [x, y];
  }

  // ---------------------------------------------------------------- 0 the falls
  const FALL = { u: 0.64, w: 0.05, top: 0.1, foot: 0.64 };
  const POOL = 0.66;
  const cliffTop = (u) => 0.1 + 0.05 * Math.sin(u * 7.1 + 0.6) + 0.035 * Math.sin(u * 17.3) + (u < 0.15 ? (0.15 - u) * 0.6 : 0);
  const falls = {
    home: [0.44, 0.46],
    cell(u, v, c, r, h) {
      const top = cliffTop(u), fx = (u - FALL.u) / FALL.w;
      if (v < top) stars(h);
      else if (Math.abs(fx) < 1 && v < FALL.foot + 0.02) {
        const speed = 0.55 + 0.25 * hash(c, 7), q = Math.floor((v - t * speed) * rows * 0.5 + hash(c, 3) * 50);
        const hq = hash(c, q);
        put(hq < 0.25 ? '|' : hq < 0.45 ? ':' : hq < 0.6 ? "'" : hq < 0.7 ? '!' : hq < 0.78 ? '.' : '', TEAL, (1 - fx * fx) * (0.55 + 0.45 * hash(q, c)) * smooth(top, top + 0.06, v));
        if (Math.abs(fx) > 0.82 && h > 0.5) put('|', BONE, O.a * 0.6);   // lit edges
      } else if (v < POOL) {
        const edge = Math.abs(v - top) * rows < 0.9;
        if (edge) { const s = cliffTop(u + 0.01) - cliffTop(u - 0.01); put(s > 0.004 ? '\\' : s < -0.004 ? '/' : '_', ASH, 0.5); }
        else if (Math.abs(fx) < 1.6 && h > 0.4) put(h > 0.8 ? '|' : ':', TEAL, 0.18);
        else if (h > 0.72) put(h > 0.93 ? ';' : h > 0.85 ? ':' : '.', ASH, 0.13 + 0.1 * (1 - v));
      } else {
        const dv = v - POOL;
        if (Math.abs(fx) < 1.6 && dv < 0.05) { const hq = hash(c + Math.floor(t * 8), r); put(hq < 0.3 ? 'o' : hq < 0.5 ? 'O' : hq < 0.7 ? '~' : hq < 0.8 ? '*' : '', hq < 0.5 ? BONE : TEAL, 0.75 - dv * 8); }
        else {
          const wv = Math.sin(u * 40 + t * 1.3 + Math.sin(v * 30)) + Math.sin(u * 13 - t * 0.7 + v * 50);
          const refl = Math.abs(fx) < 1 ? 0.5 * Math.exp(-dv * 6) : 0;
          if (wv > 1.1 || h > 0.9 - refl) put(wv > 1.5 ? '~' : refl > 0.1 && h > 0.5 ? '|' : '-', TEAL, 0.18 + 0.3 * Math.exp(-dv * 5) + refl * 0.6);
        }
      }
      const RU = 0.34, RV = 0.66, rh = 0.24;
      const onHim = drawRonin(u, v, h, RU, RV, rh, -1);
      if (!onHim) {
        const rx = (u - RU) * ar / rh, ry = (RV - v) / rh;
        if (ry <= 0 && ry > -0.07 && Math.abs(rx) < 0.42 - ry * 2) put(h > 0.5 ? '#' : '=', ASH, 0.3);   // his rock
      }
      // lantern: a stone post with an amber flame, and its glow
      const lu = RU - 0.1 / ar * 1.6, lv = POOL - 0.005;
      const lx = (u - lu) * ar / rh, ly = (lv - v) / rh, flame = ly > 0.18 && ly < 0.23;
      if (Math.abs(lx) < 0.05 && ly > 0 && ly < 0.26) put(flame ? '*' : '|', flame ? AMBER : ASH, flame ? 0.8 + 0.2 * Math.sin(t * 9 + c) : 0.45);
      else if (!onHim && Math.abs(lx) < 0.08 && Math.abs(ly - 0.27) < 0.02) put('^', ASH, 0.45);
      const lg = Math.exp(-(lx ** 2 + (ly - 0.2) ** 2) * 60) * 0.5;
      if (lg > 0.05 && !O.ch && h > 0.5) put('.', AMBER, lg);
    },
  };

  // --------------------------------------------------------------- 1 the bridge
  // a humped bridge over water flowing left to right, the ronin crossing, koi
  // below. Units: X, Y in screen heights scaled by S, 0,0 at mid-stream surface.
  const WATER = 0.6, BL = 1.45;   // the water line, the bridge's half span
  const deckY = (X) => 0.07 + 0.28 * Math.max(0, 1 - (X / BL) ** 2);
  const archY = (X) => 0.24 * Math.sqrt(Math.max(0, 1 - (X / 0.95) ** 2));
  const KOI = [[VERM, 0.12, 0.05, 1], [AMBER, 0.24, 0.035, -1], [BONE, 0.33, 0.042, 1], [VERM, 0.19, 0.028, -1]];
  const koiAt = [];
  let BS = 0.5;
  const bridge = {
    home: [0.62, 0.3],
    pre() {
      BS = Math.min(0.5, ar * 0.62);
      for (let i = 0; i < KOI.length; i++) {
        const [, kd, sp, dir] = KOI[i];
        const p = fract(hash(i, 9) + t * sp);
        koiAt[i] = [dir > 0 ? p * 1.4 - 0.2 : 1.2 - p * 1.4, WATER + (kd + 0.015 * Math.sin(t * 0.8 + i * 2)) * Math.max(1, 0.5 / BS), dir];
      }
    },
    cell(u, v, c, r, h) {
      const S = BS, X = (u - 0.5) * ar / S, Y = (WATER - v) / S, aX = Math.abs(X);
      const dY = deckY(X), cell = 1 / (rows * S);   // one row in these units
      if (v < WATER) {
        const hill = WATER - 0.07 - 0.04 * Math.sin(u * 5 + 1) - 0.025 * Math.sin(u * 13);
        if (!moon(u, v, h, 0.5 + 0.9 * S / ar, WATER - 0.82 * S, 0.14 * S)) {
          if (v < hill) stars(h);
          else if (Math.abs(v - hill) * rows < 0.9) put(h > 0.5 ? '^' : '_', ASH, 0.25);
          else if (h > 0.6) put(h > 0.85 ? '^' : '.', MOSS, 0.3);
        }
      } else {
        // the water: streams of glyphs drifting right, faster near the surface
        const dv = v - WATER, sp = 9 - dv * 10;
        const q = Math.floor(c * 0.34 - t * sp * (0.8 + 0.4 * hash(r, 4)));
        const hq = hash(r, q);
        if (hq > 0.62) put(hq > 0.92 ? '~' : hq > 0.75 ? '-' : '_', TEAL, 0.12 + 0.22 * hash(q, r) + 0.15 * Math.exp(-dv * 8));
        // the moon's reflection, broken by the flow
        if (Math.abs(X - 0.9) < 0.06 - dv * 0.06 && hash(c + Math.floor(t * 5), r) > 0.5) put('-', BONE, 0.32 * Math.exp(-dv * 3));
        // the bridge's reflection, upside down and rippled: deck line and arch
        const wob = 0.02 * Math.sin(r * 1.3 + t * 3);
        if (aX < BL && Math.abs(-Y - deckY(X + wob)) < cell * 0.8 && h > 0.35) put('-', VERM, 0.2);
        else if (aX < 0.95 && Math.abs(-Y - archY(X + wob)) < cell * 0.8 && h > 0.3) put('-', ASH, 0.22);
      }
      // koi under the surface
      const kl = 0.045 * Math.max(0.8, S / 0.5);
      for (let i = 0; i < KOI.length; i++) {
        const [ku, kv, dir] = koiAt[i];
        const kx = (u - ku) * ar / kl * dir, ky = (v - kv) / (kl * 0.3);
        if (kx * kx + ky * ky < 1) put(kx > 0.5 ? (dir > 0 ? '>' : '<') : h > 0.5 ? '@' : 'O', KOI[i][0], 0.7);
        else if (kx < -1 && kx > -1.5 && Math.abs(ky) < 0.7) put(dir > 0 ? '<' : '>', KOI[i][0], 0.5);   // tail
      }
      // the bridge: rail and posts, deck, the stone body with its arch open beneath
      if (aX < BL) {
        const rY = dY + 0.11;
        const od = (Y - dY) / cell, orl = (Y - rY) / cell;   // where the curve crosses this cell: low half '_', middle '-'
        if (od > -0.45 && od < 0.75) put(od > 0.25 ? '_' : '=', BONE, 0.7);
        else if (orl > -0.45 && orl < 0.75) put(orl > 0.25 ? '_' : '-', VERM, 0.9);
        else if (Y > dY && Y < rY && (c % 6 === 0 || aX > BL - 0.06)) put('|', VERM, 0.85);
        else if (Y < dY && Y > 0 && Y > archY(X)) put(Y > dY - cell * 1.5 ? '#' : h > 0.5 ? '%' : ':', ASH, Y > dY - cell * 1.5 ? 0.45 : 0.2);
        else if (aX < 0.95 && Math.abs(Y - archY(X)) < cell * 0.7) put(X < 0 ? '/' : '\\', ASH, 0.45);
      }
      // the ronin crossing, on the near side of the crown
      const RX = -0.38, ru = 0.5 + RX * S / ar;
      drawRonin(u, v, h, ru, WATER - deckY(RX) * S - 0.003, 0.4 * S, 1);
    },
  };

  // ----------------------------------------------------------------- 2 the gate
  const GROUND = 0.74;
  const leaves = [];
  const gate = {
    home: [0.36, 0.42],
    pre() {
      leaves.length = 0;
      for (let i = 0; i < 46; i++) {
        const [x, y] = particle(i, 0.05, 0.02);
        leaves.push([x, y * (GROUND + 0.06) - 0.03, i]);
      }
    },
    cell(u, v, c, r, h) {
      const S = Math.min(0.48, ar * 0.75);
      const x = (u - 0.5) * ar / S, y = (GROUND - v) / S, ax = Math.abs(x);
      if (v < GROUND) {
        if (!moon(u, v, h, 0.5 + 0.34 * S / ar, GROUND - 1.17 * S, 0.2 * S)) {
          const tree = GROUND - 0.06 - 0.03 * Math.sin(u * 23) - 0.02 * Math.sin(u * 61);
          if (v > tree) put(h > 0.6 ? '^' : h > 0.3 ? '*' : '', h > 0.8 ? VERM : MOSS, 0.28);   // far maples
          else stars(h);
        }
      } else {
        const hw = 0.16 + y * -1.4;          // the stone path widening towards us
        if (ax < hw && h > 0.35) put(h > 0.7 ? '=' : '_', ASH, 0.18 + 0.1 * -y);
        else if (h > 0.9) put(h > 0.96 ? '*' : ',', h > 0.95 ? VERM : BLOSSOM, 0.4);   // fallen leaves
        else if (h > 0.55) put(h > 0.75 ? '"' : ',', MOSS, 0.3 - y * 0.1);
      }
      // the torii
      const lean = ax - 0.3 + y * 0.03;
      const kas = 0.9 + 0.05 * (x / 0.54) ** 4;
      if (Math.abs(lean) < 0.04 && y > 0 && y < 0.86) put(lean < -0.01 ? '|' : '#', VERM, lean < -0.01 ? 0.6 : 0.8);   // pillars
      else if (Math.abs(ax - 0.3) < 0.065 && y > -0.01 && y < 0.04) put('=', ASH, 0.6);                               // their stone feet
      if (y > 0.65 && y < 0.71 && ax < 0.42) put('=', VERM, 0.85);                                                    // nuki
      else if (y >= 0.71 && y < 0.84 && ax < 0.03) put('|', VERM, 0.8);                                               // centre strut
      else if (y >= 0.84 && y < 0.88 && ax < 0.46) put('=', VERM, 0.85);                                              // shimaki
      else if (ax < 0.54 && y > kas - 0.01 && y < kas + 0.06) put(y > kas + 0.035 ? '=' : '#', y > kas + 0.035 ? BONE : VERM, y > kas + 0.035 ? 0.75 : 0.9);   // kasagi, moonlit on top
      // the ronin's small figure on the path, walking up to it
      drawRonin(u, v, h, 0.5 - 0.1 * S / ar, GROUND + 0.012, 0.3 * S, 1, 0.9);
    },
    post() {
      for (const [x, y, i] of leaves) {
        const spin = Math.floor(t * 3 + i) % 4, col = i % 3 === 0 ? BLOSSOM : i % 3 === 1 ? VERM : AMBER;
        g.fillStyle = rgba(col, 0.55 + 0.35 * hash(i, 6));
        g.fillText('*+x*'[spin], x * W, y * H);
      }
    },
  };

  // --------------------------------------------------------------- 3 the market
  const STREET = 0.78;
  const LANTERNS = [-0.38, 0.38];
  const market = {
    home: [0.5, 0.32],
    cell(u, v, c, r, h) {
      const S = Math.min(0.5, ar * 0.55);
      const x = (u - 0.5) * ar / S, y = (STREET - v) / S, ax = Math.abs(x);
      // lantern light: distance to the nearest lantern (lantern centres at y 0.36)
      let lg = 0;
      for (const lx of LANTERNS) lg = Math.max(lg, Math.exp(-((x - lx) ** 2 + (y - 0.36) ** 2) * 9));
      const flick = 0.9 + 0.1 * Math.sin(t * 7 + x * 3);
      if (v < STREET) {
        // far rooftops with a few lit windows
        const roof = 0.42 + 0.05 * Math.sin(Math.floor(u * 9) * 2.3) + 0.02 * Math.sin(u * 40);
        if (v > roof) {
          if (Math.abs(v - roof) * rows < 0.9) put(h > 0.5 ? '^' : '_', ASH, 0.25);
          else if (c % 6 < 2 && r % 4 === 1 && hash(Math.floor(c / 6), Math.floor(r / 4)) > 0.72) put('#', AMBER, 0.32);
          else if (h > 0.75) put('.', HAZE, 0.9);
        }
      } else {
        // the wet street: stones, the lanterns' reflections, splashes
        const d = v - STREET;
        if (h > 0.8) put(h > 0.9 ? '=' : '_', ASH, 0.14);
        for (const lx of LANTERNS) if (Math.abs(x - lx + 0.01 * Math.sin(r * 2 + t * 4)) < 0.05 && hash(c, r + Math.floor(t * 6)) > 0.3) put(h > 0.5 ? '|' : '-', AMBER, 0.5 * Math.exp(-d * 6));
        if (ax < 0.56 && d < 0.6 * S && Math.floor((x + 0.56) * 8) % 2 === 0 && h > 0.6) put('-', VERM, 0.2 * Math.exp(-d * 8));
        const sh = hash(c, r + Math.floor(t * 9));
        if (sh > 0.975) put(sh > 0.99 ? 'o' : '.', MOON, 0.4);
      }
      // rain everywhere except under the roof: short streaks falling fast
      const under = ax < 0.6 && y > 0 && y < 0.64;
      if (!under) {
        const cc = c + Math.floor(r * 0.25), sp = 26 * (0.8 + 0.4 * hash(cc, 5));
        const q = Math.floor((r - t * sp) / 3);
        if (hash(cc, q) > 0.9 && v < STREET + 0.01) put(fract((r - t * sp) / 3) < 0.4 ? "'" : '|', lg > 0.15 ? AMBER : MOON, 0.18 + lg * 0.5);
      } else if (lg > 0.12 && !O.ch && h > 0.45) put('.', AMBER, lg * 0.45 * flick);   // warm air under the awning
      // the stall
      if (Math.abs(ax - 0.5) < 0.025 && y > 0 && y < 0.64) put('|', ASH, 0.55);                                     // posts
      if (y > 0.18 && y < 0.24 && ax < 0.52) put('=', ASH, 0.6 + lg * 0.3);                                         // counter
      else if (y >= 0.24 && y < 0.3 && ax < 0.44 && hash(c, 3) > 0.25) { const k = hash(c, 8); put(k > 0.6 ? 'o' : k > 0.3 ? 'O' : '@', k > 0.66 ? AMBER : k > 0.33 ? MOSS : VERM, 0.6 + lg * 0.3); }   // goods
      else if (y > 0 && y <= 0.18 && ax < 0.48 && h > 0.6) put(h > 0.8 ? '#' : ':', ASH, 0.18);                      // under the counter
      if (y > 0.64 && y < 0.82 && ax < 0.62 - (y - 0.64) * 1.4) {                                                  // the roof
        const edge = ax > 0.6 - (y - 0.64) * 1.4 - 0.04;
        put(edge ? (x < 0 ? '/' : '\\') : h > 0.5 ? '%' : '#', edge ? BONE : ASH, edge ? 0.6 : 0.3);
      }
      const sway = 0.012 * Math.sin(t * 1.4);
      if (y > 0.5 - 0.02 * Math.cos(x * 22 + t) && y <= 0.64 && ax < 0.57) {                                       // the striped awning
        const st = Math.floor((x + sway * (0.64 - y) * 8 + 0.57) * 9) % 2 === 0;
        put(y < 0.53 ? (st ? 'v' : 'w') : '|', st ? VERM : BONE, st ? 0.85 : 0.55);
      }
      // hanging lanterns
      for (const lx of LANTERNS) {
        const dx = (x - lx - sway) / 0.075, dy = (y - 0.35) / 0.1;
        if (Math.abs(x - lx - sway * 0.5) < 0.012 && y > 0.45 && y < 0.5) put('|', ASH, 0.5);
        else if (dx * dx + dy * dy < 1) put(Math.abs(dy) > 0.7 ? '=' : h > 0.5 ? '#' : '0', Math.abs(dy) > 0.7 ? ASH : AMBER, (Math.abs(dy) > 0.7 ? 0.55 : 0.95) * flick);
      }
      // the ronin waits at the stall's edge, out in the rain
      drawRonin(u, v, h, 0.5 - 0.72 * S / ar, STREET + 0.003, 0.6 * S, 1);
    },
  };

  // ------------------------------------------------------------------ 4 the pond
  const PV = 0.58;   // the pond's far edge
  const pTop = (u) => 0.3 + 0.06 * Math.sin(u * 6 + 2) + 0.03 * Math.sin(u * 19) + Math.max(0, u - 0.42) * 0.5;
  const PADS = [[0.2, 0.74, 0.05], [0.33, 0.86, 0.06], [0.82, 0.7, 0.04], [0.12, 0.92, 0.07], [0.46, 0.66, 0.03]];
  function heron(dx, dy) {   // 0,0 at the standing foot, height 1 = top of head
    if (Math.abs(dx - 0.01) < 0.014 && dy > 0 && dy < 0.44) return 'leg';
    if (dy > 0.3 && dy < 0.42 && Math.abs(dx - (-0.02 - (dy - 0.3) * 0.6)) < 0.014) return 'leg';   // the other, tucked up
    const ex = (dx + 0.03 - (dy - 0.52) * 0.5) / 0.2, ey = (dy - 0.52) / 0.11;
    if (ex * ex + ey * ey < 1) return ex < -0.5 ? 'tail' : ey > 0.3 ? 'back' : 'body';
    if (dy > 0.56 && dy < 0.86) { const nx = 0.1 + 0.045 * Math.sin((dy - 0.56) / 0.3 * Math.PI * 1.6); if (Math.abs(dx - nx) < 0.045) return 'neck'; }
    if (Math.hypot(dx - 0.09, (dy - 0.89) * 1.2) < 0.05) return 'head';
    if (dx > 0.12 && dx < 0.32 && Math.abs(dy - (0.9 - (dx - 0.12) * 0.25)) < 0.016) return 'beak';
    if (dx < 0.06 && dx > -0.1 && Math.abs(dy - (0.92 + dx * 0.25)) < 0.01) return 'plume';
    return null;
  }
  const HERON_GLYPH = { leg: ['|', ASH, 0.6], tail: ['<', BONE, 0.6], back: ['~', BONE, 0.85], body: ['%', BONE, 0.7], neck: ['(', BONE, 0.75], head: ['@', BONE, 0.9], beak: ['-', AMBER, 0.9], plume: ['~', ASH, 0.6] };
  const pond = {
    home: [0.42, 0.3],
    cell(u, v, c, r, h) {
      const top = pTop(u), FU = 0.2, fx = (u - FU) / 0.022;
      if (v < top) { if (!moon(u, v, h, 0.84, 0.14, 0.055)) stars(h); }
      else if (v < PV) {
        if (Math.abs(fx) < 1) {
          const q = Math.floor((v - t * 0.6) * rows * 0.5 + hash(c, 3) * 50), hq = hash(c, q);
          put(hq < 0.35 ? '|' : hq < 0.6 ? ':' : "'", TEAL, (1 - fx * fx * 0.6) * (0.5 + 0.4 * hash(q, c)));
        } else if (Math.abs(v - top) * rows < 0.9) put('_', ASH, 0.45);
        else if (u > 0.45 && v - top < 0.07 && h > 0.5) put(h > 0.8 ? '*' : h > 0.65 ? '^' : '"', MOSS, 0.32);   // the far bank's shrubs
        else if (h > 0.75) put(h > 0.9 ? ';' : '.', ASH, 0.14);
      } else {
        const dv = v - PV;
        if (Math.abs(fx) < 2 && dv < 0.03) { const hq = hash(c + Math.floor(t * 8), r); put(hq < 0.4 ? 'o' : hq < 0.7 ? '~' : '', BONE, 0.6); }
        else {
          const wv = Math.sin(u * 30 + t * 0.9 + Math.sin(v * 25)) + Math.sin(u * 11 - t * 0.5 + v * 40);
          if (wv > 1.3 || h > 0.93) put(wv > 1.6 ? '~' : '-', TEAL, 0.14 + 0.2 * Math.exp(-dv * 5));
          if (Math.abs((u - FU) * ar) < 0.03 && h > 0.55) put('|', TEAL, 0.35 * Math.exp(-dv * 6));   // the fall's reflection
        }
        for (const [pu, pv, pr] of PADS) {
          const dx = (u - pu) * ar / pr, dy = (v - pv) / (pr * 0.4);
          if (dx * dx + dy * dy < 1) put(Math.abs(dx) > 0.75 ? (dx < 0 ? '(' : ')') : '=', MOSS, 0.6);
          else if (pr > 0.05 && Math.hypot(dx, dy) < 1.2 && dy < -0.8 && Math.abs(dx) < 0.25) put('*', BLOSSOM, 0.8);   // a lotus on the larger pads
        }
      }
      // the heron, standing in the shallows, and its rippled reflection
      const hu = 0.62, hv = 0.76, hh = Math.min(0.32, ar * 0.42);
      const hx = (u - hu) * ar / hh, hy = (hv - v) / hh;
      let part = hy > 0 && hy < 1 && Math.abs(hx) < 0.35 ? heron(hx, hy) : null;
      if (part) { const [ch, col, a] = HERON_GLYPH[part]; put(ch, col, a); }
      else if (hy < 0 && hy > -0.7) {
        part = heron(hx + 0.02 * Math.sin(r * 1.7 + t * 2.5), -hy);
        if (part && h > 0.25) put(part === 'beak' ? '-' : '~', part === 'beak' ? AMBER : BONE, 0.22 + hy * 0.2);
      }
      const rd = Math.hypot(hx * 0.8, hy * 4.5);   // rings spreading round his foot
      for (let k = 0; k < 2; k++) { const R = fract(t * 0.25 + k * 0.5) * 0.55 + 0.05; if (!part && Math.abs(rd - R) < 0.025 && hy < 0.05) put('~', BONE, 0.45 * (1 - R / 0.6)); }
      // reeds in the near corners, swaying
      const rc = u < 0.12 ? (0.12 - u) / 0.12 : u > 0.86 ? (u - 0.86) / 0.14 : 0;
      if (rc > 0 && c % 2 === 0) {
        const tip = 1 - (0.07 + 0.16 * hash(c, 11)) * (0.4 + rc);
        if (v > tip) put(v - tip < 0.02 ? (Math.sin(t * 1.2 + c) > 0 ? '/' : '\\') : '|', v - tip < 0.02 ? ASH : MOSS, 0.45);
      }
    },
  };

  // ----------------------------------------------------------------- 5 the stone
  const HOR = 0.55;
  const flies = [];
  const stone = {
    home: [0.36, 0.4],
    pre() {
      flies.length = 0;
      for (let i = 0; i < 24; i++) {
        const x = 0.05 + 0.9 * hash(i, 1) + 0.04 * Math.sin(t * 0.4 * (0.6 + hash(i, 2)) + i);
        const y = HOR - 0.05 + 0.33 * hash(i, 3) + 0.03 * Math.sin(t * 0.55 * (0.6 + hash(i, 4)) + i * 2);
        flies.push([x, y, Math.max(0, Math.sin(t * 1.4 * (0.5 + hash(i, 5)) + i * 3)) ** 3]);
      }
    },
    cell(u, v, c, r, h) {
      const S = Math.min(0.5, ar * 0.8), SU = 0.5, SV = 0.74;
      const x = (u - SU) * ar / S, y = (SV - v) / S, ax = Math.abs(x);
      const sun = Math.exp(-(((u - 0.74) * ar) ** 2 * 6 + (v - HOR) ** 2 * 30));   // the sun just gone below the hills
      if (v < HOR) {
        const hill = HOR - 0.03 - 0.035 * Math.sin(u * 4 + 0.5) - 0.015 * Math.sin(u * 15);
        const k = smooth(0.15, HOR, v);   // nearer the horizon, warmer and denser
        if (v > hill) put(Math.abs(v - hill) * rows < 0.9 ? '^' : h > 0.5 ? '#' : '.', Math.abs(v - hill) * rows < 0.9 ? DUSK : HAZE, Math.abs(v - hill) * rows < 0.9 ? 0.35 + sun * 0.5 : 0.9);
        else {
          const band = Math.sin(u * 9 + v * 70 + Math.sin(u * 3) * 2 + t * 0.05);
          if (band > 1.4 - k * 0.9 && h > 0.25) put(band > 0.8 ? '-' : '_', k > 0.7 ? (sun > 0.3 ? AMBER : DUSK) : k > 0.35 ? VERM : HAZE, 0.12 + k * 0.35 + sun * 0.4);
          else if (k < 0.4) stars(h, 0.15);
          else if (sun > 0.12 && h > 0.6) put('.', AMBER, sun * 0.5);
        }
      } else {
        // grass, thicker and taller towards us, leaning in the breeze
        const d = (v - HOR) / (1 - HOR);
        if (h > 0.68 - d * 0.32) {
          const lean = Math.sin(t * 0.8 + u * 6 + r * 0.2);
          put(d > 0.5 ? (lean > 0.3 ? '/' : lean < -0.3 ? '\\' : '|') : h > 0.85 ? '"' : ',', MOSS, 0.2 + d * 0.35);
        }
      }
      // the stone: a low boulder, lit warm on the sunset side
      const bt = 0.22 * Math.sqrt(Math.max(0, 1 - (x / 0.34) ** 2)) + 0.015 * Math.sin(x * 25);
      if (ax < 0.34 && y > -0.02 && y < bt) {
        const edge = y > bt - 0.03 || ax > 0.31;
        put(edge ? (x > 0.05 ? '\\' : x < -0.05 ? '/' : '_') : h > 0.6 ? '#' : h > 0.3 ? '%' : '@', edge && x > 0 ? DUSK : ASH, edge ? 0.6 : 0.3 + Math.max(0, x) * 0.6);
      }
      // the sword: blade up out of the stone, guard, cord-wrapped grip, pommel
      const glint = 0.2 + fract(t * 0.22) * 0.5;
      if (ax < 0.017 && y >= bt - 0.02 && y < 0.62) put(Math.abs(y - glint) < 0.02 ? '+' : '|', Math.abs(y - glint) < 0.02 ? GOLD : BONE, Math.abs(y - glint) < 0.02 ? 1 : 0.8);
      else if (y >= 0.62 && y < 0.655 && ax < 0.1) put('=', GOLD, 0.85);
      else if (y >= 0.655 && y < 0.8 && ax < 0.022) put(r % 2 ? 'X' : '#', VERM, 0.8);
      else if (y >= 0.8 && y < 0.84 && ax < 0.03) put('o', GOLD, 0.9);
    },
    post() {
      for (const [x, y, b] of flies) {
        if (b < 0.05) continue;
        const px = x * W, py = y * H;
        if (b > 0.3) { const gl = g.createRadialGradient(px, py, 0, px, py, 12); gl.addColorStop(0, rgba(GOLD, 0.4 * b)); gl.addColorStop(1, rgba(GOLD, 0)); g.fillStyle = gl; g.fillRect(px - 12, py - 12, 24, 24); }
        g.fillStyle = rgba(GOLD, 0.3 + 0.7 * b); g.fillText(b > 0.5 ? '*' : '.', px, py);
      }
    },
  };

  // ------------------------------------------------------------- 6 the Mere
  // Runemere: a still lake under the stars, a ridge of hills, Beacon Keep on
  // the right with its flame, the Waystone Arch on the far shore with its
  // runes breathing amber, a ring of lantern points, and the ronin on the near
  // shore looking out. Everything doubles in the water.
  const MERE = 0.5;                                   // the waterline (high, so the gate pass sits on open water)
  const ridge = (u) => 0.34 + 0.05 * Math.sin(u * 5.3 + 1.1) + 0.03 * Math.sin(u * 13.7) + 0.015 * Math.sin(u * 31);
  const ARCH = { u: 0.42, w: 0.055, h: 0.16 };        // centre, half width, height (screen units)
  const KEEP = { u: 0.8, w: 0.018, h: 0.13 };
  // dry land and things above the water, by (u, v); null if nothing there
  function mereLand(u, v, h, c, r) {
    if (v > ridge(u)) {                               // the hills, near-black, with faint dash glyphs
      if (Math.abs(v - ridge(u)) * rows < 0.9) { const s = ridge(u + 0.01) - ridge(u - 0.01); put(s > 0.003 ? '\\' : s < -0.003 ? '/' : '_', ASH, 0.4); return true; }
      if (h > 0.8) { put(h > 0.94 ? '-' : '.', ASH, 0.1 + 0.06 * (v - 0.34) * 6); return true; }
      return true;                                    // (blocks the stars)
    }
    return false;
  }
  function mereThings(u, v, h, c, r, inWater) {
    const dim = inWater ? 0.45 : 1;
    // the arch: two piers and a lintel with runes, standing on the waterline
    const ax = (u - ARCH.u) * ar, ay = MERE - v, W = ARCH.w * ar;
    if (ay > 0 && ay < ARCH.h) {
      const pier = Math.abs(Math.abs(ax) - W * 0.8) < W * 0.16 && ay < ARCH.h * 0.82;
      const lintel = Math.abs(ax) < W * 1.15 && ay > ARCH.h * 0.8;
      if (lintel) {
        const rune = ay > ARCH.h * 0.84 && ay < ARCH.h * 0.95 && Math.abs(ax) < W * 0.95;
        if (rune) { const g = 0.55 + 0.45 * Math.sin(t * 1.4 + c * 0.7) ** 2; put('YRNMXI'[c % 6], AMBER, g * dim); }   // (rune-like letters the mono font has)
        else put(h > 0.5 ? '=' : '#', BONE, 0.6 * dim);
        return true;
      }
      if (pier) { put(h > 0.5 ? '#' : '%', ASH, 0.55 * dim); return true; }
      // a soft amber glow through the opening
      const gl = Math.exp(-((ax / W) ** 2 + ((ay - ARCH.h * 0.5) / ARCH.h) ** 2) * 2.2) * 0.3;
      if (gl > 0.06 && h > 0.6) { put('.', AMBER, gl * dim); return true; }
    }
    // the keep on the ridge, its flame on top
    const kv = ridge(KEEP.u), kx = (u - KEEP.u) * ar, ky = kv - v + 0.01;
    if (!inWater && Math.abs(kx) < KEEP.w * ar && ky > 0 && ky < KEEP.h) { put(Math.abs(kx) > KEEP.w * ar * 0.6 ? '|' : h > 0.5 ? '#' : ':', ASH, 0.5); if (ky > KEEP.h * 0.6 && ky < KEEP.h * 0.68 && Math.abs(kx) < KEEP.w * ar * 0.3) put('o', AMBER, 0.7); return true; }
    if (!inWater && Math.abs(kx) < KEEP.w * ar * 1.4 && ky >= KEEP.h && ky < KEEP.h + 0.035) { put('^', AMBER, 0.6 + 0.4 * Math.sin(t * 8 + c) ** 2); return true; }
    // a ring of lantern points along the far shore
    if (Math.abs(v - (MERE - 0.008)) * rows < 0.6 && u > 0.12 && u < 0.92 && hash(c, 91) > 0.9) { put('*', AMBER, (0.45 + 0.35 * Math.sin(t * 2 + c)) * dim); return true; }
    return false;
  }
  const mere = {
    home: [0.42, 0.3],
    cell(u, v, c, r, h) {
      if (v < MERE) {
        if (mereThings(u, v, h, c, r, false)) return;
        if (mereLand(u, v, h, c, r)) return;
        stars(h);
        return;
      }
      // the water: a mirror of everything above, broken by slow ripples
      const dv = v - MERE;
      const wob = Math.sin(v * 140 + t * 1.2) * 0.004 * Math.min(1, dv * 8);
      const mv = MERE - dv * 1.05;
      O.ch = '';
      mereThings(u + wob, mv, h, c, r, true);
      if (!O.ch && mv > ridge(u)) { if (h > 0.9) put('-', ASH, 0.07); }
      if (!O.ch) {
        const wv = Math.sin(u * 46 + t * 0.9 + Math.sin(v * 33)) + Math.sin(u * 15 - t * 0.5 + v * 60);
        if (wv > 1.25 || h > 0.93) put(wv > 1.6 ? '~' : '-', TEAL, 0.1 + 0.22 * Math.exp(-dv * 4));
      } else if (Math.sin(v * 90 - t * 2 + u * 20) > 0.6) O.a *= 0.4;   // ripples break the reflection
      // the near shore and the ronin on it, looking out over the water
      const shore = (u < 0.3 ? 0.64 : 0.97) + 0.015 * Math.sin(u * 9);   // a spit of shore on the left, above the gate pass
      if (v > shore) { put(h > 0.6 ? ',' : h > 0.4 ? '.' : '', MOSS, 0.35); }
      drawRonin(u, v, h, 0.16, 0.645, 0.17, 1);
    },
  };

  const scene = [falls, bridge, gate, market, pond, stone, mere][pick];

  const msgEl = root.querySelector('.msg');
  let lastMsg = '', t0 = performance.now(), prev = t0, shown = 0, lastDraw = 0, lastLine = '';

  function frame(now) {
    if (!document.body.contains(root)) return;        // main.js removed the loader
    if (!still) requestAnimationFrame(frame); else setTimeout(() => requestAnimationFrame(frame), 400);
    if (!still && now - lastDraw < 32) return;         // about 30 fps is plenty for glyphs
    lastDraw = now;
    const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
    t = still ? 0 : (now - t0) / 1000;
    ar = W / H;
    const P = Math.min(1, window.__loadP || 0);
    shown += (P - shown) * Math.min(1, dt * 4 + (still ? 1 : 0));
    if (msgEl && window.__loadMsg && window.__loadMsg !== lastMsg) { lastMsg = window.__loadMsg; msgEl.textContent = lastMsg; const n = STEPS.indexOf(lastMsg); if (n >= 0) writeStep(n); }

    // progress line: # done, a leading =, - to go
    const k = Math.round(shown * N_LINE);
    const ln = '#'.repeat(k) + (k < N_LINE ? '=' : '') + '-'.repeat(Math.max(0, N_LINE - k - 1));
    if (ln !== lastLine) { lastLine = ln; line.innerHTML = `<b>${ln.slice(0, k)}</b>${ln.slice(k)}`; }

    // the mote: follows the pointer, or wanders a lazy figure-eight round the scene's home
    pt.seen -= dt;
    const [hx, hy] = scene.home;
    const tx = pt.seen > 0 ? pt.x + 0.02 : hx + 0.14 * Math.sin(t * 0.45), ty = pt.seen > 0 ? pt.y - 0.03 : hy + 0.07 * Math.sin(t * 0.9);
    mote.vx += ((tx - mote.x) * 9 - mote.vx * 4.5) * dt; mote.vy += ((ty - mote.y) * 9 - mote.vy * 4.5) * dt;
    mote.x += mote.vx * dt; mote.y += mote.vy * dt;
    if (!still && Math.random() < 0.35) sparks.push({ x: mote.x, y: mote.y, vx: (Math.random() - 0.5) * 0.03 - mote.vx * 0.1, vy: 0.03 + Math.random() * 0.04, life: 0.8, ch: '.' });
    for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 0.06 * dt; s.life -= dt * 0.9; }
    while (sparks.length && sparks[0].life <= 0) sparks.shift();
    if (sparks.length > 240) sparks.splice(0, sparks.length - 240);

    g.fillStyle = INK; g.fillRect(0, 0, W, H);
    if (scene.pre) scene.pre();
    for (let r = 0; r < rows; r++) {
      const v = (r + 0.5) / rows;
      for (let c = 0; c < cols; c++) {
        const u = (c + 0.5) / cols;
        O.ch = ''; O.col = null; O.a = 0;
        scene.cell(u, v, c, r, hash(c, r));
        if (O.ch && O.col && O.a > 0.02) { g.fillStyle = rgba(O.col, Math.min(1, O.a)); g.fillText(O.ch, c * CW + CW / 2, r * CH + CH / 2); }
      }
    }
    if (scene.post) scene.post();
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

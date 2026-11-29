import { CONFIG } from './config.js';
import { hsv, clamp, lerp } from './color.js';
import { AsciiRenderer } from './renderer.js';
import { buildGraph, drawStatic, drawDynamic, nearest, nodeLoc, pointAt, NODES } from './world.js';
import { Knight } from './knight.js';
import { STONE, swordStone } from './world.js';
import { introPose, introShake, introZoom, IntroFx, T } from './intro.js';
import { PROJECTS } from './projects.js';

const art = document.getElementById('art');
const glow = document.getElementById('glow');
const stage = document.getElementById('stage');
const panel = document.getElementById('panel');
const R = new AsciiRenderer(art, glow);
const graph = buildGraph();
const knight = new Knight(graph);
const fx = new IntroFx();
knight.face = STONE.face;

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touchFirst = matchMedia('(pointer: coarse)').matches;

let vw, vh, dpr, baseS;
let introT = reduceMotion ? T.end : 0;
let mode = reduceMotion ? 'explore' : 'intro';
let exploreT = 0;
let cam = { x: 800, y: 450, s: 1 };
let camX = null;
let pointer = null;        // last pointer in screen px
let hover = null;          // project under the cursor
let openP = null, dismissed = null;
const labelT = new Map();  // project id -> time label has been visible

function resize() {
  vw = innerWidth; vh = innerHeight; dpr = Math.min(2, devicePixelRatio || 1);
  R.resize(vw, vh, dpr);
  // Landscape: fit the whole map (static camera = cheap redraws).
  // Portrait / narrow: fit height and follow the knight sideways.
  baseS = vw / vh >= 1.3 ? Math.min(vh / CONFIG.world.h, vw / CONFIG.world.w) : vh / CONFIG.world.h;
}

function exploreCam() {
  const s = baseS, half = vw / 2 / s;
  let tx = 800;
  if (CONFIG.world.w > half * 2) tx = clamp(knight.x, half, CONFIG.world.w - half);
  if (camX === null) camX = tx;
  return { x: camX, y: CONFIG.world.h / 2, s, tx };
}

function toWorld(sx, sy) { return { x: cam.x + (sx - vw / 2) / cam.s, y: cam.y + (sy - vh / 2) / cam.s }; }

function projectNear(wx, wy) {
  let best = null, bd = 95;
  for (const p of PROJECTS) {
    const n = NODES[p.node];
    const d = Math.min(Math.hypot(wx - n.x, wy - n.y), Math.hypot(wx - p.label.x, wy - (p.label.y + n.y) / 2) * 0.9);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

function aim() {
  if (mode !== 'explore' || !pointer || !vw) return;
  const w = toWorld(pointer.x, pointer.y);
  if (!Number.isFinite(w.x) || !Number.isFinite(w.y)) return;
  const p = projectNear(w.x, w.y);
  if (p) { const l = nodeLoc(graph, p.node); knight.setTarget(l.e, l.d); return; }
  const n = nearest(graph, w.x, w.y);
  if (n) knight.setTarget(n.e, n.d);
}

function travelTo(p) {
  if (mode !== 'explore') return;
  const l = nodeLoc(graph, p.node); knight.setTarget(l.e, l.d);
}

function skipIntro() {
  if (mode === 'intro' && introT < T.zoomStart) introT = T.zoomStart;
}

// ------------------------------------------------------------------ panel
const pTitle = document.getElementById('p-title');
const pLand = document.getElementById('p-landmark');
const pDesc = document.getElementById('p-desc');
const pTags = document.getElementById('p-tags');
const pLink = document.getElementById('p-link');
let typeTimer = null;

function openPanel(p) {
  openP = p;
  pLand.textContent = p.landmark;
  pDesc.textContent = p.desc;
  pTags.innerHTML = '';
  for (const t of p.tags) { const s = document.createElement('span'); s.textContent = t; pTags.appendChild(s); }
  pLink.href = p.link.url; pLink.textContent = '› ' + p.link.label;
  clearInterval(typeTimer);
  let i = 0; pTitle.textContent = '';
  typeTimer = setInterval(() => { pTitle.textContent = p.title.slice(0, ++i) + (i < p.title.length ? '_' : ''); if (i >= p.title.length) clearInterval(typeTimer); }, 40);
  const n = NODES[p.node];
  const sx = (n.x - cam.x) * cam.s + vw / 2;
  panel.classList.toggle('left', sx > vw / 2);
  panel.classList.toggle('right', sx <= vw / 2);
  panel.classList.add('open');
  panel.setAttribute('aria-hidden', 'false');
}
function closePanel() {
  openP = null;
  panel.classList.remove('open');
  panel.setAttribute('aria-hidden', 'true');
}
document.getElementById('p-close').addEventListener('click', () => { dismissed = openP; closePanel(); });

// ------------------------------------------------------------------ input
stage.addEventListener('pointermove', (e) => {
  pointer = { x: e.clientX, y: e.clientY };
  if (e.pointerType === 'mouse') aim();
});
stage.addEventListener('pointerdown', (e) => {
  pointer = { x: e.clientX, y: e.clientY };
  if (mode === 'intro') { skipIntro(); return; }
  aim();
});
addEventListener('keydown', (e) => {
  if (mode === 'intro') { skipIntro(); return; }
  if (e.key === 'Escape' && openP) { dismissed = openP; closePanel(); }
  const p = PROJECTS.find((q) => q.key === e.key);
  if (p) travelTo(p);
  if (e.key === 'c' || e.key === 'C') setMode(CONFIG.theme.mode === 'mono' ? 'color' : 'mono');
});
addEventListener('resize', () => { resize(); camX = null; });

// amber / colour switch (remembered per browser)
const modeBtn = document.getElementById('mode-toggle');
function setMode(m) {
  CONFIG.theme.mode = m;
  if (vw) R.invalidate();
  modeBtn.textContent = m === 'mono' ? '[ amber ]' : '[ colour ]';
  modeBtn.setAttribute('aria-pressed', String(m === 'color'));
  try { localStorage.setItem('tsk78-mode', m); } catch (e) { /* storage blocked */ }
}
modeBtn.addEventListener('click', () => setMode(CONFIG.theme.mode === 'mono' ? 'color' : 'mono'));
try { const m = localStorage.getItem('tsk78-mode'); if (m === 'mono' || m === 'color') CONFIG.theme.mode = m; } catch (e) { /* ignore */ }
setMode(CONFIG.theme.mode);

// ------------------------------------------------------------------ HUD
function hud(t) {
  const r = R.rctx, L = CONFIG.levels;
  const small = vw < 700;
  // big title, drawn as a shape so it fills with the phrase
  if (mode === 'explore' || introT > T.zoomStart) {
    const a = mode === 'explore' ? Math.min(1, exploreT / 0.8) : introZoom(introT);
    R.screenTf(r);
    const size = small ? 56 : Math.min(120, vw * 0.08);
    r.font = `700 ${size}px ${CONFIG.fontFamily}`;
    r.textBaseline = 'top';
    r.fillStyle = hsv(40, 0.9, 0.8 * a);
    r.strokeStyle = r.fillStyle; r.lineWidth = size * 0.06; r.lineJoin = 'round';
    let tx = R.cw * 2;
    for (const ch of 'TSK78') {
      r.fillText(ch, tx, R.ch * 1.5); r.strokeText(ch, tx, R.ch * 1.5);
      tx += r.measureText(ch).width + size * 0.16;
    }
    const row = Math.ceil((R.ch * 1.5 + size * 0.95) / R.ch) + 1;
    if (a > 0.5) R.text(2, row, small ? ' SURAJ // PROJECTS MAP ' : ' SURAJ // FOLLOW THE ROADS TO MY PROJECTS ', a > 0.9 ? L - 4 : 5);
    const hint = touchFirst || small ? ' tap the map to walk ' : ' move the cursor to walk  |  keys 1-6 travel ';
    const k = Math.floor(Math.min(1, exploreT / 1.2) * hint.length);
    if (mode === 'explore') R.text(Math.floor((R.cols - hint.length) / 2), R.rows - 3, hint.slice(0, k), 6 + Math.round(2 * Math.sin(t * 2)));
  }
  if (mode === 'intro') {
    const lines = ['> tsk78.github.io', '> loading realm .......... ok', '> drawing map ............ ok', '> summoning knight ........'];
    if (introT < T.revealEnd + 0.4) {
      let budget = Math.floor(introT * 70);
      lines.forEach((ln, i) => { const s = ln.slice(0, Math.max(0, budget)); budget -= ln.length; if (s) R.text(2, 2 + i, s, L - 2); });
    }
    const sk = touchFirst ? '[ tap to skip ]' : '[ click or press any key to skip ]';
    if (introT > 0.8 && introT < T.zoomStart) R.text(Math.floor((R.cols - sk.length) / 2), R.rows - 3, sk, 4);
  }
}

function labels(t, dt) {
  const L = CONFIG.levels;
  const knightNode = knight.atNode();
  for (const p of PROJECTS) {
    const n = NODES[p.node];
    const near = Math.hypot(knight.x - n.x, knight.y - n.y) < 130;
    const show = mode === 'explore' && (hover === p || near || openP === p);
    const v = show ? (labelT.get(p.id) || 0) + dt : 0;
    labelT.set(p.id, v);
    if (!show) continue;
    const text = ` [${p.key}] ${p.title.toUpperCase().replace(/[^\x20-\x7e]/g, '-')} `;
    const chars = Math.min(text.length, Math.floor(v * 40));
    const [cx, cy] = R.worldToCell(cam, p.label.x, p.label.y);
    R.text(cx - Math.floor(text.length / 2), cy, text.slice(0, chars), L - 1);
    if (chars === text.length) {
      const sub = knightNode === p.node ? ' you have arrived ' : ` ${p.landmark.toLowerCase()} `;
      R.text(cx - Math.floor(sub.length / 2), cy + 1, sub, 5);
    }
  }
}

// ------------------------------------------------------------------ loop
let last = performance.now();
const stats = (window.__stats = { frames: 0, ms: 0, presentMs: 0 });
function frame(now) {
  const f0 = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const t = now / 1000;

  if (mode === 'intro') {
    introT += dt;
    const ip = introPose(introT);
    knight.pose = ip.pose; knight.swordMode = ip.mode; knight.stoneJitter = ip.jitter;
    knight.glint = introT > T.yank && introT < T.twirlStart ? 1 : 0;
    fx.update(dt, introT, knight);
    if (introT >= T.pull && introT - dt < T.pull) knight.windGust(1);
    if (introT >= T.yank && introT - dt < T.yank) knight.windGust(0.8);
    if (introT >= T.end) { mode = 'explore'; knight.swordMode = 'back'; knight.glint = 0; aim(); }
  } else {
    exploreT += dt;
    knight.update(dt, t);
  }
  knight.animate(dt, t);

  // camera
  const ec = exploreCam();
  camX += (ec.tx - camX) * Math.min(1, dt * 3.5);
  const e2 = exploreCam();
  if (mode === 'intro') {
    const z = introZoom(introT);
    const zoomIn = Math.min(2.6, (vw * 0.85) / (190 * KSV() * baseS));
    const zs = baseS * zoomIn;
    const fx0 = knight.x + 18 * STONE.face, fy0 = knight.y - 88;
    const sh = introShake(introT);
    cam = {
      x: lerp(fx0, e2.x, z) + (Math.random() - 0.5) * sh,
      y: lerp(fy0, e2.y, z) + (Math.random() - 0.5) * sh,
      s: lerp(zs, e2.s, z),
    };
  } else cam = { x: e2.x, y: e2.y, s: e2.s };

  // hover + panel
  hover = null;
  if (mode === 'explore' && pointer) { const w = toWorld(pointer.x, pointer.y); hover = projectNear(w.x, w.y); }
  if (mode === 'explore') {
    const at = knight.atNode();
    const p = PROJECTS.find((q) => q.node === at) || null;
    if (p && p !== openP && p !== dismissed) openPanel(p);
    if (!p) { if (openP) closePanel(); dismissed = null; }
  }

  // render
  const ctx = R.begin(cam, drawStatic);
  const info = R.cellInfo(cam);
  const rings = [];
  for (const p of PROJECTS) {
    if (openP === p) rings.push({ node: p.node, strong: true });
    else if (hover === p && mode === 'explore') rings.push({ node: p.node, strong: false });
  }
  drawDynamic(ctx, info, t, { rings });
  if (mode === 'intro') {
    // spotlight: dim the world while the camera is on the knight
    const dim = 0.72 * (1 - introZoom(introT));
    if (dim > 0.01) {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      const g = ctx.createRadialGradient(R.cols / 2, R.rows * 0.55, 0, R.cols / 2, R.rows * 0.55, R.cols * 0.6);
      g.addColorStop(0, `rgba(0,0,0,${dim * 0.75})`); g.addColorStop(1, `rgba(0,0,0,${Math.min(0.92, dim * 1.25)})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, R.cols, R.rows);
      ctx.restore();
      swordStone(ctx);
    }
  }
  if (knight.swordMode === 'stone') knight.drawStoneSword(R.lctx);
  knight.draw(R.lctx);
  if (mode === 'intro') fx.draw(ctx, info, introT, knight);

  // target marker while walking
  if (mode === 'explore' && knight.v > 0) {
    const tp = pointAt(graph.edges[knight.target.e], knight.target.d);
    const [cx, cy] = R.worldToCell(cam, tp.x, tp.y);
    if (Math.sin(t * 10) > -0.3) R.text(cx, cy, 'x', CONFIG.levels - 1);
  }

  hud(t);
  labels(t, dt);
  const p0 = performance.now();
  R.present(mode === 'intro' && introT < T.revealEnd + 0.2 ? introT : null);
  stats.frames++; stats.changed = (stats.changed || 0) + R.changed; stats.ms += performance.now() - f0; stats.presentMs += performance.now() - p0;
  requestAnimationFrame(frame);
}

function KSV() { return CONFIG.knightScale; }

// fallback list for screen readers / keyboard users
const list = document.getElementById('fallback-list');
for (const p of PROJECTS) {
  const li = document.createElement('li');
  const a = document.createElement('a'); a.href = p.link.url; a.textContent = `${p.title}: ${p.desc}`;
  li.appendChild(a); list.appendChild(li);
}

(document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
  resize();
  requestAnimationFrame((n) => { last = n; frame(n); });
});

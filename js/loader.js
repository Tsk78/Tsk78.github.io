// Loading screen: the glyph book (js/loader-book.js). A cloud of tiny glowing
// glyphs condenses into a book, the book opens, and the world's own places
// rise out of its pages one after another while paper lanterns drift up; when
// the world is ready it all lifts apart and fades into it.
//
// This file is the small part that runs on the page: it builds the glyph
// atlas, hands the canvas to a Web Worker (OffscreenCanvas) that draws the
// scene, and passes on what the page reports. Because the drawing lives in
// the worker, the page's own heavy work (models parsed, textures uploaded,
// shaders compiled) can't freeze it. Without OffscreenCanvas WebGL in
// workers, the same scene runs on the page instead.
//
// Protocol, as before: the page sets window.__loadP (0..1) and
// window.__loadMsg; adding .done to #loader starts the exit (the scene lifts
// apart over ~2 s while #loader fades); the page removes #loader after
// window.__loaderOutMs. #loader-bar, .msg and #loader-simple (js/fallback.js)
// stay where they were.
//   ?loader=v4          the previous swarm loader (js/loader-v4.js)
//   ?loader=classic|N   the earlier glyph scenes (js/loader-classic.js)
//   ?loaderworker=0     draw on the page, not in a worker (testing)
//   ?bookscene=ID       open on that place; ?bookspeed=N runs the scene N times faster;
//   ?bookat=S starts S seconds in; ?bookhold=1 stays on the first place; ?bookbloom=0 (testing)
(() => {
  const root = document.getElementById('loader');
  if (!root) return;
  const here = document.currentScript && document.currentScript.src;
  const q = location.search;
  const script = (f, then) => { if (!here) return; const s = document.createElement('script'); s.src = new URL(f, here).href; if (then) s.onload = then; document.head.appendChild(s); };
  if (/[?&]loader=(classic|\d+)/.test(q)) { script('loader-classic.js'); return; }
  if (/[?&]loader=v4\b/.test(q)) { script('loader-v4.js'); return; }
  {
    const c = document.createElement('canvas');
    if (!c.getContext('webgl')) { script('loader-classic.js'); return; }
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const touch = matchMedia('(hover: none), (pointer: coarse)').matches;
  const small = Math.min(innerWidth, innerHeight) < 700 || touch;
  const lowEnd = (navigator.hardwareConcurrency || 8) <= 3 || (navigator.deviceMemory || 8) <= 2;   // (older phones: fewer glyphs, no bloom)
  const RUNE = root.dataset.world === 'runemere';
  // how long the page should keep #loader after adding .done (js/main.js, runemere/js/main.js)
  window.__loaderOutMs = still ? 700 : 2400;
  window.__loaderMode = 'book';

  const css = document.createElement('style');
  css.textContent = `
#loader.bk { display: block; padding: 0; background: #05030a; z-index: 42; }
.ld-skip { z-index: 43; }
#loader.bk.done { opacity: 0; transition: opacity 1.5s cubic-bezier(.45,0,.55,1) .6s; }
#loader.bk #loader-art { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 0; }
#loader.bk .hint-pixie { display: none; }
#loader.bk .bk-cap { position: absolute; left: 0; right: 0; bottom: calc(20px + env(safe-area-inset-bottom, 0px)); display: flex; flex-direction: column; align-items: center; gap: 30px; z-index: 1; pointer-events: none; }
#loader.bk .msg { position: static; margin: 0; font-size: 11px; letter-spacing: 0.38em; color: rgb(236 222 200 / 0.78); text-shadow: 0 0 12px #000; transition: opacity .6s; }
#loader.bk .bk-name { font: italic 400 12px/1 var(--serif, Georgia, serif); letter-spacing: 0.08em; color: rgb(255 214 150 / 0.62); min-height: 1em; transition: opacity .8s; }
#loader.bk .bk-name.out { opacity: 0; }
#loader.bk.done .bk-cap { opacity: 0; transition: opacity .4s; }
#loader.bk #loader-simple { position: absolute; left: 50%; transform: translateX(-50%); bottom: calc(92px + env(safe-area-inset-bottom, 0px)); margin: 0; z-index: 2; pointer-events: auto; background: rgb(5 3 10 / 0.6); }
@media (prefers-reduced-motion: reduce) { #loader.bk.done { transition: opacity .6s ease; } }
`;
  document.head.appendChild(css);
  root.classList.add('bk');
  const cap = document.createElement('div'); cap.className = 'bk-cap';
  const name = document.createElement('div'); name.className = 'bk-name'; name.setAttribute('aria-hidden', 'true');
  const msgEl = root.querySelector('.msg');
  // (the progress hairline is drawn in the scene, between the name and the step)
  cap.append(name);
  if (msgEl) cap.append(msgEl);   // (still inside #loader, its live region)
  root.appendChild(cap);
  let cv = document.createElement('canvas');
  cv.id = 'loader-art'; cv.setAttribute('aria-hidden', 'true');
  root.prepend(cv);

  // the glyph atlas: 8 x 4 cells of 32 px, white glyphs, in order of how much ink each has
  // (the loader lights a place by picking sparse glyphs for its shadows and dense ones for its light)
  const GLYPHS = RUNE ? ':;-=+*<>^v/\\|XY#%&01' : '01{}[]()<>=+-*/;:#%&$@';
  const grid = [8, 4], AC = 32;
  const atlas = document.createElement('canvas'); atlas.width = grid[0] * AC; atlas.height = grid[1] * AC;
  {
    const a = atlas.getContext('2d');
    a.font = `700 30px ui-monospace, Menlo, Consolas, monospace`; a.textAlign = 'center'; a.textBaseline = 'middle'; a.fillStyle = '#fff';
    const ink = [...GLYPHS].map((g) => { a.clearRect(0, 0, AC, AC); a.fillText(g, AC / 2, AC / 2 + 1); const d = a.getImageData(0, 0, AC, AC).data; let k = 0; for (let i = 3; i < d.length; i += 4) k += d[i]; return [g, k]; });
    ink.sort((x, y) => x[1] - y[1]);
    a.clearRect(0, 0, atlas.width, atlas.height);
    ink.forEach(([g], i) => a.fillText(g, (i % grid[0] + 0.5) * AC, ((i / grid[0] | 0) + 0.5) * AC + 1));
  }
  let last = null;
  const KEY = RUNE ? 'bookFirst-runemere' : 'bookFirst';
  try { last = localStorage.getItem(KEY); } catch (e) { /* storage off */ }
  const lineFromBottom = 20 + 12 + 15;   // the hairline sits between the place's name and the step
  const cfg = {
    world: RUNE ? 'runemere' : 'valley', packs: new URL('../assets/loader/', here).href,
    still, small, lowEnd, last, grid, ng: GLYPHS.length, lineFromBottom,
    speed: +((/[?&]bookspeed=([\d.]+)/.exec(q) || [])[1] || 1), first: (/[?&]bookscene=(\w+)/.exec(q) || [])[1],
    at: +((/[?&]bookat=([\d.]+)/.exec(q) || [])[1] || 0), hold: /[?&]bookhold=1/.test(q), noBloom: /[?&]bookbloom=0/.test(q), tier: /[?&]booktier=\d/.test(q) ? +/[?&]booktier=(\d)/.exec(q)[1] : null,
    w: innerWidth, h: innerHeight, dpr: Math.min(2, devicePixelRatio || 1),
  };

  // ------------------------------------------------------------ the renderer
  let send = () => {}, stop = () => {};
  const onMsg = (d) => {
    if (d.type === 'f') window.__loaderFrame = d.n;   // (each frame drawn: the page's warm-up gives the loader a turn between its steps, js/warmup.js)
    else if (d.type === 'stats') window.__loaderStats = d;
    else if (d.type === 'scene') {
      name.classList.add('out');
      setTimeout(() => { name.textContent = d.name; name.classList.remove('out'); }, 500);
    } else if (d.type === 'first') { try { localStorage.setItem(KEY, d.id); } catch (e) { /* storage off */ } }
    else if (d.type === 'log') console.info('[loader]', d.msg);
  };
  function onPage(reason) {
    // the same scene, drawn on the page
    if (reason) console.info('[loader] drawing on the page:', reason);
    window.__loaderMode = 'book-page';
    const fresh = document.createElement('canvas'); fresh.id = 'loader-art'; fresh.setAttribute('aria-hidden', 'true');
    cv.replaceWith(fresh); cv = fresh;
    const go = () => {
      try {
        const gb = self.GlyphBook(cv, atlas, cfg, onMsg);
        send = (d) => gb.msg(d); stop = () => gb.msg({ type: 'stop' });
        flush();
      } catch (e) { console.warn('[loader] no glyph book, the classic loader instead', e); cv.remove(); cap.remove(); root.classList.remove('bk'); script('loader-classic.js'); }
    };
    if (self.GlyphBook) go(); else script('loader-book.js', go);
  }
  const canWorker = !/[?&]loaderworker=0/.test(q) && typeof OffscreenCanvas !== 'undefined' && cv.transferControlToOffscreen && typeof Worker !== 'undefined' && typeof createImageBitmap === 'function';
  if (canWorker) {
    try {
      const w = new Worker(new URL('loader-book.js', here).href);
      const off = cv.transferControlToOffscreen();
      let ok = false;
      w.onmessage = (e) => {
        const d = e.data;
        if (d.type === 'ready') { ok = true; window.__loaderMode = 'book-worker'; }
        else if (d.type === 'fail') { w.terminate(); onPage(d.err); }
        else onMsg(d);
      };
      w.onerror = (e) => { e.preventDefault(); if (!ok) { w.terminate(); onPage('worker error'); } };
      createImageBitmap(atlas).then((bm) => {
        w.postMessage({ type: 'init', canvas: off, atlas: bm, cfg }, [off, bm]);
        send = (d) => w.postMessage(d); stop = () => { w.postMessage({ type: 'stop' }); setTimeout(() => w.terminate(), 100); };
        flush();
      }).catch(() => { w.terminate(); onPage('no ImageBitmap'); });
    } catch (e) { onPage(String(e)); }
  } else onPage();

  // ------------------------------------------------------------ what the page reports
  let sentP = -1, sentMsg = '', sentDone = false;
  function flush() {
    const p = Math.min(1, window.__loadP || 0);
    if (p !== sentP) { sentP = p; send({ type: 'p', p }); }
    const m = window.__loadMsg;
    if (m && m !== sentMsg) { sentMsg = m; if (msgEl) msgEl.textContent = m; }
    if (root.classList.contains('done') && !sentDone) { sentDone = true; send({ type: 'done' }); }
    else if (sentDone) send({ type: 'hb' });   // (the exit moves on only while the page answers)
  }
  const poll = setInterval(() => {
    if (!document.documentElement.contains(root)) { clearInterval(poll); stop(); return; }
    flush();
  }, 100);
  new MutationObserver(flush).observe(root, { attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', () => send({ type: 'size', w: innerWidth, h: innerHeight, dpr: Math.min(2, devicePixelRatio || 1) }));
  if (!still) root.addEventListener('pointermove', (e) => send({ type: 'ptr', x: e.clientX / innerWidth * 2 - 1, y: e.clientY / innerHeight * 2 - 1 }));
})();

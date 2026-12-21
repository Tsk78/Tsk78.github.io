// Intro sequence controller (§2.2): 16 s, skippable from frame 1.
// The shot list is data. A 3D scene drives its camera from onBeat/onFrame;
// without one (mode 'dom') a DOM-only presentation plays instead.
//
// Coordinates are map space from the plan: [x east, y north, z up], metres.

import { emitter, esc } from './util.js';

export const SHOTS = [
  { id: 1, name: 'void', start: 0.0, end: 2.0,
    camera: { key: 'K0', pos: [55, 42, 2], look: [70, 60, 6], fov: 50, fovPortrait: 64, move: 'static' },
    action: 'Twelve glyph motes drift down; one stops mid-screen and blinks like a caret.', sound: 'page-turn' },
  { id: 2, name: 'lantern', start: 2.0, end: 4.5,
    camera: { key: 'K0', pos: [55, 42, 2], look: [56, 43.2, 2], fov: 50, fovPortrait: 64, lens: 50, move: 'static' },
    action: 'The caret falls into the dark Waystone lantern; (@) glyphs ignite amber from the centre; embers rise.', sound: 'ignite' },
  { id: 3, name: 'crane', start: 4.5, end: 8.0,
    camera: { key: 'K0', pos: [55, 42, 2], to: [55, 42, 12], look: [70, 60, 6], fov: 50, fovPortrait: 64, move: 'crane', ease: 'inOut' },
    action: 'Reveal the Waystone Arch; lintel runes translate letter by letter into the name, then the role.', sound: 'choir', letterMs: 60 },
  { id: 4, name: 'reveal', start: 8.0, end: 11.5,
    camera: { key: 'K0→K1', pos: [55, 42, 12], to: [78, 70, 9], look: [70, 60, 6], lookTo: [250, 170, 0], fov: 50, fovTo: 45, fovPortrait: 60, lens: 28, move: 'push', ease: 'inOut' },
    action: 'Push through the arch; the Mere, the falls (S2) and the dark Beacon Keep with one ember (S1) reveal.', sound: 'falls-wind' },
  { id: 5, name: 'folio', start: 11.5, end: 13.5,
    camera: { key: 'K1', pos: [78, 70, 9], to: [77, 71, 9], look: [72, 63, 2], fov: 45, fovPortrait: 60, move: 'dolly-left' },
    action: 'Folio hops onto the Waystone plinth at (72, 63), shakes ink off its ears, lifts its lantern.',
    line: 'A Reader! The vale hasn’t been read in ages.', lineMs: 1800, folio: [72, 63, 11], sound: 'hops-bell' },
  { id: 6, name: 'settle', start: 13.5, end: 16.0,
    camera: { key: 'K1', pos: [77, 71, 9], look: [80, 80, 9], fov: 45, fovPortrait: 60, move: 'settle' },
    action: 'Folio hops 4 m down the Pilgrim’s Way and looks back; the in-world prompt fades in.',
    folio: [74, 67, 10.5], prompt: 'follow · map [M] · read plainly [P]', sound: 'drone' },
];

// Return visitors: shot 2 then shot 4, re-timed to 4 s.
const SHORT = [{ id: 2, start: 0, end: 1.5 }, { id: 4, start: 1.5, end: 4.0 }];
const DURATION = { full: 16, short: 4, reduced: 1.5, none: 0 };

export function pickVariant({ reducedMotion, returning, deepLink }) {
  if (deepLink) return 'none';
  if (reducedMotion) return 'reduced';
  return returning ? 'short' : 'full';
}

export function shotsFor(variant) {
  if (variant === 'full') return SHOTS.map((s) => ({ ...s }));
  if (variant === 'short') return SHORT.map((t) => ({ ...SHOTS.find((s) => s.id === t.id), ...t }));
  if (variant === 'reduced') return [{ id: 0, name: 'title-card', start: 0, end: 1.5, camera: { key: 'K1', pos: [78, 70, 9], look: [250, 170, 0], fov: 45, move: 'static' }, action: 'Static title card with the arch and lake.' }];
  return [];
}

const RUNES = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';

// Flip text rune→Latin letter by letter. Returns a cancel function.
export function transliterate(el, text, { perLetter = 60, onLetter, instant = false } = {}) {
  const chars = [...text];
  el.setAttribute('aria-label', text);
  // letters grouped per word so lines only break between words
  let html = '<span class="rm-tlw">';
  for (const ch of chars) {
    html += ch === ' ' ? '</span> <span class="rm-tlw">'
      : `<span class="rm-tl" aria-hidden="true">${esc(RUNES[(ch.charCodeAt(0) * 7) % RUNES.length])}</span>`;
  }
  el.innerHTML = html + '</span>';
  const letters = [...el.querySelectorAll('.rm-tl')];
  const spans = chars.map((ch) => (ch === ' ' ? null : letters.shift()));
  const timers = [];
  chars.forEach((ch, i) => {
    if (!spans[i]) return;
    const flip = () => { spans[i].textContent = ch; spans[i].classList.add('rm-tl-on'); onLetter?.(i, ch); };
    if (instant) flip(); else timers.push(setTimeout(flip, i * perLetter));
  });
  return () => { timers.forEach(clearTimeout); chars.forEach((ch, i) => { if (spans[i]) { spans[i].textContent = ch; spans[i].classList.add('rm-tl-on'); } }); };
}

export function createIntro({
  content, root = document.body, mode = 'dom', variant = 'full', codexHref = 'codex.html',
  onBeat, onFrame, onLine, onPrompt,
} = {}) {
  const bus = emitter();
  const shots = shotsFor(variant);
  const duration = DURATION[variant] ?? 16;
  const el = document.createElement('div');
  el.className = `rm-intro rm-intro-${mode} rm-intro-${variant}`;
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'Intro');
  el.innerHTML = `
<div class="rm-intro-stage" aria-hidden="true">
  <div class="rm-motes"></div>
  <div class="rm-lantern"><span class="rm-lantern-glyph">( )</span></div>
  <div class="rm-mere"></div>
  <div class="rm-folio-line" hidden></div>
  <div class="rm-intro-prompt" hidden></div>
</div>
<div class="rm-intro-name"><p class="rm-intro-n1"></p><p class="rm-intro-n2"></p></div>
<div class="rm-intro-skip">
  <button type="button" class="rm-skip" data-rm-skip>Skip <span aria-hidden="true">⟶</span></button>
  <a class="rm-plain" href="${esc(codexHref)}">Read plainly</a>
</div>`;
  const $ = (s) => el.querySelector(s);
  const site = content?.site || { name: '', role: '' };

  let raf = 0, last = 0, t = 0, beat = -1, running = false, finished = false;
  let cancelLetters = [];
  let resolveDone;
  const done = new Promise((r) => { resolveDone = r; });

  function motes() {
    const box = $('.rm-motes');
    box.innerHTML = Array.from({ length: 12 }, (_, i) => `<span style="--x:${(i * 37) % 100}%;--d:${(i * 0.13).toFixed(2)}s;--s:${0.7 + (i % 4) * 0.12}">${'·*.:'[i % 4]}</span>`).join('') + '<span class="rm-caret">▍</span>';
  }
  function mere() {
    const rows = [];
    for (let r = 0; r < 5; r++) {
      let s = '';
      for (let c = 0; c < 110; c++) s += (c * 7 + r * 3) % 11 === 0 ? ' ' : String((c + r * 2) % 10);
      rows.push(s);
    }
    $('.rm-mere').innerHTML = `<span class="rm-falls">‖</span><span class="rm-ember">•</span><pre>${rows.join('\n')}</pre>`;
  }

  function enterShot(i) {
    const shot = shots[i];
    el.dataset.shot = shot.name;
    const info = { index: i, variant, duration: shot.end - shot.start, mode };
    if (shot.name === 'lantern') $('.rm-lantern-glyph').textContent = '(@)';
    onBeat?.(shot, info);
    bus.emit('beat', { shot, ...info });
    if (shot.name === 'crane' || shot.name === 'title-card') {
      cancelLetters.push(transliterate($('.rm-intro-n1'), site.name, { perLetter: shot.letterMs || 60, instant: shot.name === 'title-card', onLetter: (k, ch) => bus.emit('letter', { line: 0, index: k, ch }) }));
      const second = [site.role, site.city].filter(Boolean).join(' · ');
      const delay = shot.name === 'title-card' ? 0 : [...site.name].length * (shot.letterMs || 60) + 200;
      const tm = setTimeout(() => cancelLetters.push(transliterate($('.rm-intro-n2'), second, { perLetter: 30, instant: shot.name === 'title-card', onLetter: (k, ch) => bus.emit('letter', { line: 1, index: k, ch }) })), delay);
      cancelLetters.push(() => clearTimeout(tm));
      bus.emit('name');
    }
    if (shot.line) {
      const ln = $('.rm-folio-line');
      ln.textContent = shot.line; ln.hidden = false;
      onLine?.(shot.line, shot);
      bus.emit('line', { text: shot.line, ms: shot.lineMs, at: shot.folio });
      setTimeout(() => { ln.hidden = true; }, shot.lineMs || 1800);
    }
    if (shot.prompt) {
      const p = $('.rm-intro-prompt');
      p.textContent = shot.prompt; p.hidden = false;
      onPrompt?.(shot.prompt, shot);
      bus.emit('prompt', { text: shot.prompt, at: shot.folio });
    }
  }

  function frame(now) {
    if (!running) return;
    // clamp each step so a long frame (shader compile, tab switch) slows the
    // intro instead of skipping shots
    t += Math.min(0.25, Math.max(0, (now - last) / 1000));
    last = now;
    let i = shots.findIndex((s) => t >= s.start && t < s.end);
    if (i === -1 && t >= duration) return finish(false);
    if (i !== -1 && i !== beat) { for (let k = beat + 1; k <= i; k++) enterShot(k); beat = i; }
    if (i !== -1) {
      const s = shots[i];
      const local = (t - s.start) / (s.end - s.start);
      onFrame?.(s, local, t);
      bus.emit('frame', { shot: s, local, t });
    }
    el.style.setProperty('--rm-intro-t', (t / Math.max(duration, 0.001)).toFixed(3));
    raf = requestAnimationFrame(frame);
  }

  function finish(skipped) {
    if (finished) return;
    finished = true; running = false;
    cancelAnimationFrame(raf);
    cancelLetters.forEach((c) => c());
    removeEventListener('keydown', onKey, true);
    // the end state of shot 6, reached by a 0.6 s ink-wash dissolve
    const end = SHOTS[SHOTS.length - 1];
    const info = { skipped, variant, endShot: end };
    if (skipped) { onBeat?.(end, { index: SHOTS.length - 1, variant, skipped: true, cut: true, mode }); }
    bus.emit(skipped ? 'skip' : 'end', info);
    el.classList.add('rm-intro-out');
    const reduce = variant === 'reduced';
    setTimeout(() => { el.remove(); bus.emit('done', info); resolveDone(info); }, reduce ? 300 : 600);
  }

  function onKey(e) {
    if (!running) return;
    if (e.key === 'Escape' || (e.key === 'Enter' && !e.target.closest?.('a'))) {
      e.preventDefault(); e.stopPropagation(); finish(true);
    }
  }

  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-rm-skip]')) return finish(true);
    if (mode === 'dom' && !e.target.closest('a, button')) finish(true); // tap anywhere
  });

  return {
    el, shots, duration, variant, on: bus.on, done,
    get time() { return t; },
    get running() { return running; },
    play() {
      if (variant === 'none') { finished = true; const info = { skipped: true, variant, endShot: SHOTS.at(-1) }; bus.emit('done', info); resolveDone(info); return done; }
      root.appendChild(el);
      if (mode === 'dom') { motes(); mere(); }
      addEventListener('keydown', onKey, true);
      running = true; last = performance.now(); t = 0;
      // the skip control is focusable from frame 1, visible from 0.3 s
      setTimeout(() => el.classList.add('rm-intro-skip-in'), 300);
      raf = requestAnimationFrame(frame);
      return done;
    },
    skip: () => finish(true),
    // jump the clock (testing / scrubbing)
    seek(sec) { t = sec; last = performance.now(); },
  };
}

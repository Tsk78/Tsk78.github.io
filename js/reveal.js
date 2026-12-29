// The world's ease-in under the loading screen's exit (js/loader.js): the
// loader fades out over the world while the camera starts a little further
// back and higher and glides into its own shot; the HUD fades in after.
//
// arm(loader) starts it. The world then draws its first frames under the
// still-opaque loader, the camera already at its starting mark, and only once
// those frames come at a steady pace (or after two, on a very slow device)
// does the loader get .done and begin its exit. So the cross-fade
// never lands on a world that is still compiling or uploading its first
// frame, and the glide starts from the frame the fade starts on.
//
// Everything runs on the world's frames, not the wall clock: each frame moves
// it on by its own time but never more than 0.1 s, so slow frames stretch the
// cross-fade out instead of skipping it (never slower than half speed). The
// camera offset is put on just before the frame is drawn and taken off right
// after, so it never fights whatever drives the camera (the intro, the chase
// camera, the rig). Nothing here loads or compiles anything.
//   const reveal = makeReveal(camera, { back: 2.2 });
//   reveal.arm(loaderEl);                             // when the world is ready
//   reveal.before(); composer.render(dt); reveal.after();
//   reveal.finished.then(...)                         // the loader is gone
export function makeReveal(camera, { back = 2, up = 0.35, still = matchMedia('(prefers-reduced-motion: reduce)').matches } = {}) {
  let on = false, warm = false, k = 0, last = 0, t0 = 0, dz = 0, dy = 0, el = null;
  let armAt = 0, frames = 0, prevAt = 0, gaps = [], safety = 0, finish = () => {};
  const finished = new Promise((r) => { finish = r; });
  const HOLD = still ? 0.1 : 0.5, FADE = still ? 0.6 : 2.0;   // s: the glyphs lift first, then the cross-fade
  const MOVE = still ? 0 : HOLD + FADE + 1.6;
  const ease = (x) => x * x * (3 - 2 * x);
  // the loader's exit starts: .done (js/loader.js lifts the glyphs apart), the HUD's fade-in queued
  const go = () => {
    if (!warm) return;
    warm = false; clearTimeout(safety);
    if (el) { el.classList.add('done'); el.style.transition = 'none'; el.style.opacity = '1'; }
    if (!still) {
      document.body.classList.add('world-in');
      setTimeout(() => document.body.classList.remove('world-in'), (MOVE + 2.5) * 1000);
    }
    window.__revealAt = { at: Math.round(performance.now()), frames, waited: Math.round(performance.now() - armAt) };
  };
  const end = () => { if (el) { el.remove(); el = null; } finish(); };
  return {
    finished,
    arm(loader) {
      if (on) return;
      on = true; warm = true; armAt = performance.now();
      el = loader && loader.isConnected ? loader : null;
      // (if the world never draws, the loader still goes)
      safety = setTimeout(() => { go(); setTimeout(end, (HOLD + FADE) * 1000 + 400); }, 10000);
    },
    // (the old entry: the loader already has .done)
    start(loader) { this.arm(loader); go(); },
    before() {
      dz = dy = 0;
      if (!on) return;
      const now = performance.now();
      if (warm) {
        // count the world's frames under the loader: four, the last two quick, or two after 1.5 s (a slow device)
        frames++;
        if (prevAt) gaps.push(now - prevAt);
        prevAt = now;
        const quick = gaps.length >= 2 && gaps.slice(-2).every((g) => g < 120);
        if ((frames >= 4 && quick) || (frames >= 2 && now - armAt > 1500)) go();
      } else {
        if (!t0) last = t0 = now;   // (counted from the frame the exit starts on)
        k += Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
        k = Math.max(k, (now - t0) / 2000);   // (but never slower than half speed: a very slow device isn't kept waiting)
        if (el) {
          const f = Math.min(1, Math.max(0, (k - HOLD) / FADE));
          el.style.opacity = String(1 - ease(f));
          if (f >= 1) end();
        }
      }
      if (!MOVE || k >= MOVE) return;
      const e = 1 - ease(Math.pow(Math.min(1, k / MOVE), 0.75));   // a soft start, quickest early in the fade, settling slowly
      dz = back * e; dy = back * up * e;
      camera.translateZ(dz); camera.translateY(dy); camera.updateMatrixWorld();
    },
    after() {
      if (!dz && !dy) return;
      camera.translateY(-dy); camera.translateZ(-dz); camera.updateMatrixWorld();
      dz = dy = 0;
    },
  };
}

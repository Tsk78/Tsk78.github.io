// The world's ease-in under the loading screen's exit (js/loader.js): the
// loader fades out over the world while the camera starts a little further
// back and higher and glides into its own shot; the HUD fades in after.
// Both run on the world's frames, not the wall clock: each frame moves them
// on by its own time but never more than 0.2 s, so slow first frames stretch
// the cross-fade out instead of skipping it (up to twice as long). The camera offset is put on just before the frame is
// drawn and taken off right after, so it never fights whatever drives the
// camera (the intro, the chase camera, the rig). Nothing here loads or
// compiles anything.
//   const reveal = makeReveal(camera, { back: 2.2 });
//   reveal.start(loaderEl);                           // when #loader gets .done
//   reveal.before(); composer.render(dt); reveal.after();
export function makeReveal(camera, { back = 2, up = 0.35, still = matchMedia('(prefers-reduced-motion: reduce)').matches } = {}) {
  let on = false, k = 0, last = 0, t0 = 0, dz = 0, dy = 0, el = null;
  const HOLD = still ? 0.1 : 0.6, FADE = still ? 0.6 : 1.6;   // s: the glyphs lift first, then the cross-fade
  const MOVE = still ? 0 : HOLD + FADE + 0.7;
  const ease = (x) => x * x * (3 - 2 * x);
  return {
    start(loader) {
      if (on) return;
      on = true;
      if (loader && loader.isConnected) { el = loader; el.style.transition = 'none'; el.style.opacity = '1'; }
      if (!still) {
        document.body.classList.add('world-in');
        setTimeout(() => document.body.classList.remove('world-in'), (MOVE + 2.5) * 1000);
      }
    },
    before() {
      dz = dy = 0;
      if (!on) return;
      const now = performance.now();
      if (!t0) last = t0 = now;   // (counted from the world's first frame, whatever it took to get there)
      k += Math.min(0.2, Math.max(0, (now - last) / 1000)); last = now;
      k = Math.max(k, (now - t0) / 2000);   // (but never slower than half speed: a very slow device isn't kept waiting)
      if (el) {
        const f = Math.min(1, Math.max(0, (k - HOLD) / FADE));
        el.style.opacity = String(1 - ease(f));
        if (f >= 1) { el.remove(); el = null; }
      }
      if (!MOVE || k >= MOVE) return;
      const e = (1 - k / MOVE) ** 3;   // ease out: quick to start, settling softly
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

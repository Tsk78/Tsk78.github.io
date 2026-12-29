// The world's ease-in under the loading screen's exit (js/loader.js): while
// the glyph book lifts apart and fades, the camera starts a little further
// back and higher and glides into its own shot, and the HUD fades in after.
// The offset is put on just before the frame is drawn and taken off right
// after, so it never fights whatever drives the camera (the intro, the chase
// camera, the rig). Nothing here loads or compiles anything.
//   const reveal = makeReveal(camera, { back: 2.2 });
//   reveal.start();                                  // when #loader gets .done
//   reveal.before(); composer.render(dt); reveal.after();
export function makeReveal(camera, { back = 2, up = 0.35, still = matchMedia('(prefers-reduced-motion: reduce)').matches } = {}) {
  let t0 = 0, dur = 0, dz = 0, dy = 0;
  return {
    start() {
      if (t0) return;
      t0 = performance.now();
      dur = (window.__loaderOutMs || 1500) + 700;
      if (!still) {
        document.body.classList.add('world-in');
        setTimeout(() => document.body.classList.remove('world-in'), dur + 1600);
      }
    },
    before() {
      dz = dy = 0;
      if (!t0 || still) return;
      const k = Math.min(1, (performance.now() - t0) / dur);
      if (k >= 1) return;
      const e = (1 - k) ** 3;   // ease out: quick to start, settling softly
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

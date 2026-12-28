// Warm-up behind the loading screen, for both worlds (js/main.js,
// runemere/js/main.js). Everything the first frames would otherwise do on the
// spot is done here first, in small pieces with a frame between them, so the
// loader's glyphs keep moving and the first frame anyone sees has nothing
// left to do:
//   1 every texture uploaded, a few per frame
//   2 every material's shaders compiled, a chunk of the scene per frame, plus
//     the variants the glyph pass draws with (its mask materials, no fog)
//   3 every program linked, a few per frame (a driver without parallel
//     compiling links at first use, which would otherwise all land at once)
//   4 the scene drawn through the glyph pass in about twelve parts with
//     nothing culled, so the colour, mask and shadow passes meet every object
//     (shadow-depth programs, texture binds, the driver's own first-draw work)
// The caller then draws a couple of ordinary frames and lifts the loader.
// after the next frame (or 50 ms in a hidden tab, where frames stop)
export const nextFrame = () => new Promise((r) => { let done = false; const go = () => { if (!done) { done = true; setTimeout(r, 0); } }; requestAnimationFrame(go); setTimeout(go, 50); });

const BUDGET = 12;   // ms of work between frames

// the glyph pass draws the scene a second time with mask materials swapped
// in and no fog (js/ascii.js render): compile those variants as well
export function maskVariants(renderer, scene, camera, ascii) {
  if (!ascii.swaps) return;
  const fog = scene.fog, saved = ascii.swaps.map((m) => m.material);
  scene.fog = null;
  ascii.swaps.forEach((m) => { if (m.userData.maskMat) m.material = m.userData.maskMat; });
  try { renderer.compile(scene, camera); } catch (e) { /* compiled when drawn */ }
  ascii.swaps.forEach((m, i) => { m.material = saved[i]; });
  scene.fog = fog;
}

// report(k): 0..1 through the warm-up; target: a render target the glyph
// pass may draw into (the composer's); deadline: a performance.now() time
// (the load cap) after which the rest is skipped, to happen at first use
export async function warmUp({ renderer, scene, camera, ascii, extra = [], target = null, report = () => {}, deadline = Infinity }) {
  const t = performance.now(), log = [];
  const late = () => performance.now() > deadline;
  let tick = performance.now();
  const yieldIf = async (k) => { if (performance.now() - tick > BUDGET) { report(k); await nextFrame(); tick = performance.now(); } };
  scene.updateMatrixWorld(true);
  ascii.collect();

  // 1 textures
  const texs = new Set(), add = (v) => { if (v && v.isTexture && !v.isRenderTargetTexture) texs.add(v); };
  const mats = new Set();
  for (const root of [scene, ...extra]) root.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) if (m) mats.add(m); });
  for (const m of [...mats, ...Object.values(ascii.maskMats || {})]) {
    for (const k in m) add(m[k]);
    if (m.uniforms) for (const k in m.uniforms) add(m.uniforms[k] && m.uniforms[k].value);
  }
  let n = 0;
  for (const tx of texs) {
    if (late()) break;
    try { renderer.initTexture(tx); } catch (e) { /* uploaded at first use instead */ }
    await yieldIf(0.3 * ++n / texs.size);
  }
  log.push(['textures', texs.size, Math.round(performance.now() - t)]);

  // 2 shaders: the scene in chunks (big groups, such as the landmarks or the
  // scenery, by their children), then the effect scenes and the mask variants
  const count = (o) => { let c = 0; o.traverse((m) => { if (m.isMesh || m.isPoints) c++; }); return c; };
  const chunks = [];
  for (const c of scene.children) { if (c.children.length > 1 && count(c) > 40) chunks.push(...c.children); else chunks.push(c); }
  for (let i = 0; i < chunks.length && !late(); i++) {
    try { renderer.compile(chunks[i], camera, scene); } catch (e) { /* compiled when drawn */ }
    await yieldIf(0.3 + 0.2 * i / chunks.length);
  }
  if (!late()) {
    for (const x of extra) { try { renderer.compile(x, camera, scene); } catch (e) { /* compiled when drawn */ } await yieldIf(0.5); }
    maskVariants(renderer, scene, camera, ascii);
    try { await renderer.compileAsync(scene, camera); } catch (e) { /* compiled when drawn */ }
  }
  log.push(['compiled', renderer.info.programs.length, Math.round(performance.now() - t)]);

  // 3 link
  for (const pr of renderer.info.programs) {
    if (late()) break;
    try { pr.getUniforms(); } catch (e) { /* reported when drawn */ }
    await yieldIf(0.6);
  }
  log.push(['linked', Math.round(performance.now() - t)]);
  report(0.6); await nextFrame(); tick = performance.now();

  // 4 draw: lights stay on throughout (their count is part of every program)
  const hasLight = (o) => { let l = false; o.traverse((m) => { if (m.isLight) l = true; }); return l; };
  const toggled = chunks.filter((c) => c.visible && !hasLight(c));
  const culled = [];
  scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
  toggled.forEach((c) => { c.visible = false; });
  try {
    // in about twelve parts of similar size, a frame between whenever the budget is spent
    const sizes = toggled.map((c) => Math.max(1, count(c))), total = sizes.reduce((a, b) => a + b, 0);
    const parts = [];
    for (let i = 0, acc = 0, cur = []; i < toggled.length; i++) {
      cur.push(toggled[i]); acc += sizes[i];
      if (acc >= total / 12 || i === toggled.length - 1) { parts.push(cur); cur = []; acc = 0; }
    }
    for (let g = 0; g < parts.length && !late(); g++) {
      parts[g].forEach((c) => { c.visible = true; });
      renderer.shadowMap.needsUpdate = true;
      const d0 = performance.now();
      try { ascii.render(renderer, target); } catch (e) { console.warn('[warm-up] draw', e); }
      log.push(['draw', parts[g].length, Math.round(performance.now() - d0)]);
      parts[g].forEach((c) => { c.visible = false; });
      await yieldIf(0.6 + 0.4 * (g + 1) / parts.length);
    }
  } finally {
    toggled.forEach((c) => { c.visible = true; });
    for (const o of culled) o.frustumCulled = true;
    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(null);
  }
  return { ms: Math.round(performance.now() - t), cut: late(), textures: texs.size, chunks: chunks.length, programs: renderer.info.programs.length, log };
}

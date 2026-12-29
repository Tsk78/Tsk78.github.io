import * as THREE from 'three';

// Warm-up behind the loading screen, for both worlds (js/main.js,
// runemere/js/main.js). Everything the first frames would otherwise do on the
// spot is done here first, in small pieces with a frame between them, each
// heavy step drained from the GPU before the next (gpuIdle), each draw
// step followed by one of the loader's own frames (loaderTurn), so the
// loader's glyphs keep moving and the first frame anyone sees has nothing
// left to do:
//   1 every texture uploaded, one per frame
//   2 every material's shaders compiled, a chunk of the scene per frame, plus
//     the variants the glyph pass draws with (its mask materials, no fog),
//     in parallel where the driver can
//   3 every program linked, a few per frame (a driver without parallel
//     compiling links at first use, which would otherwise all land at once)
//   4 the scene drawn through the glyph pass in about forty parts with
//     nothing culled, so the colour, mask and shadow passes meet every object
//     (shadow-depth programs, texture binds, the driver's own first-draw work),
//     each pass clipped to a few pixels (tiny)
// The caller then draws a couple of ordinary frames and lifts the loader.
// after the next frame (or 50 ms in a hidden tab, where frames stop)
export const nextFrame = () => new Promise((r) => { let done = false; const go = () => { if (!done) { done = true; setTimeout(r, 0); } }; requestAnimationFrame(go); setTimeout(go, 50); });

const BUDGET = 6;   // ms of work between frames

// Wait until the GPU has finished what this page has asked of it so far.
// The loading screen draws in a worker (js/loader-book.js) but shares the
// GPU with this page: a burst of uploads, compiles or draws queued here holds
// its frames back until it is done. So each heavy step waits for the last to
// drain before it starts, and the loader gets the GPU in between (a WebGL2
// fence; without one, just the next frame).
export async function gpuIdle(renderer, cap = 400) {
  const gl = renderer.getContext();
  if (!gl.fenceSync) return nextFrame();
  const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!s) return nextFrame();
  gl.flush();
  const t = performance.now();
  try {
    while (gl.clientWaitSync(s, 0, 0) === gl.TIMEOUT_EXPIRED && performance.now() - t < cap) await new Promise((r) => setTimeout(r, 4));
  } finally { gl.deleteSync(s); }
}

// Hand the GPU to the loading screen for a frame. The loader draws in a
// worker (js/loader-book.js) and reports each frame it draws
// (window.__loaderFrame, js/loader.js); after a heavy step, wait until it has
// drawn one, so its motion never waits behind two of ours in a row. Up to
// 150 ms; nothing to wait for without the worker.
export async function loaderTurn(cap = 150) {
  if (window.__loaderMode !== 'book-worker' || !document.getElementById('loader')) return;
  const f0 = window.__loaderFrame || 0, t = performance.now();
  while ((window.__loaderFrame || 0) <= f0 && performance.now() - t < cap) await new Promise((r) => setTimeout(r, 8));
}

// Draw with every pass clipped to a few pixels (the canvas and each render
// target it meets, shadow maps included): the programs, the driver's own
// first-draw compiles, the texture binds and the state all happen as in a
// real frame, but the filling of pixels, the costly part on a software GPU and
// not free on a real one, almost doesn't. The next real frame draws every
// target in full (the shadow map is marked for it).
function tiny(renderer, draw) {
  const set = renderer.setRenderTarget, saved = new Map();
  renderer.setRenderTarget = function (rt, ...a) {
    if (rt && rt.scissor && !saved.has(rt)) { saved.set(rt, [rt.scissor.clone(), rt.scissorTest]); rt.scissor.set(0, 0, 2, 2); rt.scissorTest = true; }
    return set.call(this, rt, ...a);
  };
  const box = new THREE.Vector4(); renderer.getScissor(box); const test = renderer.getScissorTest();
  renderer.setScissor(0, 0, 2, 2); renderer.setScissorTest(true);
  try { draw(); } finally {
    renderer.setRenderTarget = set;
    for (const [rt, [sc, t]] of saved) { rt.scissor.copy(sc); rt.scissorTest = t; }
    renderer.setScissor(box); renderer.setScissorTest(test);
  }
}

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
  // after a step that loads the GPU (an upload, a compile, a draw): let it drain, then a frame
  // (turn: also let the loader draw a frame first; for the draws, the heaviest steps on the GPU)
  const settle = async (k, turn = false) => { report(k); await gpuIdle(renderer); if (turn) await loaderTurn(); await nextFrame(); tick = performance.now(); };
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
    await settle(0.3 * ++n / texs.size);   // one texture at a time
  }
  log.push(['textures', texs.size, Math.round(performance.now() - t)]);

  // 2 shaders: the scene in chunks (big groups, such as the landmarks or the
  // scenery, by their children), then the effect scenes and the mask variants
  const count = (o) => { let c = 0; o.traverse((m) => { if (m.isMesh || m.isPoints) c++; }); return c; };
  const chunks = [];
  for (const c of scene.children) { if (c.children.length > 1 && count(c) > 40) chunks.push(...c.children); else chunks.push(c); }
  for (let i = 0; i < chunks.length && !late(); i++) {
    // (compileAsync: in parallel where the driver can, KHR_parallel_shader_compile)
    const had = renderer.info.programs.length;
    try { await renderer.compileAsync(chunks[i], camera, scene); } catch (e) { /* compiled when drawn */ }
    // (a chunk that brought no new program cost nothing on the GPU: no need to wait for it)
    if (renderer.info.programs.length > had) await settle(0.3 + 0.2 * i / chunks.length); else await yieldIf(0.3 + 0.2 * i / chunks.length);
  }
  if (!late()) {
    for (const x of extra) { try { await renderer.compileAsync(x, camera, scene); } catch (e) { /* compiled when drawn */ } await settle(0.5); }
    maskVariants(renderer, scene, camera, ascii);
    await settle(0.5);
    try { await renderer.compileAsync(scene, camera); } catch (e) { /* compiled when drawn */ }
    await settle(0.5);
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
    // in about forty parts of similar size, one a frame, the loader drawing between them: each
    // part's first draws are the driver's own compiles (on a software GPU, most of a second each),
    // so the smaller the part, the shorter the loader's wait behind it
    const sizes = toggled.map((c) => Math.max(1, count(c))), total = sizes.reduce((a, b) => a + b, 0);
    const parts = [];
    for (let i = 0, acc = 0, cur = []; i < toggled.length; i++) {
      cur.push(toggled[i]); acc += sizes[i];
      if (acc >= total / 40 || i === toggled.length - 1) { parts.push(cur); cur = []; acc = 0; }
    }
    for (let g = 0; g < parts.length && !late(); g++) {
      parts[g].forEach((c) => { c.visible = true; });
      renderer.shadowMap.needsUpdate = true;
      const d0 = performance.now();
      try { tiny(renderer, () => ascii.render(renderer, target)); } catch (e) { console.warn('[warm-up] draw', e); }
      log.push(['draw', parts[g].length, Math.round(performance.now() - d0)]);
      parts[g].forEach((c) => { c.visible = false; });
      await settle(0.6 + 0.4 * (g + 1) / parts.length, true);   // one part a frame, each drained first, the loader drawing between
    }
  } finally {
    toggled.forEach((c) => { c.visible = true; });
    for (const o of culled) o.frustumCulled = true;
    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(null);
  }
  return { ms: Math.round(performance.now() - t), cut: late(), textures: texs.size, chunks: chunks.length, programs: renderer.info.programs.length, log };
}

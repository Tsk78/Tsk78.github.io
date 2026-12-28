# The loading screen holds until the world is ready

Request: "smoothen the loading screen; only switch to 3D models when
everything is ready, with no visible lags and glitches."

## What changed

Both worlds now keep the glyph-swarm loader up until the whole world is in
and warmed up, then fade once into the finished world.

- **No stand-ins.** `js/lite.js` loads the full files straight away
  (`liteUrl()` returns the full URL and `upgrade()` does nothing). Runemere's
  landmarks load their manifest's `full` file. `?lite=1` brings back the old
  stand-in-then-upgrade path for comparison.
- **Runemere** (`runemere/js/main.js`): nothing renders while the loader is
  up. The ronin, every landmark (four downloads at a time, arch first, then
  nearest first), and the story and life modules all start at once. The
  loader waits for all of them, plus anything they fetch themselves (the
  folk's rig, the boat, the horse). It knows these through the default
  LoadingManager, so a module that adds a model later is waited for too.
  After that comes the warm-up, then the intro starts. Before this change the
  loader lifted once the arch and the ronin were in.
- **Main valley** (`js/main.js`): the props and building textures (about
  18 MB) start downloading as soon as the terrain is built. The loader now
  waits for them, then runs the warm-up. Before, they streamed in behind the
  intro. The synchronous `renderer.compile()` that ran just as the loader
  faded is gone.
- **Warm-up** (`js/warmup.js`, shared by both worlds) runs behind the loader:
  1. every texture is uploaded with `renderer.initTexture`;
  2. every material is compiled, a chunk of the scene at a time, including the
     variants the glyph pass draws with (mask materials, no fog);
  3. every program is linked with `getUniforms()`;
  4. the scene is drawn through the glyph pass in about twelve parts with
     nothing culled, so the shadow and mask passes meet every object;
  5. one or two normal frames are drawn.
  Each step yields to the browser (one frame) after 12 ms of work.
- **Smoothness.** Meshopt decoding runs in two workers
  (`MeshoptDecoder.useWorkers(2)`). Runemere's boot yields a frame between
  terrain, ground, water, grass and scenery, and places each landmark in its
  own task, a frame after its parse.
- **Honest progress.**
  - Runemere's stages: Raising the hills (0 to 0.12, the terrain and
    scenery); Raising the halls (0.12 to 0.8, bytes of every file, using each
    landmark's real size from its progress events); Lighting the runes (0.8 to
    0.94, uploading and compiling); Waking the ronin (0.94 to 1, drawing).
  - Main valley stages: Painting the sky; Growing the grass; Waking the
    knight; Dressing the valley (files in, then the warm-up).
  - The loader's snippets (`js/loader.js`, `js/loader-classic.js`) describe
    these steps.
  - Bug fixed: the main valley's file-count `manager.onProgress` used to push
    `__loadP` to 1 within two seconds.
- **Safety.**
  - A hard cap, `LOAD_CAP` = 45 s from navigation (`?loadcap=N`), covers both
    the downloads and the warm-up. When it passes, the world opens with
    whatever has arrived.
  - In Runemere, a late landmark is compiled out of sight and then rises out
    of the ground over 0.9 s (`growIn`). In the main valley the late props
    stream in behind the intro with the old progress chip.
  - The "Taking a while?" button now appears after 18 s, up from 12 s.
  - Reduced motion, `?loader=classic`, `?shape=`, the service worker
    (VERSION `rm-2026-12-28-load`) and the main-site to Runemere crossing all
    work.
  - `runemere/prefetch.json` now lists the full models.

## Measurements

Test setup: headless Chromium with SwiftShader (software WebGL, about 1 fps,
and it does not support `KHR_parallel_shader_compile`), on a local server.
Phone is 390x844 and desktop is 1280x720. Times are seconds from navigation.

The "before" runs use b10983d; the "after" runs use this branch. The "after"
runs use `?loadcap=300` so the full ready path is measured: on SwiftShader the
warm-up alone takes 15 to 35 s. A real GPU does the same work in a fraction
of that, but this machine has no real GPU to measure it on.

| run | loader done | long tasks before reveal, n / max ms | long tasks after reveal, n / max ms | assets fetched after reveal | mesh subtrees added after reveal | programs at reveal -> +60 s |
|---|---|---|---|---|---|---|
| Runemere phone, before | 22.6 | 20 / 6453 | 78 / 14326 | 8 | 56 | 74 -> 184 |
| Runemere phone, after | 39.2 | 65 / 6489 | 132 / 1114 | 0 | 0 | 136 -> 136 |
| Runemere desktop, before | 41.1 | 20 / 7548 | 35 / 12959 | 4 | 53 | 75 -> 157 |
| Runemere desktop, after | 44.2 | 70 / 6113 | 43 / 2902 | 0 | 0 | 140 -> 140 |
| Runemere `?intro=0` phone, before | 19.4 | 18 / 5543 | 83 / 15347 | 9 | 57 | 84 -> 227 |
| Runemere `?intro=0` phone, after | 37.3 | 34 / 5925 | 140 / 732 | 0 | 0 | 136 -> 136 |
| Runemere phone 4 Mbps, before | 23.0 | 21 / 4476 | 95 / 17123 | 8 | 56 | 75 -> 190 |
| Runemere phone 4 Mbps, after (default 45 s cap) | 59.8 | 53 / 7965 | 121 / 832 | 0 | 0 | 131 -> 131 |
| Runemere phone 4 Mbps, `?loadcap=20` (the cap path) | 23.8 | 9 / 9784 | 117 / 16920 | 1 | 4 landmarks, rising in | 64 -> 118 |
| Main phone, before | 3.1 | 10 / 743 | 38 / 19092 | 20 | 42 | 100 -> 120 |
| Main phone, after | 40.2 | 90 / 7737 | 33 / 5659 | 0 | 0 | 163 -> 164 |
| Main desktop, before | 4.5 | 16 / 1805 | 22 / 23840 | 20 | 46 | 41 -> 126 |
| Main desktop, after | 45.4 | 125 / 8327 | 20 / 24375 | 0 | 0 | 172 -> 173 |

- **When the world is complete.**
  - Before, Runemere was still incomplete at the end of the runs: the Moonring
    and Beacon Keep were still loading at 85 to 125 s, and the last fetch
    finished at 99 to 109 s.
  - Before, the main valley's last props arrived at 75 s on the phone and
    163 s on the desktop.
  - After, both worlds are complete when the loader lifts.
- **Network.**
  - Runemere now downloads 9.0 MB before it opens, against 3.1 MB before for
    the arch and the ronin.
  - Unthrottled, every file is in by 3.4 s.
  - At 4 Mbps every file is in by 24.5 s, and the progress bar rises steadily
    with the bytes (0.25 at 8 s, 0.5 at 15 s, 0.78 at 24 s).
  - Everything after that point in the "loader done" column is SwiftShader
    drawing the warm-up.
- **Main valley time to first view.** This is the real cost: about 24 MB
  must arrive before it opens, so a slow line reaches the 45 s cap.
- **Long tasks after reveal.**
  - Runemere: the worst drops from 13 to 17 s to 0.7 to 2.9 s. What remains
    is SwiftShader drawing frames; no compiles happen after reveal.
  - Main valley: the remaining 5 to 24 s long tasks are its SwiftShader frame
    cost at desktop quality. They were there before as well, and it compiles
    one program after reveal (the blade trail, made on demand).
- **Long tasks before reveal.** There are more of them, because the
  warm-up's draws land behind the loader. That is the point of the change.
  They are shorter on a real GPU, and the swarm loader moves in its vertex
  shader, so it steps rather than freezes.
- **Errors.** No page errors in any run. Other runs were also clean: the
  classic loader (both worlds), `?shape=keep` with reduced motion, `?lite=1`,
  the service worker on and a second, cached visit, and the main site to
  Runemere crossing.

## Screenshots

These were taken 3 s after the reveal and 60 s later. The world is the same
in both, apart from animation:

- Runemere: `ready-rm-phone-before-*.jpg` and `ready-rm-phone-after-*.jpg`
  (`?intro=0`). Most landmarks are off screen from the arch; the logs above
  show the pop-ins.
- The cap path: `ready-rm-phone-cap-*.jpg`.
- Main valley: `ready-main-phone-*.jpg`. These are taken mid-intro, so each
  pair shows a different shot.

## What is left

- In the main valley's cap path the late props and building textures still
  appear without a fade. Only Runemere's landmarks rise in.
- On SwiftShader one warm-up draw can take 10 s or more, so the cap can
  overshoot by that much. The cap is checked between steps.
- The main valley opens later by design. If that is too slow for phones, the
  props alone (about 11 MB) could stream in behind the intro again.

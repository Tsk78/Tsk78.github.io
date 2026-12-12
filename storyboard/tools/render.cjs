// Renders every storyboard key frame from the real scene.
//   cd <repo> && python3 -m http.server 8765 &
//   node storyboard/tools/render.cjs            (all frames)
//   node storyboard/tools/render.cjs s1 s5      (only frames whose id starts with these)
// Frames land in storyboard/frames/. Uses the preinstalled Playwright/Chromium.
const { chromium } = require('playwright');
const path = require('path');

const OUT = path.join(__dirname, '..', 'frames');
const URL = process.env.HARNESS || 'http://localhost:8765/storyboard/tools/harness.html';
const PI = Math.PI;

// knight marks: where he lies (feet), where he stands to pull the sword
const LIE = { x: 0.8, z: 27.2, yaw: PI };
const PULL = { x: 0, z: 24.0, yaw: PI };
const HEAD = [0, 0.35, 1.8];                 // helm, relative to his feet when lying
const add = (a, b) => a.map((v, i) => v + b[i]);

const SKIP = '<div class="pill">Click or press any key to skip</div>';
const HUD = (o) => `<div style="opacity:${o}"><div class="brand"><h1>TSK78</h1><p>Suraj &middot; projects realm</p></div>
  <div class="hud"><i>Projects</i><i>About</i><i>Night</i><i>Colour</i></div>
  <div class="pill">Click or WASD to walk &middot; Shift to run &middot; walk to a building to open it</div></div>`;

// the POV camera aims where the light is: moon by night, open sky by day,
// the low sun on the horizon at dawn and dusk
const SKY = {
  night: { look: [-0.12, 0.6, -0.8], roll: 0.12, fov: 60, fx: { fireflies: 1 } },
  day: { look: [-0.45, 0.55, 0.7], roll: -0.1, fov: 58, fx: { clouds: 1, petals: 1 } },
  dawn: { look: [0.85, 0.46, -0.42], roll: 0.12, fx: { clouds: 1 } },
  dusk: { look: [-0.85, 0.46, -0.42], roll: -0.12, fx: { clouds: 1 } },
};
const local = { night: { fireflies: 1 }, day: { petals: 1 }, dawn: {}, dusk: {} };

function frames(time) {
  const T = time[0].toUpperCase() + time.slice(1);
  return [
    { id: `s1-sky-${time}`, label: `1 / What he sees  0.0-2.6 s`, sub: `${T}. POV from the helm, wide (fov 50-60), slow roll`,
      time, knight: { ...LIE, pose: 'lie', sword: 'none' }, fx: SKY[time].fx,
      cam: { pos: HEAD, look: add(HEAD, SKY[time].look), fov: SKY[time].fov || 50, roll: SKY[time].roll }, ui: SKIP },
    { id: `s2-reveal-${time}`, label: `2 / Reveal  2.6-4.6 s`, sub: `${T}. High angle over his head, craning up 1.8 m to 3 m. The sword glints; he turns his head`,
      time, knight: { ...LIE, pose: 'lieLook', sword: 'none' }, fx: { ...local[time], glint: true },
      cam: { pos: [0.3, 3.3, 2.9], look: [-0.1, 0.0, -0.15], fov: 56 }, ui: SKIP },
    { id: `s3-rise-${time}`, label: `3 / Rising  4.6-6.6 s`, sub: `${T}. Low side angle, knee height. Lie > sit up > kneel > stand (procedural)`,
      time, knight: { ...LIE, pose: 'sit', sword: 'none' }, fx: local[time],
      cam: { pos: [3.3, 0.8, 0.0], look: [0, 0.55, -0.1], fov: 35 }, ui: SKIP },
    { id: `s4-walk-${time}`, label: `4 / The walk  6.6-8.4 s`, sub: `${T}. Over the shoulder, tracking. Clip: andar`,
      time, knight: { x: 0.45, z: 25.7, yaw: PI + 0.25, clip: 'andar', clipT: 0.35, sword: 'stone' }, fx: { ...local[time], glint: true },
      cam: { pos: [1.9, 1.6, 2.3], look: [-0.7, 0.85, -2.6], fov: 38 }, ui: SKIP },
    { id: `s5-pull-${time}`, label: `5 / The pull  8.4-10.4 s`, sub: `${T}. Low hero angle across the stone. Sword comes free: flash, shake, cape gust`,
      time, knight: { ...PULL, clip: 'torcer', clipT: 0.45, sword: 'hand' }, fx: { ...local[time], flash: 0.55, flashLight: 0.5, gust: 1 },
      cam: { pos: [-1.3, 0.7, -3.4], look: [0, 1.2, 0], fov: 32 }, ui: SKIP },
    { id: `s6-sheathe-${time}`, label: `6 / Sheathe and hand-off  10.4-13.0 s`, sub: `${T}. High three-quarter back: reach over the right shoulder, then crane up and round into the follow view`,
      time, knight: { ...PULL, pose: 'sheathe', sword: 'back' }, fx: local[time],
      cam: { pos: [1.6, 2.3, 3.8], look: [0, 1.25, 0], fov: 30 }, ui: SKIP },
  ];
}

const ALL = [
  ...frames('night'),
  // second looks at shots 3 and 5 for the night sequence
  { id: 's3b-kneel-night', label: '3b / Rising, beat 2  5.4-6.0 s', sub: 'Night. One knee down, pushing up off it (procedural kneel)',
    time: 'night', knight: { ...LIE, z: LIE.z - 0.2, pose: 'kneel', sword: 'none' }, fx: local.night,
    cam: { pos: [1.4, 0.8, -3.0], look: [0, 0.7, 0], fov: 35 }, ui: SKIP },
  { id: 's5a-grip-night', label: '5a / The pull, beat 1  8.4-9.5 s', sub: 'Night. Two hands on the hilt, leaning back (empurrar + grip pose)',
    time: 'night', knight: { ...PULL, clip: 'empurrar', clipT: 0.6, pose: 'grip', sword: 'stone' }, fx: { ...local.night },
    cam: { pos: [-1.3, 0.45, -3.3], look: [0, 1.15, 0], fov: 32 }, ui: SKIP },
  { id: 's6b-end-night', label: '6b / End state  13.0 s', sub: 'Night. Follow camera (offset 0, 13, 15.5), HUD and title in, control handed over',
    time: 'night', knight: { ...PULL, sword: 'back' }, fx: {},
    cam: { pos: [0, 14.0, 15.5], look: [0, 1.0, 0], fov: 35 }, ui: HUD(1) },
  ...frames('day'),
  ...frames('dawn').filter((f) => f.id.startsWith('s1')),
  ...frames('dusk').filter((f) => f.id.startsWith('s1')),
];

(async () => {
  const want = process.argv.slice(2);
  const list = want.length ? ALL.filter((f) => want.some((w) => f.id.startsWith(w))) : ALL;
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  p.on('pageerror', (e) => console.log('[page error]', e.message));
  await p.goto(URL);
  await p.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
  const err = await p.evaluate(() => window.__error);
  if (err) throw new Error(err);
  await p.evaluate(() => document.fonts.ready);
  for (const f of list) {
    const t0 = Date.now();
    await p.evaluate((s) => window.shot(s), f);
    await p.screenshot({ path: path.join(OUT, `${f.id}.png`) });
    console.log(`${f.id}  ${Date.now() - t0} ms`);
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

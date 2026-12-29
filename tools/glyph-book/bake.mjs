// Bakes the loading screen's scene packs (js/loader-book.js): points sampled
// off the world's own models, with their texture colour and a baked light,
// quantised to 5 bytes a point.
//   assets/loader/<world>-lo.bin   the first LO points of every scene (phones stop here)
//   assets/loader/<world>-hi.bin   HI more points of every scene (desktop)
// Format: "GBK1", uint32 header length, JSON header (padded to 4 bytes), then
// uint32 positions (x, y, z at 10 bits each inside header.box) and one byte
// per point: class << 5 | brightness (0..31). Classes: 0 stone, 1 wood,
// 2 foliage, 3 pale, 4 water, 5 lit, 6 rune, 7 the scene's animated part
// (header anim: spin about an axis, or falling petals). Header ext: the
// scene's half-width, height and half-depth.
// Run from the repo root with the site served on :8768:
//   python3 -m http.server 8768 &  node tools/glyph-book/bake.mjs
import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const LO = 4000, HI = 5000;
const BOX = [-1.5, 0, -1.0, 1.5, 1.9, 1.0];
const WORLDS = {
  runemere: [
    { id: 'waystone', name: 'the Waystone', models: [{ url: '/runemere/models/waystone.glb' }], yaw: 0 },
    { id: 'hearthstead', name: 'Hearthstead', models: [{ url: '/runemere/models/hearthstead.lite.glb' }], spinMesh: 'mill_wheel', yaw: 0 },
    { id: 'keep', name: 'Beacon Keep', models: [{ url: '/runemere/models/beacon_keep.lite.glb' }], yaw: 0 },
    { id: 'moonring', name: 'the Moonring', models: [{ url: '/runemere/models/moonring.lite.glb' }], yaw: 0, h: 1.3 },
    { id: 'koibridge', name: 'the Koi Bridge', models: [{ url: '/runemere/models/koi_bridge.lite.glb' }], yaw: 0, h: 1.2 },
    { id: 'chronicle', name: 'the Chronicle Tower', models: [{ url: '/runemere/models/chronicle_tower.lite.glb' }], yaw: 0 },
    { id: 'boat', name: 'a lantern boat', models: [{ url: '/runemere/models/life/boat.glb' }], extra: 'lantern', yaw: 0, h: 1.1 },
    { id: 'tree', name: 'a blossom tree', proc: 'tree', h: 1.75 },
  ],
  valley: [
    { id: 'arch', name: 'the Waystone Arch', models: [{ url: '/assets/waystone/waystone.glb' }], yaw: 0 },
    { id: 'sword', name: 'the sword in the stone', models: [{ url: '/assets/real/boulder_01.glb' }], extra: 'sword', yaw: 0, h: 1.75 },
    { id: 'lantern', name: 'a wayside lantern', models: [{ url: '/assets/real/wooden_lantern_01.glb' }], yaw: 0, h: 1.6 },
    { id: 'koibridge', name: 'the Koi Bridge', models: [{ url: '/runemere/models/koi_bridge.lite.glb' }], yaw: 0, h: 1.2 },
    { id: 'boat', name: 'a lantern boat', models: [{ url: '/runemere/models/life/boat.glb' }], extra: 'lantern', yaw: 0, h: 1.1 },
    { id: 'knight', name: 'the knight', models: [{ url: '/assets/knight/knight.glb' }], yaw: 0, h: 1.8 },
    { id: 'tree', name: 'a blossom tree', proc: 'tree', h: 1.75 },
  ],
};
// yaw tweaks from the command line: node bake.mjs runemere keep=40 ...
const only = process.argv[2];
const tweaks = Object.fromEntries(process.argv.slice(3).map((a) => a.split('=')).map(([k, v]) => [k, +v]));

const q = (v, a, b) => Math.max(0, Math.min(1023, Math.round((v - a) / (b - a) * 1023)));
function pack(scenes, key, from, n) {
  const header = { v: 1, box: BOX, scenes: scenes.map((s) => ({ id: s.id, name: s.name, n, anim: s.anim, ext: s.ext })) };
  let js = Buffer.from(JSON.stringify(header));
  const pad = (4 - (js.length % 4)) % 4; js = Buffer.concat([js, Buffer.alloc(pad, 32)]);
  const total = n * scenes.length, pos = new Uint32Array(total), col = new Uint8Array(total);
  let i = 0;
  for (const s of scenes) for (let k = from; k < from + n; k++, i++) {
    const p = s.pts.slice(k * 5, k * 5 + 5);
    pos[i] = (q(p[0], BOX[0], BOX[3]) | (q(p[1], BOX[1], BOX[4]) << 10) | (q(p[2], BOX[2], BOX[5]) << 20)) >>> 0;
    col[i] = (p[3] << 5) | Math.max(0, Math.min(31, Math.round(p[4] * 31)));
  }
  const head = Buffer.alloc(8); head.write('GBK1', 0); head.writeUInt32LE(js.length, 4);
  return Buffer.concat([head, js, Buffer.from(pos.buffer), Buffer.from(col.buffer)]);
}

const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
pg.on('console', (m) => console.log('[page]', m.text()));
pg.on('pageerror', (e) => console.log('[page error]', e));
await pg.goto('http://localhost:8768/tools/glyph-book/bake.html');
await pg.waitForFunction(() => window.bakeReady);
fs.mkdirSync('assets/loader', { recursive: true });
for (const [world, list] of Object.entries(WORLDS)) {
  if (only && only !== world) continue;
  const scenes = [];
  for (const s of list) {
    const spec = { ...s, count: LO + HI, seed: 11 + scenes.length };
    if (tweaks[s.id] !== undefined) spec.yaw = tweaks[s.id];
    const r = await pg.evaluate((sp) => window.bake(sp), spec);
    console.log(world, s.id, r.pts.length / 5, 'points', r.anim ? JSON.stringify(r.anim) : '');
    scenes.push({ ...s, pts: r.pts, anim: r.anim || undefined, ext: r.ext });
  }
  const lo = pack(scenes, world, 0, LO), hi = pack(scenes, world, LO, HI);
  fs.writeFileSync(`assets/loader/${world}-lo.bin`, lo);
  fs.writeFileSync(`assets/loader/${world}-hi.bin`, hi);
  console.log(world, 'lo', lo.length, 'hi', hi.length);
}
await b.close();

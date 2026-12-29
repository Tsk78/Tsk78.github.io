// Bakes the loading screen's scene packs (js/loader-book.js): points sampled
// off the world's own models, by area over their surfaces plus a share along
// their creases, each with its albedo (texture colour, no light: the loader
// lights them) and its normal, quantised to 6 bytes a point.
//   assets/loader/<world>-lo.bin   the first LO points of every scene (phones stop here)
//   assets/loader/<world>-hi.bin   HI more points of every scene (desktop)
// Format "GBK2": the magic, uint32 header length, JSON header (padded to 4
// bytes), then per point a uint32 (x, y, z at 10 bits each inside header.box,
// bit 30 two-sided, bit 31 crease), then a byte of normal per point
// (octahedral, 16 x 16), then a byte per point: class << 5 | albedo (0..31).
// Classes: 0 stone, 1 wood, 2 foliage, 3 pale, 4 water, 5 lit, 6 rune, 7 the
// scene's animated part (header anim: spin about an axis). Header ext: the
// scene's half-width, height and half-depth.
// Run from the repo root with the site served on :8769 (or PORT=N):
//   python3 -m http.server 8769 &  node tools/glyph-book/bake.mjs
import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const LO = 5000, HI = 8500;
const BOX = [-1.5, 0, -1.0, 1.5, 1.9, 1.0];
const WORLDS = {
  runemere: [
    { id: 'waystone', name: 'the Waystone', models: [{ url: '/runemere/models/waystone.glb' }], yaw: 0 },
    { id: 'hearthstead', name: 'Hearthstead', models: [{ url: '/runemere/models/hearthstead.lite.glb' }], spinMesh: 'mill_wheel', yaw: 0 },
    { id: 'keep', name: 'Beacon Keep', models: [{ url: '/runemere/models/beacon_keep.lite.glb' }], yaw: 0 },
    { id: 'moonring', name: 'the Moonring', models: [{ url: '/runemere/models/moonring.lite.glb' }], yaw: 0, h: 1.3 },
    { id: 'chronicle', name: 'the Chronicle Tower', models: [{ url: '/runemere/models/chronicle_tower.lite.glb' }], yaw: 0 },
    // (the belfry and the rocks round it, above the water line, its bell lit and raised to hang over the broken
    // walls, where it is seen; the whole islet, underside and all, read as a hull)
    { id: 'bellisle', name: 'Bell Isle', models: [{ url: '/runemere/models/drowned_bell_isle.lite.glb', move: { bell: [0, 2.0, 0] } }], yaw: 2, cutY: 0, clip: [1.6, -0.6, 4.2], glowMesh: 'bell', boost: { bell: 2 }, edges: 0.22 },
    { id: 'tinker', name: 'the Tinker', models: [{ url: '/runemere/models/life/tinker.glb', map: '/runemere/models/life/tinker_1k.webp', noVC: true, clipFrom: '/assets/knight/body.glb', pose: 'parado' }], yaw: 0, h: 1.85, edges: 0.1 },
    { id: 'ronin', name: 'the ronin', models: [{ url: 'ronin' }], yaw: 0, h: 1.85, edges: 0.1 },
  ],
  valley: [
    { id: 'arch', name: 'the Waystone Arch', models: [{ url: '/assets/waystone/waystone.glb' }], yaw: 0 },
    { id: 'sword', name: 'the sword in the stone', models: [{ url: '/assets/real/boulder_01.glb' }], extra: 'sword', yaw: 0, h: 1.8 },
    { id: 'lantern', name: 'a wayside lantern', models: [{ url: '/assets/real/wooden_lantern_01.glb' }], yaw: 0, h: 1.7 },
    { id: 'ronin', name: 'the ronin', models: [{ url: 'ronin' }], yaw: 0, h: 1.85, edges: 0.1 },
    { id: 'horse', name: 'the horse', models: [{ url: '/assets/life/horse.glb' }], yaw: 70, h: 1.5, edges: 0.08 },
    { id: 'door', name: 'the castle door', models: [{ url: '/assets/real/large_castle_door.lite.glb' }], yaw: 0 },
    { id: 'boat', name: 'a lantern boat', models: [{ url: '/runemere/models/life/boat.glb' }], extra: 'lantern', yaw: 0, h: 1.2 },
    { id: 'firepit', name: 'the fire pit', models: [{ url: '/assets/real/stone_fire_pit.glb' }], yaw: 0, h: 1.0 },
  ],
};
// yaw tweaks from the command line: node bake.mjs runemere keep=40 ...
const only = process.argv[2];
const tweaks = Object.fromEntries(process.argv.slice(3).map((a) => a.split('=')).map(([k, v]) => [k, +v]));

const q = (v, a, b) => Math.max(0, Math.min(1023, Math.round((v - a) / (b - a) * 1023)));
function oct(x, y, z) {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; x /= l; y /= l; z /= l;
  if (z < 0) { const ox = x; x = (1 - Math.abs(y)) * Math.sign(ox || 1); y = (1 - Math.abs(ox)) * Math.sign(y || 1); }
  return Math.round((x * 0.5 + 0.5) * 15) | (Math.round((y * 0.5 + 0.5) * 15) << 4);
}
function pack(scenes, key, from, n) {
  const header = { v: 2, box: BOX, scenes: scenes.map((s) => ({ id: s.id, name: s.name, n, anim: s.anim, ext: s.ext })) };
  let js = Buffer.from(JSON.stringify(header));
  const pad = (4 - (js.length % 4)) % 4; js = Buffer.concat([js, Buffer.alloc(pad, 32)]);
  const total = n * scenes.length, pos = new Uint32Array(total), nrm = new Uint8Array(total), col = new Uint8Array(total);
  let i = 0;
  for (const s of scenes) for (let k = from; k < from + n; k++, i++) {
    const p = s.pts.slice(k * 9, k * 9 + 9);
    pos[i] = (q(p[0], BOX[0], BOX[3]) | (q(p[1], BOX[1], BOX[4]) << 10) | (q(p[2], BOX[2], BOX[5]) << 20) | ((p[8] & 1) << 30) | ((p[8] & 2) ? 1 << 31 : 0)) >>> 0;
    nrm[i] = oct(p[5], p[6], p[7]);
    col[i] = (p[3] << 5) | Math.max(0, Math.min(31, Math.round(p[4] * 31)));
  }
  const head = Buffer.alloc(8); head.write('GBK2', 0); head.writeUInt32LE(js.length, 4);
  return Buffer.concat([head, js, Buffer.from(pos.buffer), Buffer.from(nrm.buffer), Buffer.from(col.buffer)]);
}

const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
pg.on('console', (m) => console.log('[page]', m.text()));
pg.on('pageerror', (e) => console.log('[page error]', e));
await pg.goto(`http://localhost:${process.env.PORT || 8769}/tools/glyph-book/bake.html`);
await pg.waitForFunction(() => window.bakeReady);
fs.mkdirSync('assets/loader', { recursive: true });
for (const [world, list] of Object.entries(WORLDS)) {
  if (only && only !== world) continue;
  const scenes = [];
  for (const s of list) {
    const spec = { ...s, count: LO + HI, stages: [LO, HI], seed: 11 + scenes.length };
    if (tweaks[s.id] !== undefined) spec.yaw = tweaks[s.id];
    const r = await pg.evaluate((sp) => window.bake(sp), spec);
    console.log(world, s.id, r.pts.length / 9, 'points', r.anim ? JSON.stringify(r.anim) : '');
    scenes.push({ ...s, pts: r.pts, anim: r.anim || undefined, ext: r.ext });
  }
  const lo = pack(scenes, world, 0, LO), hi = pack(scenes, world, LO, HI);
  fs.writeFileSync(`assets/loader/${world}-lo.bin`, lo);
  fs.writeFileSync(`assets/loader/${world}-hi.bin`, hi);
  console.log(world, 'lo', lo.length, 'hi', hi.length);
}
await b.close();

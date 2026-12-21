// The Runemere map as data (plan §7). Plan coordinates: metres from the SW
// corner, x east, y north, z up. Mirrors tools/make_map.py of the plan, so the
// map, the plan and the world stay one geometry. Tune the valley here.
import * as THREE from 'three';

export const WORLD = { w: 480, h: 360 };
// how far the ground mesh runs past the playable area (rises into fells)
export const SKIRT = 140;

// plan (x, y, z) -> three.js (X, Y, Z) = (x, z, -y)
export const toWorld = (x, y, z = 0, out = new THREE.Vector3()) => out.set(x, z, -y);
export const toPlan = (v) => ({ x: v.x, y: -v.z, z: v.y });
// facing: plan compass degrees CCW from east = where the model's +Z points
export const facingToYaw = (deg) => THREE.MathUtils.degToRad(deg + 90);

export const LAKE = { cx: 250, cy: 170, rx: 95, ry: 60, level: 0 };
export const ISLE = { cx: 250, cy: 170, rx: 9, ry: 7, top: 2 };
export const POOL = { x: 300, y: 292, r: 9, level: 2 };
export const FALLS = { x: 300, yLip: 316, yFoot: 298, width: 8, lip: 52 };

// rivers: plan polylines from source to mouth, half width, flow speed (m/s)
export const RIVERS = {
  falls: { pts: [[300, 300], [300, 292], [292, 274], [284, 260], [276, 244], [268, 229], [264, 222]], hw: 3, flow: 1.6, carve: 4, cw: 9 },
  millrace: { pts: [[-60, 222], [0, 205], [35, 196], [70, 186], [105, 176], [130, 171], [156, 169], [162, 169]], hw: 2, flow: 0.9, carve: 3, cw: 8 },
  outflow: { pts: [[322, 134], [330, 128], [346, 116], [362, 104], [390, 88], [425, 74], [455, 64], [480, 58], [560, 42]], hw: 3.5, flow: 1.1, carve: 4, cw: 10 },
};

// gaussian hills: x, y, sx, sy, height (negative digs)
export const HILLS = [
  [0, 250, 55, 120, 18],      // western fells
  [70, 60, 34, 30, 6.5],      // waystone rise: hides the Mere from the arrival (§3.1)
  [410, 232, 34, 30, 17],     // moonring knoll
  [428, 124, 26, 34, 27],     // beacon headland
  [480, 200, 40, 90, 10],     // eastern downs
  [330, 291, 16, 12, -8],     // tower shelf carved into the scarp
  [300, 296, 9, 12, -30],     // plunge-pool bowl below the falls lip
];
export const RIDGE = { y0: 270, y1: 330, h: 58, wobble: 8, wobble0: 300, wobble1: 345 };

export const STOPS = {
  A: { name: 'Waystone Arch', section: 'arrival', x: 70, y: 60, z: 11 },
  B: { name: 'Hearthstead', section: 'about', x: 112, y: 182, z: 4 },
  C: { name: 'Guild Row', section: 'projects', x: 175, y: 262, z: 5 },
  D: { name: 'Chronicle Tower', section: 'chronicle', x: 330, y: 291, z: 13 },
  E: { name: 'The Moonring', section: 'skills', x: 410, y: 232, z: 22 },
  F: { name: 'Beacon Keep', section: 'contact', x: 428, y: 124, z: 33 },
};

// walk paths (§7.4): kind sets width and the ground's look
export const PATHS = {
  approach: { kind: 'flag', w: 2.8, pts: [[22, 8], [40, 28], [56, 44], [70, 60]] },
  pilgrim: { kind: 'flag', w: 2.8, pts: [[70, 60], [80, 92], [92, 125], [104, 158], [112, 182]] },
  mill: { kind: 'earth', w: 2.6, pts: [[112, 182], [122, 210], [140, 236], [160, 254]] },
  row: { kind: 'cobble', w: 5.5, pts: [] },       // the crescent, filled below
  falls: { kind: 'earth', w: 2.6, pts: [[198, 279], [225, 276], [255, 268], [284, 260], [304, 268], [320, 280], [330, 291]] },
  ridge: { kind: 'earth', w: 2.4, pts: [[330, 291], [352, 280], [374, 266], [394, 248], [410, 232]] },
  moon: { kind: 'earth', w: 2.4, pts: [[410, 232], [414, 204], [420, 176], [425, 150], [428, 124]] },
  lakeshore: { kind: 'earth', w: 2.2, pts: [[428, 124], [400, 104], [362, 104], [330, 96], [290, 92], [240, 88], [190, 84], [140, 76], [100, 68], [70, 60]] },
  jetty: { kind: 'earth', w: 2.0, pts: [[112, 182], [130, 179], [148, 176]] },
};
export const ROW = { cx: 178, cy: 230, r: 36 };
PATHS.row.pts = Array.from({ length: 23 }, (_, k) => {
  const a = THREE.MathUtils.degToRad(158 - k * 5);
  return [ROW.cx + ROW.r * Math.cos(a), ROW.cy + ROW.r * Math.sin(a)];
});
// Guild Row plots P1-P8 (plan x, y, outward angle in degrees)
export const PLOTS = Array.from({ length: 8 }, (_, i) => {
  const a = 152 - i * (100 / 7), r = THREE.MathUtils.degToRad(a);
  return { id: 'P' + (i + 1), x: ROW.cx + (ROW.r + 7) * Math.cos(r), y: ROW.cy + (ROW.r + 7) * Math.sin(r), angle: a };
});

// camera keys (§7.6): position (z above the ground), look-at (z absolute), fov 16:9 / 9:16
export const CAM_KEYS = {
  K0: { p: [55, 42, 2], at: [70, 60, 6], fov: [50, 64], note: 'intro crane, z 2 -> 12' },
  K1: { p: [78, 70, 9], at: [250, 170, 0], fov: [45, 60], note: 'the reveal through the arch' },
  K2: { p: [128, 152, 9], at: [112, 182, 4], fov: [42, 58], note: 'Hearthstead' },
  K3: { p: [195, 236, 10], at: [172, 266, 5], fov: [48, 62], note: 'Guild Row' },
  K4: { p: [278, 248, 6], at: [300, 304, 25], fov: [40, 55], note: 'Koi Bridge hero' },
  K5: { p: [310, 262, 20], at: [330, 291, 30], fov: [45, 60], note: 'Chronicle Tower' },
  K6: { p: [395, 205, 30], at: [428, 124, 40], fov: [45, 60], note: 'Moonring, moon over the keep' },
  K7: { p: [445, 100, 40], at: [428, 124, 56], fov: [45, 60], note: 'Beacon Keep' },
};
export const STOP_KEY = { A: 'K1', B: 'K2', C: 'K3', D: 'K5', E: 'K6', F: 'K7' };

// sightlines (§7.5): kept clear of tall props
export const SIGHTLINES = [
  [[70, 60], [428, 124]], [[70, 60], [300, 304]], [[175, 262], [250, 170]],
  [[330, 291], [250, 170]], [[410, 232], [428, 124]],
];

// ------------------------------------------------------------------ helpers
export function segDist(px, py, pts) {
  let best = 1e9, bt = 0, bi = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
    if (d < best) { best = d; bt = t; bi = i; }
  }
  return { d: best, i: bi, t: bt };
}
export const lakeD = (x, y) => Math.hypot((x - LAKE.cx) / LAKE.rx, (y - LAKE.cy) / LAKE.ry);
export const smooth = (e0, e1, v) => { const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

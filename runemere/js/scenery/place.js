// Where scenery may go. Every prop in runemere/js/scenery asks here first, so
// the walk stays clear: nothing on a path (or within a margin of it), in the
// water, inside a landmark's footprint or trigger, or on a sightline (geo.js).
// Plan coordinates throughout (x east, y north), as in geo.js.
import * as THREE from 'three';
import { WORLD, PATHS, SIGHTLINES, PLOTS, segDist } from '../geo.js';

// a small seeded generator, so the valley looks the same on every visit
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
export function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export const fbm = (x, y) => vnoise(x, y) * 0.6 + vnoise(x * 2.3 + 5.1, y * 2.3 - 2.7) * 0.4;

const PATH_LIST = Object.values(PATHS).filter((p) => p.pts.length > 1);
const _n = new THREE.Vector3();

export class Placer {
  constructor({ terrain, landmarks }) {
    this.terrain = terrain;
    // landmark keep-outs: the footprint (a generous circle round the slot) and the trigger
    this.keep = [];
    for (const s of landmarks ? landmarks.list : []) {
      const foot = { A: 9, B: 16, C: 46, D: 13, E: 16, F: 16, koi: 10, weir: 10, isle: 12, jetty: 8, pell: 9, ink: 18 }[s.id] ?? 10;
      this.keep.push({ x: s.plan ? s.plan.x : s.position.x, y: s.plan ? s.plan.y : -s.position.z, r: foot });
      if (s.trigger) this.keep.push({ x: s.trigger.pos.x, y: -s.trigger.pos.z, r: s.trigger.radius + 3 });
    }
    PLOTS.forEach((p) => this.keep.push({ x: p.x, y: p.y, r: 7 }));
  }
  inWorld(x, y, pad = 0) { return x > pad && x < WORLD.w - pad && y > pad && y < WORLD.h - pad; }
  height(x, y) { return this.terrain.heightPlan(x, y); }
  slope(x, y) { return 1 - this.terrain.normalAt(x, -y, _n).y; }
  // distance past the edge of the nearest path (negative: on it)
  pathGap(x, y) {
    let best = 1e9;
    for (const p of PATH_LIST) { const d = segDist(x, y, p.pts).d - p.w / 2; if (d < best) best = d; }
    return best;
  }
  wet(x, y, margin = 0.3) {
    const w = this.terrain.waterAt(x, -y);
    return w !== null && w > this.height(x, y) - margin;
  }
  nearWater(x, y, r) {
    for (let a = 0; a < 6.28; a += 1.05) if (this.wet(x + Math.cos(a) * r, y + Math.sin(a) * r)) return true;
    return false;
  }
  kept(x, y, extra = 0) { for (const k of this.keep) if (Math.hypot(x - k.x, y - k.y) < k.r + extra) return true; return false; }
  onSightline(x, y, w = 9) { for (const [a, b] of SIGHTLINES) if (segDist(x, y, [a, b]).d < w) return true; return false; }
  // the usual test: dry, off the paths by `path` metres, clear of landmarks
  // (inside the world only; the fells outside have no paths or landmarks)
  ok(x, y, { path = 2, tall = false, slope = 0.45, minH = 0.7, landmark = 0 } = {}) {
    if (this.height(x, y) < minH) return false;
    if (this.slope(x, y) > slope) return false;
    if (this.wet(x, y)) return false;
    if (this.inWorld(x, y, -14)) {
      if (this.pathGap(x, y) < path) return false;
      if (this.kept(x, y, landmark)) return false;
      if (tall && this.onSightline(x, y)) return false;
    }
    return true;
  }
}

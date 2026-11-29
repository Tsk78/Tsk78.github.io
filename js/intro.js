import { hsv } from './color.js';
import { STAND, BACK_A, backGrip, lerpPose } from './knight.js';
import { KS, STONE, STONE_TOP } from './world.js';

const E = {
  lin: (t) => t,
  io: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  out: (t) => 1 - (1 - t) ** 3,
  in: (t) => t * t,
  expo: (t) => (t === 1 ? 1 : 1 - 2 ** (-10 * t)),
  back: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; },
};

export const T = {
  revealEnd: 1.6,
  grip: 2.1,
  strainStart: 2.3,
  pull: 3.0,       // sword leaves the stone
  yank: 3.22,
  aloft: 3.5,
  twirlStart: 4.05,
  twirlEnd: 4.85,
  sheathStart: 5.0,
  sheathed: 5.45,
  zoomStart: 5.6,
  end: 6.9,
};

const P = (o) => ({ ...STAND, ...o });
const KNEEL = P({ hx: -2, hy: -34, lean: 0.18, ffx: 18, ffy: 0, fbx: -30, fby: 0, fba: 0.6, hfx: 24, hfy: -33, hbx: 14, hby: -36, head: 0.4, sw: Math.PI / 2, cape: 0.1 });
const GRIP = P({ hy: -55, lean: 0.22, ffx: 10, fbx: -12, hfx: 34, hfy: -75, hbx: 33, hby: -69, head: 0.2, sw: Math.PI / 2 });
const STRAIN = P({ ...GRIP, hy: -50, lean: -0.08, ffx: 14, fbx: -18, head: -0.1 });
const YANK = P({ hy: -58, lean: -0.18, ffx: 12, fbx: -14, hfx: 26, hfy: -117, hbx: 22, hby: -111, head: -0.25, sw: Math.PI / 2, cape: 0.5 });
const ALOFT = P({ hy: -57, lean: -0.08, ffx: 12, fbx: -12, hfx: 5, hfy: -140, hbx: 1, hby: -134, head: -0.45, sw: -Math.PI / 2, cape: 0.3 });
const ALOFT2 = P({ ...ALOFT, hy: -58, hfy: -142, hby: -136, cape: 0.2 });
const TWIRL = P({ hy: -54, lean: 0.06, ffx: 16, fbx: -14, hfx: 24, hfy: -96, hbx: -8, hby: -50, head: 0, sw: -Math.PI / 2 + 4 * Math.PI, cape: 0.6 });

const swA = BACK_A + 4 * Math.PI;
const sheathBase = P({ hy: -56, lean: 0, ffx: 7, fbx: -7, hbx: -6, hby: -52, head: 0.05, sw: swA, cape: 0.25 });
const g = backGrip(sheathBase);
const SHEATH_TOP = P({ ...sheathBase, hfx: g.x - Math.cos(BACK_A) * 26, hfy: g.y - Math.sin(BACK_A) * 26 });
const SHEATHED = P({ ...sheathBase, hfx: g.x, hfy: g.y });
const FINAL = P({ sw: swA });

const KEYS = [
  [0, KNEEL, 'lin'],
  [1.5, KNEEL, 'lin'],
  [T.grip, GRIP, 'io'],
  [T.strainStart, GRIP, 'lin'],
  [T.pull, STRAIN, 'io'],
  [T.yank, YANK, 'expo'],
  [T.aloft, ALOFT, 'out'],
  [T.twirlStart, ALOFT2, 'io'],
  [T.twirlEnd, TWIRL, 'io'],
  [5.15, SHEATH_TOP, 'io'],
  [T.sheathed, SHEATHED, 'in'],
  [5.85, FINAL, 'out'],
];

export function introPose(t) {
  let pose = KEYS[KEYS.length - 1][1];
  for (let i = 1; i < KEYS.length; i++) {
    if (t < KEYS[i][0]) {
      const [t0, a] = KEYS[i - 1], [t1, b, ease] = KEYS[i];
      pose = lerpPose(a, b, E[ease]((t - t0) / (t1 - t0)));
      break;
    }
  }
  pose = { ...pose };
  let jitter = 0;
  if (t > T.strainStart && t < T.pull) {
    const k = (t - T.strainStart) / (T.pull - T.strainStart);
    const j = Math.sin(t * 70) * 1.4 * k;
    pose.hfx += j; pose.hbx += j; pose.hfy += Math.cos(t * 53) * k; pose.hby += Math.cos(t * 53) * k;
    jitter = Math.sin(t * 70) * 0.035 * k;
  }
  if (t >= 5.85) { pose.hy += Math.sin(t * 2.2) * 0.9; }
  const mode = t < T.pull ? 'stone' : t < T.sheathStart ? 'hand' : t < T.sheathed ? 'sheathing' : 'back';
  return { pose, mode, jitter };
}

export function introShake(t) {
  if (t > T.strainStart && t < T.pull) return ((t - T.strainStart) / (T.pull - T.strainStart)) * 1.6;
  if (t >= T.pull && t < T.pull + 0.35) return 4 * (1 - (t - T.pull) / 0.35);
  return 0;
}

// camera zoom factor (1 = normal map view)
export function introZoom(t) {
  if (t < T.zoomStart) return 0;
  return E.io(Math.min(1, (t - T.zoomStart) / (T.end - T.zoomStart)));
}

// ------------------------------------------------------------------ effects
export class IntroFx {
  constructor() { this.dust = []; this.spawned = false; this.trail = []; }

  update(dt, t, knight) {
    if (!this.spawned && t >= T.pull && t < T.pull + 0.5) {
      this.spawned = true;
      const sx = STONE.x + STONE.face * 34 * KS, sy = STONE.y + STONE_TOP * KS;
      for (let i = 0; i < 46; i++) {
        const a = -Math.PI * (0.1 + Math.random() * 0.8);
        const v = 60 + Math.random() * 220;
        this.dust.push({ x: sx + (Math.random() - 0.5) * 20, y: sy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.6 + Math.random() * 0.8, age: 0 });
      }
    }
    for (const d of this.dust) { d.age += dt; d.x += d.vx * dt; d.y += d.vy * dt; d.vy += 420 * dt; }
    this.dust = this.dust.filter((d) => d.age < d.life);

    const tip = knight.swordTip();
    if (tip && t > T.twirlStart - 0.05 && t < T.sheathed) this.trail.push({ ...tip, t });
    this.trail = this.trail.filter((p) => t - p.t < 0.22);
  }

  draw(ctx, info, t, knight) {
    // shockwave ring from the stone
    if (t >= T.pull && t < T.pull + 0.9) {
      const k = (t - T.pull) / 0.9;
      ctx.beginPath();
      ctx.ellipse(STONE.x + STONE.face * 34 * KS, STONE.y - 10, 20 + k * 380, 8 + k * 120, 0, 0, Math.PI * 2);
      ctx.lineWidth = 10 * (1 - k) + 2; ctx.strokeStyle = hsv(45, 0.5, 1 - k); ctx.stroke();
    }
    // light burst from the raised blade
    if (t > T.yank && t < T.twirlStart + 0.25) {
      const tip = knight.swordTip();
      if (tip) {
        const k = Math.min(1, (t - T.yank) / 0.3), fade = t > T.twirlStart - 0.2 ? Math.max(0, 1 - (t - (T.twirlStart - 0.2)) / 0.45) : 1;
        const rays = 18;
        for (let i = 0; i < rays; i++) {
          const a = (i / rays) * Math.PI * 2 + t * 0.6;
          const len = (60 + (i % 3) * 45) * k;
          const gr = ctx.createLinearGradient(tip.x, tip.y, tip.x + Math.cos(a) * len, tip.y + Math.sin(a) * len);
          gr.addColorStop(0, hsv(48, 0.3, fade));
          gr.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.beginPath(); ctx.moveTo(tip.x, tip.y); ctx.lineTo(tip.x + Math.cos(a) * len, tip.y + Math.sin(a) * len);
          ctx.lineWidth = i % 2 ? 3 : 6; ctx.strokeStyle = gr; ctx.stroke();
        }
        ctx.beginPath(); ctx.arc(tip.x, tip.y, 9 * k * fade, 0, Math.PI * 2); ctx.fillStyle = hsv(48, 0.2, fade); ctx.fill();
      }
    }
    // slash trail
    for (let i = 1; i < this.trail.length; i++) {
      const a = this.trail[i - 1], b = this.trail[i];
      const v = 1 - (t - b.t) / 0.22;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      ctx.lineWidth = 7 * v; ctx.lineCap = 'round'; ctx.strokeStyle = hsv(45, 0.4, v); ctx.stroke();
    }
    // dust
    for (const d of this.dust) info.dot(ctx, d.x, d.y, hsv(35, 0.2, 0.9 * (1 - d.age / d.life)));
  }
}

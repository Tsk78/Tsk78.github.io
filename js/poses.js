import * as THREE from 'three';

// Procedural poses for what the clips can't do: lying on his back, sitting
// up, kneeling, gripping the hilt, reaching back to sheathe.
//
// A pose is a set of extra rotations per bone, in the standing knight's body
// frame (+X his left, +Y up, +Z forward), applied on top of whatever the clip
// mixer produced, parent bones first. Written that way they read as "swing
// this limb" whatever each bone's local axes are, so they carry over to any
// model on the same skeleton. `root` tilts the whole skeleton about the feet
// (rx) and lifts or shifts it (y, z in metres).

const D = Math.PI / 180;
export const POSES = {
  // on his back, head away from the stone, left knee bent, hands behind the helm
  // (the knee stays low so it doesn't block the POV shot)
  lie: {
    root: { rx: -90 * D, y: 0.17, z: 0 },
    Coluna: [-4 * D, 0, 0], Cabeca: [-12 * D, 0, 0],
    Braco_E: [10 * D, 0, 150 * D], Antebraco_E: [0, 0, 120 * D],
    Braco_D: [10 * D, 0, -150 * D], Antebraco_D: [0, 0, -120 * D],
    Coxa_E: [-30 * D, 0, 6 * D], Canela_E: [60 * D, 0, 0], Pe_E: [-20 * D, 0, 0],
    Coxa_D: [0, 0, -4 * D], Pe_D: [40 * D, 0, 0],
  },
  // the same, helm turned toward the glinting sword, right arm dropped
  lieLook: {
    root: { rx: -90 * D, y: 0.17, z: 0 },
    Pescoco: [18 * D, 22 * D, 0], Cabeca: [10 * D, 18 * D, 0],
    Braco_E: [10 * D, 0, 150 * D], Antebraco_E: [0, 0, 120 * D],
    Braco_D: [-20 * D, 0, -40 * D], Antebraco_D: [-30 * D, 0, 0],
    Coxa_E: [-30 * D, 0, 6 * D], Canela_E: [60 * D, 0, 0], Pe_E: [-20 * D, 0, 0],
    Coxa_D: [0, 0, -4 * D], Pe_D: [40 * D, 0, 0],
  },
  // sitting up, leaning on his hands, right knee drawn up
  sit: {
    root: { rx: -12 * D, y: -0.84, z: -0.15 },
    Coluna: [20 * D, 0, 0], Peito: [10 * D, 0, 0], Cabeca: [-6 * D, 0, 0],
    Braco_E: [32 * D, 0, 22 * D], Antebraco_E: [-10 * D, 0, 0],
    Braco_D: [32 * D, 0, -22 * D], Antebraco_D: [-10 * D, 0, 0],
    Coxa_E: [-80 * D, 0, 4 * D], Pe_E: [30 * D, 0, 0],
    Coxa_D: [-120 * D, 0, -6 * D], Canela_D: [115 * D, 0, 0], Pe_D: [10 * D, 0, 0],
  },
  // one knee down, left foot planted, hand on the knee
  kneel: {
    root: { rx: 0, y: -0.46, z: 0 },
    Coluna: [16 * D, 0, 0], Peito: [8 * D, 0, 0],
    Braco_E: [-30 * D, 0, 10 * D], Antebraco_E: [-50 * D, 0, 0],
    Braco_D: [-10 * D, 0, -12 * D], Antebraco_D: [-20 * D, 0, 0],
    Coxa_E: [-88 * D, 0, 6 * D], Canela_E: [90 * D, 0, 0], Pe_E: [-4 * D, 0, 0],
    Coxa_D: [8 * D, 0, -4 * D], Canela_D: [92 * D, 0, 0], Pe_D: [60 * D, 0, 0],
  },
  // two hands on the hilt, leaning back
  grip: {
    Coluna: [-10 * D, 0, 0],
    Braco_E: [-55 * D, 0, -20 * D], Antebraco_E: [-35 * D, 0, 0],
    Braco_D: [-55 * D, 0, 20 * D], Antebraco_D: [-35 * D, 0, 0],
    Coxa_E: [-20 * D, 0, 0], Canela_E: [25 * D, 0, 0],
    Coxa_D: [12 * D, 0, 0], Canela_D: [10 * D, 0, 0],
  },
  // right hand up and back over the shoulder
  sheathe: {
    Peito: [0, -14 * D, 0], Cabeca: [0, -10 * D, 0],
    Braco_D: [-12 * D, 0, -158 * D], Antebraco_D: [-150 * D, 0, 0], Mao_D: [-15 * D, 0, 0],
  },
};

const ZERO = [0, 0, 0];
const ROOT0 = { rx: 0, y: 0, z: 0 };
const ease = (t) => t * t * (3 - 2 * t);

function mixPose(a, b, u) {
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'root') {
      const ra = a.root || ROOT0, rb = b.root || ROOT0;
      out.root = { rx: ra.rx + (rb.rx - ra.rx) * u, y: ra.y + (rb.y - ra.y) * u, z: (ra.z || 0) + ((rb.z || 0) - (ra.z || 0)) * u };
    } else {
      const va = a[k] || ZERO, vb = b[k] || ZERO;
      out[k] = [0, 1, 2].map((i) => va[i] + (vb[i] - va[i]) * u);
    }
  }
  return out;
}

const q = new THREE.Quaternion(), e = new THREE.Euler();

// write a pose onto the skeleton (call right after the mixer has run)
export function applyPose(root, pose) {
  const r = pose.root || ROOT0;
  root.rotation.set(r.rx, 0, 0);
  root.position.set(0, r.y, r.z || 0);
  const acc = new Map([[root, new THREE.Quaternion()]]);
  root.traverse((o) => {
    if (o === root) return;
    const parent = acc.get(o.parent) || new THREE.Quaternion();
    const rot = pose[o.name];
    if (rot && o.isBone) {
      q.setFromEuler(e.set(rot[0], rot[1], rot[2], 'YXZ'));
      // body-frame orientation, swung, then back into the parent's frame
      const body = parent.clone().multiply(o.quaternion).premultiply(q);
      o.quaternion.copy(parent.clone().invert().multiply(body));
    }
    acc.set(o, parent.clone().multiply(o.quaternion));
  });
}

// Blends from whatever pose is showing to a named one (or back to the clip
// with null). Bones the clips don't animate are put back to their bind pose
// before each mixer step so the swings never pile up.
export class PoseLayer {
  constructor(root) {
    this.root = root;
    this.bind = [];
    root.traverse((o) => { if (o.isBone) this.bind.push([o, o.quaternion.clone()]); });
    this.from = {}; this.to = {}; this.t = 1; this.dur = 0;
    this.active = false;
  }
  current() { return mixPose(this.from, this.to, ease(Math.min(1, this.t))); }
  set(name, dur = 0.4) {
    this.from = this.active ? this.current() : {};
    this.to = name ? POSES[name] : {};
    this.dur = dur; this.t = dur > 0 ? 0 : 1;
    this.active = true;
  }
  before() { if (this.active) for (const [o, b] of this.bind) o.quaternion.copy(b); }
  after(dt) {
    if (!this.active) return;
    this.t = this.dur > 0 ? this.t + dt / this.dur : 1;
    applyPose(this.root, this.current());
    // fully back on the clip: stop touching the skeleton
    if (this.t >= 1 && !Object.keys(this.to).length) { this.active = false; this.root.rotation.set(0, 0, 0); this.root.position.set(0, 0, 0); }
  }
}

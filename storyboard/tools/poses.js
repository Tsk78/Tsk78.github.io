import * as THREE from 'three';

// Procedural poses for the shots the clips can't cover (lying, sitting up,
// kneeling). A pose is a set of extra rotations, one per bone, written in the
// standing character's body frame: +X = the knight's left, +Y = up,
// +Z = forward. They are applied on top of whatever the clip mixer produced,
// parent bones first, so the rotations read as "swing this limb", whatever
// the rig's bone-local axes are. `root` tilts and lifts the whole skeleton
// (rx about the feet, y in metres).
//
// This is the same technique the real intro would use; the only difference
// is that the real one would interpolate between these keyframes over time.

const D = Math.PI / 180;
export const POSES = {
  // on his back, head away from the stone, one knee up, hands behind the helm
  lie: {
    root: { rx: -90 * D, y: 0.17 },
    Coluna: [-4 * D, 0, 0],
    Cabeca: [-12 * D, 0, 0],
    Braco_E: [10 * D, 0, 150 * D], Antebraco_E: [0, 0, 120 * D],
    Braco_D: [10 * D, 0, -150 * D], Antebraco_D: [0, 0, -120 * D],
    Coxa_E: [-55 * D, 0, 6 * D], Canela_E: [105 * D, 0, 0], Pe_E: [-35 * D, 0, 0],
    Coxa_D: [0, 0, -4 * D], Pe_D: [40 * D, 0, 0],
  },
  // same, helm turned toward the glinting sword (his left, towards +Z feet)
  lieLook: {
    root: { rx: -90 * D, y: 0.17 },
    Pescoco: [18 * D, 22 * D, 0], Cabeca: [10 * D, 18 * D, 0],
    Braco_E: [10 * D, 0, 150 * D], Antebraco_E: [0, 0, 120 * D],
    Braco_D: [-20 * D, 0, -40 * D], Antebraco_D: [-30 * D, 0, 0],
    Coxa_E: [-55 * D, 0, 6 * D], Canela_E: [105 * D, 0, 0], Pe_E: [-35 * D, 0, 0],
    Coxa_D: [0, 0, -4 * D], Pe_D: [40 * D, 0, 0],
  },
  // sitting up, weight on the hands behind him, right knee drawn up
  sit: {
    root: { rx: -12 * D, y: -0.84, z: -0.15 },
    Coluna: [20 * D, 0, 0], Peito: [10 * D, 0, 0], Cabeca: [-6 * D, 0, 0],
    Braco_E: [32 * D, 0, 22 * D], Antebraco_E: [-10 * D, 0, 0],
    Braco_D: [32 * D, 0, -22 * D], Antebraco_D: [-10 * D, 0, 0],
    Coxa_E: [-80 * D, 0, 4 * D], Pe_E: [30 * D, 0, 0],
    Coxa_D: [-120 * D, 0, -6 * D], Canela_D: [115 * D, 0, 0], Pe_D: [10 * D, 0, 0],
  },
  // one knee down, left foot planted, hand on the knee: the push to stand
  kneel: {
    root: { rx: 0, y: -0.46, z: 0 },
    Coluna: [16 * D, 0, 0], Peito: [8 * D, 0, 0],
    Braco_E: [-30 * D, 0, 10 * D], Antebraco_E: [-50 * D, 0, 0],
    Braco_D: [-10 * D, 0, -12 * D], Antebraco_D: [-20 * D, 0, 0],
    Coxa_E: [-88 * D, 0, 6 * D], Canela_E: [90 * D, 0, 0], Pe_E: [-4 * D, 0, 0],
    Coxa_D: [8 * D, 0, -4 * D], Canela_D: [92 * D, 0, 0], Pe_D: [60 * D, 0, 0],
  },
  // reaching back over the right shoulder to sheathe
  sheathe: {
    Peito: [0, -14 * D, 0], Cabeca: [0, -10 * D, 0],
    Braco_D: [-12 * D, 0, -158 * D], Antebraco_D: [-150 * D, 0, 0], Mao_D: [-15 * D, 0, 0],
  },
  // two hands on the hilt, leaning back, about to wrench it free
  grip: {
    Coluna: [-10 * D, 0, 0],
    Braco_E: [-55 * D, 0, -20 * D], Antebraco_E: [-35 * D, 0, 0],
    Braco_D: [-55 * D, 0, 20 * D], Antebraco_D: [-35 * D, 0, 0],
    Coxa_E: [-20 * D, 0, 0], Canela_E: [25 * D, 0, 0],
    Coxa_D: [12 * D, 0, 0], Canela_D: [10 * D, 0, 0],
  },
};

const q = new THREE.Quaternion(), e = new THREE.Euler(), id = new THREE.Quaternion();
const rootQ = new Map();

export function applyPose(knight, pose, w = 1) {
  const root = knight.root;
  const r = pose.root || {};
  root.rotation.set((r.rx || 0) * w, 0, 0);
  root.position.set(0, (r.y || 0) * w, (r.z || 0) * w);
  rootQ.clear();
  rootQ.set(root, new THREE.Quaternion());
  root.traverse((o) => {
    if (o === root) return;
    const parent = rootQ.get(o.parent) || new THREE.Quaternion();
    const rot = pose[o.name];
    if (rot && o.isBone) {
      e.set(rot[0] * w, rot[1] * w, rot[2] * w, 'YXZ');
      q.setFromEuler(e);
      // world (body-frame) orientation, swung, then back into the parent frame
      const body = parent.clone().multiply(o.quaternion);
      body.premultiply(q);
      o.quaternion.copy(parent.clone().invert().multiply(body));
    }
    rootQ.set(o, parent.clone().multiply(o.quaternion));
  });
}

export function clearPose(knight) {
  knight.root.rotation.set(0, 0, 0);
  knight.root.position.set(0, 0, 0);
}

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

// Two-bone reach (shoulder, elbow, wrist) toward a world point, the elbow
// bending toward `pole`. Run after the skeleton's world matrices are current;
// w blends from the incoming pose (0) to the solved one (1).
const _S = new THREE.Vector3(), _E = new THREE.Vector3(), _W = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _Ed = new THREE.Vector3();
const _q = new THREE.Quaternion(), _wq = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _id = new THREE.Quaternion();
function turnWorld(bone, from, to, w) {
  _q.setFromUnitVectors(from.normalize(), to.normalize());
  if (w < 1) _q.slerp(_id, 1 - w);
  bone.getWorldQuaternion(_wq); bone.parent.getWorldQuaternion(_pq);
  bone.quaternion.copy(_pq.invert().multiply(_q.multiply(_wq)));
  bone.updateMatrixWorld(true);
}
export function reach(upper, lower, end, target, pole, w = 1) {
  upper.getWorldPosition(_S); lower.getWorldPosition(_E); end.getWorldPosition(_W);
  const l1 = _S.distanceTo(_E), l2 = _E.distanceTo(_W);
  _d.subVectors(target, _S);
  const d = THREE.MathUtils.clamp(_d.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  _d.normalize();
  _n.subVectors(pole, _S); _n.addScaledVector(_d, -_n.dot(_d)).normalize();
  const a = Math.acos(THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  _Ed.copy(_S).addScaledVector(_d, l1 * Math.cos(a)).addScaledVector(_n, l1 * Math.sin(a));
  turnWorld(upper, _E.sub(_S), _Ed.sub(_S), w);
  lower.getWorldPosition(_E); end.getWorldPosition(_W);
  turnWorld(lower, _W.sub(_E), _d.subVectors(target, _E), w);
}

// ------------------------------------------------------------------ body layer
// Procedural layers over the clips, so he moves like a swordsman rather than
// a passer-by (all faded out while a pose or both-hands grip owns the
// skeleton, as in the intro):
// - lean into turns (yaw rate x 0.08, at most 10 degrees) and 8 degrees
//   forward at a run, both tilted about the feet
// - a lower centre of gravity: hips dropped a few centimetres with the knees
//   taking it up, and the feet put on the ground's real height (two-bone IK;
//   desktop only, `ik`)
// - the left hand resting on the scabbard's mouth (thumb at the guard), the
//   iai habit; it lets go for the cut
// - breathing in the chest
// - the head (and the hat with it) turning toward the nearest lantern, the
//   pond or a stop within 6 m, at most 35 degrees each way
// - `reachHilt`: the right hand crossing to the hilt, the cut's anticipation
const _up = new THREE.Vector3(0, 1, 0), _L = new THREE.Vector3(), _F = new THREE.Vector3();
const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _T = new THREE.Vector3(), _P = new THREE.Vector3();
const _bq = new THREE.Quaternion(), _bp = new THREE.Quaternion(), _bo = new THREE.Quaternion();
const _fq = [new THREE.Quaternion(), new THREE.Quaternion()], _fp = [new THREE.Vector3(), new THREE.Vector3()];
const sstep = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function turnBone(bone, axis, ang) {
  if (!ang) return;
  bone.getWorldQuaternion(_bq); bone.parent.getWorldQuaternion(_bp);
  _bo.setFromAxisAngle(axis, ang);
  bone.quaternion.copy(_bp.invert().multiply(_bo.multiply(_bq)));
  bone.updateMatrixWorld(true);
}
function setWorldQuat(bone, q) {
  bone.parent.getWorldQuaternion(_bp);
  bone.quaternion.copy(_bp.invert().multiply(q));
  bone.updateMatrixWorld(true);
}
const fade = (v, want, rate) => v + Math.sign(want - v) * Math.min(Math.abs(want - v), rate);

export class BodyLayer {
  constructor(k, { ik = true, ground = null } = {}) {
    this.k = k; this.ik = ik; this.ground = ground;
    this.w = 0; this.lastYaw = null; this.yawRate = 0;
    this.look = { yaw: 0, pitch: 0, at: null, next: 0 };
    this.hand = 0;            // left hand on the scabbard
    this.hilt = 0;            // right hand on the hilt (set by the cut)
    this.hiltWant = 0; this.handWant = 1;
    this.targets = null; this.t = 0;
    this.lean = { roll: 0, pitch: 0 };
  }
  // look targets: lanterns (warm point lights in the scene), the pond and the stops
  findTargets(extra = []) {
    const k = this.k, scene = k.group.parent, out = [...extra];
    if (scene) scene.traverse((o) => {
      if (!o.isPointLight || o.distance === 0) return;
      for (let p = o; p; p = p.parent) if (p === k.group) return;
      out.push(o.getWorldPosition(new THREE.Vector3()));
    });
    this.targets = out;
  }
  update(dt, { speed = 0, yaw = 0, lying = false, cutting = false } = {}) {
    const k = this.k;
    this.t += dt;
    const owned = lying || k.pose.active || k.grab.w > 0;
    this.w = fade(this.w, owned ? 0 : 1, dt * 2.5);
    // yaw rate, smoothed
    if (this.lastYaw === null) this.lastYaw = yaw;
    let dy = ((yaw - this.lastYaw + Math.PI) % (Math.PI * 2)) - Math.PI; if (dy < -Math.PI) dy += Math.PI * 2;
    this.lastYaw = yaw;
    if (dt > 0) this.yawRate += (dy / dt - this.yawRate) * Math.min(1, dt * 8);
    if (this.w <= 0.001) return;
    const w = this.w * this.w * (3 - 2 * this.w);
    const mv = sstep(speed, 0.2, 1.2), run = sstep(speed, 2.4, 3.6);
    const root = k.root, g = k.group;
    _L.set(Math.cos(g.rotation.y), 0, -Math.sin(g.rotation.y));   // his left
    _F.set(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y));

    // 1) lean: roll into the turn, pitch forward at a run (about the feet)
    const roll = THREE.MathUtils.clamp(this.yawRate * 0.08, -0.1745, 0.1745) * mv * (cutting ? 0 : 1);
    this.lean.roll += (roll - this.lean.roll) * Math.min(1, dt * 6);
    this.lean.pitch += (0.1396 * run - this.lean.pitch) * Math.min(1, dt * 4);
    if (!k.pose.active) { root.rotation.set(this.lean.pitch * w, 0, -this.lean.roll * w); root.updateMatrixWorld(true); }

    // 2) a lower stance, feet on the ground (desktop)
    if (this.ik) {
      const legs = ['E', 'D'];
      legs.forEach((s, i) => { const pe = k.bone('Pe_' + s); pe.getWorldPosition(_fp[i]); pe.getWorldQuaternion(_fq[i]); });
      const drop = (0.03 * (1 - mv) + 0.055 * mv * (1 - run)) * w * (cutting ? 0 : 1);
      const hip = k.bone('Quadril');
      hip.position.y -= drop / k.scale;
      hip.updateMatrixWorld(true);
      legs.forEach((s, i) => {
        const A = _fp[i];
        let gy = 0;
        if (this.ground) {
          const lift = A.y - g.position.y, planted = 1 - sstep(lift, 0.1, 0.3);
          gy = THREE.MathUtils.clamp(this.ground(A.x, A.z) - g.position.y, -0.3, 0.3) * planted;
        }
        _T.set(A.x, A.y + gy * w, A.z);
        const knee = k.bone('Canela_' + s);
        knee.getWorldPosition(_P).addScaledVector(_F, 0.6);
        reach(k.bone('Coxa_' + s), knee, k.bone('Pe_' + s), _T, _P, 1);
        setWorldQuat(k.bone('Pe_' + s), _fq[i]);
      });
    }

    // 3) breathing (mostly at rest)
    const br = Math.sin(this.t * Math.PI * 2 / 3.8) * 0.022 * (1 - 0.6 * mv) * w;
    turnBone(k.bone('Peito'), _L, -br);
    turnBone(k.bone('Pescoco'), _L, br * 0.6);

    // 4) head look-at
    const L = this.look;
    if (!this.targets) this.findTargets();
    if (this.t > L.next) {
      L.next = this.t + 0.3; L.at = null;
      let best = 6;
      for (const p of this.targets) {
        const dx = p.x - g.position.x, dz = p.z - g.position.z, d = Math.hypot(dx, dz);
        if (d < 0.8 || d > best) continue;
        if ((dx * _F.x + dz * _F.z) / d < -0.3) continue;   // not behind him
        best = d; L.at = p;
      }
    }
    let wy = 0, wp = 0;
    if (L.at && !cutting && !k.locked) {
      const head = k.bone('Cabeca').getWorldPosition(_A);
      const dx = L.at.x - head.x, dz = L.at.z - head.z, d = Math.hypot(dx, dz) || 1;
      const ang = Math.atan2(dx * _L.x + dz * _L.z, dx * _F.x + dz * _F.z);   // + to his left
      wy = THREE.MathUtils.clamp(ang, -0.61, 0.61);
      wp = THREE.MathUtils.clamp(-Math.atan2(L.at.y - head.y, d), -0.26, 0.26);
    }
    L.yaw += (wy - L.yaw) * Math.min(1, dt * 3.5);
    L.pitch += (wp - L.pitch) * Math.min(1, dt * 3.5);
    turnBone(k.bone('Pescoco'), _up, L.yaw * 0.4 * w);
    turnBone(k.bone('Cabeca'), _up, L.yaw * 0.6 * w);
    turnBone(k.bone('Cabeca'), _L, L.pitch * 0.7 * w);

    // 5) hands: left on the scabbard's mouth, right to the hilt for the draw
    const belt = k.backSword && k.backSword.parent;
    // (the intro locks him and scripts his hands and gaze itself)
    this.hand = fade(this.hand, k.locked ? 0 : this.handWant, dt * 4);
    this.hilt = fade(this.hilt, this.hiltWant, dt * 6);
    if (belt) {
      belt.updateMatrixWorld(true);
      const side = _B.copy(_L);
      if (this.hand > 0.001) {
        // the wrist a hand's length short of the mouth, out to the side
        _T.set(0, 0.2, 0); belt.localToWorld(_T);
        _T.addScaledVector(side, 0.06); _T.y += 0.05;
        const el = k.bone('Antebraco_E').getWorldPosition(_P).addScaledVector(side, 0.3).addScaledVector(_F, -0.15); el.y -= 0.2;
        const hw = this.hand * this.hand * (3 - 2 * this.hand) * w;
        reach(k.bone('Braco_E'), k.bone('Antebraco_E'), k.bone('Mao_E'), _T, el, hw);
      }
      if (this.hilt > 0.001) {
        // across the body to the grip, just behind the guard
        _T.set(0, 0.02, 0); belt.localToWorld(_T);
        _T.addScaledVector(_F, 0.07); _T.y += 0.03;
        const el = k.bone('Antebraco_D').getWorldPosition(_P).addScaledVector(side, -0.35).addScaledVector(_F, 0.1); el.y -= 0.1;
        const hw = this.hilt * this.hilt * (3 - 2 * this.hilt) * w;
        reach(k.bone('Braco_D'), k.bone('Antebraco_D'), k.bone('Mao_D'), _T, el, hw);
      }
    }
  }
}

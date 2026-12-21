// Camera rig: a third-person follow camera (35-45 degrees down, eased, no
// roll), the plan's camera keys K0-K7 (§7.6) to fly to and hold, the intro
// crane, and an override hook for story modules.
import * as THREE from 'three';
import { CAM_KEYS, toWorld } from './geo.js';

const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

export class CameraRig {
  constructor(camera, { terrain, portrait }) {
    this.camera = camera; this.terrain = terrain;
    this.portrait = portrait;
    this.mode = 'follow';
    this.yaw = 0;               // orbit around the reader (radians, 0 = camera south of the reader looking north)
    this.pitch = 0.24;          // down angle (radians)
    this.dist = 9;
    this.target = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.override = null;
    this.flight = null;         // { from: {p, at, fov}, to: {p, at, fov}, t, dur, hold }
    this.dragging = false;
    this.lastInput = 0;
  }
  fovFor(f) { return this.portrait() ? f[1] : f[0]; }
  keyPose(key) {
    const k = CAM_KEYS[key];
    // key heights are metres above the ground there (K0 cranes 2 -> 12 m over the
    // approach); look-at heights are absolute
    const p = toWorld(k.p[0], k.p[1], 0); p.y = this.terrain.heightAt(p.x, p.z) + Math.max(1.8, k.p[2]);
    const at = toWorld(k.at[0], k.at[1], k.at[2]);
    return { p, at, fov: this.fovFor(k.fov) };
  }
  // fly to a camera key (or an explicit pose) and hold it
  goToKey(key, { duration = 2.5 } = {}) {
    const to = typeof key === 'string' ? this.keyPose(key) : key;
    this.flight = { from: this.pose(), to, t: 0, dur: duration };
    this.mode = 'key';
    this.heldKey = typeof key === 'string' ? key : null;
  }
  release(duration = 1.2) {
    // ease back into the follow camera from wherever we are
    this.blendBack = { from: this.pose(), t: 0, dur: duration };
    this.mode = 'follow'; this.flight = null; this.heldKey = null;
  }
  setOverride(fn) { this.override = fn; if (!fn && this.mode === 'override') this.mode = 'follow'; }
  pose() { return { p: this.camera.position.clone(), at: this.look.clone(), fov: this.camera.fov }; }
  apply(pose) {
    this.camera.position.copy(pose.p); this.look.copy(pose.at); this.camera.lookAt(pose.at);
    if (Math.abs(this.camera.fov - pose.fov) > 0.01) { this.camera.fov = pose.fov; this.camera.updateProjectionMatrix(); }
  }
  lerpPose(a, b, k) { return { p: a.p.clone().lerp(b.p, k), at: a.at.clone().lerp(b.at, k), fov: a.fov + (b.fov - a.fov) * k }; }

  // the follow pose for the reader at `focus`
  followPose(focus, dt) {
    const fov = this.portrait() ? 52 : 40;
    const d = this.dist * (this.portrait() ? 1.25 : 1);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const want = new THREE.Vector3(focus.x + Math.sin(this.yaw) * cp * d, focus.y + 1.2 + sp * d, focus.z + Math.cos(this.yaw) * cp * d);
    // stay above the ground (and above water)
    const gy = Math.max(this.terrain.heightAt(want.x, want.z), this.terrain.waterAt(want.x, want.z) ?? -99) + 1.8;
    if (want.y < gy) want.y = gy;
    const at = new THREE.Vector3(focus.x, focus.y + 1.9, focus.z);
    if (!this.followInit) { this.followInit = true; this.smoothP = want.clone(); this.smoothAt = at.clone(); }
    const k = 1 - Math.exp(-dt * 6);
    this.smoothP.lerp(want, k); this.smoothAt.lerp(at, 1 - Math.exp(-dt * 10));
    return { p: this.smoothP.clone(), at: this.smoothAt.clone(), fov };
  }

  update(dt, focus, focusYaw, moving) {
    if (this.override && this.override(dt, this.camera)) { this.mode = 'override'; return; }
    if (this.mode === 'override') this.mode = 'follow';
    if (this.mode === 'key' && this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.dur);
      this.apply(this.lerpPose(f.from, f.to, ease(f.t)));
      return;
    }
    if (this.mode === 'intro') return;      // driven by the intro
    // follow: drift behind the reader's heading while walking, unless the
    // visitor has turned the camera recently
    if (moving && performance.now() - this.lastInput > 2500) {
      let d = ((focusYaw + Math.PI) - this.yaw) % (Math.PI * 2);
      if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
      this.yaw += d * Math.min(1, dt * 0.6);
    }
    let pose = this.followPose(focus, dt);
    if (this.blendBack) {
      const b = this.blendBack; b.t = Math.min(1, b.t + dt / b.dur);
      pose = this.lerpPose(b.from, pose, ease(b.t));
      if (b.t >= 1) this.blendBack = null;
    }
    this.apply(pose);
  }
  // snap the follow camera behind the reader (after a jump)
  snapBehind(focus, yaw) {
    this.yaw = yaw + Math.PI; this.followInit = false; this.blendBack = null;
    this.followPose(focus, 1);
  }
  orbit(dx, dy) {
    this.yaw -= dx * 0.006;
    this.pitch = Math.min(1.05, Math.max(0.18, this.pitch + dy * 0.004));
    this.lastInput = performance.now();
  }
  zoom(dz) { this.dist = Math.min(28, Math.max(5, this.dist * Math.exp(dz * 0.001))); this.lastInput = performance.now(); }
}

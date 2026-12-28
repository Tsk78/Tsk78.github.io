// Camera rig: the third-person follow camera, the plan's camera keys K0-K7
// (§7.6) to fly to and hold, the intro crane, and an override hook for story
// modules.
//
// The follow camera frames him as the owner's reference does
// (docs/plans/runemere-dusk-look/reference.jpg): a camera about 2.3 m over his
// feet, a little over his kasa, aimed a few degrees up, so the horizon sits
// below the middle (0.58 on a desktop, 0.6 on a phone) and sky, cloud, sun
// and ranges fill the top half or more, while he stands in the bottom third,
// his feet clear of the nav strip. Each landmark
// has an authored shot (SHOTS below) that eases in while he stands at it, and
// dollies in while its panel is open. A 'slash' event (the draw-and-cut)
// punches the lens; a quarter-degree handheld drift keeps it alive. Solid
// landmark meshes between him and the lens pull the camera in; foliage never
// does, but the camera keeps out of the cherry crowns (it ducks under one, or
// comes in front of it), so blossom never fills the lens. Reduced motion: no
// drift, no punch, shots cut instead of easing.
import * as THREE from 'three';
import { CAM_KEYS, toWorld } from './geo.js';
import { damp, springStep } from '../../js/damp.js';
import { firstHit } from '../../js/bvh.js';

const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const D2R = THREE.MathUtils.degToRad;
const TURN_MAX = D2R(100);   // the camera's own turns, per second
const angleTo = (from, to) => { let d = to - from; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2; return d; };

// the chase framing (as the main site's CONFIG.look2.cam): dist from the
// pivot (m), pitch (degrees down), lookY (pivot height over his feet), screen
// (where the pivot sits, 0..1 from the top left), lead (how far he slides
// across when walking sideways), yawRate (how lazily the camera swings in
// behind his walk), drift (handheld sway, degrees / Hz), shotS (seconds to
// ease into a shot), dolly (distance factor while a panel is open). *P: portrait.
// feetMax: the lowest his feet may sit on screen (above the nav strip) when
// the camera is brought in (see followPose).
// On flat ground: desktop camera 2.3 m over his feet, 10.3 m back, looking 3
// degrees up: horizon 0.58 of the height from the top, kasa top 0.62, feet
// 0.89 (he is 27% of the frame); phone 2.4 m, 7.5 m back, 5 degrees up:
// horizon 0.6, kasa 0.66, feet 0.96 (30%). The framing before (dist 8.2 /
// 6.5, pitch 11 / 17, screen y 0.71 / 0.77) looked 2-3 degrees down: horizon
// 0.45, and the ranges and crowns over it left almost no sky. Before that,
// pitch 24 / 28 put the horizon at 0.03 / 0.09.
export const FRAMING = {
  fov: 40, fovP: 50, dist: 10.4, distP: 7.6, pitch: 7.1, pitchP: 10.7, lookY: 1.0,
  screen: [0.44, 0.753], screenP: [0.5, 0.807], lead: 0.12, yawRate: 0.8,
  drift: 0.25, driftHz: 0.4, shotS: 1.2, dolly: 0.86, panelShift: 0.06,
  feetMax: 0.9, feetMaxP: 0.97,
};

// Authored shots, one per landmark stop (plan coordinates). face: the point
// the shot looks towards (the landmark); swing: degrees the view turns off
// that line so the landmark stands beside him rather than behind his hat (+
// swings the camera round to his left); pitch, dist, fov, screen, lookY as
// FRAMING. *P: portrait; left out, derived in shotFor (as the main site does).
// Each keeps a light (the landmark's lantern, the falls, the beacon) beside or
// behind him.
export const SHOTS = {
// The shots look almost level too (horizon near the middle), so the sky stays in them.
  A: { face: [70, 60], swing: 22, pitch: 10, dist: 9.2, fov: 46, screen: [0.34, 0.68] },        // the arch beside him, the Mere glinting through it
  B: { face: [112, 182], swing: 24, pitch: 10, dist: 9.4, fov: 46, screen: [0.34, 0.68] },      // Hearthstead three-quarter, its lit door
  C: { face: [176, 268], swing: 18, pitch: 10, dist: 9.4, fov: 50, screen: [0.34, 0.69] },      // the crescent of halls, bunting overhead
  koi: { face: [300, 304], swing: 14, pitch: 9, dist: 8.6, fov: 46, screen: [0.36, 0.68] },     // on the deck, the falls beyond
  D: { face: [330, 291], swing: 26, pitch: 6, dist: 8.8, fov: 54, screen: [0.33, 0.7] },        // Chronicle Tower climbing out of the frame
  E: { face: [412, 234], swing: 24, pitch: 13, dist: 10, distP: 8.6, fov: 50, screen: [0.34, 0.68] },       // over the ring of stones
  F: { face: [428, 124], swing: -28, pitch: 6, dist: 8.8, fov: 54, screen: [0.66, 0.7] },       // the keep and its beacon above him
};
export function shotFor(id, P) {
  const s = SHOTS[id];
  if (!s || !P) return s;
  // (portrait used to add 4 degrees of pitch and lift him 5%: on a tall
  // screen that left no sky; the wider lens already shows more ground)
  return { face: s.face, swing: s.swingP ?? s.swing, pitch: s.pitchP ?? s.pitch, dist: s.distP ?? s.dist * 0.95, fov: s.fovP ?? s.fov + 10,
    screen: s.screenP ?? [0.5 - (0.5 - s.screen[0]) * 0.5, s.screen[1] + 0.02], lookY: s.lookYP ?? s.lookY };
}

// materials and meshes that never pull the camera in
const FOLIAGE = /leaf|leaves|foliage|canopy|crown|frond|needle|branch|grass|reed|bush|hedge|vine|ivy|moss|petal|blossom/i;
function isCollider(o) {
  if (!o.isMesh || o.isSkinnedMesh || !o.visible) return false;
  const u = o.userData, m = Array.isArray(o.material) ? o.material[0] : o.material;
  if (u.water || u.raw || u.noCollide || u.foliage || u.glyphFx || !m) return false;
  if (m.transparent || m.alphaTest > 0 || !m.depthWrite) return false;
  if (o.isInstancedMesh && o.count > 300) return false;
  if (FOLIAGE.test(m.name || '') || FOLIAGE.test(o.name || '')) return false;
  return true;
}

const _v = new THREE.Vector3(), _hn = new THREE.Vector3(), _to = new THREE.Vector3(), _dir = new THREE.Vector3();
const _aim = new THREE.Vector3(), _d1 = new THREE.Vector3(), _d2 = new THREE.Vector3();
const _ad = new THREE.Vector3(), _ar = new THREE.Vector3(), _au = new THREE.Vector3();
const _ft = new THREE.Vector3(), _q = new THREE.Vector3(), _M = new THREE.Matrix4(), _cp = new THREE.Vector3(), _cq = new THREE.Quaternion(), _cs = new THREE.Vector3();

// The cherry crowns (scenery/cherries.js), each as a disc round its trunk a
// little inside its blossom cards' reach, from the crown's underside to its
// top: [x, z, radius, bottom, top] each.
export function crownDiscs(meshes) {
  const out = [];
  for (const m of meshes || []) {
    if (!m.isInstancedMesh || !/crown/.test(m.name)) continue;
    const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox, c = b.getCenter(new THREE.Vector3()), h = b.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const r = Math.max(h.x, h.z) * 0.85;
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, _M); _M.premultiply(m.matrixWorld); _M.decompose(_cp, _cq, _cs);
      _q.copy(c).applyMatrix4(_M);
      out.push(_q.x, _q.z, r * Math.max(_cs.x, _cs.z), _q.y - h.y * 0.9 * _cs.y, _q.y + h.y * _cs.y);
    }
  }
  return new Float32Array(out);
}
// Move v sideways out of any crown whose blossom band (from 1 m under it to
// 1 m over it) it is in, to `margin` metres past the rim; true if it moved.
// (The story's intro shots use it, so a re-planted avenue never puts the lens
// inside a tree.)
export function outOfCrowns(v, C, margin = 1) {
  let moved = false;
  for (let i = 0; C && i < C.length; i += 5) {
    if (v.y < C[i + 3] - 1 || v.y > C[i + 4] + 1) continue;
    const dx = v.x - C[i], dz = v.z - C[i + 1], d = Math.hypot(dx, dz), r = C[i + 2] + margin;
    if (d >= r) continue;
    const k = d > 1e-3 ? r / d : 0;
    if (k) { v.x = C[i] + dx * k; v.z = C[i + 1] + dz * k; } else v.x = C[i] + r;
    moved = true;
  }
  return moved;
}

// where a pose looks, as angles and a distance
function lookOf(o) { _v.subVectors(o.at, o.p); const r = _v.length() || 1; return { yaw: Math.atan2(_v.x, _v.z), el: Math.asin(THREE.MathUtils.clamp(_v.y / r, -1, 1)), r }; }

export class CameraRig {
  constructor(camera, { terrain, portrait, reducedMotion = false, keyHold = false }) {
    this.camera = camera; this.terrain = terrain;
    this.keyHold = keyHold;     // travel flights hold their key (the old behaviour) instead of handing over to the stop's shot
    this.portrait = portrait;
    this.reducedMotion = reducedMotion;
    this.mode = 'follow';
    this.yaw = 0;               // orbit around the reader (radians, 0 = camera south of the reader looking north)
    this.pitchUser = 0;         // drag offset on the framing's pitch (radians)
    this.zoomK = 1;             // wheel factor on the framing's distance
    this.look = new THREE.Vector3();
    this.override = null;
    this.flight = null;         // { from: {p, at, fov}, to: {p, at, fov}, t, dur }
    this.yawS = { v: 0 };       // the yaw spring's speed
    this.lastInput = 0;
    this.steering = false;      // keys are walking him (set by main.js): the camera keeps its heading
    // set by main.js each frame: the landmark he stands at, whether its panel is open
    this.stop = null; this.panelOpen = false;
    // the chase state
    this.ch = { R: 10, pitch: 0.4, fov: 40, sx: 0.4, sy: 0.62, lookY: 1, shot: null, shotT: 0, dollyT: 0, sw: 0, lead: 0, pivot: new THREE.Vector3() };
    this.rig = { on: false, head: new THREE.Vector3(), off: new THREE.Vector3(), look: new THREE.Vector3() };
    this.clampLen = Infinity; this.clampLift = 0;
    this.crowns = null;         // the cherry crowns, [x, z, radius, bottom, top] each (read once the scenery exists)
    this.softLen = Infinity;    // how near a crown behind him lets the camera come
    this.overridden = false;    // a story camera (its intro) has had the screen
    this.punch = { deg: 0, t: 1, ms: 1 };
    this.driftT = Math.random() * 100;
    this.colliders = []; this.colliderRoots = []; this.props = []; this.propSpots = null;
    addEventListener('slash', (e) => this.punchLens(e.detail?.deg ?? -4, e.detail?.ms ?? 280));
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
  // fly to a camera key (or an explicit pose). A travel flight (the story's
  // stop-to-stop move) hands over to the follow camera and the stop's shot
  // half a second after it lands; hold: true (the C key, ?cam=) keeps the key.
  goToKey(key, { duration = 2.5, hold = false } = {}) {
    const to = typeof key === 'string' ? this.keyPose(key) : key;
    const from = this.pose();
    this.flight = { from, to, via: duration > 0.1 ? this.viaPoint(from.p, to.p) : null, t: 0, dur: Math.max(0.001, duration), hold: hold || this.keyHold, after: 0 };
    this.mode = 'key';
    this.heldKey = typeof key === 'string' ? key : null;
  }
  release(duration = 1.2) {
    // An instant key no intro led up to (the story's K1 cut when the intro is
    // off, or a deep link) is a stand-in nobody has watched: cut straight to
    // the settled follow pose, so the first frame he is seen in is the right
    // one, not a glide down out of the trees over the top of his hat.
    const f = this.flight;
    if (this.reducedMotion || (this.mode === 'key' && f && f.dur <= 0.01 && !this.overridden)) {   // (reduced motion: always a cut)
      this.blendBack = null; this.snapNext = true;
    } else {
      // ease back into the follow camera from wherever we are. The blend runs
      // on the wall clock, not the frame's clamped step: the intro's settle
      // beat hands over this way, and on a slow frame rate a blend counted in
      // 0.1 s steps was still on its way down from 11 m when the intro ended,
      // so the first frames he was free to walk showed only his hat. During
      // the intro its length is fixed (the beat's own), so it lands with it.
      const intro = !!globalThis.Runemere?.intro?.running;
      this.blendBack = { from: this.pose(), t: 0, t0: performance.now(), dur: Math.max(0.001, duration), fit: duration > 0.1, exact: intro };
    }
    this.mode = 'follow'; this.flight = null; this.heldKey = null; this.followInit = false;
  }
  setOverride(fn) { this.override = fn; if (fn) this.overridden = true; if (!fn && this.mode === 'override') this.mode = 'follow'; }
  // where the camera is and looks now: the look point is read off the lens
  // itself (a story camera (the intro) turns it without telling the rig, and
  // a blend that started from the rig's stale look point began by staring
  // down at his hat from 11 m up)
  pose() {
    const p = this.camera.position.clone(), d = this.camera.getWorldDirection(new THREE.Vector3());
    return { p, at: p.clone().addScaledVector(d, Math.max(2, p.distanceTo(this.look))), fov: this.camera.fov };
  }
  apply(pose) {
    this.camera.position.copy(pose.p); this.look.copy(pose.at); this.camera.lookAt(pose.at);
    if (Math.abs(this.camera.fov - pose.fov) > 0.01) { this.camera.fov = pose.fov; this.camera.updateProjectionMatrix(); }
  }
// between two poses: the view turns by angle (a look-at point moved in a
  // straight line can pass close to the lens and whip it round), and the path
  // bends through `via` if there is one
  lerpPose(a, b, k, via = null) {
    const p = a.p.clone().lerp(b.p, k);
    if (via) p.set(0, 0, 0).addScaledVector(a.p, (1 - k) * (1 - k)).addScaledVector(via, 2 * k * (1 - k)).addScaledVector(b.p, k * k);
    p.y = Math.max(p.y, this.groundAt(p.x, p.z) + 0.8);   // a straight line between two clear poses can still cut through a hill
    const A = lookOf(a), B = lookOf(b), yaw = A.yaw + angleTo(A.yaw, B.yaw) * k, el = A.el + (B.el - A.el) * k, r = A.r + (B.r - A.r) * k;
    return { p, at: new THREE.Vector3(Math.sin(yaw) * Math.cos(el), Math.sin(el), Math.cos(yaw) * Math.cos(el)).multiplyScalar(r).add(p), fov: a.fov + (b.fov - a.fov) * k };
  }
  // a bend that takes a flight round the solid meshes in its way, or null if
  // the straight line is clear: the smallest one, sideways or upwards
  viaPoint(a, b) {
    const len = a.distanceTo(b), p = new THREE.Vector3(), q = new THREE.Vector3(), d = new THREE.Vector3(), via = new THREE.Vector3();
    if (!this.colliders.length || len < 2) return null;
    const side = new THREE.Vector3(b.z - a.z, 0, a.x - b.x).normalize();
    const clear = (v) => {
      p.copy(a);
      for (let i = 1; i <= 24; i++) {
        const k = i / 24;
        q.set(0, 0, 0).addScaledVector(a, (1 - k) * (1 - k)).addScaledVector(v, 2 * k * (1 - k)).addScaledVector(b, k * k);
        const l = d.subVectors(q, p).length();
        if (l > 1e-3 && firstHit(p, d.divideScalar(l), 0, l + (i > 2 && i < 22 ? 1.2 : 0), this.colliders) < Infinity) return false;
        if (q.y < this.groundAt(q.x, q.z) + 1) return false;
        p.copy(q);
      }
      return true;
    };
    if (clear(via.lerpVectors(a, b, 0.5))) return null;
    for (let s = 0.25; s <= 1.5; s += 0.25) for (const [x, y] of [[1, 0], [-1, 0], [0.7, 0.7], [-0.7, 0.7], [0, 1]]) {
      via.lerpVectors(a, b, 0.5).addScaledVector(side, x * s * len); via.y += y * s * len;
      if (clear(via)) return via;
    }
    return null;
  }

  // FOV punch: narrows (deg < 0) or widens the lens with a fast attack and an eased release
  punchLens(deg = -4, ms = 280) { if (!this.reducedMotion) Object.assign(this.punch, { deg, t: 0, ms: Math.max(60, ms) }); }
  punchNow(dt) {
    const P = this.punch;
    if (P.t >= 1) return 0;
    P.t = Math.min(1, P.t + (dt * 1000) / P.ms);
    const a = 0.18, x = P.t;   // in over the first 18%, out on an ease
    return P.deg * (x < a ? Math.sin((x / a) * Math.PI / 2) : 1 - ease((x - a) / (1 - a)));
  }

  // landmark groups whose solid meshes keep the view clear (foliage excluded)
  setColliders(roots) { this.colliderRoots = roots.filter(Boolean); this.collectColliders(); }
  collectColliders() {
    const out = [];
    for (const r of this.colliderRoots) r.traverse((o) => { if (isCollider(o)) out.push(o); });
    // and the scenery's solid things: the cherry trunks, the groves, and the
    // roadside lanterns and stones (props: low enough that the ray from his
    // head passes over them while they still hide his legs, so keepClear also
    // looks past them from his knees and hips)
    const parts = globalThis.Runemere?.scenery?.parts || {}, props = [];
    for (const k of ['cherries', 'groves']) for (const o of parts[k]?.meshes || []) if (isCollider(o)) out.push(o);
    for (const k of ['lanterns', 'stones']) for (const o of parts[k]?.meshes || []) if (o.isMesh && o.visible && o.count > 0) { out.push(o); props.push(o); }
    this.colliders = out; this.props = props;
    // each prop as [x, z, radius, top] (world), for propsClear
    const sp = [];
    for (const m of props) {
      const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox();
      const b = g.boundingBox, hx = Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
      for (let i = 0; i < (m.isInstancedMesh ? m.count : 1); i++) {
        if (m.isInstancedMesh) m.getMatrixAt(i, _M); else _M.identity();
        _M.premultiply(m.matrixWorld); _M.decompose(_cp, _cq, _cs);
        sp.push(_cp.x, _cp.z, hx * Math.max(_cs.x, _cs.z), _cp.y + b.max.y * _cs.y);
      }
    }
    this.propSpots = new Float32Array(sp);
  }

  // the stop's shot weight, the dolly and the framing for this frame
  chaseParams(dt, focus, moving) {
    const P = this.portrait(), F = FRAMING, c = this.ch;
    const S = F.shotS;
    const at = !moving && this.stop && SHOTS[this.stop] ? this.stop : (this.panelOpen && this.stop && SHOTS[this.stop] ? this.stop : null);
    if (at) c.shot = at;
    // arriving at a stop, the visitor's zoom and tilt ease out into its shot;
    // touching them again there keeps them
    if (at !== this.atStop) { this.atStop = at; this.resetSince = at ? performance.now() : 0; }
    if (this.resetSince && this.lastInput > this.resetSince) this.resetSince = 0;
    if (this.resetSince) {
      const e = this.reducedMotion ? 1 : damp(3, dt);
      this.zoomK += (1 - this.zoomK) * e; this.pitchUser -= this.pitchUser * e;
    }
    if (this.reducedMotion) {   // cuts, not eases
      c.shotT = at ? 1 : 0; c.dollyT = at && this.panelOpen ? 1 : 0;
    } else {
      c.shotT = THREE.MathUtils.clamp(c.shotT + (at ? dt : -dt * 1.5) / S, 0, 1);
      c.dollyT = THREE.MathUtils.clamp(c.dollyT + (at && this.panelOpen ? dt : -dt * 1.5) / S, 0, 1);
    }
    const w = c.sw = ease(c.shotT);
    const s = w > 0 && c.shot ? shotFor(c.shot, P) : null;
    const mix = (a, b) => (s && b !== undefined ? a + (b - a) * w : a);
    const scr = P ? F.screenP : F.screen;
    const dolly = 1 - (1 - F.dolly) * ease(c.dollyT);
    c.R = mix(P ? F.distP : F.dist, s && s.dist) * dolly * this.zoomK;
    c.pitch = THREE.MathUtils.clamp(D2R(mix(P ? F.pitchP : F.pitch, s && s.pitch)) + this.pitchUser, D2R(-6), D2R(62));
    c.fov = mix(P ? F.fovP : F.fov, s && s.fov);
    c.sx = THREE.MathUtils.clamp(mix(scr[0], s && s.screen[0]) - F.lead * c.lead * (1 - w), 0.25, 0.75);
    c.sy = mix(scr[1], s && s.screen[1]);
    const vw = this.camera.view;
    if (vw && vw.enabled) {
      // a view offset (the story's panel inset moves the image off the panel):
      // the same framing inside the part of the screen that is left
      const ox = vw.offsetX / vw.fullWidth, oy = vw.offsetY / vw.fullHeight;
      c.sx = c.sx * (1 - 2 * ox) + ox; c.sy = c.sy * (1 - 2 * oy) + oy;
    } else if (!P) c.sx -= F.panelShift * ease(c.dollyT);   // our own panel takes the right of a landscape screen
    c.lookY = mix(F.lookY, s && s.lookY);
    c.pivot.set(focus.x, focus.y + c.lookY, focus.z);
    return s;
  }
  updateYaw(dt, focus, focusYaw, moving, s) {
    const F = FRAMING, c = this.ch, manual = performance.now() - this.lastInput < 2500;
    let target = null, rate = 0;
    if (s && c.shotT > 0) {
      const f = toWorld(s.face[0], s.face[1], 0);
      target = Math.atan2(-(f.x - focus.x), -(f.z - focus.z)) + D2R(s.swing); rate = 1.6;   // the authored angle
    } else if (moving && !this.steering) { target = focusYaw + Math.PI; rate = F.yawRate; }                       // swing in behind the walk, lazily
    if (manual) this.yawS.v = 0;
    else if (target !== null && s && this.reducedMotion) { this.yaw = target; this.yawS.v = 0; }   // a cut
    else if (target !== null) this.yaw += springStep(this.yawS, angleTo(this.yaw, target), 2 * rate, dt, TURN_MAX);
    else this.yaw += (this.yawS.v *= Math.exp(-6 * dt)) * dt;
    // look-ahead: walking across the frame he slides to the trailing side
    const v = moving ? 1 : 0;
    const across = Math.sin(focusYaw - this.yaw) * v;   // his walk along the camera's right
    c.lead += (across - c.lead) * damp(1.2, dt);
  }
  // the camera at the full chase distance for this yaw and pitch
  chasePose(out) {
    const c = this.ch, h = c.R * Math.cos(c.pitch);
    out.set(c.pivot.x + Math.sin(this.yaw) * h, c.pivot.y + c.R * Math.sin(c.pitch), c.pivot.z + Math.cos(this.yaw) * h);
    out.y = Math.max(out.y, this.groundAt(out.x, out.z) + 0.8);
    return out;
  }
  groundAt(x, z) { return Math.max(this.terrain.heightAt(x, z), this.terrain.waterAt(x, z) ?? -99); }
  // The chase camera is eased as an offset round his head: the offset turns
  // along an arc and changes length on its own, so a camera moving to a new
  // spot swings round him instead of cutting through him.
  smooth(pos, tgt, head, k) {
    const r = this.rig;
    if (!r.on || r.head.distanceTo(head) > 6) { r.on = true; r.head.copy(head); r.off.subVectors(pos, head); }
    r.head.lerp(head, k);
    _to.subVectors(tgt, head);
    const la = r.off.length(), lb = _to.length();
    r.off.divideScalar(la || 1).lerp(_to.divideScalar(lb || 1), k).normalize().multiplyScalar(la + (lb - la) * k);
    pos.copy(r.head).add(r.off);
  }
  // how far from his head towards p the view is clear: one ray against the
  // solid landmark meshes, a sweep over the terrain
  clearAlong(head, p) {
    _dir.subVectors(p, head);
    const len = _dir.length();
    if (len < 0.3) return len;
    _dir.divideScalar(len);
    let best = len;
    if (this.colliders.length) {
      best = Math.min(best, firstHit(head, _dir, 0.4, len, this.colliders));
    }
    for (let t = 0.5; t < best; t += 0.35) {
      const x = head.x + _dir.x * t, y = head.y + _dir.y * t, z = head.z + _dir.z * t;
      if (y < this.groundAt(x, z) + 0.35) { best = t; break; }
    }
    return best;
  }
  // the camera stops just in front of the first solid thing in the way: in
  // fast (25 m/s), out slowly (4 m/s); brought close, it lifts over his head
  keepClear(pos, head, dt) {
    let best = this.clearAlong(head, pos);
    const len = pos.distanceTo(head);
    if (len < 0.3) return;
    const pc = this.propsClear(pos, head, len);
    const want = Math.min(best >= len ? len : Math.max(0.6, best - 0.35), pc.len);
    this.clampLen = want < this.clampLen ? Math.max(want, Math.min(this.clampLen, len) - dt * 25) : Math.min(want, this.clampLen + dt * 4);
    let lift = pc.lift;
    if (this.clampLen < len) {
      { _dir.subVectors(pos, head).normalize(); pos.copy(head).addScaledVector(_dir, this.clampLen); }   // (the direction first: copying head into pos first left it zero, and the camera sat on his head)
      if (this.clampLen < 2.2) lift = Math.max(lift, (2.2 - this.clampLen) * 1.8);
    }
    this.clampLift += THREE.MathUtils.clamp(lift - this.clampLift, -dt * 8, dt * 8);
    pos.y += this.clampLift;
  }
  // The roadside lanterns and stones: at 86, 108 at night a lantern stood
  // just in front of a phone's lens, its roof and glowing 'o' filling the
  // bottom third over his legs, and the ray from his head passed over it. Any
  // prop between him and the lens, in the frame and either near the lens
  // (under 4.5 m) or across his body: the camera comes in past it, or, if
  // that would bring it in too close (the prop stands near him), rises until
  // the line from his knees to the lens clears its top.
  // Returns { len: the length along the head ray to keep to, lift: metres up }.
  propsClear(pos, head, len) {
    const r = this._pc || (this._pc = { len: Infinity, lift: 0 });
    r.len = Infinity; r.lift = 0;
    const S = this.propSpots;
    if (!S || !S.length) return r;
    const hx = pos.x - head.x, hz = pos.z - head.z, hl = Math.hypot(hx, hz);
    if (hl < 1.5) return r;
    const ux = hx / hl, uz = hz / hl;
    const fovV = D2R(this.camera.fov), tanH = Math.tan(fovV / 2) * this.camera.aspect;
    const knee = head.y - 1.0;
    for (let i = 0; i < S.length; i += 4) {
      const dx = S[i] - head.x, dz = S[i + 1] - head.z, rad = S[i + 2];
      if (Math.abs(dx) > hl + 4 || Math.abs(dz) > hl + 4) continue;
      const along = dx * ux + dz * uz, lat = Math.abs(dx * uz - dz * ux);
      if (along < 0.8 || along > hl + rad) continue;              // beside or ahead of him, or behind the lens
      const dc = hl - along;                                       // in front of the lens by
      if (lat > dc * tanH + rad) continue;                         // out of the frame
      if (dc > 4.5 && lat > rad + 0.5) continue;                   // far from the lens and clear of him
      const pull = (along - rad - 0.7) / hl * len;                 // just past it
      if (pull >= len * 0.55) { r.len = Math.min(r.len, pull); continue; }
      const top = S[i + 3] + 0.2, k = along / hl;                  // else over it
      const need = knee + (top - knee) / Math.max(0.15, k) - pos.y;
      r.lift = Math.max(r.lift, THREE.MathUtils.clamp(need, 0, 2.5));
    }
    return r;
  }
  // The cherry crowns as discs (crownDiscs below), read from the world once it exists.
  collectCrowns() {
    const RM = globalThis.Runemere;
    if (!RM) return;
    this.crowns = crownDiscs(RM.scenery?.parts?.cherries?.meshes);
  }
  // Keep the lens out from under the blossom: a camera under a crown's edge,
  // or behind it, looks up into a wall of petals (the desktop spawn showed
  // little else). If the line from his head to the camera passes under or
  // through a crown, the camera comes in to just in front of it (at most 40%
  // nearer than its framing distance, so he never fills the screen). A crown he
  // stands under himself is left alone (there is nowhere better to go).
  // Eased as keepClear: in fast, out slowly.
  keepOutOfCrowns(pos, head, dt) {
    if (!this.crowns) this.collectCrowns();
    const C = this.crowns, len = pos.distanceTo(head);
    let want = Infinity;
    if (C && C.length && len > 1.5) {
      const dx = pos.x - head.x, dz = pos.z - head.z, a = dx * dx + dz * dz;
      for (let i = 0; i < C.length && a > 1e-6; i += 5) {
        const r = C[i + 2] + 0.3, ox = head.x - C[i], oz = head.z - C[i + 1];   // (the disc is already a little inside the cards' reach: a line that only grazes the rim leaves the crown at the side of the frame, which is the look; the old 0.8 m pulled the spawn camera in to the very next crown's rim)
        const c = ox * ox + oz * oz - r * r;
        if (c <= 0) continue;                                  // he is under it
        const b = ox * dx + oz * dz;
        if (b >= 0) continue;                                  // it is not behind him
        const disc = b * b - a * c;
        if (disc <= 0) continue;
        const t = (-b - Math.sqrt(disc)) / a;                  // where the line reaches its rim (0..1)
        if (t >= 1) continue;
        const y = head.y + (pos.y - head.y) * t;
        if (y < C[i + 3] - 1.6 || y > C[i + 4]) continue;      // well under its blossom, or over it
        want = Math.min(want, Math.max(len * 0.6, t * len - 0.5));   // (no nearer than 0.6 of the way: a rim right behind him is better half-cleared than his back filling the screen)
      }
    }
    this.softLen = want < this.softLen ? Math.max(want, Math.min(this.softLen, len) - dt * 12) : Math.min(want, this.softLen + dt * 3);
    if (this.softLen < len) { _dir.subVectors(pos, head).normalize(); pos.copy(head).addScaledVector(_dir, this.softLen); }
  }

  // The point to lookAt from cp so that target lands at screen point (sx, sy)
  // (0..1 from the top left) with a vertical lens of fov degrees.
  aimAt(cp, target, sx, sy, fov, out) {
    _ad.subVectors(target, cp);
    const L = _ad.length() || 1; _ad.divideScalar(L);
    _ar.crossVectors(_ad, this.camera.up).normalize(); _au.crossVectors(_ar, _ad);
    const tv = Math.tan(D2R(fov) / 2), th = tv * this.camera.aspect;
    return out.copy(target).addScaledVector(_ar, -(2 * sx - 1) * th * L).addScaledVector(_au, -(1 - 2 * sy) * tv * L);
  }

  // the follow pose for the reader at `focus`: { p, at (the aim point), fov }
  followPose(focus, focusYaw, moving, dt) {
    const s = this.chaseParams(dt, focus, moving);
    this.updateYaw(dt, focus, focusYaw, moving, s);
    const c = this.ch;
    const want = this.chasePose(new THREE.Vector3());
    _hn.set(focus.x, focus.y + 1.5, focus.z);
    if (!this.followInit) { this.followInit = true; this.rig.on = false; this.smoothP = want.clone(); this.rig.look.copy(c.pivot); this.clampLen = Infinity; this.softLen = Infinity; }
    const k = damp(3.2, dt);
    this.smooth(this.smoothP, want, _hn, k);
    this.rig.look.lerp(c.pivot, damp(6, dt));
    const p = this.smoothP.clone();
    this.keepClear(p, _hn, dt);
    this.keepOutOfCrowns(p, _hn, dt);
    p.y = Math.max(p.y, this.groundAt(p.x, p.z) + 0.8);
    const at = this.aimAt(p, this.rig.look, c.sx, c.sy, c.fov, new THREE.Vector3());
    // Brought in (a wall, a crown behind him), the lens nears him and his feet
    // sink down the frame, under the nav strip on a desktop: then aim so his
    // feet sit on that line instead (the view tips down only as far as that).
    const vw = this.camera.view;
    if (!(vw && vw.enabled)) {
      const lim = this.portrait() ? FRAMING.feetMaxP : FRAMING.feetMax;
      _ft.copy(this.rig.look); _ft.y -= c.lookY;
      if (this.screenY(p, at, _ft, c.fov) > lim) this.aimAt(p, _ft, c.sx, lim, c.fov, at);
    }
    return { p, at, fov: c.fov };
  }
  // where `q` lands down the screen (0 top, 1 bottom) seen from cp looking at `at`
  screenY(cp, at, q, fov) {
    _ad.subVectors(at, cp).normalize();
    _ar.crossVectors(_ad, this.camera.up).normalize(); _au.crossVectors(_ar, _ad);
    _v.subVectors(q, cp);
    const z = _v.dot(_ad);
    return z > 0.01 ? 0.5 - _v.dot(_au) / z / (2 * Math.tan(D2R(fov) / 2)) : 0;
  }

  update(dt, focus, focusYaw, moving) {
    if (this.override && this.override(dt, this.camera)) { this.mode = 'override'; return; }
    if (this.mode === 'override') this.mode = 'follow';
    if (this.mode === 'key' && this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.dur);
      this.apply(this.lerpPose(f.from, f.to, ease(f.t), f.via));
      if (f.t >= 1 && !f.hold && (f.after += dt) > 0.5) this.release(this.reducedMotion ? 0.01 : 1.6);
      return;
    }
    if (this.mode === 'intro') return;      // driven by the intro
    // handing over at a stop: the follow camera goes straight to the settled
    // shot (nobody sees it yet), so the blend has one fixed place to go
    if (this.blendBack && this.blendBack.fit && this.stop && !moving) this.settle(focus, focusYaw);
    // the first follow frame after an unwatched cut (see release): settled already
    if (this.snapNext) { this.snapNext = false; this.settle(focus, focusYaw); }
    let pose = this.followPose(focus, focusYaw, moving, dt);
    if (this.blendBack) {
      const b = this.blendBack;
      if (b.fit) {   // far to turn: take longer over it rather than whip round
        const A = lookOf(b.from), B = lookOf(pose);
        if (!b.exact) b.dur = Math.max(b.dur, Math.hypot(angleTo(A.yaw, B.yaw), B.el - A.el) * 1.5 / TURN_MAX);
        b.fit = false;
        b.via = this.viaPoint(b.from.p, pose.p);
      }
      b.t = Math.min(1, (performance.now() - b.t0) / 1000 / b.dur);
      const e = b.t * b.t * (3 - 2 * b.t);
      pose = this.lerpPose(b.from, pose, e, b.via);
      // and the view turns onto him early in the move, so he comes into the
      // frame within its first half instead of rising into it at the end
      // (the folio shot ends 11 m up, looking past him at the plinth)
      // (and hands back to the plain blend over the last stretch, which ends
      // on the follow pose's own aim)
      const w = THREE.MathUtils.smoothstep(e, 0, 0.55) * (1 - THREE.MathUtils.smoothstep(e, 0.8, 1));
      if (w > 0) {
        const r = pose.at.distanceTo(pose.p);
        this.aimAt(pose.p, this.rig.look, this.ch.sx, this.ch.sy, pose.fov, _aim);
        _d1.subVectors(pose.at, pose.p).normalize(); _d2.subVectors(_aim, pose.p).normalize();
        pose.at.copy(pose.p).addScaledVector(_d1.lerp(_d2, w).normalize(), r);
      }
      if (this.crowns) outOfCrowns(pose.p, this.crowns, 0.6);   // (the way in never runs through the blossom)
      if (b.t >= 1) this.blendBack = null;
    }
    pose.fov += this.punchNow(dt);
    this.apply(pose);
    // handheld: two slow incommensurate sways, a quarter of a degree
    if (!this.reducedMotion && FRAMING.drift) {
      this.driftT += dt;
      const w = Math.PI * 2 * FRAMING.driftHz, a = D2R(FRAMING.drift);
      this.camera.rotateY(a * (0.7 * Math.sin(this.driftT * w) + 0.3 * Math.sin(this.driftT * w * 2.31 + 1.3)));
      this.camera.rotateX(a * 0.6 * (0.6 * Math.sin(this.driftT * w * 0.77 + 0.4) + 0.4 * Math.sin(this.driftT * w * 1.93 + 2.1)));
    }
  }
  // snap the follow camera behind the reader (after a jump)
  snapBehind(focus, yaw) {
    this.yaw = yaw + Math.PI; this.followInit = false; this.blendBack = null;
    this.zoomK = 1; this.pitchUser = 0;   // travel lands on the authored framing
    this.yawS.v = 0; this.lastInput = 0;
  }
  // put the camera straight onto its settled follow pose (a jump to a stop)
  settle(focus, focusYaw, sec = 3) {
    this.followInit = false;
    for (let t = 0; t < sec; t += 0.05) this.followPose(focus, focusYaw, false, 0.05);
  }
  orbit(dx, dy) {
    this.yaw -= dx * 0.006;
    this.pitchUser = THREE.MathUtils.clamp(this.pitchUser + dy * 0.004, -0.35, 0.8);
    this.lastInput = performance.now();
  }
  zoom(dz) { this.zoomK = THREE.MathUtils.clamp(this.zoomK * Math.exp(dz * 0.001), 0.5, 2.6); this.lastInput = performance.now(); }
  state() {
    const c = this.ch, r3 = (v) => +v.toFixed(3);
    return { mode: this.mode, stop: this.stop, shot: c.sw > 0.5 ? c.shot : null, shotT: r3(c.shotT), dollyT: r3(c.dollyT), R: r3(c.R), pitch: r3(THREE.MathUtils.radToDeg(c.pitch)), fov: r3(c.fov), screen: [r3(c.sx), r3(c.sy)], colliders: this.colliders.length, clamp: Number.isFinite(this.clampLen) ? r3(this.clampLen) : null, crowns: this.crowns ? this.crowns.length / 5 : null, crownLen: Number.isFinite(this.softLen) ? r3(this.softLen) : null };
  }
}

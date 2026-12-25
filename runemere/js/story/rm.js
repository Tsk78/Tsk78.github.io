// init(RM): wires createStory() to r0's world through the RM hook API
// (runemere/README.md §3). Everything here is a default the integrator can
// tune; the story itself only talks to the `world` adapter built below.

import { createStory } from './story.js';
import { sleep } from './util.js';
import { registerServiceWorker, swMessage } from './offline.js';

// Camera key per stop (§7.6). A uses K1, the end frame of the intro.
const STOP_KEY = { A: 'K1', B: 'K2', C: 'K3', D: 'K5', E: 'K6', F: 'K7' };
const SECTION = { arrival: null, home: null, about: 'about', projects: 'works', works: 'works', chronicle: 'chronicle', skills: 'skills', contact: 'contact' };
const FLY_SPEED = 14; // m/s (§7.4), flights capped at 12 s

export default async function init(RM) {
  const { THREE } = RM;
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  const slot = (id) => RM.landmarks?.get?.(id);
  let travelToken = 0;
  let dawned = false;      // the beacon is lit: time stays at dawn
  let beaconFx = null;     // the flame column (beacon-fx.js), made on first ignition
  let crane = null;        // { resolve, skip } while the dawn crane runs
  // our own travel teleports the reader into a stop's trigger; that arrival is
  // ours, not the reader's, so it is ignored until the reader leaves the stop
  // (a time window was not enough: on slow machines the trigger fires late,
  // after a newer panel opened, and swapped it back)
  const suppressed = new Set();

  const ownCamera = (fn) => {
    RM.cameraRig?.setOverride?.(fn ? (dt, cam) => fn(dt, cam) : null);
  };
  const toWorld = (p) => (p ? RM.coords.toWorld(p[0], p[1], p[2]) : null);

  const world = {
    get camera() { return RM.camera; },
    canvas: RM.renderer?.domElement,
    positionOf(id) {
      const s = slot(id);
      if (!s) return null;
      const a = s.anchors?.interact?.[0]?.pos || s.position;
      return a.clone().add(v(0, 6, 0));
    },
    folioPosition() {
      const g = RM.guide?.position || RM.life?.guide?.position || RM.player?.position;
      return g ? g.clone().add(v(0, 1.4, 0)) : null;
    },
    // his box on screen, kasa and body (the labels keep off it: guidance.js)
    heroBox() {
      const P = RM.player, cam = RM.camera, g = P?.position;
      if (!g || !cam || P.object?.visible === false) return null;
      const box = { hero: true, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      const add = (q) => { q.project(cam); if (q.z > 1) return; const x = (q.x * 0.5 + 0.5) * innerWidth, y = (-q.y * 0.5 + 0.5) * innerHeight; box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y); };
      const kasa = P.kasa, top = kasa ? kasa.getWorldPosition(v(0, 0, 0)).y : g.y + 1.9;
      for (let a = 0; a < 6.283; a += 0.785) {
        const c = Math.cos(a), s = Math.sin(a);
        if (kasa) add(kasa.localToWorld(v(c * 0.72, 0, s * 0.72)));
        add(v(g.x + c * 0.32, g.y, g.z + s * 0.32)); add(v(g.x + c * 0.32, top + 0.3, g.z + s * 0.32));
      }
      return box.x1 > box.x0 ? box : null;
    },
    async travelTo(id, { instant } = {}) {
      const s = slot(id);
      if (!s) return;
      if (crane) crane.skip();
      ownCamera(null);   // a held ending pose gives way to travel
      const key = STOP_KEY[id];
      const dist = RM.camera.position.distanceTo(s.position);
      const secs = instant ? 0 : Math.min(12, Math.max(1.2, dist / FLY_SPEED));
      const token = ++travelToken;
      RM.cameraRig?.goToKey?.(key, { duration: secs });
      if (secs) await sleep(secs * 1000);
      if (token !== travelToken) return; // a newer travel took over
      const at = s.anchors?.interact?.[0]?.pos || s.position;
      suppressed.clear(); suppressed.add(id);   // the reader is no longer in any other stop
      RM.player?.teleport?.(at.x, at.z);
    },
    stopTravel() { RM.cameraRig?.release?.(); },
    introBeat(shot, info) {
      RM.emit?.('story:introBeat', { shot, info });
      const c = shot.camera;
      if (info.skipped || info.cut) {
        ownCamera(null);
        RM.cameraRig?.goToKey?.('K1', { duration: 0 });
        return;
      }
      // camera heights are metres above the ground there, as in the rig's
      // camera keys (geo.js CAM_KEYS); read as absolute heights, K0's "z 2"
      // started the opening shot under the hillside. Look-at heights stay absolute.
      const overGround = (q) => { const w = toWorld([q[0], q[1]]); w.y = (RM.terrain?.heightAt?.(w.x, w.z) ?? 0) + Math.max(1.8, q[2] ?? 2); return w; };
      const from = overGround(c.pos), to = overGround(c.to || c.pos);
      const l0 = toWorld(c.look), l1 = toWorld(c.lookTo || c.look);
      const fov0 = c.fov, fov1 = c.fovTo || c.fov;
      world._shot = { from, to, l0, l1, fov0, fov1, local: 0 };
      ownCamera((dt, cam) => {
        const s = world._shot;
        if (!s) return false;
        const k = s.local < 0.5 ? 4 * s.local ** 3 : 1 - (-2 * s.local + 2) ** 3 / 2;
        cam.position.lerpVectors(s.from, s.to, k);
        const g = RM.terrain?.heightAt?.(cam.position.x, cam.position.z);
        if (g !== undefined && cam.position.y < g + 1) cam.position.y = g + 1;   // (never under the ground mid-move)
        cam.lookAt(new THREE.Vector3().lerpVectors(s.l0, s.l1, k));
        cam.fov = fov0 + (fov1 - fov0) * k; cam.updateProjectionMatrix();
        return true;
      });
    },
    introFrame(shot, local) { if (world._shot) world._shot.local = local; },
    introDone() { world._shot = null; ownCamera(null); RM.cameraRig?.goToKey?.('K1', { duration: 0 }); },
    setPanelInset({ right = 0, bottom = 0 }) {
      const cam = RM.camera, w = innerWidth, h = innerHeight;
      if (right) cam.setViewOffset(w, h, right / 2, 0, w, h);
      else if (bottom) cam.setViewOffset(w, h, 0, bottom / 2, w, h);
      else cam.clearViewOffset();
      cam.updateProjectionMatrix();
    },
    light(id, { t } = {}) {
      RM.landmarks?.light?.(id);
      // landmarks.light eases time to lit / 5; hold dawn once the beacon is lit,
      // and crossfade in 1 s with the in-app reduced-motion setting (§5.4)
      const rm = RM.reducedMotion;
      if (dawned) RM.time?.set?.(1, rm ? 1 : 6);
      else if (rm && t != null) RM.time?.set?.(t, 1);
    },
    timeOfDay(t) { if (!RM.landmarks?.light) RM.time?.set?.(dawned ? 1 : t, RM.reducedMotion ? 1 : 6); },
    // The beacon ignites (§2.6): a 12 m glyph flame on the keep, 24 ravens
    // fanning out toward the social links, a rune burst, and dawn (t = 1).
    // restore: lit on an earlier visit, so just show it lit (no ravens, no ramp).
    async beacon({ reducedMotion, restore = false, socials = 2 } = {}) {
      dawned = true;
      RM.time?.set?.(1, restore ? 0.01 : reducedMotion ? 1 : 8);
      try {
        beaconFx = beaconFx || await import('./beacon-fx.js').then((m) => m.createBeaconFx(RM));
        beaconFx.ignite({ reducedMotion, restore });
      } catch (err) { console.warn('[story] beacon flame', err); }
      if (restore || reducedMotion) return;
      const top = beaconFx?.position || toWorld([428, 124, 62]);
      try { RM.life?.magic?.ignite?.({ position: top.clone(), burst: true }); } catch (err) { /* life is optional */ }
      // the ravens leave the rookery in a fan over the Mere (plan compass
      // 125-175 degrees, west-north-west), one heading per social link: into
      // the crane's final view, never across its path (it climbs south-west)
      const n = Math.max(2, socials), dirs = [];
      for (let i = 0; i < n; i++) {
        const a = THREE.MathUtils.degToRad(150 + (i - (n - 1) / 2) * (50 / (n - 1)));
        dirs.push(v(Math.cos(a), 0, -Math.sin(a)));
      }
      try { RM.life?.ambient?.birds?.burst?.(top.clone().add(v(0, -6, 0)), dirs); } catch (err) { /* life is optional */ }
    },
    // The dawn crane (§2.6, §7.6): rise beside the keep with the flame and the
    // dawn sun behind it, then climb to z ~95 and turn west to look over the
    // Mere, where every lit landmark glows and skipped ones are embers, 12 s. Frame-driven (resolves when the shot ends; capped at 30 s
    // of wall time on slow machines). Reduced motion: a cut to the end pose
    // (the story covers it with an ink wash). The pose is held afterwards
    // until travel or free roam.
    dawnCrane({ reducedMotion } = {}) {
      if (crane) crane.skip();
      const cam = RM.camera;
      const PA = toWorld([398, 112, 46]), LA = toWorld([428, 124, 66]);
      const PB = toWorld([372, 72, 96]), LB = toWorld([205, 190, 0]);   // the Mere and its ring of lanterns
      const P0 = cam.position.clone(), d0 = new THREE.Vector3(); cam.getWorldDirection(d0);
      const fov0 = cam.fov, fovEnd = Math.min(60, Math.max(42, fov0));
      const dir = (from, to) => to.clone().sub(from).normalize();
      const yawOf = (d) => Math.atan2(d.x, d.z), pitchOf = (d) => Math.asin(Math.max(-1, Math.min(1, d.y)));
      const ease = (x) => x * x * x * (x * (6 * x - 15) + 10);   // smootherstep: zero speed and acceleration at the ends
      const lerpAngle = (a, b, k) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * k; };
      const dA = dir(PA, LA), dB = dir(PB, LB);
      const look = new THREE.Vector3();
      let t = reducedMotion ? 12 : 0;
      const pose = (c) => {
        let pos, yaw, pitch;
        if (t < 3.5) {
          const k = ease(t / 3.5);
          pos = P0.clone().lerp(PA, k);
          yaw = lerpAngle(yawOf(d0), yawOf(dA), k); pitch = pitchOf(d0) + (pitchOf(dA) - pitchOf(d0)) * k;
        } else {
          const k = ease(Math.min(1, (t - 3.5) / 8.5));
          pos = PA.clone().lerp(PB, k);
          yaw = lerpAngle(yawOf(dA), yawOf(dB), k); pitch = pitchOf(dA) + (pitchOf(dB) - pitchOf(dA)) * k;
        }
        c.position.copy(pos);
        look.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).add(pos);
        c.lookAt(look);
        const f = fov0 + (fovEnd - fov0) * Math.min(1, t / 12);
        if (Math.abs(c.fov - f) > 1e-3) { c.fov = f; c.updateProjectionMatrix(); }
      };
      return new Promise((resolve) => {
        const finish = () => { if (!crane) return; crane = null; clearTimeout(cap); resolve(); };
        const cap = setTimeout(finish, reducedMotion ? 900 : 30000);
        crane = { skip() { t = 12; finish(); } };
        ownCamera((dt, c) => {
          t = Math.min(12, t + dt);
          pose(c);
          if (t >= 12 && crane && !reducedMotion) finish();
          return true;   // keep holding the end pose
        });
      });
    },
    skipCrane() { crane?.skip(); },
    releaseCamera() { crane?.skip(); ownCamera(null); },
    freeRoam() { crane?.skip(); ownCamera(null); RM.cameraRig?.release?.(); if (RM.player) RM.player.locked = false; },
    // sound (§1.3 audio): life's synth starts only from this user gesture; the
    // service worker is told so it may cache audio from now on (never before)
    sound(on) {
      try { RM.life?.sound?.setMuted?.(!on); } catch (err) { /* life is optional */ }
      swMessage({ type: 'sound', on });
    },
    egg(info) { RM.emit?.('story:egg', info); },
    stone(index, group) { RM.emit?.('story:stone', { index, group }); },
    filterWorks(projects) { RM.emit?.('story:filterWorks', { projects }); },
    chronicle(d) { RM.emit?.('story:chronicle', d); },
    idleNudge(id) { RM.emit?.('story:idleNudge', { stop: id }); },
    landmarkStates(states) { RM.emit?.('story:landmarkStates', states); },
    reducedMotion(on) { RM.reducedMotion = on; },
    reset() { dawned = false; beaconFx?.douse(); RM.time?.set?.(0, 1); },
  };

  const story = await createStory({
    content: RM.content || 'content.json',
    world,
    playIntro: RM.params?.get('intro') !== '0' && !RM.params?.has('at'),
  });
  story.on('*', (type, detail) => RM.emit?.(`story:${type}`, detail));
  RM.story = story;
  RM.heroBox = () => world.heroBox();   // his box on screen, for tests
  registerServiceWorker({ disabled: RM.params?.get('sw') === '0' });

  return {
    update(dt) { story.update(RM.camera); },
    onEnterLandmark(s) {
      if (!s || !STOP_KEY[s.id]) return;
      if (suppressed.has(s.id)) return;
      if (story.panels.isOpen) return;   // reading: walking into a trigger never swaps the panel
      story.onEnterLandmark(s.id);
    },
    onLeaveLandmark(s) { if (s) suppressed.delete(s.id); },
    openContent(section, id) {
      if (section === 'projects' && id) return story.openContent('project', id);
      const kind = SECTION[section];
      if (kind) return story.openContent(kind);
      return false;
    },
    intro: async () => { await story.introDone; },
    dispose() { ownCamera(null); beaconFx?.dispose(); },
  };
}

// init(RM): wires createStory() to r0's world through the RM hook API
// (runemere/README.md §3). Everything here is a default the integrator can
// tune; the story itself only talks to the `world` adapter built below.

import { createStory } from './story.js';
import { sleep } from './util.js';

// Camera key per stop (§7.6). A uses K1, the end frame of the intro.
const STOP_KEY = { A: 'K1', B: 'K2', C: 'K3', D: 'K5', E: 'K6', F: 'K7' };
const SECTION = { arrival: null, home: null, about: 'about', projects: 'works', works: 'works', chronicle: 'chronicle', skills: 'skills', contact: 'contact' };
const FLY_SPEED = 14; // m/s (§7.4), flights capped at 12 s

export default async function init(RM) {
  const { THREE } = RM;
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  const slot = (id) => RM.landmarks?.get?.(id);
  let travelToken = 0;
  let suppress = { id: null, until: 0 }; // our own travel teleports the reader into a trigger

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
    async travelTo(id, { instant } = {}) {
      const s = slot(id);
      if (!s) return;
      const key = STOP_KEY[id];
      const dist = RM.camera.position.distanceTo(s.position);
      const secs = instant ? 0 : Math.min(12, Math.max(1.2, dist / FLY_SPEED));
      suppress = { id, until: performance.now() + secs * 1000 + 500 };
      const token = ++travelToken;
      RM.cameraRig?.goToKey?.(key, { duration: secs });
      if (secs) await sleep(secs * 1000);
      if (token !== travelToken) return; // a newer travel took over
      const at = s.anchors?.interact?.[0]?.pos || s.position;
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
      const from = toWorld(c.pos), to = toWorld(c.to || c.pos);
      const l0 = toWorld(c.look), l1 = toWorld(c.lookTo || c.look);
      const fov0 = c.fov, fov1 = c.fovTo || c.fov;
      world._shot = { from, to, l0, l1, fov0, fov1, local: 0 };
      ownCamera((dt, cam) => {
        const s = world._shot;
        if (!s) return false;
        const k = s.local < 0.5 ? 4 * s.local ** 3 : 1 - (-2 * s.local + 2) ** 3 / 2;
        cam.position.lerpVectors(s.from, s.to, k);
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
    light(id) { RM.landmarks?.light?.(id); },
    timeOfDay(t) { if (!RM.landmarks?.light) RM.time?.set?.(t, 6); },
    async beacon({ reducedMotion }) {
      RM.time?.set?.(1, reducedMotion ? 0.5 : 8);
      RM.emit?.('story:beacon', {});
      // dawn crane: K7 up to (440, 110, 90) looking back at the arch (§2.6, §7.6)
      if (reducedMotion) return;
      const from = RM.camera.position.clone(), to = toWorld([440, 110, 90]);
      const look = toWorld([70, 60, 0]);
      let t = 0;
      ownCamera((dt, cam) => {
        t = Math.min(1, t + dt / 12);
        const k = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        cam.position.lerpVectors(from, to, k); cam.lookAt(look);
        return true;
      });
      await sleep(12000);
    },
    freeRoam() { ownCamera(null); RM.cameraRig?.release?.(); if (RM.player) RM.player.locked = false; },
    sound(on) { RM.emit?.('story:sound', { on }); },
    egg(info) { RM.emit?.('story:egg', info); },
    stone(index, group) { RM.emit?.('story:stone', { index, group }); },
    filterWorks(projects) { RM.emit?.('story:filterWorks', { projects }); },
    chronicle(d) { RM.emit?.('story:chronicle', d); },
    idleNudge(id) { RM.emit?.('story:idleNudge', { stop: id }); },
    landmarkStates(states) { RM.emit?.('story:landmarkStates', states); },
    reducedMotion(on) { RM.reducedMotion = on; },
  };

  const story = await createStory({
    content: RM.content || 'content.json',
    world,
    playIntro: RM.params?.get('intro') !== '0' && !RM.params?.has('at'),
  });
  story.on('*', (type, detail) => RM.emit?.(`story:${type}`, detail));
  RM.story = story;

  return {
    update(dt) { story.update(RM.camera); },
    onEnterLandmark(s) {
      if (!s || !STOP_KEY[s.id]) return;
      if (s.id === suppress.id && performance.now() < suppress.until) return;
      story.onEnterLandmark(s.id);
    },
    onLeaveLandmark() {},
    openContent(section, id) {
      if (section === 'projects' && id) return story.openContent('project', id);
      const kind = SECTION[section];
      if (kind) return story.openContent(kind);
      return false;
    },
    intro: async () => { await story.introDone; },
    dispose() { ownCamera(null); },
  };
}

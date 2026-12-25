// init(RM): the hook runemere/js/main.js calls (contract in runemere/README.md).
// Wires the life modules into the world. The world's own sky.js owns lights,
// fog and the day cycle, so the schedule module is left out; instead the
// shared env (night, dawn, light, birds) follows RM.time every frame.
// Placed here (plan §5.1): koi under Koi Bridge, off Hearth jetty and in the
// heron's shallows; moths at the landmark lanterns; Hearthstead's chimney
// smoke; falls mist; denser fireflies at A and E; and, from creatures.js and
// npcs.js, the palfrey, heron, deer, ravens, Tinker, Scrivener and Ferrywoman.
import * as THREE from 'three';
import { createLife } from './index.js';
import { smooth } from './glyphs.js';
import { createCreatures } from './creatures.js';
import { createNPCs } from './npcs.js';
import { rawUniforms } from '../../../js/ascii.js';

const STAND = { A: [64, 51], B: [124, 174], C: [178, 252], D: [320, 280], E: [400, 222], F: [412, 118] };

export default function init(RM) {
  const tier = RM.mobile ? 'medium' : 'high';
  const time = { get t() { return RM.time.t; }, get dayPhase() { return RM.time.t; } };
  // the terrain answers a surface height (or null); life wants { y, vx, vz }
  const waterAt = (x, z) => { const y = RM.terrain.waterAt(x, z); return y === null || y === undefined ? null : { y, vx: 0, vz: 0 }; };
  const life = createLife({
    scene: RM.scene, camera: RM.camera, layer: RM.fxScene, depth: rawUniforms,
    heightAt: RM.terrain.heightAt, waterAt,
    player: RM.player, time, tier, reducedMotion: RM.reducedMotion,
  }, { schedule: false });
  RM.life = life;
  if (life.folio) RM.guide = life.folio;
  const P = (x, y, up = 0) => { const v = RM.coords.toWorld(x, y); v.y += up; return v; };
  const amb = life.ambient || {};
  const off = [];
  const on = (ev, fn) => { RM.on(ev, fn); off.push(() => RM.off(ev, fn)); };

  // ------------------------------------------------ ambient placements
  // koi (14, plan §5.1): under Koi Bridge, off Hearth jetty, in the heron's shallows
  const ponds = [];
  if (amb.koi && RM.params.get('koi') !== '0') {
    const pond = (x, y, rx, rz, count) => { const c = P(x, y); const w = RM.terrain.waterAt(c.x, c.z); if (w === null) return; ponds.push(amb.koi.addPond({ center: new THREE.Vector3(c.x, w, c.z), rx, rz, y: w, count })); };
    pond(281, 254, 2.4, 6, 6);
    pond(170, 172, 7, 5, 5);
    pond(203, 133, 6, 4, 3);
  }
  // falls mist at the plunge pool, denser fireflies at A and E
  if (amb.mist) amb.mist.addSource(P(300, 294, 2.5), 6, 4);
  if (amb.fireflies) { amb.fireflies.addZone(P(66, 56), 14, 70); amb.fireflies.addZone(P(408, 230), 16, 80); }
  // moths at every lantern; Hearthstead's chimney; both follow the models in
  const moths = new Map(), chimneys = new Map();
  const dress = (s) => {
    if (!s) return;
    if (amb.moths && !moths.has(s.id)) {
      // lanterns and embers first, then lit windows (the keep, the tower)
      const rank = { lantern: 0, ember: 0, fill: 1 };
      const L = (s.anchors?.light || []).filter((a) => a.role in rank).sort((a, b) => rank[a.role] - rank[b.role]).slice(0, 4);
      if (L.length) moths.set(s.id, L.map((a) => ({ a, h: amb.moths.addLantern(a.pos, { count: RM.mobile ? 3 : 6, lit: a.role !== 'ember' || s.lit }) })));
    }
    const ex = s.manifest?.extra?.chimney_smoke;
    if (amb.smoke && ex && s.modelRoot && !chimneys.has(s.id)) chimneys.set(s.id, amb.smoke.addChimney(s.modelRoot.localToWorld(new THREE.Vector3(...ex)), { rate: 6 }));
  };
  for (const s of RM.landmarks.list) if (s.stop) dress(s);   // blockouts too; models re-dress below
  on('modelLoaded', (s) => {
    for (const m of moths.get(s.id) || []) { m.h.lit = false; m.h.M.length = 0; }   // the blockout's lanterns are gone
    moths.delete(s.id); dress(s);
  });
  on('landmarkLit', (s) => { for (const m of moths.get(s?.id) || []) m.h.lit = true; });
  if (life.sound) { try { life.sound.addSource({ type: 'ravens', position: P(428, 124, 26) }); } catch (e) { /* optional */ } }

  // --------------------------------------------- creatures and townsfolk
  const creatures = RM.params.get('creatures') !== '0' ? createCreatures(RM, life) : null;
  const npcs = RM.params.get('npcs') !== '0' ? createNPCs(RM, life) : null;
  life.creatures = creatures; life.npcs = npcs;

  const poke = () => life.poke();
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) addEventListener(ev, poke, { passive: true });
  // the story's controls, in paper, wood and cord (sound.js; off until asked)
  const sting = (name) => { try { life.sound?.stinger(name); } catch (e) { /* optional */ } };
  on('story:open', () => sting('project'));
  on('story:close', () => sting('close'));
  on('story:map', () => sting('cloth'));
  on('story:travel', () => sting('cord'));
  on('landmarkLit', () => sting('stamp'));
  const spot = (s) => (s?.anchors?.interact?.[0]?.pos || s?.trigger?.pos || RM.player.position).clone();
  const above = (s) => { const p = spot(s); p.y += 1.2; return p; };
  on('landmarkLit', (s) => { try { life.magic?.confetti(above(s)); } catch (e) { /* optional */ } });
  // travel jumps the reader across the map: Folio comes along, a step to the side
  const keepFolioNear = () => {
    const f = life.folio, p = RM.player.position;
    if (!f || f.state === 'tuck' || f.position.distanceTo(p) < 60) return;
    const yaw = RM.player.yaw || 0;
    try { f.placeAt(new THREE.Vector3(p.x + Math.cos(yaw) * 1.4, 0, p.z - Math.sin(yaw) * 1.4)); } catch (e) { /* optional */ }
  };


  // ------------------------------------------------------------ census
  // which non-hero things moved near each stop in the last `window` seconds
  // (window.Runemere.life.census()); used by the tests and the docs
  const seen = new Map();
  let clock = 0;
  const note = (name, p) => { const k = `${name}@${Math.round(p.x / 4)},${Math.round(p.z / 4)}`; seen.set(k, { name, p: p.clone(), at: clock }); };
  let pruneAt = 0;
  function sample() {
    if (clock > pruneAt) { pruneAt = clock + 5; for (const [k, v] of seen) if (clock - v.at > 30) seen.delete(k); }
    for (const [n, p] of creatures?.moving || []) note(n, p);
    for (const [n, p] of npcs?.moving || []) note(n, p);
    if (life.folio?.position && life.folio.state !== 'tuck') note('folio', life.folio.position);
    for (const pd of ponds) note('koi', pd.center);
    const night = life.env.night;
    if (night > 0.05) for (const z of amb.fireflies?.S ? [[66, 56], [408, 230]] : []) note('fireflies', P(...z));
    for (const [id, list] of moths) for (const m of list) if (m.h.lit) note('moths', m.h.pos);
    for (const [, c] of chimneys) note('smoke', c.pos);
    if (amb.mist) note('falls-mist', P(300, 294));
  }
  life.census = (radius = 50, windowSec = 12) => {
    const res = {};
    for (const [id, [x, y]] of Object.entries(STAND)) {
      const c = P(x, y);
      const names = new Set();
      for (const v of seen.values()) if (clock - v.at <= windowSec && Math.hypot(v.p.x - c.x, v.p.z - c.z) <= radius) names.add(v.name);
      res[id] = [...names].sort();
    }
    return res;
  };

  return {
    update: (dt) => {
      // the shared env follows the world's time of day (sky.js)
      const t = RM.time.t, night = RM.time.night ?? 1;
      const env = life.env;
      env.night = night; env.dawn = 1 - night;
      env.light = 0.3 + 0.5 * (1 - night);
      env.birds = 0.3 + 0.6 * smooth(0.75, 1, t);
      keepFolioNear();
      life.update(dt);
      creatures?.update(dt);
      npcs?.update(dt);
      clock += dt;
      sample();
    },
    onEnterLandmark: (s) => { try { life.folio?.present?.(spot(s)); } catch (e) { /* optional */ } },
    dispose: () => {
      for (const ev of ['pointerdown', 'keydown', 'touchstart']) removeEventListener(ev, poke);
      for (const f of off) f();
      creatures?.dispose(); npcs?.dispose(); life.dispose();
    },
  };
}

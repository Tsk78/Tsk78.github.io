// init(RM): the hook runemere/js/main.js calls (contract in runemere/README.md).
// Wires the life modules into the world. The world's own sky.js owns lights,
// fog and the day cycle, so the schedule module is left out here for now.
import { createLife } from './index.js';
import { rawUniforms } from '../../../js/ascii.js';

export default function init(RM) {
  const tier = RM.mobile ? 'medium' : 'high';
  const time = { get t() { return RM.time.t; }, get dayPhase() { return RM.time.t; } };
  const life = createLife({
    scene: RM.scene, camera: RM.camera, layer: RM.fxScene, depth: rawUniforms,
    heightAt: RM.terrain.heightAt, waterAt: RM.terrain.waterAt,
    player: RM.player, time, tier, reducedMotion: RM.reducedMotion,
  }, { schedule: false });
  RM.life = life;
  if (life.folio) RM.guide = life.folio;
  const poke = () => life.poke();
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) addEventListener(ev, poke, { passive: true });
  const spot = (s) => (s?.anchors?.interact?.[0]?.pos || s?.trigger?.pos || RM.player.position).clone();
  const above = (s) => { const p = spot(s); p.y += 1.2; return p; };
  RM.on('landmarkLit', (s) => { try { life.magic?.confetti(above(s)); } catch (e) {} });
  return {
    update: (dt) => life.update(dt),
    onEnterLandmark: (s) => { try { life.folio?.present?.(spot(s)); } catch (e) {} },
    dispose: () => { for (const ev of ['pointerdown', 'keydown', 'touchstart']) removeEventListener(ev, poke); life.dispose(); },
  };
}

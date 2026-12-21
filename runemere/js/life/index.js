// Runemere life: one entry point that wires the life modules together.
// See runemere/docs/r7-life.md for the API.
//
//   import { createLife } from './life/index.js';
//   import { rawUniforms } from '../../js/ascii.js';
//   const life = createLife({ scene, camera, layer: ascii.fxScene, depth: rawUniforms,
//                             heightAt, waterAt, player, time, tier });
//   // per frame:  life.update(dt)
//   // on input:   life.poke()
//   life.dispose();

import { makeCtx } from './context.js';
import { setDepthSource, GLOBAL, smooth } from './glyphs.js';
import { createAmbient } from './ambient.js';
import { createMagic } from './magic.js';
import { createFolio, attachSpeechTag } from './folio.js';
import { createSchedule } from './schedule.js';
import { createSound } from './sound.js';

export { WIND_GLSL, KEYS as SKY_KEYS } from './schedule.js';
export { createAmbient, createMagic, createFolio, attachSpeechTag, createSchedule, createSound, makeCtx, setDepthSource };
export { PAL, G, gi, RUNE_IDX, DIGIT_IDX, GlyphSprites, glyphAtlas } from './glyphs.js';
export { FolioFSM, TRANSITIONS, TIMING, Speech, DEFAULT_LINES } from './folio-fsm.js';

// opts: { ambient: {...} | false, magic: {...} | false, folio: {...} | false,
//         schedule: {...} | false, sound: {...} | false, idleDim: 0.15 }
export function createLife(rawCtx, opts = {}) {
  const ctx = makeCtx(rawCtx);
  if (rawCtx.depth) setDepthSource(rawCtx.depth);   // glyphs in AsciiPass.fxScene: manual depth test
  const life = { ctx, events: ctx.events, env: ctx.env };
  // order matters: the schedule publishes wind and env, magic publishes the
  // wisp, ambient reads both
  if (opts.schedule !== false) life.schedule = createSchedule(ctx, opts.schedule || {});
  if (opts.magic !== false) { life.magic = createMagic(ctx, opts.magic || {}); ctx.magic = life.magic; }
  if (opts.ambient !== false) { life.ambient = createAmbient(ctx, opts.ambient || {}); ctx.koi = life.ambient.koi; }
  if (opts.folio !== false) life.folio = createFolio(ctx, opts.folio || {});
  if (opts.sound !== false) life.sound = createSound(ctx, opts.sound || {});

  // idle (§5.2): after 90 s without input the world dims 15%, fireflies
  // settle and Folio sleeps; any input wakes everything with a soft chime
  let idle = 0;
  const IDLE = opts.idleAfter ?? 90, DIM = opts.idleDim ?? 0.15;
  life.poke = () => { if (idle >= IDLE) ctx.events.emit('life:wake'); idle = 0; life.folio?.input(); };
  life.update = (dt) => {
    dt = Math.min(dt, 0.1);
    idle += dt;
    ctx.env.dim = smooth(IDLE, IDLE + 4, idle);
    GLOBAL.uDim.value = 1 - DIM * ctx.env.dim;
    life.schedule?.update(dt);
    life.magic?.update(dt);
    life.ambient?.update(dt);
    life.folio?.update(dt);
    life.sound?.update(dt);
  };
  life.dispose = () => { for (const k of ['ambient', 'magic', 'folio', 'schedule', 'sound']) life[k]?.dispose(); };
  return life;
}
export { default } from './rm.js';

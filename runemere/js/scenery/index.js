// Scenery: what fills the valley between the stops (docs/plans/runemere-landscape.md).
// Ten ideas from ten fields; each lives in its own module here and can be
// switched off with ?scenery=0 (all) or ?no=ranges,groves,... (some).
// Everything is built once at boot from geo.js and the terrain, instanced or
// merged, and placed through place.js so paths, water, landmark footprints,
// triggers and sightlines stay clear.
import { Placer } from './place.js';
import { makeRanges } from './ranges.js';
import { makeGroves } from './groves.js';
import { makeStones } from './stones.js';
import { shadeGround, tintGround } from './ground.js';
import { makeLanterns } from './lanterns.js';
import { makeMist } from './mist.js';
import { makeTufts } from './tufts.js';
import { makeCherries, makePetals } from './cherries.js';

export function buildScenery({ scene, fxScene, terrain, landmarks, sky, camera, glyphs, mobile, params, field, tile }) {
  const out = { parts: {}, updates: [] };
  if (params.get('scenery') === '0') return out;
  const skip = new Set((params.get('no') || '').split(','));
  const on = (name) => !skip.has(name);
  const placer = new Placer({ terrain, landmarks });
  const add = (name, part) => {
    out.parts[name] = part;
    for (const m of part.meshes || []) scene.add(m);
    for (const m of part.fx || []) fxScene.add(m);
    if (part.mesh) scene.add(part.mesh);
  };
  if (on('ranges')) add('ranges', makeRanges({ sky, mobile }));
  // cherry rows along the paths first; the groves keep clear of them
  let cherries = null;
  if (on('cherries')) {
    cherries = makeCherries({ placer, glyphs, mobile, look: sky.look });
    add('cherries', cherries);
    out.updates.push(() => cherries.update());
  }
  if (on('petals')) {
    const pt = makePetals({ mobile, look: sky.look });
    add('petals', pt);
    out.updates.push((focus) => pt.update(focus));
  }
  if (on('groves')) add('groves', makeGroves({ placer, landmarks, glyphs, mobile, avoid: cherries ? cherries.spots : [] }));
  if (on('stones')) add('stones', makeStones({ placer, glyphs, mobile }));
  if (on('contours') && terrain.ground) { tintGround(sky.look); shadeGround(terrain.ground.material); }
  if (on('lanterns')) add('lanterns', makeLanterns({ placer, glyphs, mobile }));
  if (on('mist') && !mobile) {
    const m = makeMist({ placer, camera, sky });
    add('mist', m);
    out.updates.push(() => { m.uniforms.uAmt.value = 0.6 + 0.4 * sky.mist; });
  }
  if (on('tufts')) {
    const t = makeTufts({ placer, field, mobile, tile, look: sky.look });
    add('tufts', t);
    out.updates.push((focus, bright) => { t.uniforms.uReader.value.copy(focus); t.uniforms.uBright.value = bright; });
  }
  out.update = (focus, bright) => { for (const f of out.updates) f(focus, bright); };
  out.counts = Object.fromEntries(Object.entries(out.parts).map(([k, p]) => [k, p.count ?? 1]));
  return out;
}

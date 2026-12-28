# r7 · Life, magic, Folio, schedule and sound

Modules in `runemere/js/life/` for plan §5 (behaviour), §1.3 (palette, glyph rules, lighting, weather, sound) and the §8.4 budgets. Everything is drawn as glyph sprites in the site's style, so it sits on top of the glyph composite from `js/ascii.js` and blooms where it is emissive.

Harness: `runemere/life-test.html` (see [Harness](#harness)).
Tests: `node --test runemere/tests/*.test.mjs` (Folio's state machine and speech rules).

## Files

| File | What it holds |
|---|---|
| `life/index.js` | `createLife(ctx, opts)`: wires every module together. Re-exports everything below. |
| `life/context.js` | `makeCtx()`: the shared context and its defaults; `Emitter` (the shared event bus). |
| `life/glyphs.js` | `GlyphSprites` (the one particle system: an instanced glyph quad per sprite, one draw call per system), the glyph atlas (ASCII plus stroke-drawn Elder Futhark runes, `·`, `◉`, `✠`, bird silhouettes), the §1.3 palette `PAL`, the manual depth test, noise helpers. |
| `life/ambient.js` | §5.1 ambient life: fireflies, lantern moths, motes, maple leaves, chimney smoke, birds and ravens, koi, falls mist, stand-in grass. |
| `life/magic.js` | §5.2 reactive magic: the cursor wisp, runes that wake, footstep sparks, digit confetti, rune bursts, landmark ignition, water ripples, the sword and brush trail. |
| `life/folio-fsm.js` | §5.3 Folio's state machine and speech rules. Pure JS, with no three.js and no DOM. |
| `life/folio.js` | Folio's placeholder body in glyphs, hop-arc pathing, story hooks, and a minimal DOM speech tag. |
| `life/schedule.js` | §1.3 / §5.4 time of day, weather (glyph rain), wind and gusts, sky (stars, moon disc, dawn sun, comet), valley mist. Drives the given lights, fog and uniforms. |
| `life/sound.js` | §1.3 Web Audio ambience and stingers. Muted by default. |
| `life/creatures.js` | §5.1 palfrey, heron, deer and the ravens' schedule (see [Creatures and townsfolk](#creatures-and-townsfolk-51)). |
| `life/npcs.js` | §5.1 the Tinker, the Scrivener and the Ferrywoman, with their lines. |
| `life/tinker.js` | The Tinker's model, his material (cloth weave, skin, gloss) and how he is printed in glyphs. |
| `life/npc-dress.js` | The Scrivener's and the Ferrywoman's clothes: skinned garments cut in code on the base rig (robe, hoods, cape, skirt, lantern pole). Preview without the game: `tools/npc/preview.html`. |
| `life/rm.js` | The world adapter: env from `RM.time`, the ambient placements, creatures, NPCs, `life.census()`. |

## The context

Every module takes one context object. Only `scene` and `camera` are required.

```js
{
  scene, camera,
  layer,            // where glyph sprites go: AsciiPass.fxScene with the glyph pipeline, else the scene (default)
  depth,            // rawUniforms from js/ascii.js when layer is fxScene (turns on the manual depth test)
  heightAt(x, z),   // ground height (m); default 0
  waterAt(x, z),    // null on land, or { y, vx, vz, lake? }: water surface height and flow (m/s); default null
  player: { position },  // the visitor (camera rig or marker); default camera.position
  time: { t, dayPhase }, // progress 0..1; the schedule follows it with opts.schedule.followTime
  tier,             // 'high' | 'medium' | 'low' particle budgets (x1, x0.38, x0.1)
  reducedMotion,    // default: prefers-reduced-motion. Counts drop to 20%, no rain, 1 s time crossfade
  north,            // world direction of map north (default -Z); east = north x up
}
```

`makeCtx()` adds `env` (the live state the schedule writes and the others read: `night, dawn, light, rain, mist, moonBoost, birds, dim`), `events` (an emitter), `wind`, `scale` and `count(n)`. Every module returns `{ update(dt), dispose() }` plus its own API.

## Wiring into the world (r0)

```js
import { createLife } from './life/index.js';
import { rawUniforms } from '../../js/ascii.js';

rawUniforms.uGlyphs.value = 1;                       // as js/main.js does for look v2
const life = createLife({
  scene, camera, layer: ascii.fxScene, depth: rawUniforms,
  heightAt, waterAt, player: rig, time, tier,
}, {
  schedule: { lights: { ambient: hemi, moon: moonLight, sun: sunLight }, fog: scene.fog, background: scene.background,
              intensity: { ambient: 6, moon: 6, sun: 5 } },   // scale the plan's relative values to your exposure
  folio: { scale: 1 },                                         // 1 = 45 cm (plan)
});
// per frame, before composer.render():
life.update(dt);
// on any visitor input (pointer, key, touch):
life.poke();
```

- **Glyph pipeline.** The sprites go in `AsciiPass.fxScene`. That pass draws them after the glyph composite, over a buffer with no scene depth, so they test against the mask pass's depth texture by hand (the same method as `GFX_GLSL` in `js/world.js`). Without `ascii.js`, leave `layer` and `depth` out: the sprites go in the scene and use the normal depth test. The sprite meshes carry `userData.noMask/glyphFx/raw`, so `AsciiPass.collect()` hides them from the mask pass.
- **Bloom.** Sprite colours are linear HDR. Emitters are pushed above 1.1 (fireflies around 2, sparks and runes about 2.4 to 3.2, the wisp 3.2), so `UnrealBloomPass` at threshold 1.1 (the current site's look v2 value) blooms only those.
- **Water.** Koi, ripples and floating leaves are drawn 3 to 4 cm above `waterAt().y`, because the water mesh writes depth. Depth under water reads as dimming.
- **Shaders.** `schedule.uniforms` holds `uSkyTop, uSkyHorizon, uMoonDir, uSunDir, uNight, uDawn, uRain, uValleyMist, uWind, uWindGust, uTimeOfDay`. Share the objects with your materials. `WIND_GLSL` gives `vec2 windAt(vec2 xz)` for grass and thatch. `magic.wisp.uniform` (`vec4` xyz plus radius 2 m, with y = -999 when inactive) lets surfaces swap to runes and grass part round the cursor (§5.2).

## createLife(ctx, opts) → life

| Member | |
|---|---|
| `life.schedule / magic / ambient / folio / sound` | the modules below (pass `false` in `opts` to leave one out) |
| `life.update(dt)` | updates all of them (dt is clamped to 0.1 s) |
| `life.poke()` | visitor input: resets idle and wakes Folio. After 90 s idle the world dims 15% (`GLOBAL.uDim`), fireflies settle, Folio sleeps, and `'life:wake'` fires on the next poke |
| `life.events` | the shared emitter (`on(ev, fn)` returns an unsubscribe) |
| `life.env` | the live state (`night, dawn, light, rain, mist, birds, dim`) |

## Ambient life (§5.1): `createAmbient(ctx, opts)`

`opts.<system>` is `false` to leave a system out, or an options object.

| System | API | Behaviour | Budget |
|---|---|---|---|
| `fireflies` | `addZone(pos, radius, count)` for the denser patches at A and E | White `·` (some `*`) on curl-noise drift, in a 26 m box that follows the player. They wink, gather toward the wisp within 6 m, settle at idle and thin out in rain. Night only (`env.night`). | 400 desktop / about 150 medium, plus zones |
| `moths` | `addLantern(pos, { lit })` returns a handle; set `.lit` | 6 flapping glyphs orbit each lit lantern with jitter | shared draw call |
| `motes` | n/a | Dim `·` dust drifting with the wind round the player | 160 |
| `leaves` | `addTree(pos, crownRadius, crownHeight)` | Orange glyphs (`* ^ v % < >`) fall with a flutter. On water they ride `waterAt` flow and spin slowly, despawning sooner on the still lake. On land they rest and fade. Emits `'leaf:landed'`. | 60 |
| `smoke` | `addChimney(pos, { rate, sparks })` returns a handle; set `.sparks = true` for gold sparks (§5.2, a project read for 8 s) | `( ) ~ s o` puffs rise, drift downwind, grow and thin | 48 per chimney |
| `birds` | `addRoost(points)`, `burst(origin, dirs)` | Flocks of flapping bird glyphs in wide loops, more at dawn (`env.birds`). Ravens on a roost hop and preen. `burst()` fans them out toward `dirs` (the social links, §2.6), and they return to the roost. Emits `'birds:burst'`. | 9 per flock, 24 ravens |
| `koi` | `addPond({ center, rx, rz, y, count, depth })`, `attract(x, z, seconds)` | Boids (separation 1.2 m, cohesion 0.3) in an ellipse. They wander, drift toward an attract point within 10 m and rise toward it. Each is a body of red/white `0 8` scale glyphs with `~` fins and a `v` tail, swimming with a body wave. Some are white or gold. | 14 fish × about 30 glyphs |
| `mist` | `addSource(pos, radius, height)`, `amountAt(pos)` (0..1 within 40 m, for fog boosts) | Tiny `·` spray rising round the falls | 260 per source |
| `grass` | `addField({ x, z, w, d, count, avoid })` | **A stand-in for the harness**: one stroke glyph per blade, leaning with the wind and gusts and parting round the wisp. The world's real grass is r0's; it should use `WIND_GLSL` and `uWisp`. | as given |

## Reactive magic (§5.2): `createMagic(ctx, opts)`

| Call | Does |
|---|---|
| `wisp.setTarget(point \| null)` | The cursor's lantern wisp: an amber point light (range 4 m) and a small glyph flame, following the ray hit with a 120 ms lag. Fireflies gather to it. `wisp.uniform` publishes it to shaders. `opts.wispLight: false` skips the light. |
| `runes.add({ id, position, shape, count, text, radius, size, dir, wakeRadius, sleepRadius, autoWake, lit })` | A rune anchor. Shapes: `'ring'` lies round the anchor, `'arc'` stands over it, `'line'` is a carved line along `dir`, and `'halo'` faces the camera. `text` sets its glyphs (otherwise random Elder Futhark). |
| `wake(anchor, { stay })` | Wakes runes: `anchor` is an id, an anchor, or any point (the nearest anchor within 6 m). They brighten from ember to rune-gold over about 0.6 s, lift, turn, flicker between runes and their text, and throw a few sparks. Anchors also wake on their own when the player comes within `wakeRadius`, and settle back after they leave `sleepRadius` unless `lit`/`stay`. Emits `'runes:wake'`. |
| `sleep(anchor)` | Lets the runes cool back to ember. |
| `confetti(pos, { count, speed, up, white, size })` | Gold and white digit confetti (the clip's 15.5 s burst) for "content opens". The digits keep counting as they fall. Emits `'magic:confetti'`. |
| `runeBurst(pos, { count = 60, radius, speed, color })` | A ring of gold runes thrown out and up. |
| `ignite({ position, light, duration = 1.2, intensity })` | A landmark is read: `light` rises from ember to amber over 1.2 s with a rune burst. Emits `'magic:ignite'`. |
| `ember(light)` | Puts a light into its unlit ember state (`#5a1a10`, 0.05) and remembers its lit intensity. |
| `ripple(x, z, { kind, speed, life, strength })` | A ring of digits that counts `0 1 2 3` as it spreads at 1.5 m/s and draws koi toward it. `kind: 'rain'` draws a small `o` ring. Emits `'magic:ripple'`. |
| `trail.start({ style, text })`, `trail.point(v3)`, `trail.end()` | The sword / brush trail: a ribbon of glyphs from a text string (`:)(=V=` for the sword, blue-white and brightest at the head; `~-=≡` for the brush, teal), laid at even spacing along the stroke and fading in 0.45 s / 0.9 s. Call `point()` every frame with the blade tip. |
| `trail.slash(from, to, { arc, duration, style })` | A whole synthetic stroke (the pell yard, demos). |
| `footsteps` | `{ enabled, stride: 0.75 }`. Every stride, a few faint gold glyph sparks rise from alternating feet. Over water it makes a small ripple instead. Emits `'step'`. |
| `emit(spec)` | Raw access to the shared spark pool (`{ p, v, life, size, col, k, g, grav, drag, spin, flick }`). |

## Folio (§5.3): `createFolio(ctx, opts)`

The placeholder body is about 20 glyph sprites facing the camera: `|` ears, an `@` head, a vermilion `~=` scarf, `(8)` body, `*` tail, `m` feet, and a lantern on a stick. The lantern has its own small point light, so the hare reads as a silhouette at 64 px. It mirrors with the facing (bracket glyphs swap). `opts.scale` (1 = 45 cm), `opts.lines` (extra speech bags), `opts.light: false`, `opts.hush`, `opts.freeRoam` (count lag in metres toward Wait).

| Call | |
|---|---|
| `placeAt(v3)` | Put Folio down. |
| `lead(path \| target, { speed })` | **Lead**: hop along a path of `Vector3`s (the walk spline's points) or straight to a point, in hop arcs. Folio looks back at waypoints. If more than 12 m ahead of `ctx.player` it stops and waits until the player is within 8 m. On arrival → **Present** and `'folio:arrive'`. |
| `present(landmarkPos)` | Stand tall, raise the lantern toward the landmark. → Idle after 2.5 s unless a panel opens. |
| `setPanel(open)` | **Read** while a panel is open (sits, book, lantern set down). |
| `celebrate()` | Spin hop, scarf flutter, gold confetti puff; 2 s, then back to the previous state. |
| `tuck(on)` | **Tuck**: hidden (for Codex mode / reduced-motion jumps; the story module draws the 2D margin Folio). |
| `hush(on)` | **Hush**: no speech, pointing only. |
| `intro(plinthPos)` | **Intro**: hop onto the plinth, shake the ears, look into the lens, greet; then Idle. |
| `input()` | Visitor input: wakes from **Sleep** (with an `'ah'` chime), ends **Wait**. `life.poke()` calls it. |
| `say(textOrBag)` | Speech tag, at most 12 words, one line per 6 s at most, no repeats (shuffle bags `greet, hint, arrive, wake, celebrate`). |
| `nextStop = v3` | Where Wait points the lantern. |
| `setState(name)` | Story override. |
| `state`, `position`, `fsm` | |

Automatic transitions (from `folio-fsm.js`): Idle → **Wait** after 8 s of visitor idle (or more than 15 m of lag in free roam); in Wait, the lantern points at `nextStop` at 20 s and 45 s with a hint line, then silence. Idle, Wait or Present → **Sleep** after 90 s idle (`z` glyphs float up). Idle also glances at the camera every 6 to 10 s.

Events: `'folio:state' {from, to}`, `'folio:arrive' {position}`, `'folio:speak' {text, duration}` (the story module renders this; `attachSpeechTag(folio, { camera })` is a minimal `aria-live="polite"` tag that follows the head), `'folio:point' {at}`, `'folio:chime' {name}`, `'folio:confetti' {position}`.

For the story module (r6): drive Folio with `lead / present / setPanel / celebrate / tuck / hush`, listen to `'folio:arrive'` and `'folio:speak'`, and replace the lines with `opts.lines` (`{ hint: [...], arrive: [...] }`).

## Schedule (§1.3, §5.4): `createSchedule(ctx, opts)`

`opts`: `lights { ambient, moon, sun }`, `fog`, `background` (a Color), `uniforms` (merge into an existing uniform object), `intensity { ambient, moon, sun }` (multipliers on the plan's relative values), `t`, `followTime` (track `ctx.time.t`), `sky / rain / valleyMist: false`, `comet: false`, `autoRain`, `rainCount`, `skyRadius`, `windBase`.

| | |
|---|---|
| `setProgress(t, { instant })` | Time of day from progress (`t = litLandmarks / 5`), eased over 6 s (1 s with reduced motion). |
| `state` | This frame's values: `top, hor, fog, fogD, ambient, moonAz/El/I, sunAz/El/I, stars, mist, birds, rain, night, dawn, light, name`. |
| `KEYS` (exported as `SKY_KEYS`) | The §1.3 table: 0 blue hour, 0.2 and 0.6 night (moon from the ESE rising 15° → 50°), 0.8 moonset with low valley mist and first birds, 1.0 dawn (rose horizon, sun 4° above the east, fog burning off). |
| `weather.set('rain' \| 'clear', { duration })` | Glyph rain (`,` and `'` round the camera, `o` ripples on water) lasting 60 to 90 s, then a brighter moon. It darkens the ambient light and thickens the fog. With `weather.auto = true`: 25% of sessions, never the first visit (localStorage flag, guarded), never with reduced motion. Emits `'weather'`. |
| `wind.at(x, z, out)` | Wind from 255° toward 75° (§7.5) at `windBase` m/s, with a gust every 20 to 40 s that crosses the valley as a 3 s wave. Emits `'wind:gust'`. |
| Sky | 520 glyph stars, the moon as a glyph disc of `: c s 8 # @` lit on one side (about 5°, deliberately oversized), the dawn sun `◉` with rays, and a comet `*~~~` across the southern sky every 30 s at night. |
| Drives | the ambient or hemisphere light (intensity, colour), the moon and sun DirectionalLights (direction round `ctx.player`, intensity, colour), fog colour and density (FogExp2) or near/far (Fog), the background colour, the uniforms, and `ctx.env`. |

## Sound (§1.3): `createSound(ctx, opts)`

Procedural Web Audio; nothing is downloaded. **No AudioContext exists until `setMuted(false)`**, which must be called from a user gesture (the `♪ Hear the vale?` toggle).

| | |
|---|---|
| `setMuted(bool)`, `toggle()`, `muted` | Muted by default. The tab being hidden fades out over about 300 ms. |
| `addSource({ type, position })` | Positional beds with distance gain and stereo pan: `falls` (pink-noise roar, -6 dB at 30 m, silent past 160 m), `lake` (lapping), `mill`, `forge` (tings), `ravens` (caws), `lantern` (hisses in rain). |
| `stinger(name, arg)` | `lit` (harp arpeggio + rune chime; `arg` = landmark 0 to 4, each a different chord degree in D Dorian), `project` (quill scratch, 120 ms), `close` (page turn), `egg` (hand-bell), `bell`, `ah`, `chime`, `owl`, `step`. |
| `setStems(n)` | 0 to 5 lit landmarks: layers of a placeholder D drone (the real 4-stem music can take over this hook). |
| Bed | Two wind layers that swell on gusts, crickets at night (they stop when rain starts), rain hiss, and an owl every 45 to 90 s. |

It listens to `wind:gust, runes:wake, magic:confetti, folio:chime` (and `step` with `opts.steps`).

## Budgets (§8.4)

- **Draw calls:** one per system, 18 in the harness with everything on.
- **Glyphs on screen in the harness:** about 5.9k on desktop (including about 900 stand-in grass blades and 770 sky glyphs) and about 2.1k on the medium tier. That is within the 6k / 2k particle budgets.
- **Lights:** at most 2 extra dynamic point lights (the wisp and Folio's lantern).
- **CPU:** sprites are written on the CPU each frame. That is cheap at these counts. If a profile says otherwise, fireflies and rain are the first candidates for a stateless vertex-shader version.
- **Plan rain rate:** the plan's 40 drops/m²/s is capped to 2,600 drops in a 44 m box round the camera.

## Harness

`python3 -m http.server 8797` from the repo root, then open `/runemere/life-test.html`.

The stand-in valley has hilly terrain, a pond fed by a stream, cottages with chimneys, two lanterns (ember until ignited), a stone arch with a rune line, a stone row with rune rings, maples, and a walking player marker. It renders through `js/ascii.js` (look v2 surface glyphs plus `fxScene`) with bloom.

- **Controls:** drag to orbit, wheel to zoom. Hovering moves the wisp, and over water it makes ripples. Clicking water makes a ripple and draws the koi; clicking land throws confetti. Buttons trigger every effect and every Folio state. The sound toggle is bottom right.
- **URL flags:**
  - `t=0..1`: time of day.
  - `weather=rain`
  - `fx=a,b` / `no=a,b`: names are `fireflies moths motes leaves smoke birds koi mist grass runes steps wisp ripples confetti trail folio sky rain valleymist`.
  - `folio=lead|idle|wait|present|read|sleep|celebrate|intro|tuck`
  - `cam=wide|pond|folio|close|arch|sky|east`
  - `rm=1`: reduced motion.
  - `tier=high|medium|low`
  - `raw=1`: no glyph composite.
  - `demo=0`: stop the scripted show.
  - `still=1`: the player marker stands still.
  - `warm=SECONDS`: simulate before showing.
  - `hud=0|1`
- **Testing hooks:** `window.__life` (every module), `__advance(seconds)` (simulate without rendering), `__pause = true` (hold a moment for a slow software renderer), `__acts.*` (the buttons), `__stats`.

## Creatures and townsfolk (§5.1)

Wired by `rm.js` into the world (not the harness). Flags: `?creatures=0`, `?npcs=0`, `?koi=0`, `?nohorse`.

| Who | Where (plan) | Behaviour | Cost |
|---|---|---|---|
| Palfrey | Hearthstead paddock, graze spots round (118, 160) | The main site's CC0 horse (`../assets/life/horse.glb`, 3 clips) in white with a vermilion caparison and indigo hem (primitives on the mid-back bone). Grazes, shifts weight, sometimes walks to another spot; lifts its head and watches the reader inside 15 m, walks off inside 5 m. | skinned, desktop only |
| Heron | Mere shallows near (200, 130) (spots found where the water is under 0.7 m deep) | Stands, stalks, strikes every 60–120 s (a ripple, the koi turn); flies off when the reader comes within 12 m and returns 40 s later. | ~12 glyph sprites |
| Deer (doe + fawn) | Moonring meadow, (396, 252) | Only at dusk and dawn (t < 0.2, t > 0.75). Graze, look up, wander; the fawn keeps near the doe. Bound off toward the ridge (and fade) when the reader walks inside 7 m or runs inside 18 m; back after 30–45 s. | ~30 glyph sprites |
| Ravens (24) | Beacon Keep: the model's `ravenPerches` | Night: perched, hopping and preening, one short sortie every 12–24 s. Moonset (t ≥ 0.75): about a third wheel over the keep; dawn (t ≥ 0.9): about two thirds. `story:beacon` bursts them out in a fan; they circle back and land. | 24 glyph sprites |
| Tinker | Guild Row crescent (r 36 m, 154° → 52°) | A gentleman of about fifty in an indigo tailcoat (cut away at the waist, split tails lined in vermilion, two buttons on the back seam), striped dove-grey trousers, kid gloves, polished shoes and a silk top hat with a vermilion band; vermilion tie and pocket square, a gold watch chain, greying temples, sideburns and a moustache, amber-hazel eyes. A realistic model of his own on the base rig (`life/tinker.js`, `models/life/tinker.glb`). Strolls at 1.1 m/s, the walk clip timed to its stride so his feet do not slide. On `story:open` of a project he walks to that hall's door, points and lights a glyph flame there. Waves and tips his hat (it lifts off the crown and tilts forward) when the reader or Folio comes within 4 m, and turns his head to whoever he greets. | own model, 19.9k triangles |
| Scrivener | Chronicle Tower gallery (`extra.gallery`) | Pale ghost in a floor-length robe with bell sleeves, a cord belt and a peaked cowl over a dark face (moon-glyph eyes), writing: a scratching quill glyph, ink glyphs rising, wisps. `story:chronicle` turns a page (a `¶` flutters). | base rig clone |
| Ferrywoman | Hearth jetty, moored boat at (161, 174.3) | Hooded (a rounded hood with a long tail), shoulder cape and a skirt over her knees, seated (the sit clip held), a cage lantern on a crooked pole (glyph flame and moths, no light); the boat rocks; she turns her head to watch the reader inside 14 m. | base rig clone + 556-tri boat |

The Scrivener and the Ferrywoman are clones (`SkeletonUtils.clone`) of the reader's CC0 base rig `../assets/knight/body.glb`, dressed by `npc-dress.js`. Every garment is authored in the rig's bind space and weighted to its bones (skirts and tails blend into the thighs, sleeves into the arms, hood crowns into the head), so cloth bends with the clips. Free edges are closed folds with a darker lining band, the garments are one double-sided vertex-coloured material per NPC, and the rig's spiky hair is pressed into a smooth dome under hat and hood. The cut follows Humanoit's character rules (silhouette from front and profile first, cloth that grips at the shoulders and hangs free, thickness at every visible edge, folds where gravity puts them, a readable head). Cost: Scrivener 3,530 in 2 (was 1,822 in 3), Ferrywoman 3,482 in 2 (was 1,822 in 3), lantern pole 242 in 1 (was 24): each also drawn in the shadow pass. Phones animate only the NPC nearest the reader; desktop animates those within 160 m.

**The Tinker's model.** `tools/npc/tinker/` builds him from MakeHuman's CC0 base mesh, targets, suit, shoes and skin texture (sources and licences in `models/life/CREDITS.txt`; `make.sh` fetches them and runs every step). The man is MakeHuman's base mesh with its male, caucasian and age targets and a few face targets (`face.json`); MakeHuman's 163 bones are collapsed onto the base rig's 19 and the mesh is baked from MakeHuman's pose into the rig's bind pose, so `body.glb`'s clips drive him unchanged (the model carries the rig's bones by name and no clips of its own). The suit jacket is cut at the waist in front and given tails; hat, chain, pocket square and gloves are made in code; hair, sideburns, brows, moustache and the lash line are painted into the atlas by position on the head. Parts are simplified with meshoptimizer and the file is Meshopt-compressed (gltfpack).

| | |
|---|---|
| Triangles | 19,935: head 5,924, suit 8,005, gloved hands 1,952, shoes 1,732, tails 940, hat 1,064, eyes 172, chain and pocket square 146 |
| Draw calls | 2 (the skinned figure, the hat), one material, each also in the shadow pass |
| Texture | one atlas: 1k on phones (50 KB WebP), 2k on desktop (156 KB) |
| Files | `tinker.glb` 147 KB, 19 bones, no clips |

One material (`tinkerMaterial`) draws every surface; a vertex colour says which it is. Cloth gets a twill weave bumped into the normal (it fades out with distance) and a fuzz rim; skin gets wrapped light that comes back warm past the terminator and a soft sheen; leather, silk and the eyes are glossy, the chain is metal. In the world he is printed in the hero's glyph tier (density 1, 2 cm cells), toned by `tinkerGlyphs`: the ground under the glyphs keeps 90 % of his lit colour, the ink is held to 0.55, and on skin and eyes the print is fainter still, so the face reads as a face up close. `?tkb=` and `?tki=` try other values for the two. Preview: `tools/npc/preview.html?only=tinker&studio=1` (add `&glyph=1` for the print).

**Lines.** Each NPC has two short flavour lines (`NPC_LINES` in `npcs.js`; no facts about the owner). When the reader comes near (Tinker 6 m, Ferrywoman 10 m from the boat, Scrivener 16 m from the tower door) one floats by the NPC through the story's `createWorldPrompt` (`.rm-prompt-say`) and goes to the story's live region; one line at a time, 30 s per NPC between lines.

**Ambient placements** (rm.js): koi 6 under Koi Bridge, 5 off Hearth jetty, 3 in the heron's shallows; moths at up to 4 lanterns, embers or lit windows per stop (embers only once read); Hearthstead's chimney smoke; falls mist at the plunge pool; firefly zones at A and E. The shared `env` follows `RM.time` (night, dawn, light, birds). Folio is put back beside the reader when a jump leaves it more than 60 m behind.

**Census.** `Runemere.life.census(radius = 50, window = 12)` lists the non-hero things that moved within `radius` m of each stop's standing point in the last `window` seconds.

## Not done / for other sessions

- The hover rim (§5.2, a 1-cell gold outline round interactables) and the "glyphs within 2 m turn to runes" swap belong in the surface shaders (r0). Here they only get `wisp.uniform`.
- The owl is not done. The heron and deer are glyph figures, not the plan's skinned models; the palfrey has 3 clips, not 8; the NPCs reuse the reader's base rig rather than bespoke models. The Ferrywoman does not ferry (the bell egg is the story's).
- The portrait smoke at Hearthstead (an ASCII portrait in the smoke) needs the build-time portrait texture.
- Folio's pathing follows given points; free-roam navmesh pathing is not built.
- The music is a placeholder drone behind `setStems()`; the plan's Opus stems are not made.
- Device tilt parallax and the camera's reduced-motion rules are the camera's (r0).

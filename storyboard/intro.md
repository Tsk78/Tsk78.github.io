# Intro storyboard: "He was watching the sky"

Runtime **13.0 s**, six shots. The current intro runs 8.9 s (`INTRO.end` in `js/main.js`).

The knight lies in the grass a few metres south of the sword in the stone, hands behind his helm, and looks up. We see what he sees first. The sky is the one thing the ASCII pass never touches (it is a `raw` mesh), so the opening shot is the only full-colour, glyph-free frame on the site. The intro then pulls out of his eyes into the glyph world. That shift from raw sky to ASCII knight is the point of the piece: he looks up at the real sky, then gets up and goes back to work.

> **Built.** This plan now runs on the site (`js/main.js` intro section, `js/poses.js`, `js/introfx.js`). The build differs from the frames below in four small ways:
> - the POV sits 0.6 m above the helm, not 0.35 m, so grass blades don't cross the lens;
> - his bent knee is lower, so it stays out of the night POV;
> - the cape is hidden while he lies flat and re-simulated from his shoulders when he sits up (the cloth misbehaved under a tilted body);
> - he lies 0.7 m east and 3.0 m south of `NODES[0]` (now (0.7, 14.5)), so the walk to the stone runs at the normal walk speed;
> - the frames were rendered on the older valley and code-built knight. The port onto the current site keeps the shots but hands over to the eye-level chase camera instead of the high follow view, uses the Blender knight (`assets/knight/knight.glb`, same Scitizia skeleton, so the poses carry over unchanged) and hides its skinned cape while he lies flat. `?introt=<seconds>` jumps to a moment in the intro for screenshots.

Every frame below was rendered from the real scene by `storyboard/tools/` (see the end). The poses are rough. The lighting, sky, fog, lanterns, ASCII pass and bloom are the site's own.

## Timing diagram

```
t (s)    0    1    2    3    4    5    6    7    8    9    10   11   12   13
         |----|----|----|----|----|----|----|----|----|----|----|----|----|
SHOT     [ 1  What he sees  ][ 2 Reveal ][ 3 Rising ][4 Walk ][ 5 Pull  ][ 6 Sheathe, crane ]
         0.0           2.6      4.6        6.6       8.4       10.4               13.0
CAMERA   POV, slow roll  ~~lift~~|cut     |cut      |cut     |cut      |cut   ~~~crane~~~~~~|
         (helm, fov 50-60)  out  high     low side  over     low hero  3/4 back -> follow
                                 angle    knee ht   shoulder across    (0,13,15.5) fov 35
KNIGHT   lie (hands behind helm) look |sit  kneel stand|andar   |grip strain|FREE raise|reach  idle
                                 3.9  4.6  5.4  6.0 6.6         8.4      9.5     10.4 10.9
FX       time-of-day sky ......  glint            glint      flash+shake   cape settles
                                 3.6              7.4        9.5 (gust)
UI       skip pill fades in 0.8 ..................................................| HUD+title 12.0
                                                                                  | control 13.0
```

Cuts are hard cuts. The camera already snaps in intro mode (`camPos.lerp(tmpP, 1)` in `frame()`), so a cut is a discontinuity in the shot table, with no extra code.

## Time of day

The variant comes from the visitor's local clock: `p = (hours + minutes / 60) / 24`. That lines up with `DayNight` with no offset (6:00 is 0.25 sunrise, 18:00 is 0.75 sunset). Today the site always opens at `p = 0.06` (night), whatever the time. The bucket is `DayNight.label`: Night `p < 0.2 or > 0.82`, Dawn `0.2-0.32`, Day `0.32-0.68`, Dusk `0.68-0.82`. `?time=` still overrides. The cycle holds still during the intro and resumes from the same `p` afterwards.

| Variant | Sky | Local effects | POV aim |
| --- | --- | --- | --- |
| Night | stars (`uNight`), moon disc (ASCII glyphs, a nice accident), dark blue top | fireflies: a local swarm of ~60 round the knight, warmer and brighter than the valley's | at the moon, elevation clamped to 25-60° so grass tips frame the bottom edge |
| Dawn | warm gradient (`horDusk`, `topDusk`), sun disc on the eastern horizon | clouds tinted peach and mauve | east, toward the sun (`sunDir`), low (~25°) |
| Day | blue (`skyTopDay`), high sun | soft clouds, cherry petals drifting over him | away from the sun, high, so the frame isn't blown out |
| Dusk | the same gradient, sun in the west, buildings silhouetted as glyphs | tinted clouds | west, toward the sun |

The aim should be computed from `sunDir`/`moonDir` at runtime, not from fixed angles. At 20:00 the moon is only a few degrees up; at 02:00 it sits at 60°.

## Shots

### 1. What he sees: 0.0-2.6 s (2.6 s)

![](frames/s1-sky-night.png)

- **Camera:** POV, 0.35 m above the helm, looking up. Fov 50 (day/dawn/dusk) or 60 (night, so the moon and the grass both fit). A slow roll of about 4° across the shot, as if he is breathing. From 2.2 s the camera lifts up and back out of his eyes, pitching down. It reaches shot 2's framing at 3.0 s with no cut.
- **Knight:** procedural pose `lie`: on his back, hands behind the helm, left knee up. He is off-screen for most of the shot; his helm and crown slide into frame during the lift.
- **Night:** moon, twinkling stars, fireflies blinking at the edges. **Dawn and dusk:** gradient, low sun on the horizon, tinted clouds, valley rooftops as glyph silhouettes. **Day:** blue sky, clouds, petals crossing the frame.
- **Effects:** no flash, no shake. Grass at the bottom edge sways (the existing shader). Cape: lying flat under him.
- **UI:** title and HUD hidden (`body.intro`). The skip pill fades in at 0.8 s so the first frame is clean. Today it is there from frame one.

| Night | Day |
| --- | --- |
| ![](frames/s1-sky-night.png) | ![](frames/s1-sky-day.png) |
| **Dawn** | **Dusk** |
| ![](frames/s1-sky-dawn.png) | ![](frames/s1-sky-dusk.png) |

### 2. Reveal: 2.6-4.6 s (2.0 s)

![](frames/s2-reveal-night.png)

- **Camera:** high angle from above and behind his head, looking down the length of his body to the stone. Fov 56. Cranes up from about 1.8 m to 3 m and drifts 10° clockwise.
- **Knight:** `lie` until 3.9 s, then he turns his helm toward the stone and drops his right arm (`lieLook`, 0.4 s blend). The motive is the glint.
- **Effects:** at 3.6 s the sword hilt **glints**, a four-point flare (new sprite) that pulses for 0.5 s. Blue-white at night, warm by day. At night the stop lantern lights the clearing. By day, petals settle round him.
- **UI:** skip pill.

![](frames/s2-reveal-day.png)

### 3. Rising: 4.6-6.6 s (2.0 s)

![](frames/s3-rise-night.png)

- **Camera:** hard cut on the head turn. Low side angle from his right, at knee height (0.8 m), 3.3 m away, fov 35. A slow 0.3 m dolly in.
- **Knight:** three procedural beats, blended in code over the `parado` clip:
  1. `lie` to `sit`, 4.6-5.4 s: the torso comes up, he leans on his hands, right knee drawn up;
  2. `sit` to `kneel`, 5.4-6.0 s: one knee down, left foot planted, hand on the knee;
  3. `kneel` to standing `parado`, 6.0-6.6 s: the pose weight fades to 0 while the root lift returns to 0.
- **Effects:** a small `windGust(0.5)` as he stands, so the cape falls off his back and swings.
- **UI:** skip pill.

![](frames/s3b-kneel-night.png)

![](frames/s3-rise-day.png)

### 4. The walk: 6.6-8.4 s (1.8 s)

![](frames/s4-walk-night.png)

- **Camera:** hard cut. Over his right shoulder, 2.3 m behind and 1.6 m up, fov 38, tracking at his pace. The stone sits left of centre, the knight on the right third.
- **Knight:** `andar` at timeScale 1.05, about 2.6 m from where he lay to `NODES[0]` (his existing pull position, 0.95 m south of the stone). He already faces the stone after rising, so no turn is needed.
- **Effects:** a second, smaller glint at 7.4 s as he closes in.
- **UI:** skip pill.

![](frames/s4-walk-day.png)

### 5. The pull: 8.4-10.4 s (2.0 s)

![](frames/s5a-grip-night.png)

- **Camera:** hard cut on the grip. Low hero angle from in front of the stone, 0.7 m up, 3.6 m out, fov 32, looking up past the hilt at the knight.
- **Knight:** two hands on the hilt, leaning back: `empurrar` (timeScale 0.8, as today) plus the `grip` pose layered over the arms. At **9.5 s** the sword comes free (`swordToHand()` as today), then `torcer` raises it, 9.6-10.4 s.
- **Effects:** existing burst ring, `burstLight` and `shake = 0.25`, plus `windGust(1)` on the cape. The bloom will blow out the knight for a few frames at night. The site already does this, and the frame below is about 0.3 s after.
- **UI:** skip pill.

![](frames/s5-pull-night.png)

![](frames/s5-pull-day.png)

### 6. Sheathe and hand-off: 10.4-13.0 s (2.6 s)

![](frames/s6-sheathe-night.png)

- **Camera:** hard cut. High three-quarter back view, then from 10.8 s a smoothstep crane up and round into `followTargets()` (offset 0, 13, 15.5, fov 35), landing at 13.0 s. This is the existing pull-out with a longer, eased path.
- **Knight:** procedural `sheathe` (right arm up and back over the shoulder, 0.5 s). At 10.9 s `swordToBack()`, then he blends back to `parado`.
- **Effects:** the cape settles. The burst light has decayed.
- **UI:** at 12.0 s `body.intro` is removed, so title and HUD fade in over 0.8 s (the existing CSS transition) and the skip pill fades out. The walk hint appears with them. `finishIntro()` at 13.0 s unlocks the knight.

![](frames/s6b-end-night.png)

![](frames/s6-sheathe-day.png)

## Skip and reduced motion

- **Skip (any click or key, any time):** cut straight to the end state. That means the knight standing at `NODES[0]`, sword on his back, stone empty, pose layer cleared, cape reset, camera on the follow view, HUD fading in. Today's skip still plays the 1.7 s pull-out. Someone who clicks wants to play, so I'd drop it.
- **Reduced motion:** no roll, crane, shake or flash. Show shot 1 as a still for 1.5 s, so the time-of-day sky is still the greeting, then cut to the end state. The only movement left is the existing star twinkle and grass sway, at the same level as the rest of the site. Today the intro is skipped outright.
- `?skip` and `?at=` keep bypassing the intro.

## How it maps onto the code

| Piece | Today | Change |
| --- | --- | --- |
| Timeline | `INTRO` constants + `introStep` state machine in `updateIntro` | A new `INTRO` table (the times above). The same step machine, with steps for lie, look, sit, kneel, stand, walk, grip, free, raise, sheathe and done. |
| Camera | `introCamera()`: one slow orbit, then a lerp into `followTargets()` | A shot list: `{t0, t1, from: {pos, look, fov, roll}, to: {...}, ease, rel: 'knight' or 'stone'}`. Each frame picks the shot for `t` and interpolates. Fov and roll are new: set `camera.fov` and `camera.up` per frame, and restore both on finish and on resize. The shot 1 aim is computed from `SHARED.uSunDir` or the moon direction. |
| Start position | `startIntro()`: knight at `NODES[0]`, yaw π | Knight at about (0.8, 27.2), yaw π, pose `lie`. The stone sword is visible, the hand and back swords hidden (as today). |
| Lying and getting up | none | A **pose layer** in `Knight3D`: a new `js/poses.js` (the harness's `storyboard/tools/poses.js` is the prototype). It runs right after `this.mixer.update(dt)` in `Knight3D.update()`, before the cape step. It slerps per-bone body-frame rotations and a root tilt/lift between keyframes. About 80 lines. |
| Walk | path following in `Knight3D.update()` | Reuse it. `setPath([NODES[0]])` with `locked = false` for 1.8 s, or drive `pos` directly from the timeline. The second is simpler, because input is still blocked. |
| Sword | `swordToHand()`, `swordToBack()`, burst, shake | Reused as is. The spin, point and slash trail of the current intro are dropped (see decisions). |
| Cape while lying | `Cape.step` pushes cloth "behind" along the yaw forward vector | Pass the chest bone's world forward as `body.f` while the pose layer is active, so the cloth lies under him instead of being shoved sideways. 3 lines. |
| Grass under him | the grass parts round one point, `SHARED.uKnight` (his feet) | Add `uKnightHead` and part the grass round the feet-to-head capsule. About 6 lines in the grass shader in `js/world.js`. Without it, blades cut across his body (visible in frame 2). |
| Day/night | `DayNight` starts at `p = 0.06`, `mode = 'auto'` | Add `DayNight.fromClock(date)` and a `'hold'` mode for the intro (no change to `p`). Set `mode = 'auto'` in `finishIntro()`. |
| Clouds, petals, fireflies, glint | stars, moon, sun, valley fireflies and river petals exist. No clouds. The petals only fall from the cherry trees, the nearest 15 m away | A new `js/introfx.js` (prototype: `storyboard/tools/skyextras.js`): 9 cloud billboards (fbm shader, raw), a 140-petal local emitter, a 60-fly local swarm, and the glint sprite. All raw, all hidden outside the intro or faded with `uNight` and `uLight`. About 150 lines. |
| UI | `body.intro` hides brand, HUD and hint; skip pill always on | A `transition-delay: 0.8s` on `.skip` when the intro starts. Remove `intro` at 12.0 s instead of at the end. |

Rough size: 350-450 lines added, about 60 replaced in `main.js`. That's a guess from the prototype.

### Why procedural poses rather than a clip

The rig has no lie, sit-up or get-up clip. `sentar` doesn't help either: I rendered it at 0, 0.5, 1, 2 and 3 s and the body stays upright the whole time. A CC0 get-up clip would have to come from another rig. Retargeting means a bone-name map (`Quadril`, `Coluna`, ...) plus a rest-pose correction per bone, which is more code than four keyframes. I didn't find a CC0 clip with these Portuguese bone names, and I'm fairly sure none exists outside the Scitizia pack. The keyframes in `storyboard/tools/poses.js` are written as rotations in the knight's body frame (+X left, +Y up, +Z forward), keyed by bone name, so they don't depend on each bone's local axes. They port to any rig with the same bone names.

## Decisions (all taken as recommended)

1. **Visitor's clock:** the intro starts from local time and holds it. After the intro the existing 5-minute cycle carries on from there. `?time=` still fixes a time.
2. **Day dressing:** clouds and petals together.
3. **Flourish:** the raise, spin, point and slash trail are gone.
4. **Skip:** any click or key cuts straight to the end state.
5. **Reduced motion:** a 1.5 s still of the sky, then a cut to play.
6. **New knight model:** `claude/knight-model` keeps this rig's bone names and clips, so the poses carry over with no change.
7. **Return visitors:** a finished or skipped intro is remembered (`localStorage` key `tsk78-intro-seen`). The next visit starts at the walk.

## Reproducing the frames

```
python3 -m http.server 8765          # from the repo root
node storyboard/tools/render.cjs     # all frames; or e.g. `render.cjs s1 s5` for a subset
```

- `tools/harness.html` and `tools/harness.js` rebuild the scene from the site's own modules (`world.js`, `knight.js`, `daynight.js`, `ascii.js`). They import those files and change none of them.
- `window.shot(spec)` sets time of day, knight position, clip, clip time, pose and sword state, plus camera, effects and the label, then settles the cloth for 1.5 s of simulated time and renders.
- `tools/poses.js` holds the procedural poses. `tools/skyextras.js` holds the prototype clouds, petals, fireflies and glint.
- WebGL runs on SwiftShader in headless Chromium, so the grass and shadows are the full desktop quality.

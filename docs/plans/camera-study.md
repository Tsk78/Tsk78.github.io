# Camera study

Audit of commit `8c3afc5` on `claude/quirky-wright-5viwp0`. **Update: all nine steps are done on `claude/camera-study`, with one partial miss at 10 fps.** Results for steps 1 to 3 are in section 3, and for steps 4 to 9 in section 6. The problem write-ups and line numbers below describe the audited commit, before the fixes.

**Verdict.** The framing and the collision system are good. The faults are in who owns the camera. The authored shot takes over the moment a key is released, manual look is overruled, and one world still steers off a camera that is turning underneath the walk. Fix ownership and input first. Leave the lens, distances and stop shots alone.

## How this was measured

Playwright drove both worlds with a virtual clock: `requestAnimationFrame` and `performance.now` were stepped by hand, and the composer's render was stubbed except for screenshots. The numbers below therefore come from the real frame loops at an exact 60 fps, not from SwiftShader's 1 to 2 fps. Input was sent as synthetic DOM key and pointer events. Desktop was 1280×720. Phone was 390×844 with touch.

"Cam yaw" is where the lens really points, in degrees, 0 = north. "Heading" is the way the hero faces.

## 1. Principles, with sources

The network policy blocked opening these pages. **Source notes are based on search-result excerpts, not full readings.** Rules with no link are my own judgement. Follow the link before quoting any of them.

| Topic | Rule used in this audit | Source |
|---|---|---|
| Rig | Store the camera as an angle and a distance round the hero, not as a world position. | Nesky, "50 Game Camera Mistakes", GDC 2014, item 3 ([talk](https://gdcvault.com/play/1020460/50-Camera), [Russian translation, part 1](https://habr.com/ru/articles/272401/)) |
| Distance, height, pitch, lens | Change these together. Moving pitch, distance or FOV alone makes sizes swim. | Nesky, items 14 and 16 (same) |
| Ownership | Don't give the player the camera and then take it back without warning. | Nesky ([translation, part 2](https://habr.com/en/articles/272825/)) |
| Recentring | Wait a set time after the last input, then recentre over a set time. These are two separate settings. | [Cinemachine Orbital Follow](https://docs.unity3d.com/Packages/com.unity.cinemachine@3.1/manual/CinemachineOrbitalFollow.html) |
| Steering | A sudden view change alters what "forward" means, and the player needs time to adapt. | Nesky, item 18 (part 1) |
| Steering | After a cut, keep the old movement direction until the stick is released or its angle changes. Adventure Creator uses magnitude below 0.1, or 5° of change. | [Adventure Creator forum](https://adventurecreator.org/forum/discussion/comment/18011) |
| Collision | Pull in without an instant jump. Use separate speeds for going in and coming out. | Nesky, item 5; [Third Person Follow](https://docs.unity3d.com/Packages/com.unity.cinemachine@3.1/manual/CinemachineThirdPersonFollow.html) |
| Occlusion | Ignore very short blockages. Hold the nearest point briefly, so posts and trunks don't pump the zoom. | [Cinemachine Collider](https://docs.unity3d.com/Packages/com.unity.cinemachine@2.7/manual/CinemachineCollider.html), [ObstacleAvoidance](https://docs.unity3d.com/Packages/com.unity.cinemachine@3.1/api/Unity.Cinemachine.CinemachineDeoccluder.ObstacleAvoidance.html) |
| Occlusion | Fade thin props instead of moving for them. "Whisker" rays let a camera swing aside early. | [Nhance](https://nhancestudio.com/articles/third-person-camera-collision-and-framing), [Game Developer](https://www.gamedeveloper.com/design/third-person-camera-view-in-games-a-record-of-the-most-common-problems-in-modern-games-solutions-taken-from-new-and-retro-games) |
| Damping | A repeated lerp is exponential decay. Use `1 - exp(-rate * dt)` so the result doesn't depend on frame rate. A critically damped spring settles fastest without overshoot and also starts gently. | [Holden, Spring Roll Call](https://theorangeduck.com/page/spring-roll-call), [Lembcke](https://gamedeveloper.com/programming/improved-lerp-smoothing-), [Juckett](https://www.ryanjuckett.com/damped-springs/) |
| Dead and soft zones | Inside the dead zone the camera holds still. Hard limits keep the hero on screen. | [Rotation Composer](https://docs.unity3d.com/Packages/com.unity.cinemachine@3.1/manual/CinemachineRotationComposer.html) |
| Look-ahead | Smooth it. It amplifies animation noise. | Same |
| Pitch and yaw limits | Slow down before a limit. Don't stop dead at it. | Nesky (part 2) |
| Motion sickness | Automatic camera moves, bob and FOV need a way to be reduced. | [Xbox guideline 117](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/117) |
| Cut or blend | A cut is a zero-length blend. Stay on one side of the line of action across cuts. | [Cinemachine transitions](https://docs.unity3d.com/Packages/com.unity.cinemachine@3.1/manual/concept-camera-control-transitions.html), [Rule of 180](https://hakjak.com/blog/2023/4/11/cutscene-cameras-rule-of-180) |
| Touch | Track one finger by its pointer id. Capture the pointer so a drag survives leaving the element. | [Android](https://developer.android.com/training/gestures/multi), [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture) |
| No-cut cameras | God of War's single shot was a costly story choice. It is not a reason to blend everything here. | [Game Developer](https://gamedeveloper.com/production/barlog-i-god-of-war-i-s-single-shot-camera-trick-was-a-tough-sell-for-devs) |
| Auto and manual balance | Miyamoto described this balance as very difficult across the 3D Mario games. | [Game Developer, on Odyssey](https://gamedeveloper.com/design/what-are-devs-saying-about-the-design-of-i-super-mario-odyssey-i-) |
| Framing | Off-centre hero, space in front of him, landmark beside him. The site already does this. | My judgement |

## 2. Problems, ranked

| # | World | Problem | Severity |
|---|---|---|---|
| 1 | Runemere | Holding A, D or S walks him in circles | Critical, fixed |
| 2 | Main | A short pause near a stop turns the controls by up to 166° | High, fixed |
| 3 | Main | Touch and mouse drags break in four ways | High, fixed |
| 4 | Main, phone | The open card covers the hero | High |
| 5 | Main | Manual look loses to the stop shot | High, fixed |
| 6 | Main | Camera raycasts cost 12 to 16 ms a frame at two stops | High for phones |
| 7 | Main | Map view dives to 4 m beside buildings | Medium |
| 8 | Main | The map toggle snaps the view | Medium |
| 9 | Main | The view jumps 8.9° as the intro ends | Medium |
| 10 | Main | After a reversal he runs at the lens for 3 s | Medium |
| 11 | Runemere | Flights whip round, and one goes through the keep | Medium |
| 12 | Runemere | Zoom and pitch carry into every authored shot | Medium |
| 13 | Main | Two intro cuts turn about 160° and cross the line | Low |
| 14 | Main | Reduced motion keeps the automatic swings | Low |
| 15 | Both | Smoothing depends slightly on frame rate | Low |

### 1. Runemere: holding A, D or S walks him in circles

- **Repro:** `runemere/?at=A`. Close the panel, walk into open ground, hold D.
- **Evidence:** ten seconds per key, starting from plan point (100, 120).

| Key | Distance walked | Furthest from start |
|---|---|---|
| A or D, walking | 19.7 m | 3.4 m |
| S, walking | 19.7 m | 1.6 m |
| A or D, running | 49.2 m | 8.4 m |
| S, running | 49.2 m | 4.1 m |

- **Cause:** a feedback loop. `readKeys()` rebuilds the direction from `rig.yaw` every frame (`runemere/js/main.js:390-397`). `updateYaw()` swings `rig.yaw` in behind the walk (`runemere/js/camera.js:187-188`). The main site fixed this with a latched key frame. Runemere never got the fix.
- **Fix:** port the latch from `js/main.js:759-776`, and turn off the swing while keys steer. Use the real lens direction, because `rig.yaw` isn't the view during a blend.

### 2. Main: a short pause near a stop turns the controls

- **Repro:** `?at=2`. Drag the view well away from the gate and walk back to the stop with W. Release for 0.8 s, then press W again.
- **Evidence:** heading for the same key, before and after a 0.8 s pause. The probe set the camera 90° or 150° off the authored angle with `__cam.yaw()` and held him on the stop with `__cam.place()`.

| Stop | From 90° off | From 150° off |
|---|---|---|
| 2 | 48° change | **166°** |
| 5 | 46° | 93° |
| 6 | 49° | 63° |
| 7 | 79° | 112° |
| 9 | 29° | 77° |

- **Cause:** `shotNode()` returns the nearest stop within 3.2 m as soon as `steering` is false (`js/main.js:224-231`). There is no delay. The shot then pulls yaw at rate 1.6 (`:254`). The next key press latches the turned view (`js/main.js:768-773`).
- **Fix:** two changes.
  1. Require a dwell. Start the shot after 1.2 s of standing still following key steering. Keep it immediate for click-to-walk arrivals and open cards.
  2. Keep the old key frame for 1.5 s after release, so tapping W again goes the same way.

```js
idleT = (steering || knight.moving) ? 0 : idleT + dt;
if (state.openStop === null && arrivedByKeys && idleT < 1.2) return null;   // in shotNode()
```

### 3. Main: drags break in four ways

- **Repro and evidence:**

| Case | Steps | Result |
|---|---|---|
| After any click | Click the canvas, then move the mouse 190 px with no button held | The view turns 56°. Found while fixing. The first draft of this report missed it |
| Second finger | Touch at x=100 and x=300, then move the first finger 1 px | The view swings about 60° within a second |
| Lost release | Mouse down on the canvas, release over a HUD button, move the mouse with no button held | The view keeps orbiting |
| Out and back | Drag 110 px, return to within 3 px, release | Counts as a tap, and he walks off |

- **Cause:** `pointerup` never clears `down`, so on desktop every mouse move after a click counts as a drag. Also, `down` stores no pointer id and there is no pointer capture (`js/main.js:695-702`). A second finger overwrites `down`, so the next move is measured from the other finger: 199 px × 0.006 = 68°. The tap test compares only the end points (`:703`).
- **Fix:** copy Runemere's handler, which already does this (`runemere/js/main.js:346-355`). Ignore a second pointer while one is down.

### 4. Phone: the open card covers the hero

![Phone, stop 6: the card hides the hero completely](camera-study/phone-card-hides-hero.jpg)

- **Repro:** 390×844, `?at=6`, tap READ or walk in.
- **Evidence:** share of the hero's on-screen box behind the open card: stops 2, 5 and 6, 100%. Stop 7, 97%. Stop 9, 94%. Stop 8, 93%. At stop 6 the card spans y 447 to 778 and he spans 584 to 750. The dolly-in and his arrival pose play behind it.
- **Cause:** portrait shots put his chest 66% to 78% of the way down the frame (`js/main.js:233-238`), and the card sits at the bottom (`css/style.css:227`). `chaseParams()` never looks at the card.
- **Fix:** when a card is open in portrait, ease the framing up into the clear area, using `dollyT`. Runemere already does this with a view offset, and its hero sits at 27% to 29%.

```js
if (P && state.openStop !== null) {
  const clear = panelTop / innerHeight;                        // cache on open and on resize
  chase.sy += (clear * 0.72 - chase.sy) * easeIO(chase.dollyT);
}
```

### 5. Main: manual look loses to the stop shot

- **Repro:** `?at=2`. Hold E for 6 s, then release. Separately, drag 300 px and keep the finger still.
- **Evidence:**
  - Holding E stalls at 64° at stops 2, 6 and 9. On release, stop 2 is back within 10° of the shot in 1.5 s.
  - After a 300 px drag, the view returns by itself at 83 to 107°/s.
  - It also returns while the finger is still down. Stop 5 went from 125° to 4° during a held touch.
- **Cause:** Q and E never set `cam.dragYaw`, so they fight the shot's pull (`js/main.js:257-260`). The two settle where 1.8 = 1.6 × angle, which is 64°. The drag timer counts down from the last move, not from release (`:258`, `:698`).
- **Fix:** treat keys and drags as one "manual" state. Hold it while any input is down. While he stands still, never recentre. Resume when he next walks, after 1.5 s, with the turn speed ramping up.

### 6. Main: raycasts are expensive at the start and the pond

- **Repro:** run `__cam.settle(0.05)` 60 times at each stop and time it.
- **Evidence:** average camera cost per frame, on this container's CPU.

| Stop | Cost |
|---|---|
| 1, 2, 7, 9 | 0.7 to 0.9 ms |
| 8 | 4.0 ms |
| 0 (start) | **12.4 ms** |
| 12 (pond) | **16.5 ms** |

  The whole budget at 60 fps is 16.7 ms. On the walk from 2 to 12, one simulated frame took 59 ms, including the hero update and the probe's own measuring.
- **Cause:** 546 colliders, tested triangle by triangle, with about 11 rays a frame (`js/main.js:483-507`, `:565-580`). At the pond the worst is an instanced mesh with 10,032 triangles × 87 copies, at 1.4 ms per ray. At the start it is the waystone, at 0.3 ms per ray.
- **Fix:** give scanned props and the waystone simple box or cylinder stand-ins. Test the default spot every third frame when nothing blocks it. Keep the final clamp every frame.

### 7. Main: map view dives beside buildings

![Map view at stop 9, pulled in by the church](camera-study/map-view-pulled-in.jpg)

- **Repro:** press V, then walk to stop 9.
- **Evidence:** the distance should stay near 16.2 m. Walking 4→9 it ranged from 3.9 to 16.2 m, with two pull-ins at up to 26 m/s. Walking 9→2 it fell to 4.1 m.
- **Cause:** `keepCameraClear()` also runs in map view (`js/main.js:366`).
- **Fix:** skip it when `cam.map` is true. Fade roofs that cover him if that becomes a problem.

### 8. Main: the map toggle snaps the view

- **Repro:** press V at any stop.
- **Evidence:** on the first frame the view turns 13.5 to 25.2° and the hero jumps 155 to 280 px. The lens cuts at the same moment, for example from 54° to 35° at stop 5. Position then glides, so it reads as a glitch and not as a cut. Going back snaps 11.0 to 22.9°.
- **Cause:** `setView()` sets the FOV at once (`js/main.js:686`). `exploreCamera()` switches between `aimAt()` and a plain `lookAt()` with no blend (`:369-372`).
- **Fix:** ease one `mapT` from 0 to 1 over 0.6 s. Use it for position, FOV and the screen point. Under reduced motion, cut everything together.

### 9. Main: the view jumps as the intro ends

- **Repro:** clear site data, load `?intro`, watch t = 13.0 s.
- **Evidence:** the view turns 8.9° in one frame. Position and FOV don't move.
- **Cause:** the crane ends looking straight at him (`js/main.js:1042-1045`). The next frame uses `aimAt()`, which puts him at 40%, 62% of the screen (`:372`).
- **Fix:** build the crane's final look point with `aimAt(f.p, f.l, chase.sx, chase.sy, f.fov, f.l)`.

### 10. Main: after a reversal he runs at the lens

- **Repro:** `?at=12`, then `__goTo(0,0,2)`.
- **Evidence:** the camera faces more than 110° away from his heading for the first 3 s. The chosen camera spot changed 10 times on this walk, and the view peaked at 168°/s.
- **Cause:** the swing behind the walk is a plain lerp at rate 0.8 (`js/main.js:256-257`). The search for a clear spot adds its own swing on top (`:581-620`). Likely, not isolated.
- **Fix:** replace the yaw lerp with a critically damped spring capped at 120°/s. Use a faster rate when the error is over 90°. Add a minimum hold of 0.8 s for each alternative spot.

### 11. Runemere: flights whip round

- **Repro:** `Runemere.cameraRig.goToKey('K6', {duration: 0})`, then `goToKey('K7', {duration: 6.3})`. These are the times the story's 14 m/s rule gives.
- **Evidence:** K6→K7 passes through the `beacon_keep` mesh and turns at up to 386°/s. The hand-back after landing peaks at 419°/s at E and 282°/s at F. The other flights stay at or under 72°/s.
- **Cause:** `lerpPose()` moves the look-at point in a straight line (`runemere/js/camera.js:128`). When that point passes close to the lens, the view spins.
- **Fix:** interpolate direction, not the look-at point. Add a via point for K6→K7. Cut the hand-back at E and F.

### 12. Runemere: zoom and pitch carry over

- **Repro:** scroll fully out, drag down, then travel to A.
- **Evidence:** distance 20.6 m and pitch 59.8°. The authored shot is 9.2 m, or 7.9 m with its panel open, at 14°.
- **Cause:** `snapBehind()` resets yaw but not `zoomK` or `pitchUser` (`runemere/js/camera.js:304-307`).
- **Fix:** reset both on travel. When he walks into a stop, ease them out with the shot weight.

### 13. Main: two intro cuts are disorienting

- **Repro:** `?intro`, at t = 8.4 s and 10.4 s.
- **Evidence:** the view turns 156° and 162° across these cuts. By the shot coordinates he faces screen left, right, left, right over the last four shots.
- **Cause:** shots 3 and 5 sit west of him. Shots 4 and 6 sit east (`js/main.js:1028-1042`).
- **Fix:** mirror the x offsets of shots 4 and 6 (1.25 → -1.25, 1.6 → -1.6). Check the rock and the lilies still frame well.

### 14. Main: reduced motion keeps the automatic swings

- **Evidence:** from the code only. `reduceMotion` turns off the FOV punch and the drift (`js/main.js:343`, `:374`). Stop swings, dolly and lens changes still ease. Runemere cuts instead.
- **Fix:** set `shotT` and `dollyT` straight to 0 or 1, and snap yaw, as Runemere does.

### 15. Both: smoothing depends slightly on frame rate

- **Evidence:** three walks compared after 4 s. Between 10 and 144 fps the results differ by up to 7.5° and about 0.8 m. At 5 fps the whole world runs at half speed, because `dt` is capped at 0.1.
- **Cause:** `Math.min(1, dt * rate)` (`js/main.js:257`, `:359`, `:614`; `runemere/js/camera.js:188`).
- **Fix:** one helper, `damp = (rate, dt) => 1 - Math.exp(-rate * dt)`. Do it alongside other edits. It isn't worth its own release.

### What is already good

- On desktop the hero stayed fully in frame on all eight routes tested. On phones he was partly cut off in 9% of samples at worst (12→2).
- Every stop's authored spot was clear. None needed a fallback.
- Pull-in works. It triggered once in eight desktop walks.
- The key latch works. Holding W while dragging the view keeps his heading.

## 3. Fix order and acceptance checks

| Step | Fixes | Done when |
|---|---|---|
| 1, done | Runemere key latch (1) | Holding A, D or S for 10 s in open ground ends at least 15 m away |
| 2, done | Pointer handling (3) | Two fingers with 1 px of movement turn the view under 2°. A release over the HUD ends the drag. Out-and-back never walks |
| 3, done | One manual state (5), shot dwell (2) | Holding E passes 180°. A drag at rest stays put for 10 s. The same key after 0.8 s changes heading under 10° at stops 2, 5, 6, 7 and 9 |
| 4, done | Phone card framing (4) | At 390×844, his whole box is above the card at every stop |
| 5, done | Cheap colliders (6) | Camera cost under 2 ms at stops 0 and 12 on this container, and no new clipping at any stop |
| 6, done | Map view (7, 8) | Distance stays within 15 to 17 m on 4→9 and 9→2. No frame of the toggle turns over 3° |
| 7, done | Intro hand-off (9) | The turn from the last intro frame to the first play frame is under 0.5° |
| 8, done | Yaw spring (10), Runemere flights (11, 12) | No automatic turn over 120°/s. No flight crosses a collider. Travel always lands on the authored distance |
| 9, mostly | Intro line, reduced motion, damping (13, 14, 15) | Reviewed by eye. 10 fps and 144 fps agree within 2° |

Step 4 changes phone framing, so the owner should see it before it ships.

### Results for steps 1 to 3

Measured with the same virtual-clock probes, desktop 1280×720 unless noted.

| Check | Before | After |
|---|---|---|
| Runemere, hold A / D / S for 10 s: distance from start | 1.6 / 1.6 / 1.4 m | 19.6 m each |
| Two fingers, 1 px of movement | 67° | 0.3° |
| Release over the HUD, then hover | 54° | 0.9° |
| Click, let him settle, then hover 190 px | 56° | 0.3° |
| Drag out and back | He walks | He stays |
| Hold E for 4 s at stops 2, 6, 9 | Stalls at 63 to 65° | Turns 359 to 385° (phone 328 to 383°) |
| Finger resting mid-drag for 10 s | Drifts 85° | Glides to a stop in 1.5 s, then moves 0.05° in 8 s |
| Same key after a 0.8 s pause, stops 2, 5, 6, 7, 9 (phone) | Up to 166° | 0° |

How it behaves now:

- **Manual view.** A drag, Q or E gives the view to the visitor. It stays theirs while he stands still. It eases back after he has walked for 1.5 s, or when he arrives at a clicked stop.
- **Dwell.** After key steering, a stop's shot waits 1.2 s. Click-to-walk and opened cards go straight in.
- **Keys.** The same key pressed again within 1.5 s goes the same way, unless the visitor turned the view in between.

Left alone: after a 4 s hold of E the view coasts another 54° on desktop and 69° on phone, over about 2 s. The camera smoothing causes that, and it belongs with the yaw spring in step 8.

## 4. Not verified

- **Real devices.** Nothing ran on a phone or a real GPU. Drag feel and nausea need a person. The costs in problem 6 are from a shared 4-core container, so trust the ratios more than the milliseconds.
- **Real touch hardware.** Problem 3 used synthetic pointer events. Real browsers may batch moves differently.
- **Sources.** No cited page or video was opened. I found no Insomniac talk about cameras, and no developer source on phone camera feel or Odyssey's recentring.
- **Runemere flights.** I called the rig directly and moved the hero by hook. I did not click through the story's own menu, and I tested flights on desktop only.
- **Leaves hiding him.** Foliage was judged from stop screenshots only. It was not measured during walks.
- **The waterfall rule.** I reached only one spot in its zone outside a stop. It turned the view as designed. By the code it also runs during key steering (`js/main.js:255`), but I saw no harm from that.
- **Walking towards the camera.** The chase camera never comes round while keys steer. That may be right for this site. I didn't rank it.

## 5. The bobbing camera, after `f3ac525`

`f3ac525` on `claude/quirky-wright-5viwp0` smooths the chase camera. It was made after this branch split off. **Update: it is now merged into `claude/camera-study`, with the drag fix below.**

**Verdict.** It roughly halves the bobbing. On its own it also makes drags feel late. That is fixed here.

In/out moves count each time the camera changes direction by more than 0.3 m.

| Walk | Largest step per 0.05 s, before → after | In/out moves | Peak turn |
|---|---|---|---|
| 12→2 | 0.45 → 0.22 m | 10 → 5 | 165 → 133°/s |
| 2→5 | 0.42 → 0.13 m | 2 → 0 | 51 → 39°/s |
| 5→9 | 0.19 → 0.11 m | 6 → 2 | 73 → 54°/s |
| 0→2 | 1.25 → 0.13 m | 2 → 0 | 69 → 49°/s |

**What it does to the ranked problems**

- **2 (pause turns the keys):** not fixed by it. The same key still turned up to 117°. With this branch merged, 0°.
- **6 (ray cost):** not fixed. 21 ms a frame at the start, against 19 ms on this branch in the same session.
- **7 (map view):** not fixed. The clamp still runs in map view. The pull-in is slower.
- **10 (reversal):** partly. Peak turn is lower, but still over the 120°/s target.
- **1, 3, 5:** it doesn't touch that code. The rest were not re-tested.

**Drags lagged, now fixed.** The spring also smooths the visitor's own drag. After a 200 px drag in 0.33 s, the view had turned 27° at release before the change, and 3° after it. Both end near 65 to 68°. The fix, in `smoothChase()`, restores 27° and leaves the walks as smooth:

```js
if (cam.manual && dt > 0) { tgtV.subVectors(tgt, tgtS).divideScalar(dt).clampLength(0, 6); tgtS.copy(tgt); }
else springTo(tgtS, tgtV, tgt, dt, SPRING_W);
```

After the merge, every check for steps 1 to 3 was run again on the main site and Runemere, and all passed. The same key after a pause still changes heading by 0° in all ten cases (phone). When a drag during a walk hands back to the camera, its speed changes by at most 0.41 m/s in one frame.

**What still bobs.** The camera changed its chosen spot 11 times on 12→2 and 5 times on 5→9, the same as before. Raising the 0.6 s wait before it returns to the default spot to 2 s made 12→2 worse (13 changes, 6 in/out moves), so don't do that. A likely cause, not tested: `spotClear()` still rejects a spot on a single waist ray, so a thin post can trigger a change that `clearAlong()` would now ignore.

## 6. Results for steps 4 to 9

Measured against `28735b9`, with the same simulated clock. Desktop is 1280×720, phone 390×844.

| Step | Check | Before | After | |
|---|---|---|---|---|
| 4 | Phone: his box above the open card, stops 2, 5, 6, 7, 8, 9 | None of 6 | All 6, by 23 to 31 px | Pass |
| 5 | Camera cost at stop 0 / stop 12 | 20.0 / 14.4 ms | 0.5 / 0.4 ms | Pass |
| 5 | New clipping | | None: hits identical on 1,680 random rays | Pass |
| 6 | Map distance while walking 4→9 / 9→2 | up to 18.2 / 17.2 m | 16.0 to 16.9 m / 16.0 to 16.8 m | Pass |
| 6 | Largest turn in one frame of the toggle | 12.8 to 23.1° | 1.7 to 2.5° | Pass |
| 7 | Turn from the last intro frame to the first play frame | 8.3° | 0.02 to 0.20° | Pass |
| 8 | Main: worst automatic turn on five walks | 173°/s | 80°/s | Pass |
| 8 | Runemere: worst flight / hand-back | 386 / 424°/s | 79 / 100°/s | Pass |
| 8 | Flights through a collider | K6→K7, through the keep | None | Pass |
| 8 | Zoom out, tilt, then travel | Stays at 23.0 m, 60° | Lands on 8.8 m, 14°, as without the zoom | Pass |
| 9 | 30 and 144 fps against 60 fps, four walks | Up to 60° apart (two walks) | Within 1.5° | Pass |
| 9 | 10 fps against 60 fps | 12 to 21° (two walks) | 1 to 11° | **Miss** (target 2°) |
| 9 | Reduced motion: a stop's shot and an opening card | Swings | One cut | Pass |

The step 1 to 3 checks were run again at the end, and all passed. No page errors.

**What was done differently from the plan**

- **Step 5** uses a search tree over the real triangles (`js/bvh.js`), not box stand-ins. Boxes would have changed what the camera avoids. A slow 20 fps frame now runs three short camera steps, and costs 1.3 to 2.0 ms.
- **Step 4** also backs the camera off to 1.2× when a card opens in portrait. Moving him up alone cropped the landmark out of the picture. The value is `dollyP` in `js/config.js`.
- **Step 6:** once the card opens, the map view still shifts towards the building, up to 18.2 m from him. That is the existing design. The figures above are for the walk.
- **Step 8:** Runemere's flights bend round whatever is in the way, for any pair of stops. No via point was added by hand.
- **Step 9:** in the intro, every shot after he wakes is on his west side. The cuts at 8.4 s and 10.4 s now turn 130° and 119° (were 156° and 162°).

**Still open**

- **10 fps.** The miss comes in the middle of a fast reversal, where a tenth of a second is worth 8°.
- **Some movement on 12→2.** The camera still changes spots 11 times there, and moves in or out by more than 0.3 m six times. No step covered this. It is slower and never hides him for more than 0.2 s.
- **Real phones.** Still untested.

Phone cards, before and after:

| Stop | Before | After |
|---|---|---|
| 2 | ![Stop 2 before, caught as the card fades in over him](camera-study/phone-stop-2-before.jpg) | ![Stop 2 after](camera-study/phone-stop-2-after.jpg) |
| 6 | ![Stop 6 before](camera-study/phone-stop-6-before.jpg) | ![Stop 6 after](camera-study/phone-stop-6-after.jpg) |
| 9 | ![Stop 9 before](camera-study/phone-stop-9-before.jpg) | ![Stop 9 after](camera-study/phone-stop-9-after.jpg) |

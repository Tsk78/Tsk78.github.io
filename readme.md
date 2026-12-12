# tsk78.github.io

A 3D ASCII world of my projects. A knight lies in the grass watching your sky
(stars and fireflies, a low sun at dawn and dusk, clouds and cherry petals by
day, from your own clock), gets up, pulls a sword from a stone and sheathes it
on his back; then you click anywhere to walk him around a valley with a castle,
roads, a river and cherry trees whose petals drift downstream. Each building is
a project: walk up to it to open its card.

## How it looks the way it does
- **Three.js scene, selective ASCII.** Every frame is rendered twice: once lit
  normally, once as a mask. Solid objects (buildings, rocks, the knight, water)
  are redrawn as coloured glyphs picked by brightness; grass, blossoms, petals,
  sky and effects keep their real pixels and glow (`js/ascii.js`).
- **Grass** is ~120k instanced blades swaying in the wind and parting around
  the knight; **petals** fall from the blossoms, land on the river and float
  with the current (`js/world.js`).
- **Click to move**: short hops go straight; longer trips follow the road graph
  and cross the river only by the bridge (`js/main.js`, `js/world.js`).

## Controls
- Click / tap the ground to walk; click a building to go to it
- `WASD` or arrow keys walk (camera-relative), hold `Shift` to run; stop next to a
  building to open its card
- The time-of-day button cycles Auto (a full day every 5 minutes), Day, Dusk,
  Night and Dawn
- `Projects` menu or keys `1`–`6` jump to a project, `Esc` closes a card
- `Colour` / `Amber` switches the glyph palette
- Any click or key skips the intro; return visitors start partway in, and
  reduced-motion visitors get a still of the sky before the world

## Editing
| What | Where |
| --- | --- |
| Project text and links | `js/projects.js` |
| Cell size, quality, camera, glow | `js/config.js` |
| Map layout, river, roads, buildings, trees | `js/world.js` |
| Knight loading, animation, movement | `js/knight.js` |
| Intro timeline, shot list, input, HUD | `js/main.js` (plan: `storyboard/intro.md`) |
| Lying / getting-up poses | `js/poses.js` |
| Intro sky dressing: clouds, petals, fireflies, glint | `js/introfx.js` |
| Day/night cycle: sun, moon, sky, fog, lamps | `js/daynight.js` |

Debug URL flags: `?skip` (skip intro; clear `tsk78-intro-seen` in localStorage to
see the full intro again), `?raw` (no ASCII), `?at=5` (start at a
stop), `?view=wide` (high camera), `?time=day|dusk|night|dawn` (hold a time).

## Credits
- Knight body and animations: "Scitizia: people" by kayquer, CC0
  (`assets/knight/LICENSE.txt`); armour, cape and sword are built in code.
- Medieval buildings: [KayKit](https://kaylousberg.com) by Kay Lousberg, CC0
  (`assets/medieval/LICENSE.txt`).
- [three.js](https://threejs.org) r160, MIT (`vendor/three/LICENSE`).

No build step. Serve the folder (e.g. `python3 -m http.server`) and open it;
GitHub Pages serves it as-is.

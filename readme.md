# tsk78.github.io

An animated ASCII-art map of my projects. A knight pulls a sword from a stone,
sheathes it on his back, then follows your cursor along the roads. Each road
ends at a landmark that opens a project card.

Every frame is drawn with ordinary canvas shapes onto a tiny hidden canvas (one
pixel per text cell). Each pixel's brightness then picks a glyph from the phrase
`Tsk78Suraj`, drawn in amber. Press **C** to switch to full colour.

## Controls
- Move the cursor (or tap) to walk the roads
- `1`-`6` fast-travel to a landmark, `Esc` closes a card
- `C` toggles amber / full colour
- Any key or click skips the intro

## Editing
| What | Where |
| --- | --- |
| Project text and links | `js/projects.js` |
| Phrase, font size, colours, knight size and speed | `js/config.js` |
| Map layout, roads, landmarks | `js/world.js` |
| Knight figure and walking | `js/knight.js` |
| Intro animation timeline | `js/intro.js` |

No build step. Serve the folder (e.g. `python3 -m http.server`) and open it;
GitHub Pages serves it as-is.

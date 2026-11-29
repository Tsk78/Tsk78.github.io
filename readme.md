# tsk78.github.io

An animated ASCII-art map of my projects. A knight pulls a sword from a stone,
sheathes it on his back, then follows your cursor along the roads. Each road
ends at a landmark that opens a project card.

Every frame is drawn with ordinary canvas shapes onto a tiny hidden canvas (one
pixel per text cell). Each pixel's brightness then picks a glyph from the phrase
`Tsk78Suraj`, drawn in amber. The colour mode (button bottom-right, or **C**)
renders a dusk palette as a bead-mosaic: each cell is a tinted tile with a
lighter glyph on top. The knight is drawn on his own layer with dense glyphs,
a walk cycle with heel-strike/toe-off, and a cloth-simulated cape.

## Controls
- Move the cursor (or tap) to walk the roads
- `1`-`6` fast-travel to a landmark, `Esc` closes a card
- `C` or the corner button toggles amber / colour (remembered per browser)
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

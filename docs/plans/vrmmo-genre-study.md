# VRMMO genre study and plan

**Status, 25 December 2026:** the first batch (ideas 3, 1, 4, 2, 5) is built, one commit each. Two changes from the plan. Turning single keys off also turns off `WASD` and `Q`/`E`, because WCAG 2.1.4 counts them; the arrows still walk. Runemere keeps its own project emblems and marks the opened ones "read". Still to do by hand: timing on a real phone, and the ten-second test with a stranger.

**Second batch, same day:** ideas 6 to 15 are built, one commit each. Where they differ from the plan:

- **13, the arch:** a link in the stamp book and the plain list, nothing in the world. Runemere's future is undecided, and this comes out by deleting two elements.
- **15, first ink:** it eases the ink of the surfaces and the ground (`SG.inkBr`, `FG.ink`). `uGain` and `uBlack` have no visible effect on the current look.
- **12, people who point:** the Scrivener and the Ferrywoman keep their longer ranges (16 m and 10 m), because one is up a tower and the other is in a boat.
- **8, skill cords:** the workshops across the lake do not light. The panel covers that side of the view.
- **9, work slips:** `State` on every project, and what MyLifeOS is made of, have no source. They show as `[STATE]` and `[MADE OF]` until Suraj fills them in `js/projects.js`, `index.html` and (state only) `runemere/content.json`.

Pictures: `vrmmo-study/batch2-main.jpg`, `vrmmo-study/batch2-skill-cords.jpg`.

Written as research and a plan, before any of it was built.

**Recommendation.** Borrow the genre's structure and drop its look. The site already has a hero, a guide, a waking scene, landmarks and saved progress. What it lacks is the part of an RPG interface that helps you find things: a log that shows what is left, travel that takes a second, one menu, and addresses you can share. Build those first, on the main site.

**The conceit that keeps it ours: the ronin's travel papers.** VRMMO fiction shows its system as floating panes of light. Ours is paper, wood, cord, ink and lantern. Edo-period travellers carried a wooden pass (*tegata*) to get through road checkpoints [1]. Pilgrims collected vermilion stamps in a book as proof of a visit [2]. Those two objects already do the jobs of a login card and a quest log. They suit the ronin, and they suit a palette of ink, bone and vermilion.

| Genre device | Ours |
| --- | --- |
| Quest log | The stamp book |
| Teleport crystal, town gate | The lantern road |
| System window | The satchel |
| Status sheet | The travel pass |
| Skill tree | Cords tied from a craft to the work that used it |
| Loot beam, quest marker | A lantern that is waiting, or lit |
| Boss gate, next floor | The Waystone Arch, open from the start |

Confidence: confident on what the code does and on the travel times, which are calculated from it. Fairly sure on the ranking. Effort figures are guesses, in relative sizes: S touches one or two files, M three or four, L more than that or new 3D work.

---

## 1. What the site does now

I ran both worlds in headless Chromium at 1280x720 and as an iPhone 13, and read the code behind them. Frame rate there says nothing about real phones, so every performance note below still needs a real device.

**Already in place, so do not rebuild it**

- **The dive-in.** `storyboard/intro.md` opens on raw sky, the one surface with no glyphs, and pulls out into the glyph world. That is already a crossing between worlds. It runs 13 s and return visitors join at 6.6 s.
- **The guide.** A pixie (`js/pixie.js`) leads to the next unread project. Folio does the same job in Runemere.
- **Progress.** The main site saves read stops under `tsk78-visited`. Runemere saves visits, lit stops, opened projects and seven eggs in `runemere/js/story/progress.js`.
- **Quest states in Runemere.** Hotspots carry `here`, `lit`, `next` and `ember`. The nav marks lit stops too.
- **A completion beat in Runemere.** Reading every stop lights the beacon and brings dawn.

**What gets in the visitor's way**

| Finding | Evidence |
| --- | --- |
| Travel on the main site is slow. | From the start stone to a card takes 6.5 to 9.6 s. Between two stops the median is 8.2 s and the worst is 10.9 s. The draw-and-cut then adds 0.95 s. The run is 5.2 m/s, but the last 8 m drop to a 1.7 m/s walk (`js/knight.js`). |
| The Projects menu hides progress. | `tsk78-visited` is only read by the pixie. The menu looks the same after six visits as after none. |
| Main-site cards have no address. | `openPanel()` never touches the URL. Runemere has a route for every panel. |
| Seven controls share one row on phones. | Type falls to 9.5 px at the small end of the clamp in `css/style.css`. |
| Labels land on the hero in Runemere. | On both desktop and phone captures "Follow › Hearthstead" prints across the hat. On desktop it also printed over the nav as the intro handed over. |
| Skills and history are missing from the main site. | They exist only in `runemere/content.json`. |

Travel times come from the road graph in `js/world.js` and the speed rule in `js/knight.js`, simulated at 60 fps. They are not stopwatch times.

---

## 2. The genre, briefly

Source note: this environment blocks direct page fetches. I read the sources as search extracts, not full pages. Fan wikis and entertainment sites are fine for describing fiction and weak for anything else. Lines marked † are from my own knowledge of the works.

**The system is a character.** In LitRPG, status screens and level-up notices are among the most visible conventions [3]. Writers in the genre also warn that too many of them stall the story, and that stats bolted onto an ordinary plot do not count [4]. *Solo Leveling* gets drama from a System that issues quests and punishes a missed one [5]. For us: a message must report something true that the visitor just caused.

**Rules are treated as physics.** *Log Horizon* takes familiar RPG mechanics seriously and follows their consequences [6]. *Overlord* starts when the menu vanishes and the NPCs start to think for themselves [7]. In *Shield Hero*, status magic makes another world behave like a computer game [8]. For us: if a lantern means "unread", it must mean that everywhere, always.

**A town, then a gate.** *.hack* sends players from a desktop into a Root Town, then out through a gate that builds areas from keywords [9]. SAO links its floors with town gates that open after a boss falls [10]. The useful part is a hub with named addresses. The boss lock is the part to refuse, because a recruiter should never have to earn a project.

**Login is a threshold.** *.hack* makes the desktop part of the fiction [9]. Territory Studio built separate graphic languages for the real and virtual worlds of the *Ready Player One* film [11]. Our intro already has this contrast in raw sky against glyphs.

**The famous menus are poor menus.** A VR recreation of SAO's interface needs a two-finger swipe, then three submenus. A player on its itch.io page said the hand sign cramps [12]. Road to VR called the original "lovably bad" in a headline [13]. For us: no gesture-only menus, and no more than one level deep.

**Rarity colours are borrowed too.** Diablo made colour-coded loot popular, and its designer is reported to have taken the idea from the roguelike *Angband* [14]. The convention is free to use. It still does not fit here, because grading projects from common to legendary tells visitors which ones to skip.

**Interface in the world is a choice, not a virtue.** Fagerholt and Lorentzon sort game UI by whether it belongs to the fiction and whether it sits in 3D space [15]. A later study found ammo read best in the world and health read best on a HUD [16]. For us: state and direction go in the world, and paragraphs go in DOM panels.

**Rewards fade.** In a 14-week study of 756 students, the effect of gamification dropped and then partly recovered from weeks 6 to 10 [17]. A portfolio visit lasts minutes, so nobody reaches the recovery. For us: achievements are a garnish. Bruno Simon's portfolio has them, but he added them after seeing people speedrun the first version [18].

**Markers can flatten a world.** Critics argue that markers shrink an open world to nodes joined by straight lines [19]. For us: keep one marker at a time, and let the lanterns carry the rest.

### Expression to stay away from

These belong to specific works†, or read as them on sight:

- White or blue translucent panes with a vertical column of round icons, and any swipe-down summon.
- Diamond cursors over heads that change between green and orange.
- Bodies or objects that shatter into coloured polygons.
- Glowing blue framed notices that address "the player".
- Blue ring portals, and travel by three typed keywords.
- Any login catchphrase, countdown through coloured tunnels, or senses checklist.

Our own rule is simpler. **No pane of light.** Every surface is ink, paper, wood, cord or lantern, in the tokens from `js/palette.js`.

---

## 3. Ideas, ranked by impact against cost

Impact is judged by one question: does it help a visitor reach or remember the work?

| # | Idea | World | Impact | Effort |
| --- | --- | --- | --- | --- |
| 1 | The lantern road (fast travel) | Main | High | S to M |
| 2 | The stamp book (quest log) | Main, light touch in Runemere | High | M |
| 3 | Road names (card addresses) | Main | High | S |
| 4 | One voice at a time (label rules) | Both | High | S to M |
| 5 | The satchel (one menu) | Main | High | M |
| 6 | Waiting and lit lanterns | Main | Medium | M |
| 7 | The travel pass (character sheet) | Both | Medium | M |
| 8 | Skill cords (skill tree) | Runemere, then main | Medium | M |
| 9 | Work slips (projects as items) | Both | Medium | S |
| 10 | The gate pass loader (login) | Main | Medium | S to M |
| 11 | Paper, wood and cord sounds | Both | Low to medium | S |
| 12 | People who point (NPC cues) | Runemere | Low to medium | S |
| 13 | The arch between worlds (next floor) | Main | Medium | M |
| 14 | Margin marks (achievements) | Both | Low | S |
| 15 | First ink (dive-in polish) | Main | Low | S |

### 1. The lantern road

Choosing a project from a control takes you there in about a second. Clicking the ground or a building still walks.

- **World:** main. Runemere's nav already opens the panel at once and lets the camera catch up, though its stop-to-stop flights can last up to 12 s (`FLY_SPEED` in `story/rm.js`). If the wipe works here, offer it there.
- **Files:** `js/main.js` (`travelTo`, plus an instant branch beside `goTo`), `css/style.css`, `index.html` for the overlay element.
- **Motion:** total 1.0 to 1.2 s.

```
0.00  the hero's lantern flares; toast: "Lantern road: Keyglance"
0.15  ink strokes close in from both edges      ////      \\\\
0.45  full ink. Move him, snap the camera to the stop's SHOTS pose
0.55  one amber point, then the ink opens       \\\\  *   ////
1.05  the card opens. No draw-and-cut on this route
```

- **Phone:** one fixed DOM layer with about 20 text strokes, animated by transform only. No new render pass. The world renders once behind full ink, which hides the shader and shadow hitch of a camera jump.
- **Accessibility:** keys `1` to `6` and the menu use the same route. Reduced motion gets a plain cut with no strokes. The existing `role="status"` toast announces the trip. Focus goes to the card title, as now.
- **Original because:** there is no crystal, ring, beam or dissolving body. A lantern flares and ink closes, using the same strokes that draw the world.
- **Watch for:** `goTo()` clears `arriveFocus` and `pendingStop` in several places. A second pick during the wipe must replace the first. Runemere's `travelToken` in `story/rm.js` is the pattern to copy.

### 2. The stamp book

The Projects menu becomes a two-page book. Each stop has a printed outline. Reading its card presses a vermilion mark into it.

- **World:** main. In Runemere, add the same mark to `renderWorks` for opened projects, since `progress.hasOpened(slug)` already exists.
- **Files:** `js/main.js` (`#menu`, `markVisited`), `js/projects.js` (one `mark` per project), `css/style.css`. For Runemere, `js/story/panels.js` and `css/story.css`.
- **Sketch:**

```
 THE STAMP BOOK                              3 of 6 read
 ------------------------------------------------------
 [|=|]  1  Suraj Kumar            The Castle       read
 [:::]  2  Keyglance              The Key Tower    read
 [)))]  3  Wi-Fi fall detection   The Signal Tower read
 .   .  4  Mandai WildDex         The Market       next
 .   .  5  TELEBOT                The Bridge
 .   .  6  MyLifeOS               The Chapel
 ------------------------------------------------------
 Read all as a plain list
```

- **Motion:** the mark lands once, scale 1.15 to 1 over 140 ms, with a 1 degree tilt that stays. It lands on the card first, so the visitor sees the link between reading and stamping.
- **Phone:** full-width sheet above the nav, rows at least 48 px high. DOM text only, so no GPU cost.
- **Accessibility:** a list of buttons with real text. "Read" and "next" are words, so colour is never the only signal. The marks are `aria-hidden`. Vermilion on ink is 4.5:1, enough for marks. Keep small text in bone (14.7:1) or ash (7.2:1). Tab works today. Add Up and Down between rows, which the current menu lacks.
- **Original because:** it is a book of stamps, not a window of quests. Marks are drawn from ASCII and show the project: keys, signal arcs, a paw, a bubble, a clock.
- **Taste rule:** no imitation shrine seals and no decorative kanji. Real *goshuin* are sacred, and are given after worship [2]. Ours are maker's marks.

### 3. Road names

Every card on the main site gets an address, such as `/#/keyglance`.

- **World:** main. Runemere's routes are the model.
- **Files:** `js/main.js` (`openPanel`, `closePanel`, `boot`), and `js/fallback.js` so the plain list scrolls to the same project when WebGL is missing.
- **Behaviour:** opening pushes a history entry, Back closes, and a cold link skips the intro and lands at the stop by lantern. Add a quiet "Copy link" beside the project link.
- **Phone:** no cost. It makes the phone's Back gesture close the card instead of leaving the site.
- **Accessibility:** the page title changes with the card. Focus lands on the card title. The plain list needs matching `id`s.
- **Original because:** it is a URL. The fiction is only in the landmark's name.
- **Why it ranks third:** it is the cheapest item here, and it is the one that helps when Suraj sends somebody a single project.

### 4. One voice at a time

A small rule set for every floating label. The genre stacks nameplates, bars and notices, and that is the part that fails first on a small screen.

- **World:** both.
- **Files:** `js/main.js` (`toast`, `updateGuide`, `updateReach`), `runemere/js/story/story.js`, `runemere/js/story/guidance.js`, `runemere/js/story/rm.js`, `runemere/css/story.css`.
- **Rules:**
  1. At most one floating label and one status line on screen.
  2. Priority: open card, then reach prompt, then travel line, then guide, then hint.
  3. No label may cover the hero's box. The main site has `heroRect()` for this. Runemere needs the same test in `createWorldPrompt`.
  4. No label sits over the nav or the name.
  5. The same message never shows twice in a session.
- **Sketch:**

```
now                          after
     FOLLOW > HEARTHSTEAD        FOLLOW > HEARTHSTEAD
     ___/====\___                        |
      (  hat  )                     ___/====\___
```

- **Phone:** saves work, since fewer labels move each frame. The hero box is 26 projected points, already computed on the main site.
- **Accessibility:** one polite live region per world. Status messages should reach assistive tech without taking focus [20]. World labels stay `aria-hidden` where the live region says the same thing.
- **Original because:** it is restraint. Names are engraved capitals on nothing, with no bars and no cursors.

### 5. The satchel

The seven controls become three: **Book**, **List** and **Satchel**. Satchel holds About, view, time, sound, palette, motion and keys.

- **World:** main. Runemere's help dialog already mixes keys and settings.
- **Files:** `index.html`, `js/main.js` (HUD section), `css/style.css`. A `<dialog>`, modelled on `createHelp` in `runemere/js/story/controls.js`.
- **Sketch:**

```
 SATCHEL                                   close
 -----------------------------------------------
 About Suraj              open the travel pass
 View                     near  /  map
 Time                     auto  day  dusk  night  dawn
 Sound                    off  /  on
 Ink                      colour  /  amber
 Motion                   full  /  still
 Single-key shortcuts     on   /  off
 Forget my stamps         clear
```

- **Motion:** opens in 160 ms with a short upward slide. No gesture is ever required.
- **Phone:** three targets at 44 px high with 12 px type or larger, in place of seven squeezed ones. Skip `backdrop-filter` on phones, because it re-blurs a moving canvas.
- **Accessibility:** native dialog focus handling, Esc closes, focus returns to the button. The shortcut switch covers WCAG 2.1.4, which asks for a way to turn off or remap single-character shortcuts [21]. The motion switch needs `reduceMotion` in `js/main.js` to become live state, since it is a constant today.
- **Original because:** it is a labelled list, one level deep. No icon column, no pane, no swipe.
- **Trade-off:** time and palette move one tap further away. That is right, because they are toys and Book and List are the content.

### 6. Waiting and lit lanterns

Each project stop's lantern shows its state: low and breathing before you read it, steady and bright after. This is Runemere's lit logic brought to the main site.

- **World:** main.
- **Files:** `js/world.js` (tag the lantern nearest each stop), `js/sparks.js` (`lanternHalos` needs a per-lantern value next to the shared `uLamp`), `js/main.js` (drive it from `visited`).
- **Sketch:** `unread: ( . )  slow 0.25 Hz` then `next: ( o )  plus the pixie` then `read: ( @ )  steady`.
- **Desktop only:** a thin column of rising glyphs over the next stop in map view, drawn in `fxPass.scene`.
- **Phone:** one extra float attribute on an existing points draw. No new lights and no column.
- **Accessibility:** decorative. The stamp book carries the same state in words. Reduced motion holds the brightness still.
- **Original because:** the genre's coloured beams become lamplight in the site's own amber. State is brightness, not a rarity hue.
- **Watch for:** at dusk every lantern is part of the composition. Dim an unread one by a third at most, or the default frame loses its key light.

### 7. The travel pass

About becomes a wooden pass: who he is, where he studies, what he makes, where to find him.

- **World:** both. Main uses the About card. Runemere uses `renderAbout`, with history staying in the Chronicle Tower.
- **Files:** `js/projects.js`, `js/main.js` (`openPanel` needs a variant), `index.html` (`#simple` copy), `css/style.css`. For Runemere, `js/story/render.js` and `css/story.css`, then run `tools/build-codex.mjs` and `tools/build-routes.mjs`, and bump `VERSION` in `sw.js`.
- **Sketch:**

```
        ( o )
 +----------------------+
 |  SURAJ KUMAR         |
 |  Tsk78               |
 |                      |
 |  STUDIES  CS & Design, SUTD
 |  MAKES    Mac tools, web apps, small hardware
 |  CARRIES  Swift  TypeScript  Python  C
 |  FIND     GitHub   LinkedIn
 +----------------------+
```

- **Phone:** the same card at full width. The cord hole and grain are CSS borders and text, not images.
- **Accessibility:** a heading and a `dl`. The frame is decorative and hidden.
- **Original because:** a status sheet with no level, class, HP or numbers. Bars that score your own skills answer no real question, and critics of CV skill bars say as much [22].
- **Facts:** use only what is in `content.json` and `projects.js`. On the main site, leave out any field that is still a placeholder. The placeholders in `content.json` stay as they are.

### 8. Skill cords

A skill tree that shows proof instead of rank. Pick a craft and cords run to the projects that used it.

- **World:** Runemere first, at the Moonring. Main later, inside the pass.
- **Files:** `runemere/js/story/panels.js`, `runemere/js/story/render.js`, `runemere/css/story.css`. The world side can listen to `story:stone` and `story:filterWorks`, which `story/rm.js` already emits, using a rune line from `js/life/magic.js`.
- **Sketch:**

```
  Swift ------o--------------- Keyglance
  Python -----o-------+------- TELEBOT
              |       +------- Wi-Fi fall detection
  C ----------o--------------- Wi-Fi fall detection
```

- **Motion:** the chosen cord draws in over 240 ms and the others fall to ash. Desktop can also light the matching workshops across the lake.
- **Phone:** keep today's grouped list, which already reads well, and tint the chosen group's links. No cord drawing under 720 px, and no world effect while the sheet covers it.
- **Accessibility:** the list with links stays the real content, and the SVG cords are `aria-hidden`. Focus on a skill does what hover does.
- **Original because:** there are no nodes to buy and no locked branches. The panel's own line already says it: "Grouped, not ranked."

### 9. Work slips

Each project card reads like a craftsman's tag tied to a finished piece.

- **World:** both.
- **Files:** `js/projects.js` (add `kind` and `state`), `js/main.js` (`openPanel`), `index.html` (panel and `#simple`), `css/style.css`. In Runemere, `renderProject` already prints role, year and team.
- **Sketch:**

```
 THE KEY TOWER                         [:::]
 Keyglance
 A floating cheat-sheet of your keyboard
 layout, one hotkey away.
 ---------------------------------------
 KIND  Raycast command     MADE OF  Swift
 Open repository
```

- **Phone:** lead with one line and put the paragraph behind "More", so the card stops covering most of the world.
- **Accessibility:** a `dl` for the facts and a real button with `aria-expanded` for "More". Desktop shows the full text.
- **Original because:** no rarity tiers, coloured names or stat rolls. The mark is the same one pressed into the stamp book.
- **Facts:** the one-line pitches already exist in `content.json`. `kind` can only say what the description says, such as "hackathon prototype". Suraj should confirm any `state`.

### 10. The gate pass loader

The loader becomes a checkpoint. The real load steps write themselves onto a blank pass, and it is stamped when the world is ready.

- **World:** main.
- **Files:** `js/loader.js` (a seventh scene, or a strip under all six), `css/style.css`. The step names already arrive through `window.__loadMsg`.
- **Sketch:**

```
   PAINTING THE SKY            done
   GROWING THE GRASS           done
   CALLING THE PIXIE           ...
   #################=--------------
   first visit   /   welcome back, 3 of 6 read
```

- **Phone:** plain text in the DOM over the existing 2D canvas. It must never delay the world. If loading ends early, cut straight to the stamp.
- **Accessibility:** `#loader` is a `role="status"`, so keep announcing only the current step. The finished lines are `aria-hidden`.
- **Original because:** no username, password, headset or countdown. It never asks for input, since a fake login on a real site would look like phishing.
- **Pick:** add the strip to all six scenes. They are good, and a seventh scene would only be seen one visit in seven.

### 11. Paper, wood and cord sounds

A small set of interface sounds, off by default like the rest of the audio.

- **World:** both.
- **Files:** `js/audio.js` (it has `clip`, `burst`, `tone` and `pluck`), `js/main.js`. In Runemere, `js/life/sound.js`.
- **Set:** book opens (the `cloth` clip), stamp lands (a low `burst` plus a short `wood` clip), lantern road (a soft `draw` and one pluck), satchel closes (`cloth`, lower). Each under 350 ms.
- **Phone:** no new files. Everything uses clips already loaded or short synthesis.
- **Accessibility:** never the only signal. Follows the sound button.
- **Original because:** the genre's UI sounds are glassy chimes†. Ours are materials you could touch. It would also let the three-note chime on opening a card become quieter.

### 12. People who point

Runemere's Tinker, Scrivener and Ferrywoman answer to your progress.

- **World:** Runemere.
- **Files:** `runemere/js/life/npcs.js` (`NPC_LINES` and the line picker), with progress read from the story module.
- **Behaviour:** within 6 m, one short line that is true. The Tinker might say "Two lamps still dark on the Row." With everything read, he says so.
- **Phone:** text only. The characters are already there.
- **Accessibility:** anything useful a character says must also be in the works list. Lines go through the same single-voice rule as idea 4.
- **Original because:** no cursors, exclamation marks or name bars over heads. They are people with jobs, and they gesture.

### 13. The arch between worlds

The main valley's Waystone Arch leads to Runemere. This is the genre's next floor, with the door left open.

- **World:** main.
- **Files:** `js/waystone.js` (a trigger radius and rune brightness), `js/main.js` (the reach prompt accepts a stop with no project), `index.html` (a link in the plain list).
- **Sketch:** walk under the lintel and the prompt reads `CROSS   Runemere`. With all six stamps, the runes burn brighter and the pixie waits there.
- **Phone:** uses the arch's existing emissive material. The new page is a second full 3D load, so say so in the prompt and never cross without a tap.
- **Accessibility:** a real link in the book and the list, always available.
- **Original because:** no boss, no lock, no ring portal. It is a stone arch that already has his name on it.
- **Hold until:** the owner decides Runemere's future. Its README says it will replace the main site, which would make this throwaway work.

### 14. Margin marks

A few small finds, inked in the margin of the stamp book.

- **World:** both. Runemere has seven eggs with names but no page that lists what you found.
- **Files:** `js/main.js` and `js/life.js` for the main site. In Runemere, a line in the map or help dialog fed by `progress.eggs()`.
- **Main site set, four only:** reached the pond behind the fort, startled the heron, saw all four times of day, stood on the bridge in the rain.
- **Motion:** one quiet line, "Noted in the margin: the heron", then nothing. No popup, points or percentage.
- **Phone:** no cost.
- **Accessibility:** announced once in the status region. No content depends on a find.
- **Original because:** they are notes in a margin, not trophies. Empty slots stay hidden, so nobody is told they missed something.

### 15. First ink

As the intro leaves the sky, glyphs settle onto the valley over about a second instead of being there all at once.

- **World:** main.
- **Files:** `js/main.js` (between `T.lift` at 2.2 s and `T.rise` at 4.6 s), `js/ascii.js` (ease existing uniforms such as `uGain` and `uBlack`).
- **Phone:** a uniform change, so almost no cost. Test for flicker.
- **Accessibility:** reduced motion already skips to a still frame. Avoid any flash.
- **Original because:** the world is written, not booted. It strengthens the raw-sky idea already in the storyboard.
- **Limit:** do not add a second to the 13 s intro.

### Considered and rejected

| Idea | Why not |
| --- | --- |
| HP, XP, levels, damage numbers | They measure nothing true about Suraj or the visitor. |
| Rarity tiers on projects | They tell visitors which work is common. |
| Locked projects or boss fights | They put a chore between a recruiter and the work. |
| Live visitors or a party list | The site is static, so it would need a backend or be fake. |
| Gesture-summoned menu | Hard to find, and hard to do with a keyboard or a tremor. |
| Daily quests and streaks | Nobody should return to a portfolio out of duty. |
| Free-form inventory grid | Six projects do not need sorting. |

---

## 4. First batch

Build **3, 1, 4, 2, then 5**, in that order, on the main site. Idea 4 also fixes Runemere's label. Addresses come first because lantern travel can then reuse the same "arrive at this stop" path. The book comes after the label rules so its messages have somewhere to go.

Ship each as its own commit, so any one can be reverted.

**A. Road names (3)**

- [ ] Opening each of the six cards changes the address. Reloading that address opens the same card with no intro.
- [ ] Back closes the card and stays on the site. Forward opens it again.
- [ ] With WebGL off, the same address scrolls the plain list to that project.
- [ ] An unknown address opens the world normally, with no console error.

**B. The lantern road (1)**

- [ ] From any stop to any other, the card is open within 1.5 s on a mid-range phone. Today's calculated median is 8.2 s before the cut.
- [ ] Clicking the ground or a building still walks and still draws the sword.
- [ ] Three quick picks in a row end at the last one, with one card open.
- [ ] With reduced motion on, there is a cut and no moving strokes.
- [ ] The hero never lands inside a collider or in the river at stops 2, 5, 6, 7, 8 and 9.

**C. One voice at a time (4)**

- [ ] At 390x844 and 1280x720, no label overlaps the hero's box, the name or the nav. Test at every stop in both worlds, by comparing element boxes in Playwright.
- [ ] Never more than one floating label and one status line at once.
- [ ] A screen reader hears each arrival once.

**D. The stamp book (2)**

- [ ] The count matches `tsk78-visited` after a reload. Visitors with older saved progress keep it.
- [ ] The whole book works by keyboard, and closing it returns focus to its button.
- [ ] Read state is still clear in greyscale.
- [ ] With storage blocked, the book opens and works for that visit.

**E. The satchel (5)**

- [ ] Three controls at 360 px wide, each at least 44 px high, with type no smaller than 12 px.
- [ ] Every old control is reachable in two taps or fewer.
- [ ] Turning single-key shortcuts off stops `V` and `1` to `6`. Movement keys, Tab, Enter and Esc still work. Check whether movement letters also need the switch under WCAG 2.1.4.
- [ ] "Still" stops camera sway, the wipe and the stamp without a reload.
- [ ] "Forget my stamps" asks once, then clears progress and nothing else.

**For the whole batch**

- [ ] `window.__perf()` on a real phone shows no more draw calls than before, and average frame time within 5 %.
- [ ] No new font, image or library.
- [ ] A screenshot of the default dusk frame still sits inside the 60-70 % dark, 10 % accent rule in `docs/colour.md`.
- [ ] One person who has never seen the site finds a named project in under 10 s, on a phone.

**Next, if that works:** 6, 7 and 8. Together they bring lit state, About and skills to the same standard.

---

## 5. Risks

**Clutter.** This is the main one. The genre's look is many panes at once, and this site looks best nearly empty. Batch one removes four HUD controls and adds one overlay that lasts a second. Hold later ideas to the same trade: nothing goes on screen for good unless something comes off.

**Readability.** Glyph texture behind text is already hard to read. Paragraphs stay in DOM on near-solid ink. ASCII drawing is for marks and frames, never for sentences. Vermilion is 4.5:1 on ink, so it stays off small text.

**The gimmick wearing thin.** The joke is good once. Use fiction for names and plain words for actions: "The stamp book", then "Read", "Copy link", "Close". If a label needs explaining, use the plain word. Return visitors get less ceremony each time, and the plain list never plays along.

**Looking like a copy.** Anyone who knows the genre will look for its panes. Before shipping, put a screenshot next to the list in section 2. If someone names a show, change the design.

**Cultural props.** A travel pass and a stamp book are real objects with real meaning. Use their function and materials. No fake calligraphy and no sacred seals.

**Performance.** Batch one adds no render pass. The risks are `backdrop-filter` over a live canvas, reading layout every frame for label checks, and the hitch when the camera jumps. Measure labels only when their text changes, as `tipW` does now. Move the camera behind full ink.

**Losing the walk.** Fast travel could empty the valley. Walking stays the default for the mouse and touch, the draw-and-cut stays its reward, and the pixie still leads on foot. If nobody walks any more, slow the lantern road down before removing it.

**Two worlds, double work.** The main site and Runemere keep separate copies of the content, and Runemere is meant to replace the main site. Decide that before starting anything past the first batch. The first batch is safe either way: its rules carry over, and Runemere already has addresses and saved progress.

---

## 6. Sources

Read as search extracts in this session, not as full pages.

1. Edo checkpoints and wooden passes: [Samurai Archives, Sekisho](https://samurai-archives.com/wiki/Sekisho) and [The Tokaido's Arai Sekisho](https://samuraihistoryculture.substack.com/p/the-tokaidos-arai-sekisho-checkpoint). Secondary sources.
2. Stamp books and their etiquette: [Live Japan, What is a Goshuin?](https://livejapan.com/en/article-a0002402/) and [Tokyo Weekender, A beginner's guide to goshuincho](https://www.tokyoweekender.com/2017/11/a-beginners-guide-to-goshuincho-how-to-get-one-and-how-to-use-it/).
3. [Wikipedia, LitRPG](https://en.wikipedia.org/wiki/LitRPG).
4. [LitRPG Reads, How to write LitRPG without losing readers](https://litrpgreads.com/blog/litrpg/how-to-write-litrpg-integrating-game-systems-into-your-story-without-losing-readers) and [World Anvil, What is LitRPG](https://www.worldanvil.com/academy/what-is-litrpg-and-how-to-write-it). Practitioner advice.
5. [Beebom, the System in Solo Leveling](https://beebom.com/solo-leveling-system-explained) and [Fiction Horizon, the Penalty Zone](https://fictionhorizon.com/solo-leveling-the-penalty-zone-explained-heres-how-sung-jinwoo-ended-up-in-the-desert/).
6. [Anime News Network, Log Horizon, Undertale, and the Tales Game Mechanics Can Tell](https://animenewsnetwork.com/feature/2021-04-19/log-horizon-undertale-and-the-tales-game-mechanics-can-tell/.171161), 2021.
7. [Wikipedia, Overlord season 1](https://www.wikipedia.org/wiki/Overlord_season_1).
8. [Shield Hero Wiki, Status Magic System](https://shield-hero.fandom.com/wiki/Status_Magic_System) and [Wikiwand, The Rising of the Shield Hero](https://wikiwand.com/en/articles/The_Rising_of_the_Shield_Hero).
9. [Wikipedia, .hack video game series](https://en.wikipedia.org/wiki/.hack_(video_game_series)) and [.hack Wiki, Chaos Gate](https://dothack.fandom.com/wiki/Chaos_Gate).
10. [Sword Art Online Wiki, Boss](https://swordartonline.fandom.com/wiki/Boss).
11. [Territory Studio, Ready Player One](https://territorystudio.com/project/ready-player-one).
12. [XRCTO on the "Subspace Hunter" demo](https://xrcto.com/en_us/2632.html) and [a player comment on itch.io](https://itch.io/post/3409095). One player's view.
13. [Road to VR, This Quest Pro Game Recreates Sword Art Online's Lovably Bad User Interface](https://roadtovr.com/sword-art-online-inspired-quest-pro-game/).
14. [GameSpot, How color-coded loot conquered gaming](https://gamespot.com/articles/how-color-coded-loot-conquered-gaming/1100-6473027/) and [Wikipedia, Loot](https://www.wikipedia.org/wiki/Loot_system).
15. [Fagerholt and Lorentzon, Beyond the HUD](https://odr.chalmers.se/items/d5fe6889-4cc6-49c2-ba56-0d759e2f37eb/full), Chalmers, 2009.
16. York University study of diegetic and HUD displays, from the results for [EC 2018](https://www.yorku.ca/mack/ec2018.html) and [IEEE GEM 2015](https://www.yorku.ca/mack/ieee_gem2015.html). The extract did not say which of the two papers holds the finding.
17. [Rodrigues et al., Gamification suffers from the novelty effect but benefits from the familiarization effect](https://link.springer.com/article/10.1186/s41239-021-00314-6), 2022. Students in a course, so it transfers loosely.
18. [Bruno Simon's portfolio case study, Awwwards](https://www.awwwards.com/brunos-portfolio-case-study.html).
19. [Engadget, The freedom to explore most open-world games is a lie](https://www.engadget.com/2015-11-18-fallout-4-no-mini-map.html), 2015, and [a Medium essay on map markers](https://medium.com/@thedinumizery/map-markers-an-explorers-guide-to-open-world-video-games-1851d0f8752e) that argues for choice. Opinion.
20. [W3C, Understanding 4.1.3 Status Messages](https://www.w3.org/WAI/WCAG21/Understanding/status-messages).
21. [W3C, Understanding 2.1.4 Character Key Shortcuts](https://www.w3.org/WAI/WCAG21/Understanding/character-key-shortcuts).
22. [DEV, Don't use progress bars in your CV](https://dev.to/iamzoka/don-t-use-progress-bars-in-your-cv-feb). Opinion, and some hiring managers disagree.

# Colour plan

The world, its glyphs and the UI use one palette. The source of truth is
`js/palette.js`; `css/style.css` (`:root`) and Runemere's stylesheets
(`runemere/css/*.css`) repeat the same hexes as custom properties. The hero's
own materials in `js/ronin.js` use the same nine colours.

The target is the look of an ASCII samurai game: near-black indigo negative
space with blue-grey haze, bone-white glyphs carrying the forms, teal glyph
water, vermilion cords and torii, warm amber lanterns and gold sparks, and
foliage that stays dark and quiet.

## Palette and roles

| Token | Hex | Role |
| --- | --- | --- |
| ink | `#07080c` | negative space; panels and the page behind the canvas |
| indigo | `#0b0e18` | night air: sky top, fog, glass |
| haze | `#2a3342` | blue-grey mist and distance veil; the cool shadow; hairlines |
| bone | `#e8dcc4` | glyph ink and UI text: what carries every form |
| teal | `#3ad6b8` | water glyphs; links and "how to" hints (the cool accent) |
| vermilion | `#e0391c` | cords, cape, torii, koi; active and primary controls (the warm accent) |
| amber | `#ffb24a` | lanterns, windows, fire: the warm key light; the time-of-day label |
| gold | `#ffcf5a` | sparks, confetti, fireflies, glints, the pixie |
| moss | `#4f6a3a` | foliage and grass, always dark and desaturated |

Derived tints and shades (all in `js/palette.js`, each a mix of the above):

| Token | Hex | Made from | Used for |
| --- | --- | --- | --- |
| ash | `#a39a88` | bone, darkened and greyed | muted text, tags, stone (7.2:1 on ink) |
| tealDeep | `#03100f` | teal sunk into ink | the dark water between the teal glyphs |
| ember | `#ff7a2e` | amber pushed towards vermilion | flame emissive, fire light, bark sepia |
| moon | `#a9b6d6` | haze lifted towards bone | moonlight, rain, waterfall, the night ambient sky |
| dusk | `#c8643a` | vermilion and amber, darkened | the afterglow on the dusk horizon |
| soil | `#121410` | moss sunk into ink | the ground half of the ambient light, grass roots |
| dayHaze | `#8e9aa8` | haze, lighter | the haze and horizon by day |
| daySky | `#6f8fb8` | haze's blue, lighter | the day sky (never cyan) |
| blossom | `#e6ab91` | bone 70 % + vermilion 30 % | petals and blossom: a pale tint of the warm accent instead of an off-palette pink |

## Scheme

- **Complementary pair.** Teal (water) against vermilion-orange (cords,
  torii, koi, lantern warmth). They are the only two saturated hues that
  appear in large strokes, and they sit on opposite sides of the frame's
  temperature.
- **Warm light, cool shadow.** Lanterns, fire, the low sun and the hero's
  rim are amber to bone; the shade, the haze, the moon and the rain are
  blue-grey. Every lit surface leans warm and every shadow leans cool, so
  the frame reads as one temperature split rather than many colours.
- **Amber as the key against indigo.** At dusk and night the brightest warm
  thing in the frame is a lantern; its amber pool on bone glyphs against
  indigo air is the picture's main event after the hero.

## Proportion rule

About **60-70 %** of the frame is dark ink, indigo and haze values; about
**25 %** is bone and neutral mid-tones (the glyphs and outlines that draw the
forms); **10 % or less** is saturated accent (teal, vermilion, amber, gold).
If an accent starts to cover more than that, it stops being an accent: turn
it down rather than turning everything else up.

## Where saturation goes

Saturation is reserved for focal points: the hero (vermilion cords, sash),
the water (teal), the lanterns (amber), torii and project landmarks
(vermilion, amber windows), sparks and the pixie (gold). Foliage and stone are
desaturated and dark: grass is moss sunk towards soil and haze, leaves are
their texture darkened and pulled to grey, stone shows through its glyphs
only as a dim, half-grey base.

## Value hierarchy

1. The hero and the active landmark have the most local contrast: brightest
   ink, full-strength accents, outlines.
2. Lanterns and the water are the next brightest; the bloom only takes
   colours above about 1.1 (lanterns, sparks, glints, fireflies, highlight
   threads on the water), so bone glyphs stay crisp.
3. The rest of the world is glyphs on a dark shaded base. The base under the
   glyphs is kept low so a surface reads as ink on darkness, not as a lit
   photograph with marks on it.
4. The haze lifts only the far darks towards blue-grey; it never brightens
   the near ground.

## Time of day

The hues stay the same; value and temperature balance move.

- **Dusk (default).** Twilight just after sunset: indigo sky with a
  vermilion-amber afterglow on the horizon, lanterns lit, cool ambient. Dark
  and glyph-dominant, close to the reference.
- **Night (`?time=night`).** The darkest: moon as a cool key, lanterns and
  fireflies as the warm accents, the haze barely lifting the far valley.
- **Day (`?time=day`).** Readable: more of each surface carries ink, the
  base under the glyphs shows more of the stone, the haze turns pale
  (dayHaze) and the bone warms slightly towards gold. Still the same hues;
  foliage stays moss rather than bright green.
- **Dawn.** Like dusk but cooler and paler (dusk mixed with bone, haze mixed
  with daySky).

## UI

Bone text on ink. Vermilion marks what is active or primary (the hovered HUD
item's underline, the card's "visit" link, the Read prompt). Teal marks links
and tags (and anything water-related). Amber is warmth (the time-of-day label,
the loading bar's end), gold is the pixie and her tip. Muted text is ash. Body
text passes WCAG AA on ink by a wide margin: bone 14.7:1, ash 7.2:1, teal
10.9:1, amber 11.2:1; vermilion is 4.5:1, so it is used for marks and
underlines, not for body text.

Runemere's stylesheets use the same tokens, plus `--c-teal-dim` (`#23796b`,
teal 55 % into ink) for its map water and dark teal fills.

## Defaults that hold the value structure

The dusk scene had drifted towards a lit photograph with marks on it: the
shaded base under the glyphs, the ambient lift and the exposure were all high,
and "dusk" sat while the sun was still up (40 % daylight). The defaults now:

| Setting | Flag | Now | Was |
| --- | --- | --- | --- |
| Dusk phase | `?time=dusk` | 0.752 (just after sunset) | 0.74 |
| Exposure (dusk, night / day) | `?expo=` (scale) | 1.0 / 1.35 | 1.45 / 1.35 |
| Extra dusk and night ambient | `?amb=` | 0.15 | 1 |
| Ground base under glyphs | `?fgbase=` | 0.06 (x2.5 by day) | 0.5 |
| Leaf base | `?fgleaf=` | 0.18 (x2.2 by day) | 0.6 |
| Bark base | `?fgbark=` | 0.13 | 0.32 |
| Grass blade brightness | `?fggrass=` | 0.55 | 1.25 |
| Stone and landmark base | `?sgbase=` | 0.07 (x2.2 by day) | 0.36 (x1.6 by day) |
| Base under other things | `?base=` | 0.05 | 0.3 |
| Distance veil | `?veil=` | 0.45 | 0.55 |

Look v4 moved these to `js/palette.js` (`VALUE`), where the hemisphere fill
at dusk and night (0.75 of before) and the HDR sky's floor (0.02) also live.
Under v4 the light, not the material, decides how many cells carry a glyph:
lit faces fill nine in ten, shade about one in eight, the dark none, so black
comes from the lighting (a cool moon rim from behind the scene, lantern pools
that are gone by 6 m) rather than from crushing the bases further.

Pass the old values to compare, e.g.
`?amb=1&expo=1.45&fgbase=0.5&fgleaf=0.6&fgbark=0.32&fggrass=1.25&sgbase=0.36&base=0.3&veil=0.55`
(the dusk phase itself is not a flag).

A quick check against the reference frames: the mean luma of the reference is
about 0.15-0.2 with 60-70 % of the frame dark; the earlier dusk frame was
about 0.40 with almost nothing dark.

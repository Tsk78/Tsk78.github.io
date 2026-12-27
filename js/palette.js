import * as THREE from 'three';

// The one colour scheme for the world, its glyphs and its effects. The CSS
// mirrors it as custom properties in css/style.css (:root) and in Runemere's
// stylesheets; docs/colour.md explains the roles and the proportion rule.
//
// Hex values are sRGB (what a designer picks). Shaders work in linear light,
// so use lin(name) (a THREE.Color in the working, linear space) or rgb(name)
// for uniforms, and multiply when a value must glow past 1 for the bloom.

export const HEX = {
  // the nine shared colours (kept in step with the hero in js/ronin.js)
  ink: 0x07080c,        // negative space, the darkest value
  indigo: 0x0b0e18,     // night air, sky top, fog
  haze: 0x2a3342,       // blue-grey mist and veil, the cool shadow
  bone: 0xe8dcc4,       // glyph ink, UI text: carries every form
  teal: 0x3ad6b8,       // water glyphs, links (the cool accent)
  vermilion: 0xe0391c,  // cords, torii, cape, active/primary (the warm accent)
  amber: 0xffb24a,      // lanterns, fire, windows: the warm key light
  gold: 0xffcf5a,       // sparks, confetti, glints (the hottest accent)
  moss: 0x4f6a3a,       // foliage, kept dark and desaturated
  // derived tints and shades (see docs/colour.md)
  ash: 0xa39a88,        // bone pulled down: muted text, stone glyphs, tags
  tealDeep: 0x03100f,   // the dark water between the teal glyphs
  ember: 0xff7a2e,      // amber pushed to red: fire light, flame emissive
  moon: 0xa9b6d6,       // haze lifted: cool moonlight and the night ambient sky
  dusk: 0xc8643a,       // vermilion-amber afterglow on the dusk horizon
  soil: 0x121410,       // the ground half of the ambient light: moss sunk into ink
  dayHaze: 0x8e9aa8,    // the haze by day (same hue as haze, lighter)
  daySky: 0x6f8fb8,     // the day sky: haze's blue, desaturated, never cyan
  blossom: 0xe6ab91,    // bone 70 % + vermilion 30 %: petals and blossom, a pale tint of the warm accent
  // Runemere's golden hour (docs/plans/runemere-dusk-look): warm gold against violet
  duskTop: 0x160a36,    // the zenith at dusk: deep violet
  duskMid: 0x48226e,    // the purple band halfway down
  duskRose: 0xf08a6a,   // rose and amber at the horizon
  duskGold: 0xffa848,   // the sun side of the glyph clouds
  duskShade: 0x3c2a6e,  // their shadow side: violet
  sakura: 0xff8fc8,     // cherry canopy in the light
  sakuraDeep: 0x8a2a78, // and in its own shade: magenta
  hedge: 0xd8461e,      // the autumn shrub band, red-orange
  nightSky: 0x0a1848,   // the moonlit sky
  dayBlue: 0x4f8ae6,    // the clear day sky (Runemere only; the main site keeps daySky)
};

const _c = {};
// linear-space THREE.Color for a palette name (a fresh copy each call)
export const lin = (name) => new THREE.Color(HEX[name]);
// linear [r, g, b], scaled (k > 1 makes it glow past the bloom threshold)
export const rgb = (name, k = 1) => { const c = _c[name] || (_c[name] = lin(name)); return [c.r * k, c.g * k, c.b * k]; };
// a GLSL vec3 literal of the same, for shader strings
export const glsl = (name, k = 1) => `vec3(${rgb(name, k).map((v) => v.toFixed(4)).join(', ')})`;
// a mix of two palette colours in linear light
export const mixed = (a, b, t) => lin(a).lerp(lin(b), t);

// The value structure (look v4, docs/colour.md): how much of a surface shows
// under its glyphs and how much ambient light fills the shade at dusk and
// night. Black is the canvas; lanterns, the moon's rim, the water and the hero
// are the light. URL flags still override each one (?sgbase=, ?fgbase=, ...).
export const VALUE = {
  sgBase: 0.07,      // stone and landmarks: the lit surface under its glyphs (x0.72 for world surfaces, so ~5 %)
  fgBase: 0.06,      // the ground under its glyphs (x1.2 at dusk from daylight(), so ~7 %)
  leafBase: 0.18,    // leaf cards under their strokes
  barkBase: 0.13,    // bark under its contour hatching
  grass: 0.55,       // grass blade brightness (?fggrass=)
  dusk: 0.65,        // extra exposure at dusk and night (x1.65), fading out by day
  base: 0.05,        // anything unclassified (composite uBase)
  amb: 0.15,         // extra dusk and night ambient (daynight ?amb=)
  envFloor: 0.04,    // the HDR sky's light at night (scaled up by day)
  envDusk: 0.11,     // and what twilight adds on top (half the old 0.25, so shade stays shade)
  hemi: 0.9,         // the hemisphere fill at dusk and night, as a share of before
};

// Tunables for the 3D ASCII world.
const mobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;

export const CONFIG = {
  mobile,
  cell: mobile ? 5 : 5.5,               // ASCII cell width in CSS px (height = 1.6x)
  // look v2: bigger glyphs so strokes read as characters, with the knight on a
  // finer grid of his own (CSS px) and a fresnel rim light on him
  look2: { cell: mobile ? 7 : 9, knightCell: mobile ? 4 : 4.5, rim: 2.2,
    glyph: { knight: 0.03, landmark: 0.035 },
    // chase camera: lower and tighter on a longer lens, so the knight fills the frame
    cam: { fov: 30, fovP: 40, dist: 8.2, distP: 10.5, up: 1.55, upP: 2.0, lookY: 1.25, ahead: 1.2 },
    // bloom: the threshold sits just above the brightest bone-white glyphs, so
    // lanterns, sparks, glints and fireflies glow and the ink stays crisp
    bloom: { threshold: 1.1, radius: 0.6, strength: 0.85 } },   // glyph: surface glyph width in metres
  pixelRatio: Math.min(devicePixelRatio || 1, mobile ? 1 : 2),
  quality: mobile
    ? { grass: 45000, blossom: 240, petals: 260, shadow: 1024, terrainSeg: 140 }
    : { grass: 200000, blossom: 800, petals: 560, shadow: 4096, terrainSeg: 300 },
  camera: { fov: 35, chaseFov: 52, offset: [0, 10.4, 12.4] },   // fov/offset: map view
  bloom: { strength: 0.55, radius: 0.5, threshold: 0.78 },
};

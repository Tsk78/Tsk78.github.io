// Tunables for the 3D ASCII world.
const mobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;

export const CONFIG = {
  mobile,
  cell: mobile ? 5 : 5.5,               // ASCII cell width in CSS px (height = 1.6x)
  // look v2: bigger glyphs so strokes read as characters, with the knight on a
  // finer grid of his own (CSS px) and a fresnel rim light on him
  look2: { cell: mobile ? 7 : 9, knightCell: mobile ? 4 : 4.5, rim: 2.2,
    glyph: { knight: 0.03, landmark: 0.035 },
    // chase camera: close and looking down on the knight (dist from the pivot at
    // his chest, pitch in degrees; P = portrait). stop: the wider, lower shot
    // when a card is open (dist as a factor; toward: how far the pivot moves
    // towards the building)
    cam: { fov: 34, fovP: 44, dist: 6.3, distP: 8.0, pitch: 34, pitchP: 40, lookY: 1.0, ahead: 0.5,
      stop: { dist: 1.6, distP: 1.5, pitch: 20, pitchP: 26, lookY: 1.7, toward: 0.3 } },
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

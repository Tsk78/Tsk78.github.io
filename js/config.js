// Tunables for the 3D ASCII world.
const mobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;

export const CONFIG = {
  mobile,
  cell: mobile ? 5 : 5.5,               // ASCII cell width in CSS px (height = 1.6x)
  // look v2: bigger glyphs so strokes read as characters, with the knight on a
  // finer grid of his own (CSS px) and a fresnel rim light on him
  look2: { cell: mobile ? 7 : 9, knightCell: mobile ? 4 : 4.5, rim: 2.2,
    glyph: { knight: 0.03, landmark: 0.035 },
    // chase camera: a low three-quarter view over his shoulder (dist from the
    // pivot at his chest, pitch in degrees; P = portrait). screen: where his
    // chest sits in the frame (0..1 from the top left), off-centre and low so
    // the world fills the top; lead: how far he slides across to leave room
    // ahead when he walks sideways; yawRate: how lazily the camera swings in
    // behind his walk; drift: handheld sway (degrees, Hz). Each stop has its
    // own authored shot (world.js SHOTS), eased in over shotS seconds when he
    // stands at it; a card opening dollies in to dolly x the distance
    // (dollyP: portrait backs off instead: he moves up over the card, and the
    // landmark needs the room).
    cam: { fov: 40, fovP: 50, dist: 10.4, distP: 6.8, pitch: 24, pitchP: 28, lookY: 1.0,
      screen: [0.4, 0.62], screenP: [0.45, 0.63], lead: 0.12, yawRate: 0.8,
      drift: 0.25, driftHz: 0.4, shotR: 3.2, shotS: 1.2, dolly: 0.86, dollyP: 1.2 },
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

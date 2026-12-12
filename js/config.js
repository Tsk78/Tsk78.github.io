// Tunables for the 3D ASCII world.
const mobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;

export const CONFIG = {
  mobile,
  cell: mobile ? 5 : 5.5,               // ASCII cell width in CSS px (height = 1.6x)
  pixelRatio: Math.min(devicePixelRatio || 1, mobile ? 1 : 1.5),
  quality: mobile
    ? { grass: 45000, blossom: 240, petals: 260, shadow: 1024, terrainSeg: 140 }
    : { grass: 120000, blossom: 800, petals: 560, shadow: 2048, terrainSeg: 220 },
  camera: { fov: 35, chaseFov: 52, offset: [0, 10.4, 12.4] },   // fov/offset: map view
  bloom: { strength: 0.55, radius: 0.5, threshold: 0.78 },
};

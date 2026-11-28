// Global configuration. Tweak freely.
export const CONFIG = {
  // Text that fills every shape (like "codeartpack" in the reference art).
  phrase: 'Tsk78Suraj',

  fontFamily: '"IBM Plex Mono", "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace',
  fontSize: 8,          // desktop cell font size (px)
  fontSizeMobile: 7,    // narrow screens
  lineHeight: 1.05,

  levels: 12,           // brightness levels per glyph
  threshold: 0.09,      // pixel value below which a cell is empty

  theme: {
    // 'mono'  -> single colour ramp below (amber)
    // 'color' -> every cell takes the real colour of the scene (press C to toggle)
    mode: 'mono',
    ramp: [
      [0.0, '#3a1d00'],
      [0.3, '#a86400'],
      [0.62, '#ffb000'],
      [1.0, '#fff6d8'],
    ],
    text: '#ffc23d',
  },

  world: { w: 1600, h: 900 },
  knightScale: 1.4,
  speed: 190,           // knight walking speed (world px / s)
};

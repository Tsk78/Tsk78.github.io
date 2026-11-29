import { CONFIG } from './config.js';

// The scene is drawn with ordinary canvas shapes onto a tiny hidden canvas
// (one pixel per text cell). Each pixel's brightness/colour then decides which
// glyph is drawn in that cell on the visible canvas. Only changed cells redraw.

const FIRST = 32, NCH = 95;

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rampColor(stops, t) {
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1], [t1, c1] = stops[i];
      const k = (t - t0) / (t1 - t0);
      const a = hexToRgb(c0), b = hexToRgb(c1);
      return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * k)).join(',')})`;
    }
  }
  return stops[stops.length - 1][1];
}

export class AsciiRenderer {
  constructor(main, glow) {
    this.main = main; this.mctx = main.getContext('2d');
    this.glow = glow; this.gctx = glow.getContext('2d');
    this.raster = document.createElement('canvas');
    this.rctx = this.raster.getContext('2d', { willReadFrequently: true });
    this.bg = document.createElement('canvas');
    this.bctx = this.bg.getContext('2d');
    // Sprite layer (the knight): drawn separately and rendered with its own
    // dense glyph ramp so it reads clearly in front of anything.
    this.layer = document.createElement('canvas');
    this.lctx = this.layer.getContext('2d', { willReadFrequently: true });
    this.spriteRamp = [...' .:-=+*#%@@'].map((c) => c.charCodeAt(0));
    this.phrase = [...CONFIG.phrase].map((c) => c.charCodeAt(0));
    this.bgKey = '';
    this.textRgb = hexToRgb(CONFIG.theme.text);
  }

  resize(vw, vh, dpr) {
    this.vw = vw; this.vh = vh; this.dpr = dpr;
    const fs = vw < 700 ? CONFIG.fontSizeMobile : CONFIG.fontSize;
    this.fs = fs;
    const m = this.mctx;
    m.font = `600 ${fs}px ${CONFIG.fontFamily}`;
    this.cw = Math.max(4, Math.round(m.measureText('M').width));
    this.ch = Math.round(fs * CONFIG.lineHeight);
    this.cols = Math.ceil(vw / this.cw);
    this.rows = Math.ceil(vh / this.ch);
    this.cwD = Math.round(this.cw * dpr);
    this.gap = Math.max(1, Math.round(dpr * 0.6));
    this.chD = Math.round(this.ch * dpr);

    this.main.width = this.cols * this.cwD;
    this.main.height = this.rows * this.chD;
    this.main.style.width = this.cols * this.cw + 'px';
    this.main.style.height = this.rows * this.ch + 'px';
    this.glow.width = Math.ceil(this.cols * this.cw / 4);
    this.glow.height = Math.ceil(this.rows * this.ch / 4);
    this.glowTick = 0;
    this.glow.style.width = this.main.style.width;
    this.glow.style.height = this.main.style.height;

    this.raster.width = this.bg.width = this.layer.width = this.cols;
    this.raster.height = this.bg.height = this.layer.height = this.rows;

    const n = this.cols * this.rows;
    this.prev = new Int32Array(n).fill(-1);
    this.ovCode = new Uint8Array(n);
    this.ovLvl = new Uint8Array(n);
    this.revealAt = new Float32Array(n);
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const dx = x / this.cols - 0.5, dy = y / this.rows - 0.5;
        const d = Math.min(1, Math.hypot(dx, dy) * 1.5);
        this.revealAt[y * this.cols + x] = 0.25 + d * 0.75 + Math.random() * 0.5;
      }
    }
    this.mctx.setTransform(1, 0, 0, 1, 0, 0);
    this.mctx.clearRect(0, 0, this.main.width, this.main.height);
    this.buildAtlas();
    this.bgKey = '';
  }

  buildAtlas() {
    const L = CONFIG.levels;
    const a = document.createElement('canvas');
    a.width = NCH * this.cwD; a.height = L * this.chD;
    const c = a.getContext('2d');
    c.font = `600 ${this.fs * this.dpr}px ${CONFIG.fontFamily}`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let l = 1; l < L; l++) {
      c.fillStyle = rampColor(CONFIG.theme.ramp, l / (L - 1));
      for (let i = 0; i < NCH; i++) {
        c.fillText(String.fromCharCode(FIRST + i), i * this.cwD + this.cwD / 2, l * this.chD + this.chD / 2 + this.dpr * 0.5);
      }
    }
    this.atlas = a;
  }

  invalidate() { this.prev.fill(-1); this.mctx.clearRect(0, 0, this.main.width, this.main.height); }

  worldTf(ctx, cam) {
    ctx.setTransform(cam.s / this.cw, 0, 0, cam.s / this.ch,
      (this.vw / 2 - cam.x * cam.s) / this.cw, (this.vh / 2 - cam.y * cam.s) / this.ch);
  }
  screenTf(ctx) { ctx.setTransform(1 / this.cw, 0, 0, 1 / this.ch, 0, 0); }

  // Helpers for drawing in world units that land exactly on one cell.
  cellInfo(cam) {
    const self = this;
    return {
      cwW: this.cw / cam.s, chW: this.ch / cam.s, s: cam.s,
      dot(ctx, x, y, color) {
        const sx = (x - cam.x) * cam.s + self.vw / 2, sy = (y - cam.y) * cam.s + self.vh / 2;
        const cx = Math.floor(sx / self.cw), cy = Math.floor(sy / self.ch);
        const wx = (cx * self.cw - self.vw / 2) / cam.s + cam.x, wy = (cy * self.ch - self.vh / 2) / cam.s + cam.y;
        ctx.fillStyle = color;
        ctx.fillRect(wx, wy, this.cwW, this.chW);
      },
    };
  }

  worldToCell(cam, x, y) {
    const sx = (x - cam.x) * cam.s + this.vw / 2, sy = (y - cam.y) * cam.s + this.vh / 2;
    return [Math.floor(sx / this.cw), Math.floor(sy / this.ch)];
  }

  begin(cam, drawStatic) {
    const key = `${cam.x.toFixed(2)}|${cam.y.toFixed(2)}|${cam.s.toFixed(4)}|${this.cols}|${this.rows}|${CONFIG.theme.mode}`;
    if (key !== this.bgKey) {
      const b = this.bctx;
      b.setTransform(1, 0, 0, 1, 0, 0);
      b.clearRect(0, 0, this.cols, this.rows);
      this.worldTf(b, cam);
      drawStatic(b, this.cellInfo(cam));
      this.bgKey = key;
    }
    const r = this.rctx;
    r.setTransform(1, 0, 0, 1, 0, 0);
    r.globalAlpha = 1;
    r.fillStyle = '#000';
    r.fillRect(0, 0, this.cols, this.rows);
    r.drawImage(this.bg, 0, 0);
    this.worldTf(r, cam);
    const l = this.lctx;
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.clearRect(0, 0, this.cols, this.rows);
    this.worldTf(l, cam);
    this.ovCode.fill(0);
    return r;
  }

  // Write literal text into the overlay grid. A space blanks the cell.
  text(col, row, str, lvl = CONFIG.levels - 1) {
    if (row < 0 || row >= this.rows) return;
    for (let i = 0; i < str.length; i++) {
      const c = col + i;
      if (c < 0 || c >= this.cols) continue;
      const code = str.charCodeAt(i);
      const idx = row * this.cols + c;
      this.ovCode[idx] = code >= FIRST && code < FIRST + NCH ? code : 63;
      this.ovLvl[idx] = lvl;
    }
  }

  present(revealT = null) {
    const { cols, rows, cwD, chD } = this;
    const data = this.rctx.getImageData(0, 0, cols, rows).data;
    const sdata = this.lctx.getImageData(0, 0, cols, rows).data;
    const SR = this.spriteRamp, SRn = SR.length - 1;
    const L = CONFIG.levels, thr = CONFIG.threshold;
    const mono = CONFIG.theme.mode === 'mono';
    const m = this.mctx, ph = this.phrase, plen = ph.length;
    if (!mono) { m.font = `600 ${this.fs * this.dpr}px ${CONFIG.fontFamily}`; m.textAlign = 'center'; m.textBaseline = 'middle'; }
    const [tr, tg, tb] = this.textRgb;
    this.changed = 0;
    const LUT = this.lut || (this.lut = new Uint8Array(256));
    if (this.lutKey !== thr) {
      for (let c = 0; c < 256; c++) {
        const v = Math.pow(c / 255, 0.8);
        LUT[c] = v < thr ? 0 : 1 + Math.min(L - 2, ((v - thr) / (1 - thr) * (L - 1)) | 0);
      }
      this.lutKey = thr;
    }

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x, o = i * 4;
        let r = data[o], g = data[o + 1], b = data[o + 2];
        let code, lvl;
        const ov = this.ovCode[i];
        const sa = sdata[o + 3];
        let strong = true;
        if (!ov && sa > 110) {
          // sprite cell: its own colour, brightness-ramped dense glyphs
          r = sdata[o]; g = sdata[o + 1]; b = sdata[o + 2];
          lvl = LUT[r > g ? (r > b ? r : b) : (g > b ? g : b)];
          code = SR[Math.max(1, Math.round((lvl / (L - 1)) * SRn))];
          if (lvl && lvl < 3) lvl = 3;
        } else if (ov) {
          code = ov; lvl = ov === 32 ? 0 : this.ovLvl[i];
          if (!mono && lvl) { const k = lvl / (L - 1); r = tr * k; g = tg * k; b = tb * k; }
        } else {
          lvl = LUT[r > g ? (r > b ? r : b) : (g > b ? g : b)];
          code = lvl <= 1 ? 46 : lvl === 2 ? 58 : ph[(x + y * 7) % plen];
          strong = lvl >= 5;
          if (revealT !== null && revealT < this.revealAt[i]) {
            if (revealT > this.revealAt[i] - 0.55 && (lvl > 0 || Math.random() < 0.04)) {
              code = 33 + ((Math.random() * 94) | 0);
              lvl = 1 + ((Math.random() * Math.max(3, lvl)) | 0);
              if (!mono) { r = tr; g = tg; b = tb; }
            } else lvl = 0;
          }
        }
        let key = 0;
        if (mono) { if (lvl) key = (code - 32) * L + lvl; }
        else {
          // colour mosaic: every lit cell gets a tile, bright cells also a glyph
          const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
          if (mx > 10) key = (((lvl && strong ? code : 1) << 15) | ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)) + 1;
        }
        if (key !== this.prev[i]) {
          this.changed++;
          this.prev[i] = key;
          const px = x * cwD, py = y * chD;
          m.clearRect(px, py, cwD, chD);
          if (key) {
            if (mono) m.drawImage(this.atlas, (code - 32) * cwD, lvl * chD, cwD, chD, px, py, cwD, chD);
            else {
              const qr = (r >> 3) << 3, qg = (g >> 3) << 3, qb = (b >> 3) << 3;
              m.fillStyle = `rgb(${(qr * 0.72) | 0},${(qg * 0.72) | 0},${(qb * 0.72) | 0})`;
              m.fillRect(px + this.gap, py + this.gap, cwD - this.gap, chD - this.gap);
              if (lvl && strong) {
                // glyph: same hue, lifted toward full brightness
                // a lighter tint of the tile: reads as texture, like a bead mosaic
                const w = sa > 110 && !ov ? 0.45 : 0.3;
                m.fillStyle = `rgb(${(qr + (255 - qr) * w) | 0},${(qg + (255 - qg) * w) | 0},${(qb + (255 - qb) * w) | 0})`;
                m.fillText(String.fromCharCode(code), px + cwD / 2, py + chD / 2 + this.dpr * 0.5);
              }
            }
          }
        }
      }
    }
    if ((this.glowTick++ & 1) === 0) return;
    const gc = this.gctx;
    gc.clearRect(0, 0, this.glow.width, this.glow.height);
    if ('filter' in gc) gc.filter = 'blur(1.5px)';
    gc.drawImage(this.main, 0, 0, this.glow.width, this.glow.height);
    if ('filter' in gc) gc.filter = 'none';
  }
}

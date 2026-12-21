// node glyph_sheet.js <outdir> [port] [px] [query]: one glyph-look tile per prop
// from web/index.html (served on the port), then a labelled montage.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
(async () => {
  const [out, port = 8795, px = 360, q = ''] = process.argv.slice(2);
  fs.mkdirSync(path.join(out, 'gtiles'), { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +px, height: +px } });
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
  await p.goto(`http://localhost:${port}/index.html?${q}`);
  await p.waitForFunction(() => window.__ready, null, { timeout: 300000 });
  const names = await p.evaluate(() => window.__props);
  const labels = [];
  for (const n of names) {
    const st = await p.evaluate((n) => { window.show(n); return window.__stats; }, n);
    await p.waitForTimeout(700);
    const f = path.join(out, 'gtiles', n + '.png');
    await p.screenshot({ path: f });
    labels.push('-label', `${n}  ${st.tris} tris`, f);
    console.log('tile', n);
  }
  await b.close();
  execFileSync('montage', [...labels, '-tile', '8x', '-geometry', '+4+4', '-background', '#0b0b10', '-fill', '#e9e3d6', '-pointsize', '15', path.join(out, 'contact_glyph.png')]);
  console.log('sheet', path.join(out, 'contact_glyph.png'));
})();

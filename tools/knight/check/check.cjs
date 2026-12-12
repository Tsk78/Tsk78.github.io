// Headless three.js check of assets/knight/knight.glb (and the site with ?model=glb).
//   node tools/knight/check/check.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '../../..');
(async () => {
  const srv = spawn('python3', ['-m', 'http.server', '8765', '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let ok = true;
  try {
    const page = await browser.newPage({ viewport: { width: 480, height: 640 } });
    page.on('console', (m) => { if (m.type() === 'error') { console.log('console error:', m.text()); ok = false; } });
    await page.goto('http://127.0.0.1:8765/tools/knight/check/check.html');
    await page.waitForFunction(() => window.__result, null, { timeout: 60000 });
    const res = await page.evaluate(() => window.__result);
    console.log(JSON.stringify(res, null, 1));
    await page.screenshot({ path: path.join(root, 'tools/knight/check/three_walk.png') });
    if (res.errors.length || res.clips.length !== 10) ok = false;
    for (const [n, c] of Object.entries(res.clipCheck)) if (c.maxBoneDiff_m > 1e-4) { console.log('clip mismatch', n); ok = false; }

    const site = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errs = [];
    site.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    site.on('pageerror', (e) => errs.push(String(e)));
    for (const q of ['?model=glb', '?model=glb&raw']) {
      await site.goto('http://127.0.0.1:8765/index.html' + q);
      await site.waitForTimeout(9000);
      await site.screenshot({ path: path.join(root, 'tools/knight/check/site' + (q.includes('raw') ? '_raw' : '_ascii') + '.png') });
    }
    console.log('site errors:', errs.length ? errs : 'none');
    if (errs.length) ok = false;
  } finally { await browser.close(); srv.kill(); }
  console.log(ok ? 'CHECK PASSED' : 'CHECK FAILED');
  process.exit(ok ? 0 : 1);
})();

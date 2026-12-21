// node shot.js out.png "query" W H
const { chromium } = require('playwright');
(async () => {
  const [out, q, W = 1200, H = 675] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +W, height: +H } });
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
  await p.goto('http://localhost:8794/index.html' + q);
  await p.waitForFunction(() => window.__ready, null, { timeout: 240000 });
  await p.waitForTimeout(1500);
  console.log(out, JSON.stringify(await p.evaluate(() => window.__stats)));
  await p.screenshot({ path: out }); await b.close();
})();

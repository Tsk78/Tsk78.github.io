// node shot.js out.png "query" W H   (serves web/ on PORT, default 8793)
const { chromium } = require('playwright');
(async () => {
  const [out, q, W = 1080, H = 1350] = process.argv.slice(2);
  const port = process.env.PORT || 8793;
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +W, height: +H } });
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
  await p.goto(`http://localhost:${port}/index.html` + q);
  await p.waitForFunction(() => window.__ready, null, { timeout: 400000 });
  await p.waitForTimeout(2500);
  console.log(out, JSON.stringify(await p.evaluate(() => window.__stats)));
  await p.screenshot({ path: out, timeout: 180000 }); await b.close();
})();

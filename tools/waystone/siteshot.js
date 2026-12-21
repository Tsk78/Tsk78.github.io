// Screenshot the real site: serve the repo root on port 8777, then
//   NODE_PATH=$(npm root -g) node siteshot.js out.png "?skip&time=night" 1280 720 [evalExpr]
// Prints console warnings/errors and failed requests.
const { chromium } = require('playwright');
(async () => {
  const [out, q, W = 1280, H = 720, ev] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +W, height: +H } });
  const errs = [];
  p.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ' ' + m.text()); });
  p.on('requestfailed', (r) => errs.push('reqfail ' + r.url()));
  await p.goto('http://localhost:8777/' + q);
  await p.waitForFunction(() => window.__allLoaded, null, { timeout: 400000 });
  await p.waitForTimeout(6000);
  if (ev) console.log(await p.evaluate(ev));
  await p.screenshot({ path: out, timeout: 180000 });
  console.log(out, 'console:', JSON.stringify(errs));
  await b.close();
})();

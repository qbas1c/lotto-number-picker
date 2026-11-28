const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', 'index.html')).href;
const { chromium } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 400, height: 900 } });
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(PAGE);
  for (const max of [58, 55, 49, 45, 42]) {
    await p.click(`label:has(#g${max})`);
    const ui = await p.evaluate(() => ({
      balls: [...document.querySelectorAll('#balls b')].map(e => +e.textContent),
      slip: document.querySelectorAll('#slip li').length,
      on: [...document.querySelectorAll('#slip li.on')].map(e => +e.textContent),
    }));
    const stats = await p.evaluate(max => {
      let bad = 0; const seen = new Set();
      for (let i = 0; i < 20000; i++) {
        const n = drawNumbers(max);
        if (n.length !== 6 || new Set(n).size !== 6 || n.some((v, k) => v < 1 || v > max || (k && v <= n[k-1]))) bad++;
        n.forEach(v => seen.add(v));
      }
      return { bad, covered: seen.size, lo: Math.min(...seen), hi: Math.max(...seen) };
    }, max);
    await p.click('#generate');
    assert.strictEqual(ui.slip, max);
    assert.deepStrictEqual(ui.balls, ui.on);
    assert.deepStrictEqual(stats, { bad: 0, covered: max, lo: 1, hi: max });
    console.log('ok 6/' + max);
  }
  assert.strictEqual(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepStrictEqual(errors, []);
  console.log('generator tests passed');
  await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });

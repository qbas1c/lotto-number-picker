const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', 'index.html')).href;
const { chromium, devices } = require('playwright');
const assert = require('assert');
const row = (g, date, jackpot, winners) => ({ game: g, date, time: '21:00', numbers: [], jackpot, winners });
const FEED = {
  58: { draws: [row('6-58', '2026-12-20', 769130997.43, 0), row('6-58', '2026-12-18', 750630078.9, 0)] },
  55: { draws: [row('6-55', '2026-12-21', 59962516.79, 0)] },
  49: { draws: [row('6-49', '2026-12-17', 25164381.93, 0), row('6-49', '2026-12-20', 25267539.32, 0)] }, // unsorted
  45: { draws: [row('6-45', '2026-12-21', 44216540.77, 0)] },
  42: { draws: [row('6-42', '2026-12-19', 55060963.68, 1)] },
};
(async () => {
  const b = await chromium.launch(); const errors = [];
  const open = async (route, dev = {}) => {
    const ctx = await b.newContext({ ...dev, reducedMotion: 'reduce' });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
    await p.addInitScript(() => { window.firebaseConfig = null; });
    await p.route('https://raw.githubusercontent.com/**', route);
    await p.clock.install({ time: new Date('2026-12-22T10:00:00+08:00') });
    await p.goto(PAGE); await p.clock.runFor(200); return p;
  };
  const ok = r => { const m = r.request().url().match(/6-(\d+)\.json/); return r.fulfill({ json: FEED[m[1]] }); };

  // 1. all five games, newest draw chosen, winners handled
  let p = await open(ok);
  assert.strictEqual(await p.locator('#prizes li:not(.pending)').count(), 5);
  const txt = await p.locator('#prizes').innerText();
  assert(txt.includes('\u20B1769,130,997'), txt);
  assert(txt.includes('\u20B125,267,539'), 'picks newest row even if unsorted');
  assert(!txt.includes('25,164,382'));
  assert(/6\/42[\s\S]*Won on Dec 19, 2026, so the jackpot has reset/.test(txt), txt);
  assert(/Jackpot at the Dec 20, 2026 draw\. No winner/.test(txt));
  assert(/Verify with PCSO/.test(await p.locator('#prizeNote').innerText()));
  // selected game (Tue = 6/58, 6/49, 6/42) shows in the draw card and is highlighted
  assert.strictEqual(await p.locator('#prizes li[aria-current]').count(), 1);
  assert((await p.locator('#heroAmt').innerText()).includes('\u20B1769,130,997'));
  await p.click('label:has(#g42)');
  assert.strictEqual(await p.locator('#heroAmt').innerText(), 'Jackpot reset');
  assert((await p.locator('#heroNote').innerText()).includes('Won on Dec 19, 2026'));
  assert((await p.locator('#prizes li[aria-current] b').innerText()) === '6/42');

  // 2. network failure: no crash, clear message, card line hidden
  p = await open(r => r.abort());
  assert.strictEqual(await p.locator('#prizes li:not(.pending)').count(), 0);
  assert(/could not be loaded/.test(await p.locator('#prizeNote').innerText()));
  assert(await p.locator('#heroAmt').isHidden());
  assert(await p.locator('#generate').isEnabled());

  // 3. junk data is ignored, markup is never injected
  p = await open(r => r.fulfill({ json: { draws: [{ date: '<img src=x onerror=alert(1)>', jackpot: 5 }, { date: '2026-12-20', jackpot: 'abc' }, { date: '2026-12-20', jackpot: -4 }, null] } }));
  assert.strictEqual(await p.locator('#prizes li:not(.pending)').count(), 0);
  p = await open(r => r.fulfill({ status: 500, body: 'oops' }));
  assert.strictEqual(await p.locator('#prizes li:not(.pending)').count(), 0);

  // 4. one game failing still shows the others
  p = await open(r => /6-58/.test(r.request().url()) ? r.abort() : ok(r));
  assert.strictEqual(await p.locator('#prizes li:not(.pending)').count(), 4);

  // 5. mobile: no horizontal overflow, even with a 10-digit prize
  for (const d of [{ viewport: { width: 320, height: 568 }, isMobile: true }, devices['Pixel 7']]) {
    p = await open(r => r.fulfill({ json: { draws: [row('x', '2026-12-20', 1234567890.12, 0)] } }), d);
    assert.strictEqual(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
  }
  // 6. refresh after 30 minutes picks up a new amount
  let n = 0;
  p = await open(r => { n++; const m = r.request().url().match(/6-(\d+)/)[1]; return r.fulfill({ json: { draws: [row('x', '2026-12-20', n > 5 ? 800000000 : 769130997, 0)] } }); });
  await p.clock.runFor(31 * 60 * 1000);
  assert((await p.locator('#prizes').innerText()).includes('\u20B1800,000,000'));

  assert.deepStrictEqual(errors, []);
  await b.close(); console.log('prizes: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });

const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', 'index.html')).href;
const { chromium, devices } = require('playwright');
const assert = require('assert');
const KEY = 'lotto-picker-results';
(async () => {
  const b = await chromium.launch(); const errors = [];
  const context = async () => { const c = await b.newContext({ ...devices['Pixel 7'] }); await c.addInitScript(() => { window.firebaseConfig = null; }); return c; };
  const open = async ctx => {
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
    await p.clock.install({ time: new Date('2026-11-28T12:20:00+08:00') });
    await p.goto(PAGE + '#results'); await p.clock.runFor(100); return p;
  };
  const stored = p => p.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
  const add = async (p, id, digits) => { await p.tap(`[data-add="${id}"]`); await p.keyboard.type(digits); await p.tap('#save'); };

  let ctx = await context(), p = await open(ctx);
  assert(await p.isVisible('#entry'));
  assert((await p.innerText('#sourceNote')).includes('only in this browser'));
  const ids = ['2026-11-26-42', '2026-11-26-49', '2026-11-27-45', '2026-11-27-58'];
  assert.deepStrictEqual((await p.$$eval('[data-add]', n => n.map(e => e.dataset.add))).sort(), ids);
  for (const id of ids) await add(p, id, '010203040506');
  assert.deepStrictEqual(Object.keys(await stored(p)).sort(), ids);
  console.log('ok add past results');

  await p.reload(); await p.clock.runFor(100);
  assert.strictEqual(await p.locator('#history .balls').count(), 4);
  assert.strictEqual(await p.locator('[data-add]').count(), 0);
  console.log('ok kept after reload');

  // Replace needs a second press; remove needs a second press
  await p.fill('#date', '2026-11-26'); await p.selectOption('#game', '49');
  await p.locator('.num').first().focus(); await p.keyboard.type('070809101112'); await p.tap('#save');
  assert.strictEqual((await stored(p))['2026-11-26-49'].numbers[0], 1);
  await p.tap('#save'); assert.strictEqual((await stored(p))['2026-11-26-49'].numbers[0], 7);
  const other = await open(ctx);
  await p.tap('[data-remove="2026-11-26-49"]'); await p.tap('[data-remove="2026-11-26-49"]');
  assert.strictEqual(Object.keys(await stored(p)).length, 3);
  await other.waitForSelector('[data-add="2026-11-26-49"]');
  await add(other, '2026-11-26-49', '131415161718');
  await p.waitForSelector('[data-remove="2026-11-26-49"]');
  console.log('ok replace, remove, two tabs stay in step');
  await ctx.close();

  // Unreadable or tampered data does not break the page
  for (const bad of ['{not json', '[1,2]', 'null', '{"2026-11-26-49":null,"2026-11-26-42":{"date":"2026-11-26","game":42,"numbers":["<img>",2,3,4,5,6]}}']) {
    ctx = await context(); await ctx.addInitScript(([k, v]) => { if (!sessionStorage.seeded) { localStorage.setItem(k, v); sessionStorage.seeded = 1; } }, [KEY, bad]);
    p = await open(ctx);
    assert.strictEqual(await p.locator('[data-add]').count(), 4, bad);
    await add(p, '2026-11-27-58', '010203040506'); await p.waitForSelector('[data-remove="2026-11-27-58"]');
    await ctx.close();
  }
  console.log('ok bad stored data');

  ctx = await context(); await ctx.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('blocked'); }; });
  p = await open(ctx);
  assert((await p.innerText('#storeMsg')).includes('blocking storage')); assert(!(await p.isVisible('#entry')));
  await p.tap('#tab-generate'); await p.waitForSelector('#balls li'); await ctx.close();
  console.log('ok blocked storage');

  // Storage fills up after the page has loaded
  ctx = await context(); p = await open(ctx);
  await p.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; });
  await add(p, '2026-11-27-58', '010203040506');
  assert((await p.innerText('#formMsg')).includes('blocked or full'));
  assert.strictEqual(await p.locator('[data-remove]').count(), 0); await ctx.close();
  console.log('ok full storage');

  // On claude.ai without a database, browser storage is not used
  ctx = await context(); await ctx.addInitScript(() => { window.claude = { use: async () => null }; });
  p = await open(ctx);
  assert((await p.innerText('#storeMsg')).includes('claude.ai')); assert(!(await p.isVisible('#entry')));
  assert.deepStrictEqual(errors, []);
  console.log('browser storage tests passed');
  await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });

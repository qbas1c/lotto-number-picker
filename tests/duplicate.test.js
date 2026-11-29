const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', 'index.html')).href;
const { chromium, devices } = require('playwright');
const assert = require('assert');
(async () => {
  const b = await chromium.launch(); const errors = [];
  const ctx = await b.newContext({ ...devices['Pixel 7'] }); const p = await ctx.newPage();
  await p.addInitScript(() => { window.firebaseConfig = null; });
  p.on('pageerror', e => errors.push(e.message));
  await p.clock.install({ time: new Date('2026-11-28T22:00:00+08:00') });
  await p.goto(PAGE + '#results'); await p.clock.runFor(100);
  await p.tap('[data-add="2026-11-28-55"]');
  const box = i => p.locator('.num').nth(i);
  const vals = () => p.$$eval('.num', n => n.map(e => e.value));
  const msg = () => p.innerText('#formMsg');
  const focused = () => p.evaluate(() => [...document.querySelectorAll('.num')].indexOf(document.activeElement));
  const reset = async () => { await p.$$eval('.num', n => n.forEach(e => e.value = '')); await box(0).focus(); };
  const stored = () => p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('lotto-picker-results') || '{}')).length);
  const paste = t => box(0).evaluate((e, t) => { const dt = new DataTransfer(); dt.setData('text', t); e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, t);

  // The reported example, typed
  await reset(); await p.keyboard.type('0102235501');
  assert.deepStrictEqual(await vals(), ['01','02','23','55','','']);
  assert((await msg()).includes('01 is already in box 1')); assert.strictEqual(await focused(), 4);
  await p.keyboard.type('0926'); await p.tap('#save');
  assert((await msg()).includes('Saved 6/55')); assert.strictEqual(await stored(), 1);
  console.log('ok typed example');

  // The reported example, pasted
  await p.tap('#tab-results'); await p.fill('#date', '2026-11-28'); await p.selectOption('#game', '55'); await reset();
  await paste('01-02-23-55-01-26');
  assert.deepStrictEqual(await vals(), ['','','','','','']); assert((await msg()).includes('Not pasted. 01 repeated'));
  await paste('01-01-23-23-02-26'); assert((await msg()).includes('01, 23 repeated'));
  console.log('ok pasted example');

  // Repeat in every pair of positions
  for (let a = 0; a < 6; a++) for (let c = 0; c < 6; c++) {
    if (a === c) continue;
    await reset(); await box(a).fill('17'); await box(c).focus(); await p.keyboard.type('17');
    assert.strictEqual((await vals())[c], '', `${a}->${c}`); assert((await msg()).includes(`box ${a + 1}`));
  }
  console.log('ok all 30 position pairs');

  // 01 followed by 10-19 is not a repeat
  await reset(); await p.keyboard.type('011011121314');
  assert.deepStrictEqual(await vals(), ['01','10','11','12','13','14']);
  // Single digits: caught on moving to another box
  await reset(); await p.keyboard.type('05'); await p.keyboard.type('5'); await p.keyboard.press('Enter');
  assert.strictEqual((await vals())[1], ''); assert((await msg()).includes('05 is already in box 1'));
  // Single digit left in the last box is caught on Save
  await reset(); await p.keyboard.type('0102030409'); await p.keyboard.type('1'); await p.tap('#save');
  assert((await msg()).includes('01 repeated'), await msg()); assert.strictEqual(await stored(), 1);
  assert.deepStrictEqual(errors, []);
  console.log('duplicate tests passed'); await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });

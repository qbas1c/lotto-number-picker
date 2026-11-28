const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', 'index.html')).href;
const { chromium, devices } = require('playwright');
const assert = require('assert');
const mock = () => {
  const docs = new Map(), subs = []; window.__docs = docs;
  const emit = () => subs.forEach(f => f({ docs: [...docs].map(([id, d]) => ({ id, data: () => d })), metadata: { fromCache: false } }));
  const col = { orderBy: () => col, limit: () => col, onSnapshot: f => { subs.push(f); setTimeout(emit, 0); },
    doc: id => ({ set: async d => { docs.set(id, d); emit(); }, delete: async () => { docs.delete(id); emit(); } }) };
  window.claude = { use: async n => n === 'db' ? { collection: () => col } : { canEdit: async () => true } };
};
(async () => {
  const b = await chromium.launch(); const errors = [];
  const ctx = await b.newContext({ ...devices['Pixel 7'] });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.clock.install({ time: new Date('2026-12-02T22:00:00+08:00') });
  await p.addInitScript(mock);
  await p.goto(PAGE + '#results'); await p.clock.runFor(100);
  const vals = () => p.$$eval('.num', n => n.map(e => e.value));
  const reset = () => p.$$eval('.num', n => n.forEach(e => e.value = ''));
  const box = i => p.locator('.num').nth(i);
  const msg = () => p.innerText('#formMsg');
  const setDate = d => p.fill('#date', d);
  const paste = t => box(0).evaluate((e, t) => { const dt = new DataTransfer(); dt.setData('text', t); e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, t);
  // One date on which each game draws
  for (const [max, date] of [[58,'2026-11-27'],[55,'2026-11-28'],[49,'2026-11-29'],[45,'2026-11-30'],[42,'2026-12-01']]) {
    await setDate(date); await p.selectOption('#game', String(max)); await reset();
    assert((await p.innerText('#hint')).includes(`01 to ${max}`));
    // Every two-digit value, typed key by key
    for (let n = 0; n <= 99; n++) {
      await reset(); await box(0).focus(); await p.keyboard.type(String(n).padStart(2, '0'));
      const v = await vals(), ok = n >= 1 && n <= max;
      assert.strictEqual(v[0], ok ? String(n).padStart(2, '0') : '', `${max}: ${n}`);
      if (!ok) { assert((await msg()).includes('not allowed'), `${max}: message ${n}`);
        assert(await box(0).evaluate(e => e === document.activeElement), 'stays on box'); }
    }
    await reset(); await paste(`1 2 3 4 5 ${max + 1}`);
    assert.deepStrictEqual(await vals(), ['','','','','','']); assert((await msg()).includes('Not pasted'));
    await paste(`1 2 3 4 5 ${max}`); assert.strictEqual((await vals())[5], String(max));
    console.log('ok 6/' + max);
  }
  // Switching to a smaller game removes numbers it does not have
  await setDate('2026-12-01'); await p.selectOption('#game', '58'); await reset();
  await paste('1 2 43 49 50 58'); await p.selectOption('#game', '49');
  assert.deepStrictEqual(await vals(), ['01','02','43','49','','']); assert((await msg()).includes('Removed 50, 58'));
  await p.selectOption('#game', '42'); assert.deepStrictEqual(await vals(), ['01','02','','','','']);
  // Changing the date (and so the game list) applies the new limit too
  await setDate('2026-11-27'); await p.selectOption('#game', '58'); await reset(); await paste('1 2 3 4 5 58');
  await setDate('2026-11-30'); assert.strictEqual((await vals())[5], ''); assert((await msg()).includes('Removed 58'));
  assert.strictEqual(await p.evaluate(() => __docs.size), 0);
  console.log('switching ok; errors', errors); await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });

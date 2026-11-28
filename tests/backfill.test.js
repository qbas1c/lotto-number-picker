const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', 'index.html')).href;
const { chromium, devices } = require('playwright');
const assert = require('assert');
const mock = ({ canEdit, seed }) => {
  const docs = new Map(seed), subs = []; window.__docs = docs;
  const emit = () => subs.forEach(f => f({ docs: [...docs].map(([id, d]) => ({ id, data: () => d })), metadata: { fromCache: false } }));
  const col = { orderBy: () => col, limit: () => col, onSnapshot: f => { subs.push(f); setTimeout(emit, 0); },
    doc: id => ({ set: async d => { docs.set(id, d); emit(); }, delete: async () => { docs.delete(id); emit(); } }) };
  window.claude = { use: async n => n === 'db' ? { collection: () => col } : { canEdit: async () => canEdit } };
};
const seed = [['2026-11-26-49', { date: '2026-11-26', game: 49, numbers: [1,2,3,4,5,6] }]];
(async () => {
  const b = await chromium.launch(); const errors = [];
  const open = async (device, canEdit = true) => {
    const ctx = await b.newContext({ ...device, reducedMotion: 'reduce' }); const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.clock.install({ time: new Date('2026-12-03T12:00:00+08:00') });
    await p.addInitScript(mock, { canEdit, seed });
    await p.goto(PAGE + '#results'); await p.clock.runFor(100);
    return p;
  };
  const addIds = p => p.$$eval('[data-add]', n => n.map(e => e.dataset.add).sort());
  for (const [name, d] of [['320px', { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true }], ['Pixel 7', devices['Pixel 7']]]) {
    const p = await open(d);
    // Every finished draw from Nov 26 to Dec 2 except the saved one; none for today's unfinished draw
    const want = [];
    for (let day = Date.UTC(2026, 10, 26); day <= Date.UTC(2026, 11, 2); day += 86400000) {
      const dt = new Date(day), games = [[58,49],[55,45],[58,49,42],[55,45],[49,42],[58,45],[55,42]][dt.getUTCDay()];
      for (const g of games) want.push(`${dt.toISOString().slice(0,10)}-${g}`);
    }
    const expected = want.filter(id => id !== '2026-11-26-49').sort();
    assert.deepStrictEqual(await addIds(p), expected);
    // Backfill every missing draw through its button
    for (const id of expected) {
      await p.tap(`[data-add="${id}"]`);
      assert.strictEqual(await p.inputValue('#date'), id.slice(0, 10));
      assert.strictEqual(await p.inputValue('#game'), id.slice(11));
      assert(await p.evaluate(() => document.activeElement === document.querySelector('.num')), 'first box focused');
      assert(await p.locator('#save').isVisible());
      await p.keyboard.type('070809101112'); await p.tap('#save');
      await p.waitForFunction(i => __docs.has(i), id);
    }
    assert.deepStrictEqual(await addIds(p), []);
    assert.strictEqual(await p.evaluate(() => __docs.size), want.length);
    // Date picker route still reaches the first date
    await p.fill('#date', '2026-11-26'); assert.strictEqual(await p.locator('#game option').count(), 2);
    assert.strictEqual(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    console.log('ok', name, expected.length, 'past draws added');
  }
  let p = await open(devices['Pixel 7']);
  // Typed numbers do not carry over to a different draw
  await p.tap('[data-add="2026-11-27-58"]'); await p.keyboard.type('0102');
  await p.tap('[data-add="2026-11-27-45"]');
  assert.deepStrictEqual(await p.$$eval('.num', n => n.map(e => e.value).join('')), '');
  p = await open(devices['Pixel 7'], false);
  assert.deepStrictEqual(await addIds(p), []); assert(!(await p.isVisible('#entry')));
  console.log('view-only ok; errors', errors); await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });

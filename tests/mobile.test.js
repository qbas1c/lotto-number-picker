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
const small = { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const PROFILES = { 'small 320': small, 'Galaxy S9+': devices['Galaxy S9+'], 'Pixel 7': devices['Pixel 7'], 'iPhone SE size': devices['iPhone SE'],
  'iPhone 14 size': devices['iPhone 14'], 'iPhone 14 Pro Max size': devices['iPhone 14 Pro Max'], 'landscape': devices['iPhone 14 landscape'] };
(async () => {
  const b = await chromium.launch(); const errors = [];
  for (const [name, d] of Object.entries(PROFILES)) {
    const ctx = await b.newContext({ ...d, reducedMotion: 'reduce' });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
    await p.clock.install({ time: new Date('2026-11-26T22:00:00+08:00') });
    await p.addInitScript(mock);
    await p.goto(PAGE); await p.clock.runFor(100);
    const audit = () => p.evaluate(() => {
      const shown = [...document.querySelectorAll('a,button,input,select,.toggle span')].filter(e => e.getClientRects().length && !e.matches('input[type=radio]'));
      return { overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        tooSmall: shown.filter(e => e.getBoundingClientRect().height < 43.5).map(e => e.id || e.textContent),
        outside: shown.filter(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > document.documentElement.clientWidth + .5; }).length,
        zoomRisk: [...document.querySelectorAll('input:not([type=radio]),select')].filter(e => parseFloat(getComputedStyle(e).fontSize) < 16).length };
    });
    const clean = { overflow: false, tooSmall: [], outside: 0, zoomRisk: 0 };
    await p.tap('label:has(#g42)'); await p.tap('#generate');
    assert.deepStrictEqual(await audit(), clean, name + ' generate');
    await p.tap('#tab-results'); await p.waitForSelector('.num'); await p.locator('.num').first().waitFor();
    await p.locator('.num').first().tap();
    await p.keyboard.type('050912182331');                       // auto-advance
    assert.deepStrictEqual(await p.$$eval('.num', n => n.map(e => e.value)), ['05','09','12','18','23','31'], name);
    await p.tap('#save'); await p.waitForSelector('#current .balls');
    assert.deepStrictEqual(await p.evaluate(() => __docs.get('2026-11-26-49').numbers), [5,9,12,18,23,31]);
    assert.deepStrictEqual(await audit(), clean, name + ' results');
    if (name === 'small 320') {
      const vals = () => p.$$eval('.num', n => n.map(e => e.value));
      const paste = t => p.locator('.num').first().evaluate((e, t) => { const dt = new DataTransfer(); dt.setData('text', t); e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, t);
      await paste('1-2-3-4-5-6'); assert.deepStrictEqual(await vals(), ['01','02','03','04','05','06']);
      for (const bad of ['1 2 3 4 5 6 7', '1 2 3 4 5 x', '1.5 2 3 4 5 6']) { await paste(bad); assert((await p.innerText('#formMsg')).includes('Not pasted'), bad); }
      await p.$$eval('.num', n => n.forEach(e => e.value = ''));
      await p.locator('.num').first().tap(); await p.keyboard.type('07a'); await p.keyboard.press('Backspace');
      assert.strictEqual(await p.evaluate(() => [...document.querySelectorAll('.num')].indexOf(document.activeElement)), 0, 'backspace steps back');
      await p.keyboard.type('08'); await p.keyboard.type('4'); await p.keyboard.press('Enter');
      assert.deepStrictEqual(await vals(), ['08','4','','','','']);
      assert.strictEqual(await p.evaluate(() => [...document.querySelectorAll('.num')].indexOf(document.activeElement)), 2, 'enter moves on');
    }
    console.log('ok', name, d.viewport.width + 'x' + d.viewport.height);
    await ctx.close();
  }
  console.log('errors', errors); await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });

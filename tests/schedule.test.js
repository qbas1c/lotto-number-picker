const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', 'index.html')).href;
const { chromium } = require('playwright');
const assert = require('assert');
const EXPECT = { Mon:[55,45], Tue:[58,49,42], Wed:[55,45], Thu:[49,42], Fri:[58,45], Sat:[55,42], Sun:[58,49] };
const ORDER = Object.keys(EXPECT); // Nov 23 2026 is a Monday
(async () => {
  const b = await chromium.launch();
  const errors = []; let n = 0;
  const state = p => p.evaluate(() => ({
    sel: +document.querySelector('input[name=game]:checked').value,
    tagged: [...document.querySelectorAll('.toggle label')].filter(l => l.querySelector('em').textContent).map(l => +l.querySelector('input').value),
    sync: document.querySelector('#sync').textContent, next: document.querySelector('#next').textContent }));
  // Run in several device timezones: results must follow Manila time
  for (const tz of ['Asia/Manila', 'America/Los_Angeles', 'Pacific/Auckland']) {
    for (let i = 0; i < 7; i++) {
      for (const [time, shift] of [['00:00:00',0],['20:59:59',0],['21:00:00',1],['23:59:59',1]]) {
        const ctx = await b.newContext({ timezoneId: tz });
        const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
        await p.clock.install({ time: new Date(`2026-11-${23+i}T${time}+08:00`) });
        await p.clock.pauseAt(new Date(`2026-11-${23+i}T${time}+08:00`).getTime() + 1).catch(()=>{});
        await p.goto(PAGE, { waitUntil: 'domcontentloaded' });
        const want = EXPECT[ORDER[(i+shift)%7]], s = await state(p);
        assert.deepStrictEqual(s.tagged, want, `${tz} ${ORDER[i]} ${time} ${JSON.stringify(s)}`);
        assert.strictEqual(s.sel, want[0]);
        assert(s.next.includes(shift ? 'tomorrow' : 'today'), s.next);
        n++; await ctx.close();
      }
    }
  }
  // Live rollover with the page left open
  const p = await b.newPage({ viewport: { width: 400, height: 900 }, reducedMotion: 'reduce' });
  p.on('pageerror', e => errors.push(e.message));
  await p.clock.install({ time: new Date('2026-11-26T20:59:00+08:00') });
  await p.goto(PAGE);
  await p.click('label:has(#g42)'); await p.clock.runFor(20000);
  assert.strictEqual((await state(p)).sel, 42, 'manual choice kept');
  await p.clock.runFor(70000);
  const after = await state(p); assert.strictEqual(after.sel, 58); console.log('rollover', after);
  await p.click('label:has(#g55)'); console.log((await state(p)).next);
  await p.clock.setSystemTime(new Date('2026-11-26T10:32:00+08:00')); await p.reload();
  console.log('passed', n, 'clock cases; errors', errors, 'overflow', await p.evaluate(() => document.documentElement.scrollWidth > innerWidth));
  await b.close();
  assert.deepStrictEqual(errors, []);
})().catch(e => { console.error(e.message); process.exit(1); });

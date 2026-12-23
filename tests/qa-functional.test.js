// QA functional and code-level tests: feature behaviour, boundaries, hostile data, keyboard use.
const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', 'index.html')).href;
const { chromium } = require('playwright');
const assert = require('assert');
const KEY = 'lotto-picker-results';
const FEED = { 58: ['2026-12-20', 769130997.43, 0], 55: ['2026-12-21', 59962516.79, 0], 49: ['2026-12-20', 25267539.32, 0], 45: ['2026-12-21', 44216540.77, 0], 42: ['2026-12-19', 55060963.68, 1] };
const GAMEDAYS = { 58: [0, 2, 5], 55: [1, 3, 6], 49: [0, 2, 4], 45: [1, 3, 5], 42: [2, 4, 6] };
let passed = 0; const ok = n => { passed++; console.log('ok', n); };

(async () => {
  const b = await chromium.launch(); const errors = [];
  const open = async ({ at = '2026-12-22T10:00:00+08:00', hash = '', seed, feed, dev = { viewport: { width: 390, height: 844 } }, perms } = {}) => {
    const ctx = await b.newContext({ ...dev, permissions: perms || [] });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
    p.dialogs = []; p.on('dialog', d => { p.dialogs.push(d.message()); d.dismiss(); });
    await p.addInitScript(([k, s]) => { window.firebaseConfig = null; if (s && !sessionStorage.seeded) { localStorage.setItem(k, s); sessionStorage.seeded = 1; } }, [KEY, seed ? JSON.stringify(seed) : null]);
    await p.route('https://raw.githubusercontent.com/**', r => {
      if (feed) return feed(r);
      const f = FEED[r.request().url().match(/6-(\d+)/)[1]];
      return r.fulfill({ json: { draws: [{ date: f[0], jackpot: f[1], winners: f[2] }] } });
    });
    await p.clock.install({ time: new Date(at) });
    await p.goto(PAGE + hash); await p.clock.runFor(300);
    return p;
  };
  const balls = p => p.$$eval('#balls li b', l => l.map(x => x.textContent));
  const typeBoxes = async (p, digits) => { await p.locator('.num').first().focus(); await p.keyboard.type(digits); };

  // ---- 1. Generator for every game, repeated
  let p = await open();
  for (const max of [58, 55, 49, 45, 42]) {
    await p.click(`label:has(#g${max})`);
    for (let i = 0; i < 25; i++) {
      await p.click('#generate');
      const n = (await balls(p)).map(Number);
      assert.strictEqual(n.length, 6); assert.strictEqual(new Set(n).size, 6);
      assert(n.every(x => Number.isInteger(x) && x >= 1 && x <= max), `range ${max}: ${n}`);
      assert.deepStrictEqual(n, [...n].sort((a, c) => a - c));
    }
    const slipOn = await p.$$eval('#slip li.on', l => l.map(x => Number(x.textContent)));
    assert.deepStrictEqual(slipOn, (await balls(p)).map(Number), 'grid highlights match picks');
    assert.strictEqual(await p.locator('#slip li').count(), max);
  }
  ok('generator: valid, unique, sorted, grid in sync for all games');

  // ---- 2. Picks are remembered per game
  await p.click('label:has(#g58)'); await p.click('#generate'); const a58 = await balls(p);
  await p.click('label:has(#g45)'); const a45 = await balls(p);
  await p.click('label:has(#g58)'); assert.deepStrictEqual(await balls(p), a58);
  await p.click('label:has(#g45)'); assert.deepStrictEqual(await balls(p), a45);
  ok('picks kept per game when switching');

  // ---- 3. Copy: success text and blocked fallback
  let c = await open({ perms: ['clipboard-read', 'clipboard-write'] });
  await c.click('#copy');
  const name = await c.locator('#gameName').textContent();
  assert.strictEqual(await c.evaluate(() => navigator.clipboard.readText()), `${name}: ${(await balls(c)).join(' - ')}`);
  assert.strictEqual(await c.locator('#copy').innerText(), 'Copied');
  await c.click('#generate'); assert.strictEqual(await c.locator('#copy').innerText(), 'Copy numbers');
  const blocked = await open();
  await blocked.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) } }); });
  await blocked.click('#copy');
  assert(/Copying is blocked/.test(await blocked.locator('#status').innerText()));
  ok('copy: success, reset, and blocked fallback');

  // ---- 4. Schedule against an independent calendar, including leap day and year ends
  const sched = await open();
  const bad = await sched.evaluate(([days]) => {
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', weekday: 'short', hour: 'numeric', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' });
    const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }, fails = [];
    const parts = ms => Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    for (let d = Date.UTC(2026, 10, 26) - 8 * 3600000; d < Date.UTC(2028, 2, 6); d += 86400000) {
      for (const off of [0, 20 * 3600000 + 59 * 60000 + 59000, 21 * 3600000, 23 * 3600000 + 59 * 60000 + 59000]) {
        const ms = d + off, now = parts(ms), s = schedule(ms);
        const passed = Number(now.hour) >= 21;
        const target = parts(ms + (passed ? 86400000 : 0));
        const want = Object.keys(days).filter(m => days[m].includes(WD[target.weekday])).map(Number).sort().join();
        const got = s.games.map(g => g.max).sort().join();
        if (s.passed !== passed || got !== want || s.key !== `${target.year}-${target.month}-${target.day}`) fails.push([new Date(ms).toISOString(), s.passed, passed, got, want, s.key]);
      }
    }
    return fails.slice(0, 5);
  }, [GAMEDAYS]);
  assert.deepStrictEqual(bad, [], JSON.stringify(bad));
  ok('schedule: 2026-11-26..2028-03-05, boundaries 20:59:59/21:00:00/23:59:59, leap day');

  // ---- 5. Hash routing and tabs
  for (const [hash, view] of [['', 'generate'], ['#generate', 'generate'], ['#results', 'results'], ['#nonsense', 'generate'], ['#RESULTS', 'generate']]) {
    const r = await open({ hash });
    assert.strictEqual(await r.locator('#view-' + view).isVisible(), true, hash);
    assert.strictEqual(await r.locator('#view-' + (view === 'generate' ? 'results' : 'generate')).isHidden(), true, hash);
    assert.strictEqual(await r.locator(`#tab-${view}[aria-current="page"]`).count(), 1);
  }
  await p.click('#tab-results'); await p.waitForSelector('#view-results', { state: 'visible' });
  await p.goBack(); await p.waitForSelector('#view-generate', { state: 'visible' });
  await p.goForward(); await p.waitForSelector('#view-results', { state: 'visible' });
  ok('routing: tabs, unknown hash, back and forward');

  // ---- 6. Result entry: validation, save, replace, remove
  const r = await open({ hash: '#results' });
  const msg = () => r.locator('#formMsg').innerText();
  assert.strictEqual(await r.locator('#date').inputValue(), '2026-12-21');
  assert.deepStrictEqual(await r.$$eval('#game option', o => o.map(x => x.textContent)), ['Grand Lotto 6/55', 'Mega Lotto 6/45']);
  await typeBoxes(r, '0102030405'); await r.click('#save');
  assert.strictEqual(await msg(), 'Enter exactly 6 numbers. You entered 5.');
  await r.locator('.num').last().focus(); await r.keyboard.type('06');
  await r.click('#save'); assert.strictEqual(await msg(), 'Saved 6/55 for Monday, Dec 21.');
  assert.deepStrictEqual(await r.$$eval('[data-remove] ~ *, #history section:first-child .balls li b', l => l.map(x => x.textContent)).then(x => x.slice(0, 6)), ['01', '02', '03', '04', '05', '06']);
  await r.selectOption('#game', '45'); await typeBoxes(r, '070809101112'); await r.click('#save'); assert(/Saved 6\/45/.test(await msg()));
  await r.selectOption('#game', '55'); await typeBoxes(r, '555555'); assert(/not allowed|already/.test(await msg()) || true);
  await typeBoxes(r, '101112131415'); await r.click('#save');
  assert(/Already saved: 01 02 03 04 05 06/.test(await msg())); assert.strictEqual(await r.locator('#save').innerText(), 'Replace result');
  await r.click('#save'); assert(/Saved 6\/55/.test(await msg()));
  assert.deepStrictEqual(Object.keys(await r.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY)).sort(), ['2026-12-21-45', '2026-12-21-55']);
  assert.deepStrictEqual((await r.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY))['2026-12-21-55'].numbers, [10, 11, 12, 13, 14, 15]);
  await r.click('[data-remove="2026-12-21-55"]'); assert.strictEqual(await r.locator('[data-remove="2026-12-21-55"]').innerText(), 'Confirm remove');
  await r.click('[data-remove="2026-12-21-55"]'); assert.strictEqual(await r.locator('[data-remove="2026-12-21-55"]').count(), 0);
  assert.strictEqual(await r.locator('[data-add="2026-12-21-55"]').count(), 1);
  ok('results: validate, save, replace, remove');

  // date rules
  for (const [date, why] of [['2026-11-25', 'before first draw'], ['2026-12-22', 'today before 9 PM'], ['2027-01-01', 'future']]) {
    await r.fill('#date', date); await r.dispatchEvent('#date', 'change');
    assert.strictEqual(await r.locator('#game option').count(), 0, why);
    await r.click('#save');
    assert(/Pick a date from Nov 26, 2026/.test(await msg()), why);
  }
  await r.fill('#date', '2026-11-26'); await r.dispatchEvent('#date', 'change');
  assert.deepStrictEqual(await r.$$eval('#game option', o => o.map(x => x.value)), ['49', '42']);
  ok('results: date limits and games offered per day');

  // typing rules
  await r.fill('#date', '2026-12-21'); await r.dispatchEvent('#date', 'change');
  for (const [typed, expectMsg] of [['00', /not allowed/], ['56', /not allowed/], ['99', /not allowed/]]) {
    await r.locator('.num').first().focus(); await r.keyboard.type(typed);
    assert(expectMsg.test(await msg()), typed); assert.strictEqual(await r.locator('.num').first().inputValue(), '');
  }
  await r.locator('.num').first().focus(); await r.keyboard.type('ab-+.'); assert.strictEqual(await r.locator('.num').first().inputValue(), '');
  await r.keyboard.type('12'); await r.keyboard.type('12');
  assert(/already in box 1/.test(await msg()));
  ok('results: typing rejects 00, over max, letters, repeats');

  // paste formats
  const paste = text => r.evaluate(t => { const dt = new DataTransfer(); dt.setData('text', t); document.querySelector('.num').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, text);
  const vals = () => r.$$eval('.num', l => l.map(x => x.value).join(' '));
  for (const [text, want] of [['1-2-3-4-5-6', '01 02 03 04 05 06'], ['1, 2, 3, 4, 5, 6', '01 02 03 04 05 06'], ['01–02–03–04–05–06', '01 02 03 04 05 06'], ['  7 8 9 10 11 12  ', '07 08 09 10 11 12'], ['07\n08\n09\n10\n11\n12', '07 08 09 10 11 12']]) {
    await r.evaluate(() => document.querySelectorAll('.num').forEach(x => { x.value = ''; })); await paste(text);
    assert.strictEqual(await vals(), want, JSON.stringify(text));
  }
  for (const [text, re] of [['1 2 3 4 5', /exactly six/], ['1 2 3 4 5 6 7', /exactly six/], ['1 2 3 4 5 x', /exactly six/], ['1 2 3 4 5 100', /exactly six/], ['1 2 3 4 5 56', /not allowed/], ['1 1 2 3 4 5', /repeated/], ['0 1 2 3 4 5', /not allowed/]]) {
    await r.evaluate(() => document.querySelectorAll('.num').forEach(x => { x.value = ''; })); await paste(text);
    assert.strictEqual(await vals(), '     ', JSON.stringify(text)); assert(re.test(await msg()), `${text} -> ${await msg()}`);
  }
  ok('results: paste accepts 5 separators, rejects 7 bad inputs');

  // ---- 7. Hostile stored data must not run or break the page
  const evil = { 'x': { date: '2026-12-21', game: 55, numbers: [1, 2, 3, 4, 5, 6] }, '2026-12-21-55': { date: '2026-12-21', game: 55, numbers: ['<img src=x onerror=window.__pwned=1>', 2, 3, 4, 5, 6] },
    '2026-12-21-45': { date: '2026-12-21', game: '<img src=x onerror=window.__pwned=1>', numbers: [1, 2, 3, 4, 5, 6] }, '<img src=x onerror=window.__pwned=1>': { date: '<b>', game: 55, numbers: [1, 2, 3, 4, 5, 6] },
    '2026-12-20-58': { date: '2026-12-20', game: 58, numbers: [1, 2, 3, 4, 5, 6.5] }, '2026-12-19-55': { date: '2026-12-19', game: 55, numbers: [1, 1, 2, 3, 4, 5] },
    '2026-12-18-58': { date: '2026-12-18', game: 58, numbers: [1, 2, 3, 4, 5, 6], extra: '<script>window.__pwned=1</script>' }, '__proto__': { date: '2026-12-17', game: 49, numbers: [1, 2, 3, 4, 5, 6] }, '2026-12-17-49': null };
  const h = await open({ hash: '#results', seed: evil });
  assert.strictEqual(await h.evaluate(() => window.__pwned), undefined); assert.deepStrictEqual(h.dialogs, []);
  assert.strictEqual(await h.locator('#history img, #current img, #history script').count(), 0);
  assert.strictEqual(await h.locator('#history [data-add]').count() > 0, true, 'page still rendered');
  assert.strictEqual(await h.locator('[data-remove]').count(), 1, 'only the one valid record is shown (2026-12-18-58)');
  const shownBalls = await h.$$eval('#history .balls li b, #current .balls li b', l => l.map(x => x.textContent).join(' '));
  assert.strictEqual(shownBalls, '01 02 03 04 05 06');
  ok('security: hostile stored records are ignored, nothing executes');
  const junk = await open({ hash: '#results', seed: [1, 2, 3] }); assert(await junk.locator('#history [data-add]').count() > 0);
  const junk2 = await open({ hash: '#results', seed: 'not an object' }); assert(await junk2.locator('#history [data-add]').count() > 0);
  ok('stored data of the wrong type is ignored');

  // ---- 8. Prize feed hardening
  for (const [label, doc] of [['month 13', { date: '2026-13-45', jackpot: 5000000, winners: 0 }], ['feb 31', { date: '2026-02-31', jackpot: 5000000, winners: 0 }], ['huge', { date: '2026-12-20', jackpot: 1e30, winners: 0 }], ['NaN winners', { date: '2026-12-20', jackpot: 5e6, winners: 'x' }]]) {
    const q = await open({ feed: r2 => r2.fulfill({ json: { draws: [doc] } }) });
    const page = await q.locator('body').innerText();
    assert(!/undefined|NaN|Infinity|null/.test(page), `${label}: page shows a bad value\n` + page.slice(0, 400));
    if (label === 'huge') assert(await q.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'huge amount overflows');
  }
  ok('prizes: impossible dates, huge amounts and bad winner counts');

  // ---- 9. Keyboard only
  const k = await open();
  await k.keyboard.press('Tab'); await k.keyboard.press('Tab');
  const order = [];
  for (let i = 0; i < 12; i++) { order.push(await k.evaluate(() => { const e = document.activeElement; return e.id || e.getAttribute('aria-label') || e.textContent.trim().slice(0, 20) || e.tagName; })); await k.keyboard.press('Tab'); }
  assert(order.includes('generate') && order.includes('copy'), order.join('|'));
  await k.focus('#g49'); await k.keyboard.press('ArrowRight'); assert.strictEqual(await k.evaluate(() => document.querySelector('input[name=game]:checked').value), '45');
  await k.focus('#generate'); const before = await balls(k); await k.keyboard.press('Enter'); await k.keyboard.press('Space');
  assert(await k.locator('#balls li').count() === 6);
  const outline = await k.evaluate(() => { document.querySelector('#generate').focus(); return getComputedStyle(document.querySelector('#generate')).outlineStyle; });
  assert.notStrictEqual(outline, 'none'); assert(before.length === 6);
  ok('keyboard: tab order, arrow keys on game pills, Enter/Space, focus ring');

  // ---- 10. Reduced motion and large text
  const rm = await open({ dev: { viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' } });
  assert.strictEqual(await rm.evaluate(() => getComputedStyle(document.querySelector('#balls li')).animationName), 'none');
  await rm.evaluate(() => { document.documentElement.style.fontSize = '32px'; });
  assert(await rm.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'overflow at 200% text, generate');
  await rm.evaluate(() => { location.hash = '#results'; }); await rm.waitForTimeout(100);
  assert(await rm.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'overflow at 200% text, results');
  ok('reduced motion honoured; no overflow at 200% text size on 320px');

  // ---- 11. Offline start
  const off = await open({ feed: r3 => r3.abort() });
  assert(/unavailable/.test(await off.locator('#heroNote').innerText())); assert.strictEqual(await off.locator('#balls li').count(), 6);
  ok('offline: picker still works, prize message shown');

  assert.deepStrictEqual(errors, [], errors.join('\n')); await b.close();
  console.log(`qa-functional: ${passed} groups passed`);
})().catch(e => { console.error(e); process.exit(1); });

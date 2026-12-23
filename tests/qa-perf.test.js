// QA performance: payload, load under throttling, layout shift, stress, long-running stability.
const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', 'index.html')).href;
const { chromium } = require('playwright');
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), KEY = 'lotto-picker-results';
const report = []; const note = (k, v) => { report.push(`${k}: ${v}`); console.log('  ' + k + ': ' + v); };

(async () => {
  // P1 payload
  const size = f => fs.statSync(path.join(ROOT, f)).size;
  note('index.html bytes', size('index.html')); note('firebase-store.js bytes', size('firebase-store.js'));
  assert(size('index.html') < 60000, 'index.html over 60 KB'); assert(size('firebase-store.js') < 15000);
  console.log('ok payload budgets');

  const b = await chromium.launch(); const errors = [];
  const open = async ({ cpu = 1, at = '2026-12-22T10:00:00+08:00', seed, delayFeed = 0, hash = '', real = false } = {}) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
    const cdp = await ctx.newCDPSession(p); if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    await p.addInitScript(([k, s]) => { window.firebaseConfig = null; if (s) localStorage.setItem(k, s); }, [KEY, seed ? JSON.stringify(seed) : null]);
    p.hits = 0;
    await p.route('https://raw.githubusercontent.com/**', async r => { p.hits++; if (delayFeed) await new Promise(res => setTimeout(res, delayFeed)); r.fulfill({ json: { draws: [{ date: '2026-12-20', jackpot: 769130997.43, winners: 0 }] } }); });
    if (!real) await p.clock.install({ time: new Date(at) });
    await p.goto(PAGE + hash); return { p, cdp };
  };

  // P2 load time at 4x CPU slowdown with a slow (2 s) jackpot feed: picker must not wait for it
  { const t0 = Date.now(); const { p } = await open({ cpu: 4, delayFeed: 2000, real: true });
    await p.waitForSelector('#balls li b'); const interactive = Date.now() - t0;
    const nav = await p.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) }; });
    note('picker ready at 4x CPU, slow feed (ms)', interactive); note('DOMContentLoaded (ms)', nav.dcl);
    assert(interactive < 1500, 'picker slow to appear: ' + interactive);
    assert(await p.locator('#heroAmt').isHidden(), 'jackpot still loading, page already usable');
    console.log('ok load under throttling'); }

  // P3 layout shift when the jackpot arrives
  { const { p } = await open({ real: true });
    await p.evaluate(() => { window.__cls = 0; window.__src = []; new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; window.__src.push(e.sources.map(x => (x.node && (x.node.id || x.node.tagName + '.' + x.node.className)) + ' ' + Math.round(x.previousRect.y) + '->' + Math.round(x.currentRect.y)).join(', ')); } }).observe({ type: 'layout-shift', buffered: true }); });
    await p.waitForSelector('#prizes li:not(.pending)'); await p.waitForTimeout(800);
    const cls = await p.evaluate(() => window.__cls); note('layout shift (CLS)', cls.toFixed(3)); assert(cls < 0.1, 'CLS ' + cls + '\n' + (await p.evaluate(() => window.__src.join('\n'))));
    console.log('ok layout stability'); }

  // P4 generator throughput
  { const { p } = await open();
    const ms = await p.evaluate(() => { const t = performance.now(); for (let i = 0; i < 100000; i++) drawNumbers(58); return performance.now() - t; });
    note('100,000 draws of 6/58 (ms)', Math.round(ms)); assert(ms < 3000);
    const clicks = await p.evaluate(() => { const t = performance.now(); for (let i = 0; i < 2000; i++) document.getElementById('generate').click(); return performance.now() - t; });
    note('2,000 Generate clicks incl. render (ms)', Math.round(clicks)); assert(clicks < 4000);
    assert.strictEqual(await p.locator('#balls li').count(), 6); console.log('ok generator speed'); }

  // P5 stress: a full year of results (1,000 stored), a year after launch, at 4x CPU
  { const seed = {}; const g = [[58, [0, 2, 5]], [55, [1, 3, 6]], [49, [0, 2, 4]], [45, [1, 3, 5]], [42, [2, 4, 6]]];
    for (let d = Date.UTC(2026, 10, 26); d < Date.UTC(2027, 10, 30); d += 86400000) { const dt = new Date(d), key = dt.toISOString().slice(0, 10);
      for (const [max, days] of g) if (days.includes(dt.getUTCDay())) seed[`${key}-${max}`] = { date: key, game: max, numbers: [1, 2, 3, 4, 5, 6 + (d % 40)], savedAt: 'x' }; }
    note('stored results', Object.keys(seed).length);
    const { p, cdp } = await open({ cpu: 4, at: '2027-11-30T22:00:00+08:00', seed, hash: '#results' });
    const t0 = Date.now(); await p.waitForSelector('#history .balls li', { timeout: 20000 }); const first = Date.now() - t0;
    const nodes = await p.evaluate(() => document.getElementsByTagName('*').length); note('DOM nodes, 365 days', nodes); note('first results render at 4x CPU (ms)', first);
    assert(first < 4000, 'slow results render ' + first); assert(nodes < 3500, 'DOM too large: ' + nodes);
    const shown = () => p.locator('#history section.draw').count();
    assert.strictEqual(await shown(), 30, 'first page is 30 days');
    await p.click('#history .more'); assert.strictEqual(await shown(), 60);
    for (let i = 0; i < 20 && await p.locator('#history .more').count(); i++) await p.click('#history .more');
    assert.strictEqual(await p.locator('#history .more').count(), 0, 'button disappears at the first draw');
    assert.strictEqual(await shown(), 369, 'every day back to Nov 26, 2026 is reachable');
    assert.strictEqual(await p.locator('#history [data-remove]').count(), 790 - await p.locator('#current [data-remove]').count(), 'all stored results reachable');
    note('DOM nodes with every day shown', await p.evaluate(() => document.getElementsByTagName('*').length));
    const rerender = await p.evaluate(() => { const t = performance.now(); renderResults(); return performance.now() - t; }); note('one re-render at 4x CPU (ms)', Math.round(rerender)); assert(rerender < 600);
    const ev = await p.evaluate(() => { const t = performance.now(); for (let i = 0; i < 10; i++) renderResults(); return (performance.now() - t) / 10; }); note('avg re-render over 10 (ms)', Math.round(ev));
    console.log('ok stress: one year of results'); }

  // P6 long run: one simulated day, timers and requests stay bounded, memory flat
  { const { p, cdp } = await open({ hash: '#results' });
    await cdp.send('Performance.enable'); await p.clock.runFor(1000);
    const snap = async () => { await cdp.send('HeapProfiler.collectGarbage'); const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value])); return { heap: m.JSHeapUsedSize, nodes: m.Nodes, listeners: m.JSEventListeners }; };
    const a = await snap(); const hitsBefore = p.hits;
    await p.clock.runFor(24 * 3600 * 1000); await p.waitForTimeout(300);
    const z = await snap(); const fetches = p.hits - hitsBefore;
    note('heap growth over 24 h (KB)', Math.round((z.heap - a.heap) / 1024)); note('node growth', z.nodes - a.nodes); note('listener growth', z.listeners - a.listeners); note('jackpot requests in 24 h', fetches);
    assert(z.heap - a.heap < 3 * 1024 * 1024, 'heap grows'); assert(z.nodes - a.nodes < 200, 'DOM grows'); assert(z.listeners - a.listeners < 20, 'listeners grow');
    assert(fetches <= 5 * 49 + 5, 'too many jackpot requests: ' + fetches);
    console.log('ok 24 h run'); }

  // P7 background tab: no work storm when it becomes visible again
  { const { p } = await open(); const h0 = p.hits;
    await p.evaluate(() => { for (let i = 0; i < 20; i++) document.dispatchEvent(new Event('visibilitychange')); }); await p.waitForTimeout(300);
    note('requests after 20 visibility events', p.hits - h0); assert(p.hits - h0 <= 5, 'visibility refetch storm');
    console.log('ok visibility handling'); }

  assert.deepStrictEqual(errors, [], errors.join('\n')); await b.close();
  fs.writeFileSync(path.join(ROOT, 'tests', 'perf-report.txt'), report.join('\n') + '\n');
  console.log('qa-perf: all budgets met');
})().catch(e => { console.error(e); process.exit(1); });

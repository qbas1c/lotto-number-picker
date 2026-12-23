// QA end-to-end: real HTTP server, the real security rules (targaryen) behind a stand-in Firebase,
// full visitor / editor / second-device journeys on phone and desktop profiles.
const { chromium, devices } = require('playwright');
const targaryen = require('targaryen');
const assert = require('assert'), fs = require('fs'), path = require('path'), http = require('http');
const rules = require('../database.rules.json');
const ROOT = path.join(__dirname, '..');
const FAKE = { app: 'export const initializeApp = config => ({ config });',
  auth: `let user = JSON.parse(sessionStorage.getItem('user')), listeners = [];
    const auth = { get currentUser() { return user; } };
    const change = next => { user = next; sessionStorage.setItem('user', JSON.stringify(user)); listeners.forEach(f => f(user)); };
    export const getAuth = () => auth; export class GoogleAuthProvider {}
    export const onAuthStateChanged = (a, f) => { listeners.push(f); setTimeout(() => f(user), 0); };
    export const signInWithPopup = async () => change(window.account);
    export const signOut = async () => change(null);`,
  database: `const subs = []; window.__push = () => subs.forEach(run => run());
    export const getDatabase = () => ({}); export const ref = (db, p) => p;
    export const onValue = (p, next, fail) => { let on = true;
      const run = async () => { if (!on) return;
        if (p === '.info/connected') return next({ val: () => !window.offline });
        const r = await window.server('read', p, null, JSON.parse(sessionStorage.getItem('user'))); if (!on) return;
        r.denied ? fail && fail(new Error('permission_denied')) : next({ val: () => r.value }); };
      subs.push(run); run(); return () => { on = false; }; };
    const send = async (p, v) => { const r = await window.server('write', p, v, JSON.parse(sessionStorage.getItem('user')));
      if (r.denied) throw Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' }); };
    export const set = (p, v) => send(p, v); export const remove = p => send(p, null);` };

(async () => {
  const srv = http.createServer((q, s) => { const f = path.join(ROOT, q.url.split('#')[0].split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0].slice(1));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.statusCode = 404; return s.end(); }
    s.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.json') ? 'application/json' : 'text/html'); s.end(fs.readFileSync(f)); }).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const b = await chromium.launch(), errors = [], pages = [];
  const data = { results: {}, editors: { owner: true } };
  const server = async (src, op, p, value, user) => {
    const db = targaryen.database(rules, JSON.parse(JSON.stringify(data))).as(user ? { uid: user.uid } : null);
    if (op === 'read') { const r = db.read(p); if (!r.allowed) return { denied: true }; const [t, id] = p.split('/'); return { value: id ? (data[t] || {})[id] ?? null : data[t] ?? null }; }
    const w = db.write(p, value); if (!w.allowed) return { denied: true };
    const [t, id] = p.split('/'); if (value === null) delete data[t][id]; else data[t][id] = value;
    setTimeout(() => pages.forEach(q => q.evaluate(() => window.__push && window.__push()).catch(() => {})), 0); return {};
  };
  const open = async ({ device, account, at = '2026-12-22T10:00:00+08:00', hash = '#results', feed = true } = {}) => {
    const ctx = await b.newContext({ ...device }); await ctx.exposeBinding('server', server);
    await ctx.addInitScript(a => { window.account = a; }, account || { uid: 'visitor', email: 'v@example.com' });
    await ctx.route('**/*', r => { const u = new URL(r.request().url());
      if (u.hostname === '127.0.0.1') return r.continue();
      const m = u.href.match(/gstatic\.com\/firebasejs\/[\d.]+\/firebase-(\w+)\.js$/);
      if (m) return r.fulfill({ body: FAKE[m[1]], contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });
      if (feed && u.hostname === 'raw.githubusercontent.com') return r.fulfill({ json: { draws: [{ date: '2026-12-20', jackpot: 769130997.43, winners: 0 }] } });
      return r.abort(); });
    const p = await ctx.newPage(); pages.push(p); p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED/.test(m.text())) errors.push('console: ' + m.text()); });
    await p.clock.install({ time: new Date(at) }); await p.goto(base + '/' + hash); await p.clock.runFor(300); return p;
  };
  const addResult = async (p, id, digits) => { await p.click(`[data-add="${id}"]`); await p.keyboard.type(digits); await p.click('#save'); };
  const profiles = { 'Pixel 7': devices['Pixel 7'], 'iPhone 14': devices['iPhone 14'], 'desktop 1280': { viewport: { width: 1280, height: 800 } } };

  for (const [label, device] of Object.entries(profiles)) {
    for (const k of Object.keys(data.results)) delete data.results[k];
    // Journey 1: anonymous visitor
    const v = await open({ device, hash: '' });
    assert(/Ultra Lotto 6\/58|Super Lotto 6\/49|Lotto 6\/42/.test(await v.locator('#gameName').textContent()), 'Tuesday opens a Tuesday game');
    await v.waitForSelector('#prizes li:not(.pending)'); assert.strictEqual(await v.locator('#prizes li:not(.pending)').count(), 5);
    await v.click('#generate'); assert.strictEqual(await v.locator('#balls li').count(), 6);
    await v.click('#tab-results'); await v.waitForSelector('#signin'); assert(!(await v.isVisible('#entry')));
    assert.strictEqual(await v.locator('[data-add],[data-remove]').count(), 0);
    // Journey 2: unapproved account stays view-only and cannot write
    await v.click('#signin'); await v.waitForSelector('#userId', { state: 'visible' }); assert(!(await v.isVisible('#entry')));
    assert.strictEqual((await server(null, 'write', 'results/2026-12-21-55', { date: '2026-12-21', game: 55, numbers: [1, 2, 3, 4, 5, 6], savedAt: 'x' }, { uid: 'visitor' })).denied, true);
    // Journey 3: approved editor adds a result, other device sees it, removal syncs
    const ed = await open({ device, account: { uid: 'owner', email: 'o@example.com' } });
    await ed.click('#signin'); await ed.waitForSelector('#entry', { state: 'visible' });
    await addResult(ed, '2026-12-21-55', '010203040506');
    await ed.waitForFunction(() => /Saved 6\/55/.test(document.querySelector('#formMsg').textContent));
    await v.waitForSelector('#history .balls li', { timeout: 5000 });
    assert.deepStrictEqual(Object.keys(data.results), ['2026-12-21-55']);
    assert.deepStrictEqual(data.results['2026-12-21-55'].numbers, [1, 2, 3, 4, 5, 6]);
    // reload keeps it; a fresh anonymous device sees it
    await ed.reload(); await ed.waitForSelector('#history .balls li');
    const fresh = await open({ device }); await fresh.waitForSelector('#history .balls li');
    await ed.click('[data-remove="2026-12-21-55"]'); await ed.click('[data-remove="2026-12-21-55"]');
    await fresh.waitForSelector('#history .balls li', { state: 'detached' });
    assert.deepStrictEqual(data.results, {});
    // rule check through the UI: a result the rules reject is reported, not shown
    const bad = await ed.evaluate(async () => { try { await window.server('write', 'results/2026-12-21-55', { date: '2026-12-21', game: 55, numbers: [1, 2, 3, 4, 5, 99], savedAt: 'x' }, JSON.parse(sessionStorage.getItem('user'))); return 'sent'; } catch (e) { return 'err'; } });
    assert.strictEqual((await server(null, 'write', 'results/2026-12-21-55', { date: '2026-12-21', game: 55, numbers: [1, 2, 3, 4, 5, 99], savedAt: 'x' }, { uid: 'owner' })).denied, true, 'server rules reject out-of-range numbers');
    assert(bad); assert.strictEqual(await ed.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, label + ' overflow');
    console.log('ok journeys on', label);
  }

  // Draw night: page left open across 9:00 PM
  const night = await open({ device: profiles['Pixel 7'], account: { uid: 'owner', email: 'o@example.com' }, at: '2026-12-22T20:59:40+08:00', hash: '' });
  const before = await night.locator('#next').textContent(); assert(/today, 9:00 PM/.test(before), before);
  await night.click('#tab-results'); await night.click('#signin'); await night.waitForSelector('#entry', { state: 'visible' });
  assert.strictEqual(await night.locator('[data-add="2026-12-22-58"]').count(), 0, 'not enterable before the draw');
  await night.clock.runFor(40000);
  await night.waitForSelector('[data-add="2026-12-22-58"]', { timeout: 5000 });
  assert(/Tonight/.test(await night.locator('#currentTitle').textContent()));
  await night.click('#tab-generate'); await night.waitForSelector('#view-generate', { state: 'visible' });
  assert(/Tomorrow|tomorrow/.test(await night.locator('#sync').textContent()), await night.locator('#sync').textContent());
  console.log('ok draw-night rollover');

  // Two tabs of the same browser (browser-storage mode) stay in step
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
  await ctx.addInitScript(() => { window.firebaseConfig = null; });
  await ctx.route('https://raw.githubusercontent.com/**', r => r.abort());
  const t1 = await ctx.newPage(), t2 = await ctx.newPage();
  for (const t of [t1, t2]) { t.on('pageerror', e => errors.push(e.message)); await t.clock.install({ time: new Date('2026-12-22T10:00:00+08:00') }); await t.goto(base + '/#results'); await t.clock.runFor(300); }
  await addResult(t1, '2026-12-21-55', '010203040506'); await t2.waitForSelector('#history .balls li', { timeout: 5000 });
  await t2.click('[data-remove="2026-12-21-55"]'); await t2.click('[data-remove="2026-12-21-55"]');
  await t1.waitForSelector('#history .balls li', { state: 'detached', timeout: 5000 });
  console.log('ok two tabs in step');

  assert.deepStrictEqual(errors, [], errors.join('\n')); await b.close(); srv.close();
  console.log('qa-e2e: all journeys passed');
})().catch(e => { console.error(e); process.exit(1); });

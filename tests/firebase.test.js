// Sign-in and sync, using stand-ins for the Firebase SDK. No network is used.
const { chromium, devices } = require('playwright');
const assert = require('assert');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), KEY = 'lotto-picker-results';

const FAKE = {
  app: 'export const initializeApp = config => ({ config });',
  auth: `let user = JSON.parse(sessionStorage.getItem('user')), listeners = [];
    const auth = { get currentUser() { return user; } };
    const change = next => { user = next; sessionStorage.setItem('user', JSON.stringify(user)); listeners.forEach(f => f(user)); };
    export const getAuth = () => auth;
    export class GoogleAuthProvider {}
    export const onAuthStateChanged = (a, f) => { listeners.push(f); setTimeout(() => f(user), 0); };
    export const signInWithPopup = async () => { if (window.popupError) throw { code: window.popupError }; change(window.account); };
    export const signOut = async () => change(null);`,
  database: `const subs = [];
    window.__push = () => subs.forEach(run => run());
    export const getDatabase = () => ({});
    export const ref = (db, p) => p;
    export const onValue = (p, next, fail) => {
      let on = true;
      const run = async () => {
        if (!on) return;
        if (p === '.info/connected') return next({ val: () => !window.offline });
        const r = await window.server('read', p);
        if (!on) return;
        r.denied ? fail && fail(new Error('permission_denied')) : next({ val: () => r.value });
      };
      subs.push(run); run();
      return () => { on = false; };
    };
    const send = async (p, v) => { const r = await window.server('write', p, v, JSON.parse(sessionStorage.getItem('user'))); if (r.denied) throw Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' }); };
    export const set = (p, v) => send(p, v);
    export const remove = p => send(p, null);`
};

(async () => {
  const b = await chromium.launch(); const errors = [], pages = [];
  const data = { results: {}, editors: { 'owner-id': true } };
  let lockReads = false;
  const server = async (source, op, p, value, user) => {
    const [top, id] = p.split('/');
    if (op === 'read') {
      if (top === 'results' && lockReads) return { denied: true };
      return { value: id ? data[top][id] ?? null : data[top] };
    }
    if (!user || data.editors[user.uid] !== true) return { denied: true };
    if (value === null) delete data[top][id]; else data[top][id] = value;
    broadcast();
    return {};
  };
  const broadcast = () => setTimeout(() => pages.forEach(q => q.evaluate(() => window.__push && window.__push()).catch(() => {})), 0);

  const open = async ({ device = devices['Pixel 7'], account = { uid: 'owner-id', email: 'owner@example.com' }, local, sdkDown } = {}) => {
    const ctx = await b.newContext({ ...device });
    await ctx.exposeBinding('server', server);
    await ctx.addInitScript(([account, key, local]) => {
      window.account = account;
      if (local && !sessionStorage.seeded) { localStorage.setItem(key, JSON.stringify(local)); sessionStorage.seeded = 1; }
    }, [account, KEY, local || null]);
    await ctx.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.host === 'app.test') {
        const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        return route.fulfill({ body: fs.readFileSync(path.join(ROOT, file)), contentType: file.endsWith('.js') ? 'text/javascript' : 'text/html' });
      }
      const sdk = url.href.match(/gstatic\.com\/firebasejs\/[\d.]+\/firebase-(\w+)\.js$/);
      if (sdk && !sdkDown) return route.fulfill({ body: FAKE[sdk[1]], contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });
      return route.abort();
    });
    const p = await ctx.newPage(); pages.push(p); p.on('pageerror', e => errors.push(e.message));
    await p.clock.install({ time: new Date('2026-11-29T16:00:00+08:00') });
    await p.goto('http://app.test/#results'); await p.clock.runFor(200);
    return p;
  };
  const add = async (p, id, digits) => { await p.tap(`[data-add="${id}"]`); await p.keyboard.type(digits); await p.tap('#save'); };
  const text = (p, s) => p.locator(s).innerText();

  const desktop = await open({ device: { viewport: { width: 1280, height: 800 }, hasTouch: true } });
  const phone = await open();
  await phone.waitForSelector('#signin');
  assert(!(await phone.isVisible('#entry'))); assert.strictEqual(await phone.locator('[data-add]').count(), 0);
  console.log('ok signed out: view only');

  await desktop.tap('#signin'); await desktop.waitForSelector('#entry', { state: 'visible' });
  await add(desktop, '2026-11-26-49', '044112140739');
  await phone.waitForSelector('#history .balls');          // appears on the other device without reload
  assert((await text(phone, '#history')).includes('41'));
  console.log('ok saved on computer, shown on phone');

  await phone.tap('#signin'); await phone.waitForSelector('[data-remove="2026-11-26-49"]');
  await add(phone, '2026-11-26-42', '050917203901');
  await desktop.waitForSelector('[data-remove="2026-11-26-42"]');
  await desktop.tap('[data-remove="2026-11-26-49"]'); await desktop.tap('[data-remove="2026-11-26-49"]');
  await phone.waitForSelector('[data-add="2026-11-26-49"]');
  console.log('ok add and remove sync both ways');

  await phone.evaluate(() => { window.offline = true; window.__push(); });
  await add(phone, '2026-11-26-49', '010203040506');
  await phone.waitForFunction(() => document.querySelector('#formMsg').textContent.includes('Check your connection'));
  assert(!data.results['2026-11-26-49']);
  console.log('ok offline save refused');

  await phone.tap('#signout'); await phone.waitForSelector('#entry', { state: 'hidden' });
  assert.strictEqual(await phone.locator('[data-add], [data-remove]').count(), 0);
  console.log('ok sign out');

  const visitor = await open({ account: { uid: 'visitor-id', email: 'visitor@example.com' } });
  await visitor.tap('#signin'); await visitor.waitForSelector('#userId', { state: 'visible' });
  assert.strictEqual(await text(visitor, '#userId'), 'visitor-id'); assert(!(await visitor.isVisible('#entry')));
  assert.strictEqual(await visitor.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  data.editors['visitor-id'] = true; broadcast();
  await visitor.waitForSelector('#entry', { state: 'visible' });
  delete data.editors['visitor-id']; broadcast();
  await visitor.waitForSelector('#entry', { state: 'hidden' });
  console.log('ok unapproved account, approval and removal');

  // Upload of results from the browser-only version: new ones go up, existing ones stay
  const entry = (game, numbers) => ({ date: '2026-11-27', game, numbers, savedAt: 'x' });
  data.results['2026-11-27-45'] = entry(45, [1, 2, 3, 4, 5, 6]); broadcast();
  const old = await open({ local: { '2026-11-27-58': entry(58, [7, 8, 9, 10, 11, 12]), '2026-11-27-45': entry(45, [40, 41, 42, 43, 44, 45]), '2026-11-27-42': entry(42, [1, 1, 1, 1, 1, 1]) } });
  assert(!(await old.isVisible('#upload')));
  await old.tap('#signin'); await old.waitForSelector('#upload', { state: 'visible' });
  assert.strictEqual(await text(old, '#upload'), 'Upload 1 result saved in this browser');
  await old.tap('#upload'); await old.waitForSelector('#upload', { state: 'hidden' });
  assert.deepStrictEqual(data.results['2026-11-27-58'].numbers, [7, 8, 9, 10, 11, 12]);
  assert.deepStrictEqual(data.results['2026-11-27-45'].numbers, [1, 2, 3, 4, 5, 6]);
  assert(!data.results['2026-11-27-42']);
  assert(await old.evaluate(k => localStorage.getItem(k) !== null, KEY), 'browser copy kept');
  console.log('ok upload browser results');

  for (const [code, want] of [['auth/popup-blocked', 'Allow pop-ups'], ['auth/unauthorized-domain', 'Authorized domains'], ['auth/popup-closed-by-user', 'cancelled'], ['auth/other', 'Chrome or Safari']]) {
    const p = await open(); await p.evaluate(c => { window.popupError = c; }, code); await p.tap('#signin');
    await p.waitForFunction(w => document.querySelector('#accountMsg').textContent.includes(w), want);
  }
  console.log('ok sign-in errors');

  const down = await open({ sdkDown: true });
  assert((await text(down, '#storeMsg')).includes("can't be loaded")); assert(!(await down.isVisible('#entry')));
  await down.tap('#tab-generate'); await down.waitForSelector('#balls li');
  lockReads = true;
  const locked = await open();
  await locked.waitForFunction(() => document.querySelector('#storeMsg').textContent.includes('unavailable'));
  assert.deepStrictEqual(errors, []);
  console.log('firebase tests passed'); await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });

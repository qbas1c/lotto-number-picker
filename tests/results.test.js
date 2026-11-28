const PAGE = require('url').pathToFileURL(require('path').join(__dirname, '..', 'index.html')).href;
const { chromium } = require('playwright');
const assert = require('assert');
// In-memory stand-in for the page's database and user capabilities
const mock = ({ canEdit, seed }) => {
  const docs = new Map(seed), subs = [];
  window.__docs = docs;
  const emit = () => subs.forEach(f => f({ docs: [...docs].map(([id, d]) => ({ id, data: () => d })), metadata: { fromCache: false } }));
  const col = { orderBy: () => col, limit: () => col, onSnapshot: f => { subs.push(f); setTimeout(emit, 0); },
    doc: id => ({ set: async d => { if (!canEdit) throw { code: 'invalid_argument' }; docs.set(id, d); emit(); }, delete: async () => { docs.delete(id); emit(); } }) };
  window.claude = { use: async n => n === 'db' ? { collection: () => col } : { canEdit: async () => canEdit } };
};
(async () => {
  const b = await chromium.launch(); const errors = [];
  const open = async (time, { canEdit = true, seed = [], tz = 'Asia/Manila', nodb = false } = {}) => {
    const ctx = await b.newContext({ timezoneId: tz, viewport: { width: 400, height: 900 }, reducedMotion: 'reduce' });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
    await p.clock.install({ time: new Date(time) });
    if (!nodb) await p.addInitScript(mock, { canEdit, seed });
    else await p.addInitScript(() => { window.claude = { use: async () => null }; });
    await p.goto(PAGE + '#results'); await p.clock.runFor(100);
    return p;
  };
  const text = (p, s) => p.locator(s).innerText();
  let p = await open('2026-11-26T10:37:00+08:00', { tz: 'America/New_York' });
  assert((await text(p, '#currentTitle')).startsWith('Today, Thursday, Nov 26'));
  assert.strictEqual((await text(p, '#current')).match(/Draws at 9:00 PM/g).length, 2);
  assert(await p.isDisabled('#save')); assert((await text(p, '#entryHelp')).includes('opens tonight'));
  await p.clock.fastForward('10:23:30'); await p.clock.runFor(16000);  // past 9 PM with page open
  assert((await text(p, '#current')).includes('Awaiting result')); assert(!(await p.isDisabled('#save')));
  assert.strictEqual(await p.inputValue('#date'), '2026-11-26'); assert.strictEqual(await p.inputValue('#game'), '49');
  const submit = async v => { const parts = v.split(/[\s,\-]+/).filter(Boolean);
    await p.$$eval('.num', n => n.forEach(e => e.value = ''));
    for (let i = 0; i < 6; i++) await p.locator('.num').nth(i).fill((parts[i] || '').replace(/^0(?=\d\d)/, ''));
    await p.click('#save'); return text(p, '#formMsg'); };
  for (const [v, want] of [['', 'exactly 6'], ['1 2 3 4 5', 'exactly 6'], ['01 01 02 03 04 05', 'exactly 6'], ['0 2 3 4 5 6', 'from 1 to 49'], ['1 2 3 4 5 50', 'exactly 6']])
    assert((await submit(v)).includes(want), v);
  assert.strictEqual(await p.evaluate(() => __docs.size), 0);
  assert((await submit('01-02-03-04-05-49')).includes('Saved 6/49'));
  assert.strictEqual(await p.inputValue('#game'), '42', 'moves to next missing game');
  assert((await submit('1,2,3,4,5,43')).includes('exactly 6'));
  await p.selectOption('#game', '49');
  assert((await submit('6 7 8 9 10 11')).includes('Already saved'));
  assert.strictEqual(await p.evaluate(() => __docs.get('2026-11-26-49').numbers[0]), 1);
  await p.click('#save'); assert.strictEqual(await p.evaluate(() => __docs.get('2026-11-26-49').numbers[0]), 6);
  await p.click('[data-remove]'); assert.strictEqual(await p.evaluate(() => __docs.size), 1);
  await p.click('[data-remove]'); assert.strictEqual(await p.evaluate(() => __docs.size), 0);
  await p.fill('#date', '2026-11-25'); await p.dispatchEvent('#date', 'change'); assert((await submit('1 2 3 4 5 6')).includes('Pick a date'));
  await p.click('#tab-generate'); await p.waitForSelector('#balls li'); await p.waitForSelector('#view-results', { state: 'hidden' });
  // Next morning: saved result moves to history; bad records are ignored
  p = await open('2026-11-27T08:00:00+08:00', { seed: [['2026-11-26-49', { date: '2026-11-26', game: 49, numbers: [1,2,3,4,5,6] }], ['2026-11-26-42', { date: '2026-11-26', game: 42, numbers: ['<img>',2,3,4,5,6] }]] });
  assert((await text(p, '#current')).includes('Draws at 9:00 PM'));
  assert.strictEqual(await p.locator('#history .balls').count(), 1); assert((await text(p, '#history')).includes('Awaiting result'));
  assert.strictEqual(await p.inputValue('#date'), '2026-11-26'); assert.strictEqual(await p.inputValue('#game'), '42');
  // Read-only viewer
  p = await open('2026-11-26T22:00:00+08:00', { canEdit: false, seed: [['2026-11-26-49', { date: '2026-11-26', game: 49, numbers: [1,2,3,4,5,6] }]] });
  assert(!(await p.isVisible('#entry'))); assert.strictEqual(await p.locator('[data-remove]').count(), 0); assert.strictEqual(await p.locator('#current .balls').count(), 1);
  p = await open('2026-11-26T22:00:00+08:00', { nodb: true });
  assert((await text(p, '#storeMsg')).includes("can't be loaded")); assert(!(await p.isVisible('#entry')));
  assert.strictEqual(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  console.log('results tests passed; errors', errors);
  await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });

// Checks database.rules.json with the targaryen rules simulator.
const targaryen = require('targaryen');
const assert = require('assert');
const rules = require('../database.rules.json');

const good = { date: '2026-11-26', game: 49, numbers: [4, 41, 12, 14, 7, 39], savedAt: '2026-11-29T07:00:00.000Z' };
const ID = '2026-11-26-49';
const db = targaryen.database(rules, { editors: { owner: true, off: false }, results: { [ID]: good } });
const owner = db.as({ uid: 'owner' });
let count = 0;
const check = (result, allowed, label) => { count++; assert.strictEqual(result.allowed, allowed, label + (result.allowed ? '' : '\n' + result.info)); };

check(db.as(null).read('results'), true, 'anyone reads results');
check(db.as(null).read('editors'), false, 'editor list is private');
check(db.as(null).read('/'), false, 'root is private');
check(db.as({ uid: 'owner' }).read('editors/owner'), true, 'own editor entry');
check(db.as({ uid: 'visitor' }).read('editors/owner'), false, 'other editor entry');
check(owner.write('results/' + ID, good), true, 'editor writes');
check(owner.write('results/' + ID, null), true, 'editor removes');
for (const who of [null, { uid: 'visitor' }, { uid: 'off' }]) {
  check(db.as(who).write('results/' + ID, good), false, 'non-editor write');
  check(db.as(who).write('results/' + ID, null), false, 'non-editor remove');
}
check(owner.write('results', null), false, 'no wiping all results');
check(owner.write('editors/visitor', true), false, 'editors added only in console');
check(db.as({ uid: 'visitor' }).write('editors/visitor', true), false, 'no self-approval');
check(owner.write('other', 1), false, 'no other data');
for (const g of [58, 55, 49, 45, 42]) {
  const id = `2026-11-26-${g}`, value = numbers => ({ ...good, game: g, numbers });
  check(owner.write('results/' + id, value([1, 2, 3, 4, 5, g])), true, `max ${g}`);
  check(owner.write('results/' + id, value([1, 2, 3, 4, 5, g + 1])), false, `above ${g}`);
}
for (const [label, numbers] of Object.entries({ zero: [0, 2, 3, 4, 5, 6], decimal: [1.5, 2, 3, 4, 5, 6], text: ['1', 2, 3, 4, 5, 6],
  five: [1, 2, 3, 4, 5], seven: [1, 2, 3, 4, 5, 6, 7] })) check(owner.write('results/' + ID, { ...good, numbers }), false, label);
for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) {
  const numbers = [1, 2, 3, 4, 5, 6]; numbers[b] = numbers[a];
  check(owner.write('results/' + ID, { ...good, numbers }), false, `repeat ${a},${b}`);
}
check(owner.write('results/2026-11-27-49', good), false, 'id does not match date');
check(owner.write('results/2026-11-26-42', good), false, 'id does not match game');
check(owner.write('results/2026-11-26-50', { ...good, game: 50 }), false, 'unknown game');
check(owner.write('results/' + ID, { ...good, extra: 1 }), false, 'extra field');
check(owner.write('results/' + ID, { ...good, date: 'today' }), false, 'bad date');
check(owner.write('results/' + ID, { date: good.date, game: 49, numbers: good.numbers }), false, 'missing field');
check(owner.write(`results/${ID}/numbers/0`, 41), false, 'partial change cannot create a repeat');
console.log(`rules tests passed (${count} checks)`);

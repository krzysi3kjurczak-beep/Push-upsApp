// node test/core.test.js
require('../js/core.js');
const C = globalThis.Core, A = require('assert'), r = () => 0;
const S = o => Object.entries(o).map(([day, reps]) => ({ day, reps }));
A.equal(C.weekStart('2026-12-30'), '2026-12-28'); A.equal(C.addDays('2026-03-28', 2), '2026-03-30'); A.equal(C.addMonths('2026-12', 1), '2027-01');
A.equal(C.pompki(1), '1 pompka'); A.equal(C.pompki(22), '22 pompki'); A.equal(C.pompki(12), '12 pompek'); A.equal(C.pompki(60), '60 pompek');
A.deepEqual(C.byDay([{ day: 'a', reps: 5 }, { day: 'a', reps: 7 }, { day: 'a', reps: 9, del: true }]), { a: 12 });
const d = { '2026-12-26': 20, '2026-12-27': 20, '2026-12-28': 20, '2026-12-29': 20 };
A.equal(C.streak(d, '2026-12-30'), 4); A.equal(C.streak(d, '2026-12-31'), 0);
const msg = (after, before, extra = {}) => C.message({ days: { ...d, '2026-12-30': after }, day: '2026-12-30', before, after, goal: 60, name: 'Krzysztof', rnd: r, ...extra });
A.equal(msg(10, 0).kind, 'streak'); A.equal(msg(60, 0, { on: { ach: false } }).kind, 'record'); A.equal(msg(10, 0, { on: { streak: false } }).kind, 'start');
A.equal(msg(60, 0).kind, 'ach'); A.ok(/cel/i.test(msg(60, 0).body)); A.equal(msg(60, 50, { on: { ach: false } }).kind, 'goal'); A.equal(msg(80, 60).kind, 'more');
A.equal(msg(30, 21), null); A.equal(msg(20, 30), null);
A.equal(C.message({ days: { '2026-01-01': 490, '2026-01-05': 20 }, day: '2026-01-05', before: 0, after: 20, goal: 60, name: 'K', rnd: r }).kind, 'ach');
const p = C.parseImport('data\tilość pompek\n5 sty 2026\t40\n07.01.2026;60\n2026-01-08,20\n22 stycznia 2026 10\n3 maja 2026\t15\n31.02.2026 5\n');
A.deepEqual(p.rows.map(x => x.day + ':' + x.reps), ['2026-01-05:40', '2026-01-07:60', '2026-01-08:20', '2026-01-22:10', '2026-05-03:15']); A.equal(p.bad.length, 1);
A.deepEqual(C.ranking({ '2026-01-01': 5, '2026-01-02': 9, '2026-01-09': 9 }, 'day').map(x => x.place), [1, 1, 3]);
A.equal(C.achievements({ '2026-01-01': 60 })[0].date, '2026-01-01');
console.log('OK');
for (let i = 0; i < 12; i++) for (const [slot, done, streak] of [['start', 0, 0], ['start', 0, 4], ['goal', 0, 5], ['goal', 0, 0], ['goal', 25, 0], ['goal', 52, 3]]) { const m = C.remind({ slot, day: C.addDays('2026-12-30', i), done, goal: 60, streak }); A.ok(m.title && !/undefined|NaN/.test(m.title + m.body)); if (i < 3) console.log(slot, done, streak, '|', m.title, '|', m.body); }
{ const dd = { '2027-01-01': 4990 };
  const n = C.earned({ ...dd, '2027-01-02': 20 }, '2027-01-02', 0, '2027-01-02').map(a => a.kind); A.deepEqual(n, ['total', 'y2027']);
  A.equal(C.achievements({}, '2026-12-30').some(a => /^y/.test(a.kind)), false); A.equal(C.achievements({ '2027-05-01': 10 }, '2028-01-01').filter(a => a.kind === 'y2027').length, 0);
  A.deepEqual(C.earned({ '2027-01-01': 60, '2027-01-02': 70 }, '2027-01-02', 60, '2027-01-02'), []);
  const m = msg(100, 80); console.log(m.title, '|', m.body); const m2 = C.message({ days: { '2026-12-28': 5, '2026-12-29': 5, '2026-12-30': 500 }, day: '2026-12-30', before: 0, after: 500, goal: 60, name: 'Krzysztof', rnd: r }); console.log(m2.title, '|', m2.body); }

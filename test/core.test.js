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
A.equal(msg(10, 0, { on: { ach: false } }).kind, 'streak'); A.equal(msg(60, 0, { on: { ach: false } }).kind, 'record'); A.equal(msg(10, 0, { on: { streak: false, ach: false } }).kind, 'start');
A.equal(msg(60, 0).kind, 'ach'); A.ok(/cel/i.test(msg(60, 0).body)); A.equal(msg(60, 50, { on: { ach: false } }).kind, 'goal'); A.equal(msg(80, 60).kind, 'more');
A.equal(msg(30, 21).kind, 'set'); A.equal(msg(30, 21, { on: { set: false } }), null); A.equal(msg(20, 30), null);
A.equal(C.message({ days: { '2026-01-01': 490, '2026-01-05': 20 }, day: '2026-01-05', before: 0, after: 20, goal: 60, name: 'K', rnd: r }).kind, 'total');
const p = C.parseImport('data\tilość pompek\n5 sty 2026\t40\n07.01.2026;60\n2026-01-08,20\n22 stycznia 2026 10\n3 maja 2026\t15\n31.02.2026 5\n');
A.deepEqual(p.rows.map(x => x.day + ':' + x.reps), ['2026-01-05:40', '2026-01-07:60', '2026-01-08:20', '2026-01-22:10', '2026-05-03:15']); A.equal(p.bad.length, 1);
A.deepEqual(C.ranking({ '2026-01-01': 5, '2026-01-02': 9, '2026-01-09': 9 }, 'day').map(x => x.place), [1, 1, 3]);
console.log('OK');
for (let i = 0; i < 12; i++) for (const [slot, done, streak] of [['start', 0, 0], ['start', 0, 4], ['goal', 0, 5], ['goal', 0, 0], ['goal', 25, 0], ['goal', 52, 3]]) { const m = C.remind({ slot, day: C.addDays('2026-12-30', i), done, goal: 60, streak }); A.ok(m.title && !/undefined|NaN/.test(m.title + m.body)); if (i < 3) console.log(slot, done, streak, '|', m.title, '|', m.body); }
{
  const feb = { '2026-02-15': 20, '2026-02-16': 75, '2026-02-17': 65, '2026-02-18': 25, '2026-02-19': 65, '2026-02-20': 80, '2026-02-23': 115 }, b = Object.fromEntries(C.badges(feb, 'month', '2026-02').map(x => [x.id, x]));
  A.equal(b.msum.tier, 1); A.equal(b.msum.v, 445); A.equal(b.msum.next, 600); A.equal(b.mstr.tier, 2); A.equal(b.mstr.date, '2026-02-19'); A.equal(b.mhit.tier, 1); A.equal(b.mdays.tier, 0);
  A.equal(C.badges(feb, 'month', '2026-03').every(x => x.tier === 0 && x.v === 0), true); A.equal(C.badges(feb, 'year', '2027').every(x => !x.tier), true);
  A.deepEqual(C.earned(feb, '2026-02-23', 0).map(x => x.label), ['Rekord dnia, srebro', 'Klub setki, brąz']); A.deepEqual(C.earned(feb, '2026-02-23', 110), []);
  const two = { ...feb, '2026-05-01': 1, '2026-05-02': 1, '2026-05-03': 1 }; A.deepEqual(C.tally(two, 'month', '2026').mstr, [0, 1, 1, 0, 0]); A.equal(C.earned(two, '2026-05-03', 0)[0].times, 1);
  const m = C.message({ days: feb, day: '2026-02-23', before: 0, after: 115, goal: 60, name: 'Krzysztof', rnd: r }); console.log(m.title, '|', m.body);
}
{ // wyzwanie 30 dni
  const mk = (n, skip = []) => Object.fromEntries(Array.from({ length: n }, (_, i) => C.addDays('2027-01-01', i)).filter((_, i) => !skip.includes(i)).map(d => [d, 10])), ch = (d, t) => C.challenge(d, '2027-01-01', t);
  A.deepEqual([ch({}, '2026-12-30').wait, ch({}, '2026-12-30').on], [2, false]); A.equal(ch(mk(5), '2027-01-05').done, 5); A.equal(ch(mk(5), '2027-01-06').miss.length, 0);
  A.equal(ch(mk(9, [3]), '2027-01-09').lost, false); A.equal(ch(mk(9, [3, 5]), '2027-01-09').lost, true); A.equal(ch(mk(30, [7]), '2027-01-30').over, true); A.equal(ch(mk(29), '2027-01-30').over, false); A.equal(ch(mk(29), '2027-01-31').over, true); A.equal(ch(mk(30), '2027-01-30').end, '2027-01-30');
  const m = (n, sk) => C.message({ days: mk(n, sk), day: C.addDays('2027-01-01', n - 1), before: 0, after: 10, goal: 60, name: 'K', ch: '2027-01-01', rnd: r }); A.equal(m(10).kind, 'chal'); A.ok(m(9).kind !== 'chal'); A.ok(/ukończone/.test(m(30).title)); console.log(m(20).title, '|', m(20).body);
}
{ // cele z dni roboczych
  A.equal(C.weekGoal({}, '2026-12-30', 60), 300); A.equal(C.monthGoal({}, '2027-01-02', 60), 1260); A.equal(C.yearGoal({}, 2026, '2026-12-30'), 2500); A.equal(C.yearGoal({}, 2027, '2027-01-20'), 5000);
  const we = { '2026-12-05': 5, '2026-12-06': 5, '2026-12-12': 5, '2026-12-13': 5, '2026-12-19': 5, '2026-12-20': 5, '2026-12-26': 5, '2026-12-27': 5 }; A.equal(C.weekGoal(we, '2026-12-30', 60), 420); // wszystkie weekendy = 7 dni
  A.equal(C.monthGoal({ '2027-01-04': 100 }, '2027-01-30', 60), 100 + 300); A.equal(C.monthGoal({ '2027-01-04': 3000 }, '2027-01-30', 60), 1260); // maleje do osiągalnego, nie rośnie
  const R = (stat, v, next, left, d, t) => C.canReach({ stat, v, next, per: 'month' }, left, 65, d, t), z = { '2026-12-30': 68, '2026-12-31': 15 };
  A.equal(R('streak', 2, 3, 1, z, '2026-12-31'), false); A.equal(R('streak', 1, 2, 1, { '2026-12-30': 68 }, '2026-12-31'), true); A.equal(R('streak', 5, 6, 1, { '2026-12-30': 68 }, '2026-12-31'), false); // dzisiejszy dzień liczy się raz, a serię trzeba mieć żywą
  A.equal(R('days', 2, 3, 1, z, '2026-12-31'), false); A.equal(R('hit', 1, 2, 1, z, '2026-12-31'), true); A.equal(R('sum', 83, 130, 1, z, '2026-12-31'), true); A.equal(R('sum', 83, 200, 1, z, '2026-12-31'), false); A.equal(R('sum', 2447, 2500, 1, z, '2026-12-31'), true);
  for (const t of ['2027-02-01', '2027-06-15', '2027-12-31']) A.ok(C.yearGoal({ '2027-01-05': 500 }, 2027, t) <= 500 + 60 * C.planDays({}, t.slice(0, 8) + '01', '2027-12-31'));
  const d = { '2027-11-30': 9000 }; A.equal(C.yearGoal(d, 2027, '2027-12-05'), C.yearGoal(d, 2027, '2027-11-30')); A.equal(C.yearGoal(d, 2027, '2027-12-30', { y: 2027, g: 99000 }), 99000); // w grudniu nie rośnie, chyba że sam podniesie
  A.equal(C.raiseTo({ '2026-02-01': 2399, '2026-12-30': 101 }, 2026, '2026-12-30', 2500, 60), 2550);
}
{ // wyzwanie o innej długości: 5 dni bez ratunkowego, 60 dni z dwoma
  const mk = (n, skip = []) => Object.fromEntries(Array.from({ length: n }, (_, i) => C.addDays('2027-01-01', i)).filter((_, i) => !skip.includes(i)).map(d => [d, 10]));
  A.equal(C.challenge(mk(5, [2]), '2027-01-01', '2027-01-05', 5).lost, true); A.equal(C.challenge(mk(5), '2027-01-01', '2027-01-05', 5).over, true); A.equal(C.challenge(mk(60, [2, 9]), '2027-01-01', C.addDays('2027-01-01', 59), 60).over, true);
  const m = C.message({ days: mk(7), day: '2027-01-07', before: 0, after: 10, goal: 60, name: 'K', ch: '2027-01-01', len: 14, rnd: r }); A.ok(/7 z 14/.test(m.title));
}
{ // dni tygodnia: tylko pn-pt, weekend wolny
  const wk = C.challenge({}, '2027-01-01', '2027-01-02', 30, 31); A.deepEqual([wk.tot, wk.start, wk.end, wk.spare, wk.free, wk.nr], [21, '2027-01-01', '2027-01-29', 1, true, 1]);
  const all = {}; for (let i = 0; i < 30; i++) { const d = C.addDays('2027-01-01', i); if (C.weekday(d) < 5) all[d] = 10; }
  A.equal(C.challenge(all, '2027-01-01', '2027-01-29', 30, 31).over, true); A.equal(C.challenge(all, '2027-01-01', '2027-01-29', 30).lost, true);
  A.equal(C.challenge({}, '2027-01-02', '2027-01-02', 14, 31).wait, 2); // start w sobotę = pierwszy dzień w poniedziałek
  A.equal(C.dowTxt(31), 'od poniedziałku do piątku'); A.equal(C.dowTxt(21), 'pn, śr, pt');
  A.equal(C.message({ days: { '2027-01-01': 5, '2027-01-02': 5 }, day: '2027-01-02', before: 0, after: 5, goal: 60, name: 'K', ch: '2027-01-01', len: 30, dow: 31, rnd: r }).kind, 'start');
}
{ // zaczepne teksty: żaden nie wraca, zanim wyjdą wszystkie
  const used = [], seen = []; for (let i = 0; i < 61; i++) seen.push(msg(30, 21, { used, rnd: Math.random }).body.replace(/ ?Dołożył 9\. Do celu zostało 30\./, ''));
  A.equal(new Set(seen.slice(0, 30)).size, 30); A.equal(new Set(seen.slice(30, 60)).size, 30); for (let i = 1; i < 61; i++) A.notEqual(seen[i], seen[i - 1]); A.ok(used.length < 45);
  for (const [k, f] of Object.entries(C.FLIRT)) for (const x of f('Krzysztof')) A.ok(x.length < 110, k + ': ' + x); console.log(msg(30, 21, { used }).title, '|', msg(30, 21, { used }).body);
}

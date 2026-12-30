/* Pompki: ekrany komputera. Dane i drobne klocki dostają z app.js; telefon tego pliku nie używa. */
window.DeskViews = k => {
  const { C, esc, today, hour, bars, weekList, calGrid, figure, fan } = k;
  const entry = (id, day, label) => `<div class="entry"><input id="q-${id}" data-d="${day}" inputmode="numeric" autocomplete="off" placeholder="0" aria-label="${label}"><button class="btn go" data-a="qadd" data-i="q-${id}">Zapisz</button></div>`;
  const chips = day => { const l = k.S().sets.filter(s => !s.del && s.day === day).sort((a, b) => a.at - b.at); return l.length ? `<div class="sets">${l.map(s => `<button data-a="edit" data-id="${s.id}" ${fan() ? 'disabled' : ''} title="Popraw albo usuń"><span class="n">${s.reps}</span>${s.at ? hour(s.at) : ''}</button>`).join('')}</div>` : '<p class="dim">Jeszcze nic.</p>'; };
  return {
    dzis() {
      const S = k.S(), D = k.D(), t = today(), n = D[t] || 0, g = S.cfg.goal, left = g - n, st = C.streak(D, t), wd = C.DNI[C.weekday(t)], ev = S.events[0];
      return `${k.nudge()}<div class="d-today"><div>
      <h1>${fan() ? esc(S.cfg.name) + ' dzisiaj' : wd[0].toUpperCase() + wd.slice(1) + ', ' + C.fmtDay(t)}</h1>
      <div class="d-hero"><div class="big"><span class="n">${n}</span><span>${n >= g ? 'cel zrobiony' : 'z ' + g}</span></div>
      <svg class="scene" viewBox="50 20 310 154" aria-hidden="true"><g id="fig">${figure(0)}</g></svg></div>
      <div class="mat" role="progressbar" aria-label="Cel na dziś" aria-valuenow="${n}" aria-valuemax="${g}"><i style="width:${Math.min(100, n / g * 100)}%"></i></div>
      <div class="under"><span>${left > 0 ? 'Zostało ' + left : left < 0 ? 'Ponad cel: ' + -left : 'Równo tyle, ile trzeba'}</span><span class="dim">${st ? C.dni(st) + ' z rzędu' + (n ? '' : ', nie przerwij') : 'Zacznij nową serię dni'}</span></div>
      ${fan() ? ev?.day === t ? `<h2>Zareaguj</h2>${k.reBar(ev).replace('"re"', '"re xl"')}` : '' : `<div class="d-add">${entry('now', t, 'Ile pompek')}<div class="quick">${[10, 15, 20, 25].map(x => `<button data-a="add" data-n="${x}">+${x}</button>`).join('')}</div></div>
      <p class="tip">Wpisz liczbę z klawiatury i naciśnij Enter.</p>${k.liveBtn()}${k.hint()}${k.thanks()}`}</div>
      <div><section><h2>Serie dzisiaj</h2>${chips(t)}</section>
      <section><h2>Ten tydzień</h2>${bars(weekList(C.weekStart(t)), g, 'wk')}</section>
      <section class="d-month"><h2>${C.fmtMonth(t.slice(0, 7))}</h2>${calGrid(t.slice(0, 7), 'mini')}</section></div></div>`;
    },
    historia() {
      const S = k.S(), D = k.D(), t = today(), g = S.cfg.goal, m = k.at().slice(0, 7), y = m.slice(0, 4), sel = k.sel(), w = C.weekStart(sel), pm = C.addMonths(m, -1);
      const sum = C.sumRange(D, m + '-01', m + '-31'), prev = C.sumRange(D, pm + '-01', pm + '-31'), days = Object.keys(D).filter(d => d.startsWith(m)).length, ys = C.sumRange(D, y + '-01-01', y + '-12-31'), ws = C.sumRange(D, w, C.addDays(w, 6)), cur = m === t.slice(0, 7), diff = sum - prev;
      const year = C.MIES.map((n, i) => { const x = `${y}-${C.pad(i + 1)}`; return { a: 'month', d: x, v: C.sumRange(D, x + '-01', x + '-31'), l: C.MIES_S[i], t: n, now: x === m }; });
      return `<div class="d-hist"><div>
      <div class="step"><button class="ico" data-a="step" data-n="-1" aria-label="Poprzedni miesiąc">${k.LEFT}</button><h1>${C.fmtMonth(m)}</h1><button class="ico" data-a="step" data-n="1" aria-label="Następny miesiąc" ${cur ? 'disabled' : ''}>${k.RIGHT}</button>${cur ? '' : '<button class="txt" data-a="now">Dzisiaj</button>'}</div>
      ${calGrid(m, 'full', sel)}
      <div class="sum"><span class="n">${C.num(sum)}</span><span>${C.plural(sum, 'pompka', 'pompki', 'pompek')}${days ? ` w ${days} ${days === 1 ? 'dniu' : 'dniach'}, średnio ${Math.round(sum / days)}` : ''}${prev ? `<br><span class="dim">O ${C.num(Math.abs(diff))} ${diff >= 0 ? 'więcej' : 'mniej'} niż miesiąc wcześniej</span>` : ''}</span></div></div>
      <div><section class="d-day"><h2>${C.fmtDay(sel, true)}</h2><p class="dim">${C.DNI[C.weekday(sel)]}, razem ${C.pompki(D[sel] || 0)}</p>${chips(sel)}${fan() || sel > t ? '' : entry('day', sel, 'Dopisz pompki do tego dnia')}</section>
      <section><h2>Tydzień ${C.fmtWeek(w)}<span class="n r">${C.num(ws)}</span></h2>${bars(weekList(w).map(x => ({ ...x, now: x.d === sel })), g, 'wk')}</section>
      <section><h2>Rok ${y}<span class="n r">${C.num(ys)}</span></h2>${bars(year, 1, 'yr')}</section></div></div>`;
    },
    rekordy() {
      const D = k.D(), t = today(), y = t.slice(0, 4), yr = C.sumRange(D, y + '-01-01', y + '-12-31'), next = (Math.floor(yr / 500) + 1) * 500, ls = C.longestStreak(D), best = C.ranking(D, 'day')[0];
      const nm = { day: x => C.fmtDay(x, true), week: x => C.fmtWeek(x), month: C.fmtMonth }, ach = C.achievements(D).sort((a, b) => !a.date - !b.date || (a.date && b.date ? (a.date < b.date ? 1 : -1) : b.now / b.n - a.now / a.n));
      const col = (kind, title) => { const r = C.ranking(D, kind); return `<section><h2>${title}</h2>${r.length ? `<ol>${r.slice(0, 7).map(x => `<li><button data-a="goto" data-k="${kind}" data-d="${x.key}"><span class="pl n p${x.place}">${x.place}</span><span>${nm[kind](x.key)}</span><span class="n sumn">${C.num(x.sum)}</span></button></li>`).join('')}</ol>` : '<p class="dim">Czeka na pierwsze pompki.</p>'}</section>`; };
      return `<div class="facts"><div class="main"><span class="n">${C.num(yr)}</span>w ${y} roku, jeszcze ${C.num(next - yr)} do ${C.num(next)}</div><div><span class="n">${best ? best.sum : 0}</span>najlepszy dzień</div><div><span class="n">${ls.n}</span>najwięcej dni z rzędu</div><div><span class="n">${C.streak(D, t)}</span>dni z rzędu teraz</div><div><span class="n">${C.num(C.sumRange(D, '0', '9'))}</span>łącznie</div></div>
      <div class="d-rank">${col('day', 'Najlepsze dni')}${col('week', 'Najlepsze tygodnie')}${col('month', 'Najlepsze miesiące')}</div>
      <section><h2>Osiągnięcia</h2><div class="d-ach">${ach.map(a => `<div class="ach ${a.date ? '' : 'no'}"><svg viewBox="0 0 24 24">${a.date ? '<path d="M8 3l4 6 4-6M9 14l2 2 4-4"/><circle cx="12" cy="14" r="6"/>' : '<circle cx="12" cy="14" r="6"/><path d="M8 3l4 5 4-5"/>'}</svg><div><b>${a.name}</b><div class="dim">${a.date ? C.fmtDay(a.date, true) : a.desc}</div>${a.date ? '' : `<div class="bar"><i style="width:${a.now / a.n * 100}%"></i></div>`}</div></div>`).join('')}</div></section>`;
    },
    kibic: () => k.V.kibic(),
  };
};

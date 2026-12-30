/* Pompki: czysta logika bez ekranu i bez sieci (daty, sumy, serie, rekordy, treści powiadomień, import). Testy: test/core.test.js */
(function (root) {
  const MIES = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
  const MIES_D = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
  const MIES_S = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
  const DNI = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
  const DNI_S = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];
  const pad = n => String(n).padStart(2, '0');

  // Dzień to zawsze tekst RRRR-MM-DD; rachunki w UTC, żeby zmiana czasu niczego nie przesunęła.
  const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const toU = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const fromU = d => d.toISOString().slice(0, 10);
  const addDays = (s, n) => { const d = toU(s); d.setUTCDate(d.getUTCDate() + n); return fromU(d); };
  const weekday = s => (toU(s).getUTCDay() + 6) % 7; // 0 = poniedziałek
  const weekStart = s => addDays(s, -weekday(s));
  const monthDays = m => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).getUTCDate(); };
  const addMonths = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return fromU(d).slice(0, 7); };
  const fmtDay = (s, year) => { const [y, m, d] = s.split('-').map(Number); return `${d} ${MIES_D[m - 1]}${year ? ' ' + y : ''}`; };
  const fmtMonth = m => `${MIES[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
  const fmtWeek = s => { const e = addDays(s, 6); return s.slice(0, 7) === e.slice(0, 7) ? `${+s.slice(8)}–${fmtDay(e)}` : `${fmtDay(s)} – ${fmtDay(e)}`; };
  const num = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  const plural = (n, a, b, c) => n === 1 ? a : (n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)) ? b : c;
  const pompki = n => `${num(n)} ${plural(n, 'pompka', 'pompki', 'pompek')}`;
  const pompkiB = n => `${num(n)} ${plural(n, 'pompkę', 'pompki', 'pompek')}`;
  const dni = n => `${num(n)} ${plural(n, 'dzień', 'dni', 'dni')}`;

  /** { dzień: suma } z listy serii; skasowane pomija. */
  function byDay(sets) {
    const o = {};
    for (const s of sets) if (!s.del && s.reps > 0) o[s.day] = (o[s.day] || 0) + s.reps;
    return o;
  }
  const sumRange = (days, a, b) => Object.keys(days).reduce((t, d) => d >= a && d <= b ? t + days[d] : t, 0);

  /** Seria dni z pompkami. Dzisiejszy dzień bez pompek jeszcze niczego nie przerywa. */
  function streak(days, today) {
    let d = days[today] ? today : addDays(today, -1), n = 0;
    while (days[d]) { n++; d = addDays(d, -1); }
    return n;
  }
  function longestStreak(days) {
    let best = { n: 0, end: null }, n = 0, prev = null;
    for (const d of Object.keys(days).sort()) {
      n = prev && addDays(prev, 1) === d ? n + 1 : 1; prev = d;
      if (n > best.n) best = { n, end: d };
    }
    return best;
  }

  /** Ranking dni, tygodni albo miesięcy; równe wyniki dzielą miejsce. */
  function ranking(days, kind) {
    const g = {};
    for (const d in days) { const k = kind === 'week' ? weekStart(d) : kind === 'month' ? d.slice(0, 7) : d; g[k] = (g[k] || 0) + days[d]; }
    const list = Object.entries(g).map(([key, sum]) => ({ key, sum })).sort((a, b) => b.sum - a.sum || (a.key < b.key ? 1 : -1));
    list.forEach((x, i) => { x.place = i && list[i - 1].sum === x.sum ? list[i - 1].place : i + 1; });
    return list;
  }

  const STREAKS = [3, 5, 7, 10, 14, 21, 30, 40, 50, 60, 75, 100, 150, 200, 250, 300, 365];
  const ACH = [
    ['day', 60, 'Sześćdziesiątka', '60 pompek jednego dnia'], ['day', 100, 'Setka', '100 pompek jednego dnia'], ['day', 150, 'Półtorej setki', '150 pompek jednego dnia'],
    ['streak', 3, 'Trzy dni z rzędu', 'Pompki 3 dni pod rząd'], ['streak', 7, 'Pełny tydzień', 'Pompki 7 dni pod rząd'], ['streak', 14, 'Dwa tygodnie', 'Pompki 14 dni pod rząd'], ['streak', 30, 'Miesiąc bez przerwy', 'Pompki 30 dni pod rząd'],
    ['week', 300, 'Mocny tydzień', '300 pompek w tygodniu'], ['month', 1000, 'Tysiąc w miesiącu', '1000 pompek w miesiącu'],
    ['total', 500, 'Pierwsze pięćset', '500 pompek łącznie'], ['total', 1000, 'Tysiąc', '1000 pompek łącznie'], ['total', 2500, 'Dwa i pół tysiąca', '2500 pompek łącznie'], ['total', 5000, 'Pięć tysięcy', '5000 pompek łącznie'], ['total', 10000, 'Dziesięć tysięcy', '10 000 pompek łącznie'],
  ];
  const YEAR = [5000, 10000, 15000, 20000]; // od 2027: na każdy rok od nowa
  function achievements(days, today = ymd()) {
    const ACHS = [...ACH]; for (let y = 2027; y <= +today.slice(0, 4); y++) for (const n of YEAR) ACHS.push(['y' + y, n, `${num(n)} w ${y}`, `${num(n)} pompek w ${y} roku`]);
    const got = {}, best = { day: 0, streak: 0, week: 0, month: 0, total: 0 };
    let total = 0, st = 0, prev = null; const w = {}, m = {}, sumY = {};
    for (const d of Object.keys(days).sort()) {
      const v = days[d]; total += v;
      st = prev && addDays(prev, 1) === d ? st + 1 : 1; prev = d;
      const wk = weekStart(d), mo = d.slice(0, 7); w[wk] = (w[wk] || 0) + v; m[mo] = (m[mo] || 0) + v;
      const now = { day: v, streak: st, week: w[wk], month: m[mo], total, ['y' + d.slice(0, 4)]: sumY[d.slice(0, 4)] = (sumY[d.slice(0, 4)] || 0) + v };
      for (const k in now) best[k] = Math.max(best[k] || 0, now[k]);
      ACHS.forEach(([k, n], i) => { if (!got[i] && now[k] >= n) got[i] = d; });
    }
    return ACHS.map(([kind, n, name, desc], i) => ({ kind, n, name, desc, date: got[i] || null, now: best[kind] || 0 }))
      .filter(a => a.date || !/^y/.test(a.kind) || a.kind === 'y' + today.slice(0, 4)); // z minionych lat zostają tylko zdobyte
  }
  /** Osiągnięcia zdobyte tym jednym dopisaniem: są po, nie było ich przed. */
  function earned(days, day, before, today) {
    const b = { ...days }; if (before > 0) b[day] = before; else delete b[day];
    const had = new Set(achievements(b, today).filter(a => a.date).map(a => a.name));
    return achievements(days, today).filter(a => a.date && !had.has(a.name));
  }

  const TXT = {
    ach: [(n, a, s, t, l) => `🏅 ${n} zdobywa: ${l}`],
    record: [(n, a) => `🏆 ${n}: nowy rekord, ${pompki(a)}!`, (n, a) => `🏆 Tego jeszcze nie było: ${pompki(a)} jednego dnia!`, (n, a) => `🏆 ${n} przebił sam siebie: ${a}!`],
    streak: [(n, a, s) => `🔥 ${n} ćwiczy już ${dni(s)} z rzędu!`, (n, a, s) => `🔥 ${dni(s)} pod rząd! ${n} nie odpuszcza`],
    goal: [(n, a) => `💪 Dzisiaj ${n} zrobił już ${a}!`, (n, a) => `💪 Cel na dziś odhaczony: ${pompki(a)}`, (n, a) => `💪 ${n} dowiózł. ${pompki(a)} na liczniku`, (n, a) => `💪 Jest! ${n} ma dzisiejsze ${a}`],
    total: [(n, a, s, t) => `🎯 ${n} ma już ${num(t)} pompek w tym roku!`],
    more: [(n, a) => `🚀 ${n} robi jeszcze! Już ${a}`, (n, a) => `🚀 Celu mu było mało: ${pompki(a)} i liczy dalej`, (n, a) => `🚀 ${n} się rozkręcił. Teraz ${a}`, (n, a) => `🚀 Kto go zatrzyma? ${pompki(a)} dzisiaj`],
    start: [(n, a) => `🙌 ${n} zaczął dzisiejsze pompki: ${a}`, (n, a) => `🙌 Pierwsze ${a} za nim. ${n} ćwiczy!`, (n, a) => `🙌 ${n} już na podłodze, ma ${a}`],
  };
  const KINDS = ['ach', 'record', 'streak', 'goal', 'total', 'more', 'start'];

  /**
   * Jedna wiadomość po dopisaniu pompek (z before na after). Kilka okazji naraz łączy w jedną: najważniejsza w tytule, reszta w treści.
   * days = sumy dni już PO dopisaniu. Zwraca null, gdy nie ma o czym pisać.
   */
  function message({ days, day, before, after, goal, name, on = {}, rnd = Math.random }) {
    if (after <= before) return null;
    const hit = {}, others = Object.keys(days).filter(d => d !== day);
    const prevBest = others.reduce((m, d) => Math.max(m, days[d]), 0);
    if (others.length >= 3 && before <= prevBest && after > prevBest) hit.record = `Poprzedni rekord: ${prevBest}.`;
    const st = streak(days, day);
    if (before === 0 && STREAKS.includes(st)) hit.streak = `To już ${dni(st)} z rzędu.`;
    if (before < goal && after >= goal) hit.goal = `Dzienny cel, ${pompki(goal)}, zrobiony.`;
    const y = day.slice(0, 4), tot = sumRange(days, y + '-01-01', y + '-12-31'), step = 500;
    const mile = Math.floor(tot / step) * step;
    if (mile > 0 && tot - (after - before) < mile) hit.total = `Pękło ${num(mile)} pompek w ${y} roku.`;
    if (before >= goal) hit.more = `Dołożył ${after - before}, to już ${after - goal} ponad cel.`;
    if (before === 0 && after < goal) hit.start = `Do celu zostało ${goal - after}.`;
    const got = on.ach === false ? [] : earned(days, day, before, day);
    if (got.length) {
      hit.ach = got.map(g => g.desc).join('. ') + '.';
      if (got.some(g => g.kind === 'streak')) delete hit.streak; // to samo innymi słowami
      if (got.some(g => /^(total|y)/.test(g.kind))) delete hit.total;
    }
    const list = KINDS.filter(k => hit[k] && on[k] !== false);
    if (!list.length) return null;
    const k = list[0], t = TXT[k][Math.floor(rnd() * TXT[k].length)];
    const rest = list.slice(1).map(x => hit[x]);
    if (k !== 'total' && k !== 'streak') rest.unshift(hit[k]);
    if (k === 'total' || k === 'streak') rest.push(`Dzisiaj: ${pompki(after)}.`);
    return { kind: k, title: t(name, after, st, mile, got.map(g => g.name).join(', ')).slice(0, 140), body: rest.join(' ').slice(0, 400), day, total: after };
  }

  /** Przypomnienie dla ćwiczącego; ten sam tekst liczy serwer (supabase/functions/pompki-push). Wariant zależy od dnia. */
  function remind({ slot, day, done, goal, streak }) {
    const left = goal - done, i = Math.round(toU(day) / 864e5), pick = a => a[i % a.length], n = Math.max(1, Math.ceil(left / 20)), ser = n === 1 ? 'Jedna seria' : `${n} ${plural(n, 'seria', 'serie', 'serii')} po ${Math.ceil(left / n)}`;
    if (slot === 'start') return { title: pick(['Dobra pora na pierwsze pompki', 'Podłoga czeka', 'Zacznij od dziesięciu', 'Pompki na dziś: jeszcze zero']),
      body: (streak > 1 ? `Masz ${dni(streak)} z rzędu, dołóż dzisiejszy. ` : pick(['Pierwsza seria jest najtrudniejsza, potem idzie samo. ', 'Minuta teraz i wieczorem będzie luźniej. ', 'Wystarczy zacząć, reszta się dokręci. '])) + `Cel na dziś: ${goal}.` };
    return { title: left <= 10 ? `Tylko ${left} do celu!` : `Do celu ${plural(left, 'została', 'zostały', 'zostało')} ${pompki(left)}`,
      body: done ? `${pick(['Jesteś już w połowie roboty, dokończ to.', 'Szkoda zostawić to tak blisko.', 'Tyle już zrobiłeś, domknij dzień.'])} ${ser} i masz ${goal}.`.replace('Jesteś już w połowie roboty', done * 2 >= goal ? 'Więcej niż połowa za Tobą' : 'Początek już masz')
        : `${streak > 1 ? `${dni(streak)} z rzędu wisi na włosku.` : pick(['Dzień jeszcze się nie skończył.', 'Jeszcze zdążysz.', 'Wieczór to też dobra pora.'])} ${ser} i cel zrobiony.` };
  }

  /** Wiersze wklejone z arkusza: „5 sty 2026⇥40”, „05.01.2026;40”, „2026-01-05,40”. */
  function parseImport(text) {
    const rows = [], bad = [];
    for (const line of String(text).split(/\r?\n/)) {
      const t = line.trim(); if (!t) continue;
      let m, y, mo, d;
      if ((m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) [, y, mo, d] = m.map(Number);
      else if ((m = t.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/))) [, d, mo, y] = m.map(Number);
      else if ((m = t.match(/(\d{1,2})\s+([a-ząćęłńóśźż]{3,})\.?\s+(\d{4})/i))) {
        d = +m[1]; y = +m[3]; const s = m[2].toLowerCase(); mo = MIES_S.findIndex(x => s.startsWith(x)) + 1 || (s.startsWith('maj') || s.startsWith('maja') ? 5 : 0);
      }
      const rest = m ? t.replace(m[0], ' ').replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ') : '';
      const n = rest.match(/\d+/);
      const ok = m && n && mo >= 1 && mo <= 12 && d >= 1 && d <= monthDays(`${y}-${pad(mo)}`) && +n[0] > 0 && +n[0] <= 5000;
      if (ok) rows.push({ day: `${y}-${pad(mo)}-${pad(d)}`, reps: +n[0] });
      else if (/\d/.test(t)) bad.push(t);
    }
    return { rows, bad };
  }

  root.Core = { MIES, MIES_S, DNI, DNI_S, KINDS, pad, ymd, addDays, weekday, weekStart, monthDays, addMonths, fmtDay, fmtMonth, fmtWeek, num, plural, pompki, pompkiB, dni, byDay, sumRange, streak, longestStreak, ranking, achievements, earned, message, remind, parseImport };
})(typeof window === 'undefined' ? globalThis : window);

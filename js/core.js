/* Pompki: czysta logika bez ekranu i bez sieci (daty, sumy, serie, rekordy, treści powiadomień, import). Testy: test/core.test.js */
(function (root) {
  const MIES = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
  const MIES_W = ['w styczniu', 'w lutym', 'w marcu', 'w kwietniu', 'w maju', 'w czerwcu', 'w lipcu', 'w sierpniu', 'we wrześniu', 'w październiku', 'w listopadzie', 'w grudniu'];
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
  const cap = t => t[0].toUpperCase() + t.slice(1);
  const dni = n => `${num(n)} ${plural(n, 'dzień', 'dni', 'dni')}`;

  /** { dzień: suma } z listy serii; skasowane pomija. */
  function byDay(sets) {
    const o = {};
    for (const s of sets) if (!s.del && s.reps > 0) o[s.day] = (o[s.day] || 0) + s.reps;
    return o;
  }
  /** Dni, które liczą się do celu okresu: robocze i tyle weekendów, ile ćwiczący robił w ostatnich 4 tygodniach (8 z 8 = wszystkie). Kopia w bazie: pompki_plan. */
  function planDays(days, a, b) {
    let wd = 0, we = 0, done = 0; for (let d = a; d <= b; d = addDays(d, 1)) if (weekday(d) < 5) wd++; else we++;
    for (let i = 1; i <= 28; i++) { const d = addDays(a, -i); if (weekday(d) > 4 && days[d]) done++; }
    return wd + Math.floor(we * done / 8);
  }
  const weekGoal = (days, today, daily) => { const a = weekStart(today); return daily * planDays(days, a, addDays(a, 6)); };
  /** Cel miesiąca nie rośnie w trakcie, a co poniedziałek może zmaleć do: to, co jest, plus cel dnia razy pozostałe dni. */
  function monthGoal(days, today, daily) {
    const m = today.slice(0, 7), a = m + '-01', b = `${m}-${pad(monthDays(m))}`, w = weekStart(today), plan = daily * planDays(days, a, b);
    return w > a ? Math.min(plan, sumRange(days, a, addDays(w, -1)) + daily * planDays(days, w, b)) : plan;
  }
  /** Cel roku: start od 5000 (albo od zeszłego roku w dół do 2500). Pierwszego dnia miesiąca rośnie o próg 2500, jeśli dotychczasowe tempo na niego starcza,
      a spada, gdy nie da się już zdążyć celem dnia. W grudniu nie rośnie. up = {y, g}: cel podniesiony przez właściciela po zrobieniu. Kopia w bazie: pompki_year_goal. */
  function yearGoal(days, y, today, up, daily = 60) {
    const mine = up && +up.y === +y ? up.g : 0; if (y < 2027) return Math.max(2500, mine);
    const a = y + '-01-01', z = y + '-12-31', gap = (p, q) => Math.round((toU(q) - toU(p)) / 864e5), last = +today.slice(0, 4) > +y ? 12 : +today.slice(5, 7);
    let g = Math.max(5000, Math.floor(sumRange(days, y - 1 + '-01-01', y - 1 + '-12-31') / 2500) * 2500);
    for (let m = 1; m <= last; m++) {
      const f = `${y}-${pad(m)}-01`, done = sumRange(days, a, addDays(f, -1)), most = Math.max(100, Math.floor((done + daily * planDays(days, f, z)) / 100) * 100), next = (Math.floor(g / 2500) + 1) * 2500;
      if (m > 1 && m < 12 && next <= most && done * (gap(a, z) + 1) >= next * gap(a, f)) g = next;
      g = Math.min(g, most);
    }
    return Math.max(mine, g);
  }
  /** O ile można podnieść zrobiony cel roku, żeby dało się zdążyć: tempo z 30 dni (co najmniej 15, najwyżej cel dnia) razy dni do końca. */
  function raiseTo(days, y, today, goal, daily) {
    const sum = sumRange(days, y + '-01-01', y + '-12-31'), left = Math.round((toU(y + '-12-31') - toU(today)) / 864e5) + 1, avg = sumRange(days, addDays(today, -29), today) / 30;
    return Math.floor((Math.max(sum, goal) + Math.max(50, Math.min(daily, Math.max(15, avg)) * left)) / 50) * 50;
  }
  /** Czy następny poziom osiągnięcia jest jeszcze realny w left dni (z dzisiejszym). Dzień, który już się policzył, drugi raz nie liczy się do dni ani do serii. Sumy: do półtora celu dziennie, bo na finiszu da się więcej. */
  function canReach(b, left, daily, days, today) {
    const now = days[today] || 0, n = b.next - b.v, free = min => left - (now >= min ? 1 : 0), more = d => daily * d * 1.5, from = b.per === 'month' ? today.slice(0, 7) : b.per === 'year' ? today.slice(0, 4) : '';
    if (b.stat === 'day') return b.next <= daily * 1.5;
    if (b.stat === 'sum') return n <= more(left);
    if (b.stat === 'week') { const w = weekStart(today); return b.next <= Math.max(more(left - 7 + weekday(today)), Object.keys(days).filter(d => d >= w && d <= today && d.startsWith(from)).reduce((t, d) => t + days[d], 0) + more(Math.min(left, 7 - weekday(today)))); }
    if (b.stat === 'streak') { let run = 0, d = now ? today : addDays(today, -1); while (days[d] && d.startsWith(from)) { run++; d = addDays(d, -1); } return b.next <= run + free(1); }
    return n <= free({ days: 1, hit: 60, hun: 100 }[b.stat]);
  }
  /** 100 ostatnich wiadomości, a te z reakcją dłużej, bo ich ikonki widać przy seriach w historii. */
  const keepEvents = l => { let n = 0; return l.filter((e, i) => i < 100 || e.dirty || e.reactDirty || (e.react && ++n <= 500)); };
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
  const LV = ['', 'brąz', 'srebro', 'złoto', 'diament'];
  /**
   * Osiągnięcia w turach: miesięczne zerują się 1. dnia miesiąca, roczne 1 stycznia, „all” nigdy.
   * [id, tura, nazwa, co liczy, progi brąz/srebro/złoto(/diament), opis progu]. Setki i cel liczą stałe 100 i 60, żeby zmiana celu nie ruszała historii.
   */
  const FAM = [
    ['msum', 'month', 'Suma miesiąca', 'sum', [300, 600, 1000], n => `${pompki(n)} w miesiącu`],
    ['mdays', 'month', 'Regularność', 'days', [8, 14, 20], n => `pompki w ${n} dniach miesiąca`],
    ['mhit', 'month', 'Dni po 60', 'hit', [4, 8, 15], n => `${dni(n)} z co najmniej 60 pompkami`],
    ['mstr', 'month', 'Seria w miesiącu', 'streak', [3, 5, 10], n => `${dni(n)} z rzędu`],
    ['ysum', 'year', 'Suma roku', 'sum', [2500, 5000, 10000, 20000], n => `${pompki(n)} w roku`],
    ['yday', 'year', 'Rekord dnia', 'day', [60, 100, 150, 200], n => `${pompki(n)} jednego dnia`],
    ['ywk', 'year', 'Rekord tygodnia', 'week', [200, 300, 420, 600], n => `${pompki(n)} w tygodniu`],
    ['ystr', 'year', 'Długa seria', 'streak', [7, 14, 30, 60], n => `${dni(n)} z rzędu`],
    ['yhun', 'year', 'Klub setki', 'hun', [1, 5, 15, 30], n => `${dni(n)} z co najmniej 100 pompkami`],
    ['asum', 'all', 'Wszystkie pompki', 'sum', [1000, 5000, 15000, 50000], n => `${pompki(n)} łącznie`],
    ['aday', 'all', 'Dni na podłodze', 'days', [50, 150, 365, 1000], n => `${dni(n)} z pompkami`],
  ].map(([id, per, name, stat, lv, desc]) => ({ id, per, name, stat, lv, desc }));
  const tier = (v, lv) => lv.filter(n => v >= n).length;
  const keyOf = (per, day) => per === 'month' ? day.slice(0, 7) : per === 'year' ? day.slice(0, 4) : '';

  /** Osiągnięcia jednej tury (np. month, „2026-12”): poziom, wynik, następny próg i dzień zdobycia. */
  function badges(days, per, key) {
    const s = { sum: 0, days: 0, hit: 0, hun: 0, day: 0, week: 0, streak: 0 }, wk = {}, fam = FAM.filter(f => f.per === per), t = fam.map(() => 0), at = fam.map(() => null);
    let run = 0, prev = null;
    for (const d of Object.keys(days).filter(x => x.startsWith(key)).sort()) {
      const v = days[d], w = weekStart(d); run = prev && addDays(prev, 1) === d ? run + 1 : 1; prev = d; wk[w] = (wk[w] || 0) + v;
      s.sum += v; s.days++; if (v >= 60) s.hit++; if (v >= 100) s.hun++; s.day = Math.max(s.day, v); s.week = Math.max(s.week, wk[w]); s.streak = Math.max(s.streak, run);
      fam.forEach((f, i) => { const n = tier(s[f.stat], f.lv); if (n > t[i]) { t[i] = n; at[i] = d; } });
    }
    return fam.map((f, i) => ({ ...f, v: s[f.stat], tier: t[i], date: at[i], next: f.lv[t[i]] || null }));
  }
  /** Ile razy zdobyty każdy poziom: { id: [0, brązy, srebra, złota, diamenty] } po wszystkich turach o kluczu zaczynającym się od pre. */
  function tally(days, per, pre = '') {
    const o = {}; for (const f of FAM) if (f.per === per) o[f.id] = [0, 0, 0, 0, 0];
    for (const k of new Set(Object.keys(days).filter(d => d.startsWith(pre)).map(d => keyOf(per, d)))) for (const b of badges(days, per, k)) if (b.tier) o[b.id][b.tier]++;
    return o;
  }
  const medals = days => ['month', 'year', 'all'].reduce((n, p) => n + Object.values(tally(days, p)).reduce((a, x) => a + x.reduce((c, v) => c + v, 0), 0), 0);
  /** Poziomy zdobyte tym jednym dopisaniem; kilka naraz w tym samym osiągnięciu = tylko najwyższy. */
  function earned(days, day, before) {
    const b = { ...days }; if (before > 0) b[day] = before; else delete b[day];
    return ['month', 'year', 'all'].flatMap(per => {
      const k = keyOf(per, day), had = badges(b, per, k);
      return badges(days, per, k).filter((x, i) => x.tier > had[i].tier).map(x => ({ ...x, label: `${x.name}, ${LV[x.tier]}`, text: x.desc(x.lv[x.tier - 1]), times: per === 'month' ? tally(days, per, day.slice(0, 4))[x.id][x.tier] : 0 }));
    });
  }

  const TXT = {
    ach: [(n, a, s, t, l) => `🏅 ${n} zdobywa: ${l}`],
    record: [(n, a) => `🏆 ${n}: nowy rekord, ${pompki(a)}!`, (n, a) => `🏆 Tego jeszcze nie było: ${pompki(a)} jednego dnia!`, (n, a) => `🏆 ${n} przebił sam siebie: ${a}!`],
    streak: [(n, a, s) => `🔥 ${n} ćwiczy już ${dni(s)} z rzędu!`, (n, a, s) => `🔥 ${dni(s)} pod rząd! ${n} nie odpuszcza`],
    goal: [(n, a) => `💪 Dzisiaj ${n} zrobił już ${a}!`, (n, a) => `💪 Cel na dziś odhaczony: ${pompki(a)}`, (n, a) => `💪 ${n} dowiózł. ${pompki(a)} na liczniku`, (n, a) => `💪 Jest! ${n} ma dzisiejsze ${a}`],
    total: [(n, a, s, t) => `🎯 ${n} ma już ${num(t)} pompek w tym roku!`],
    more: [(n, a) => `🚀 ${n} robi jeszcze! Już ${a}`, (n, a) => `🚀 Celu mu było mało: ${pompki(a)} i liczy dalej`, (n, a) => `🚀 ${n} się rozkręcił. Teraz ${a}`, (n, a) => `🚀 Kto go zatrzyma? ${pompki(a)} dzisiaj`],
    chal: [(n, a, s, t, l, c) => c.over ? `🎉 Wyzwanie ukończone: ${dni(c.tot)}!` : `🎁 Wyzwanie: ${c.done} z ${c.tot} dni`],
    set: [(n, a) => `💪 ${n} dołożył serię, ma już ${a}`, (n, a) => `💪 Kolejna seria! ${n} jest na ${a}`, (n, a) => `💪 ${n} pcha dalej: ${a}`],
    start: [(n, a) => `🙌 ${n} zaczął dzisiejsze pompki: ${a}`, (n, a) => `🙌 Pierwsze ${a} za nim. ${n} ćwiczy!`, (n, a) => `🙌 ${n} już na podłodze, ma ${a}`],
  };
  const KINDS = ['chal', 'ach', 'record', 'streak', 'goal', 'total', 'more', 'start', 'set'];

  /**
   * Jedna wiadomość po dopisaniu pompek (z before na after). Kilka okazji naraz łączy w jedną: najważniejsza w tytule, reszta w treści.
   * days = sumy dni już PO dopisaniu. Zwraca null, gdy nie ma o czym pisać.
   */
  /** Zaczepne zdania do żony przy zwykłych seriach. Idą jak karty z talii: żadne nie wraca, dopóki nie wyjdą wszystkie. */
  const FLIRT = {
    set: n => [`${n} dzielnie ćwiczy klatę. Ma nadzieję, że z czasem będzie Ci się podobać.`, 'Klata rośnie powoli, ale konsekwentnie. Zostań w pobliżu.', 'To wszystko z myślą o Tobie. No dobrze, trochę też o lustrze.', 'Podobno mięśnie najlepiej rosną, gdy ktoś je podziwia.',
      `${n} właśnie wstał z podłogi. Lekko czerwony, bardzo dumny.`, 'Koszulki jeszcze pasują. Jeszcze.', 'Przygotuj się: niedługo będzie prosił, żebyś dotknęła bicepsa.', 'Za kilka tygodni słoiki będą się same poddawać.', `${n} twierdzi, że już widać różnicę. Bądź miła i przytaknij.`,
      'Ręce trochę drżą, ale do przytulania się nadają.', 'Jeszcze trochę i będzie Cię nosił na rękach. Dosłownie.', 'Superbohater w trakcie produkcji, prosimy o cierpliwość.', 'Z każdą serią trochę łatwiej Cię podnieść.', `${n} ćwiczy, a podłoga zna go już po imieniu.`,
      'Nagrodą za tę serię może być całus. To tylko propozycja.', 'Plan jest prosty: silne ramiona, a w nich Ty.', 'Słychać było stęknięcia, ale to z miłości do sportu. I do Ciebie.', 'Klata w budowie. Zwiedzanie po uzgodnieniu.', `${n} pyta, czy wolisz go z przodu, czy z profilu.`, 'Efekty do obejrzenia na żywo, w domu.',
      'Pot, wysiłek i jedna myśl: może zauważy.', 'Latem na plaży podziękujesz sobie za wspieranie.', 'Udaje, że go nic nie boli. Nie psuj mu tego.', 'Mięśnie są jak kwiaty: rosną lepiej, gdy się do nich mówi coś miłego.', 'Silniejszy niż godzinę temu. Naukowo niepotwierdzone, ale on tak czuje.',
      `Gdyby pompki były kwiatami, ${n} niósłby Ci już cały bukiet.`, 'Twarda klata, miękkie serce.', 'Jedno serduszko od Ciebie działa jak dodatkowe dziesięć pompek.', 'Właśnie odpoczywa na dywanie i udaje, że tak miało być.', 'Ambicja jest, forma dogania.'],
    start: n => [`${n} zszedł na podłogę i to z własnej woli.`, 'Rozgrzewka przed byciem jeszcze przystojniejszym.', 'Dziś też nie zapomniał o klacie.', 'Pierwsza seria za nim. Trzymaj kciuki, żeby wstał też do następnej.', 'Robi to dla zdrowia. I żebyś miała na co popatrzeć.', `${n} melduje: zaczęte. Prosi o dyskretny podziw.`, 'Podłoga już wie, że dziś nie odpuści.', 'Najtrudniejsze było odłożyć telefon. Reszta to już tylko pompki.'],
    more: n => ['Cel był dawno, ale on się rozkręcił.', `${n} chyba chce zrobić na Tobie wrażenie.`, 'Nikt go nie prosił, a on dalej ćwiczy. Dla Ciebie warto.', 'Ponad plan. Należy mu się co najmniej jedno spojrzenie z podziwem.', 'Tyle klaty jeden dzień może nie pomieścić.', 'Popisuje się. I dobrze mu idzie.', 'Dziś ramiona gratis do przytulania.', 'Jutro będzie narzekał na zakwasy. Udawaj, że współczujesz.'],
    goal: n => ['Na dziś masz w domu oficjalnie silnego mężczyznę.', `${n} prosi o oklaski, najlepiej na stojąco.`, 'Klata dostała swoje. Teraz kolej na komplement.', 'Można go dziś przytulić mocniej niż zwykle, wytrzyma.', 'Zadanie wykonane, mina bardzo zadowolona.', 'Obietnica dotrzymana. Taki mąż to skarb.', 'Reszta dnia należy już do Ciebie.', 'Wszystkie pompki na miejscu. Mąż do odbioru z podłogi.'],
  };
  /** used = pamięć talii w telefonie; bez niej losuje zwyczajnie. */
  function draw(list, key, used, rnd) {
    let l = list.map((_, i) => i); if (used) { const free = l.filter(i => !used.includes(key + i)); if (free.length) l = free; else { const last = used.filter(x => x.replace(/\d+$/, '') === key).pop(); used.splice(0, used.length, ...used.filter(x => x.replace(/\d+$/, '') !== key)); if (l.length > 1) l = l.filter(i => key + i !== last); } }
    const i = l[Math.floor(rnd() * l.length)]; used?.push(key + i); return list[i];
  }

  function message({ days, day, before, after, goal, name, on = {}, ch = null, len, dow, rnd = Math.random, used = null }) {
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
    const got = on.ach === false ? [] : earned(days, day, before);
    if (got.length) {
      hit.ach = cap(got.map(g => g.text).join(', ')) + '.';
      if (got.some(g => g.stat === 'streak')) delete hit.streak; // to samo innymi słowami
      if (got.some(g => g.stat === 'sum')) delete hit.total;
    }
    if (before < goal && after < goal && before > 0) hit.set = `Dołożył ${after - before}. Do celu zostało ${goal - after}.`;
    // wyzwanie: 10., 20. i ostatni dzień, liczone przy pierwszej serii dnia
    const c = ch && before === 0 ? challenge(days, ch, day, len, dow) : null;
    if (c?.on && !c.free && (c.done && c.done < c.tot && (c.tot < 20 ? c.done === Math.ceil(c.tot / 2) : c.done % 10 === 0) || c.over)) hit.chal = c.over ? 'Nagroda czeka na otwarcie.' : `Zostało ${dni(c.tot - c.nr)}.`;
    const each = { start: 'set', more: 'set', chal: 'ach' }, list = KINDS.filter(k => hit[k] && on[each[k] || k] !== false);
    if (!list.length) return null;
    const k = list[0], t = draw(TXT[k], 'T' + k, used, rnd);
    const rest = list.slice(1).map(x => hit[x]);
    if (k !== 'total' && k !== 'streak') rest.unshift(hit[k]);
    if (k === 'total' || k === 'streak') rest.push(`Dzisiaj: ${pompki(after)}.`);
    if (FLIRT[k]) rest.unshift(draw(FLIRT[k](name), 'F' + k, used, rnd));
    return { kind: k, title: t(name, after, st, mile, got.map(g => g.label).join('; '), c).slice(0, 140), body: rest.join(' ').slice(0, 400), day, total: after };
  }

  /** Dni tygodnia wyzwania: bit 0 = poniedziałek, 127 = codziennie. */
  const dowTxt = w => w === 127 ? 'codziennie' : w === 31 ? 'od poniedziałku do piątku' : w === 96 ? 'w weekendy' : ['pn', 'wt', 'śr', 'czw', 'pt', 'sob', 'nd'].filter((_, i) => w >> i & 1).join(', ');
  /**
   * Wyzwanie: len dni od startu, ćwiczenia w dni z maski dow; pozostałe są wolne i niczego nie przerywają. Kopia w bazie: pompki_ch.
   * tot = dni ćwiczeń, start/end = pierwszy i ostatni z nich, nr = który trwa, done = zrobione, miss = opuszczone, free = dziś wolne,
   * spare = dni ratunkowe (poniżej 7 dni ćwiczeń żaden, potem jeden na każde pełne 30, co najmniej 1), over = ukończone, lost = opuszczonych więcej niż spare.
   */
  function challenge(days, from, today, len = 30, dow = 127) {
    const req = d => !!(dow >> weekday(d) & 1), l = [], miss = []; for (let i = 0, d = from; i < len; i++, d = addDays(d, 1)) if (req(d)) l.push(d);
    const tot = l.length, start = l[0], end = l[tot - 1], done = l.filter(d => days[d]).length, nr = l.filter(d => d <= today).length; for (const d of l) if (d < today && !days[d]) miss.push(d);
    const spare = tot < 7 ? 0 : Math.max(1, Math.floor(tot / 30)), lost = miss.length > spare, on = today >= start && today <= end;
    return { start, end, len, tot, spare, nr, wait: today < start ? Math.round((toU(start) - toU(today)) / 864e5) : 0, on, free: on && !req(today), req, done, miss, lost, over: !lost && done >= tot - spare && (!!days[end] || today > end) };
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

  root.Core = { FLIRT, MIES, MIES_S, MIES_W, DNI, DNI_S, pad, ymd, addDays, weekday, weekStart, monthDays, addMonths, fmtDay, fmtMonth, fmtWeek, num, plural, pompki, dni, byDay, sumRange, keepEvents, planDays, weekGoal, monthGoal, yearGoal, raiseTo, canReach, streak, longestStreak, ranking, LV, badges, tally, medals, earned, cap, message, challenge, dowTxt, remind, parseImport };
})(typeof window === 'undefined' ? globalThis : window);

/* Pompki: ekrany. Stan w localStorage, każda zmiana od razu zapisana; chmura (cloud.js) dosyła resztę. */
{
const C = Core, KEY = 'pompki-state', $ = s => document.querySelector(s), DEMO = !!APP_CONFIG.demo;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const blank = () => ({ v: 1, role: 'owner', sets: [], events: [], pend: null, meta: {}, cfg: { name: 'Krzysztof', fan: 'Julia', goal: 60, on: {}, sound: true, r1: '14:00', r2: '20:00' } });
const today = () => C.ymd();
let S = blank(), D = {}, tab = 'dzis', per = 'month', at = today(), rank = 'day', sel = today(), flushT = 0, netTxt = '', installEv = null, pushState = '';
try { const r = JSON.parse(localStorage.getItem(KEY)); if (r?.v === 1) S = { ...S, ...r, cfg: { ...S.cfg, ...r.cfg } }; else if (DEMO) seed(); } catch (_) { if (DEMO) seed(); }
/* PC = mysz (bez licznika nosem), DESK = PC z oknem od 900 px: osobny układ całej aplikacji (js/desk.js, css/desk.css) */
const mPC = matchMedia('(hover:hover) and (pointer:fine)'), PC = () => mPC.matches; let DESK = false;
function layout() {
  const was = DESK, H = document.documentElement; DESK = PC() && innerWidth >= 900; H.classList.toggle('desk', DESK);
  // duży monitor: ten sam układ komputerowy w większej skali, żeby nie był mały na środku
  const z = DESK && innerWidth >= 1700 && innerHeight >= 880 ? Math.min(1.9, innerWidth / 1440, innerHeight / 800) : 1;
  H.style.setProperty('--z', z.toFixed(3)); return was !== DESK;
}
layout();
const calc = () => { D = C.byDay(S.sets); };
function save() { calc(); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { if (!DEMO) toast('Telefon nie pozwala zapisać danych. Sprawdź wolne miejsce.'); } }
const fan = () => S.role === 'fan';

/* --- podgląd: styczeń i luty z Twoich zrzutów, grudzień wymyślony --- */
function seed() {
  const t = today(), y = '2026-', real = { '01-05': 40, '01-07': 60, '01-08': 20, '01-22': 10, '01-30': 10, '02-09': 50, '02-10': 40, '02-13': 30, '02-15': 20, '02-16': 75, '02-17': 65, '02-18': 25, '02-19': 65 };
  for (const d in real) S.sets.push({ id: uid(), day: y + d, reps: real[d], at: 0 });
  [[1, [20, 20, 25]], [2, [20, 20, 20]], [3, [15, 20]], [4, [20, 20, 20, 10]], [6, [20, 15]], [8, [20, 20, 20]], [9, [10, 15]], [12, [20, 20]], [13, [20, 20, 20]], [16, [15]]].forEach(([n, l]) => l.forEach((r, i) => S.sets.push({ id: uid(), day: C.addDays(t, -n), reps: r, at: new Date(C.addDays(t, -n) + 'T08:12:00').getTime() + i * 95 * 6e4, demo: true })));
  const all = S.sets.filter(s => s.demo).sort((a, b) => a.at - b.at), done = S.sets.filter(s => !s.demo); let k = 0;
  for (const s of all) { const b = C.byDay(done)[s.day] || 0; done.push(s); const m = C.message({ days: C.byDay(done), day: s.day, before: b, after: b + s.reps, goal: 60, name: 'Krzysztof', rnd: () => (k++ * .37) % 1 }); if (m) S.events.unshift({ ...m, id: uid(), at: s.at, react: k % 3 === 0 ? 'heart' : k % 4 === 0 ? 'fire' : null, demo: true }); }
}

/* --- zapis --- */
function add(reps, day = today(), quiet) {
  reps = Math.min(5000, Math.round(reps)); if (!(reps > 0) || fan()) return;
  const s = { id: uid(), day, reps, at: day === today() ? Date.now() : 0, upd: Date.now(), dirty: true };
  if (day === today()) {
    if (S.pend && S.pend.day !== day) flush();
    S.pend = S.pend || { day, before: D[day] || 0 };
    clearTimeout(flushT); flushT = setTimeout(flush, 8000); // chwila na „Cofnij” i na kilka szybkich dotknięć: jedna wiadomość zamiast trzech
  }
  const was = D[day] || 0; S.sets.push(s); save(); render(); Cloud.sync(); buzz(35);
  const got = C.earned(D, day, was);
  if (got.length) { medal(got); if (!quiet) snd('record'); quiet = true; }
  if (day === today()) { if (D[day] >= S.cfg.goal || !was) clearNudge(); anim(2); if (!quiet) party(was, D[day]); }
  toast(`Zapisane: ${C.pompki(reps)}${was < S.cfg.goal && D[day] >= S.cfg.goal && day === today() ? '. Cel na dziś zrobiony!' : ''}`, 'Cofnij', () => change(s.id, 0), 'set');
}
/** Zrobione pompki zdejmują nieaktualne przypomnienie z paska telefonu. */
const clearNudge = () => navigator.serviceWorker?.getRegistration?.().then(r => r?.getNotifications({ tag: 'pompki-remind' })).then(l => l?.forEach(n => n.close())).catch(() => {});
function change(id, reps, day) {
  const s = S.sets.find(x => x.id === id); if (!s) return;
  if (reps > 0) s.reps = Math.min(5000, reps); else s.del = true;
  if (day) s.day = day;
  s.upd = Date.now(); s.dirty = true; save(); render(); Cloud.sync();
}
/** Wiadomość do kibica: liczona z tego, co zostało po ewentualnym cofnięciu. */
function flush() {
  clearTimeout(flushT); const p = S.pend; if (!p) return; S.pend = null;
  const m = C.message({ days: D, day: p.day, before: p.before, after: D[p.day] || 0, goal: S.cfg.goal, name: S.cfg.name, on: S.cfg.on });
  if (m) {
    S.events.unshift({ ...m, id: uid(), at: Date.now(), dirty: Cloud.enabled }); S.events.length = Math.min(S.events.length, 100);
    if (DEMO) note(m); else if (Cloud.user() && S.meta.fans) toast(`${S.cfg.fan} dostanie wiadomość`, '', null, 'sent');
  }
  save(); if (m) render(); Cloud.sync();
}
addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else { render(); Cloud.sync(); } });

/* --- drobne --- */
const tt = {};
function toast(html, btn, fn, id = 'x', ms = 6000) {
  tt[id]?.remove(); const e = document.createElement('div'); e.innerHTML = `<div>${html.startsWith('<') ? html : esc(html)}</div>${btn ? `<button>${esc(btn)}</button>` : ''}`;
  if (btn) e.querySelector('button').onclick = () => { e.remove(); fn(); };
  // popover otwarty na nowo jest nad otwartym oknem
  const T = $('#toast'); T.append(e); try { T.hidePopover(); T.showPopover(); } catch (_) {} tt[id] = e; setTimeout(() => e.remove(), ms);
}
const note = m => toast(`<small>Tak to zobaczy ${esc(S.cfg.fan)}</small><br>${esc(m.title)}<p>${esc(m.body)}</p>`, '', null, 'note', 8000);
/* Dźwięki jak w badmintonie: główny wyłącznik tylko wyszarza grupy i nie rusza ich ustawień; włączenie grupy włącza też główny. */
const SND = [['count', 'Licznik pompek', 'Każda pompka i co dziesiąta', 'rep'], ['click', 'Przyciski', 'Przyciski i przełączniki', 'tap'], ['win', 'Gratulacje i powiadomienia', 'Cel, rekord, osiągnięcie, przypomnienie', 'goal']];
const SNDOF = { rep: 'count', ten: 'count', tap: 'click', on: 'click', off: 'click', goal: 'win', record: 'win', ding: 'win' };
const sOn = g => S.cfg.snd?.[g] !== false, snd = k => sfx(k, S.cfg.sound && sOn(SNDOF[k]));
const buzz = ms => { if (S.cfg.vib !== false) navigator.vibrate?.(ms); };
/** Okazja do świętowania po przejściu z a na b pompek dzisiaj. */
function party(a, b) { const o = Object.keys(D).filter(d => d !== today()), best = Math.max(0, ...o.map(d => D[d])); if (o.length >= 3 && a <= best && b > best) snd('record'); else if (a < S.cfg.goal && b >= S.cfg.goal) snd('goal'); else return false; return true; }

/* --- pływające reakcje jak w badmintonie; warstwa popover jest też nad licznikiem na żywo --- */
let liveAt = 0;
function floatUp(k, who = '') {
  if (document.hidden || !RE[k]) return; const F = $('#float');
  try { if (!F.childElementCount) { F.hidePopover(); F.showPopover(); } } catch (_) {}
  const put = (e, ms) => { F.append(e); setTimeout(() => { e.remove(); if (!F.childElementCount) try { F.hidePopover(); } catch (_) {} }, ms); };
  for (let i = 0; i < 6 && F.childElementCount < 44; i++) {
    const e = document.createElement('span'), side = Math.random() < .5 ? 2 + Math.random() * 24 : 72 + Math.random() * 20, w = Math.random() * .7;
    e.textContent = RE[k]; e.style.cssText = `left:${side}%;--s:${(.8 + Math.random() * .6).toFixed(2)};--dx:${(Math.random() * 60 - 30).toFixed(0)}px;animation-delay:${w.toFixed(2)}s`; put(e, 2500 + w * 1000);
  }
  if (who) { F.querySelector('b')?.remove(); const b = document.createElement('b'); b.textContent = `${who} ${RE[k]}`; put(b, 3000); }
}
/** Reakcje, które przyszły, gdy aplikacja była zamknięta: wypływają raz przy otwarciu. */
function catchUp() {
  if (fan() || document.hidden) return; let n = 0;
  for (const e of S.events) if (e.react && e.fl !== e.react) { if (e.fl !== 0 && Date.now() - e.at < 48 * 36e5 && n < 3 && Date.now() - liveAt > 6000) setTimeout(floatUp, 700 * n++, e.react, S.cfg.fan); e.fl = e.react; }
  save();
}

/* --- postać: p = 0 ręce proste, 1 przy ziemi --- */
function figure(p) {
  const G = 168, F = [88, G - 8], L = 196, h = 104 - 70 * p, th = Math.asin((h - 8) / L), dir = [Math.cos(th), -Math.sin(th)], nor = [Math.sin(th), Math.cos(th)];
  const on = (t, o) => [F[0] + dir[0] * L * t + nor[0] * o, F[1] + dir[1] * L * t + nor[1] * o].map(v => v.toFixed(1)).join(' ');
  const sh = [F[0] + dir[0] * L, F[1] + dir[1] * L], H = [287, G - 4], a = 53, dx = H[0] - sh[0], dy = H[1] - sh[1], q = Math.hypot(dx, dy), b = Math.sqrt(Math.max(0, a * a - q * q / 4));
  const el = [sh[0] + dx / 2 - dy / q * b, sh[1] + dy / 2 + dx / q * b], f = v => v.map(x => x.toFixed(1)).join(' ');
  return `<g style="fill:#fff8ee"><circle cx="${(sh[0] + dir[0] * 36).toFixed(1)}" cy="${(sh[1] + dir[1] * 36 - 5).toFixed(1)}" r="18"/><path d="M${on(1.03, -13)}C${on(1.1, -4)} ${on(1.06, 14)} ${on(.96, 15)}C${on(.8, 15)} ${on(.66, 9)} ${on(.55, 12)}L${on(0, 6)}L${on(0, -5)}L${on(.5, -12)}C${on(.7, -13)} ${on(.9, -17)} ${on(1.03, -13)}Z"/></g><g style="stroke:#fff8ee;fill:none"><path style="stroke:#1c1326;stroke-width:22" d="M${f(sh)}L${f(el)}L${f(H)}"/><path style="stroke:#fff8ee;stroke-width:15" d="M${f(sh)}L${f(el)}L${f(H)}h13"/><path style="stroke:#fff8ee;stroke-width:12" d="M${f(F)}l5 9"/></g>`;
}
let raf = 0;
function anim(n) {
  const g = $('#fig'); if (!g || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  cancelAnimationFrame(raf); const t0 = performance.now(), T = 620;
  const f = t => { const x = Math.max(0, t - t0) / T; if (!g.isConnected) return; g.innerHTML = figure(x >= n ? 0 : (1 - Math.cos(x * 2 * Math.PI)) / 2); if (x < n) raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f);
}

/* --- ekrany --- */
/** Zakładka „Dziś”: przed pierwszą pompką plus, potem pierścień rosnący z celem, a po celu pełne koło z ptaszkiem. */
const ring = () => {
  const n = D[today()] || 0, p = n / S.cfg.goal, base = '<circle cx="12" cy="12" r="8.5" stroke-width="3" opacity=".32"/>';
  if (p >= 1) return '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M7.8 12.300l2.900 2.900 5.500-6" style="stroke:var(--card)" stroke-width="2.6"/>';
  return base + (n ? `<circle cx="12" cy="12" r="8.5" stroke-width="3" pathLength="100" stroke-dasharray="${Math.max(3, p * 100).toFixed(1)} 100" transform="rotate(-90 12 12)"/>` : '<path d="M12 8.800v6.400M8.800 12h6.400"/>');
};
const I = { historia: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>', rekordy: '<path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4c0 3 1 5 4 5M16 6h4c0 3-1 5-4 5M12 14v4M8 20h8"/>', kibic: '<path d="M12 20S4 15 4 9.500A4 4 0 0 1 12 7a4 4 0 0 1 8 2.500C20 15 12 20 12 20z"/>' };
const TABS = [['dzis', 'Dziś'], ['historia', 'Historia'], ['rekordy', 'Rekordy'], ['kibic', 'Wiadomości']]; // ostatnia tylko u kibica
const LEFT = '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>', RIGHT = '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>', X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const hour = t => { const d = new Date(t); return `${d.getHours()}:${C.pad(d.getMinutes())}`; };
const bars = (list, goal, cls) => { const mx = Math.max(goal, 1, ...list.map(x => x.v)); const line = /wk/.test(cls) ? `<em style="bottom:calc(24px + ${(goal / mx * 72).toFixed(1)}%)"><u>cel ${goal}</u></em>` : ''; return `<div class="${cls}">${line}${list.map(x => `<button data-a="${x.a}" data-d="${x.d}" class="${x.v >= goal && x.v ? 'hit' : ''} ${x.now ? 'now' : ''}" aria-label="${esc(x.t)}: ${C.pompki(x.v)}">${x.v ? `<span class="n">${x.v}</span>` : ''}<i style="height:${(x.v / mx * 72).toFixed(1)}%"></i>${x.l}</button>`).join('')}</div>`; };
const weekList = w => Array.from({ length: 7 }, (_, i) => { const d = C.addDays(w, i); return { a: 'day', d, v: D[d] || 0, l: C.DNI_S[i], t: C.fmtDay(d), now: d === today() }; });

/** Przypomnienie na ekranie: od ustawionej godziny do końca dnia, dopóki jest co robić. */
function nudge() {
  const t = today(), n = D[t] || 0, g = S.cfg.goal, now = new Date(), hm = `${C.pad(now.getHours())}:${C.pad(now.getMinutes())}`, c = S.cfg;
  const slot = c.r2 && hm >= c.r2 && n < g ? 'goal' : c.r1 && hm >= c.r1 && !n ? 'start' : ''; if (!slot || fan() || DEMO) return '';
  const m = C.remind({ slot, day: t, done: n, goal: g, streak: C.streak(D, t) }); return `<div class="note nudge"><span><b>${m.title}</b>${m.body}</span></div>`;
}
/** Podpowiedź z danych: cel robi się za łatwy, gdy przez 3 tygodnie wychodzi w co najmniej 3 z 4 dni treningowych (i było ich minimum 8). */
function hint() {
  const t = today(), g = S.cfg.goal, d = Object.keys(D).filter(x => x > C.addDays(t, -22) && x < t), ok = d.filter(x => D[x] >= g).length;
  if (d.length < 8 || ok / d.length < .75 || (S.cfg.hint || '') > C.addDays(t, -14)) return '';
  return `<div class="note" style="margin-top:14px"><span>Cel ${g} zrobiony w ${ok} z ${d.length} ostatnich dni z pompkami. Podnieść na ${g + 5}?</span><button class="txt" data-a="nohint">Nie</button><button class="txt" data-a="raise">Tak</button></div>`;
}
const RE = { heart: '❤️', strong: '💪', yum: '😋', clap: '👏' };
const reBar = e => `<div class="re">${Object.entries(RE).map(([k, x]) => `<button data-a="react" data-id="${e.id}" data-k="${k}" aria-pressed="${e.react === k}" aria-label="Reakcja ${x}">${x}</button>`).join('')}</div>`;
const thanks = () => { const r = S.events.filter(e => e.react && C.ymd(new Date(e.at)) === today()); return r.length ? `<button class="thx" data-a="sent">${esc(S.cfg.fan)} reaguje: ${r.map(e => RE[e.react]).join(' ')}</button>` : ''; };
const PEN = '<svg class="pen" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19l1-4L16 5l3 3L9 18zM14 7l3 3"/></svg>';
/** Dyskretna droga do cofnięcia pomyłki: ostatni dzisiejszy zapis, a poprawianie i usuwanie dopiero w oknie. */
const lastRow = () => {
  const s = S.sets.filter(x => !x.del && x.day === today()).sort((a, b) => b.at - a.at)[0];
  return s ? `<p class="last">Ostatni zapis: ${s.reps}${s.at ? ' o ' + hour(s.at) : ''}<button data-a="edit" data-id="${s.id}">Popraw lub usuń</button></p>` : '';
};
const streakTxt = (st, n) => !st ? 'Zacznij nową serię dni' : n && st === 1 ? 'Pierwszy dzień serii' : C.dni(st) + ' z rzędu' + (n ? '' : ', nie przerwij');
const liveBtn = () => PC() ? '<button class="btn wide off" data-a="live" aria-disabled="true">Licz na żywo</button>' : '<button class="btn go wide" data-a="live">Licz na żywo</button>';
function calGrid(m, cls = '', pick = '') { const t = today(), g = S.cfg.goal; return `<div class="cal ${cls}">${C.DNI_S.map(x => `<span>${x}</span>`).join('')}${'<span></span>'.repeat(C.weekday(m + '-01'))}${Array.from({ length: C.monthDays(m) }, (_, i) => { const d = `${m}-${C.pad(i + 1)}`, v = D[d] || 0; return `<button data-a="day" data-d="${d}" class="${v ? v >= g ? 'l3' : v >= g / 2 ? 'l2' : 'l1' : ''} ${d === t ? 'now' : ''} ${d === pick ? 'pick' : ''}" ${d > t ? 'disabled' : ''} aria-label="${C.fmtDay(d)}: ${C.pompki(v)}">${`<i>${i + 1}</i>`}${v ? `<b>${v}</b>` : ''}</button>`; }).join('')}</div>`; }
const MEDAL = '<path d="M8 3l4 6 4-6M9 14l2 2 4-4"/><circle cx="12" cy="14" r="6"/>';
const disc = (t, n) => `<i class="t${t}" title="${C.LV[t]}">${n}</i>`;
/** Jedno osiągnięcie: medal w kolorze poziomu, postęp do następnego i licznik zdobyć (cnt = [0, brązy, srebra, złota, diamenty]). */
const achItem = (a, cnt, lbl) => `<div class="ach t${a.tier}"><svg viewBox="0 0 24 24">${a.tier ? MEDAL : '<circle cx="12" cy="14" r="6"/><path d="M8 3l4 5 4-5"/>'}</svg><div><div class="at"><b>${a.name}</b>${a.next ? `<span>${C.num(a.v)} z ${C.num(a.next)}</span>` : `<span>${C.num(a.v)}</span>`}</div>
  <div class="dim">${a.tier ? `<strong>${C.cap(C.LV[a.tier])}</strong> od ${C.fmtDay(a.date, a.per === 'all')}${a.next ? `. Do ${['', 'brązu', 'srebra', 'złota', 'diamentu'][a.tier + 1]} jeszcze ${C.num(a.next - a.v)}` : '. Najwyższy poziom'}` : C.cap(a.desc(a.next))}</div>
  ${a.next ? `<div class="bar" role="progressbar" aria-label="${a.name}" aria-valuenow="${a.v}" aria-valuemax="${a.next}"><i style="width:${Math.min(100, a.v / a.next * 100)}%"></i></div>` : ''}
  ${cnt?.some(Boolean) ? `<div class="cnt">${lbl} ${[4, 3, 2, 1].filter(t => cnt[t]).map(t => disc(t, cnt[t])).join('')}</div>` : ''}</div></div>`;
let aPer = 'month', aKey = { month: today().slice(0, 7), year: today().slice(0, 4), all: '' };
/** Lista osiągnięć tury ze strzałkami do poprzednich; ten sam klocek na telefonie i komputerze. */
function achPanel(per) {
  const k = aKey[per], now = per === 'month' ? today().slice(0, 7) : today().slice(0, 4), y = k.slice(0, 4), cnt = per === 'month' ? C.tally(D, per, y) : per === 'year' && new Set(Object.keys(D).map(d => d.slice(0, 4))).size > 1 ? C.tally(D, per) : null;
  const left = per === 'month' ? C.monthDays(k) - +today().slice(8) + 1 : Math.round((Date.UTC(+now + 1, 0, 1) - Date.parse(today())) / 864e5);
  return (per === 'all' ? '<p class="dim ah">Nigdy się nie zerują.</p>' : `<div class="step"><button class="ico" data-a="astep" data-k="${per}" data-n="-1" aria-label="Wcześniej">${LEFT}</button><h1>${per === 'month' ? C.fmtMonth(k) : k}</h1><button class="ico" data-a="astep" data-k="${per}" data-n="1" aria-label="Później" ${k >= now ? 'disabled' : ''}>${RIGHT}</button></div>
    <p class="dim ah">${k === now ? `Nowa tura za ${C.dni(left)}` : 'Zakończona tura'}</p>`) + C.badges(D, per, k).map(b => achItem(b, cnt?.[b.id], per === 'month' ? `W ${y}:` : 'Przez lata:')).join('');
}
function medal(l) {
  const top = Math.max(...l.map(x => x.tier)), ord = n => n > 1 ? ` To już ${n}. raz w tym roku.` : '';
  open(l.length > 1 ? 'Nowe osiągnięcia' : 'Nowe osiągnięcie', `<div class="medal t${top}"><svg viewBox="0 0 24 24">${MEDAL}</svg>${l.map(x => `<b>${x.name}: ${C.LV[x.tier]}</b><p>${C.cap(x.text)}.${ord(x.times)}</p>`).join('')}</div><button class="btn go wide" data-a="close" id="ok">Super</button>`); $('#ok').focus();
}
const V = {
  dzis() {
    const t = today(), n = D[t] || 0, g = S.cfg.goal, st = C.streak(D, t), sets = S.sets.filter(s => !s.del && s.day === t).sort((a, b) => a.at - b.at), left = g - n;
    return `${nudge()}<div class="cols"><div>
    <div class="day"><h1>${fan() ? esc(S.cfg.name) + ' dzisiaj' : C.DNI[C.weekday(t)][0].toUpperCase() + C.DNI[C.weekday(t)].slice(1) + ', ' + C.fmtDay(t)}</h1></div>
    <div class="big"><span class="n">${n}</span><span>${n >= g ? 'cel zrobiony' : 'z ' + g}</span></div>
    <svg class="scene" viewBox="50 20 310 154" aria-hidden="true"><g id="fig">${figure(0)}</g></svg>
    <div class="mat" role="progressbar" aria-label="Cel na dziś" aria-valuenow="${n}" aria-valuemax="${g}"><i style="width:${Math.min(100, n / g * 100)}%"></i></div>
    <div class="under"><span>${left > 0 ? 'Zostało ' + left : left < 0 ? 'Ponad cel: ' + -left : 'Równo tyle, ile trzeba'}</span><span class="dim">${streakTxt(st, n)}</span></div>
    ${fan() ? S.events[0]?.day === t ? `<h2>Zareaguj</h2>${reBar(S.events[0]).replace('"re"', '"re xl"')}` : '' : `<div class="quick">${[5, 10, 15, 20].map(x => `<button data-a="add" data-n="${x}" aria-label="Dodaj ${x}">+${x}</button>`).join('')}<button data-a="other" style="font-size:17px">Inna</button></div>${lastRow()}
    ${liveBtn()}${hint()}${thanks()}`}</div><div>
    ${sets.length ? `<section><h2>Serie dzisiaj</h2><div class="sets">${sets.map(s => `<button data-a="edit" data-id="${s.id}" ${fan() ? 'disabled' : ''}><span class="n">${s.reps}</span>${s.at ? hour(s.at) : ''}${fan() ? '' : PEN}</button>`).join('')}</div></section>` : ''}
    <section><h2>Ten tydzień</h2>${bars(weekList(C.weekStart(t)), g, 'wk')}</section></div></div>`;
  },
  historia() {
    const t = today(), g = S.cfg.goal; let a, b, title, prev, body;
    if (per === 'week') { a = C.weekStart(at); b = C.addDays(a, 6); title = C.fmtWeek(a); prev = [C.addDays(a, -7), C.addDays(a, -1)]; body = bars(weekList(a), g, 'wk week'); }
    else if (per === 'month') {
      const m = at.slice(0, 7), pm = C.addMonths(m, -1); a = m + '-01'; b = `${m}-${C.monthDays(m)}`; title = C.fmtMonth(m); prev = [pm + '-01', pm + '-31'];
      body = calGrid(m);
    } else { const y = +at.slice(0, 4); a = y + '-01-01'; b = y + '-12-31'; title = String(y); prev = [y - 1 + '-01-01', y - 1 + '-12-31']; body = bars(C.MIES.map((n, i) => { const m = `${y}-${C.pad(i + 1)}`; return { a: 'month', d: m, v: C.sumRange(D, m + '-01', m + '-31'), l: C.MIES_S[i], t: n }; }), 1, 'yr'); }
    const sum = C.sumRange(D, a, b), days = Object.keys(D).filter(d => d >= a && d <= b).length, ps = C.sumRange(D, ...prev), diff = sum - ps, cur = a <= t && b >= t;
    return `<div class="seg">${[['week', 'Tydzień'], ['month', 'Miesiąc'], ['year', 'Rok']].map(([k, l]) => `<button data-a="per" data-k="${k}" aria-pressed="${per === k}">${l}</button>`).join('')}</div>
    <div class="step"><button class="ico" data-a="step" data-n="-1" aria-label="Wcześniej">${LEFT}</button><h1>${title}</h1><button class="ico" data-a="step" data-n="1" aria-label="Później" ${cur ? 'disabled' : ''}>${RIGHT}</button></div>
    <div class="sum"><span class="n">${C.num(sum)}</span><span>${C.plural(sum, 'pompka', 'pompki', 'pompek')}${days ? ` w ${days} ${days === 1 ? 'dniu' : 'dniach'}, średnio ${Math.round(sum / days)}` : ''}</span></div>
    <p class="dim">${ps ? `${diff >= 0 ? 'O ' + C.num(diff) + ' więcej' : 'O ' + C.num(-diff) + ' mniej'} niż ${{ week: 'tydzień', month: 'miesiąc', year: 'rok' }[per]} wcześniej` : '&nbsp;'}</p>${body}
    ${cur ? '' : '<div style="text-align:center;margin-top:16px"><button class="txt" data-a="now">Wróć do dzisiaj</button></div>'}`;
  },
  rekordy() {
    const t = today(), y = t.slice(0, 4), yr = C.sumRange(D, y + '-01-01', y + '-12-31'), all = C.sumRange(D, '0', '9'), ls = C.longestStreak(D), r = C.ranking(D, rank), best = C.ranking(D, 'day')[0], next = (Math.floor(yr / 500) + 1) * 500;
    const name = { day: k => C.fmtDay(k, true), week: k => C.fmtWeek(k) + ' ' + C.addDays(k, 6).slice(0, 4), month: C.fmtMonth }[rank];
    return `<h1>Rekordy</h1><div class="facts"><div class="main"><span class="n">${C.num(yr)}</span>w ${y} roku, jeszcze ${C.num(next - yr)} do ${C.num(next)}</div>
    <div><span class="n">${best ? best.sum : 0}</span>najlepszy dzień</div><div><span class="n">${ls.n}</span>najwięcej dni z rzędu</div><div><span class="n">${C.streak(D, t)}</span>dni z rzędu teraz</div><div><span class="n">${C.num(all)}</span>łącznie</div></div>
    <div class="cols"><section><h2>Ranking</h2><div class="seg">${[['day', 'Dni'], ['week', 'Tygodnie'], ['month', 'Miesiące']].map(([k, l]) => `<button data-a="rank" data-k="${k}" aria-pressed="${rank === k}">${l}</button>`).join('')}</div>
    ${r.length ? `<ol>${r.slice(0, 10).map(x => `<li><button data-a="goto" data-k="${rank}" data-d="${x.key}"><span class="pl n p${x.place}">${x.place}</span><span>${name(x.key)}</span><span class="n sumn">${C.num(x.sum)}</span></button></li>`).join('')}</ol>` : '<p class="dim">Ranking ruszy od pierwszych zapisanych pompek.</p>'}</section>
    <section id="ach"><h2>Osiągnięcia</h2><div class="seg">${[['month', 'Miesiąc'], ['year', 'Rok'], ['all', 'Zawsze']].map(([k, l]) => `<button data-a="aper" data-k="${k}" aria-pressed="${aPer === k}">${l}</button>`).join('')}</div>${achPanel(aPer)}</section></div>`;
  },
  kibic: () => `<div class="kib"><h1>Wiadomości</h1><p class="lead">Daj znać, że widzisz. ${esc(S.cfg.name)} dostanie Twoją reakcję.</p>${feed()}</div>`,
};
function feed() {
    const when = e => { const d = C.ymd(new Date(e.at)); return (d === today() ? 'Dzisiaj' : d === C.addDays(today(), -1) ? 'Wczoraj' : C.fmtDay(d)) + ' o ' + hour(e.at); };
    return `
    ${S.events.length ? S.events.slice(0, 40).map(e => `<article class="msg"><time>${when(e)}</time><b>${esc(e.title)}</b><p>${esc(e.body)}</p>${fan() ? reBar(e) : e.react ? `<span class="got">${RE[e.react]} od: ${esc(S.cfg.fan)}</span>` : ''}</article>`).join('') : `<p>${fan() ? 'Pierwsza wiadomość pojawi się, gdy na liczniku przybędzie pompek.' : 'Zapisz pompki, a pojawi się tu pierwsza wiadomość.'}</p>`}`;
}
let shown = '';
function render() {
  calc();
  const html = (DEMO ? `<div class="note"><span>${fan() ? 'Oglądasz telefon Julii.' : 'Podgląd. Styczeń i luty są z Twoich zrzutów, grudzień jest przykładowy.'}</span><button class="txt" data-a="swap">${fan() ? 'Wróć' : 'Telefon Julii'}</button></div>` : '') + (DESK ? DV[tab] : V[tab])();
  const bar = !Cloud.enabled || DEMO ? '' : (!Cloud.ready() ? '' : !Cloud.user() ? `<div class="note"><span>Zaloguj się, żeby pompki były bezpieczne w chmurze.</span><button class="txt" data-a="settings">Zaloguj</button></div>` : fan() && pushState !== 'on' ? `<div class="note"><span>Włącz powiadomienia, żeby wiedzieć, kiedy ${esc(S.cfg.name)} ćwiczy.</span><button class="txt" data-a="pushon">Włącz</button></div>` : !fan() && !pushState && (S.cfg.r1 || S.cfg.r2) ? `<div class="note"><span>Włącz powiadomienia, żeby dostawać przypomnienia o pompkach.</span><button class="txt" data-a="pushon">Włącz</button></div>` : '');
  if (shown !== bar + html) {
    const f = document.activeElement?.id, keep = [...$('#view').querySelectorAll('input')].map(i => [i.id, i.dataset.d, i.value]);
    $('#view').innerHTML = shown = bar + html;
    for (const [id, d, v] of keep) { const i = document.getElementById(id); if (i && i.dataset.d === d) { i.value = v; if (f === id) i.focus(); } }
  }
  $('#nav').innerHTML = TABS.filter(([k]) => k !== 'kibic' || fan()).map(([k, l]) => `<button data-a="tab" data-k="${k}" ${k === tab ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24">${k === 'dzis' ? ring() : I[k]}</svg>${l}</button>`).join('') + (DESK ? `${installEv ? '<button data-a="install" class="inst">Zainstaluj na komputerze</button>' : ''}<button data-a="settings" class="cfg"><svg viewBox="0 0 24 24"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/></svg>Ustawienia</button>` : '');
  $('#net').textContent = netTxt;
}
function go(k) { if (V[k]) { tab = k; render(); scrollTo(0, 0); } }
function route() { const h = location.hash.slice(1); if (h === 'licz') { go('dzis'); if (!fan()) live(); } else if (h === 'kibic' && !fan()) { go('dzis'); sent(); } else go(V[h] ? h : 'dzis'); }
addEventListener('hashchange', route);
/* Zakładki nie zostawiają wpisów w historii przeglądarki: wpis „do przodu” dawał w Chrome biały pas przy prawej krawędzi
   (podgląd gestu, zahaczany m.in. przy robieniu zrzutu; to samo co v431 w badmintonie). */
function nav(k) { try { history.replaceState(null, '', '#' + k); } catch (_) {} route(); back(); }
/** Systemowe „wstecz” z innej zakładki wraca na „Dziś”, a z „Dziś” zamyka aplikację. */
let watcher = null;
function back() {
  if (tab === 'dzis') { watcher?.destroy(); watcher = null; return; }
  if (watcher || typeof CloseWatcher === 'undefined' || PC()) return;
  try { watcher = new CloseWatcher(); watcher.onclose = () => { watcher = null; nav('dzis'); }; } catch (_) {}
}

/* --- okna --- */
const sheet = $('#sheet');
function open(title, html) { sheet.classList.toggle('wide', DESK && title === 'Ustawienia'); sheet.innerHTML = `<div class="hd"><h1>${title}</h1><button class="ico" data-a="close" aria-label="Zamknij">${X}</button></div>${html}`; if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; }
sheet.addEventListener('close', () => { if (S.meta.profDirty) Cloud.sync(); });
sheet.addEventListener('click', e => { if (e.target === sheet && e.clientY < sheet.getBoundingClientRect().top) sheet.close(); });
const pm = (v) => `<div class="pm xl"><button data-a="pm" data-n="-5" aria-label="Mniej o 5">−</button><input id="reps" inputmode="numeric" pattern="[0-9]*" value="${v}" aria-label="Liczba pompek"><button data-a="pm" data-n="5" aria-label="Więcej o 5">+</button></div>`;
const reps = () => parseInt($('#reps').value, 10) || 0;
function other(day) { open(day === today() ? 'Ile pompek?' : C.fmtDay(day, true), `${pm(25)}<button class="btn go wide" data-a="save" data-d="${day}">Zapisz</button>`); $('#reps').select(); }
function edit(id) { const s = S.sets.find(x => x.id === id); open('Popraw serię', `<p class="dim">${C.fmtDay(s.day, true)}${s.at ? ', ' + hour(s.at) : ''}</p>${pm(s.reps)}<div class="stack"><button class="btn go" data-a="update" data-id="${id}">Zapisz</button><button class="btn bad" data-a="del" data-id="${id}">Usuń serię</button></div>`); }
function day(d) {
  if (DESK) { sel = d; if (tab === 'historia') { at = d; return render(); } at = d; nav('historia'); return; }
  if (d > today()) return; const l = S.sets.filter(s => !s.del && s.day === d).sort((a, b) => a.at - b.at);
  open(C.fmtDay(d, true), `<p class="dim">${C.DNI[C.weekday(d)]}, razem ${C.pompki(D[d] || 0)}</p><div class="sets" style="margin:14px 0">${l.map(s => `<button style="background:var(--up)" data-a="edit" data-id="${s.id}" ${fan() ? 'disabled' : ''}><span class="n">${s.reps}</span>${s.at ? hour(s.at) : ''}</button>`).join('')}</div>${fan() ? '' : `<button class="btn go wide" data-a="other" data-d="${d}">Dopisz pompki</button>`}`);
}
const PUSH = { on: 'Powiadomienia włączone', denied: 'Powiadomienia są zablokowane. Odblokuj je w ustawieniach telefonu dla tej aplikacji.', unsupported: 'Ta przeglądarka nie obsługuje powiadomień. Zainstaluj aplikację z Chrome.', error: 'Nie udało się włączyć powiadomień. Spróbuj z internetem.' };
const ON = [['ach', 'Zdobyte osiągnięcie', 'Powiadomienie dostajesz też Ty'], ['goal', 'Cel dnia zrobiony'], ['more', 'Każda seria ponad cel'], ['streak', 'Dni z rzędu', '3, 5, 7, 10, 14 i dalej'], ['record', 'Nowy rekord dnia'], ['total', 'Kolejne 500 w roku'], ['start', 'Pierwsza seria dnia']];
/** Zwijana grupa ustawień: po zwinięciu widać stan, otwarta jest najwyżej jedna. */
const grp = (id, title, state, html) => `<details ${DESK ? 'open' : 'name="set"'} id="g-${id}"><summary><span>${title}<small id="s-${id}">${state}</small></span><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></summary><div>${html}</div></details>`;
const stRemind = () => { const h = [S.cfg.r1, S.cfg.r2].filter(Boolean).join(' i '); return pushState !== 'on' ? `Wyłączone na tym ${PC() ? 'komputerze' : 'telefonie'}` : fan() ? 'Włączone' : h ? 'Przypomnienia o ' + h : 'Włączone, bez przypomnień'; };
/** Wszystko o powiadomieniach na to urządzenie w jednym miejscu. */
const pushRow = () => Cloud.user() ? `<label class="row"><span>Powiadomienia na tym ${PC() ? 'komputerze' : 'telefonie'}</span><input type="checkbox" class="sw" id="push" ${pushState === 'on' ? 'checked' : ''}></label>` : '<p class="dim" style="padding-top:8px">Zaloguj się, żeby włączyć powiadomienia.</p>';
const testBtn = () => Cloud.user() ? '<button class="btn wide" data-a="test" style="margin-top:12px">Wyślij próbne powiadomienie</button>' : '';
const stSound = () => { const n = SND.filter(x => sOn(x[0])).length; return !S.cfg.sound || !n ? 'Dźwięki wyłączone' : n === SND.length ? 'Wszystkie włączone' : SND.filter(x => sOn(x[0])).map(x => x[1]).join(', '); };
const stFan = () => { const n = ON.filter(([k]) => S.cfg.on[k] !== false).length; return n === ON.length ? 'O wszystkim' : n ? `${n} z ${ON.length} rodzajów` : 'Wyłączone'; };
function settings() {
  const u = Cloud.user(), c = S.cfg;
  const account = !Cloud.enabled ? '<p class="dim">Dane są tylko w tym telefonie.</p>' : u ? `<div class="row"><span>${esc(u.email)}<small>Zapisane w chmurze</small></span><button class="txt" data-a="logout">Wyloguj</button></div>` : login();
  open('Ustawienia', `<div class="cfgs">${fan() ? '' : `<div class="row"><span>Cel na dzień</span><div class="pm"><button data-a="goal" data-n="-5" aria-label="Mniejszy cel">−</button><span class="n" id="goal">${c.goal}</span><button data-a="goal" data-n="5" aria-label="Większy cel">+</button></div></div>
  ${grp('remind', 'Twoje powiadomienia', stRemind(), pushRow() + `<div class="subs ${pushState === 'on' ? '' : 'dimmed'}" data-m="push"><p class="dim" style="margin-top:10px">Przypomnij mi, gdy:</p>` + [['r1', 'nic dziś nie zrobiłem'], ['r2', 'cel jest niezrobiony']].map(([k, l]) => `<div class="row"><span id="l${k}">${l}</span><input type="time" data-t="${k}" value="${c[k] || (k === 'r1' ? '14:00' : '20:00')}" aria-labelledby="l${k}" ${c[k] ? '' : 'disabled'}><input type="checkbox" class="sw" data-r="${k}" aria-labelledby="l${k}" ${c[k] ? 'checked' : ''}></div>`).join('') + testBtn() + '</div>')}
  ${grp('fan', esc(c.fan) + ' dostaje wiadomości', stFan(), (u ? `<div class="row"><span>${S.meta.fans ? 'Połączona' : 'Jeszcze niepołączona'}<small>${S.meta.fans ? 'Wiadomości wychodzą same' : 'Wyślij link, niech zaloguje się swoim kontem'}</small></span><button class="txt" data-a="invite">Wyślij link</button></div>` : '') + ON.map(([k, l, x]) => `<label class="row"><span>${l}${x ? `<small>${x}</small>` : ''}</span><input type="checkbox" class="sw" data-on="${k}" ${c.on[k] !== false ? 'checked' : ''}></label>`).join('') + '<button class="btn wide" data-a="sent" style="margin-top:14px">Wysłane wiadomości i reakcje</button>')}`}
  ${fan() && u ? `<section><h2>Twoje powiadomienia</h2>${pushRow()}${testBtn()}</section>` : ''}
  ${fan() || (Cloud.enabled && !u) ? `<section><h2>Konto</h2>${account}</section>` : grp('acc', 'Konto', u ? esc(u.email) : 'Tylko ten telefon', account)}
  ${fan() ? '' : grp('data', 'Dane', 'Wklejanie z arkusza i kopia', `<div class="stack"><button class="btn" data-a="import">Wklej z arkusza Google</button><button class="btn" data-a="export">Skopiuj wszystko do arkusza</button>${DEMO ? '<button class="btn" data-a="wipe">Usuń przykładowy grudzień</button>' : ''}</div>`)}
  ${grp('sound', 'Dźwięki i wibracje', stSound(), `<label class="row"><b>Wszystkie dźwięki</b><input type="checkbox" class="sw" id="sound" ${c.sound ? 'checked' : ''}></label><div class="subs ${c.sound ? '' : 'dimmed'}" data-m="sound">${SND.map(([k, l, x]) => `<label class="row"><span>${l}<small>${x}</small></span><input type="checkbox" class="sw" data-snd="${k}" ${sOn(k) ? 'checked' : ''}></label>`).join('')}</div>${navigator.vibrate && !PC() ? `<label class="row"><span>Wibracje</span><input type="checkbox" class="sw" id="vib" ${c.vib !== false ? 'checked' : ''}></label>` : ''}`)}
  ${installEv && !DESK ? '<button class="btn go wide" data-a="install" style="margin-top:16px">Zainstaluj na telefonie</button>' : ''}</div>`);
}
const sent = () => open('Wysłane wiadomości', feed().replaceAll('class="msg"', 'class="msg up"'));
const login = () => `<p class="dim">To samo konto co w badmintonie.</p><div class="stack"><button class="btn go" data-a="google">Zaloguj przez Google</button></div><label class="f">E-mail<input id="mail" type="email" autocomplete="username"></label><label class="f">Hasło<input id="pass" type="password" autocomplete="current-password"></label><p class="bad" id="err"></p><button class="btn wide" data-a="email" style="margin-top:12px">Zaloguj e-mailem</button>`;
function importer() { open('Wklej z arkusza', `<p class="dim">W arkuszu zaznacz obie kolumny, datę i ilość, skopiuj i wklej tutaj.</p><textarea id="paste" style="margin-top:12px" placeholder="5 sty 2026	40&#10;7 sty 2026	60" aria-label="Dane z arkusza"></textarea><p id="info" style="min-height:3em;padding-top:8px"></p><button class="btn go wide" data-a="doimport" disabled>Dodaj</button>`); }
/** Dni, które już mają wpis, pomijamy: wklejenie drugi raz niczego nie podwoi. */
const fresh = () => { const p = C.parseImport($('#paste').value); return { ...p, add: p.rows.filter(r => !D[r.day] && r.day <= today()) }; };
sheet.addEventListener('input', e => {
  if (e.target.id !== 'paste') return; const p = fresh(), n = p.add.reduce((a, r) => a + r.reps, 0), dup = p.rows.length - p.add.length;
  $('#info').textContent = `Do dodania: ${p.add.length} ${C.plural(p.add.length, 'wpis', 'wpisy', 'wpisów')}, razem ${C.pompki(n)}.` + (dup ? ` Pominięte, bo ten dzień już jest: ${dup}.` : '') + (p.bad.length ? ` Nie rozumiem: ${p.bad.slice(0, 2).join(' | ')}` : '');
  sheet.querySelector('[data-a=doimport]').disabled = !p.add.length;
});
/** Opisy sekcji i wyszarzenie po każdej zmianie, także gdy telefon odpowie z opóźnieniem. */
function freshen() {
  for (const [id, f] of [['remind', stRemind], ['fan', stFan], ['sound', stSound]]) { const x = $('#s-' + id); if (x) x.textContent = f(); }
  sheet.querySelectorAll('.subs').forEach(x => x.classList.toggle('dimmed', x.dataset.m === 'push' ? pushState !== 'on' : !S.cfg.sound));
}
sheet.addEventListener('change', async e => {
  const t = e.target, sw = t.classList.contains('sw');
  if (t.dataset.on) { S.cfg.on[t.dataset.on] = t.checked; save(); }
  const rk = t.dataset.r || t.dataset.t;
  if (rk) { const i = sheet.querySelector(`[data-t=${rk}]`), on = sheet.querySelector(`[data-r=${rk}]`).checked; i.disabled = !on; S.cfg[rk] = on ? i.value || (rk === 'r1' ? '14:00' : '20:00') : null; S.meta.profDirty = true; save(); render(); Cloud.sync(); }
  if (t.id === 'vib') { S.cfg.vib = t.checked; save(); buzz(200); }
  if (t.id === 'sound') { S.cfg.sound = t.checked; save(); if (t.checked) sfx('on'); }
  else if (t.dataset.snd) {
    S.cfg.snd = { ...S.cfg.snd, [t.dataset.snd]: t.checked };
    if (t.checked) { S.cfg.sound = true; $('#sound').checked = true; sfx(SND.find(x => x[0] === t.dataset.snd)[3]); }
    save();
  } else if (sw) snd(t.checked ? 'on' : 'off');
  // włączenie przypomnienia włącza też powiadomienia na tym urządzeniu, tak jak grupa dźwięków włącza główny
  const p = t.dataset.r && t.checked && pushState !== 'on' ? $('#push') : t.id === 'push' ? t : null;
  if (p) {
    p.checked = p !== t || t.checked; const want = p.checked; p.disabled = true;
    try { pushState = want ? await Cloud.pushOn() : (await Cloud.pushOff(), ''); } catch (_) { pushState = 'error'; }
    p.disabled = false; p.checked = pushState === 'on'; S.meta.noPush = !want; save();
    if (want && pushState !== 'on') toast(PUSH[pushState] || PUSH.error);
  }
  freshen();
});

/* --- licznik na żywo: telefon na podłodze, nos albo palec dotyka ekranu --- */
const L = $('#live'); let ln = 0, last = 0, lock = null;
function live() {
  if (PC()) return toast('Na komputerze nie policzysz pompek nosem. Wpisz liczbę albo weź telefon.', '', null, 'pc', 4500);
  ln = 0; last = 0; drawLive(); if (!L.open) L.showModal(); navigator.wakeLock?.request('screen').then(w => { if (L.open) lock = w; else w.release(); }).catch(() => {}); }
function drawLive() {
  const n = (D[today()] || 0) + ln, g = S.cfg.goal; L.className = n >= g ? 'over' : '';
  L.innerHTML = `<header><button class="btn" data-a="livex">Anuluj</button><button class="btn go" data-a="lives">${ln ? 'Zapisz ' + ln : 'Zapisz'}</button></header><button id="pad"><span class="n">${ln}</span><small>${ln ? n >= g ? `Dzisiaj już ${n}. Cel jest!` : `Dzisiaj ${n}, do celu ${g - n}` : 'Połóż telefon na podłodze pod twarzą. Dotknij ekranu nosem przy każdej pompce.'}</small></button>`;
}
L.addEventListener('pointerdown', e => { if (!e.target.closest('#pad')) return; e.preventDefault(); const t = performance.now(); if (t - last < 350) return; last = t; ln++; const n = (D[today()] || 0) + ln; buzz(35); snd('rep'); if (!party(n - 1, n) && ln % 10 === 0) snd('ten'); drawLive(); });
L.addEventListener('keydown', e => { if (e.target.id === 'pad' && [' ', 'Enter'].includes(e.key) && !e.repeat) { e.preventDefault(); ln++; snd('rep'); drawLive(); $('#pad').focus(); } });
// systemowe „wstecz” w trakcie liczenia zapisuje, a nie gubi
L.addEventListener('cancel', () => { const n = ln; ln = 0; if (n) setTimeout(() => add(n, today(), true), 0); });
L.addEventListener('close', () => { lock?.release().catch(() => {}); lock = null; });

/* --- wszystkie przyciski --- */
const copy = async (t, ok) => { try { await navigator.clipboard.writeText(t); toast(ok); } catch (_) { open('Skopiuj ręcznie', `<textarea readonly>${esc(t)}</textarea>`); } };
function move(n) { if (DESK) per = 'month'; if (n > 0 && { week: C.weekStart(at) >= C.weekStart(today()), month: at.slice(0, 7) >= today().slice(0, 7), year: at.slice(0, 4) >= today().slice(0, 4) }[per]) return; at = per === 'week' ? C.addDays(at, 7 * n) : C.addMonths(at.slice(0, 7), per === 'month' ? n : 12 * n) + '-01'; render(); }
const ACT = {
  tab: d => { nav(d.k); }, add: d => add(+d.n), other: d => other(d.d || today()), live, edit: d => edit(d.id), day: d => day(d.d), close: () => sheet.close(), settings,
  save: d => { const n = reps(); if (n < 1) return $('#reps').focus(); sheet.close(); add(n, d.d); }, update: d => { const n = reps(); if (n < 1) return $('#reps').focus(); change(d.id, n); sheet.close(); }, del: d => { const s = S.sets.find(x => x.id === d.id); change(d.id, 0); sheet.close(); toast('Seria usunięta', 'Cofnij', () => { s.del = false; change(d.id, s.reps); }, 'set'); },
  pm: d => { $('#reps').value = Math.max(1, reps() + +d.n - (reps() === 1 && d.n > 0 ? 1 : 0)); },
  per: d => { per = d.k; render(); }, step: d => move(+d.n), now: () => { at = sel = today(); render(); }, month: d => { per = 'month'; at = d.d + '-01'; sel = Object.keys(D).filter(x => x.startsWith(d.d)).sort().pop() || (d.d === today().slice(0, 7) ? today() : at); render(); },
  aper: d => { const y = scrollY; aPer = d.k; render(); scrollTo(0, y); },
  astep: d => { const y = scrollY, k = d.k, n = k === 'month' ? C.addMonths(aKey[k], +d.n) : String(+aKey[k] + +d.n), max = k === 'month' ? today().slice(0, 7) : today().slice(0, 4); if (n <= max) aKey[k] = n; render(); scrollTo(0, y); },
  rank: d => { const y = scrollY; rank = d.k; render(); scrollTo(0, y); }, goto: d => { sel = d.d.length === 7 ? Object.keys(D).filter(x => x.startsWith(d.d)).sort().pop() : d.d; per = d.k === 'week' ? 'week' : 'month'; at = d.d.length === 7 ? d.d + '-01' : d.d; nav('historia'); },
  react: d => { const e = S.events.find(x => x.id === d.id); floatUp(d.k); Cloud.react(d.k); if (e.react === d.k) return; e.react = d.k; e.reactDirty = Cloud.enabled; const y = scrollY; save(); render(); scrollTo(0, y); Cloud.sync(); },
  goal: d => { S.cfg.goal = Math.min(2000, Math.max(5, S.cfg.goal + +d.n)); S.meta.profDirty = true; $('#goal').textContent = S.cfg.goal; save(); render(); }, import: importer,
  doimport: () => { const p = fresh(), n0 = C.medals(D); p.add.forEach(r => S.sets.push({ id: uid(), ...r, at: 0, upd: Date.now(), dirty: true })); save(); render(); sheet.close(); { const n = C.medals(D) - n0; toast(`Dodane: ${p.add.length} ${C.plural(p.add.length, 'wpis', 'wpisy', 'wpisów')}${n ? `. Zaliczone osiągnięcia: ${n}` : ''}`); }; Cloud.sync(); },
  sent, nohint: () => { S.cfg.hint = today(); save(); render(); }, raise: () => { S.cfg.goal += 5; S.cfg.hint = today(); S.meta.profDirty = true; save(); render(); Cloud.sync(); toast(`Nowy cel: ${S.cfg.goal} dziennie`); },
  test: async () => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return toast('Najpierw włącz powiadomienia na tym urządzeniu.');
    (await navigator.serviceWorker.ready).active.postMessage('test'); toast('Przyjdzie za 6 sekund. Możesz zablokować ekran.');
  },
  pushon: async () => { S.meta.noPush = false; save(); try { pushState = await Cloud.pushOn(); } catch (_) { pushState = 'error'; } render(); toast(PUSH[pushState] || PUSH.error); },
  export: () => copy('data\tilość pompek\n' + Object.keys(D).sort().map(d => d + '\t' + D[d]).join('\n'), 'Skopiowane. Wklej w arkuszu Google.'),
  wipe: () => { S.sets = S.sets.filter(s => !s.demo); S.events = S.events.filter(e => !e.demo); save(); render(); sheet.close(); },
  swap: () => { flush(); S.role = fan() ? 'owner' : 'fan'; save(); nav(fan() ? 'kibic' : 'dzis'); render(); },
  livex: () => { ln = 0; L.close(); }, lives: () => { const n = ln; ln = 0; L.close(); add(n, today(), true); },
  google: () => Cloud.google(), email: async () => { const m = await Cloud.email($('#mail').value.trim(), $('#pass').value).catch(() => 'net'); if (m) $('#err').textContent = m === 'net' ? 'Brak połączenia. Spróbuj z internetem.' : 'Nie pasuje e-mail albo hasło.'; else sheet.close(); }, logout: async () => { await Cloud.out(); sheet.close(); render(); toast('Wylogowano, także z badmintona w tej przeglądarce.'); },
  invite: async () => { if (!S.meta.code) return Cloud.sync(); const u = Cloud.link(S.meta.code); if (navigator.share) try { return await navigator.share({ title: 'Pompki', text: 'Kibicuj mi przy pompkach:', url: u }); } catch (e) { if (e.name === 'AbortError') return; } copy(u, 'Link skopiowany'); },
  install: async () => { sheet.close(); await installEv.prompt(); installEv = null; render(); },
};
document.addEventListener('click', e => { if (e.target.closest('button') && !e.target.closest('#pad')) setTimeout(snd, 0, 'tap'); }, true);
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) ACT[b.dataset.a](b.dataset); });
let tx = null; $('#view').addEventListener('touchstart', e => { tx = tab === 'historia' && e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
$('#view').addEventListener('touchend', e => { if (!tx) return; const x = e.changedTouches[0].clientX - tx[0], y = e.changedTouches[0].clientY - tx[1]; tx = null; if (Math.abs(x) > 60 && Math.abs(y) < 45) move(x < 0 ? 1 : -1); });
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEv = e; if (DESK) render(); });

/* --- komputer --- */
const DV = DeskViews({ achPanel, PEN, lastRow, streakTxt, achItem, C, esc, today, hour, bars, weekList, calGrid, figure, liveBtn, reBar, nudge, hint, thanks, feed, fan, V, LEFT, RIGHT, S: () => S, D: () => D, at: () => at, sel: () => sel });
addEventListener('resize', () => { if (layout()) { shown = ''; if (sheet.open) sheet.close(); } render(); });
const quick = id => { const i = document.getElementById(id), n = parseInt(i.value, 10); if (!(n > 0)) return i.focus(); const d = i.dataset.d; i.value = ''; add(n, d); document.getElementById(id)?.focus(); };
ACT.qadd = d => quick(d.i);
document.addEventListener('input', e => { if (/^q-/.test(e.target.id)) e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
document.addEventListener('keydown', e => {
  if (/^q-/.test(e.target.id) && e.key === 'Enter') { e.preventDefault(); return quick(e.target.id); }
  if (!DESK || sheet.open || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  if (/^\d$/.test(e.key)) document.querySelector('[id^=q-]')?.focus(); // wystarczy zacząć pisać liczbę
  if (tab === 'historia' && /^Arrow(Left|Right)$/.test(e.key)) move(e.key === 'ArrowLeft' ? -1 : 1);
});
// bez powiększania palcami; Ctrl z plusem na komputerze dalej działa
for (const g of ['gesturestart', 'gesturechange']) document.addEventListener(g, e => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
if (!PC()) try { screen.orientation.lock('portrait').catch(() => {}); } catch (_) {}

let healed = '';
/** Raz na otwarcie i konto; kto sam wyłączył powiadomienia, temu ich nie włączamy. */
function heal() {
  const u = Cloud.user()?.id || ''; if (!u || healed === u || S.meta.noPush) return; healed = u;
  Cloud.pushHeal().then(r => { if (r !== pushState) { pushState = r === 'on' ? 'on' : ''; if (sheet.open) { freshen(); const p = $('#push'); if (p) p.checked = pushState === 'on'; } if (!sheet.open && !L.open) render(); } }).catch(() => { healed = ''; });
}

/* --- start --- */
const q = new URLSearchParams(location.search);
function reactTo(id, k) { const e = S.events.find(x => x.id === id); if (e && k && fan()) ACT.react({ id, k }); return !!e; }
if (q.get('kibic')) S.join = q.get('kibic'); // link od właściciela czeka na zalogowanie
let wantReact = q.get('react') ? [q.get('event'), q.get('react')] : null;
if (q.size && !DEMO && !q.has('code')) history.replaceState(null, '', location.pathname + location.hash);
save(); flush(); route(); back();
const askLogin = () => open('Zaloguj się', `<p style="margin-bottom:12px">Masz zaproszenie, żeby kibicować przy pompkach.</p>${login()}`);
Cloud.init({
  state: () => S, save, toast, status: s => { netTxt = s === 'error' ? 'Nie wysłano, spróbuję ponownie' : ''; $('#net').textContent = netTxt; },
  fresh: id => { try { localStorage.setItem(KEY + '-' + S.meta.uid, JSON.stringify(S)); const o = JSON.parse(localStorage.getItem(KEY + '-' + id)); S = o || { ...blank(), join: S.join }; } catch (_) { S = blank(); } return S; },
  react: k => { if (!fan() && RE[k]) { liveAt = Date.now(); floatUp(k, S.cfg.fan); } }, changed: () => { heal(); catchUp(); if (wantReact && reactTo(...wantReact)) wantReact = null; if (!sheet.open && !L.open) render(); },
}).then(() => { if (S.join && Cloud.enabled) setTimeout(() => { if (!Cloud.user()) askLogin(); }, 1500); });
if (Cloud.enabled) { addEventListener('online', Cloud.sync); setInterval(() => { if (!document.hidden) Cloud.sync(); }, 30000); }
let dayNow = today(), nudgeNow = ''; setInterval(() => {
  const g = nudge(); if (g !== nudgeNow && tab === 'dzis' && !sheet.open && !L.open) render(); nudgeNow = g; if (dayNow !== today()) { flush(); dayNow = at = sel = today(); aKey = { month: dayNow.slice(0, 7), year: dayNow.slice(0, 4), all: '' }; if (!sheet.open && !L.open) render(); } }, 30000);
if ('serviceWorker' in navigator && !DEMO && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(async r => { r.active?.postMessage('check'); if ('pushManager' in r && await r.pushManager.getSubscription()) { if (!healed) pushState = 'on'; if (!sheet.open && !L.open) render(); } }).catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data?.type === 'push') { // reakcje wypływają ikonkami, osiągnięcie ma medal i fanfarę: tylko dla nich dymek jest zbędny
      const own = /^pompki-(r-|ach)/.test(e.data.tag), ring = S.cfg.sound && sOn('win') && sfxReady() && !document.hidden;
      if (!own) { snd('ding'); toast(`<b>${esc(e.data.title)}</b><p>${esc(e.data.body)}</p>`, '', null, 'push', 8000); }
      e.ports[0]?.postMessage(own ? !document.hidden : !!ring);
    }
    if (e.data?.type === 'sync') Cloud.sync(); if (e.data?.type !== 'open') return; nav(e.data.hash || 'kibic'); if (e.data.react && !reactTo(e.data.id, e.data.react)) wantReact = [e.data.id, e.data.react]; Cloud.sync(); });
}
navigator.storage?.persist?.().catch(() => {});
}

/* Pompki: ekrany. Stan w localStorage, każda zmiana od razu zapisana; chmura (cloud.js) dosyła resztę. */
{
const C = Core, KEY = 'pompki-state', $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const blank = () => ({ v: 1, role: 'owner', sets: [], events: [], pend: null, meta: {}, cfg: { name: 'Krzysztof', fan: 'Julia', goal: 60, on: {}, sound: true, r1: '14:00', r2: '20:00' } });
const today = () => C.ymd();
let S = blank(), D = {}, tab = 'dzis', per = 'month', at = today(), rank = 'day', sel = today(), flushT = 0, netTxt = '', installEv = null, pushState = '';
try { const r = JSON.parse(localStorage.getItem(KEY)); if (r?.v === 1) S = { ...S, ...r, cfg: { ...S.cfg, ...r.cfg } }; } catch (_) {}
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
function save() { calc(); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { toast('Telefon nie pozwala zapisać danych. Sprawdź wolne miejsce.'); } }
const fan = () => S.role === 'fan';
const chal = (t = today()) => S.cfg.ch ? C.challenge(D, S.cfg.ch, t, S.cfg.cd, S.cfg.dw) : null;

/* --- zapis --- */
const UNDO = 4000; // tyle widać „Cofnij” i tyle czeka wiadomość do kibica
function add(reps, day = today(), quiet) {
  reps = Math.min(5000, Math.round(reps)); if (!(reps > 0) || fan()) return;
  const s = { id: uid(), day, reps, at: day === today() ? Date.now() : 0, upd: Date.now(), dirty: true };
  if (day === today()) {
    if (S.pend && S.pend.day !== day) flush();
    S.pend = S.pend || { day, before: D[day] || 0 };
    clearTimeout(flushT); flushT = setTimeout(flush, UNDO); // chwila na „Cofnij” i na kilka szybkich dotknięć: jedna wiadomość zamiast trzech
  }
  const was = D[day] || 0; S.sets.push(s); save(); render(); Cloud.lazy(2000); buzz(35);
  const got = C.earned(D, day, was);
  if (got.length) { medal(got); if (!quiet) snd('record'); quiet = true; }
  if (day === today()) { if (D[day] >= S.cfg.goal || !was) clearNudge(); anim(4); if (!quiet) party(was, D[day]); }
  toast(`Zapisane: ${C.pompki(reps)}${was < S.cfg.goal && D[day] >= S.cfg.goal && day === today() ? '. Cel na dziś zrobiony!' : ''}`, 'Cofnij', () => change(s.id, 0), 'set', UNDO);
}
/** Zrobione pompki zdejmują nieaktualne przypomnienie z paska telefonu. */
const clearNudge = () => navigator.serviceWorker?.getRegistration?.().then(r => r?.getNotifications({ tag: 'pompki-remind' })).then(l => l?.forEach(n => n.close())).catch(() => {});
function change(id, reps, day) {
  const s = S.sets.find(x => x.id === id); if (!s) return;
  if (reps > 0) s.reps = Math.min(5000, reps); else s.del = true;
  if (day) s.day = day;
  s.upd = Date.now(); s.dirty = true; save(); render(); Cloud.lazy(2000);
}
/** Wiadomość do kibica: liczona z tego, co zostało po ewentualnym cofnięciu. */
function flush() {
  clearTimeout(flushT); const p = S.pend; if (!p) return; S.pend = null;
  const m = C.message({ days: D, day: p.day, before: p.before, after: D[p.day] || 0, goal: S.cfg.goal, name: S.cfg.name, on: S.cfg.on, ch: S.cfg.ch, len: S.cfg.cd, dow: S.cfg.dw, used: S.meta.said = S.meta.said || [] });
  if (m) {
    S.events.unshift({ ...m, id: uid(), at: Date.now(), dirty: Cloud.enabled }); S.events = C.keepEvents(S.events);
    if (Cloud.user() && S.meta.fans) toast(`${S.cfg.fan} dostanie wiadomość`, '', null, 'sent');
  }
  save(); if (m) render(); Cloud.push();
}
addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else { render(); Cloud.sync(); } });

/* --- drobne --- */
const tt = {};
/* Otwarte okno (showModal) blokuje dotyk wszystkiego poza sobą, więc dymki na ten czas mieszkają w nim; bez tego nie dało się ich zrzucić ani dotknąć „Cofnij”. */
const undock = () => { const T = $('#toast'); if (T.parentElement !== document.body) document.body.append(T); };
function dock() { const T = $('#toast'), h = $('#live').open ? $('#live') : $('#sheet').open ? $('#sheet') : document.body; if (!T.childElementCount) return undock(); if (T.parentElement !== h) h.append(T); try { T.hidePopover(); } catch (_) {} try { T.showPopover(); } catch (_) {} }
/* Usuwanie i zmiany na dwa dotknięcia: pierwsze pyta dymkiem i podświetla przycisk, drugie w ciągu 5 s robi swoje. Dotknięcie czegoś innego albo zrzucenie dymka odwołuje. */
let arm = null;
function disarm(swiped) { if (!arm) return; clearTimeout(arm.t); document.querySelectorAll('.arm').forEach(x => x.classList.remove('arm')); if (swiped !== true) tt.ask?.remove(); $('#toast').style.top = ''; arm = null; }
function twice(key, b, q, fn) {
  if (arm?.key === key) { if (Date.now() - arm.at < 300) return; disarm(); return fn(); }
  disarm(); arm = { key, at: Date.now(), t: setTimeout(disarm, 5000) }; b?.classList.add('arm'); buzz(12); toast(q, '', null, 'ask', 5000);
  // pytanie nie może zasłaniać przycisku, na który czeka
  const T = $('#toast'), a = b?.getBoundingClientRect(), c = T.getBoundingClientRect(); if (a && c.bottom > a.top - 6 && c.top < a.bottom && c.right > a.left) T.style.top = a.bottom + 10 + 'px';
}
function toast(html, btn, fn, id = 'x', ms = 6000) {
  tt[id]?.remove(); const e = document.createElement('div'); e.innerHTML = `<div>${html.startsWith('<') ? html : esc(html)}</div>${btn ? `<button>${esc(btn)}</button>` : ''}`;
  if (btn) e.querySelector('button').onclick = () => { e.remove(); fn(); };
  $('#toast').append(e); dock(); tt[id] = e; let out = setTimeout(() => e.remove(), ms), g = null;
  // każde pływające okienko da się zrzucić palcem w lewo albo w prawo
  e.onpointerdown = v => { g = { x: v.clientX, d: 0 }; };
  e.onpointermove = v => { if (!g) return; g.d = v.clientX - g.x; if (!g.on) { if (Math.abs(g.d) < 8) return; g.on = true; clearTimeout(out); try { e.setPointerCapture(v.pointerId); } catch (_) {} e.style.transition = 'none'; } e.style.transform = `translateX(${g.d}px)`; e.style.opacity = Math.max(.25, 1 - Math.abs(g.d) / 320); };
  e.onpointerup = e.onpointercancel = () => {
    const t = g; g = null; if (!t?.on) return; e.style.transition = 'transform .18s, opacity .18s'; e.addEventListener('click', v => { v.stopPropagation(); v.preventDefault(); }, { capture: true, once: true });
    if (Math.abs(t.d) > 60) { e.style.transform = `translateX(${Math.sign(t.d) * 120}%)`; e.style.opacity = 0; setTimeout(() => e.remove(), 180); if (id === 'ask') disarm(true); } else { e.style.transform = e.style.opacity = ''; out = setTimeout(() => e.remove(), 3000); }
  };
}
/** Kibic widzi przez chwilę dokładnie to, co dostał ćwiczący. */
const sentNote = (title, body) => toast(`<small>Tak to zobaczy ${esc(S.cfg.name)}</small><br>${esc(title)}<p>${esc(body)}</p>`, '', null, 'sent', 6000);
/** Te same słowa co w bazie (pompki_reaction_note). */
const RTX = { heart: n => `❤️ ${n} przesyła serduszko`, strong: n => `💪 ${n}: ale siła!`, yum: n => `😋 ${n} oblizuje się na ten widok`, clap: n => `👏 ${n} bije brawo` };
/* Dźwięki jak w badmintonie: główny wyłącznik tylko wyszarza grupy i nie rusza ich ustawień; włączenie grupy włącza też główny. */
const SND = [['count', 'Licznik pompek', 'Każda pompka i co dziesiąta', 'rep'], ['click', 'Przyciski', 'Przyciski i przełączniki', 'tap'], ['win', 'Gratulacje i powiadomienia', 'Cel, rekord, reakcje, przypomnienia', 'goal']];
const SNDOF = { rep: 'count', ten: 'count', tap: 'click', on: 'click', off: 'click', goal: 'win', record: 'win', ding: 'win', love: 'win', react: 'win', sweep: 'click', crumple: 'click', envelope: 'click' };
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
const loveIn = () => { snd('love'); buzz([80, 110, 130]); }; // przychodzi od bliskiej osoby: serduszko jak w badmintonie
function catchUp() {
  if (fan() || document.hidden) return; let n = 0, ch = false;
  for (const e of S.events) if (e.react && e.fl !== e.react) { if (e.fl !== 0 && Date.now() - e.at < 48 * 36e5 && n < 3 && Date.now() - liveAt > 6000) { if (!n) loveIn(); setTimeout(floatUp, 700 * n++, e.react, S.cfg.fan); } e.fl = e.react; ch = true; }
  if (ch) save();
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
/* --- ludzik w logo robi trzy pompki: przy otwarciu aplikacji i po dotknięciu, jak lotka w badmintonie --- */
let logoBusy = false;
function logoPose(p) {
  const g = $('#lg'); if (!g) return; const [body, arm] = g.children, F = [104, 306], H = [350, 304], a = 17 * p * Math.PI / 180, dx = 234, dy = -124; // tułów obraca się wokół stóp, dłonie stoją
  const S = [F[0] + dx * Math.cos(a) - dy * Math.sin(a), F[1] + dx * Math.sin(a) + dy * Math.cos(a)], vx = H[0] - S[0], vy = H[1] - S[1], q = Math.hypot(vx, vy), u = 63.2, l = 64.6, t = (u * u - l * l + q * q) / (2 * q), k = Math.sqrt(Math.max(0, u * u - t * t));
  body.setAttribute('transform', `rotate(${(17 * p).toFixed(2)} ${F})`); arm.setAttribute('d', `M${S.map(v => v.toFixed(1))}L${(S[0] + vx / q * t - vy / q * k).toFixed(1)} ${(S[1] + vy / q * t + vx / q * k).toFixed(1)}L${H}`);
}
function logoReps(n = 3, ms = 560) {
  if (logoBusy || matchMedia('(prefers-reduced-motion: reduce)').matches) return; logoBusy = true; let t0 = 0;
  const step = t => { t0 ||= t; const x = (t - t0) / ms; logoPose(x < n ? (1 - Math.cos(2 * Math.PI * (x % 1))) / 2 : 0); if (x < n) requestAnimationFrame(step); else logoBusy = false; };
  requestAnimationFrame(step);
}
function anim(n) {
  if (!$('#fig') || matchMedia('(prefers-reduced-motion:reduce)').matches) return; // postać szukana w każdej klatce: odświeżenie ekranu w trakcie nie urywa ruchu
  cancelAnimationFrame(raf); const t0 = performance.now(), T = 620;
  const f = t => { const x = Math.max(0, t - t0) / T; const g = $('#fig'); if (g) g.innerHTML = figure(x >= n ? 0 : (1 - Math.cos(x * 2 * Math.PI)) / 2); if (x < n) raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f);
}

/* --- ekrany --- */
/** Zakładka „Dziś”: przed pierwszą pompką plus, potem pierścień rosnący z celem, a po celu pełne koło z ptaszkiem. */
const ring = () => {
  const n = D[today()] || 0, p = n / S.cfg.goal, base = '<circle cx="12" cy="12" r="8.5" stroke-width="3" opacity=".32"/>';
  if (p >= 1) return '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M7.8 12.300l2.900 2.900 5.500-6" style="stroke:var(--card)" stroke-width="2.6"/>';
  return base + (n ? `<circle cx="12" cy="12" r="8.5" stroke-width="3" pathLength="100" stroke-dasharray="${Math.max(3, p * 100).toFixed(1)} 100" transform="rotate(-90 12 12)"/>` : '<path d="M12 8.800v6.400M8.800 12h6.400"/>');
};
const I = { historia: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>', rekordy: '<path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4c0 3 1 5 4 5M16 6h4c0 3-1 5-4 5M12 14v4M8 20h8"/>', kibic: '<path d="M12 20S4 15 4 9.500A4 4 0 0 1 12 7a4 4 0 0 1 8 2.500C20 15 12 20 12 20z"/>' };
const TABS0 = [['dzis', 'Dziś'], ['historia', 'Historia'], ['rekordy', 'Rekordy']], hasPanel = () => fan() && !!S.cfg.cd /* baza zna już wyzwania od kibica (supabase/panel.sql) */, TABS = () => hasPanel() ? [['panel', 'Panel'], ...TABS0] : TABS0;
const LEFT = '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>', RIGHT = '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>', X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const hour = t => { const d = new Date(t); return `${d.getHours()}:${C.pad(d.getMinutes())}`; };
const bars = (list, goal, cls) => { const mx = Math.max(goal, 1, ...list.map(x => x.v)); const line = /wk/.test(cls) ? `<em style="bottom:calc(24px + ${(goal / mx * 72).toFixed(1)}%)"><u>cel ${goal}</u></em>` : ''; return `<div class="${cls}">${line}${list.map(x => `<button data-a="${x.a}" data-d="${x.d}" class="${x.v >= goal && x.v ? 'hit' : ''} ${x.now ? 'now' : ''}" aria-label="${esc(x.t)}: ${C.pompki(x.v)}">${x.v ? `<span class="n">${x.v}</span>` : ''}<i style="height:${(x.v / mx * 72).toFixed(1)}%"></i>${x.l}</button>`).join('')}</div>`; };
const weekList = w => Array.from({ length: 7 }, (_, i) => { const d = C.addDays(w, i); return { a: 'day', d, v: D[d] || 0, l: C.DNI_S[i], t: C.fmtDay(d), now: d === today() }; });

/** Przypomnienie na ekranie: od ustawionej godziny do końca dnia, dopóki jest co robić. */
function nudge() {
  const t = today(), n = D[t] || 0, g = S.cfg.goal, now = new Date(), hm = `${C.pad(now.getHours())}:${C.pad(now.getMinutes())}`, c = S.cfg;
  const slot = c.r2 && hm >= c.r2 && n < g ? 'goal' : c.r1 && hm >= c.r1 && !n ? 'start' : ''; if (!slot || fan()) return '';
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
/** Duże przyciski kibica. Seria dociera od razu, a wiadomość o niej po 4 s (czas na „Cofnij”): w tej przerwie przyciski znikają, żeby reakcja nie poszła na poprzednią serię. */
let reT = 0;
function topReact() {
  const e = S.events[0], t = today(); if (e?.day !== t) return ''; const last = Math.max(0, ...S.sets.filter(s => !s.del && s.day === t).map(s => s.at || 0)), wait = 30000 - Math.abs(Date.now() - last);
  clearTimeout(reT); if (last > e.at && wait > 0) { reT = setTimeout(() => { if (!sheet.open) render(); }, wait + 200); return '<h2>Zareaguj</h2><p class="re xl soon">Nowa seria! Za chwilę możesz zareagować.</p>'; }
  return `<h2>Zareaguj</h2>${reBar(e).replace('"re"', '"re xl"')}${tab === 'panel' ? '' : `<button class="btn wide own" data-a="write">${PEN}Napisz coś od siebie</button>`}`;
}
/** Wiadomość z reakcją należy do serii zapisanej tuż przed nią; usunięta seria zabiera ikonkę ze sobą. */
function reactOf(set) {
  const e = S.events.find(e => e.react && e.day === set.day && set.at && set.at <= e.at && !S.sets.some(x => x.day === set.day && x.at > set.at && x.at <= e.at && !(x.del && x.upd <= e.at))); return e || null;
}
const setBtn = (s, cls = '') => { const e = reactOf(s); return `<span class="st ${cls}"><button data-a="edit" data-id="${s.id}" ${fan() ? 'disabled' : 'title="Popraw albo usuń"'}><span class="n">${s.reps}</span>${s.at ? hour(s.at) : ''}${fan() ? '' : PEN}</button>${e ? `<button class="sr" data-a="rinfo" data-id="${e.id}" aria-label="Reakcja: ${REL[e.react]}">${RE[e.react]}</button>` : ''}</span>`; };
const PEN = '<svg class="pen" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19l1-4L16 5l3 3L9 18zM14 7l3 3"/></svg>';
/** Dyskretna droga do cofnięcia pomyłki: ostatni dzisiejszy zapis, a poprawianie i usuwanie dopiero w oknie. */
const lastRow = () => {
  const s = S.sets.filter(x => !x.del && x.day === today()).sort((a, b) => b.at - a.at)[0];
  return s ? `<p class="last">Ostatni zapis: ${s.reps}${s.at ? ' o ' + hour(s.at) : ''}<button data-a="edit" data-id="${s.id}">Popraw lub usuń</button></p>` : '';
};
const streakTxt = (st, n) => !st ? 'Zacznij nową serię dni' : n && st === 1 ? 'Pierwszy dzień serii' : C.dni(st) + ' z rzędu' + (n ? '' : ', nie przerwij');
const GIFT = '<svg class="gift" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7C9 7 7.500 5.700 7.500 4.500S9 3 10 3.500 12 7 12 7zm0 0c3 0 4.500-1.300 4.500-2.500S15 3 14 3.500 12 7 12 7z"/></svg>';
/** Dni wyzwania w zwykłym kalendarzu: kreska na dole pełna = zrobiony, przerywana = przed nami, szara = dzień ratunkowy. */
const chCls = (c, d) => !c || d < c.start || d > c.end || !c.req(d) ? '' : 'ch ' + (D[d] ? 'cok' : c.miss.includes(d) ? 'cmiss' : '');
const row = (cls, icon, title, text, act, btn) => `<button class="gl ${cls}" data-a="${act}">${icon}<span><b>${title}</b>${text}</span>${btn ? `<em>${btn}</em>` : ''}</button>`;
/** Finał roku i wyzwanie: jedna linijka na każde, szczegóły po dotknięciu. */
function goals() {
  const t = today(), y = t.slice(0, 4), out = [], c = chal(t), g = S.gift, has = fan() ? !!g : g?.has, who = esc(S.cfg.fan);
  const sum = C.sumRange(D, y + '-01-01', y + '-12-31'), goal = C.yearGoal(D, +y, t, S.cfg.up, S.cfg.goal), next = Math.min(...[goal, 2500, 5000, 10000, 20000].filter(n => n > sum && n <= goal)), left = next - sum;
  const was = y >= '2027' && t.slice(5, 7) > '01' && t.slice(8) <= '07' ? C.yearGoal(D, +y, C.addDays(t.slice(0, 7) + '-01', -1), S.cfg.up, S.cfg.goal) : goal;
  if (was !== goal && sum < goal) out.push(row('fin', '<span class="big2 n">' + (goal > was ? '↑' : '↓') + '</span>', `Nowy cel roku: ${C.num(goal)}`, `${goal > was ? 'Wyżej, bo tempo jest świetne.' : 'Niżej, żeby dało się zdążyć.'} Zostało ${C.num(goal - sum)}.`, 'yearview'));
  if (t.slice(5) >= '12-27' && sum && left <= 300) { const d = 32 - +t.slice(8); out.push(row('fin', '<span class="big2 n">' + left + '</span>', `Finał ${y}`, `Tyle brakuje do ${C.num(next)}. ${d > 1 ? `Zostały ${d} dni, po ${Math.ceil(left / d)} dziennie.` : 'Dziś ostatni dzień!'}`, 'yearach')); }
  if (t.slice(5) >= '12-27' && sum >= goal && !fan() && S.meta.upNo !== y) out.push(row('fin', '<span class="big2 n">✓</span>', `Cel roku zrobiony: ${C.num(goal)}`, 'Dasz radę więcej? Nie musisz.', 'yup'));
  if (t.slice(5) <= '01-10' && Object.keys(D).some(d => d.startsWith(y - 1))) out.push(row('fin', '<span class="big2 n">' + (y - 1) + '</span>', fan() ? `Rok ${y - 1}: ${esc(S.cfg.name)}` : `Twój rok ${y - 1}`, 'Zobacz podsumowanie.', 'year'));
  if (c && !(g?.opened || g?.opened_at) || c && t <= C.addDays(c.end, 7)) {
    const gift = has ? (fan() ? 'Nagroda schowana.' : `${who} schowała nagrodę.`) : fan() ? 'Wymyśl nagrodę!' : 'Prezent czeka na pomysł Julii.'.replace('Julii', who === 'Julia' ? 'Julii' : 'kibica');
    const [ti, tx] = c.over ? ['Wyzwanie ukończone!', fan() ? gift : g?.opened ? 'Nagroda otwarta.' : has ? 'Dotknij i otwórz nagrodę.' : gift] : c.lost ? ['Wyzwanie przerwane', `Po ${c.done} ${c.done === 1 ? 'dniu' : 'dniach'}. ${fan() ? 'Może zacząć od nowa.' : 'Możesz zacząć od nowa.'}`]
      : c.wait ? [`Wyzwanie: ${C.dni(c.tot)} z pompkami`, `Start za ${C.dni(c.wait)}. ${gift}`] : [`Wyzwanie: ${c.done} z ${c.tot} dni`, (c.free ? 'Dziś wolne. ' : '') + gift];
    out.push(row(fan() && !has && !c.lost ? 'ask' : c.over && has && !g?.opened && !fan() ? 'ask' : '', GIFT, ti, tx + (c.on && !c.lost ? `<u><i style="width:${c.done / c.tot * 100}%"></i></u>` : ''), 'chal', fan() && !has && !c.lost ? 'Wpisz' : ''));
  }
  return out.length ? `<div class="gls">${out.join('')}</div>` : '';
}
/** Cele trwającego tygodnia, miesiąca i roku: cel dnia razy dni robocze (szczegóły w Core: weekGoal, monthGoal, yearGoal). */
function goalOf(per) {
  const t = today(), y = t.slice(0, 4), w = C.weekStart(t), [a, b, g] = per === 'week' ? [w, C.addDays(w, 6), C.weekGoal(D, t, S.cfg.goal)] : per === 'month' ? [t.slice(0, 7) + '-01', t.slice(0, 7) + '-31', C.monthGoal(D, t, S.cfg.goal)] : [y + '-01-01', y + '-12-31', C.yearGoal(D, +y, t, S.cfg.up, S.cfg.goal)];
  return { g, sum: C.sumRange(D, a, b) };
}
const GN = { week: ['Tydzień', 'Cel tygodnia', 'Cel dnia razy 5 dni roboczych. Weekend to zapas, a gdy ćwiczysz też w weekendy, kolejne cele rosną.'], month: ['Miesiąc', 'Cel miesiąca', 'Cel dnia razy dni robocze. W trakcie miesiąca nie rośnie, a co poniedziałek może zmaleć, żeby dało się go zrobić.'], year: ['Rok', 'Cel roku', 'Gdy tempo na to pozwala, pierwszego dnia miesiąca rośnie o 2500. Gdy nie da się już zdążyć, maleje. W grudniu nie rośnie.'] };
const gbar = (sum, g) => `<u><i style="width:${Math.min(100, sum / g * 100)}%"></i></u>`;
/** Trzy cele obok siebie: ekran „Dziś” i panel kibica. */
const goals3 = () => `<section><h2>Cele</h2><div class="g3">${['week', 'month', 'year'].map(p => { const { g, sum } = goalOf(p); return `<button data-a="gview" data-k="${p}"><b>${GN[p][0]}</b><span>${sum >= g ? `${C.num(sum)}, cel zrobiony` : `${C.num(sum)} z ${C.num(g)}`}</span>${gbar(sum, g)}</button>`; }).join('')}</div></section>`;
function goalBar(per) {
  const { g, sum } = goalOf(per), left = g - sum, y = +today().slice(0, 4), more = per === 'year' && left <= 0 && !fan() ? `<button class="txt" style="padding:0" data-a="yup">Dam radę więcej</button>` : '';
  return `<div class="yb"><div class="row"><span>${GN[per][1]}<small>${left <= 0 ? 'Zrobiony!' : `Zostało ${C.num(left)}`}</small></span><b class="n">${C.num(g)}</b></div>${gbar(sum, g)}${per !== 'year' || y > 2026 ? `<p class="dim">${fan() ? GN[per][2].replace('gdy ćwiczysz', 'gdy ćwiczy') : GN[per][2]}</p>` : ''}${more}</div>`;
}
/** Zrobiony cel roku sam nie rośnie; podnosi go tylko ćwiczący. */
function upSheet() {
  const y = +today().slice(0, 4), g = C.yearGoal(D, y, today(), S.cfg.up, S.cfg.goal), n = C.raiseTo(D, y, today(), g, S.cfg.goal), sum = C.sumRange(D, y + '-01-01', y + '-12-31'); if (fan() || sum < g) return;
  open('Cel roku zrobiony!', `<p>Masz ${C.pompki(sum)} w ${y} roku, a cel to ${C.num(g)}. Dasz radę więcej? Do ${C.num(n)} brakuje ${C.num(n - sum)}.</p><div class="stack"><button class="btn go" data-a="yupdo" data-n="${n}">Podnieś do ${C.num(n)}</button><button class="btn" data-a="yupno">Zostaje ${C.num(g)}</button></div>`);
}
const past = () => S.gh?.length ? `<section><h2>Zdobyte nagrody</h2>${S.gh.map(x => `<div class="row"><span>${esc(x.text)}<small>${C.dni(x.days)}${x.start ? `, od ${C.fmtDay(x.start, true)}` : ''}</small></span></div>`).join('')}</section>` : '';
const spareTxt = c => !c.spare ? '' : `<div class="row"><span>${c.spare > 1 ? 'Dni ratunkowe' : 'Dzień ratunkowy'}<small>${c.spare > 1 ? 'Tyle opuszczonych dni nie przerywa wyzwania' : 'Jeden opuszczony dzień nie przerywa wyzwania'}</small></span><b>${c.spare > 1 ? `zużyte ${c.miss.length} z ${c.spare}` : c.miss.length ? 'zużyty ' + C.fmtDay(c.miss[0]) : 'w zapasie'}</b></div>`;
/** Szczegóły wyzwania dla ćwiczącego: zamknięty prezent aż do końca. Kibic ma to samo w panelu. */
function chalSheet() {
  if (hasPanel()) return nav('panel'); if (fan()) return chEdit(); const t = today(); const c = chal(t); if (!c) return; const g = S.gift, has = g?.has, open2 = g?.opened, who = esc(S.cfg.fan);
  open(`Wyzwanie: ${C.dni(c.tot)}`, `<div class="medal gf ${open2 ? 'op' : ''}">${GIFT}${g?.reward ? `<b>${esc(g.reward)}</b><p>Nagroda od: ${who}. Zasłużona!</p>` : `<p>${has ? c.over ? 'Udało się! Prezent możesz już otworzyć.' : `${who} schowała tu nagrodę. Otworzy się, gdy ukończysz wyzwanie.` : `${who} może tu schować nagrodę. Dostanie o tym powiadomienie.`}</p>`}</div>
    ${c.over && has && !open2 ? '<button class="btn go wide" data-a="opengift">Otwórz nagrodę</button>' : ''}<p class="dim" style="margin:4px 0 8px">${C.cap(C.dowTxt(S.cfg.dw || 127))} choć jedna seria. Liczy się regularność, nie wynik. Dni wyzwania mają kreskę w kalendarzu.</p>
    <div class="row"><span>Czas</span><b>${C.fmtDay(c.start)} – ${C.fmtDay(c.end)}</b></div><div class="row"><span>Zrobione dni</span><b>${c.done} z ${c.tot}</b></div>${spareTxt(c)}
    <div class="stack">${c.lost && !open2 ? '<button class="btn go" data-a="restart">Zacznij od nowa dzisiaj</button>' : ''}<button class="btn" data-a="chcal">Pokaż w kalendarzu</button></div>${past()}`);
}

/* --- panel kibica --- */
const CHEER = { no: ['Dasz radę, wierzę w Ciebie! 💪', 'Jedna seria i masz z głowy 😉', 'Prezent czeka, a ja razem z nim 🎁', 'Kto dziś zrobi pompki, ten dostanie buziaka 😘', 'Podłoga tęskni za Tobą 😄', 'Zrób dziesięć dla mnie ❤️', 'Popatrzę, jak ćwiczysz? 😏', 'Nie odpuszczaj, tak dobrze Ci idzie!'], yes: ['Jestem z Ciebie dumna ❤️', 'Widziałam! Robisz wrażenie 😍', 'Mój siłacz 💪', 'Tak trzymaj, nagroda coraz bliżej 🎁', 'Te ramiona to na mnie działają 😏', 'Jeszcze jedna seria? 😉'] };
/** Cztery propozycje na dziś, inne każdego dnia i inne przed treningiem niż po nim. */
const cheers = () => { const l = CHEER[D[today()] ? 'yes' : 'no'], k = Math.round(Date.parse(today()) / 864e5); return [0, 1, 2, 3].map(i => l[(k + i) % l.length]); };
const cheerBox = (id, txt = '') => `<div class="chr">${cheers().map(x => `<button data-a="chset" data-f="${id}">${x}</button>`).join('')}</div><textarea id="${id}" class="cht" maxlength="200" placeholder="Albo napisz coś od siebie" aria-label="Wiadomość">${esc(txt)}</textarea><button class="btn go wide" data-a="cheer" data-f="${id}">Wyślij</button>`;
/** Małe okienko „Napisz”: z ekranu, z dzwonka, z dymku i z powiadomienia systemowego. */
function writeSheet(txt = '') { if (fan()) open(`Wiadomość do: ${esc(S.cfg.name)}`, cheerBox('wtxt', txt), 'write'); }
/** Wysyła słowa zachęty; błąd zostawia tekst, żeby nie przepadł. */
async function sendCheer(t) {
  const m = await Cloud.cheer(t).catch(() => 'net'); if (m) { toast(/too_many/.test(m) ? 'Na dziś już dość wiadomości.' : 'Nie wysłano. Spróbuj z internetem.'); return false; }
  snd('react'); floatUp('heart'); sentNote(`💌 ${S.cfg.fan} pisze`, t); return true;
}
function panel() {
  const t = today(), n = D[t] || 0, g = S.cfg.goal, me = esc(S.cfg.name), c = chal(t), gf = S.gift, end = gf?.opened_at;
  const [ti, tx, btn] = !c ? ['Nie ma jeszcze wyzwania', 'Wyznacz, ile dni ma ćwiczyć, i schowaj nagrodę.', 'Wyznacz wyzwanie'] : end ? ['Nagroda odebrana!', `${me} ma to za sobą. Pora na kolejny cel.`, 'Wyznacz nowe wyzwanie'] : c.over ? ['Wyzwanie ukończone!', gf ? `Teraz ${me} może otworzyć nagrodę. Potem wyznaczysz kolejną.` : 'Wpisz nagrodę, żeby mógł ją otworzyć.', gf ? 'Zmień nagrodę' : 'Wpisz nagrodę']
    : c.lost ? ['Wyzwanie przerwane', `Zrobione dni: ${c.done}. Możesz dać mu nowy start.`, 'Wyznacz nowy start'] : c.wait ? [`Wyzwanie: ${C.dni(c.tot)}`, `Start za ${C.dni(c.wait)}, ${C.fmtDay(c.start)}. Ćwiczy ${C.dowTxt(S.cfg.dw || 127)}.`, gf ? 'Zmień dni albo nagrodę' : 'Schowaj nagrodę'] : [c.free ? 'Dziś dzień wolny' : `Dzień ${c.nr} z ${c.tot}`, `Zrobione dni: ${c.done}${c.free ? ' z ' + c.tot : ''}. Ćwiczy ${C.dowTxt(S.cfg.dw || 127)}. Koniec ${C.fmtDay(c.end)}.`, gf ? 'Zmień dni albo nagrodę' : 'Schowaj nagrodę'];
  return `<h1>Twój panel</h1><div class="cols pcols"><div><button class="pst" data-a="tab" data-k="dzis"><span>${me} dzisiaj<small>${streakTxt(C.streak(D, t), n)}</small></span><b class="n">${n}</b><em>${n >= g ? 'cel zrobiony' : 'z ' + g}</em>${gbar(n, g)}</button>${topReact()}
    <section><h2>Wyzwanie i nagroda</h2><div class="pch"><div>${GIFT}<span><b>${ti}</b>${tx}</span></div>${c && !end && !c.lost && !c.wait ? gbar(c.done, c.tot) : ''}${gf?.text ? `<p>${end ? 'Nagroda' : 'W prezencie'}: ${esc(gf.text)}</p>` : ''}<button class="btn go wide" data-a="chedit">${btn}</button></div></section>
    <section><h2>Zmotywuj go</h2>${cheerBox('cheer')}</section></div>
    <div><section><h2>Przypomnienia dla Ciebie</h2><div class="row"><span id="lfr">Przypomnij mi, żeby go zmotywować<small>Gdy trwa wyzwanie, a on dziś jeszcze nie ćwiczył. O 21:00 drugi raz, jeśli dalej nic</small></span><input type="time" id="frt" value="${S.meta.fr || '18:00'}" aria-labelledby="lfr" ${S.meta.fr ? '' : 'disabled'}><input type="checkbox" class="sw" id="frs" aria-labelledby="lfr" ${S.meta.fr ? 'checked' : ''}></div><div class="row"><span id="lfc">Jego przypomnienia także do mnie<small>Gdy aplikacja przypomina mu o pompkach</small></span><input type="checkbox" class="sw" id="fcs" aria-labelledby="lfc" ${S.meta.fc === false ? '' : 'checked'}></div><p class="dim" style="padding-top:10px">Zawsze dostaniesz: podsumowanie tygodnia wyzwania, wiadomość o dniu przerwy i o końcu wyzwania.</p></section>${goals3()}${past()}</div></div>`;
}
/** Ustawianie wyzwania: długość i data końca to jedno, zmiana jednego przestawia drugie. Trwającego nie da się przesunąć, tylko skrócić albo wydłużyć. */
let cdw = 127; // zaznaczone dni tygodnia w otwartym oknie
function chEdit() {
  const t = today(), c = chal(t), end = S.gift?.opened_at, only = c?.over && !end || !hasPanel(), run = c && !end && !c.lost && S.cfg.ch <= t, st = !c || end || c.lost ? C.addDays(t, c?.lost && !end ? 0 : 1) : S.cfg.ch, len = end || !c ? 30 : c.len; cdw = S.cfg.dw || 127;
  open(only ? 'Nagroda' : !c || end ? 'Nowe wyzwanie' : 'Zmień wyzwanie', `${only ? `<input type="hidden" id="cs" value="${st}"><input type="hidden" id="cd" value="${len}">` : `<div class="row"><span>Start${run ? '<small>Już trwa</small>' : ''}</span><input type="date" id="cs" value="${st}" min="${run ? st : t}" ${run ? 'disabled' : ''} aria-label="Start"></div>
    <div class="row"><span>Ile dni</span><div class="pm"><button data-a="chn" data-n="-1" aria-label="Mniej dni">−</button><input id="cd" class="n" inputmode="numeric" value="${len}" aria-label="Ile dni"><button data-a="chn" data-n="1" aria-label="Więcej dni">+</button></div></div><div class="chr prs">${[7, 14, 30, 60, 100].map(x => `<button data-a="chn" data-v="${x}">${x}</button>`).join('')}</div>
    <div class="row"><span>Koniec</span><input type="date" id="ce" value="${C.addDays(st, len - 1)}" min="${C.addDays(st, 2)}" aria-label="Koniec"></div>
    <p class="wdl">W które dni ma ćwiczyć</p><div class="wd">${C.DNI_S.map((x, i) => `<button data-a="chw" data-i="${i}" aria-pressed="${!!(cdw >> i & 1)}" aria-label="${C.DNI[i]}">${x}</button>`).join('')}</div><p class="dim" id="cx"></p>`}
    <label class="f">Nagroda<textarea id="rew" maxlength="300" placeholder="Np. kolacja w ulubionej restauracji">${esc(end ? '' : S.gift?.text || '')}</textarea></label><p class="bad" id="err"></p><button class="btn go wide" data-a="chsave">${only || run ? 'Zapisz zmiany' : 'Zapisz wyzwanie'}</button><p class="dim" style="margin-top:10px">${esc(S.cfg.name)} dostanie wiadomość o zmianie, ale nie zobaczy, co jest w prezencie.</p>`); chSync();
}
/** Podpowiedź pod dniami: ile wypada dni ćwiczeń i ile przerw wybaczamy; liczy to ta sama funkcja co resztę. */
function chSync(from) {
  const s = $('#cs'), n = $('#cd'), e = $('#ce'); if (!e || !s.value) return;
  if (from === 'ce') { if (e.value) n.value = Math.round((Date.parse(e.value) - Date.parse(s.value)) / 864e5) + 1; } else if (+n.value >= 1) e.value = C.addDays(s.value, Math.min(365, +n.value) - 1);
  e.min = C.addDays(s.value, 2); const c = +n.value >= 1 && +n.value <= 365 ? C.challenge({}, s.value, s.value, +n.value, cdw) : null;
  if ($('#err')) $('#err').textContent = ''; $('#cx').textContent = c ? `Dni ćwiczeń: ${c.tot}. ${c.spare ? c.spare === 1 ? 'Jeden opuszczony mu wybaczamy.' : `${C.dni(c.spare)} przerwy mu wybaczamy.` : 'Bez ani jednego dnia przerwy.'}` : '';
}
/** Rok w liczbach, liczony z tych samych danych co reszta. */
function yearSheet(y) {
  y = String(y > 2000 ? y : today().slice(5) <= '02-01' ? today().slice(0, 4) - 1 : today().slice(0, 4)); const d = Object.fromEntries(Object.entries(D).filter(([k]) => k.startsWith(y))), n = Object.keys(d).length, sum = C.sumRange(d, '0', '9'), b = k => C.ranking(d, k)[0], ls = C.longestStreak(d);
  if (!n) return; const mt = C.tally(D, 'month', y), yb = C.badges(D, 'year', y), cnt = [0, 0, 0, 0, 0]; Object.values(mt).forEach(x => x.forEach((v, i) => { cnt[i] += v; })); yb.forEach(x => { if (x.tier) cnt[x.tier]++; });
  open(fan() ? `Rok ${y}: ${esc(S.cfg.name)}` : `Twój rok ${y}`, `<div class="yr1"><span class="n">${C.num(sum)}</span>${C.plural(sum, 'pompka', 'pompki', 'pompek')} w ${n} ${n === 1 ? 'dniu' : 'dniach'}</div>
    <div class="row"><span>Najlepszy dzień<small>${C.fmtDay(b('day').key)}</small></span><b class="n">${b('day').sum}</b></div><div class="row"><span>Najlepszy tydzień<small>${C.fmtWeek(b('week').key)}</small></span><b class="n">${b('week').sum}</b></div><div class="row"><span>Najlepszy miesiąc<small>${C.fmtMonth(b('month').key)}</small></span><b class="n">${C.num(b('month').sum)}</b></div>
    <div class="row"><span>Najdłuższa seria</span><b>${C.dni(ls.n)}</b></div><div class="row"><span>Średnio w dniu z pompkami</span><b class="n">${Math.round(sum / n)}</b></div><div class="row"><span>Medale</span><div class="cnt" style="margin:0">${[4, 3, 2, 1].filter(i => cnt[i]).map(i => disc(i, cnt[i])).join('') || 'jeszcze żadnego'}</div></div>`);
}

/* --- centrum powiadomień jak w badmintonie: dzwonek z licznikiem, różowe wiadomości, okrągłe reakcje, po wysłaniu zostaje wybrana --- */
function badge() {
  const n = (S.notes || []).filter(x => !x.read && !x.arch).length; document.querySelectorAll('.bdg').forEach(b => { b.hidden = !n; b.textContent = n > 99 ? '99+' : n; });
  document.querySelectorAll('.top .bell').forEach(b => b.setAttribute('aria-label', n ? `Powiadomienia, nowe: ${n}` : 'Powiadomienia'));
  try { n ? navigator.setAppBadge?.(n)?.catch?.(() => {}) : navigator.clearAppBadge?.()?.catch?.(() => {}); } catch (_) {}
}
const marks = () => S.meta.mark = { read: [], del: [], on: [], off: [], un: [], ...S.meta.mark };
function mark(ids, del) {
  if (!ids.length) return; const m = marks();
  if (del) { S.notes = S.notes.filter(n => !ids.includes(n.id)); m.del.push(...ids); } else { S.notes.forEach(n => { if (ids.includes(n.id)) { n.read = true; n.un = false; } }); m.un = m.un.filter(x => !ids.includes(x)); m.read.push(...ids); }
  save(); badge(); Cloud.lazy();
}
/** „Nieprzeczytane” zostaje nowe także po zamknięciu centrum, aż do dotknięcia wiadomości. */
function unmark(ids) {
  const m = marks(); S.notes.forEach(n => { if (ids.includes(n.id)) { n.read = false; n.un = true; } });
  m.read = m.read.filter(x => !ids.includes(x)); m.un.push(...ids); save(); badge(); Cloud.lazy();
}
const ago = t => { const m = Math.round((Date.now() - t) / 6e4), d = C.ymd(new Date(t)); return m < 1 ? 'teraz' : m < 60 ? m + ' min temu' : d === today() ? 'dzisiaj o ' + hour(t) : d === C.addDays(today(), -1) ? 'wczoraj o ' + hour(t) : C.fmtDay(d) + ' o ' + hour(t); };
const REL = { heart: 'serduszko', strong: 'siłę', yum: 'mniam', clap: 'brawa' };
const BIN = '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>', BOX = '<svg viewBox="0 0 24 24"><rect x="2.5" y="4" width="19" height="5" rx="1"/><path d="M4.500 9v10a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V9M10 13h4"/></svg>', BACK = '<svg viewBox="0 0 24 24"><path d="M9 7 4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2"/></svg>';
let msel = null; // zaznaczanie wiadomości (Set id): przytrzymanie, potem dotykanie; pasek akcji na dole, jak w badmintonie
function noteItem(n) {
  const m = n.title.match(/^(\p{Extended_Pictographic}\uFE0F?)\s+(.*)$/u), e = fan() && n.ev ? S.events.find(x => x.id === n.ev) : null;
  const re = e && !msel ? e.react ? `<span class="nr on">${RE[e.react]}</span>` : `<div class="nrs"><small>Zareaguj</small>${Object.entries(RE).map(([k, x]) => `<button class="nr" data-a="nreact" data-id="${e.id}" data-n="${n.id}" data-k="${k}" aria-label="Wyślij ${REL[k]}">${x}</button>`).join('')}</div>` : '';
  // własny tekst to dodatek do reakcji; przy starych wiadomościach go nie ma
  const own = fan() && !msel && !n.arch && Date.now() - n.at < 864e5 ? `<button class="nwr" data-a="write" data-n="${n.id}">${PEN}Napisz</button>` : '';
  return `<article class="nt ${n.read ? 'read' : ''} ${msel?.has(n.id) ? 'sel' : ''} k-${esc(n.kind)}" data-id="${n.id}"><button class="nm" data-a="ntopen" data-id="${n.id}"${msel && !n.arch ? ` aria-pressed="${msel.has(n.id)}"` : ''}><span class="ni" aria-hidden="true">${m ? m[1] : '🔔'}</span><span><b>${esc(m ? m[2] : n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}<time>${n.arch ? C.fmtDay(C.ymd(new Date(n.at)), true) + ', ' + hour(n.at) : ago(n.at)}</time></span>${n.read ? '' : '<i class="dot" aria-label="Nowe"></i>'}</button>${re}${own}${n.arch ? `<button class="nx" data-a="ntback" data-id="${n.id}" aria-label="Przenieś z powrotem do powiadomień">${BACK}</button><button class="nx nxb" data-a="ntpurge" data-id="${n.id}" aria-label="Usuń na zawsze">${BIN}</button>` : ''}</article>`;
}
const inbox = () => (S.notes || []).filter(n => !n.arch), kept = () => (S.notes || []).filter(n => n.arch);
/** Archiwum: ten sam wiersz ze znacznikiem; „Wyczyść” go nie rusza, a na nowym telefonie wraca razem z resztą. */
function keep(id, on) {
  const n = S.notes.find(x => x.id === id); if (!n) return; n.arch = on; n.read = true;
  const m = marks(); m.on = m.on.filter(x => x !== id); m.off = m.off.filter(x => x !== id); m[on ? 'on' : 'off'].push(id);
  save(); badge(); paintNotes(); Cloud.lazy();
}
const archHtml = () => { const l = kept(); return l.length ? l.map(noteItem).join('') : `<p class="dim" style="padding:12px 0 26px">Tu trafią powiadomienia, które chcesz zachować. W dzwonku przesuń wiadomość w lewo albo zaznacz kilka i dotknij ikony pudełka.</p>`; };
function archive() { open('Archiwum powiadomień', `<div id="nl">${archHtml()}</div>`, 'arch'); }
/* ikony i układ narzędzi z badmintona: koperta, miotełka, „zaznacz wszystkie” */
const ENV = open => `<svg class="env" viewBox="0 0 24 24">${open ? '<path d="M3 10.2 12 4l9 6.2V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="m3 10.2 9 6.1 9-6.1"/>' : '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6 8.5 6.400L20.500 6"/>'}</svg>`;
const BROOM = '<svg viewBox="0 0 24 24"><path d="M10.6 9V3.6a1.4 1.4 0 0 1 2.8 0V9"/><rect x="8.4" y="9" width="7.2" height="3" rx="1"/><path d="M8.6 12c-1.6 2-2.6 4.4-2.6 6.8 0 1.4 1 2.2 2.4 2.2h7.2c1.9 0 3.2-1.2 3.4-2.9-1.6.5-3.3-.1-4.1-1.5"/><path d="M15.4 12c.3 1.9 1 3.6 2.2 5M11 16.5c-.4 1.3-.5 2.6-.3 4"/></svg>';
const ALLI = on => { const l = y => `<rect x="3" y="${y}" width="7" height="7" rx="1.8"/>${on ? `<path d="m4.9 ${y + 3.6} 1.300 1.300 2.100-2.600"/>` : ''}<path d="M14 ${y + 3.5}h7"/>`; return `<svg viewBox="0 0 24 24">${l(4)}${l(13.5)}</svg>`; };
const tool = (a, icon, label, off = false, cls = '') => `<button class="tl ${cls}" data-a="${a}" ${off ? 'disabled' : ''}>${icon}<span>${label}</span></button>`;
function notesHtml() {
  const l = inbox(), n = l.filter(x => !x.read).length; if (msel) for (const id of msel) if (!l.some(x => x.id === id)) msel.delete(id); if (!l.length) msel = null;
  if (!l.length) return `<p class="dim" style="padding:20px 0 30px;text-align:center">${Cloud.user() ? 'Brak powiadomień' : 'Zaloguj się, żeby dostawać powiadomienia.'}</p>`;
  if (!msel) return `<div class="nbar"><span class="dim">${n ? `${n} ${C.plural(n, 'nowe', 'nowe', 'nowych')}` : 'Wszystkie przeczytane'}</span><div class="tls">${tool('ntread', ENV(true), 'Przeczytaj wszystkie', !n)}${tool('ntclear', BROOM, 'Wyczyść')}</div></div>${l.map(noteItem).join('')}`;
  const k = msel.size, all = k === l.length, rd = !k || l.some(x => msel.has(x.id) && !x.read);
  return `<div class="nbar nsel"><span class="dim">${k} ${C.plural(k, 'zaznaczone', 'zaznaczone', 'zaznaczonych')}</span><button class="txt nall" data-a="ntall" aria-pressed="${all}">${ALLI(!all)}${all ? 'Odznacz wszystkie' : 'Zaznacz wszystkie'}</button></div>${l.map(noteItem).join('')}
    <div class="nact" role="toolbar" aria-label="Akcje dla zaznaczonych">${tool('ntsel', X, 'Anuluj', false, 'mut')}${k ? tool(rd ? 'ntreadsel' : 'ntunsel', ENV(rd), rd ? 'Oznacz jako przeczytane' : 'Oznacz jako nieprzeczytane') : ''}${tool('ntkeepsel', BOX, 'Archiwum', !k, 'gold')}${tool('ntdelsel', BIN, 'Usuń', !k, 'bad')}</div>`;
}
/** Koperta najpierw rusza klapką, potem zmienia się lista. */
function flap(open, fn) { snd('envelope'); const i = sheet.querySelector('[data-a=ntread] .env, [data-a=ntreadsel] .env, [data-a=ntunsel] .env'); if (i) { i.closest('button').disabled = true; i.outerHTML = ENV(!open); } setTimeout(() => { fn(); if (/^notes$/.test(sheet.dataset.k)) paintNotes(); }, 280); }
function notes() { msel = null; open('Powiadomienia', `<div id="nl">${notesHtml()}</div>`, 'notes'); Cloud.poke(); }
function paintNotes() { const x = $('#nl'), y = sheet.scrollTop; if (x) { x.innerHTML = sheet.dataset.k === 'arch' ? archHtml() : notesHtml(); sheet.scrollTop = y; } }
/* --- pierwsze wejście z linku od ćwiczącego, jak zaproszenie w badmintonie: najpierw o co chodzi, potem instalacja, logowanie, powiadomienia i nagroda ---
   Postęp trzymamy osobno od danych: na Androidzie zainstalowana aplikacja dzieli tę pamięć z Chrome i zaczyna tam, gdzie skończył Chrome. */
const IK = 'pompki-intro', UA = navigator.userAgent, ANDROID = /Android/i.test(UA), INAPP = /FBAN|FBAV|FB_IAB|Instagram|Messenger|; wv\)|Line\//i.test(UA), alone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let intro = null, introKey = '', introTry = false, introSaw = ''; try { intro = JSON.parse(localStorage.getItem(IK)); } catch (_) {}
const introSet = x => { intro = x && { ...intro, ...x }; if (!introTry) try { localStorage.setItem(IK, JSON.stringify(intro || { end: 1 })); } catch (_) {} paintIntro(); };
const STEPS = [['about', 'Poznaj'], ['install', 'Instalacja'], ['login', 'Logowanie'], ['push', 'Wiadomości'], ['gift', 'Nagroda']];
function introStep() {
  if (introTry) return intro.at; const w = Cloud.user();
  return INAPP ? 'inapp' : !intro.seen ? 'about' : !alone() && ANDROID && !intro.noinst ? 'install' : !w ? 'login' : !fan() ? 'wait' : pushState !== 'on' && !intro.nopush ? 'push' : S.cfg.ch && !S.gift && !intro.nogift ? 'gift' : 'end';
}
const intent = pkg => { const u = new URL(Cloud.link(intro.code || '') + (intro.by ? '&od=' + encodeURIComponent(intro.by) : '')); return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;${pkg ? 'package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(u.href) + ';' : 'action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;'}end`; };
const pts = l => `<ul class="ipts">${l.map(([e, t, x]) => `<li><span>${e}</span><p><b>${t}</b>${x}</p></li>`).join('')}</ul>`;
function introBody(k) {
  const by = esc(intro.by || (fan() ? S.cfg.name : '') || 'Krzysztof'), skip = (f, t) => `<button class="txt skip" data-a="iset" data-f="${f}">${t}</button>`, inst = introTry || installEv;
  return {
    inapp: () => `<h1>Otwórz w Chrome</h1><p>Tutaj nie da się zainstalować aplikacji ani zalogować.</p><a class="btn go wide" href="${esc(intent(true))}">Otwórz w Chrome</a><p class="dim">Nie działa? Dotknij trzech kropek u góry i wybierz otwieranie w przeglądarce.</p>`,
    about: () => `<h1>Co tu znajdziesz</h1><p>${by} robi pompki, a Ty dostajesz takie wiadomości:</p>
      <div class="nt demo"><div class="nm"><span class="ni">💪</span><span><b>${by} dołożył serię, ma już 40</b><span>Do celu zostało 20.</span></span></div><div class="nrs"><small>Zareaguj</small>${Object.entries(RE).map(([x, e]) => `<button class="nr" data-a="idemo" data-k="${x}" aria-label="${REL[x]}">${e}</button>`).join('')}</div></div><p class="dim" id="idemo">Dotknij ikonki i zobacz, co się stanie.</p>
      ${pts([['🎁', 'Wymyślasz nagrodę', 'Za wytrwanie w wyzwaniu. Do końca zobaczy tylko zamknięty prezent.'], ['📅', 'Widzisz, jak mu idzie', 'Dzisiejszy wynik, kalendarz, rekordy i osiągnięcia.']])}<button class="btn go wide" data-a="iset" data-f="seen">Dalej</button>`,
    install: () => intro.inst ? `<h1>Zainstalowano!</h1><p>Dokończymy już w aplikacji. Od teraz otwieraj ją z ekranu telefonu.</p><a class="btn go wide" href="${esc(intent())}">Otwórz aplikację</a><p class="dim">Nie otwiera się? Poszukaj ikony <b>Pompki</b> na ekranie telefonu. Czasem pojawia się po kilkunastu sekundach.</p>`
      : `<h1>Zainstaluj aplikację</h1><div class="iapp"><img src="icons/icon-192.png" alt="" width="64" height="64"><p>Pompki pojawią się na ekranie telefonu jak zwykła aplikacja. Otworzysz je jednym dotknięciem i dostaniesz powiadomienia.</p></div>
      ${inst ? `<ol class="how"><li>Dotknij <b>Zainstaluj</b> poniżej</li><li>W okienku Chrome potwierdź <b>Zainstaluj</b></li><li>Otwórz <b>Pompki</b> z ekranu telefonu</li></ol><button class="btn go wide" data-a="iinst">Zainstaluj</button>` : `<ol class="how"><li>Dotknij <b>⋮</b> w prawym górnym rogu Chrome</li><li>Wybierz <b>Zainstaluj aplikację</b> lub <b>Dodaj do ekranu głównego</b></li><li>Potwierdź <b>Zainstaluj</b></li><li>Otwórz <b>Pompki</b> z ekranu telefonu</li></ol>`}${skip('noinst', 'Nie da się? Zostań w przeglądarce')}`,
    login: () => Cloud.ready() || introTry ? `<h1>Zaloguj się</h1><p>Tylko raz. ${by} połączy się z Tobą sam.</p>${introTry ? '<p class="dim">To samo konto co w badmintonie.</p><button class="btn go wide" data-a="iset" data-f="x">Zaloguj przez Google</button>' : login()}` : `<h1>Zaloguj się</h1><p class="dim">Łączę się. Jeśli to trwa, sprawdź internet.</p>`,
    wait: () => `<h1>Łączę z: ${by}</h1><p class="dim">To potrwa chwilę. Potrzebny jest internet.</p>`,
    push: () => `<h1>Włącz powiadomienia</h1><p>Dzięki nim telefon da znać, gdy ${by} zrobi serię, cel albo rekord. Zareagujesz prosto z powiadomienia.</p><ol class="how"><li>Dotknij <b>Włącz</b> poniżej</li><li>W okienku telefonu wybierz <b>Zezwól</b></li></ol><p class="bad" id="ierr">${/denied|unsupported|error/.test(pushState) ? PUSH[pushState] : ''}</p><button class="btn go wide" data-a="ipush">Włącz</button>${skip('nopush', 'Później')}`,
    gift: () => `<h1>Wymyśl nagrodę</h1><p>Od ${C.fmtDay(S.cfg.ch || today())} ${by} podejmuje wyzwanie: ${C.dni(chal()?.tot || 30)} z pompkami. Co dostanie, jeśli mu się uda?</p><div class="gf">${GIFT}</div><textarea id="irew" maxlength="300" placeholder="Np. kolacja w ulubionej restauracji" aria-label="Nagroda"></textarea><p class="bad" id="ierr"></p><button class="btn go wide" data-a="irew">Schowaj do prezentu</button><p class="dim">Zobaczy tylko, że prezent czeka. Możesz go zmienić, dopóki jest zamknięty.</p>${skip('nogift', 'Wymyślę później')}`,
    end: () => `<h1>Gotowe!</h1><p>Tu wszystko znajdziesz:</p>${pts([['🔔', 'Dzwonek u góry', 'Wszystkie wiadomości. Tam reagujesz i czytasz starsze.'], ...(hasPanel() || introTry ? [['❤️', 'Panel', 'Wyzwanie i nagroda, słowa zachęty i Twoje przypomnienia.']] : []), ['💪', 'Dziś', 'Ile pompek jest na liczniku.'], ['📅', 'Historia', 'Kalendarz dzień po dniu.'], ['🏆', 'Rekordy', 'Najlepsze wyniki i osiągnięcia.'], ['⚙️', 'Ustawienia', 'Suwaki u góry po prawej: dźwięki i powiadomienia.']])}<button class="btn go wide" data-a="iend">${introTry ? 'Zakończ podgląd' : 'Zaczynamy'}</button>`,
  }[k]();
}
function paintIntro() {
  const b = $('#intro'); if (!intro || intro.end) { if (!b.hidden) { b.hidden = true; b.innerHTML = ''; introKey = ''; $('#app').inert = false; render(); } return; }
  const k = introStep(), key = [k, !!installEv, intro.inst, Cloud.ready(), pushState, S.cfg.ch].join(); if (key === introKey) return;
  const n = STEPS.findIndex(x => x[0] === (k === 'wait' ? 'login' : k)); introKey = key; b.hidden = false; $('#app').inert = true; if (k !== introSaw) b.scrollTop = 0; introSaw = k;
  b.innerHTML = `<div class="ibox"><header><img src="icons/icon.svg" alt="" width="44" height="44"><b>${introTry ? 'Podgląd: to zobaczy ' + esc(S.cfg.fan) : esc(intro.by || 'Krzysztof') + ' zaprasza Cię do kibicowania'}</b>${introTry ? `<button class="ico" data-a="iend" aria-label="Zamknij podgląd">${X}</button>` : ''}</header>
    <ol class="isteps">${STEPS.map(([, l], i) => `<li class="${k === 'end' || i < n ? 'done' : i === n ? 'now' : ''}"><i>${k === 'end' || i < n ? '✓' : i + 1}</i>${l}</li>`).join('')}</ol><section>${introBody(k)}</section></div>`;
}
const introNext = f => { if (introTry) { const o = [...STEPS.map(x => x[0]), 'end']; return introSet({ at: o[o.indexOf(intro.at) + 1] }); } introSet({ [f]: 1 }); };
/** Kibic połączony starszą drogą albo na nowym telefonie też dostaje te kroki, raz na telefon. */
function welcome() {
  if (introTry) return; if (!intro && fan() && Cloud.user()) return introSet({ by: S.cfg.name });
  if (intro && !intro.end && Cloud.user() && !fan() && !S.join && S.meta.code) return introSet(null); // własny albo nieaktualny link
  paintIntro(); news();
}
/* „Co nowego”: po aktualizacji pokazuje się samo, raz na wydanie, a w ustawieniach jest zawsze.
   Przy każdej nowości dopisz wpis NA GÓRZE: v = numer wydania, ok = warunek, fan = co widzi kibic, own = co widzi ćwiczący. Brak listy dla roli = nic się jej nie pokazuje. */
const NEWS = [
  { v: 41, day: '2026-12-31',
    fan: me => [['🎯', 'Cel na 2027: 5000', `Rośnie razem z pompkami. Gdy ${me} ma dobre tempo, na początku miesiąca cel idzie w górę o 2500.`]],
    own: () => [['🎯', 'Cel na 2027: 5000', 'Rośnie razem z Twoimi pompkami. Gdy masz dobre tempo, na początku miesiąca cel idzie w górę o 2500. Gdy nie da się już zdążyć, maleje.']] },
  { v: 39, day: '2026-12-31',
    fan: me => [['📅', 'Wybierasz dni ćwiczeń', `W ustawieniach wyzwania zaznaczasz dni tygodnia, na przykład od poniedziałku do piątku. W pozostałe ${me} ma wolne i nic nie przepada.`], ['🔔', 'On wie o zmianach', 'Gdy zmienisz dni, datę albo nagrodę, dostanie wiadomość. Nie zobaczy, co jest w prezencie.']],
    own: (me, who) => [['📅', 'Dni wolne w wyzwaniu', `${who} może wybrać dni tygodnia, w które ćwiczysz. W pozostałe masz wolne i nic nie przepada.`], ['🔔', 'Wiesz o zmianach', `Gdy ${who} zmieni dni, datę albo nagrodę, dostaniesz wiadomość.`]] },
  { v: 38, day: '2026-12-31',
    fan: () => [['🗑️', 'Kosz w archiwum', 'Zachowane powiadomienie możesz teraz usunąć na zawsze.'], ['👆', 'Usuwanie na dwa dotknięcia', 'Pierwsze dotknięcie pyta, drugie usuwa. Nic nie zniknie przez przypadek.']],
    own: () => [['🗑️', 'Kosz w archiwum', 'Zachowane powiadomienie możesz teraz usunąć na zawsze.'], ['👆', 'Usuwanie i poprawianie na dwa dotknięcia', 'Pierwsze dotknięcie pyta, drugie robi swoje. Dotyczy też serii pompek.']] },
  { v: 37, day: '2026-12-31', ok: () => S.meta.fc !== undefined || !fan(),
    fan: me => [['✏️', 'Napisz coś od siebie', 'Pod reakcjami, przy wiadomościach pod dzwonkiem i w samym powiadomieniu na telefonie jest teraz „Napisz”.'], ['📊', 'Wiesz, jak idzie wyzwanie', `Co tydzień podsumowanie. Dowiesz się też, gdy ${me} zrobi dzień przerwy, gdy wyzwanie jest zagrożone i gdy się uda.`], ['⏰', 'Jego przypomnienia', 'Gdy aplikacja przypomina mu o pompkach, Ty też to wiesz. Wyłączysz to w panelu.']],
    own: (me, who) => [['📊', 'Stan wyzwania', 'Co tydzień dostaniesz podsumowanie, a po dniu przerwy informację, ile masz zapasu.'], ['🚨', 'Ostrzeżenie o 21:00', 'Gdy dzień się kończy, a pompek zero i grozi Ci dzień przerwy albo koniec wyzwania.'], ['💌', `${who} widzi to samo`, 'Dostaje też Twoje przypomnienia i może od razu coś Ci napisać.']] },
  { v: 36, day: '2026-12-30', ok: () => !!S.cfg.cd,
    fan: me => [['❤️', 'Masz własny panel', 'Pierwsza zakładka na dole. Tam jest wszystko dla Ciebie.'], ['🎁', 'Ty ustawiasz wyzwanie', `Wybierasz liczbę dni albo datę końca i nagrodę. Gdy ${me} odbierze nagrodę, wyznaczasz następne wyzwanie.`], ['💌', 'Zmotywuj go', 'Dotknij gotowego tekstu albo napisz własny i wyślij. Dostanie powiadomienie.'], ['⏰', 'Przypomnienie dla Ciebie', 'O 18:00, gdy trwa wyzwanie, a on jeszcze nie ćwiczył. Godzinę zmienisz w panelu, możesz też je wyłączyć.']],
    own: (me, who) => [['🎁', `${who} ma swój panel`, 'Ustawia wyzwanie i nagrodę, wysyła Ci słowa zachęty i dostaje przypomnienia.'], ['🏆', 'Zdobyte nagrody', 'Po odebraniu nagrody możesz dostać kolejne wyzwanie, a poprzednie nagrody zostają na liście.']] },
  { v: 35, day: '2026-12-30',
    fan: me => [['😋', 'Widzisz, co wysyłasz', `Po każdej reakcji zobaczysz przez chwilę, jaki tekst dostał ${me}.`], ['👆', 'Okienka zrzucisz palcem', 'Przesuń pływające okienko w lewo albo w prawo, a zniknie.'], ['🎯', 'Cele', `Na ekranie „Dziś” widać, ile ${me} ma już w tym tygodniu, miesiącu i roku.`], ['🔔', 'Dzwonek u góry', 'Przesuń wiadomość w lewo, żeby ją zachować, a w prawo, żeby usunąć. Przytrzymaj, żeby zaznaczyć kilka.']],
    own: () => [['🎯', 'Cele tygodnia, miesiąca i roku', 'Cel dnia razy dni robocze. Znajdziesz je na ekranie „Dziś”.'], ['👆', 'Okienka zrzucisz palcem', 'Przesuń pływające okienko w lewo albo w prawo, a zniknie.']] },
];
const newsList = () => NEWS.filter(x => x[fan() ? 'fan' : 'own'] && (!x.ok || x.ok())), newsItems = x => pts(x[fan() ? 'fan' : 'own'](esc(S.cfg.name), esc(S.cfg.fan)));
const newsSheet = (l = newsList()) => open('Co nowego', `${l.map(x => `<section class="nw"><p class="dim">${C.fmtDay(x.day, true)}</p>${newsItems(x)}</section>`).join('')}<button class="btn go wide" data-a="newsok">${hasPanel() ? 'Pokaż mój panel' : 'Rozumiem'}</button>`, 'news');
/** Czeka na spokojny ekran: po zalogowaniu, bez innego okna, licznika i kroków zaproszenia. Kto dopiero dołączył, zna już wszystko z zaproszenia. */
function news() {
  if (introTry || intro && !intro.end || !Cloud.user() || !S.meta.pull || sheet.open || L.open) return;
  const l = newsList().filter(x => x.v > (S.meta.news || 0)); if (!l.length) return; S.meta.news = l[0].v; save(); render(); newsSheet(l);
}
const liveBtn = () => PC() ? '<button class="btn wide off" data-a="live" aria-disabled="true">Licz na żywo</button>' : '<button class="btn go wide" data-a="live">Licz na żywo</button>';
function calGrid(m, cls = '', pick = '') { const t = today(), g = S.cfg.goal, ch = chal(t); return `<div class="cal ${cls}">${C.DNI_S.map(x => `<span>${x}</span>`).join('')}${'<span></span>'.repeat(C.weekday(m + '-01'))}${Array.from({ length: C.monthDays(m) }, (_, i) => { const d = `${m}-${C.pad(i + 1)}`, v = D[d] || 0; return `<button data-a="day" data-d="${d}" class="${v ? v >= g ? 'l3' : v >= g / 2 ? 'l2' : 'l1' : ''} ${d === t ? 'now' : ''} ${d === pick ? 'pick' : ''} ${chCls(ch, d)}" ${d > t ? 'disabled' : ''} aria-label="${C.fmtDay(d)}: ${C.pompki(v)}">${`<i>${i + 1}</i>`}${ch && d === ch.end ? GIFT : ''}${v ? `<b>${v}</b>` : ''}</button>`; }).join('')}</div>`; }
const MEDAL = '<path d="M8 3l4 6 4-6M9 14l2 2 4-4"/><circle cx="12" cy="14" r="6"/>';
const disc = (t, n) => `<i class="t${t}" title="${C.LV[t]}">${n}</i>`;
/** Jedno osiągnięcie: medal w kolorze poziomu, postęp do następnego i licznik zdobyć (cnt = [0, brązy, srebra, złota, diamenty]). */
const achItem = (x, cnt, lbl, end = 0) => { const ok = !end || !x.next || C.canReach(x, end, S.cfg.goal, D, today()), a = ok ? x : { ...x, next: null }; return `<div class="ach t${a.tier}"><svg viewBox="0 0 24 24">${a.tier ? MEDAL : '<circle cx="12" cy="14" r="6"/><path d="M8 3l4 5 4-5"/>'}</svg><div><div class="at"><b>${a.name}</b>${a.next ? `<span>${C.num(a.v)} z ${C.num(a.next)}</span>` : `<span>${C.num(a.v)}</span>`}</div>
  <div class="dim">${a.tier ? `<strong>${C.cap(C.LV[a.tier])}</strong> od ${C.fmtDay(a.date, a.per === 'all')}${a.next ? `. Do ${['', 'brązu', 'srebra', 'złota', 'diamentu'][a.tier + 1]} jeszcze ${C.num(a.next - a.v)}${end ? '. Dasz radę?' : ''}` : ok ? '. Najwyższy poziom' : `. ${a.per === 'month' ? 'Ten miesiąc' : 'Ten rok'} zaliczony`}` : ok ? C.cap(a.desc(a.next)) + (end ? '. Dasz radę?' : '') : `Kolejna szansa ${a.per === 'month' ? C.MIES_W[+today().slice(5, 7) % 12] : 'w ' + (+today().slice(0, 4) + 1)}`}</div>
  ${a.next ? `<div class="bar" role="progressbar" aria-label="${a.name}" aria-valuenow="${a.v}" aria-valuemax="${a.next}"><i style="width:${Math.min(100, a.v / a.next * 100)}%"></i></div>` : ''}
  ${cnt?.some(Boolean) ? `<div class="cnt">${lbl} ${[4, 3, 2, 1].filter(t => cnt[t]).map(t => disc(t, cnt[t])).join('')}</div>` : ''}</div></div>`; };
let aPer = 'month', aKey = { month: today().slice(0, 7), year: today().slice(0, 4), all: '' };
/** Lista osiągnięć tury ze strzałkami do poprzednich; ten sam klocek na telefonie i komputerze. */
function achPanel(per) {
  const k = aKey[per], now = per === 'month' ? today().slice(0, 7) : today().slice(0, 4), y = k.slice(0, 4), cnt = per === 'month' ? C.tally(D, per, y) : per === 'year' && new Set(Object.keys(D).map(d => d.slice(0, 4))).size > 1 ? C.tally(D, per) : null;
  const left = per === 'month' ? C.monthDays(k) - +today().slice(8) + 1 : Math.round((Date.UTC(+now + 1, 0, 1) - Date.parse(today())) / 864e5);
  return (per === 'all' ? '<p class="dim ah">Nigdy się nie zerują.</p>' : `<div class="step"><button class="ico" data-a="astep" data-k="${per}" data-n="-1" aria-label="Wcześniej">${LEFT}</button><h1>${per === 'month' ? C.fmtMonth(k) : k}</h1><button class="ico" data-a="astep" data-k="${per}" data-n="1" aria-label="Później" ${k >= now ? 'disabled' : ''}>${RIGHT}</button></div>
    <p class="dim ah">${k === now ? `${per === 'month' ? 'Nowy miesiąc' : 'Nowy rok'} za ${C.dni(left)}` : per === 'month' ? 'Miesiąc zakończony' : 'Rok zakończony'}</p>`) + C.badges(D, per, k).map(b => achItem(b, cnt?.[b.id], per === 'month' ? `W ${y}:` : 'Przez lata:', per !== 'all' && k === now && left <= (per === 'month' ? 2 : 5) ? left : 0)).join('');
}
function medal(l) {
  const top = Math.max(...l.map(x => x.tier)), ord = n => n > 1 ? ` To już ${n}. raz w tym roku.` : '';
  open(l.length > 1 ? 'Nowe osiągnięcia' : 'Nowe osiągnięcie', `<div class="medal t${top}"><svg viewBox="0 0 24 24">${MEDAL}</svg>${l.map(x => `<b>${x.name}: ${C.LV[x.tier]}</b><p>${C.cap(x.text)}.${ord(x.times)}</p>`).join('')}</div><button class="btn go wide" data-a="close" id="ok">Super</button>`); $('#ok').focus();
}
const V = {
  panel,
  dzis() {
    const t = today(), n = D[t] || 0, g = S.cfg.goal, st = C.streak(D, t), sets = S.sets.filter(s => !s.del && s.day === t).sort((a, b) => a.at - b.at), left = g - n;
    return `${nudge()}<div class="cols"><div>
    <div class="day"><h1>${fan() ? esc(S.cfg.name) + ' dzisiaj' : C.DNI[C.weekday(t)][0].toUpperCase() + C.DNI[C.weekday(t)].slice(1) + ', ' + C.fmtDay(t)}</h1></div>
    <div class="big"><span class="n">${n}</span><span class="of">${n >= g ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11"/><path d="m7 12.400 3.400 3.400L17 9"/></svg>' : ''}z ${g}</span></div>
    <svg class="scene" viewBox="50 20 310 154" aria-hidden="true"><g id="fig">${figure(0)}</g></svg>
    <div class="mat" role="progressbar" aria-label="Cel na dziś" aria-valuenow="${n}" aria-valuemax="${g}"><i style="width:${Math.min(100, n / g * 100)}%"></i></div>
    <div class="under"><span>${left > 0 ? 'Zostało ' + left : left < 0 ? `Cel zrobiony, ${-left} ponad` : 'Cel zrobiony!'}</span><span class="dim">${streakTxt(st, n)}</span></div>
    ${fan() ? topReact() : `<div class="quick">${[5, 10, 15, 20].map(x => `<button data-a="add" data-n="${x}" aria-label="Dodaj ${x}">+${x}</button>`).join('')}<button data-a="other" style="font-size:17px">Inna</button></div>${lastRow()}
    ${liveBtn()}${hint()}`}${goals()}</div><div>
    ${sets.length ? `<section><h2>Serie dzisiaj</h2><div class="sets">${sets.map(s => setBtn(s)).join('')}</div></section>` : ''}
    ${goals3()}<section><h2>Ten tydzień</h2>${bars(weekList(C.weekStart(t)), g, 'wk')}</section></div></div>`;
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
    <div class="step"><button class="ico" data-a="step" data-n="-1" aria-label="Wcześniej">${LEFT}</button><h1>${title}</h1><button class="ico" data-a="step" data-n="1" aria-label="Później" ${(per === 'month' ? at.slice(0, 7) >= maxM() : cur) ? 'disabled' : ''}>${RIGHT}</button></div>
    <div class="sum"><span class="n">${C.num(sum)}</span><span>${C.plural(sum, 'pompka', 'pompki', 'pompek')}${days ? ` w ${days} ${days === 1 ? 'dniu' : 'dniach'}, średnio ${Math.round(sum / days)}` : ''}</span></div>
    <p class="dim">${ps && at <= today() ? `${diff >= 0 ? 'O ' + C.num(diff) + ' więcej' : 'O ' + C.num(-diff) + ' mniej'} niż ${{ week: 'tydzień', month: 'miesiąc', year: 'rok' }[per]} wcześniej` : '&nbsp;'}</p>${cur ? goalBar(per) : ''}${body}
    ${cur ? '' : '<div style="text-align:center;margin-top:16px"><button class="txt" data-a="now">Wróć do dzisiaj</button></div>'}`;
  },
  rekordy() {
    const t = today(), y = t.slice(0, 4), yr = C.sumRange(D, y + '-01-01', y + '-12-31'), all = C.sumRange(D, '0', '9'), ls = C.longestStreak(D), r = C.ranking(D, rank), best = C.ranking(D, 'day')[0], yg = C.yearGoal(D, +y, t, S.cfg.up, S.cfg.goal);
    const name = { day: k => C.fmtDay(k, true), week: k => C.fmtWeek(k) + ' ' + C.addDays(k, 6).slice(0, 4), month: C.fmtMonth }[rank];
    return `<h1>Rekordy</h1><div class="facts"><div class="main"><span class="n">${C.num(yr)}</span>w ${y} roku, ${yg > yr ? `jeszcze ${C.num(yg - yr)} do ${C.num(yg)}` : `cel ${C.num(yg)} zrobiony`}</div>
    <div><span class="n">${best ? best.sum : 0}</span>najlepszy dzień</div><div><span class="n">${ls.n}</span>najwięcej dni z rzędu</div><div><span class="n">${C.streak(D, t)}</span>dni z rzędu teraz</div><div><span class="n">${C.num(all)}</span>łącznie</div></div>
    <div class="cols"><section class="part"><h2>Ranking</h2><div class="seg">${[['day', 'Dni'], ['week', 'Tygodnie'], ['month', 'Miesiące']].map(([k, l]) => `<button data-a="rank" data-k="${k}" aria-pressed="${rank === k}">${l}</button>`).join('')}</div>
    ${r.length ? `<ol>${r.slice(0, 10).map(x => `<li><button data-a="goto" data-k="${rank}" data-d="${x.key}"><span class="pl n p${x.place}">${x.place}</span><span>${name(x.key)}</span><span class="n sumn">${C.num(x.sum)}</span></button></li>`).join('')}</ol>` : '<p class="dim">Ranking ruszy od pierwszych zapisanych pompek.</p>'}</section>
    <section id="ach" class="part"><h2>Osiągnięcia</h2><div class="seg">${[['month', 'Miesiąc'], ['year', 'Rok'], ['all', 'Zawsze']].map(([k, l]) => `<button data-a="aper" data-k="${k}" aria-pressed="${aPer === k}">${l}</button>`).join('')}</div>${achPanel(aPer)}</section></div>`;
  },
};
function feed() {
    const when = e => { const d = C.ymd(new Date(e.at)); return (d === today() ? 'Dzisiaj' : d === C.addDays(today(), -1) ? 'Wczoraj' : C.fmtDay(d)) + ' o ' + hour(e.at); };
    return `
    ${S.events.length ? S.events.slice(0, 40).map(e => `<article class="msg"><time>${when(e)}</time><b>${esc(e.title)}</b><p>${esc(e.body)}</p>${fan() ? reBar(e) : e.react ? `<span class="got">${RE[e.react]} od: ${esc(S.cfg.fan)}</span>` : ''}</article>`).join('') : `<p>${fan() ? 'Pierwsza wiadomość pojawi się, gdy na liczniku przybędzie pompek.' : 'Zapisz pompki, a pojawi się tu pierwsza wiadomość.'}</p>`}`;
}
let shown = '', wasFan = hasPanel();
function render() {
  if (hasPanel() !== wasFan) { wasFan = hasPanel(); tab = home(); } // telefon, który właśnie został kibicem, zaczyna od panelu
  const html = (DESK && DV[tab] || V[tab])();
  const bar = !Cloud.enabled ? '' : (!Cloud.ready() || !navigator.onLine && !Cloud.user() ? '' : !Cloud.user() ? `<div class="note"><span>Zaloguj się, żeby pompki były bezpieczne w chmurze.</span><button class="txt" data-a="settings">Zaloguj</button></div>` : fan() && pushState !== 'on' ? `<div class="note"><span>Włącz powiadomienia, żeby wiedzieć, kiedy ${esc(S.cfg.name)} ćwiczy.</span><button class="txt" data-a="pushon">Włącz</button></div>` : !fan() && !pushState && (S.cfg.r1 || S.cfg.r2) ? `<div class="note"><span>Włącz powiadomienia, żeby dostawać przypomnienia o pompkach.</span><button class="txt" data-a="pushon">Włącz</button></div>` : '');
  if (shown !== bar + html) {
    const f = document.activeElement?.id, keep = [...$('#view').querySelectorAll('input:not(.sw), textarea')].map(i => [i.id, i.dataset.d, i.value]);
    $('#view').innerHTML = shown = bar + html;
    for (const [id, d, v] of keep) { const i = document.getElementById(id); if (i && i.dataset.d === d) { i.value = v; if (f === id) i.focus(); } }
  }
  $('#nav').innerHTML = TABS().map(([k, l]) => `<button data-a="tab" data-k="${k}" ${k === tab ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24">${k === 'dzis' ? ring() : k === 'panel' ? I.kibic : I[k]}</svg>${l}</button>`).join('') + (DESK ? `<button data-a="notes" class="bell"><svg viewBox="0 0 24 24"><path d="M18 8.5a6 6 0 0 0-12 0c0 6.500-2.500 8.500-2.500 8.500h17S18 15 18 8.500M13.700 20.500a2 2 0 0 1-3.400 0"/></svg>Powiadomienia<i class="bdg" hidden></i></button>${installEv ? '<button data-a="install" class="inst">Zainstaluj na komputerze</button>' : ''}<button data-a="settings" class="cfg"><svg viewBox="0 0 24 24"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/></svg>Ustawienia</button>` : '');
  $('#net').textContent = netTxt; badge();
}
const home = () => hasPanel() ? 'panel' : 'dzis';
function go(k) { if (k === 'panel' && !hasPanel()) k = 'dzis'; if (V[k]) { tab = k; render(); scrollTo(0, 0); } }
function route() { const h = location.hash.slice(1); if (h === 'licz') { go('dzis'); if (!fan()) live(); } else { go(V[h] ? h : home()); const w = { notif: notes, kibic: notes, wyzwanie: chalSheet, rok: yearSheet }[h]; if (w) { history.replaceState(null, '', '#dzis'); w(); } } }
addEventListener('hashchange', route);
/* Zakładki nie zostawiają wpisów w historii przeglądarki: wpis „do przodu” dawał w Chrome biały pas przy prawej krawędzi
   (podgląd gestu, zahaczany m.in. przy robieniu zrzutu; to samo co v431 w badmintonie). */
function nav(k) { try { history.replaceState(null, '', '#' + k); } catch (_) {} route(); back(); }
/** Systemowe „wstecz” z innej zakładki wraca na pierwszą („Dziś”, a u kibica „Panel”), a z niej zamyka aplikację. */
let watcher = null;
function back() {
  if (tab === home()) { watcher?.destroy(); watcher = null; return; }
  if (watcher || typeof CloseWatcher === 'undefined' || PC()) return;
  try { watcher = new CloseWatcher(); watcher.onclose = () => { watcher = null; nav(home()); }; } catch (_) {}
}

/* --- okna --- */
const sheet = $('#sheet');
function open(title, html, kind = '') { sheet.dataset.k = kind; sheet.classList.toggle('wide', DESK && title === 'Ustawienia'); disarm(); undock(); sheet.innerHTML = `<div class="hd"><h1>${title}</h1><button class="ico" data-a="close" aria-label="Zamknij">${X}</button></div>${html}`; if (!sheet.open) sheet.showModal(); dock(); sheet.scrollTop = 0; }
sheet.addEventListener('input', e => { if (e.target.id === 'cd') e.target.value = e.target.value.replace(/\D/g, '').slice(0, 3); if (['cs', 'cd', 'ce'].includes(e.target.id)) chSync(e.target.id); if ($('#ce') && $('#err')) $('#err').textContent = ''; });
let nsw = null; // przesunięcie w prawo usuwa, w lewo chowa do archiwum; ikona pod spodem mówi, co się stanie
const under = () => sheet.querySelector('.nu'), unsw = a => { const u = under(); if (u) { u.removeAttribute('class'); u.remove(); } a.style.transition = 'transform .2s'; a.style.transform = ''; setTimeout(() => { a.style.transition = ''; a.classList.remove('swp'); }, 210); }; // tło z ikoną znika od razu, nie prześwituje przez wracającą wiadomość
let held = 0, holdT = 0;
sheet.addEventListener('pointerdown', e => { const a = sheet.dataset.k === 'notes' && !e.target.closest('.nr, .nx, .nwr') && e.target.closest('.nt'); clearTimeout(holdT); if (a && !msel) holdT = setTimeout(() => { if (nsw?.on || !nsw) return; nsw = null; held = Date.now(); msel = new Set([a.dataset.id]); navigator.vibrate?.(30); paintNotes(); }, 480); if (msel) return; nsw = a ? { a, x: e.clientX, y: e.clientY, d: 0 } : null; });
sheet.addEventListener('pointermove', e => {
  if (!nsw) return; const { a } = nsw, d = e.clientX - nsw.x; if (Math.hypot(d, e.clientY - nsw.y) > 10) clearTimeout(holdT);
  if (!nsw.on) { if (Math.abs(e.clientY - nsw.y) > 12 && Math.abs(e.clientY - nsw.y) > Math.abs(d)) { nsw = null; return; } if (Math.abs(d) < 12) return; nsw.on = true; a.classList.add('swp'); try { a.setPointerCapture(e.pointerId); } catch (_) {} a.style.transition = 'none'; }
  nsw.d = d; let u = under(); if (!u) { u = document.createElement('div'); u.innerHTML = BIN + BOX; a.parentElement.append(u); }
  u.className = `nu ${d > 0 ? 'del' : 'keep'} ${Math.abs(d) > 90 ? 'rdy' : ''}`; u.style.top = a.offsetTop + 'px'; u.style.height = a.offsetHeight + 'px'; a.style.transform = `translateX(${d}px)`;
});
for (const t of ['pointerup', 'pointercancel']) sheet.addEventListener(t, () => {
  clearTimeout(holdT); if (!nsw) return; const { a, d, on } = nsw, id = a.dataset.id; nsw = null; if (!on) return; a.dataset.sw = Date.now();
  if (t === 'pointercancel' || Math.abs(d) <= 90) return unsw(a);
  a.style.transition = 'transform .18s'; a.style.transform = `translateX(${Math.sign(d) * 110}%)`; setTimeout(() => { if (d < 0) ACT.ntkeep({ id }); else { mark([id], true); paintNotes(); toast('Usunięto powiadomienie', '', null, 'keep', 2500); } }, 190);
});
// instrukcja po rozwinięciu podjeżdża tak, żeby było ją widać całą; zwinięcie działu zwija też ją
sheet.addEventListener('toggle', e => {
  const d = e.target; if (d.classList.contains('hw')) { if (d.open) requestAnimationFrame(() => { const a = d.getBoundingClientRect(), b = sheet.getBoundingClientRect(); sheet.scrollBy({ top: Math.min(a.bottom - b.bottom + 24, a.top - b.top - 12), behavior: 'smooth' }); }); }
  else if (!d.open) d.querySelectorAll('.hw[open]').forEach(x => { x.open = false; });
}, true);
sheet.addEventListener('close', () => { disarm(); dock(); if (sheet.dataset.k === 'notes') { msel = null; mark(inbox().filter(n => !n.read && !n.un).map(n => n.id)); render(); } sheet.dataset.k = ''; if (S.meta.profDirty) Cloud.sync(); });
sheet.addEventListener('click', e => { if (e.target !== sheet) return; const b = sheet.getBoundingClientRect(); if (e.clientY < b.top || sheet.dataset.k === 'num' && e.clientY > b.bottom) sheet.close(); });
sheet.addEventListener('keydown', e => { if (e.target.id === 'reps' && e.key === 'Enter') { e.preventDefault(); sheet.querySelector('[data-a=save], [data-a=update]')?.click(); } });
sheet.addEventListener('input', e => { if (e.target.id === 'reps') e.target.value = e.target.value.replace(/\D/g, ''); });
const pm = (v) => `<div class="pm xl"><button data-a="pm" data-n="-5" aria-label="Mniej o 5">−</button><input id="reps" inputmode="numeric" pattern="[0-9]*" maxlength="4" enterkeyhint="done" autocomplete="off" placeholder="0" value="${v}" aria-label="Liczba pompek"><button data-a="pm" data-n="5" aria-label="Więcej o 5">+</button></div>`;
const reps = () => parseInt($('#reps').value, 10) || 0;
function other(day) { open(day === today() ? 'Ile pompek?' : C.fmtDay(day, true), `${pm('')}<button class="btn go wide" data-a="save" data-d="${day}">Zapisz</button>`, 'num'); $('#reps').focus(); }
function edit(id) { const s = S.sets.find(x => x.id === id && !x.del); if (!s) return; open('Popraw serię', `<p class="dim">${C.fmtDay(s.day, true)}${s.at ? ', ' + hour(s.at) : ''}</p>${pm(s.reps)}<div class="stack"><button class="btn go" data-a="update" data-id="${id}">Zapisz</button><button class="btn bad" data-a="del" data-id="${id}">Usuń serię</button></div>`, 'num'); }
function day(d) {
  if (DESK) { sel = d; if (tab === 'historia') { at = d; return render(); } at = d; nav('historia'); return; }
  if (d > today()) return; const l = S.sets.filter(s => !s.del && s.day === d).sort((a, b) => a.at - b.at);
  open(C.fmtDay(d, true), `<p class="dim">${C.DNI[C.weekday(d)]}, razem ${C.pompki(D[d] || 0)}</p><div class="sets" style="margin:14px 0">${l.map(s => setBtn(s, 'up')).join('')}</div>${fan() ? '' : `<button class="btn go wide" data-a="other" data-d="${d}">Dopisz pompki</button>`}`);
}
const PUSH = { on: 'Powiadomienia włączone', denied: 'Powiadomienia są zablokowane. Odblokuj je w ustawieniach telefonu dla tej aplikacji.', unsupported: 'Ta przeglądarka nie obsługuje powiadomień. Zainstaluj aplikację z Chrome.', error: 'Nie udało się włączyć powiadomień. Spróbuj z internetem.' };
const ON = [['set', 'Każda seria', 'Także pierwsza i te ponad cel'], ['goal', 'Cel dnia zrobiony'], ['ach', 'Osiągnięcia i wyzwanie', 'Powiadomienie dostajesz też Ty'], ['streak', 'Dni z rzędu', '3, 5, 7, 10, 14 i dalej'], ['record', 'Nowy rekord dnia'], ['total', 'Kolejne 500 w roku']];
/** Zwijana grupa ustawień: po zwinięciu widać stan, otwarta jest najwyżej jedna. */
const grp = (id, title, state, html) => `<details ${DESK ? 'open' : 'name="set"'} id="g-${id}"><summary><span>${title}<small id="s-${id}">${state}</small></span><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></summary><div>${html}</div></details>`;
const stRemind = () => { const h = [S.cfg.r1, S.cfg.r2].filter(Boolean).join(' i '); return pushState !== 'on' ? `Wyłączone na tym ${PC() ? 'komputerze' : 'telefonie'}` : fan() ? 'Włączone' : h ? 'Przypomnienia o ' + h : 'Włączone, bez przypomnień'; };
/** Wszystko o powiadomieniach na to urządzenie w jednym miejscu. */
const pushRow = () => Cloud.user() ? `<label class="row"><span>Powiadomienia na tym ${PC() ? 'komputerze' : 'telefonie'}</span><input type="checkbox" class="sw" id="push" ${pushState === 'on' ? 'checked' : ''}></label>` : '<p class="dim" style="padding-top:8px">Zaloguj się, żeby włączyć powiadomienia.</p>';
const testBtn = () => Cloud.user() ? '<button class="btn wide" data-a="test" style="margin-top:12px">Wyślij próbne powiadomienie</button>' : '';
const stSound = () => { const n = SND.filter(x => sOn(x[0])).length; return !S.cfg.sound || !n ? 'Dźwięki wyłączone' : n === SND.length ? 'Wszystkie włączone' : SND.filter(x => sOn(x[0])).map(x => x[1]).join(', '); };
const stFan = () => { const n = ON.filter(([k]) => S.cfg.on[k] !== false).length; return n === ON.length ? 'O wszystkim' : n ? `${n} z ${ON.length} rodzajów` : 'Wyłączone'; };
/** Dźwięk do ustawienia w telefonie: strona nie może go nadać sama, więc trzymamy plik do pobrania i krótką instrukcję. */
const SYS = 'sounds/pompki-powiadomienie.mp3?v=29';
const sysSound = `<div class="row"><span>Dźwięk powiadomienia<small>Do ustawienia w telefonie, gra przy zamkniętej aplikacji</small></span><button class="ico" data-a="sysplay" aria-label="Posłuchaj dźwięku powiadomienia"><svg viewBox="0 0 24 24"><path d="M8 5.500v13l10.500-6.500z"/></svg></button><button class="ico dl" data-a="sysdl" aria-label="Pobierz dźwięk powiadomienia"><svg viewBox="0 0 24 24"><path d="M12 4v11M7 10.500l5 5 5-5M5 20h14"/></svg></button></div>
  <details class="hw"><summary>Jak ustawić go w telefonie</summary><ol class="how"><li>Pobierz dźwięk strzałką powyżej, najlepiej do folderu <b>Notifications</b></li><li>Przytrzymaj ikonę <b>Pompki</b> na ekranie telefonu i wybierz <b>Informacje o aplikacji</b></li><li>Wejdź w <b>Powiadomienia</b>, dotknij rodzaju powiadomień, potem <b>Dźwięk</b></li><li>Wybierz plik <b>Pompki powiadomienie</b>. Szukaj go w „Moje dźwięki”, „Na urządzeniu” albo przez plus</li></ol><p class="dim">Nazwy mogą się trochę różnić zależnie od telefonu. Nie widać pliku? Przenieś go w aplikacji Pliki do folderu „Notifications”.</p></details>`;
const gsum = () => `Tydzień ${C.num(goalOf('week').g)}, miesiąc ${C.num(goalOf('month').g)}`;
function settings() {
  const u = Cloud.user(), c = S.cfg;
  const account = !Cloud.enabled ? '<p class="dim">Dane są tylko w tym telefonie.</p>' : u ? `<div class="row"><span>${esc(u.email)}<small>Zapisane w chmurze</small></span><button class="txt" data-a="logout">Wyloguj</button></div>` : login();
  open('Ustawienia', `<div class="cfgs">${fan() ? '' : `<div class="row"><span>Cel na dzień<small id="gsum">${gsum()}</small></span><div class="pm"><button data-a="goal" data-n="-5" aria-label="Mniejszy cel">−</button><span class="n" id="goal">${c.goal}</span><button data-a="goal" data-n="5" aria-label="Większy cel">+</button></div></div>
  ${grp('remind', 'Twoje powiadomienia', stRemind(), pushRow() + `<div class="subs ${pushState === 'on' ? '' : 'dimmed'}" data-m="push"><p class="dim" style="margin-top:10px">Przypomnij mi, gdy:</p>` + [['r1', 'nic dziś nie zrobiłem'], ['r2', 'cel jest niezrobiony']].map(([k, l]) => `<div class="row"><span id="l${k}">${l}</span><input type="time" data-t="${k}" value="${c[k] || (k === 'r1' ? '14:00' : '20:00')}" aria-labelledby="l${k}" ${c[k] ? '' : 'disabled'}><input type="checkbox" class="sw" data-r="${k}" aria-labelledby="l${k}" ${c[k] ? 'checked' : ''}></div>`).join('') + testBtn() + '</div>')}
  ${grp('fan', esc(c.fan) + ' dostaje wiadomości', stFan(), (u ? `<div class="row"><span>${S.meta.fans ? 'Połączona' : 'Jeszcze niepołączona'}<small>${S.meta.fans ? 'Wiadomości wychodzą same' : 'Wyślij link, niech zaloguje się swoim kontem'}</small></span><button class="txt" data-a="invite">Wyślij link</button></div><div class="row"><span>Pierwsze wejście<small>Zobacz, co pokaże się po otwarciu linku</small></span><button class="txt" data-a="itry">Podgląd</button></div>` : '') + ON.map(([k, l, x]) => `<label class="row"><span>${l}${x ? `<small>${x}</small>` : ''}</span><input type="checkbox" class="sw" data-on="${k}" ${c.on[k] !== false ? 'checked' : ''}></label>`).join('') + '<button class="btn wide" data-a="sent" style="margin-top:14px">Wysłane wiadomości i reakcje</button>')}`}
  ${fan() && u ? `<section><h2>Twoje powiadomienia</h2>${pushRow()}${testBtn()}</section>` : ''}
  ${fan() || (Cloud.enabled && !u) ? `<section><h2>Konto</h2>${account}</section>` : grp('acc', 'Konto', u ? esc(u.email) : 'Tylko ten telefon', account)}
  ${u ? `<button class="lnk" data-a="news"><span>Co nowego<small>Ostatnie zmiany w aplikacji</small></span>${RIGHT}</button>` : ''}
  ${u ? `<button class="lnk" data-a="arch"><span>Archiwum powiadomień<small>${kept().length ? C.num(kept().length) + ' ' + C.plural(kept().length, 'zachowane', 'zachowane', 'zachowanych') : 'Pusto'}</small></span>${RIGHT}</button>` : ''}
  ${fan() ? '' : grp('data', 'Dane', 'Wklejanie z arkusza i kopia', `<div class="stack"><button class="btn" data-a="import">Wklej z arkusza Google</button><button class="btn" data-a="export">Skopiuj wszystko do arkusza</button></div>`)}
  ${grp('sound', 'Dźwięki i wibracje', stSound(), `<label class="row"><b>Wszystkie dźwięki</b><input type="checkbox" class="sw" id="sound" ${c.sound ? 'checked' : ''}></label><div class="subs ${c.sound ? '' : 'dimmed'}" data-m="sound">${SND.map(([k, l, x]) => `<label class="row"><span>${l}<small>${x}</small></span><input type="checkbox" class="sw" data-snd="${k}" ${sOn(k) ? 'checked' : ''}></label>`).join('')}</div>${navigator.vibrate && !PC() ? `<label class="row"><span>Wibracje</span><input type="checkbox" class="sw" id="vib" ${c.vib !== false ? 'checked' : ''}></label>` : ''}${sysSound}`)}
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
const L = $('#live'); let ln = 0, last = 0, lock = null, lday = today(); // lday: dzień rozpoczęcia, żeby seria zapisana po północy nie przeszła na jutro
function live() {
  if (PC()) return toast('Na komputerze nie policzysz pompek nosem. Wpisz liczbę albo weź telefon.', '', null, 'pc', 4500);
  ln = 0; last = 0; lday = today(); drawLive(); if (!L.open) L.showModal(); dock(); navigator.wakeLock?.request('screen').then(w => { if (L.open) lock = w; else w.release(); }).catch(() => {}); }
function drawLive() {
  const n = (D[lday] || 0) + ln, g = S.cfg.goal; L.className = n >= g ? 'over' : '';
  undock(); L.innerHTML = `<header><button class="btn" data-a="livex">Anuluj</button><button class="btn go" data-a="lives">${ln ? 'Zapisz ' + ln : 'Zapisz'}</button></header><button id="pad"><span class="n">${ln}</span><small>${ln ? n >= g ? `Dzisiaj już ${n}. Cel jest!` : `Dzisiaj ${n}, do celu ${g - n}` : 'Połóż telefon na podłodze pod twarzą. Dotknij ekranu nosem przy każdej pompce.'}</small></button>`;
}
L.addEventListener('pointerdown', e => { if (!e.target.closest('#pad')) return; e.preventDefault(); const t = performance.now(); if (t - last < 350) return; last = t; ln++; const n = (D[lday] || 0) + ln; buzz(35); snd('rep'); if (!party(n - 1, n) && ln % 10 === 0) snd('ten'); drawLive(); dock(); });
L.addEventListener('keydown', e => { if (e.target.id === 'pad' && [' ', 'Enter'].includes(e.key) && !e.repeat) { e.preventDefault(); ln++; snd('rep'); drawLive(); $('#pad').focus(); } });
// systemowe „wstecz” w trakcie liczenia zapisuje, a nie gubi
L.addEventListener('cancel', () => { const n = ln; ln = 0; if (n) setTimeout(() => add(n, lday, true), 0); });
L.addEventListener('close', () => { disarm(); dock(); lock?.release().catch(() => {}); lock = null; });

/* --- wszystkie przyciski --- */
const copy = async (t, ok) => { try { await navigator.clipboard.writeText(t); toast(ok); } catch (_) { open('Skopiuj ręcznie', `<textarea readonly>${esc(t)}</textarea>`); } };
/** Kalendarz sięga do bieżącego miesiąca albo do końca wyzwania. */
const maxM = () => { const t = today().slice(0, 7), e = S.cfg.ch ? C.addDays(S.cfg.ch, (S.cfg.cd || 30) - 1).slice(0, 7) : ''; return e > t ? e : t; };
function move(n) { if (DESK) per = 'month'; if (n > 0 && { week: C.weekStart(at) >= C.weekStart(today()), month: at.slice(0, 7) >= maxM(), year: at.slice(0, 4) >= today().slice(0, 4) }[per]) return; at = per === 'week' ? C.addDays(at, 7 * n) : C.addMonths(at.slice(0, 7), per === 'month' ? n : 12 * n) + '-01'; render(); }
const ACT = {
  tab: d => { nav(d.k); }, add: d => add(+d.n), other: d => other(d.d || today()), live, edit: d => edit(d.id), day: d => day(d.d), close: () => sheet.close(), settings,
  save: d => { const n = reps(); if (n < 1) return $('#reps').focus(); sheet.close(); add(n, d.d); }, update: (d, b) => { const n = reps(), s = S.sets.find(x => x.id === d.id); if (n < 1) return $('#reps').focus(); if (n === s.reps) return sheet.close(); twice(`up${d.id}-${n}`, b, `Zmienić ${s.reps} na ${n}? Dotknij „Zapisz” jeszcze raz.`, () => { change(d.id, n); sheet.close(); }); },
  del: (d, b) => twice('del' + d.id, b, 'Na pewno usunąć tę serię? Dotknij jeszcze raz.', () => { const s = S.sets.find(x => x.id === d.id); change(d.id, 0); sheet.close(); toast('Seria usunięta', 'Cofnij', () => { s.del = false; change(d.id, s.reps); }, 'set'); }),
  pm: d => { if (!reps() && d.n < 0) return; $('#reps').value = Math.max(1, reps() + +d.n - (reps() === 1 && d.n > 0 ? 1 : 0)); },
  per: d => { per = d.k; render(); }, step: d => move(+d.n), now: () => { at = sel = today(); render(); }, month: d => { per = 'month'; at = d.d + '-01'; sel = Object.keys(D).filter(x => x.startsWith(d.d)).sort().pop() || (d.d === today().slice(0, 7) ? today() : at); render(); },
  aper: d => { const y = scrollY; aPer = d.k; render(); scrollTo(0, y); },
  astep: d => { const y = scrollY, k = d.k, n = k === 'month' ? C.addMonths(aKey[k], +d.n) : String(+aKey[k] + +d.n), max = k === 'month' ? today().slice(0, 7) : today().slice(0, 4); if (n <= max) aKey[k] = n; render(); scrollTo(0, y); },
  rank: d => { const y = scrollY; rank = d.k; render(); scrollTo(0, y); }, goto: d => { sel = d.d.length === 7 ? Object.keys(D).filter(x => x.startsWith(d.d)).sort().pop() : d.d; per = d.k === 'week' ? 'week' : 'month'; at = d.d.length === 7 ? d.d + '-01' : d.d; nav('historia'); },
  react: d => { const e = S.events.find(x => x.id === d.id); if (!e) return; floatUp(d.k); snd('react'); Cloud.react(d.k); if (e.react === d.k) return; e.react = d.k; e.reactDirty = Cloud.enabled; if (RTX[d.k]) sentNote(RTX[d.k](S.cfg.fan), 'Do: ' + e.title); const y = scrollY; save(); render(); scrollTo(0, y); Cloud.push(); },
  goal: d => { S.cfg.goal = Math.min(2000, Math.max(5, S.cfg.goal + +d.n)); S.meta.profDirty = true; $('#goal').textContent = S.cfg.goal; save(); $('#gsum').textContent = gsum(); render(); }, import: importer,
  doimport: () => { const p = fresh(), n0 = C.medals(D); p.add.forEach(r => S.sets.push({ id: uid(), ...r, at: 0, upd: Date.now(), dirty: true })); save(); render(); sheet.close(); { const n = C.medals(D) - n0; toast(`Dodane: ${p.add.length} ${C.plural(p.add.length, 'wpis', 'wpisy', 'wpisów')}${n ? `. Zaliczone osiągnięcia: ${n}` : ''}`); }; Cloud.sync(); },
  iset: d => introNext(d.f), idemo: d => { floatUp(d.k); snd('react'); $('#idemo').textContent = `Tak samo wypłynie u niego na telefonie.`; }, iend: () => { if (introTry) { introTry = false; intro = { end: 1 }; paintIntro(); } else { intro = { end: 1 }; S.meta.news = newsList()[0].v; save(); try { localStorage.setItem(IK, '{"end":1}'); } catch (_) {} paintIntro(); } },
  iinst: async () => { if (introTry) return introNext(); if (!installEv) return paintIntro(); const e = installEv; await e.prompt(); const { outcome } = await e.userChoice; installEv = null; if (outcome === 'accepted') introSet({ inst: 1 }); else paintIntro(); },
  ipush: async () => { if (introTry) return introNext(); S.meta.noPush = false; save(); try { pushState = await Cloud.pushOn(); } catch (_) { pushState = 'error'; } introKey = ''; paintIntro(); },
  irew: async () => { if (introTry) return introNext(); const t = $('#irew').value.trim(); if (!t) { $('#ierr').textContent = 'Wpisz, co ma być w prezencie.'; return $('#irew').focus(); } const m = await Cloud.setReward(t).catch(() => 'net'); if (m) $('#ierr').textContent = 'Nie udało się zapisać. Spróbuj z internetem.'; else introSet({ nogift: 1 }); },
  itry: () => { sheet.close(); introTry = true; introKey = ''; intro = { at: 'about', by: S.cfg.name }; paintIntro(); },
  notes, chal: chalSheet, year: () => yearSheet(+today().slice(0, 4) - 1), yearach: () => { aPer = 'year'; aKey.year = today().slice(0, 4); nav('rekordy'); document.querySelector('#ach')?.scrollIntoView(); },
  ntopen: d => { const a = sheet.querySelector(`.nt[data-id="${d.id}"]`); if (Date.now() - held < 700 || a?.dataset.sw && Date.now() - a.dataset.sw < 400) return; if (msel && sheet.dataset.k === 'notes') { if (!msel.delete(d.id)) msel.add(d.id); return paintNotes(); } const n = S.notes.find(x => x.id === d.id); if (!n) return; mark([n.id]); if (n.go === 'notif') return paintNotes(); sheet.dataset.k = ''; sheet.close(); nav(n.go); },
  ntsel: () => { msel = null; paintNotes(); }, ntall: () => { const l = inbox(); msel = new Set(msel.size === l.length ? [] : l.map(n => n.id)); paintNotes(); },
  ntreadsel: () => { const l = [...msel]; flap(true, () => { msel = null; mark(l); }); }, ntunsel: () => { const l = [...msel]; flap(false, () => { msel = null; unmark(l); }); },
  ntdelsel: (d, b) => twice('sel' + [...msel].join(), b, `Na pewno usunąć zaznaczone (${msel.size})? Dotknij kosza jeszcze raz.`, () => { snd('crumple'); const l = [...msel]; msel = null; mark(l, true); paintNotes(); toast(`Usunięto ${l.length} ${C.plural(l.length, 'powiadomienie', 'powiadomienia', 'powiadomień')}`, '', null, 'keep', 2500); }),
  ntkeepsel: () => { const l = [...msel]; msel = null; l.forEach(id => keep(id, true)); paintNotes(); toast('W archiwum. Znajdziesz je w Ustawieniach', 'Cofnij', () => l.forEach(id => keep(id, false)), 'keep', 5000); },
  ntread: () => flap(true, () => mark(inbox().filter(n => !n.read).map(n => n.id))), ntclear: (d, b) => twice('clear', b, 'Usunąć wszystkie powiadomienia? Archiwum zostanie. Dotknij miotełki jeszcze raz.', () => { snd('sweep'); mark(inbox().map(n => n.id), true); paintNotes(); toast('Wyczyszczono powiadomienia', '', null, 'keep', 2500); }),
  ntpurge: (d, b) => twice('purge' + d.id, b, 'Na pewno usunąć na zawsze? Dotknij kosza jeszcze raz.', () => { snd('crumple'); mark([d.id], true); paintNotes(); toast('Usunięto na zawsze', '', null, 'keep', 2500); }),
  ntkeep: d => { keep(d.id, true); toast('W archiwum. Znajdziesz je w Ustawieniach', 'Cofnij', () => keep(d.id, false), 'keep', 5000); }, ntback: d => { keep(d.id, false); toast('Wróciło do powiadomień', '', null, 'keep', 2500); }, arch: archive,
  nreact: d => { const e = S.events.find(x => x.id === d.id); if (!e || e.react) return; ACT.react(d); mark([d.n]); paintNotes(); toast(`Wysłano ${REL[d.k]} ${RE[d.k]}`, '', null, 'react', 2500); },
  opengift: async () => { const g = await Cloud.openGift().catch(() => null); if (!g?.reward) return toast('Nie udało się otworzyć. Spróbuj z internetem.'); S.gift = g; save(); render(); chalSheet(); snd('record'); floatUp('heart'); },
  restart: async () => { const m = await Cloud.restart().catch(() => 'net'); if (m) return toast('Nie udało się. Spróbuj z internetem.'); render(); sheet.close(); toast('Wyzwanie rusza od dzisiaj'); },
  chedit: chEdit, chn: d => { const i = $('#cd'); i.value = d.v || Math.min(365, Math.max(3, (+i.value || 30) + +d.n)); chSync('cd'); },
  chw: (d, b) => { const w = cdw ^ 1 << +d.i; if (!w) return toast('Zostaw choć jeden dzień.', '', null, 'x', 2500); cdw = w; b.setAttribute('aria-pressed', !!(w >> +d.i & 1)); chSync(); },
  chsave: async (d, b) => {
    const st = $('#cs').value, n = +$('#cd').value, t = $('#rew').value.trim(), key = [st, n, cdw].join(), bad = x => { $('#err').textContent = x; };
    if (!st) return bad('Wybierz dzień startu.'); if (!(n >= 3 && n <= 365)) return bad('Wyzwanie może mieć od 3 do 365 dni.');
    if ($('#ce') && C.challenge({}, st, st, n, cdw).tot < 3) return bad('Wypadają mniej niż 3 dni ćwiczeń. Wydłuż wyzwanie albo dodaj dni.'); if (!t) { bad('Wpisz, co ma być w prezencie.'); return $('#rew').focus(); }
    // zmiana trwającego wyzwania pyta; pierwsze ustawienie i sama nagroda nie
    if (d.ok !== key && $('#ce') && S.cfg.ch && !S.gift?.opened_at && S.cfg.ch <= today() && key !== [S.cfg.ch, S.cfg.cd, S.cfg.dw || 127].join()) return twice('ch' + key, b, 'Zmienić trwające wyzwanie? Dotknij jeszcze raz.', () => ACT.chsave({ ok: key }, b));
    b.disabled = true; const m = await ($('#ce') ? Cloud.setChallenge(st, n, t, cdw) : Cloud.setReward(t)).catch(() => 'net'); b.disabled = false;
    if (m) return bad(/would_lose/.test(m) ? 'Po tej zmianie opuszczone dni od razu przerwałyby wyzwanie. Zostaw dotychczasowe dni albo je wydłuż.' : /running|done|opened/.test(m) ? 'Wyzwanie zmieniło się w międzyczasie. Zamknij to okno i spróbuj jeszcze raz.' : /_days/.test(m) ? 'Koniec wyzwania musi być dzisiaj albo później, a dni ćwiczeń co najmniej 3.' : 'Nie zapisano. Spróbuj z internetem.');
    sheet.close(); render(); snd('love'); toast(`Zapisane. ${S.cfg.name} dostanie wiadomość`);
  },
  chset: (d, b) => { $('#' + d.f).value = b.textContent; }, write: d => { if (d.n) mark([d.n]); writeSheet(); },
  cheer: async (d, b) => { const i = $('#' + d.f), t = i.value.trim(); if (!t) return i.focus(); b.disabled = true; const ok = await sendCheer(t); b.disabled = false; if (!ok) return; i.value = ''; const p = $('#' + d.f); if (p) p.value = ''; if (d.f === 'wtxt' && sheet.open) sheet.close(); },
  news: () => newsSheet(), newsok: () => { sheet.close(); if (hasPanel()) nav('panel'); },
  gview: d => { per = d.k; at = today(); nav('historia'); },
  rinfo: d => { const e = S.events.find(x => x.id === d.id); if (!e?.react) return; const n = (S.notes || []).find(x => x.kind === 'react' && x.ev === e.id); floatUp(e.react); snd(fan() ? 'react' : 'love'); toast(`${fan() ? 'Twoja reakcja' : S.cfg.fan + ' przesyła'}: ${REL[e.react]} ${RE[e.react]}${n ? `, ${C.ymd(new Date(n.at)) === e.day ? '' : C.fmtDay(C.ymd(new Date(n.at))) + ' '}o ${hour(n.at)}` : ''}`, '', null, 'react', 3000); },
  yup: upSheet, yupno: () => { S.meta.upNo = today().slice(0, 4); save(); render(); sheet.close(); },
  yupdo: d => { const n = +d.n; S.cfg.up = { y: +today().slice(0, 4), g: n }; S.meta.profDirty = true; save(); render(); sheet.close(); Cloud.sync(); toast(`Nowy cel roku: ${C.num(n)}`); },
  yearview: () => { per = 'year'; at = today(); nav('historia'); }, chcal: () => { sheet.close(); per = 'month'; const c = chal(); at = sel = c.on ? today() : c.start; nav('historia'); },
  sent, nohint: () => { S.cfg.hint = today(); save(); render(); }, raise: () => { S.cfg.goal += 5; S.cfg.hint = today(); S.meta.profDirty = true; save(); render(); Cloud.sync(); toast(`Nowy cel: ${S.cfg.goal} dziennie`); },
  logo: () => { logoReps(); if (tab !== 'dzis') nav('dzis'); scrollTo({ top: 0, behavior: 'smooth' }); },
  sysplay: () => { const a = window.sysA ||= new Audio(SYS); a.currentTime = 0; a.play().catch(() => toast('Nie udało się odtworzyć. Spróbuj z internetem.')); }, sysdl: async () => { // okno „gdzie zapisać”, jak w badmintonie; bez niego albo po błędzie zwykłe pobranie
    let f; if (window.showSaveFilePicker) try {
      f = await window.showSaveFilePicker({ suggestedName: 'Pompki powiadomienie.mp3', types: [{ description: 'Dźwięk MP3', accept: { 'audio/mpeg': ['.mp3'] } }] });
      const b = await (await fetch(SYS)).blob(), w = await f.createWritable(); await w.write(b); await w.close(); return toast('Dźwięk zapisany', '', null, 'dl', 3000);
    } catch (e) { if (e?.name === 'AbortError' && !f) return; }
    const a = document.createElement('a'); a.href = SYS; a.download = 'Pompki powiadomienie.mp3'; a.click(); toast('Pobrano. Znajdziesz go w folderze Pobrane', '', null, 'dl', 4000);
  },
  test: async () => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return toast('Najpierw włącz powiadomienia na tym urządzeniu.');
    (await navigator.serviceWorker.ready).active.postMessage('test'); toast('Przyjdzie za 6 sekund. Możesz zablokować ekran.');
  },
  pushon: async () => { S.meta.noPush = false; save(); try { pushState = await Cloud.pushOn(); } catch (_) { pushState = 'error'; } render(); toast(PUSH[pushState] || PUSH.error); },
  export: () => copy('data\tilość pompek\n' + Object.keys(D).sort().map(d => d + '\t' + D[d]).join('\n'), 'Skopiowane. Wklej w arkuszu Google.'),
  livex: (d, b) => { const go = () => { ln = 0; L.close(); }; if (!ln) return go(); twice('livex', b, `Odrzucić policzone (${ln})? Dotknij „Anuluj” jeszcze raz.`, go); }, lives: () => { const n = ln; ln = 0; L.close(); add(n, lday, true); },
  google: () => { if (!Cloud.ready()) return toast('Brak połączenia. Spróbuj z internetem.'); Cloud.google(); }, email: async () => { const m = await Cloud.email($('#mail').value.trim(), $('#pass').value).catch(() => 'net'); if (m) $('#err').textContent = m === 'net' ? 'Brak połączenia. Spróbuj z internetem.' : 'Nie pasuje e-mail albo hasło.'; else if (sheet.open) sheet.close(); }, logout: async () => { await Cloud.out(); pushState = ''; sheet.close(); render(); toast('Wylogowano, także z badmintona w tej przeglądarce.'); },
  invite: async () => { if (!S.meta.code) return Cloud.sync(); const u = Cloud.link(S.meta.code) + '&od=' + encodeURIComponent(S.cfg.name); if (navigator.share) try { return await navigator.share({ title: 'Pompki', text: 'Kibicuj mi przy pompkach:', url: u }); } catch (e) { if (e.name === 'AbortError') return; } copy(u, 'Link skopiowany'); },
  install: async () => { sheet.close(); if (!installEv) return; const e = installEv; installEv = null; await e.prompt(); render(); },
};
document.addEventListener('click', e => { if (e.target.closest('button') && !e.target.closest('#pad')) setTimeout(snd, 0, 'tap'); }, true);
$('#view').addEventListener('change', async e => { // godzina przypomnień kibica
  if (e.target.id === 'fcs') { const on = e.target.checked; snd(on ? 'on' : 'off'); const m = await Cloud.fanCopy(on).catch(() => 'net'); if (m) toast('Nie zapisano. Spróbuj z internetem.'); else { S.meta.fc = on; save(); } return render(); }
  if (!/^fr[ts]$/.test(e.target.id)) return; const on = $('#frs').checked, v = on ? $('#frt').value || '18:00' : null; $('#frt').disabled = !on; if (e.target.id === 'frs') snd(on ? 'on' : 'off');
  const m = await Cloud.fanRemind(v).catch(() => 'net'); if (m) toast('Nie zapisano. Spróbuj z internetem.'); else { S.meta.fr = v; save(); } render();
});
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (arm && !e.target.closest('.arm, #toast')) { const k = b?.dataset.a; if (!/^(del|update|ntdelsel|ntclear|ntpurge|livex|chsave)$/.test(k || '')) disarm(); } if (b && !b.disabled) ACT[b.dataset.a](b.dataset, b); });
let tx = null; $('#view').addEventListener('touchstart', e => { tx = tab === 'historia' && e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
$('#view').addEventListener('touchend', e => { if (!tx) return; const x = e.changedTouches[0].clientX - tx[0], y = e.changedTouches[0].clientY - tx[1]; tx = null; if (Math.abs(x) > 60 && Math.abs(y) < 45) move(x < 0 ? 1 : -1); });
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEv = e; if (intro?.inst) introSet({ inst: 0 }); else paintIntro(); if (DESK) render(); });
addEventListener('appinstalled', () => { installEv = null; if (!intro || intro.end) return; introSet({ inst: 1 }); setTimeout(() => { if (!alone() && ANDROID) location.href = intent(); }, 1200); });

/* --- komputer --- */
const DV = DeskViews({ topReact, goalBar, goals3, maxM: () => maxM(), goals, achPanel, lastRow, streakTxt, C, esc, today, bars, weekList, calGrid, figure, liveBtn, nudge, hint, setBtn, fan, LEFT, RIGHT, S: () => S, D: () => D, at: () => at, sel: () => sel });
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
/** Raz na otwarcie i konto (a do serwera najwyżej raz na dobę); kto sam wyłączył powiadomienia, temu ich nie włączamy. */
function heal() {
  if (S.meta.np) { S.meta.np = false; if (pushState === 'on') healed = ''; } // serwer nie ma adresu: nie czekamy do jutra
  const u = Cloud.user()?.id || ''; if (!u || healed === u || S.meta.noPush) return; healed = u;
  Cloud.pushHeal().then(r => { if (r !== pushState) { pushState = r === 'on' ? 'on' : ''; if (sheet.open) { freshen(); const p = $('#push'); if (p) p.checked = pushState === 'on'; } if (!sheet.open && !L.open) render(); } }).catch(() => { healed = ''; });
}

/* --- start --- */
const q = new URLSearchParams(location.search);
function reactTo(id, k) { const e = S.events.find(x => x.id === id); if (e && k && fan()) ACT.react({ id, k }); return !!e; }
if (q.get('kibic') && !(fan() && S.meta.code === q.get('kibic'))) { S.join = q.get('kibic'); intro = { ...(intro?.end ? {} : intro), code: S.join, by: (q.get('od') || '').slice(0, 30) }; try { localStorage.setItem(IK, JSON.stringify(intro)); } catch (_) {} } // link od właściciela czeka na zalogowanie
let wantText = ''; /* tekst wpisany w powiadomieniu systemowym czeka na zalogowaną chmurę */ const textNow = () => { if (!wantText || !fan() || !Cloud.user()) return; const t = wantText.trim().slice(0, 200); wantText = ''; if (t) sendCheer(t).then(ok => { if (!ok) writeSheet(t); }); };
let wantReact = q.get('react') ? [q.get('event'), q.get('react')] : null;
if (q.size && !q.has('code')) history.replaceState(null, '', location.pathname + location.hash);
let openWrite = false; if (/^#napisz/.test(location.hash)) { try { wantText = decodeURIComponent(location.hash.slice(8)); } catch (_) {} openWrite = !wantText; history.replaceState(null, '', '#' + home()); }
setTimeout(logoReps, 500);
save(); flush(); route(); back(); if (openWrite) writeSheet();
paintIntro();
Cloud.init({
  state: () => S, save, toast, status: s => { netTxt = s === 'error' ? 'Nie wysłano, spróbuję ponownie' : ''; $('#net').textContent = netTxt; },
  fresh: id => { try { localStorage.setItem(KEY + '-' + S.meta.uid, JSON.stringify(S)); const o = JSON.parse(localStorage.getItem(KEY + '-' + id)); S = o || { ...blank(), join: S.join }; } catch (_) { S = blank(); } return S; },
  react: k => { if (!fan() && RE[k]) { liveAt = Date.now(); floatUp(k, S.cfg.fan); loveIn(); } }, changed: () => { heal(); textNow(); catchUp(); badge(); if (sheet.open && /^(notes|arch)$/.test(sheet.dataset.k)) paintNotes(); welcome(); if (wantReact && reactTo(...wantReact)) wantReact = null; if (!sheet.open && !L.open) render(); },
}).then(() => paintIntro());
if (Cloud.enabled) { addEventListener('online', Cloud.sync); setInterval(Cloud.poll, 3e5); }
let dayNow = today(), nudgeNow = ''; setInterval(() => {
  const g = nudge(); if (g !== nudgeNow && tab === 'dzis' && !sheet.open && !L.open) render(); nudgeNow = g; if (dayNow !== today()) { flush(); dayNow = at = sel = today(); aKey = { month: dayNow.slice(0, 7), year: dayNow.slice(0, 4), all: '' }; if (!sheet.open && !L.open) render(); } }, 30000);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(async r => { r.active?.postMessage('check'); if ('pushManager' in r && await r.pushManager.getSubscription()) { if (!healed) pushState = 'on'; paintIntro(); if (!sheet.open && !L.open) render(); } }).catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data?.type === 'push') { // reakcje wypływają ikonkami, osiągnięcie ma medal i fanfarę: tylko dla nich dymek jest zbędny
      const own = /^pompki-(r-|ach)/.test(e.data.tag), ring = S.cfg.sound && sOn('win') && sfxReady() && !document.hidden;
      if (!own) { snd(fan() || /^(🎁|💗|💌)/u.test(e.data.title) ? 'love' : 'ding'); toast(`<b>${esc(e.data.title)}</b><p>${esc(e.data.body)}</p>`, fan() ? 'Napisz' : '', () => writeSheet(), 'push', 8000); }
      e.ports[0]?.postMessage(own ? !document.hidden : !!ring);
    }
    if (e.data?.type === 'sync') Cloud.poke(); if (e.data?.type !== 'open') return; if (e.data.hash === 'napisz') { if (e.data.text) { wantText = e.data.text; textNow(); } else { nav(home()); writeSheet(); } return Cloud.sync(); }
    nav(e.data.hash || 'notif'); if (e.data.react && !reactTo(e.data.id, e.data.react)) wantReact = [e.data.id, e.data.react]; Cloud.sync(); });
}
navigator.storage?.persist?.().catch(() => {});
}

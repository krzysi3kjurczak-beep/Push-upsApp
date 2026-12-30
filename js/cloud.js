/* Pompki: chmura. Najpierw zapis w telefonie, potem wysyłka tego, co „dirty”, i pobranie tylko zmian od ostatniego razu. */
(function () {
  const c = window.APP_CONFIG || {};
  let sb = null, user = null, known = false, hooks = null, busy = null, again = false;
  const load = () => new Promise((ok, no) => {
    if (window.supabase) return ok();
    const s = document.createElement('script'); s.src = 'js/vendor/supabase-2.121.0.js'; s.onload = ok; s.onerror = no; document.head.append(s);
  });
  const must = r => { if (r.error) throw r.error; return r.data; };

  /** Biblioteka jest częścią aplikacji (js/vendor): działa bez sieci i nie zmienia się sama. hooks: { state, save, toast, status, fresh, react, changed } */
  async function init(h) {
    hooks = h; if (!c.cloud) return;
    try { await load(); } catch (_) { h.status('offline'); return; }
    sb = window.supabase.createClient(c.supabaseUrl, c.supabaseAnonKey);
    sb.auth.onAuthStateChange((ev, s) => {
      const id = s?.user?.id, was = user?.id; user = s?.user || null; const first = !known; known = true;
      if (id !== was || first) setTimeout(() => { room(); h.changed(); if (id) sync(); }, 0);
    });
  }

  /* Każdy bajt z bazy liczy się do limitu wspólnego z badmintonem, więc są dwie drogi:
     push = wysyła zapisane rzeczy i nic nie pobiera, gdy drugi telefon i tak da znać na żywo; sync = pyta też „co nowego od ostatniego razu”. */
  let want = false, last = 0;
  const live = () => ch?.state === 'joined' && Date.now() - last < 9e5;
  let fails = 0, retry = 0, lazyT = 0;
  function go(pull) {
    if (!sb || !user || !navigator.onLine) return Promise.resolve();
    if (pull || !live() && !document.hidden) want = true; // w tle nic nie pobieramy, powrót na ekran i tak pyta
    if (busy) { again = true; return busy; }
    clearTimeout(lazyT); lazyT = 0;
    busy = run().then(() => { fails = 0; hooks.status('ok'); }, e => { console.warn('sync', e); hooks.status('error'); clearTimeout(retry); if (fails < 6) retry = setTimeout(sync, 15e3 * 2 ** fails++); })
      .finally(() => { busy = null; if (again) { again = false; go(want); } });
    return busy;
  }
  const sync = () => go(true), push = () => go(false);
  // powiadomienie push zwykle idzie w parze z sygnałem na żywo; aplikacja w tle i tak pyta zaraz po powrocie na ekran
  const poke = () => document.hidden || Date.now() - last < 3000 ? Promise.resolve() : sync();
  // szybko dopisywane serie i znaczniki wiadomości mogą chwilę poczekać: jedno wywołanie zamiast kilku; wyjście z aplikacji wysyła od razu
  const lazy = (ms = 4000) => { clearTimeout(lazyT); lazyT = setTimeout(push, ms); };
  // zapas, gdyby sygnał na żywo zginął: co 5 minut, a przy działającym połączeniu co 15
  const poll = () => { if (!document.hidden && !live()) sync(); };

  // Pokój na żywo: nazwa to tajny kod zaproszenia. Idzie nim tylko „coś nowego” i rodzaj reakcji; dane zawsze z bazy.
  let ch = null, chName = '';
  function room() {
    const code = hooks?.state().meta.code, name = sb && user && code && !document.hidden ? 'pompki-' + code : '';
    if (name === chName) return; if (ch) sb.removeChannel(ch); ch = null; chName = name; if (!name) return;
    ch = sb.channel(name).on('broadcast', { event: 'sync' }, () => sync()).on('broadcast', { event: 'react' }, m => hooks.react(m.payload?.k)); ch.subscribe();
  }
  const tell = (event, payload = {}) => { try { ch?.send({ type: 'broadcast', event, payload })?.catch?.(() => {}); } catch (_) {} };
  document.addEventListener('visibilitychange', () => { if (!hooks) return; if (document.hidden && lazyT) push(); room(); });

  async function run() {
    let st = hooks.state(), out = false;
    if (st.meta.uid && st.meta.uid !== user.id) st = hooks.fresh(user.id); // inne konto na tym telefonie: nie mieszamy danych
    st.meta.uid = user.id;
    if (st.join) {
      const { data, error } = await sb.rpc('pompki_join', { p_code: st.join });
      if (error && !/bad_code|own_code/.test(error.message)) throw error;
      if (data) { st.role = 'fan'; st.meta.owner = data; st.meta.pull = ''; } else hooks.toast(/own_code/.test(error?.message) ? 'To Twój własny link. Wyślij go żonie.' : 'Ten link już nie działa.');
      st.join = null; hooks.save();
    }
    const wasFan = st.role === 'fan';
    if (!wasFan) {
      if (st.meta.profDirty && st.meta.pull) await saveProfile(st);
      const dirty = st.sets.filter(s => s.dirty).map(s => ({ s, u: s.upd }));
      for (let i = 0; i < dirty.length && st.meta.pull; i += 400) {
        const part = dirty.slice(i, i + 400);
        must(await sb.from('pompki_sets').upsert(part.map(({ s }) => ({ id: s.id, owner_id: user.id, day: s.day, reps: s.reps, at: s.at || null, deleted: !!s.del }))));
        out = true; part.forEach(({ s, u }) => { if (s.upd === u) s.dirty = false; });
        hooks.save();
      }
      for (const e of st.events.filter(e => e.dirty && st.meta.pull)) {
        const r = await sb.from('pompki_events').insert({ id: e.id, owner_id: user.id, kind: e.kind, title: e.title, body: e.body, day: e.day, created_at: new Date(e.at).toISOString() });
        if (r.error && r.error.code !== '23505') throw r.error; // 23505 = już dotarło poprzednim razem
        e.dirty = false; out = true; hooks.save(); if (/^(ach|chal)$/.test(e.kind)) want = true; // o tym baza pisze też do ćwiczącego
      }
    } else {
      for (const e of st.events.filter(e => e.reactDirty)) {
        must(await sb.from('pompki_reactions').upsert({ event_id: e.id, user_id: user.id, kind: e.react })); e.reactDirty = false; out = true; hooks.save();
      }
    }
    // co przeczytane i usunięte na tym urządzeniu
    const q = { read: [], del: [], on: [], off: [], un: [], ...st.meta.mark }; st.meta.mark = { read: [], del: [], on: [], off: [], un: [] };
    try {
      if (q.read.length) { must(await sb.rpc('pompki_mark', { p_ids: q.read, p_read: true, p_del: false })); q.read = []; }
      if (q.un.length) { must(await sb.rpc('pompki_unread', { p_ids: q.un })); q.un = []; }
      if (q.on.length) { must(await sb.rpc('pompki_arch', { p_ids: q.on, p_on: true })); q.on = []; }
      if (q.off.length) { must(await sb.rpc('pompki_arch', { p_ids: q.off, p_on: false })); q.off = []; }
      if (q.del.length) must(await sb.rpc('pompki_mark', { p_ids: q.del, p_read: true, p_del: true }));
    } catch (e) { for (const k in q) st.meta.mark[k].unshift(...q[k]); throw e; }

    if (want || !st.meta.pull) {
      want = false; const r = must(await sb.rpc('pompki_pull', { p_since: st.meta.pull || null, p_owner: wasFan ? st.meta.owner : null })), first = !st.meta.pull;
      if (first && !wasFan) {
        if (r.fo && !st.sets.length) { st.role = 'fan'; st.meta.owner = r.fo; hooks.save(); again = want = true; return; } // telefon kibica po ponownym zalogowaniu rozpoznaje się sam
        if (!r.p) { await saveProfile(st); st.meta.pull = r.t; hooks.save(); again = want = true; return; }
        if (st.sets.some(s => s.dirty) || st.events.some(e => e.dirty) || st.meta.profDirty) again = want = true; // najpierw stan z serwera, zaraz potem wysyłka
      }
      if (first) st.notes = [];
      merge(st, r, wasFan); st.meta.pull = r.t; last = Date.now();
    }
    hooks.save(); hooks.changed(); room(); if (out) tell('sync');
  }
  async function saveProfile(st) {
    st.meta.profDirty = false;
    const { error } = await sb.from('pompki_profile').upsert({ user_id: user.id, name: st.cfg.name, goal: st.cfg.goal, remind_start: st.cfg.r1, remind_goal: st.cfg.r2, ...(st.cfg.up ? { up_y: st.cfg.up.y, up_g: st.cfg.up.g } : {}) });
    if (error) { st.meta.profDirty = true; throw error; }
  }
  /** Odpowiedź pompki_pull zawiera tylko zmiany; czego w niej nie ma, zostaje jak było. */
  function merge(st, r, fan) {
    if (r.np) { delete st.meta.push; st.meta.np = true; }
    const p = r.p; if (p) { st.meta.code = p.code; if (!st.meta.profDirty) { st.cfg.name = p.name; st.cfg.goal = p.goal; st.cfg.ch = p.ch || null; st.cfg.cd = p.cd; st.cfg.dw = p.dw || 127; st.cfg.up = p.up || null; if (!fan) { st.cfg.r1 = p.r1 || null; st.cfg.r2 = p.r2 || null; } } }
    const map = new Map(st.sets.map(s => [s.id, s]));
    for (const [id, day, reps, at, del] of r.s || []) {
      const l = map.get(id); if (l?.dirty) continue; const n = { id, day, reps, at, del: !!del, upd: Date.now() };
      if (l) Object.assign(l, n); else { map.set(id, n); st.sets.push(n); }
    }
    for (const x of r.e || []) { const l = st.events.find(e => e.id === x.id); if (l) { if (!l.reactDirty) l.react = x.re || null; } else st.events.push({ id: x.id, kind: x.kind, title: x.title, body: x.body, day: x.day, at: Date.parse(x.at), react: x.re || null }); }
    st.events.sort((a, b) => b.at - a.at); st.events = window.Core.keepEvents(st.events);
    const m = st.meta.mark, notes = new Map((st.notes || []).map(n => [n.id, n]));
    for (const x of r.n || []) if (x.x || m.del.includes(x.id)) notes.delete(x.id); else notes.set(x.id, { id: x.id, kind: x.kind, title: x.title, body: x.body || '', go: x.go, ev: x.ev || null, at: Date.parse(x.at), read: !m.un.includes(x.id) && (!!x.rd || m.read.includes(x.id)), un: !x.rd && !!notes.get(x.id)?.un, arch: m.on.includes(x.id) || !!x.a && !m.off.includes(x.id) });
    let c = 0; st.notes = [...notes.values()].sort((a, b) => b.at - a.at).filter(n => n.arch || ++c <= 60);
    if (r.g) st.gift = r.g; if (r.gh) st.gh = r.gh; if (fan) { st.meta.fr = r.fr || null; st.meta.fc = r.fc; } if (!fan && r.f != null) st.meta.fans = r.f;
  }

  const here = () => location.origin + location.pathname;
  async function pushOn() {
    if (!sb || !user) return 'login';
    if (!('serviceWorker' in navigator && 'PushManager' in window)) return 'unsupported';
    if (await Notification.requestPermission() !== 'granted') return 'denied';
    const reg = await navigator.serviceWorker.ready;
    const raw = atob((c.vapidPublicKey + '==').slice(0, Math.ceil(c.vapidPublicKey.length / 4) * 4).replace(/-/g, '+').replace(/_/g, '/'));
    const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, x => x.charCodeAt(0)) });
    must(await sb.rpc('pompki_save_push', { p_sub: sub.toJSON() })); return 'on';
  }
  /** Raz na dobę: zgoda jest, więc serwer ma znać aktualny adres tego telefonu. Nieznany = unieważniony, bierzemy nowy. */
  async function pushHeal() {
    if (!sb || !user || !('serviceWorker' in navigator && 'PushManager' in window) || Notification.permission !== 'granted') return '';
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) {
      const k = sub.endpoint.slice(-24) + user.id, m = hooks.state().meta; if (m.push?.k === k && Date.now() - m.push.t < 864e5) return 'on';
      const r = await sb.rpc('pompki_push_ok', { p_endpoint: sub.endpoint });
      if (r.error) throw r.error;
      if (r.data) { m.push = { k, t: Date.now() }; hooks.save(); return 'on'; }
      await sub.unsubscribe().catch(() => {});
    }
    return pushOn();
  }
  async function pushOff() {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    delete hooks.state().meta.push; if (sub) { await sb.rpc('pompki_drop_push', { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
  }
  const call = async (fn, a) => { const { error } = await sb.rpc(fn, a); if (!error) { await sync(); tell('sync'); } return error?.message || ''; };
  const openGift = async () => { const { data, error } = await sb.rpc('pompki_gift', { p_open: true }); if (!error) tell('sync'); return error ? null : data?.[0]; };
  window.Cloud = {
    setReward: t => call('pompki_set_reward', { p_text: t }), openGift, setChallenge: (s, n, t, w) => call('pompki_plan_challenge', { p_start: s, p_days: n, p_text: t, p_dow: w }), restart: () => call('pompki_ch_restart', {}), cheer: t => call('pompki_cheer', { p_text: t }), fanCopy: v => call('pompki_fan_copy', { p_on: v }), fanRemind: v => call('pompki_fan_remind', { p_at: v }),
    init, sync, push, poke, lazy, poll, pushHeal, react: k => tell('react', { k }), pushOn, pushOff, enabled: !!c.cloud, user: () => user, ready: () => known,
    google: () => sb?.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here() } }),
    email: async (email, password) => { if (!sb) return 'net'; const { error } = await sb.auth.signInWithPassword({ email, password }); return error?.message || ''; },
    // zakres „local”: wylogowuje tylko tę przeglądarkę
    out: async () => { try { await pushOff(); } catch (_) {} await sb?.auth.signOut({ scope: 'local' }); },
    link: code => `${here()}?kibic=${code}`,
  };
})();

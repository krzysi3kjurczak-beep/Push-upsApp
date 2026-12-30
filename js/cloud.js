/* Pompki: chmura. Najpierw zapis w telefonie, potem wysyłka tego, co „dirty”, i pobranie tylko zmian od ostatniego razu. */
(function () {
  const c = window.APP_CONFIG || {};
  let sb = null, user = null, known = false, hooks = null, busy = null, again = false;
  const load = () => new Promise((ok, no) => {
    if (window.supabase) return ok();
    const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'; s.onload = ok; s.onerror = no; document.head.append(s);
  });
  const COL = 'name, goal, invite_code, remind_start, remind_goal, ch_start';
  const must = r => { if (r.error) throw r.error; return r.data; };

  /** hooks: { state(), save(), status(text), role(), changed() } */
  async function init(h) {
    hooks = h; if (!c.cloud) return;
    try { await load(); } catch (_) { h.status('offline'); return; }
    sb = window.supabase.createClient(c.supabaseUrl, c.supabaseAnonKey);
    sb.auth.onAuthStateChange((ev, s) => {
      const id = s?.user?.id, was = user?.id; user = s?.user || null; const first = !known; known = true;
      if (id !== was || first) setTimeout(() => { room(); h.changed(); if (id) sync(); }, 0);
    });
  }

  function sync() {
    if (!sb || !user || !navigator.onLine) return Promise.resolve();
    if (busy) { again = true; return busy; }
    busy = run().then(() => hooks.status('ok'), e => { console.warn('sync', e); hooks.status('error'); })
      .finally(() => { busy = null; if (again) { again = false; sync(); } });
    return busy;
  }

  // Pokój na żywo: nazwa to tajny kod zaproszenia. Idzie nim tylko „coś nowego” i rodzaj reakcji; dane zawsze z bazy.
  let ch = null, chName = '';
  function room() {
    const code = hooks?.state().meta.code, name = sb && user && code && !document.hidden ? 'pompki-' + code : '';
    if (name === chName) return; if (ch) sb.removeChannel(ch); ch = null; chName = name; if (!name) return;
    ch = sb.channel(name).on('broadcast', { event: 'sync' }, () => sync()).on('broadcast', { event: 'react' }, m => hooks.react(m.payload?.k)); ch.subscribe();
  }
  const tell = (event, payload = {}) => { try { ch?.send({ type: 'broadcast', event, payload })?.catch?.(() => {}); } catch (_) {} };
  document.addEventListener('visibilitychange', () => { if (hooks) room(); });

  async function run() {
    let st = hooks.state(), out = false;
    if (st.meta.uid && st.meta.uid !== user.id) st = hooks.fresh(user.id); // inne konto na tym telefonie: nie mieszamy danych
    st.meta.uid = user.id;
    if (st.join) {
      const { data, error } = await sb.rpc('pompki_join', { p_code: st.join });
      if (error && !/bad_code|own_code/.test(error.message)) throw error;
      if (data) { st.role = 'fan'; st.meta.owner = data; st.meta.cursor = ''; } else hooks.toast(/own_code/.test(error?.message) ? 'To Twój własny link. Wyślij go żonie.' : 'Ten link już nie działa.');
      st.join = null; hooks.save();
    }
    // telefon kibica po ponownym zalogowaniu rozpoznaje się sam
    if (!st.meta.owner) {
      const f = must(await sb.from('pompki_followers').select('owner_id').eq('follower_id', user.id).limit(1));
      if (f.length && !st.sets.length) { st.role = 'fan'; st.meta.owner = f[0].owner_id; st.meta.cursor = ''; }
    }
    const fan = st.role === 'fan', owner = fan ? st.meta.owner : user.id;

    let prof = must(await sb.from('pompki_profile').select(COL).eq('user_id', owner).maybeSingle());
    if (!fan) {
      if (!prof || st.meta.profDirty) {
        st.meta.profDirty = false; const p = { user_id: user.id, name: st.cfg.name, goal: st.cfg.goal, remind_start: st.cfg.r1, remind_goal: st.cfg.r2, ...(st.cfg.ch === undefined ? {} : { ch_start: st.cfg.ch }) };
        prof = must(await sb.from('pompki_profile').upsert(p).select(COL).single().then(r => { if (r.error) st.meta.profDirty = true; return r; }));
      }
      const dirty = st.sets.filter(s => s.dirty).map(s => ({ s, u: s.upd }));
      for (let i = 0; i < dirty.length; i += 400) {
        const part = dirty.slice(i, i + 400);
        must(await sb.from('pompki_sets').upsert(part.map(({ s }) => ({ id: s.id, owner_id: user.id, day: s.day, reps: s.reps, at: s.at || null, deleted: !!s.del }))));
        out = true; part.forEach(({ s, u }) => { if (s.upd === u) s.dirty = false; });
        hooks.save();
      }
      for (const e of st.events.filter(e => e.dirty)) {
        const r = await sb.from('pompki_events').insert({ id: e.id, owner_id: user.id, kind: e.kind, title: e.title, body: e.body, day: e.day, created_at: new Date(e.at).toISOString() });
        if (r.error && r.error.code !== '23505') throw r.error; // 23505 = już dotarło poprzednim razem
        e.dirty = false; out = true; hooks.save();
      }
    } else {
      for (const e of st.events.filter(e => e.reactDirty)) {
        must(await sb.from('pompki_reactions').upsert({ event_id: e.id, user_id: user.id, kind: e.react })); e.reactDirty = false; out = true; hooks.save();
      }
    }
    if (prof) { if (!st.meta.profDirty) { st.cfg.name = prof.name; st.cfg.goal = prof.goal; if (!fan) { st.cfg.r1 = prof.remind_start?.slice(0, 5) || null; st.cfg.r2 = prof.remind_goal?.slice(0, 5) || null; } } if (!st.meta.profDirty) st.cfg.ch = prof.ch_start || null; st.meta.code = prof.invite_code; }

    // zakładka 10 s wstecz, bo zapisy z dwóch telefonów mogą dojść nie po kolei
    const from = st.meta.cursor ? new Date(Date.parse(st.meta.cursor) - 1e4).toISOString() : '1970-01-01';
    const map = new Map(st.sets.map(s => [s.id, s])); let cur = st.meta.cursor || '';
    for (let i = 0; ; i += 1000) {
      const rows = must(await sb.from('pompki_sets').select('id, day, reps, at, deleted, updated_at').eq('owner_id', owner).gte('updated_at', from).order('updated_at').order('id').range(i, i + 999));
      for (const r of rows) {
        if (r.updated_at > cur) cur = r.updated_at;
        const l = map.get(r.id); if (l?.dirty) continue;
        const n = { id: r.id, day: r.day, reps: r.reps, at: r.at || 0, del: r.deleted, upd: Date.now() };
        if (l) Object.assign(l, n); else { map.set(r.id, n); st.sets.push(n); }
      }
      if (rows.length < 1000) break;
    }
    st.meta.cursor = cur;
    const ev = must(await sb.from('pompki_events').select('id, kind, title, body, day, created_at, pompki_reactions(kind)').eq('owner_id', owner).order('created_at', { ascending: false }).limit(40));
    const have = new Map(st.events.map(e => [e.id, e]));
    for (const r of ev) {
      const l = have.get(r.id), re = r.pompki_reactions?.[0]?.kind || null;
      if (l) { if (!l.reactDirty) l.react = re; } else st.events.push({ id: r.id, kind: r.kind, title: r.title, body: r.body, day: r.day, at: Date.parse(r.created_at), react: re });
    }
    st.events.sort((a, b) => b.at - a.at); st.events.length = Math.min(st.events.length, 100);
    // centrum powiadomień: najpierw to, co przeczytane i usunięte na tym urządzeniu, potem lista z serwera
    const q = st.meta.mark || { read: [], del: [] }; st.meta.mark = { read: [], del: [] };
    try {
      if (q.read.length) { must(await sb.rpc('pompki_mark', { p_ids: q.read, p_read: true, p_del: false })); out = true; }
      if (q.del.length) { must(await sb.rpc('pompki_mark', { p_ids: q.del, p_read: true, p_del: true })); out = true; }
    } catch (e) { st.meta.mark.read.push(...q.read); st.meta.mark.del.push(...q.del); throw e; }
    const nn = must(await sb.from('pompki_notes').select('id, kind, title, body, go, event_id, created_at, read_at').eq('user_id', user.id).eq('deleted', false).order('created_at', { ascending: false }).limit(60)), m = st.meta.mark;
    st.notes = nn.filter(n => !m.del.includes(n.id)).map(n => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, go: n.go, ev: n.event_id, at: Date.parse(n.created_at), read: !!n.read_at || m.read.includes(n.id) }));
    if (fan) st.gift = must(await sb.from('pompki_reward').select('text, opened_at').eq('owner_id', owner).maybeSingle());
    else if (st.cfg.ch) st.gift = must(await sb.rpc('pompki_gift', { p_open: false }))?.[0] || null;
    if (!fan) st.meta.fans = must(await sb.from('pompki_followers').select('follower_id').eq('owner_id', user.id)).length;
    hooks.save(); hooks.changed(); room(); if (out) tell('sync');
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
  /** Przy każdym starcie: zgoda jest, więc serwer ma znać aktualny adres tego telefonu. Nieznany = unieważniony, bierzemy nowy. */
  async function pushHeal() {
    if (!sb || !user || !('serviceWorker' in navigator && 'PushManager' in window) || Notification.permission !== 'granted') return '';
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) {
      const r = await sb.rpc('pompki_push_ok', { p_endpoint: sub.endpoint });
      if (r.error) return pushOn(); // baza bez tej funkcji: zapisujemy adres, który telefon ma teraz
      if (r.data) return 'on';
      await sub.unsubscribe().catch(() => {});
    }
    return pushOn();
  }
  async function pushOff() {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await sb.rpc('pompki_drop_push', { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
  }
  const setReward = async t => { const { error } = await sb.rpc('pompki_set_reward', { p_text: t }); if (!error) { await sync(); tell('sync'); } return error?.message || ''; };
  const openGift = async () => { const { data, error } = await sb.rpc('pompki_gift', { p_open: true }); if (!error) tell('sync'); return error ? null : data?.[0]; };
  window.Cloud = {
    setReward, openGift,
    init, sync, pushHeal, react: k => tell('react', { k }), pushOn, pushOff, enabled: !!c.cloud, user: () => user, ready: () => known,
    google: () => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here() } }),
    email: async (email, password) => { const { error } = await sb.auth.signInWithPassword({ email, password }); return error?.message || ''; },
    // zakres „local”: wylogowuje tylko tę przeglądarkę
    out: async () => { try { await pushOff(); } catch (_) {} await sb.auth.signOut({ scope: 'local' }); },
    link: code => `${here()}?kibic=${code}`,
  };
})();

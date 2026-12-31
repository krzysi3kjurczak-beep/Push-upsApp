-- Pompki: cały stan bazy w jednym pliku (tabele, funkcje, wyzwalacze, reguły dostępu, harmonogram). Ten sam projekt Supabase co badminton; wszystko ma przedrostek pompki_, tabel badmintona nie dotyka.
-- Na działającej bazie już jest wdrożony. Uruchamia się go tylko na pustej; zmiany robi się osobnymi migracjami i dopisuje tutaj. Potrzebne rozszerzenia: pg_cron i pg_net.
-- Kto co widzi: właściciel pompek i osoby, które dołączyły jego linkiem. Telefony czytają wyłącznie przez pompki_pull („co nowego od ostatniego razu”).
-- Kopie logiki z js/core.js, zmieniać razem: pompki_ch (Core.challenge), pompki_plan i pompki_year_goal (planDays, yearGoal), pompki_spare.
-- Harmonogram co 10 minut woła pompki_tick: przełom roku, stan wyzwania (9:00, 21:00 i godzina kibica), przypomnienia o pompkach. W sieć wychodzi tylko wtedy, gdy jest co wysłać.
SET check_function_bodies = false;

CREATE FUNCTION public.pompki_arch(p_ids uuid[], p_on boolean) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  update pompki_notes set arch = p_on, read_at = coalesce(read_at, now()) where id = any(p_ids) and user_id = auth.uid();
$$;

CREATE FUNCTION public.pompki_ch(p_owner uuid, p_day date) RETURNS TABLE(tot integer, spare integer, done integer, miss integer, nr integer, first date, last date, now_on boolean, last_ok boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with p as (select ch_start a, ch_days n, ch_dow w from pompki_profile where user_id = p_owner and ch_start is not null),
  d as (select g::date d from p, generate_series(p.a::timestamp, p.a::timestamp + (p.n - 1) * interval '1 day', interval '1 day') g where (p.w >> (extract(isodow from g)::int - 1)) & 1 = 1),
  s as (select d.d, exists (select 1 from pompki_sets x where x.owner_id = p_owner and not x.deleted and x.day = d.d) ok, d.d = max(d.d) over () l from d)
  select count(*)::int, pompki_spare(count(*)::int), (count(*) filter (where ok))::int, (count(*) filter (where not ok and d < p_day))::int, (count(*) filter (where d <= p_day))::int, min(d), max(d), coalesce(bool_or(d = p_day), false), coalesce(bool_or(ok and l), false) from s;
$$;

CREATE FUNCTION public.pompki_ch_done(p_owner uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select tot > 0 and miss <= spare and done >= tot - spare and (last_ok or t.d > last) from (select (now() at time zone 'Europe/Warsaw')::date d) t, pompki_ch(p_owner, t.d);
$$;

CREATE FUNCTION public.pompki_ch_lost(p_owner uuid, p_day date) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$ select miss > spare from pompki_ch(p_owner, p_day) $$;

CREATE FUNCTION public.pompki_ch_restart() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare d date := (now() at time zone 'Europe/Warsaw')::date; c record;
begin
  if not pompki_ch_lost(auth.uid(), d) then raise exception 'running'; end if;
  update pompki_profile set ch_start = d where user_id = auth.uid(); select * into c from pompki_ch(auth.uid(), d);
  if c.first = d then insert into pompki_reminder_log (user_id, day, slot) values (auth.uid(), d, 'chstart') on conflict do nothing; end if;
  insert into pompki_notes (user_id, kind, title, body, go) select f.follower_id, 'gift', '🎁 ' || p.name || ' zaczyna wyzwanie od nowa', 'Dni ćwiczeń: ' || c.tot || ', do ' || to_char(c.last, 'DD.MM') || '. Trzymaj kciuki.', 'panel' from pompki_followers f join pompki_profile p on p.user_id = f.owner_id where f.owner_id = auth.uid();
end $$;

CREATE FUNCTION public.pompki_cheer(p_text text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v uuid; n text; t text := btrim(coalesce(p_text, ''));
begin
  select owner_id, name into v, n from pompki_followers where follower_id = auth.uid() limit 1;
  if v is null then raise exception 'not_follower'; end if;
  if char_length(t) not between 1 and 200 then raise exception 'bad_text'; end if;
  if (select count(*) from pompki_notes where user_id = v and kind = 'cheer' and created_at > now() - interval '1 day') >= 20 then raise exception 'too_many'; end if;
  insert into pompki_notes (user_id, kind, title, body, go) values (v, 'cheer', '💌 ' || n || ' pisze', t, 'dzis');
end $$;

CREATE FUNCTION public.pompki_chg() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$ begin new.changed_at := clock_timestamp(); return new; end $$;

CREATE FUNCTION public.pompki_chsay(p_user uuid, p_day date, p_slot text, p_title text, p_body text, p_go text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  insert into pompki_reminder_log (user_id, day, slot) values (p_user, p_day, p_slot) on conflict do nothing; if not found then return 0; end if;
  insert into pompki_notes (user_id, kind, title, body, go) values (p_user, case p_go when 'panel' then 'nudge' else 'chal' end, p_title, p_body, p_go); return 1;
end $$;

CREATE FUNCTION public.pompki_chwatch(p_now timestamp with time zone DEFAULT now()) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare t timestamp := p_now at time zone 'Europe/Warsaw'; d date := t::date; am boolean := t::time >= '09:00' and t::time < '10:00'; pm boolean := t::time >= '21:00' and t::time < '22:00'; x record; f record; k record; le int; q int; wk int; ws int; c int := 0; ok boolean; ti text; bo text; sl text; ld date;
begin
  for x in select p.*, r.opened_at, r.owner_id is not null has from pompki_profile p left join pompki_reward r on r.owner_id = p.user_id where p.ch_start is not null
    and (am or pm or exists (select 1 from pompki_followers fo where fo.owner_id = p.user_id and t >= d + fo.remind_at and t < d + fo.remind_at + interval '60 minutes')) loop
    select * into k from pompki_ch(x.user_id, d); le := k.spare - k.miss; ok := exists (select 1 from pompki_sets where owner_id = x.user_id and not deleted and day = d);
    if am and x.opened_at is null then
      if d = k.first then c := c + pompki_chsay(x.user_id, d, 'chstart', '🎁 Wyzwanie startuje dzisiaj', 'Dzień 1 z ' || k.tot || '. Ćwiczysz ' || pompki_dow(x.ch_dow) || ', wystarczy jedna seria.', 'wyzwanie');
      elsif d < k.first then null;
      elsif le < 0 then -- przerwane: mówimy raz na podejście
        c := c + pompki_chsay(x.user_id, x.ch_start, 'lost', '🎁 Wyzwanie przerwane', 'Zrobione dni: ' || k.done || '. Prezent dalej czeka. Możesz zacząć od nowa choćby dzisiaj.', 'wyzwanie');
        for f in select * from pompki_followers where owner_id = x.user_id loop c := c + pompki_chsay(f.follower_id, x.ch_start, 'fanlost', '🎁 Wyzwanie przerwane', x.name || ' miał za dużo dni przerwy. Napisz mu coś albo wyznacz nowy start.', 'panel'); end loop;
      elsif d > k.last then -- po końcu, prezent wciąż zamknięty
        c := c + pompki_chsay(x.user_id, x.ch_start, 'chend', '🎉 Wyzwanie ukończone!', 'Zrobione dni: ' || k.done || ' z ' || k.tot || '. ' || case when x.has then 'Prezent czeka na otwarcie.' else 'Teraz czas na nagrodę.' end, 'wyzwanie');
        for f in select * from pompki_followers where owner_id = x.user_id loop c := c + pompki_chsay(f.follower_id, x.ch_start, 'chend', '🎉 ' || x.name || ' ukończył wyzwanie!', 'Zrobione dni: ' || k.done || ' z ' || k.tot || '. ' || case when x.has then 'Prezent czeka, aż go otworzy. Pogratuluj mu.' else 'Wpisz nagrodę, żeby mógł ją otworzyć.' end, 'panel'); end loop;
      else
        if (x.ch_dow >> (extract(isodow from d - 1)::int - 1)) & 1 = 1 and not exists (select 1 from pompki_sets where owner_id = x.user_id and not deleted and day = d - 1) then
          bo := case when le > 0 then 'Wyzwanie trwa. Dni ratunkowych w zapasie: ' || le || '.' else 'Wyzwanie trwa, ale zapasu już nie ma. Od teraz każdy dzień jest ważny.' end;
          c := c + pompki_chsay(x.user_id, d, 'miss', '🩹 Wczoraj był dzień przerwy', bo, 'wyzwanie');
          for f in select * from pompki_followers where owner_id = x.user_id loop c := c + pompki_chsay(f.follower_id, d, 'miss', '🩹 ' || x.name || ' miał wczoraj przerwę', bo, 'panel'); end loop;
        end if;
        if (d - x.ch_start) % 7 = 0 then -- pełny tydzień za nami
          select count(*) into q from generate_series((d - 7)::timestamp, (d - 1)::timestamp, interval '1 day') g where (x.ch_dow >> (extract(isodow from g)::int - 1)) & 1 = 1;
          select count(distinct day) filter (where (x.ch_dow >> (extract(isodow from day)::int - 1)) & 1 = 1), coalesce(sum(reps), 0) into wk, ws from pompki_sets where owner_id = x.user_id and not deleted and day between d - 7 and d - 1;
          bo := 'Dni z pompkami: ' || wk || ' z ' || q || ', pompek razem: ' || ws || '. Do końca zostało dni ćwiczeń: ' || k.tot - k.nr + k.now_on::int || '.';
          c := c + pompki_chsay(x.user_id, d, 'week', '📊 Tydzień ' || (d - x.ch_start) / 7 || ' wyzwania za Tobą', bo, 'wyzwanie');
          for f in select * from pompki_followers where owner_id = x.user_id loop c := c + pompki_chsay(f.follower_id, d, 'week', '📊 ' || x.name || ': tydzień ' || (d - x.ch_start) / 7 || ' wyzwania', bo, 'panel'); end loop;
        end if;
      end if;
    end if;
    if pm and x.opened_at is null and k.now_on and le >= 0 and not ok then -- dzisiaj jeszcze nic
      if le > 0 then c := c + pompki_chsay(x.user_id, d, 'risk', '⏳ Dzień się kończy, a pompek zero', case when le = 1 then 'Bez serii dzisiaj zużyjesz ostatni dzień ratunkowy.' else 'Bez serii dzisiaj zużyjesz dzień ratunkowy, zostanie ich ' || le - 1 || '.' end || ' Wystarczy kilka pompek.', 'dzis');
      else c := c + pompki_chsay(x.user_id, d, 'risk', '🚨 Wyzwanie wisi na włosku', 'Bez serii dzisiaj przepadnie dzień ' || k.nr || ' z ' || k.tot || ' i całe wyzwanie. Kilka pompek je ratuje.', 'dzis'); end if;
      for f in select * from pompki_followers where owner_id = x.user_id and remind_at is not null loop
        if le > 0 then c := c + pompki_chsay(f.follower_id, d, 'risk', '⏳ ' || x.name || ' dziś jeszcze bez pompek', 'Jeśli odpuści, zużyje dzień ratunkowy. Jedno zdanie od Ciebie może pomóc.', 'panel');
        else c := c + pompki_chsay(f.follower_id, d, 'risk', '🚨 Wyzwanie wisi na włosku', x.name || ' nie ma już zapasu. Bez serii dzisiaj wyzwanie przepadnie. Napisz mu coś!', 'panel'); end if;
      end loop;
    end if;
    for f in select * from pompki_followers where owner_id = x.user_id and t >= d + remind_at and t < d + remind_at + interval '60 minutes' loop
      ti := null; ld := d; sl := 'fan';
      if x.opened_at is not null then
        if (x.opened_at at time zone 'Europe/Warsaw')::date < d then ti := '🎁 Czas na nowe wyzwanie?'; bo := x.name || ' odebrał nagrodę. Ustaw mu kolejny cel i nową nagrodę w swoim panelu.'; ld := x.ch_start; sl := 'fannew'; end if;
      elsif not k.now_on or le < 0 then null;
      elsif not ok then
        continue when exists (select 1 from pompki_notes where user_id = x.user_id and kind = 'cheer' and (created_at at time zone 'Europe/Warsaw')::date = d);
        ti := '💌 ' || x.name || (array[' dziś jeszcze bez pompek', ' czeka na słowo od Ciebie', ' ma dziś jeszcze zero'])[1 + k.nr % 3];
        bo := 'Dzień ' || k.nr || ' z ' || k.tot || '. ' || (array['Napisz mu coś miłego, a ruszy po nagrodę.', 'Przypomnij mu, że prezent czeka.', 'Jedno zdanie od Ciebie działa lepiej niż budzik.'])[1 + k.nr % 3];
      elsif k.nr = k.tot - 3 then ti := '🎁 Jeszcze 3 dni do nagrody'; bo := x.name || ' jest już blisko. Dopinguj go na ostatniej prostej.';
      end if;
      if ti is not null then c := c + pompki_chsay(f.follower_id, ld, sl, ti, bo, 'panel'); end if;
    end loop;
  end loop;
  return c;
end $$;

CREATE FUNCTION public.pompki_claim_notes() RETURNS TABLE(id uuid, user_id uuid, kind text, title text, body text, go text, event_id uuid)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  update pompki_notes n set pushed_at = now() where n.pushed_at is null and n.created_at > now() - interval '3 hours' returning n.id, n.user_id, n.kind, n.title, n.body, n.go, n.event_id;
$$;

CREATE FUNCTION public.pompki_claim_reminders() RETURNS TABLE(user_id uuid, slot text, day date, done integer, goal integer, streak integer)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with d as materialized (select * from pompki_due()), i as (insert into pompki_reminder_log (user_id, day, slot) select d.user_id, d.day, d.slot from d on conflict do nothing returning pompki_reminder_log.user_id, pompki_reminder_log.slot)
  select d.* from d join i on i.user_id = d.user_id and i.slot = d.slot
$$;

CREATE FUNCTION public.pompki_copy_remind() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare g int; n text; s int;
begin
  select goal, name into g, n from pompki_profile where user_id = new.user_id;
  select coalesce(sum(reps), 0) into s from pompki_sets where owner_id = new.user_id and not deleted and day = (now() at time zone 'Europe/Warsaw')::date;
  insert into pompki_notes (user_id, kind, title, body, go) select follower_id, 'nudge', '💌 ' || n || ' dostał przypomnienie', case when s = 0 then 'Dziś jeszcze zero z ' || g || '. Dorzuć mu coś od siebie.' else 'Ma ' || s || ' z ' || g || ', do celu brakuje ' || greatest(0, g - s) || '. Dorzuć mu coś od siebie.' end, 'panel'
    from pompki_followers where owner_id = new.user_id and copy_rem;
  return null;
end $$;

CREATE FUNCTION public.pompki_dow(p_dow integer) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
  select case p_dow when 127 then 'codziennie' when 31 then 'od poniedziałku do piątku' when 96 then 'w weekendy' else (select string_agg((array['pn', 'wt', 'śr', 'czw', 'pt', 'sob', 'nd'])[i], ', ' order by i) from generate_series(1, 7) i where (p_dow >> (i - 1)) & 1 = 1) end;
$$;

CREATE FUNCTION public.pompki_drop_push(p_endpoint text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  delete from public.pompki_push where endpoint = p_endpoint and user_id = auth.uid();
$$;

CREATE FUNCTION public.pompki_due(p_now timestamp with time zone DEFAULT now()) RETURNS TABLE(user_id uuid, slot text, day date, done integer, goal integer, streak integer)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with p as (
    select pr.user_id, pr.goal, v.slot, l.ts::date as day,
      (select coalesce(sum(s.reps), 0)::int from pompki_sets s where s.owner_id = pr.user_id and not s.deleted and s.day = l.ts::date) as done
    from pompki_profile pr
    cross join (select p_now at time zone 'Europe/Warsaw' as ts) l
    cross join lateral (values ('start', pr.remind_start), ('goal', pr.remind_goal)) v(slot, at)
    where v.at is not null and l.ts >= l.ts::date + v.at and l.ts < l.ts::date + v.at + interval '60 minutes'
      and not exists (select 1 from pompki_followers f where f.follower_id = pr.user_id)
      and exists (select 1 from pompki_push u where u.user_id = pr.user_id)
  )
  select p.user_id, p.slot, p.day, p.done, p.goal,
    (select count(*)::int from (select d.day, row_number() over (order by d.day desc) n from (select distinct s.day from pompki_sets s where s.owner_id = p.user_id and not s.deleted and s.day < p.day) d) x where x.day = p.day - x.n::int)
  from p
  where case p.slot when 'start' then p.done = 0 else p.done < p.goal end
    and not exists (select 1 from pompki_reminder_log g where g.user_id = p.user_id and g.day = p.day and g.slot = p.slot)
$$;

CREATE FUNCTION public.pompki_event_notes() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare old_ts timestamptz := case when new.created_at < now() - interval '3 hours' then now() end;
begin
  insert into pompki_notes (user_id, kind, title, body, event_id, created_at, pushed_at)
    select follower_id, new.kind, new.title, new.body, new.id, least(new.created_at, now()), old_ts from pompki_followers where owner_id = new.owner_id;
  if new.kind in ('ach', 'chal') then
    insert into pompki_notes (user_id, kind, title, body, go, created_at, pushed_at)
      values (new.owner_id, new.kind, regexp_replace(new.title, '^(\S+) .* zdobywa: ', '\1 Zdobywasz: '), new.body, case new.kind when 'ach' then 'rekordy' else 'wyzwanie' end, least(new.created_at, now()), old_ts);
  end if;
  return null;
end $$;

CREATE FUNCTION public.pompki_fan_copy(p_on boolean) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  update pompki_followers set copy_rem = p_on where follower_id = auth.uid();
$$;

CREATE FUNCTION public.pompki_fan_remind(p_at text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  update pompki_followers set remind_at = p_at::time where follower_id = auth.uid();
$$;

CREATE FUNCTION public.pompki_gift(p_open boolean DEFAULT false) RETURNS TABLE(has boolean, done boolean, opened timestamp with time zone, reward text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare r pompki_reward; d boolean := pompki_ch_done(auth.uid());
begin
  select * into r from pompki_reward where owner_id = auth.uid();
  if p_open and d and r.owner_id is not null and r.opened_at is null then
    update pompki_reward set opened_at = now() where owner_id = r.owner_id returning * into r;
    insert into pompki_notes (user_id, kind, title, body, go) select r.by_id, 'gift', '🎁 ' || p.name || ' otworzył nagrodę!', 'Teraz Twoja kolej: „' || left(r.text, 200) || '”. Potem możesz wyznaczyć nowe wyzwanie.', 'panel' from pompki_profile p where p.user_id = r.owner_id;
  end if;
  return query select r.owner_id is not null, d, r.opened_at, case when r.opened_at is not null then r.text end;
end $$;

CREATE FUNCTION public.pompki_join(p_code text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  select user_id into v from public.pompki_profile where invite_code = p_code;
  if v is null then raise exception 'bad_code'; end if;
  if v = auth.uid() then raise exception 'own_code'; end if;
  insert into public.pompki_followers (owner_id, follower_id) values (v, auth.uid()) on conflict do nothing;
  return v;
end $$;

CREATE FUNCTION public.pompki_join_notes() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare p pompki_profile;
begin
  select * into p from pompki_profile where user_id = new.owner_id;
  insert into pompki_notes (user_id, kind, title, body, go) values (new.owner_id, 'join', '💗 ' || new.name || ' już Ci kibicuje', 'Od teraz dostaje wiadomości o Twoich pompkach i może na nie reagować.', 'dzis');
  if p.ch_start is not null and not exists (select 1 from pompki_reward where owner_id = new.owner_id) then
    insert into pompki_notes (user_id, kind, title, body, go) values (new.follower_id, 'gift', '🎁 Wymyśl nagrodę dla: ' || p.name, 'Podejmuje wyzwanie: ' || p.ch_days || ' dni z pompkami. Wpisz nagrodę, a on do końca zobaczy tylko zamknięty prezent.', 'panel');
  end if;
  return null;
end $$;

CREATE FUNCTION public.pompki_mark(p_ids uuid[], p_read boolean, p_del boolean) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  update pompki_notes set read_at = case when p_read then coalesce(read_at, now()) else read_at end, deleted = deleted or p_del,
    title = case when p_del then '' else title end, body = case when p_del then '' else body end where id = any(p_ids) and user_id = auth.uid();
$$;

CREATE FUNCTION public.pompki_newyear(p_now timestamp with time zone DEFAULT now()) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare t timestamp := p_now at time zone 'Europe/Warsaw'; p record; v_sum int; v_next int; v_days int; v_best int; y int; c int := 0;
begin
  if to_char(t, 'MM-DD') not in ('12-31', '01-01') then return 0; end if;
  for p in select * from pompki_profile pr where not exists (select 1 from pompki_followers f where f.follower_id = pr.user_id) loop
    y := extract(year from t)::int - case when to_char(t, 'MM-DD') = '01-01' then 1 else 0 end;
    select coalesce(sum(r), 0), count(*), coalesce(max(r), 0) into v_sum, v_days, v_best from (select sum(reps)::int r from pompki_sets where owner_id = p.user_id and not deleted and extract(year from day) = y group by day) d;
    if to_char(t, 'MM-DD') = '12-31' and t::time >= '17:00' then
      select min(x) into v_next from unnest(array[2500, 5000, 10000, 20000, pompki_year_goal(p.user_id, t::date)]) x where x > v_sum and x <= pompki_year_goal(p.user_id, t::date);
      continue when v_next is null or v_next - v_sum > 300;
      insert into pompki_reminder_log (user_id, day, slot) values (p.user_id, t::date, 'final') on conflict do nothing; continue when not found;
      insert into pompki_notes (user_id, kind, title, body, go) values (p.user_id, 'final', '🎆 Finał roku: zostało ' || (v_next - v_sum), 'Pompki w ' || y || ' roku: ' || v_sum || '. Do ' || v_next || case when v_next in (2500, 5000, 10000, 20000) then ' i medalu' else ', celu na ten rok,' end || ' brakuje już tylko ' || (v_next - v_sum) || '. O północy licznik się zeruje.', 'dzis'); c := c + 1;
    elsif to_char(t, 'MM-DD') = '01-01' and t::time >= '09:00' and v_sum > 0 then
      insert into pompki_reminder_log (user_id, day, slot) values (p.user_id, t::date, 'year') on conflict do nothing; continue when not found;
      insert into pompki_notes (user_id, kind, title, body, go) values (p.user_id, 'year', '🎆 Twój rok ' || y, 'Pompki: ' || v_sum || ', dni: ' || v_days || ', najlepszy dzień: ' || v_best || '. Zobacz podsumowanie.', 'rok');
      insert into pompki_notes (user_id, kind, title, body, go) select f.follower_id, 'year', '🎆 Rok ' || y || ': ' || p.name, 'Pompki: ' || v_sum || ', dni: ' || v_days || ', najlepszy dzień: ' || v_best || '. Zobacz podsumowanie.', 'rok' from pompki_followers f where f.owner_id = p.user_id; c := c + 1;
    end if;
  end loop;
  return c;
end $$;

CREATE FUNCTION public.pompki_notes_kick() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if current_setting('pompki.kick', true) is distinct from txid_current()::text and exists (select 1 from pompki_notes where pushed_at is null and created_at > now() - interval '3 hours') then
    perform set_config('pompki.kick', txid_current()::text, true);
    perform net.http_post(url := 'https://prmmnqcjyvghphvnmhkh.supabase.co/functions/v1/pompki-push', body := '{"notes":true}'::jsonb, timeout_milliseconds := 15000);
  end if;
  return null;
end $$;

CREATE FUNCTION public.pompki_plan(p_owner uuid, a date, b date) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with x as (select count(*) filter (where extract(isodow from g) < 6) wd, count(*) filter (where extract(isodow from g) > 5) we from generate_series(a::timestamp, b::timestamp, '1 day') g)
  select (wd + we * (select count(distinct day) from pompki_sets where owner_id = p_owner and not deleted and extract(isodow from day) > 5 and day between a - 28 and a - 1) / 8)::int from x;
$$;

CREATE FUNCTION public.pompki_plan_challenge(p_start date, p_days integer, p_text text, p_dow integer DEFAULT NULL::integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v uuid; n text; t text := btrim(coalesce(p_text, '')); p pompki_profile; r pompki_reward; d date := (now() at time zone 'Europe/Warsaw')::date; fresh boolean; dates boolean; w int; c record; what text;
begin
  select owner_id, name into v, n from pompki_followers where follower_id = auth.uid() limit 1;
  if v is null then raise exception 'not_follower'; end if;
  if char_length(t) not between 1 and 300 then raise exception 'bad_text'; end if;
  if p_start is null or p_days is null or p_days not between 3 and 365 or p_start > d + 365 or p_dow not between 1 and 127 then raise exception 'bad_days'; end if;
  select * into p from pompki_profile where user_id = v for update; select * into r from pompki_reward where owner_id = v;
  fresh := r.opened_at is not null; w := coalesce(p_dow, p.ch_dow); dates := p_start is distinct from p.ch_start or p_days <> p.ch_days or w <> p.ch_dow;
  if dates or fresh then
    if not fresh and pompki_ch_done(v) then raise exception 'done'; end if;
    if not fresh and p.ch_start <= d and not pompki_ch_lost(v, d) then
      if p_start <> p.ch_start then raise exception 'running'; end if;
    elsif p_start < d then raise exception 'bad_days'; end if;
    update pompki_profile set ch_start = p_start, ch_days = p_days, ch_dow = w where user_id = v;
    select * into c from pompki_ch(v, d);
    if c.tot < 3 then raise exception 'few_days'; end if; if c.last < d then raise exception 'bad_days'; end if;
    if c.miss > c.spare then raise exception 'would_lose'; end if; -- nowe dni wstecz albo mniejszy zapas nie mogą przerwać trwającego wyzwania
    if c.first = d then insert into pompki_reminder_log (user_id, day, slot) values (v, d, 'chstart') on conflict do nothing; end if;
  end if;
  if fresh then insert into pompki_reward_past (owner_id, text, ch_start, ch_days, opened_at) values (v, r.text, p.ch_start, p.ch_days, r.opened_at); end if;
  insert into pompki_reward (owner_id, by_id, text) values (v, auth.uid(), t) on conflict (owner_id) do update set text = excluded.text, by_id = excluded.by_id, opened_at = case when fresh then null else pompki_reward.opened_at end;
  -- ćwiczący wie o każdej zmianie; treści nagrody nie zdradzamy
  select * into c from pompki_ch(v, d); what := 'Ćwiczysz ' || pompki_dow(w) || ', od ' || to_char(c.first, 'DD.MM') || ' do ' || to_char(c.last, 'DD.MM') || '. Dni ćwiczeń: ' || c.tot || '.';
  if fresh or p.ch_start is null then insert into pompki_notes (user_id, kind, title, body, go) values (v, 'gift', '🎁 ' || n || ' ma dla Ciebie nowe wyzwanie', what || ' Nowa nagroda już czeka w prezencie.', 'wyzwanie');
  elsif r.owner_id is null then insert into pompki_notes (user_id, kind, title, body, go) values (v, 'gift', '🎁 ' || n || ' schowała dla Ciebie nagrodę', what || ' Co jest w środku? Dowiesz się na końcu.', 'wyzwanie');
  elsif dates then insert into pompki_notes (user_id, kind, title, body, go) values (v, 'gift', '🎁 ' || n || ' zmieniła wyzwanie', what || case when t <> r.text then ' Nagroda też jest inna.' else '' end, 'wyzwanie');
  elsif t <> r.text then insert into pompki_notes (user_id, kind, title, body, go) values (v, 'gift', '🎁 ' || n || ' podmieniła nagrodę', 'W prezencie jest teraz coś innego. Dowiesz się na końcu.', 'wyzwanie');
  end if;
end $$;

CREATE FUNCTION public.pompki_pull(p_since timestamp with time zone DEFAULT NULL::timestamp with time zone, p_owner uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare me uuid := auth.uid(); own uuid := coalesce(p_owner, auth.uid()); f timestamptz := coalesce(p_since - interval '10 seconds', '-infinity'); r jsonb; fo pompki_followers;
begin
  if me is null then raise exception 'not_logged_in'; end if;
  if own <> me then select * into fo from pompki_followers where owner_id = own and follower_id = me; if not found then return jsonb_build_object('t', now()); end if; end if;
  r := jsonb_build_object('t', now(), 'np', case when not exists (select 1 from pompki_push where user_id = me) then 1 end, -- brak adresu do powiadomień: telefon odnowi go od razu
    'p', (select jsonb_build_object('name', name, 'goal', goal, 'code', invite_code, 'r1', left(remind_start::text, 5), 'r2', left(remind_goal::text, 5), 'ch', ch_start, 'cd', ch_days, 'dw', nullif(ch_dow, 127), 'up', case when up_y is not null then jsonb_build_object('y', up_y, 'g', up_g) end) from pompki_profile where user_id = own and updated_at > f),
    's', (select jsonb_agg(jsonb_build_array(id, day, reps, coalesce(at, 0), deleted::int)) from pompki_sets where owner_id = own and updated_at > f and (p_since is not null or not deleted)),
    'e', (select jsonb_agg(x) from (select e.id, e.kind, e.title, e.body, e.day, e.created_at as at, (select kind from pompki_reactions where event_id = e.id limit 1) as re from pompki_events e where e.owner_id = own and e.changed_at > f order by e.created_at desc limit 40) x),
    'n', (select jsonb_agg(case when deleted then jsonb_build_object('id', id, 'x', 1) else jsonb_build_object('id', id, 'kind', kind, 'title', title, 'body', nullif(body, ''), 'go', go, 'ev', event_id, 'at', created_at, 'rd', case when read_at is not null then 1 end, 'a', case when arch then 1 end) end)
      from (select *, row_number() over (partition by arch order by created_at desc) i from pompki_notes where user_id = me and changed_at > f and (p_since is not null or not deleted)) y where arch or i <= case when p_since is null then 60 else 200 end),
    'g', (select case when own = me then jsonb_build_object('has', true, 'opened', opened_at, 'reward', case when opened_at is not null then text end) else jsonb_build_object('text', text, 'opened_at', opened_at) end from pompki_reward where owner_id = own and changed_at > f and (own = me or by_id = me)),
    'gh', case when exists (select 1 from pompki_reward_past where owner_id = own and moved_at > f) then (select jsonb_agg(jsonb_build_object('text', text, 'start', ch_start, 'days', ch_days, 'at', opened_at) order by moved_at desc) from pompki_reward_past where owner_id = own) end);
  if own = me then
    r := r || jsonb_build_object('f', (select count(*) from pompki_followers where owner_id = me));
    if p_since is null then r := r || jsonb_build_object('fo', (select owner_id from pompki_followers where follower_id = me limit 1)); end if;
  else r := r || jsonb_build_object('fc', fo.copy_rem, 'fr', left(fo.remind_at::text, 5)); end if;
  return jsonb_strip_nulls(r);
end $$;

CREATE FUNCTION public.pompki_push_gone() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not exists (select 1 from pompki_push where user_id = old.user_id) then
    delete from pompki_reminder_log where user_id = old.user_id and sent_at > now() - interval '2 minutes';
  end if;
  return null;
end $$;

CREATE FUNCTION public.pompki_push_ok(p_endpoint text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from pompki_push where endpoint = p_endpoint and user_id = auth.uid());
$$;

CREATE FUNCTION public.pompki_reaction_note() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare e pompki_events; n text;
begin
  if tg_op = 'UPDATE' and new.kind = old.kind then return null; end if;
  update pompki_events set changed_at = clock_timestamp() where id = new.event_id returning * into e;
  select name into n from pompki_followers where owner_id = e.owner_id and follower_id = new.user_id; n := coalesce(n, 'Kibic');
  update pompki_notes set deleted = true where user_id = e.owner_id and event_id = e.id and kind = 'react' and not deleted and not arch;
  insert into pompki_notes (user_id, kind, title, body, event_id) values (e.owner_id, 'react',
    case new.kind when 'heart' then '❤️ ' || n || ' przesyła serduszko' when 'strong' then '💪 ' || n || ': ale siła!' when 'yum' then '😋 ' || n || ' oblizuje się na ten widok' else '👏 ' || n || ' bije brawo' end,
    'Do: ' || e.title, e.id);
  return null;
end $$;

CREATE FUNCTION public.pompki_save_push(p_sub jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  if coalesce(p_sub->>'endpoint', '') !~ '^https://' or p_sub->'keys'->>'p256dh' is null or p_sub->'keys'->>'auth' is null then raise exception 'bad_sub'; end if;
  insert into public.pompki_push (endpoint, user_id, sub) values (p_sub->>'endpoint', auth.uid(), p_sub)
  on conflict (endpoint) do update set user_id = excluded.user_id, sub = excluded.sub, updated_at = now();
end $$;

CREATE FUNCTION public.pompki_set_challenge(p_start date, p_days integer, p_text text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$ select pompki_plan_challenge(p_start, p_days, p_text, null) $$;

CREATE FUNCTION public.pompki_set_reward(p_text text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v uuid; n text; t text := btrim(coalesce(p_text, '')); r pompki_reward;
begin
  select owner_id, name into v, n from pompki_followers where follower_id = auth.uid() limit 1;
  if v is null then raise exception 'not_follower'; end if;
  if char_length(t) not between 1 and 300 then raise exception 'bad_text'; end if;
  select * into r from pompki_reward where owner_id = v; if r.opened_at is not null then raise exception 'opened'; end if;
  insert into pompki_reward (owner_id, by_id, text) values (v, auth.uid(), t) on conflict (owner_id) do update set text = excluded.text, by_id = excluded.by_id;
  if r.owner_id is null then insert into pompki_notes (user_id, kind, title, body, go) values (v, 'gift', '🎁 ' || n || ' schowała dla Ciebie nagrodę', 'Prezent otworzy się, gdy ukończysz wyzwanie. Co jest w środku? Dowiesz się na końcu.', 'wyzwanie');
  elsif t <> r.text then insert into pompki_notes (user_id, kind, title, body, go) values (v, 'gift', '🎁 ' || n || ' podmieniła nagrodę', 'W prezencie jest teraz coś innego. Dowiesz się na końcu.', 'wyzwanie'); end if;
end $$;

CREATE FUNCTION public.pompki_spare(p_days integer) RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$ select case when p_days < 7 then 0 else greatest(1, p_days / 30) end $$;

CREATE FUNCTION public.pompki_tick() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform pompki_newyear(); perform pompki_chwatch();
  if exists (select 1 from pompki_due()) then
    perform net.http_post(url := 'https://prmmnqcjyvghphvnmhkh.supabase.co/functions/v1/pompki-push', body := '{"remind":true}'::jsonb, timeout_milliseconds := 15000);
  end if;
end $$;

CREATE FUNCTION public.pompki_touch() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin new.updated_at := now(); return new; end $$;

CREATE FUNCTION public.pompki_unread(p_ids uuid[]) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  update pompki_notes set read_at = null where id = any(p_ids) and user_id = auth.uid() and not deleted;
$$;

CREATE FUNCTION public.pompki_year_goal(p_owner uuid, p_day date) RETURNS integer
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare a date := date_trunc('year', p_day)::date; z date := (a + interval '1 year - 1 day')::date; f date; p record; g int; v_done int; v_cap int; v_next int;
begin
  select goal, case when up_y = extract(year from p_day) then up_g else 0 end up into p from pompki_profile where user_id = p_owner;
  if not found then return null; end if;
  if a < '2027-01-01' then return greatest(2500, p.up); end if;
  select greatest(5000, coalesce(sum(reps), 0)::int / 2500 * 2500) into g from pompki_sets where owner_id = p_owner and not deleted and day >= (a - interval '1 year')::date and day < a;
  for m in 1..extract(month from p_day)::int loop
    f := (a + make_interval(months => m - 1))::date;
    select coalesce(sum(reps), 0)::int into v_done from pompki_sets where owner_id = p_owner and not deleted and day >= a and day < f;
    v_cap := greatest(100, (v_done + p.goal * pompki_plan(p_owner, f, z)) / 100 * 100); v_next := (g / 2500 + 1) * 2500;
    if m between 2 and 11 and v_next <= v_cap and v_done::bigint * (z - a + 1) >= v_next::bigint * (f - a) then g := v_next; end if;
    g := least(g, v_cap);
  end loop;
  return greatest(g, p.up);
end $$;

CREATE TABLE public.pompki_events (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    day date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    pushed_at timestamp with time zone,
    changed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pompki_events_body_check CHECK ((char_length(body) <= 400)),
    CONSTRAINT pompki_events_kind_check CHECK ((char_length(kind) <= 20)),
    CONSTRAINT pompki_events_title_check CHECK ((char_length(title) <= 140))
);

CREATE TABLE public.pompki_followers (
    owner_id uuid NOT NULL,
    follower_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    name text DEFAULT 'Julia'::text NOT NULL,
    remind_at time without time zone DEFAULT '18:00:00'::time without time zone,
    copy_rem boolean DEFAULT true NOT NULL,
    CONSTRAINT pompki_followers_check CHECK ((owner_id <> follower_id))
);

CREATE TABLE public.pompki_notes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    go text DEFAULT 'notif'::text NOT NULL,
    event_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    read_at timestamp with time zone,
    deleted boolean DEFAULT false NOT NULL,
    pushed_at timestamp with time zone,
    changed_at timestamp with time zone DEFAULT now() NOT NULL,
    arch boolean DEFAULT false NOT NULL
);

CREATE TABLE public.pompki_profile (
    user_id uuid NOT NULL,
    name text NOT NULL,
    goal integer DEFAULT 60 NOT NULL,
    invite_code text DEFAULT replace((gen_random_uuid())::text, '-'::text, ''::text) NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    remind_start time without time zone DEFAULT '14:00:00'::time without time zone,
    remind_goal time without time zone DEFAULT '20:00:00'::time without time zone,
    ch_start date,
    up_y integer,
    up_g integer,
    ch_days integer DEFAULT 30 NOT NULL,
    ch_dow smallint DEFAULT 127 NOT NULL,
    CONSTRAINT pompki_profile_ch_days_check CHECK (((ch_days >= 3) AND (ch_days <= 365))),
    CONSTRAINT pompki_profile_ch_dow_check CHECK (((ch_dow >= 1) AND (ch_dow <= 127))),
    CONSTRAINT pompki_profile_goal_check CHECK (((goal >= 1) AND (goal <= 2000))),
    CONSTRAINT pompki_profile_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 40))),
    CONSTRAINT pompki_profile_up_g_check CHECK (((up_g >= 1) AND (up_g <= 1000000)))
);

CREATE TABLE public.pompki_push (
    endpoint text NOT NULL,
    user_id uuid NOT NULL,
    sub jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.pompki_reactions (
    event_id uuid NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pompki_reactions_kind_check CHECK ((kind = ANY (ARRAY['heart'::text, 'strong'::text, 'yum'::text, 'clap'::text])))
);

CREATE TABLE public.pompki_reminder_log (
    user_id uuid NOT NULL,
    day date NOT NULL,
    slot text NOT NULL,
    sent_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.pompki_reward (
    owner_id uuid NOT NULL,
    by_id uuid NOT NULL,
    text text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    opened_at timestamp with time zone,
    changed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pompki_reward_text_check CHECK (((char_length(text) >= 1) AND (char_length(text) <= 300)))
);

CREATE TABLE public.pompki_reward_past (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id uuid NOT NULL,
    text text NOT NULL,
    ch_start date,
    ch_days integer NOT NULL,
    opened_at timestamp with time zone NOT NULL,
    moved_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.pompki_sets (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    day date NOT NULL,
    reps integer NOT NULL,
    at bigint,
    deleted boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pompki_sets_reps_check CHECK (((reps >= 1) AND (reps <= 5000)))
);

ALTER TABLE ONLY public.pompki_events
    ADD CONSTRAINT pompki_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.pompki_followers
    ADD CONSTRAINT pompki_followers_pkey PRIMARY KEY (owner_id, follower_id);

ALTER TABLE ONLY public.pompki_notes
    ADD CONSTRAINT pompki_notes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.pompki_profile
    ADD CONSTRAINT pompki_profile_invite_code_key UNIQUE (invite_code);

ALTER TABLE ONLY public.pompki_profile
    ADD CONSTRAINT pompki_profile_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY public.pompki_push
    ADD CONSTRAINT pompki_push_pkey PRIMARY KEY (endpoint);

ALTER TABLE ONLY public.pompki_reactions
    ADD CONSTRAINT pompki_reactions_pkey PRIMARY KEY (event_id, user_id);

ALTER TABLE ONLY public.pompki_reminder_log
    ADD CONSTRAINT pompki_reminder_log_pkey PRIMARY KEY (user_id, day, slot);

ALTER TABLE ONLY public.pompki_reward_past
    ADD CONSTRAINT pompki_reward_past_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.pompki_reward
    ADD CONSTRAINT pompki_reward_pkey PRIMARY KEY (owner_id);

ALTER TABLE ONLY public.pompki_sets
    ADD CONSTRAINT pompki_sets_pkey PRIMARY KEY (id);

CREATE INDEX pompki_events_chg ON public.pompki_events USING btree (owner_id, changed_at);

CREATE INDEX pompki_events_list ON public.pompki_events USING btree (owner_id, created_at DESC);

CREATE INDEX pompki_notes_chg ON public.pompki_notes USING btree (user_id, changed_at);

CREATE INDEX pompki_notes_list ON public.pompki_notes USING btree (user_id, created_at DESC);

CREATE INDEX pompki_notes_wait ON public.pompki_notes USING btree (created_at) WHERE (pushed_at IS NULL);

CREATE INDEX pompki_reward_past_owner ON public.pompki_reward_past USING btree (owner_id, moved_at);

CREATE INDEX pompki_sets_sync ON public.pompki_sets USING btree (owner_id, updated_at);

CREATE TRIGGER pompki_copy_remind AFTER INSERT ON public.pompki_notes FOR EACH ROW WHEN ((new.kind = 'remind'::text)) EXECUTE FUNCTION public.pompki_copy_remind();

CREATE TRIGGER pompki_event_notes AFTER INSERT ON public.pompki_events FOR EACH ROW EXECUTE FUNCTION public.pompki_event_notes();

CREATE TRIGGER pompki_join_notes AFTER INSERT ON public.pompki_followers FOR EACH ROW EXECUTE FUNCTION public.pompki_join_notes();

CREATE TRIGGER pompki_notes_chg BEFORE UPDATE OF read_at, deleted, arch ON public.pompki_notes FOR EACH ROW EXECUTE FUNCTION public.pompki_chg();

CREATE TRIGGER pompki_notes_kick AFTER INSERT ON public.pompki_notes FOR EACH STATEMENT EXECUTE FUNCTION public.pompki_notes_kick();

CREATE TRIGGER pompki_profile_touch BEFORE INSERT OR UPDATE ON public.pompki_profile FOR EACH ROW EXECUTE FUNCTION public.pompki_touch();

CREATE TRIGGER pompki_push_gone AFTER DELETE ON public.pompki_push FOR EACH ROW EXECUTE FUNCTION public.pompki_push_gone();

CREATE TRIGGER pompki_reaction_note AFTER INSERT OR UPDATE ON public.pompki_reactions FOR EACH ROW EXECUTE FUNCTION public.pompki_reaction_note();

CREATE TRIGGER pompki_reward_chg BEFORE UPDATE ON public.pompki_reward FOR EACH ROW EXECUTE FUNCTION public.pompki_chg();

CREATE TRIGGER pompki_sets_touch BEFORE INSERT OR UPDATE ON public.pompki_sets FOR EACH ROW EXECUTE FUNCTION public.pompki_touch();

ALTER TABLE ONLY public.pompki_events
    ADD CONSTRAINT pompki_events_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pompki_followers
    ADD CONSTRAINT pompki_followers_follower_id_fkey FOREIGN KEY (follower_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pompki_followers
    ADD CONSTRAINT pompki_followers_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pompki_notes
    ADD CONSTRAINT pompki_notes_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.pompki_events(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pompki_notes
    ADD CONSTRAINT pompki_notes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pompki_profile
    ADD CONSTRAINT pompki_profile_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pompki_push
    ADD CONSTRAINT pompki_push_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pompki_reactions
    ADD CONSTRAINT pompki_reactions_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.pompki_events(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pompki_reactions
    ADD CONSTRAINT pompki_reactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pompki_reminder_log
    ADD CONSTRAINT pompki_reminder_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pompki_reward
    ADD CONSTRAINT pompki_reward_by_id_fkey FOREIGN KEY (by_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pompki_reward
    ADD CONSTRAINT pompki_reward_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pompki_reward_past
    ADD CONSTRAINT pompki_reward_past_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.pompki_sets
    ADD CONSTRAINT pompki_sets_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE POLICY p_del ON public.pompki_followers FOR DELETE TO authenticated USING (((( SELECT auth.uid() AS uid) = owner_id) OR (( SELECT auth.uid() AS uid) = follower_id)));

CREATE POLICY p_ins ON public.pompki_events FOR INSERT TO authenticated WITH CHECK ((owner_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY p_ins ON public.pompki_profile FOR INSERT TO authenticated WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY p_ins ON public.pompki_reactions FOR INSERT TO authenticated WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM public.pompki_events e
  WHERE (e.id = pompki_reactions.event_id)))));

CREATE POLICY p_ins ON public.pompki_sets FOR INSERT TO authenticated WITH CHECK ((owner_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY p_read ON public.pompki_events FOR SELECT TO authenticated USING (((owner_id = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM public.pompki_followers f
  WHERE ((f.owner_id = pompki_events.owner_id) AND (f.follower_id = ( SELECT auth.uid() AS uid)))))));

CREATE POLICY p_read ON public.pompki_followers FOR SELECT TO authenticated USING (((( SELECT auth.uid() AS uid) = owner_id) OR (( SELECT auth.uid() AS uid) = follower_id)));

CREATE POLICY p_read ON public.pompki_notes FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY p_read ON public.pompki_profile FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM public.pompki_followers f
  WHERE ((f.owner_id = pompki_profile.user_id) AND (f.follower_id = ( SELECT auth.uid() AS uid)))))));

CREATE POLICY p_read ON public.pompki_reactions FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.pompki_events e
  WHERE (e.id = pompki_reactions.event_id))));

CREATE POLICY p_read ON public.pompki_reward FOR SELECT TO authenticated USING ((by_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY p_read ON public.pompki_sets FOR SELECT TO authenticated USING (((owner_id = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM public.pompki_followers f
  WHERE ((f.owner_id = pompki_sets.owner_id) AND (f.follower_id = ( SELECT auth.uid() AS uid)))))));

CREATE POLICY p_upd ON public.pompki_profile FOR UPDATE TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY p_upd ON public.pompki_reactions FOR UPDATE TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM public.pompki_events e
  WHERE (e.id = pompki_reactions.event_id)))));

CREATE POLICY p_upd ON public.pompki_sets FOR UPDATE TO authenticated USING ((owner_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((owner_id = ( SELECT auth.uid() AS uid)));

ALTER TABLE public.pompki_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pompki_followers ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pompki_notes ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pompki_profile ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pompki_push ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pompki_reactions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pompki_reminder_log ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pompki_reward ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pompki_reward_past ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pompki_sets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.pompki_events, public.pompki_followers, public.pompki_notes, public.pompki_profile, public.pompki_push, public.pompki_reactions, public.pompki_reminder_log, public.pompki_reward, public.pompki_reward_past, public.pompki_sets FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.pompki_arch(p_ids uuid[], p_on boolean) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_arch(p_ids uuid[], p_on boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_ch(p_owner uuid, p_day date) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_ch_done(p_owner uuid) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_ch_lost(p_owner uuid, p_day date) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_ch_restart() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_ch_restart() TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_cheer(p_text text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_cheer(p_text text) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_chg() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_chsay(p_user uuid, p_day date, p_slot text, p_title text, p_body text, p_go text) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_chwatch(p_now timestamp with time zone) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_claim_notes() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_claim_notes() TO service_role;

REVOKE ALL ON FUNCTION public.pompki_claim_reminders() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_claim_reminders() TO service_role;

REVOKE ALL ON FUNCTION public.pompki_copy_remind() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_dow(p_dow integer) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_drop_push(p_endpoint text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_drop_push(p_endpoint text) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_due(p_now timestamp with time zone) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_event_notes() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_fan_copy(p_on boolean) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_fan_copy(p_on boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_fan_remind(p_at text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_fan_remind(p_at text) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_gift(p_open boolean) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_gift(p_open boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_join(p_code text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_join(p_code text) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_join_notes() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_mark(p_ids uuid[], p_read boolean, p_del boolean) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_mark(p_ids uuid[], p_read boolean, p_del boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_newyear(p_now timestamp with time zone) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_notes_kick() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_plan(p_owner uuid, a date, b date) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_plan_challenge(p_start date, p_days integer, p_text text, p_dow integer) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_plan_challenge(p_start date, p_days integer, p_text text, p_dow integer) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_pull(p_since timestamp with time zone, p_owner uuid) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_pull(p_since timestamp with time zone, p_owner uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_push_gone() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_push_ok(p_endpoint text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_push_ok(p_endpoint text) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_reaction_note() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_save_push(p_sub jsonb) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_save_push(p_sub jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_set_challenge(p_start date, p_days integer, p_text text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_set_challenge(p_start date, p_days integer, p_text text) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_set_reward(p_text text) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_set_reward(p_text text) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_spare(p_days integer) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_tick() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.pompki_unread(p_ids uuid[]) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION public.pompki_unread(p_ids uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.pompki_year_goal(p_owner uuid, p_day date) FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.pompki_events TO authenticated;
GRANT ALL ON TABLE public.pompki_events TO service_role;

GRANT INSERT(id) ON TABLE public.pompki_events TO authenticated;

GRANT INSERT(owner_id) ON TABLE public.pompki_events TO authenticated;

GRANT INSERT(kind) ON TABLE public.pompki_events TO authenticated;

GRANT INSERT(title) ON TABLE public.pompki_events TO authenticated;

GRANT INSERT(body) ON TABLE public.pompki_events TO authenticated;

GRANT INSERT(day) ON TABLE public.pompki_events TO authenticated;

GRANT INSERT(created_at) ON TABLE public.pompki_events TO authenticated;

GRANT SELECT,DELETE ON TABLE public.pompki_followers TO authenticated;
GRANT ALL ON TABLE public.pompki_followers TO service_role;

GRANT SELECT ON TABLE public.pompki_notes TO authenticated;
GRANT ALL ON TABLE public.pompki_notes TO service_role;

GRANT SELECT ON TABLE public.pompki_profile TO authenticated;
GRANT ALL ON TABLE public.pompki_profile TO service_role;

GRANT INSERT(user_id),UPDATE(user_id) ON TABLE public.pompki_profile TO authenticated;

GRANT INSERT(name),UPDATE(name) ON TABLE public.pompki_profile TO authenticated;

GRANT INSERT(goal),UPDATE(goal) ON TABLE public.pompki_profile TO authenticated;

GRANT INSERT(remind_start),UPDATE(remind_start) ON TABLE public.pompki_profile TO authenticated;

GRANT INSERT(remind_goal),UPDATE(remind_goal) ON TABLE public.pompki_profile TO authenticated;

GRANT INSERT(ch_start),UPDATE(ch_start) ON TABLE public.pompki_profile TO authenticated;

GRANT INSERT(up_y),UPDATE(up_y) ON TABLE public.pompki_profile TO authenticated;

GRANT INSERT(up_g),UPDATE(up_g) ON TABLE public.pompki_profile TO authenticated;

GRANT ALL ON TABLE public.pompki_push TO service_role;

GRANT SELECT ON TABLE public.pompki_reactions TO authenticated;
GRANT ALL ON TABLE public.pompki_reactions TO service_role;

GRANT INSERT(event_id),UPDATE(event_id) ON TABLE public.pompki_reactions TO authenticated;

GRANT INSERT(user_id),UPDATE(user_id) ON TABLE public.pompki_reactions TO authenticated;

GRANT INSERT(kind),UPDATE(kind) ON TABLE public.pompki_reactions TO authenticated;

GRANT SELECT ON TABLE public.pompki_reward TO authenticated;

GRANT SELECT ON TABLE public.pompki_sets TO authenticated;
GRANT ALL ON TABLE public.pompki_sets TO service_role;

GRANT INSERT(id),UPDATE(id) ON TABLE public.pompki_sets TO authenticated;

GRANT INSERT(owner_id),UPDATE(owner_id) ON TABLE public.pompki_sets TO authenticated;

GRANT INSERT(day),UPDATE(day) ON TABLE public.pompki_sets TO authenticated;

GRANT INSERT(reps),UPDATE(reps) ON TABLE public.pompki_sets TO authenticated;

GRANT INSERT(at),UPDATE(at) ON TABLE public.pompki_sets TO authenticated;

GRANT INSERT(deleted),UPDATE(deleted) ON TABLE public.pompki_sets TO authenticated;

SELECT cron.schedule('pompki-tick', '*/10 * * * *', 'select public.pompki_tick()');

-- Panel kibica: kolejne wyzwania (dni, data, nagroda), słowa zachęty i przypomnienia. Cele z dni roboczych.
alter table public.pompki_profile add column ch_days int not null default 30 check (ch_days between 3 and 365);
alter table public.pompki_followers add column remind_at time default '18:00';
create table public.pompki_reward_past (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id) on delete cascade,
  text text not null, ch_start date, ch_days int not null, opened_at timestamptz not null, moved_at timestamptz not null default now()
);
create index pompki_reward_past_owner on public.pompki_reward_past (owner_id, moved_at);
alter table public.pompki_reward_past enable row level security;
revoke all on public.pompki_reward_past from anon, authenticated;

-- dni ratunkowe: poniżej 7 dni żaden, potem jeden na każde pełne 30 (co najmniej 1)
create function public.pompki_spare(p_days int) returns int language sql immutable set search_path = public as $$ select case when p_days < 7 then 0 else greatest(1, p_days / 30) end $$;
create or replace function public.pompki_ch_done(p_owner uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select count(distinct s.day) >= p.ch_days - pompki_spare(p.ch_days) and (bool_or(s.day = p.ch_start + p.ch_days - 1) or (now() at time zone 'Europe/Warsaw')::date > p.ch_start + p.ch_days - 1)
    from pompki_profile p join pompki_sets s on s.owner_id = p.user_id and not s.deleted and s.day between p.ch_start and p.ch_start + p.ch_days - 1
    where p.user_id = p_owner group by p.ch_start, p.ch_days), false);
$$;
create function public.pompki_ch_lost(p_owner uuid, p_day date) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select greatest(0, least(p_day, p.ch_start + p.ch_days) - p.ch_start) - (select count(distinct s.day) from pompki_sets s where s.owner_id = p_owner and not s.deleted and s.day >= p.ch_start and s.day < least(p_day, p.ch_start + p.ch_days)) > pompki_spare(p.ch_days)
    from pompki_profile p where p.user_id = p_owner), false);
$$;
create function public.pompki_set_challenge(p_start date, p_days int, p_text text) returns void language plpgsql security definer set search_path = public as $$
declare v uuid; n text; t text := btrim(coalesce(p_text, '')); p pompki_profile; r pompki_reward; d date := (now() at time zone 'Europe/Warsaw')::date; fresh boolean; e text;
begin
  select owner_id, name into v, n from pompki_followers where follower_id = auth.uid() limit 1;
  if v is null then raise exception 'not_follower'; end if;
  if char_length(t) not between 1 and 300 then raise exception 'bad_text'; end if;
  if p_start is null or p_days is null or p_days not between 3 and 365 or p_start > d + 365 then raise exception 'bad_days'; end if;
  select * into p from pompki_profile where user_id = v for update; select * into r from pompki_reward where owner_id = v;
  fresh := r.opened_at is not null; e := to_char(p_start + p_days - 1, 'DD.MM');
  if p_start is distinct from p.ch_start or p_days <> p.ch_days or fresh then
    if not fresh and pompki_ch_done(v) then raise exception 'done'; end if;
    if not fresh and p.ch_start <= d and not pompki_ch_lost(v, d) then
      if p_start <> p.ch_start then raise exception 'running'; end if;
    elsif p_start < d then raise exception 'bad_days'; end if;
    if p_start + p_days - 1 < d then raise exception 'bad_days'; end if;
    update pompki_profile set ch_start = p_start, ch_days = p_days where user_id = v;
    if p_start = d then insert into pompki_reminder_log (user_id, day, slot) values (v, d, 'chstart') on conflict do nothing; end if;
  end if;
  if fresh then
    insert into pompki_reward_past (owner_id, text, ch_start, ch_days, opened_at) values (v, r.text, p.ch_start, p.ch_days, r.opened_at);
    delete from pompki_reward where owner_id = v;
  end if;
  insert into pompki_reward (owner_id, by_id, text) values (v, auth.uid(), t) on conflict (owner_id) do update set text = excluded.text, by_id = excluded.by_id;
  if fresh or p.ch_start is null then
    insert into pompki_notes (user_id, kind, title, body, go) values (v, 'gift', '🎁 ' || n || ' ma dla Ciebie nowe wyzwanie', 'Dni z pompkami: ' || p_days || ', od ' || to_char(p_start, 'DD.MM') || ' do ' || e || '. Nowa nagroda już czeka w prezencie.', 'wyzwanie');
  elsif r.owner_id is null then
    insert into pompki_notes (user_id, kind, title, body, go) values (v, 'gift', '🎁 ' || n || ' schowała dla Ciebie nagrodę', 'Wyzwanie: ' || p_days || ' dni, do ' || e || '. Co jest w środku? Dowiesz się na końcu.', 'wyzwanie');
  elsif p_start is distinct from p.ch_start or p_days <> p.ch_days then
    insert into pompki_notes (user_id, kind, title, body, go) values (v, 'gift', '🎁 ' || n || ' zmieniła wyzwanie', 'Teraz: ' || p_days || ' dni, od ' || to_char(p_start, 'DD.MM') || ' do ' || e || '.', 'wyzwanie');
  end if;
end $$;
-- ćwiczący zaczyna od nowa po przerwanym wyzwaniu
create function public.pompki_ch_restart() returns void language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Europe/Warsaw')::date;
begin
  if not pompki_ch_lost(auth.uid(), d) then raise exception 'running'; end if;
  update pompki_profile set ch_start = d where user_id = auth.uid();
  insert into pompki_reminder_log (user_id, day, slot) values (auth.uid(), d, 'chstart') on conflict do nothing;
  insert into pompki_notes (user_id, kind, title, body, go) select f.follower_id, 'gift', '🎁 ' || p.name || ' zaczyna wyzwanie od nowa', 'Dzień 1 z ' || p.ch_days || '. Trzymaj kciuki.', 'wyzwanie' from pompki_followers f join pompki_profile p on p.user_id = f.owner_id where f.owner_id = auth.uid();
end $$;
create function public.pompki_cheer(p_text text) returns void language plpgsql security definer set search_path = public as $$
declare v uuid; n text; t text := btrim(coalesce(p_text, ''));
begin
  select owner_id, name into v, n from pompki_followers where follower_id = auth.uid() limit 1;
  if v is null then raise exception 'not_follower'; end if;
  if char_length(t) not between 1 and 200 then raise exception 'bad_text'; end if;
  if (select count(*) from pompki_notes where user_id = v and kind = 'cheer' and created_at > now() - interval '1 day') >= 20 then raise exception 'too_many'; end if;
  insert into pompki_notes (user_id, kind, title, body, go) values (v, 'cheer', '💌 ' || n || ' pisze', t, 'dzis');
end $$;
create function public.pompki_fan_remind(p_at text) returns void language sql security definer set search_path = public as $$
  update pompki_followers set remind_at = p_at::time where follower_id = auth.uid();
$$;
-- 9:00 start wyzwania; o godzinie kibica: „jeszcze nie ćwiczył”, „3 dni do nagrody”, przerwane albo czas na nowe
create function public.pompki_chtick(p_now timestamptz default now()) returns int language plpgsql security definer set search_path = public as $$
declare t timestamp := p_now at time zone 'Europe/Warsaw'; d date := t::date; x record; nr int; c int := 0; ti text; bo text; sl text; ld date;
begin
  if t::time >= '09:00' and t::time < '10:00' then
    for x in select * from pompki_profile where ch_start = d loop
      insert into pompki_reminder_log (user_id, day, slot) values (x.user_id, d, 'chstart') on conflict do nothing; continue when not found;
      insert into pompki_notes (user_id, kind, title, body, go) values (x.user_id, 'chal', '🎁 Wyzwanie startuje dzisiaj', 'Dzień 1 z ' || x.ch_days || '. Wystarczy jedna seria dziennie.', 'wyzwanie'); c := c + 1;
    end loop;
  end if;
  for x in select f.follower_id, p.user_id, p.name, p.ch_start, p.ch_days, r.opened_at from pompki_followers f join pompki_profile p on p.user_id = f.owner_id left join pompki_reward r on r.owner_id = p.user_id
    where f.remind_at is not null and t >= d + f.remind_at and t < d + f.remind_at + interval '60 minutes' and p.ch_start is not null loop
    nr := d - x.ch_start + 1; ti := null; ld := d; sl := 'fan';
    if x.opened_at is not null then
      if (x.opened_at at time zone 'Europe/Warsaw')::date < d then ti := '🎁 Czas na nowe wyzwanie?'; bo := x.name || ' odebrał nagrodę. Ustaw mu kolejny cel i nową nagrodę w swoim panelu.'; ld := x.ch_start; sl := 'fannew'; end if;
    elsif nr < 1 or pompki_ch_done(x.user_id) then null;
    elsif pompki_ch_lost(x.user_id, d) then ti := '🎁 Wyzwanie przerwane'; bo := 'Kilka słów od Ciebie albo nowy start i ' || x.name || ' spróbuje jeszcze raz.'; ld := x.ch_start; sl := 'fanlost';
    elsif nr > x.ch_days then null;
    elsif not exists (select 1 from pompki_sets where owner_id = x.user_id and not deleted and day = d) and not exists (select 1 from pompki_notes where user_id = x.user_id and kind = 'cheer' and (created_at at time zone 'Europe/Warsaw')::date = d) then
      ti := '💌 ' || x.name || (array[' dziś jeszcze bez pompek', ' czeka na słowo od Ciebie', ' ma dziś jeszcze zero'])[1 + nr % 3];
      bo := 'Dzień ' || nr || ' z ' || x.ch_days || '. ' || (array['Napisz mu coś miłego, a ruszy po nagrodę.', 'Przypomnij mu, że prezent czeka.', 'Jedno zdanie od Ciebie działa lepiej niż budzik.'])[1 + nr % 3];
    elsif nr = x.ch_days - 3 then ti := '🎁 Jeszcze 3 dni do nagrody'; bo := x.name || ' jest już blisko. Dopinguj go na ostatniej prostej.';
    end if;
    continue when ti is null;
    insert into pompki_reminder_log (user_id, day, slot) values (x.follower_id, ld, sl) on conflict do nothing; continue when not found;
    insert into pompki_notes (user_id, kind, title, body, go) values (x.follower_id, 'nudge', ti, bo, 'panel'); c := c + 1;
  end loop;
  return c;
end $$;
create or replace function public.pompki_tick() returns void language plpgsql security definer set search_path = public as $$
begin
  perform pompki_newyear(); perform pompki_chtick();
  if exists (select 1 from pompki_due()) then
    perform net.http_post(url := 'https://prmmnqcjyvghphvnmhkh.supabase.co/functions/v1/pompki-push', body := '{"remind":true}'::jsonb, timeout_milliseconds := 15000);
  end if;
end $$;

-- cel roku: to, co zrobione w pełnych miesiącach, plus cel dnia razy dni do końca roku (robocze i część weekendów, jeśli były ćwiczone w ostatnich 4 tygodniach); w grudniu nie rośnie. Kopia Core.yearGoal.
create function public.pompki_plan(p_owner uuid, a date, b date) returns int language sql stable security definer set search_path = public as $$
  with x as (select count(*) filter (where extract(isodow from g) < 6) wd, count(*) filter (where extract(isodow from g) > 5) we from generate_series(a::timestamp, b::timestamp, '1 day') g)
  select (wd + we * (select count(distinct day) from pompki_sets where owner_id = p_owner and not deleted and extract(isodow from day) > 5 and day between a - 28 and a - 1) / 8)::int from x;
$$;
create or replace function public.pompki_year_goal(p_owner uuid, p_day date) returns int language sql stable security definer set search_path = public as $$
  with p as (select goal, case when up_y = extract(year from p_day) then up_g else 0 end up from pompki_profile where user_id = p_owner),
  y as (select date_trunc('year', p_day)::date a, date_trunc('month', p_day)::date m),
  k as (select m from y union select (m - interval '1 month')::date from y where extract(month from m) = 12),
  g as (select greatest(100, (coalesce((select sum(reps) from pompki_sets where owner_id = p_owner and not deleted and day >= y.a and day < k.m), 0) + p.goal * pompki_plan(p_owner, k.m, (y.a + interval '1 year - 1 day')::date)) / 100 * 100) v from k, y, p)
  select greatest(p.up, case when p_day < '2027-01-01' then 2500 else (select min(v) from g) end)::int from p;
$$;
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.pompki_pull(timestamptz, uuid)'::regprocedure);
  n := replace(replace(d, $q$'ch', ch_start,$q$, $q$'ch', ch_start, 'cd', ch_days,$q$), 'return jsonb_strip_nulls(r);', $q$if exists (select 1 from pompki_reward_past where owner_id = own and moved_at > f) then
    r := r || jsonb_build_object('gh', (select jsonb_agg(jsonb_build_object('text', text, 'start', ch_start, 'days', ch_days, 'at', opened_at) order by moved_at desc) from pompki_reward_past where owner_id = own)); end if;
  if own <> me then r := r || jsonb_build_object('fr', (select left(remind_at::text, 5) from pompki_followers where owner_id = own and follower_id = me)); end if;
  return jsonb_strip_nulls(r);$q$);
  if n not like '%''cd''%' or n not like '%''gh''%' then raise exception 'pull'; end if; execute n;
  d := pg_get_functiondef('public.pompki_newyear(timestamptz)'::regprocedure);
  n := regexp_replace(regexp_replace(d, $q$\n\s*, \(p\.user_id, 'chal'[^\n]*'wyzwanie'\);$q$, ';'), $q$\n\s*if p\.ch_start is distinct from[^\n]*end if;$q$, '');
  if n like '%''chal''%' then raise exception 'newyear'; end if; execute n;
  d := pg_get_functiondef('public.pompki_gift(boolean)'::regprocedure);
  n := replace(replace(d, $q$'Ma za sobą 30 dni wyzwania. Teraz$q$, $q$'Dni wyzwania: ' || p.ch_days || '. Teraz$q$), $q$|| '”.', 'wyzwanie'$q$, $q$|| '”. Potem możesz wyznaczyć nowe wyzwanie.', 'panel'$q$);
  if n like '%30 dni%' or n not like '%nowe wyzwanie%' then raise exception 'gift'; end if; execute n;
  d := pg_get_functiondef('public.pompki_join_notes()'::regprocedure);
  n := replace(d, $q$wyzwanie: 30 dni z pompkami. Wpisz$q$, $q$wyzwanie: ' || p.ch_days || ' dni z pompkami. Wpisz$q$);
  if n = d then raise exception 'join'; end if; execute n;
  d := pg_get_functiondef('public.pompki_set_reward(text)'::regprocedure);
  n := replace(d, 'Prezent otworzy się po 30 dniach wyzwania.', 'Prezent otworzy się, gdy ukończysz wyzwanie.');
  if n = d then raise exception 'reward'; end if; execute n;
end $do$;
revoke all on function public.pompki_spare(int), public.pompki_ch_lost(uuid, date), public.pompki_set_challenge(date, int, text), public.pompki_ch_restart(), public.pompki_cheer(text), public.pompki_fan_remind(text), public.pompki_chtick(timestamptz), public.pompki_plan(uuid, date, date) from public, anon, authenticated;
grant execute on function public.pompki_set_challenge(date, int, text), public.pompki_ch_restart(), public.pompki_cheer(text), public.pompki_fan_remind(text) to authenticated;
update public.pompki_profile set goal = goal; -- odświeża profil, żeby telefony od razu dostały ch_days i włączyły panel

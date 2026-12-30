-- Oszczędne pobieranie: jedno zapytanie „co nowego od…” zamiast ośmiu. Bez zmian odpowiedź ma kilkadziesiąt bajtów.
alter table public.pompki_events add column changed_at timestamptz not null default now();
alter table public.pompki_notes add column changed_at timestamptz not null default now();
alter table public.pompki_reward add column changed_at timestamptz not null default now();
create index pompki_events_chg on public.pompki_events (owner_id, changed_at);
create index pompki_notes_chg on public.pompki_notes (user_id, changed_at);
create function public.pompki_chg() returns trigger language plpgsql set search_path = public as $$ begin new.changed_at := clock_timestamp(); return new; end $$;
create trigger pompki_notes_chg before update of read_at, deleted on public.pompki_notes for each row execute function public.pompki_chg();
create trigger pompki_reward_chg before update on public.pompki_reward for each row execute function public.pompki_chg();

create function public.pompki_pull(p_since timestamptz default null, p_owner uuid default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); own uuid := coalesce(p_owner, auth.uid()); f timestamptz := coalesce(p_since - interval '10 seconds', '-infinity'); r jsonb;
begin
  if me is null then raise exception 'not_logged_in'; end if;
  if own <> me and not exists (select 1 from pompki_followers where owner_id = own and follower_id = me) then return jsonb_build_object('t', now()); end if;
  r := jsonb_build_object('t', now(),
    'p', (select jsonb_build_object('name', name, 'goal', goal, 'code', invite_code, 'r1', left(remind_start::text, 5), 'r2', left(remind_goal::text, 5), 'ch', ch_start) from pompki_profile where user_id = own and updated_at > f),
    's', (select jsonb_agg(jsonb_build_array(id, day, reps, coalesce(at, 0), deleted::int)) from pompki_sets where owner_id = own and updated_at > f),
    'e', (select jsonb_agg(x) from (select e.id, e.kind, e.title, e.body, e.day, e.created_at as at, (select kind from pompki_reactions where event_id = e.id limit 1) as re from pompki_events e where e.owner_id = own and e.changed_at > f order by e.created_at desc limit 40) x),
    'n', (select jsonb_agg(case when deleted then jsonb_build_object('id', id, 'x', 1) else jsonb_build_object('id', id, 'kind', kind, 'title', title, 'body', body, 'go', go, 'ev', event_id, 'at', created_at, 'rd', case when read_at is not null then 1 end) end)
      from (select * from pompki_notes where user_id = me and changed_at > f and (p_since is not null or not deleted) order by created_at desc limit 200) y),
    'g', (select case when own = me then jsonb_build_object('has', true, 'opened', opened_at, 'reward', case when opened_at is not null then text end) else jsonb_build_object('text', text, 'opened_at', opened_at) end from pompki_reward where owner_id = own and changed_at > f and (own = me or by_id = me)));
  if own = me then
    r := r || jsonb_build_object('f', (select count(*) from pompki_followers where owner_id = me));
    if p_since is null then r := r || jsonb_build_object('fo', (select owner_id from pompki_followers where follower_id = me limit 1)); end if;
  end if;
  return jsonb_strip_nulls(r);
end $$;

-- reakcja odświeża wiadomość, do której należy; stara notka o reakcji znika przez „deleted”, żeby drugi telefon też o tym wiedział
create or replace function public.pompki_reaction_note() returns trigger language plpgsql security definer set search_path = public as $$
declare e pompki_events; n text;
begin
  if tg_op = 'UPDATE' and new.kind = old.kind then return null; end if;
  update pompki_events set changed_at = clock_timestamp() where id = new.event_id returning * into e;
  select name into n from pompki_followers where owner_id = e.owner_id and follower_id = new.user_id; n := coalesce(n, 'Kibic');
  update pompki_notes set deleted = true where user_id = e.owner_id and event_id = e.id and kind = 'react' and not deleted;
  insert into pompki_notes (user_id, kind, title, body, event_id) values (e.owner_id, 'react',
    case new.kind when 'heart' then '❤️ ' || n || ' przesyła serduszko' when 'strong' then '💪 ' || n || ': ale siła!' when 'yum' then '😋 ' || n || ' oblizuje się na ten widok' else '👏 ' || n || ' bije brawo' end,
    'Do: ' || e.title, e.id);
  return null;
end $$;

-- Cel roku z tempa (kopia Core.yearGoal): suma pełnych miesięcy + ich średnia razy miesiące do końca, w górę do 500, nie mniej niż 2500 i niż wynik z zeszłego roku. Rok 2026: 2500.
create function public.pompki_year_goal(p_owner uuid, p_day date) returns int language sql stable security definer set search_path = public as $$
  with a as (select extract(year from p_day)::int y, least(11, extract(month from p_day)::int - 1) cm),
  m as (select extract(month from day)::int mo, sum(reps) s from pompki_sets, a where owner_id = p_owner and not deleted and extract(year from day) = a.y and extract(month from day) <= a.cm group by 1),
  t as (select coalesce(sum(s), 0) s, min(mo) f from m),
  b as (select greatest(2500, ceil(coalesce(sum(reps), 0) / 500.0) * 500) v from pompki_sets, a where owner_id = p_owner and not deleted and extract(year from day) = a.y - 1)
  select case when a.y < 2027 then 2500 when t.f is null then b.v else greatest(b.v, ceil(round(t.s + t.s * (12 - a.cm)::numeric / (a.cm - t.f + 1), 6) / 500) * 500) end::int from a, t, b;
$$;
create or replace function public.pompki_newyear(p_now timestamptz default now()) returns int language plpgsql security definer set search_path = public as $$
declare t timestamp := p_now at time zone 'Europe/Warsaw'; p record; v_sum int; v_next int; v_days int; v_best int; y int; c int := 0;
begin
  if to_char(t, 'MM-DD') not in ('12-31', '01-01') then return 0; end if;
  for p in select * from pompki_profile pr where not exists (select 1 from pompki_followers f where f.follower_id = pr.user_id) loop
    y := extract(year from t)::int - case when to_char(t, 'MM-DD') = '01-01' then 1 else 0 end;
    select coalesce(sum(r), 0), count(*), coalesce(max(r), 0) into v_sum, v_days, v_best from (select sum(reps)::int r from pompki_sets where owner_id = p.user_id and not deleted and extract(year from day) = y group by day) d;
    if to_char(t, 'MM-DD') = '12-31' and t::time >= '17:00' then
      select min(x) into v_next from unnest(array[2500, 5000, 10000, 20000, pompki_year_goal(p.user_id, t::date)]) x where x > v_sum;
      continue when v_next is null or v_next - v_sum > 300;
      insert into pompki_reminder_log (user_id, day, slot) values (p.user_id, t::date, 'final') on conflict do nothing; continue when not found;
      insert into pompki_notes (user_id, kind, title, body, go) values (p.user_id, 'final', '🎆 Finał roku: zostało ' || (v_next - v_sum), 'Pompki w ' || y || ' roku: ' || v_sum || '. Do ' || v_next || case when v_next in (2500, 5000, 10000, 20000) then ' i medalu' else ', celu na ten rok,' end || ' brakuje już tylko ' || (v_next - v_sum) || '. O północy licznik się zeruje.', 'dzis'); c := c + 1;
    elsif to_char(t, 'MM-DD') = '01-01' and t::time >= '09:00' and v_sum > 0 then
      insert into pompki_reminder_log (user_id, day, slot) values (p.user_id, t::date, 'year') on conflict do nothing; continue when not found;
      insert into pompki_notes (user_id, kind, title, body, go) values (p.user_id, 'year', '🎆 Twój rok ' || y, 'Pompki: ' || v_sum || ', dni: ' || v_days || ', najlepszy dzień: ' || v_best || '. Zobacz podsumowanie.', 'rok')
        , (p.user_id, 'chal', '🎁 Wyzwanie startuje dzisiaj', 'Dzień 1 z 30. Wystarczy jedna seria dziennie.', 'wyzwanie');
      insert into pompki_notes (user_id, kind, title, body, go) select f.follower_id, 'year', '🎆 Rok ' || y || ': ' || p.name, 'Pompki: ' || v_sum || ', dni: ' || v_days || ', najlepszy dzień: ' || v_best || '. Zobacz podsumowanie.', 'rok' from pompki_followers f where f.owner_id = p.user_id; c := c + 1;
      if p.ch_start is distinct from t::date then delete from pompki_notes where user_id = p.user_id and kind = 'chal' and created_at = now(); end if;
    end if;
  end loop;
  return c;
end $$;

revoke all on function public.pompki_chg(), public.pompki_pull(timestamptz, uuid), public.pompki_year_goal(uuid, date) from public, anon, authenticated;
grant execute on function public.pompki_pull(timestamptz, uuid) to authenticated;

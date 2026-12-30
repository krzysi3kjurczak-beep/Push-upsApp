-- Centrum powiadomień, wyzwanie 30 dni z nagrodą i przełom roku. Jedna droga dla wszystkich powiadomień:
-- wiersz w pompki_notes → wyzwalacz budzi funkcję pompki-push → ta zabiera niewysłane i wysyła na telefony odbiorcy.
create table public.pompki_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null, title text not null, body text not null default '', go text not null default 'notif',
  event_id uuid references public.pompki_events(id) on delete cascade,
  created_at timestamptz not null default now(), read_at timestamptz, deleted boolean not null default false, pushed_at timestamptz
);
create index pompki_notes_list on public.pompki_notes (user_id, created_at desc);
create index pompki_notes_wait on public.pompki_notes (created_at) where pushed_at is null;
alter table public.pompki_notes enable row level security;
revoke all on public.pompki_notes from anon, authenticated;
grant select on public.pompki_notes to authenticated;
grant all on public.pompki_notes to service_role;
create policy p_read on public.pompki_notes for select to authenticated using (user_id = (select auth.uid()));

alter table public.pompki_followers add column name text not null default 'Julia';
alter table public.pompki_profile add column ch_start date;
grant insert (ch_start), update (ch_start) on public.pompki_profile to authenticated;

-- nagroda: czyta ją tylko osoba, która ją wpisała; ćwiczący wyłącznie przez pompki_gift, po ukończeniu wyzwania
create table public.pompki_reward (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  by_id uuid not null references auth.users(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 300),
  created_at timestamptz not null default now(), opened_at timestamptz
);
alter table public.pompki_reward enable row level security;
revoke all on public.pompki_reward from anon, authenticated;
grant select on public.pompki_reward to authenticated;
create policy p_read on public.pompki_reward for select to authenticated using (by_id = (select auth.uid()));

create function public.pompki_mark(p_ids uuid[], p_read boolean, p_del boolean) returns void language sql security definer set search_path = public as $$
  update pompki_notes set read_at = case when p_read then coalesce(read_at, now()) else read_at end, deleted = deleted or p_del where id = any(p_ids) and user_id = auth.uid();
$$;

-- wyzwanie: 30 dni od ch_start, jeden dzień ratunkowy; koniec po pompkach 30. dnia albo gdy ten dzień minął
create function public.pompki_ch_done(p_owner uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select count(distinct s.day) >= 29 and (bool_or(s.day = p.ch_start + 29) or (now() at time zone 'Europe/Warsaw')::date > p.ch_start + 29)
    from pompki_profile p join pompki_sets s on s.owner_id = p.user_id and not s.deleted and s.day between p.ch_start and p.ch_start + 29
    where p.user_id = p_owner group by p.ch_start), false);
$$;
create function public.pompki_set_reward(p_text text) returns void language plpgsql security definer set search_path = public as $$
declare v uuid; n text; t text := btrim(coalesce(p_text, ''));
begin
  select owner_id, name into v, n from pompki_followers where follower_id = auth.uid() limit 1;
  if v is null then raise exception 'not_follower'; end if;
  if char_length(t) not between 1 and 300 then raise exception 'bad_text'; end if;
  if exists (select 1 from pompki_reward where owner_id = v and opened_at is not null) then raise exception 'opened'; end if;
  if exists (select 1 from pompki_reward where owner_id = v) then update pompki_reward set text = t, by_id = auth.uid() where owner_id = v;
  else
    insert into pompki_reward (owner_id, by_id, text) values (v, auth.uid(), t);
    insert into pompki_notes (user_id, kind, title, body, go) values (v, 'gift', '🎁 ' || n || ' schowała dla Ciebie nagrodę', 'Prezent otworzy się po 30 dniach wyzwania. Co jest w środku? Dowiesz się na końcu.', 'wyzwanie');
  end if;
end $$;
create function public.pompki_gift(p_open boolean default false) returns table (has boolean, done boolean, opened timestamptz, reward text) language plpgsql security definer set search_path = public as $$
declare r pompki_reward; d boolean := pompki_ch_done(auth.uid());
begin
  select * into r from pompki_reward where owner_id = auth.uid();
  if p_open and d and r.owner_id is not null and r.opened_at is null then
    update pompki_reward set opened_at = now() where owner_id = r.owner_id returning * into r;
    insert into pompki_notes (user_id, kind, title, body, go) select r.by_id, 'gift', '🎁 ' || p.name || ' otworzył nagrodę!', 'Ma za sobą 30 dni wyzwania. Teraz Twoja kolej: „' || left(r.text, 200) || '”.', 'wyzwanie' from pompki_profile p where p.user_id = r.owner_id;
  end if;
  return query select r.owner_id is not null, d, r.opened_at, case when r.opened_at is not null then r.text end;
end $$;

-- wiadomości z pompek → do kibiców; osiągnięcia i wyzwanie także do ćwiczącego. Starsze niż 3 h trafiają tylko na listę.
create function public.pompki_event_notes() returns trigger language plpgsql security definer set search_path = public as $$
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
create trigger pompki_event_notes after insert on public.pompki_events for each row execute function public.pompki_event_notes();

create function public.pompki_reaction_note() returns trigger language plpgsql security definer set search_path = public as $$
declare e pompki_events; n text;
begin
  if tg_op = 'UPDATE' and new.kind = old.kind then return null; end if;
  select * into e from pompki_events where id = new.event_id;
  select name into n from pompki_followers where owner_id = e.owner_id and follower_id = new.user_id; n := coalesce(n, 'Kibic');
  delete from pompki_notes where user_id = e.owner_id and event_id = e.id and kind = 'react';
  insert into pompki_notes (user_id, kind, title, body, event_id) values (e.owner_id, 'react',
    case new.kind when 'heart' then '❤️ ' || n || ' przesyła serduszko' when 'strong' then '💪 ' || n || ': ale siła!' when 'yum' then '😋 ' || n || ' oblizuje się na ten widok' else '👏 ' || n || ' bije brawo' end,
    'Do: ' || e.title, e.id);
  return null;
end $$;
create trigger pompki_reaction_note after insert or update on public.pompki_reactions for each row execute function public.pompki_reaction_note();

create function public.pompki_join_notes() returns trigger language plpgsql security definer set search_path = public as $$
declare p pompki_profile;
begin
  select * into p from pompki_profile where user_id = new.owner_id;
  insert into pompki_notes (user_id, kind, title, body, go) values (new.owner_id, 'join', '💗 ' || new.name || ' już Ci kibicuje', 'Od teraz dostaje wiadomości o Twoich pompkach i może na nie reagować.', 'dzis');
  if p.ch_start is not null and not exists (select 1 from pompki_reward where owner_id = new.owner_id) then
    insert into pompki_notes (user_id, kind, title, body, go) values (new.follower_id, 'gift', '🎁 Wymyśl nagrodę dla: ' || p.name, 'Podejmuje wyzwanie: 30 dni z pompkami. Wpisz nagrodę, a on do końca zobaczy tylko zamknięty prezent.', 'wyzwanie');
  end if;
  return null;
end $$;
create trigger pompki_join_notes after insert on public.pompki_followers for each row execute function public.pompki_join_notes();

create function public.pompki_notes_kick() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from pompki_notes where pushed_at is null and created_at > now() - interval '3 hours') then
    perform net.http_post(url := 'https://prmmnqcjyvghphvnmhkh.supabase.co/functions/v1/pompki-push', body := '{"notes":true}'::jsonb, timeout_milliseconds := 15000);
  end if;
  return null;
end $$;
create trigger pompki_notes_kick after insert on public.pompki_notes for each statement execute function public.pompki_notes_kick();
create function public.pompki_claim_notes() returns table (id uuid, user_id uuid, kind text, title text, body text, go text, event_id uuid) language sql volatile security definer set search_path = public as $$
  update pompki_notes n set pushed_at = now() where n.pushed_at is null and n.created_at > now() - interval '3 hours' returning n.id, n.user_id, n.kind, n.title, n.body, n.go, n.event_id;
$$;

-- przełom roku: 31 grudnia o 17:00, gdy do progu rocznego zostało najwyżej 300; 1 stycznia o 9:00 podsumowanie dla obojga
create function public.pompki_newyear(p_now timestamptz default now()) returns int language plpgsql security definer set search_path = public as $$
declare t timestamp := p_now at time zone 'Europe/Warsaw'; p record; v_sum int; v_next int; v_days int; v_best int; y int; c int := 0;
begin
  if to_char(t, 'MM-DD') not in ('12-31', '01-01') then return 0; end if;
  for p in select * from pompki_profile pr where not exists (select 1 from pompki_followers f where f.follower_id = pr.user_id) loop
    y := extract(year from t)::int - case when to_char(t, 'MM-DD') = '01-01' then 1 else 0 end;
    select coalesce(sum(r), 0), count(*), coalesce(max(r), 0) into v_sum, v_days, v_best from (select sum(reps)::int r from pompki_sets where owner_id = p.user_id and not deleted and extract(year from day) = y group by day) d;
    if to_char(t, 'MM-DD') = '12-31' and t::time >= '17:00' then
      select min(x) into v_next from unnest(array[2500, 5000, 10000, 20000]) x where x > v_sum;
      continue when v_next is null or v_next - v_sum > 300;
      insert into pompki_reminder_log (user_id, day, slot) values (p.user_id, t::date, 'final') on conflict do nothing; continue when not found;
      insert into pompki_notes (user_id, kind, title, body, go) values (p.user_id, 'final', '🎆 Finał roku: zostało ' || (v_next - v_sum), 'Pompki w ' || y || ' roku: ' || v_sum || '. Do ' || v_next || ' i medalu brakuje już tylko ' || (v_next - v_sum) || '. O północy licznik się zeruje.', 'dzis'); c := c + 1;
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
create or replace function public.pompki_tick() returns void language plpgsql security definer set search_path = public as $$
begin
  perform pompki_newyear();
  if exists (select 1 from pompki_due()) then
    perform net.http_post(url := 'https://prmmnqcjyvghphvnmhkh.supabase.co/functions/v1/pompki-push', body := '{"remind":true}'::jsonb, timeout_milliseconds := 15000);
  end if;
end $$;

revoke all on function public.pompki_mark(uuid[], boolean, boolean), public.pompki_ch_done(uuid), public.pompki_set_reward(text), public.pompki_gift(boolean), public.pompki_event_notes(), public.pompki_reaction_note(), public.pompki_join_notes(), public.pompki_notes_kick(), public.pompki_claim_notes(), public.pompki_newyear(timestamptz) from public, anon, authenticated;
grant execute on function public.pompki_mark(uuid[], boolean, boolean), public.pompki_set_reward(text), public.pompki_gift(boolean) to authenticated;
grant execute on function public.pompki_claim_notes() to service_role;
update public.pompki_profile p set ch_start = '2027-01-01' where not exists (select 1 from public.pompki_followers f where f.follower_id = p.user_id);

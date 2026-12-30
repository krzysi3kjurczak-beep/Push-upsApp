-- Pompki: tabele w TYM SAMYM projekcie Supabase co badminton. Wszystko ma przedrostek pompki_, tabel badmintona nie dotyka.
-- Można uruchomić wiele razy. Dostęp: właściciel pompek + osoby, które dołączyły jego linkiem. Inne konta z badmintona nic nie widzą.
create table if not exists public.pompki_profile (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  goal int not null default 60 check (goal between 1 and 2000),
  invite_code text not null unique default replace(gen_random_uuid()::text, '-', ''),
  updated_at timestamptz not null default now()
);
create table if not exists public.pompki_followers (
  owner_id uuid not null references auth.users(id) on delete cascade,
  follower_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, follower_id), check (owner_id <> follower_id)
);
create table if not exists public.pompki_sets (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  reps int not null check (reps between 1 and 5000),
  at bigint,                              -- godzina serii (ms); puste = wpis z arkusza
  deleted boolean not null default false, -- kasowanie zostawia ślad, żeby dotarło na inne telefony
  updated_at timestamptz not null default now()
);
create index if not exists pompki_sets_sync on public.pompki_sets (owner_id, updated_at);
create table if not exists public.pompki_events (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (char_length(kind) <= 20),
  title text not null check (char_length(title) <= 140),
  body text not null default '' check (char_length(body) <= 400),
  day date not null,
  created_at timestamptz not null default now(),
  pushed_at timestamptz
);
create index if not exists pompki_events_list on public.pompki_events (owner_id, created_at desc);
create table if not exists public.pompki_reactions (
  event_id uuid not null references public.pompki_events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('heart','clap','fire','strong')),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create table if not exists public.pompki_push (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  sub jsonb not null,
  updated_at timestamptz not null default now()
);

create or replace function public.pompki_touch() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists pompki_sets_touch on public.pompki_sets;
create trigger pompki_sets_touch before insert or update on public.pompki_sets for each row execute function public.pompki_touch();
drop trigger if exists pompki_profile_touch on public.pompki_profile;
create trigger pompki_profile_touch before insert or update on public.pompki_profile for each row execute function public.pompki_touch();

alter table public.pompki_profile enable row level security;
alter table public.pompki_followers enable row level security;
alter table public.pompki_sets enable row level security;
alter table public.pompki_events enable row level security;
alter table public.pompki_reactions enable row level security;
alter table public.pompki_push enable row level security;

revoke all on public.pompki_profile, public.pompki_followers, public.pompki_sets, public.pompki_events, public.pompki_reactions, public.pompki_push from anon, authenticated;
grant select on public.pompki_profile to authenticated;
grant insert (user_id, name, goal), update (user_id, name, goal) on public.pompki_profile to authenticated;
grant select, delete on public.pompki_followers to authenticated;
grant select on public.pompki_sets to authenticated;
grant insert (id, owner_id, day, reps, at, deleted), update (id, owner_id, day, reps, at, deleted) on public.pompki_sets to authenticated;
grant select on public.pompki_events to authenticated;
grant insert (id, owner_id, kind, title, body, day, created_at) on public.pompki_events to authenticated;
grant select on public.pompki_reactions to authenticated;
grant insert (event_id, user_id, kind), update (event_id, user_id, kind) on public.pompki_reactions to authenticated;
grant all on public.pompki_profile, public.pompki_followers, public.pompki_sets, public.pompki_events, public.pompki_reactions, public.pompki_push to service_role;

drop policy if exists p_read on public.pompki_followers;
create policy p_read on public.pompki_followers for select to authenticated using ((select auth.uid()) in (owner_id, follower_id));
drop policy if exists p_del on public.pompki_followers;
create policy p_del on public.pompki_followers for delete to authenticated using ((select auth.uid()) in (owner_id, follower_id));

drop policy if exists p_read on public.pompki_profile;
create policy p_read on public.pompki_profile for select to authenticated using (user_id = (select auth.uid())
  or exists (select 1 from public.pompki_followers f where f.owner_id = user_id and f.follower_id = (select auth.uid())));
drop policy if exists p_ins on public.pompki_profile;
create policy p_ins on public.pompki_profile for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists p_upd on public.pompki_profile;
create policy p_upd on public.pompki_profile for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists p_read on public.pompki_sets;
create policy p_read on public.pompki_sets for select to authenticated using (owner_id = (select auth.uid())
  or exists (select 1 from public.pompki_followers f where f.owner_id = pompki_sets.owner_id and f.follower_id = (select auth.uid())));
drop policy if exists p_ins on public.pompki_sets;
create policy p_ins on public.pompki_sets for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists p_upd on public.pompki_sets;
create policy p_upd on public.pompki_sets for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists p_read on public.pompki_events;
create policy p_read on public.pompki_events for select to authenticated using (owner_id = (select auth.uid())
  or exists (select 1 from public.pompki_followers f where f.owner_id = pompki_events.owner_id and f.follower_id = (select auth.uid())));
drop policy if exists p_ins on public.pompki_events;
create policy p_ins on public.pompki_events for insert to authenticated with check (owner_id = (select auth.uid()));

-- „exists” przechodzi przez reguły pompki_events, więc reagować można tylko na wiadomość, którą się widzi
drop policy if exists p_read on public.pompki_reactions;
create policy p_read on public.pompki_reactions for select to authenticated using (exists (select 1 from public.pompki_events e where e.id = event_id));
drop policy if exists p_ins on public.pompki_reactions;
create policy p_ins on public.pompki_reactions for insert to authenticated with check (user_id = (select auth.uid()) and exists (select 1 from public.pompki_events e where e.id = event_id));
drop policy if exists p_upd on public.pompki_reactions;
create policy p_upd on public.pompki_reactions for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.pompki_events e where e.id = event_id));

-- dołączenie linkiem od właściciela
create or replace function public.pompki_join(p_code text) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  select user_id into v from public.pompki_profile where invite_code = p_code;
  if v is null then raise exception 'bad_code'; end if;
  if v = auth.uid() then raise exception 'own_code'; end if;
  insert into public.pompki_followers (owner_id, follower_id) values (v, auth.uid()) on conflict do nothing;
  return v;
end $$;
-- telefon do powiadomień; ten sam telefon może zmienić konto
create or replace function public.pompki_save_push(p_sub jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  if coalesce(p_sub->>'endpoint', '') !~ '^https://' or p_sub->'keys'->>'p256dh' is null or p_sub->'keys'->>'auth' is null then raise exception 'bad_sub'; end if;
  insert into public.pompki_push (endpoint, user_id, sub) values (p_sub->>'endpoint', auth.uid(), p_sub)
  on conflict (endpoint) do update set user_id = excluded.user_id, sub = excluded.sub, updated_at = now();
end $$;
create or replace function public.pompki_drop_push(p_endpoint text) returns void language sql security definer set search_path = public as $$
  delete from public.pompki_push where endpoint = p_endpoint and user_id = auth.uid();
$$;
revoke all on function public.pompki_join(text), public.pompki_save_push(jsonb), public.pompki_drop_push(text) from public, anon;
grant execute on function public.pompki_join(text), public.pompki_save_push(jsonb), public.pompki_drop_push(text) to authenticated;

-- Archiwum powiadomień: tylko znacznik przy wierszu, który i tak jest w bazie. Nie kopiuje treści i nic nie pobiera ponad zwykłe „co nowego”.
alter table public.pompki_notes add column arch boolean not null default false;
create or replace trigger pompki_notes_chg before update of read_at, deleted, arch on public.pompki_notes for each row execute function public.pompki_chg();
create function public.pompki_arch(p_ids uuid[], p_on boolean) returns void language sql security definer set search_path = public as $$
  update pompki_notes set arch = p_on, read_at = coalesce(read_at, now()) where id = any(p_ids) and user_id = auth.uid();
$$;
revoke all on function public.pompki_arch(uuid[], boolean) from public, anon, authenticated;
grant execute on function public.pompki_arch(uuid[], boolean) to authenticated;
create or replace function public.pompki_pull(p_since timestamptz default null, p_owner uuid default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); own uuid := coalesce(p_owner, auth.uid()); f timestamptz := coalesce(p_since - interval '10 seconds', '-infinity'); r jsonb;
begin
  if me is null then raise exception 'not_logged_in'; end if;
  if own <> me and not exists (select 1 from pompki_followers where owner_id = own and follower_id = me) then return jsonb_build_object('t', now()); end if;
  r := jsonb_build_object('t', now(),
    'p', (select jsonb_build_object('name', name, 'goal', goal, 'code', invite_code, 'r1', left(remind_start::text, 5), 'r2', left(remind_goal::text, 5), 'ch', ch_start) from pompki_profile where user_id = own and updated_at > f),
    's', (select jsonb_agg(jsonb_build_array(id, day, reps, coalesce(at, 0), deleted::int)) from pompki_sets where owner_id = own and updated_at > f),
    'e', (select jsonb_agg(x) from (select e.id, e.kind, e.title, e.body, e.day, e.created_at as at, (select kind from pompki_reactions where event_id = e.id limit 1) as re from pompki_events e where e.owner_id = own and e.changed_at > f order by e.created_at desc limit 40) x),
    'n', (select jsonb_agg(case when deleted then jsonb_build_object('id', id, 'x', 1) else jsonb_build_object('id', id, 'kind', kind, 'title', title, 'body', body, 'go', go, 'ev', event_id, 'at', created_at, 'rd', case when read_at is not null then 1 end, 'a', case when arch then 1 end) end)
      from (select * from pompki_notes where user_id = me and changed_at > f and (p_since is not null or not deleted) order by arch desc, created_at desc limit 500) y),
    'g', (select case when own = me then jsonb_build_object('has', true, 'opened', opened_at, 'reward', case when opened_at is not null then text end) else jsonb_build_object('text', text, 'opened_at', opened_at) end from pompki_reward where owner_id = own and changed_at > f and (own = me or by_id = me)));
  if own = me then
    r := r || jsonb_build_object('f', (select count(*) from pompki_followers where owner_id = me));
    if p_since is null then r := r || jsonb_build_object('fo', (select owner_id from pompki_followers where follower_id = me limit 1)); end if;
  end if;
  return jsonb_strip_nulls(r);
end $$;

create or replace function public.pompki_reaction_note() returns trigger language plpgsql security definer set search_path = public as $$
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

-- „Oznacz jako nieprzeczytane”
create function public.pompki_unread(p_ids uuid[]) returns void language sql security definer set search_path = public as $$
  update pompki_notes set read_at = null where id = any(p_ids) and user_id = auth.uid() and not deleted;
$$;
revoke all on function public.pompki_unread(uuid[]) from public, anon, authenticated;
grant execute on function public.pompki_unread(uuid[]) to authenticated;

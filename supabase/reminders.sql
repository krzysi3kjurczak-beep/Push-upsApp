-- Przypomnienia dla ćwiczącego: „start” (nic jeszcze dzisiaj) i „goal” (cel niezrobiony). Godziny z ustawień, czas polski, null = wyłączone.
alter table public.pompki_profile add column remind_start time default '14:00', add column remind_goal time default '20:00';
grant insert (remind_start, remind_goal), update (remind_start, remind_goal) on public.pompki_profile to authenticated;
create table public.pompki_reminder_log (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null, slot text not null, sent_at timestamptz not null default now(),
  primary key (user_id, day, slot)
);
alter table public.pompki_reminder_log enable row level security;
revoke all on public.pompki_reminder_log from anon, authenticated;

-- kto powinien teraz dostać przypomnienie; okno 60 minut, kibice pominięci
create function public.pompki_due(p_now timestamptz default now()) returns table (user_id uuid, slot text, day date, done int, goal int, streak int)
language sql stable security definer set search_path = public as $$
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
-- zajmuje przypomnienia, żeby żadne nie wyszło dwa razy; wołać może tylko funkcja pompki-push
create function public.pompki_claim_reminders() returns table (user_id uuid, slot text, day date, done int, goal int, streak int)
language sql volatile security definer set search_path = public as $$
  with d as materialized (select * from pompki_due()), i as (insert into pompki_reminder_log (user_id, day, slot) select d.user_id, d.day, d.slot from d on conflict do nothing returning pompki_reminder_log.user_id, pompki_reminder_log.slot)
  select d.* from d join i on i.user_id = d.user_id and i.slot = d.slot
$$;
-- co 5 minut tanie sprawdzenie w bazie; sieć rusza dopiero, gdy jest komu przypomnieć
create function public.pompki_tick() returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from pompki_due()) then
    perform net.http_post(url := 'https://prmmnqcjyvghphvnmhkh.supabase.co/functions/v1/pompki-push', body := '{"remind":true}'::jsonb, timeout_milliseconds := 15000);
  end if;
end $$;
revoke all on function public.pompki_due(timestamptz), public.pompki_claim_reminders(), public.pompki_tick() from public, anon, authenticated;
grant execute on function public.pompki_claim_reminders() to service_role;
select cron.schedule('pompki-tick', '*/5 * * * *', 'select public.pompki_tick()');

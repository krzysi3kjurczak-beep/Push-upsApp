-- Stan wyzwania dla obojga: 9:00 (wczorajsza przerwa, przerwanie, podsumowanie tygodnia, koniec) i 21:00 (dzień się kończy). Kopie przypomnień ćwiczącego dla kibica.
alter table public.pompki_followers add column copy_rem boolean not null default true;
create function public.pompki_chsay(p_user uuid, p_day date, p_slot text, p_title text, p_body text, p_go text) returns int language plpgsql security definer set search_path = public as $$
begin
  insert into pompki_reminder_log (user_id, day, slot) values (p_user, p_day, p_slot) on conflict do nothing; if not found then return 0; end if;
  insert into pompki_notes (user_id, kind, title, body, go) values (p_user, case p_go when 'panel' then 'nudge' else 'chal' end, p_title, p_body, p_go); return 1;
end $$;
create function public.pompki_chwatch(p_now timestamptz default now()) returns int language plpgsql security definer set search_path = public as $$
declare t timestamp := p_now at time zone 'Europe/Warsaw'; d date := t::date; x record; f record; nr int; el int; dn int; mi int; sp int; le int; wk int; ws int; c int := 0;
begin
  if not (t::time >= '09:00' and t::time < '10:00' or t::time >= '21:00' and t::time < '22:00') then return 0; end if;
  for x in select p.*, r.opened_at, r.owner_id is not null has from pompki_profile p left join pompki_reward r on r.owner_id = p.user_id where p.ch_start <= d and d <= p.ch_start + p.ch_days and r.opened_at is null loop
    nr := d - x.ch_start + 1; el := nr - 1; sp := pompki_spare(x.ch_days);
    select count(distinct day) into dn from pompki_sets where owner_id = x.user_id and not deleted and day >= x.ch_start and day < d; mi := el - dn; le := sp - mi;
    if t::time >= '21:00' then -- dzisiaj jeszcze nic
      continue when nr > x.ch_days or mi > sp or exists (select 1 from pompki_sets where owner_id = x.user_id and not deleted and day = d);
      c := c + case when le > 0 then pompki_chsay(x.user_id, d, 'risk', '⏳ Dzień się kończy, a pompek zero', case when le = 1 then 'Bez serii dzisiaj zużyjesz ostatni dzień ratunkowy.' else 'Bez serii dzisiaj zużyjesz dzień ratunkowy, zostanie ich ' || le - 1 || '.' end || ' Wystarczy kilka pompek.', 'dzis')
        else pompki_chsay(x.user_id, d, 'risk', '🚨 Wyzwanie wisi na włosku', 'Bez serii dzisiaj przepadnie dzień ' || nr || ' z ' || x.ch_days || ' i całe wyzwanie. Kilka pompek je ratuje.', 'dzis') end;
      for f in select * from pompki_followers where owner_id = x.user_id and remind_at is not null loop
        c := c + case when le > 0 then pompki_chsay(f.follower_id, d, 'risk', '⏳ ' || x.name || ' dziś jeszcze bez pompek', 'Jeśli odpuści, zużyje dzień ratunkowy. Jedno zdanie od Ciebie może pomóc.', 'panel')
          else pompki_chsay(f.follower_id, d, 'risk', '🚨 Wyzwanie wisi na włosku', x.name || ' nie ma już zapasu. Bez serii dzisiaj wyzwanie przepadnie. Napisz mu coś!', 'panel') end;
      end loop;
      continue;
    end if;
    continue when nr = 1;
    if mi > sp then -- przerwane: mówimy raz na podejście
      c := c + pompki_chsay(x.user_id, x.ch_start, 'lost', '🎁 Wyzwanie przerwane', 'Zrobione dni: ' || dn || '. Prezent dalej czeka. Możesz zacząć od nowa choćby dzisiaj.', 'wyzwanie');
      for f in select * from pompki_followers where owner_id = x.user_id loop c := c + pompki_chsay(f.follower_id, x.ch_start, 'fanlost', '🎁 Wyzwanie przerwane', x.name || ' miał za dużo dni przerwy. Napisz mu coś albo wyznacz nowy start.', 'panel'); end loop;
      continue;
    end if;
    if nr > x.ch_days then -- dzień po końcu, prezent wciąż zamknięty
      c := c + pompki_chsay(x.user_id, d, 'chend', '🎉 Wyzwanie ukończone!', 'Zrobione dni: ' || dn || ' z ' || x.ch_days || '. ' || case when x.has then 'Prezent czeka na otwarcie.' else 'Teraz czas na nagrodę.' end, 'wyzwanie');
      for f in select * from pompki_followers where owner_id = x.user_id loop c := c + pompki_chsay(f.follower_id, d, 'chend', '🎉 ' || x.name || ' ukończył wyzwanie!', 'Zrobione dni: ' || dn || ' z ' || x.ch_days || '. ' || case when x.has then 'Prezent czeka, aż go otworzy. Pogratuluj mu.' else 'Wpisz nagrodę, żeby mógł ją otworzyć.' end, 'panel'); end loop;
      continue;
    end if;
    if not exists (select 1 from pompki_sets where owner_id = x.user_id and not deleted and day = d - 1) then
      c := c + pompki_chsay(x.user_id, d, 'miss', '🩹 Wczoraj był dzień przerwy', case when le > 0 then 'Wyzwanie trwa. Dni ratunkowych w zapasie: ' || le || '.' else 'Wyzwanie trwa, ale zapasu już nie ma. Od teraz liczy się każdy dzień.' end, 'wyzwanie');
      for f in select * from pompki_followers where owner_id = x.user_id loop c := c + pompki_chsay(f.follower_id, d, 'miss', '🩹 ' || x.name || ' miał wczoraj przerwę', case when le > 0 then 'Wyzwanie trwa. Dni ratunkowych w zapasie: ' || le || '.' else 'Wyzwanie trwa, ale bez zapasu. Każdy następny dzień jest ważny.' end, 'panel'); end loop;
    end if;
    if el % 7 = 0 then -- pełny tydzień za nami
      select count(distinct day), coalesce(sum(reps), 0) into wk, ws from pompki_sets where owner_id = x.user_id and not deleted and day between d - 7 and d - 1;
      c := c + pompki_chsay(x.user_id, d, 'week', '📊 Tydzień ' || el / 7 || ' wyzwania za Tobą', 'Dni z pompkami: ' || wk || ' z 7, pompek razem: ' || ws || '. Do końca wyzwania dni: ' || x.ch_days - el || '.', 'wyzwanie');
      for f in select * from pompki_followers where owner_id = x.user_id loop c := c + pompki_chsay(f.follower_id, d, 'week', '📊 ' || x.name || ': tydzień ' || el / 7 || ' wyzwania', 'Dni z pompkami: ' || wk || ' z 7, pompek razem: ' || ws || '. Do końca wyzwania dni: ' || x.ch_days - el || '.', 'panel'); end loop;
    end if;
  end loop;
  return c;
end $$;
create function public.pompki_copy_remind() returns trigger language plpgsql security definer set search_path = public as $$
declare g int; n text; s int;
begin
  select goal, name into g, n from pompki_profile where user_id = new.user_id;
  select coalesce(sum(reps), 0) into s from pompki_sets where owner_id = new.user_id and not deleted and day = (now() at time zone 'Europe/Warsaw')::date;
  insert into pompki_notes (user_id, kind, title, body, go) select follower_id, 'nudge', '💌 ' || n || ' dostał przypomnienie', case when s = 0 then 'Dziś jeszcze zero z ' || g || '. Dorzuć mu coś od siebie.' else 'Ma ' || s || ' z ' || g || ', do celu brakuje ' || greatest(0, g - s) || '. Dorzuć mu coś od siebie.' end, 'panel'
    from pompki_followers where owner_id = new.user_id and copy_rem;
  return null;
end $$;
create trigger pompki_copy_remind after insert on public.pompki_notes for each row when (new.kind = 'remind') execute function public.pompki_copy_remind();
create function public.pompki_fan_copy(p_on boolean) returns void language sql security definer set search_path = public as $$
  update pompki_followers set copy_rem = p_on where follower_id = auth.uid();
$$;
create or replace function public.pompki_tick() returns void language plpgsql security definer set search_path = public as $$
begin
  perform pompki_newyear(); perform pompki_chwatch(); perform pompki_chtick();
  if exists (select 1 from pompki_due()) then
    perform net.http_post(url := 'https://prmmnqcjyvghphvnmhkh.supabase.co/functions/v1/pompki-push', body := '{"remind":true}'::jsonb, timeout_milliseconds := 15000);
  end if;
end $$;
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.pompki_pull(timestamptz, uuid)'::regprocedure);
  n := replace(d, $q$jsonb_build_object('fr', (select$q$, $q$jsonb_build_object('fc', (select copy_rem from pompki_followers where owner_id = own and follower_id = me), 'fr', (select$q$);
  if n = d then raise exception 'pull'; end if; execute n;
end $do$;
revoke all on function public.pompki_chsay(uuid, date, text, text, text, text), public.pompki_chwatch(timestamptz), public.pompki_copy_remind(), public.pompki_fan_copy(boolean) from public, anon, authenticated;
grant execute on function public.pompki_fan_copy(boolean) to authenticated;

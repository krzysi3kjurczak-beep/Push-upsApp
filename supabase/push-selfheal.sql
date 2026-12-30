-- JESZCZE NIEWDROŻONE (30.12.2026): czeka na potwierdzenie. Bez tego aplikacja przy starcie zapisuje bieżący adres telefonu w ciemno.
-- Samonaprawa powiadomień: aplikacja przy starcie pyta, czy serwer zna adres tego telefonu (Google unieważnia adresy, np. po reinstalacji)
create function public.pompki_push_ok(p_endpoint text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from pompki_push where endpoint = p_endpoint and user_id = auth.uid());
$$;
revoke all on function public.pompki_push_ok(text) from public, anon;
grant execute on function public.pompki_push_ok(text) to authenticated;
-- przypomnienie, które trafiło w ostatni, martwy adres, wraca do kolejki i wyjdzie po ponownym otwarciu aplikacji (w swoim oknie 60 minut)
create function public.pompki_push_gone() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from pompki_push where user_id = old.user_id) then
    delete from pompki_reminder_log where user_id = old.user_id and sent_at > now() - interval '2 minutes';
  end if;
  return null;
end $$;
revoke all on function public.pompki_push_gone() from public, anon, authenticated;
create trigger pompki_push_gone after delete on public.pompki_push for each row execute function public.pompki_push_gone();

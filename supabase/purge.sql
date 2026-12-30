-- Usunięcie jest trwałe: treść znika z bazy, zostaje tylko pusty ślad, żeby drugi telefon też wiedział.
create or replace function public.pompki_mark(p_ids uuid[], p_read boolean, p_del boolean) returns void language sql security definer set search_path = public as $$
  update pompki_notes set read_at = case when p_read then coalesce(read_at, now()) else read_at end, deleted = deleted or p_del,
    title = case when p_del then '' else title end, body = case when p_del then '' else body end where id = any(p_ids) and user_id = auth.uid();
$$;

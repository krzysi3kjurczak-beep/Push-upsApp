-- Cel roku da się osiągnąć: w grudniu już nie rośnie (najwyżej listopadowy, z tempa w dół do 100), a po zrobieniu podnosi go tylko właściciel (up_y, up_g).
alter table public.pompki_profile add column up_y int, add column up_g int check (up_g between 1 and 1000000);
grant insert (up_y, up_g), update (up_y, up_g) on public.pompki_profile to authenticated;
create or replace function public.pompki_year_goal(p_owner uuid, p_day date) returns int language sql stable security definer set search_path = public as $$
  with a as (select extract(year from p_day)::int y, extract(month from p_day)::int - 1 cm),
  m as (select extract(month from day)::int mo, sum(reps) s from pompki_sets, a where owner_id = p_owner and not deleted and extract(year from day) = a.y group by 1),
  b as (select greatest(2500, ceil(coalesce(sum(reps), 0) / 500.0) * 500) v from pompki_sets, a where owner_id = p_owner and not deleted and extract(year from day) = a.y - 1),
  c as (select least(cm, 10) k from a union select cm from a),
  t as (select c.k, sum(m.s) s, min(m.mo) f from c join m on m.mo <= c.k group by c.k),
  g as (select t.k, round(t.s + t.s * (12 - t.k)::numeric / (t.k - t.f + 1), 6) p from t),
  o as (select greatest(b.v, coalesce((select ceil(g.p / 500) * 500 from g, a where g.k = least(a.cm, 10)), 0)) v from b)
  select greatest(case when a.y < 2027 then 2500 when a.cm = 11 then least(o.v, coalesce((select greatest(100, floor(g.p / 100) * 100) from g where g.k = 11), o.v)) else o.v end,
    coalesce((select up_g from pompki_profile where user_id = p_owner and up_y = a.y), 0))::int from a, o;
$$;
-- pobieranie oddaje podniesiony cel, a finał roku nie wymyśla nowego celu, gdy ten jest zrobiony
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.pompki_pull(timestamptz, uuid)'::regprocedure); n := replace(d, $q$'ch', ch_start)$q$, $q$'ch', ch_start, 'up', case when up_y is not null then jsonb_build_object('y', up_y, 'g', up_g) end)$q$);
  if n = d then raise exception 'pull'; end if; execute n;
  d := pg_get_functiondef('public.pompki_newyear(timestamptz)'::regprocedure); n := replace(d, 'x where x > v_sum;', 'x where x > v_sum and x <= pompki_year_goal(p.user_id, t::date);');
  if n = d then raise exception 'newyear'; end if; execute n;
end $do$;

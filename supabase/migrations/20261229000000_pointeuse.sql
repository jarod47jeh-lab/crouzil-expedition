-- 1. Heures des aides-chauffeurs : modifier ou supprimer une journée depuis l'Espace Expédition.
-- 2. Relevés de la pointeuse (export Excel de Timy) : réservés à l'administrateur.

-- Des heures changées par le bureau après la signature : l'aide doit relire et signer à nouveau
create or replace function public.helper_unsign(p_employee uuid, p_date date, p_text text)
returns void language sql security definer set search_path = public as $$
  update public.helper_weeks w set signed_at = null, signature = null, validated_at = null, validated_by = null, validated_by_name = null,
    ask = case when exists (select 1 from public.helper_days d where d.employee_id = p_employee and d.date between w.monday and w.monday + 6) then coalesce(w.ask, p_text) end,
    ask_by = (select coalesce(nullif(full_name, ''), email) from public.members where id = auth.uid())
  where w.employee_id = p_employee and w.monday = date_trunc('week', p_date)::date and w.signed_at is not null;
$$;

create or replace function public.helper_day_save(p_employee uuid, p_date date, p_version integer, p_start integer, p_end integer, p_pause integer, p_driver text, p_truck text, p_tour text)
returns void language plpgsql security definer set search_path = public as $$
declare d public.helper_days; v_by text; v_fixes jsonb;
begin
  if not public.can_write('heures') then raise exception 'Accès refusé.'; end if;
  perform public.helper_lock_week(p_employee, p_date);
  select * into d from public.helper_days where employee_id = p_employee and date = p_date;
  if not found or d.version is distinct from p_version then raise exception 'Cette journée vient de changer. Rechargez la page.'; end if;
  if p_start is null or p_end is null or p_pause is null or p_end <= p_start or p_pause < 0 or p_pause >= p_end - p_start then raise exception 'Ces heures ne sont pas possibles.'; end if;
  if length(trim(coalesce(p_driver, ''))) = 0 then raise exception 'Indiquez le chauffeur.'; end if;
  select coalesce(nullif(full_name, ''), email) into v_by from public.members where id = auth.uid();
  -- l'heure d'origine reste toujours visible
  select coalesce(jsonb_agg(jsonb_build_object('f', f, 'from', a, 'to', b, 'by', v_by) order by n), '[]') into v_fixes
    from (values (1, 'start_min', d.start_min, p_start), (2, 'end_min', d.end_min, p_end), (3, 'pause_min', d.pause_min, p_pause)) x(n, f, a, b)
    where a is not null and a <> b;
  update public.helper_days set start_min = p_start, end_min = p_end, pause_min = p_pause, pause_from = null, driver = trim(p_driver),
    truck = nullif(trim(coalesce(p_truck, '')), ''), tour = nullif(trim(coalesce(p_tour, '')), ''),
    manual = d.manual or d.end_min is null, fixes = d.fixes || v_fixes, version = d.version + 1, updated_at = now()
    where employee_id = p_employee and date = p_date;
  perform public.helper_trace(p_employee, p_date, 'desk_save', jsonb_build_object('before', to_jsonb(d)));
  perform public.helper_unsign(p_employee, p_date, 'La journée du ' || to_char(p_date, 'DD/MM') || ' a été modifiée. Relis ta semaine et signe à nouveau.');
end;
$$;

create or replace function public.helper_day_delete(p_employee uuid, p_date date, p_version integer)
returns void language plpgsql security definer set search_path = public as $$
declare d public.helper_days;
begin
  if not public.can_write('heures') then raise exception 'Accès refusé.'; end if;
  perform public.helper_lock_week(p_employee, p_date);
  delete from public.helper_days where employee_id = p_employee and date = p_date and version = p_version returning * into d;
  if not found then raise exception 'Cette journée vient de changer. Rechargez la page.'; end if;
  -- la journée supprimée reste entière dans la trace
  perform public.helper_trace(p_employee, p_date, 'desk_delete', jsonb_build_object('before', to_jsonb(d)));
  perform public.helper_unsign(p_employee, p_date, 'La journée du ' || to_char(p_date, 'DD/MM') || ' a été supprimée. Relis ta semaine et signe à nouveau.');
end;
$$;

revoke execute on function public.helper_unsign(uuid, date, text), public.helper_day_delete(uuid, date, integer),
  public.helper_day_save(uuid, date, integer, integer, integer, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.helper_day_delete(uuid, date, integer),
  public.helper_day_save(uuid, date, integer, integer, integer, integer, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Pointeuse
-- ---------------------------------------------------------------------
create table if not exists public.clock_people (
  badge text primary key check (length(badge) between 1 and 20),
  name text not null check (length(name) between 1 and 120),
  service text check (length(service) <= 80),
  -- heures du contrat par semaine, lues dans l'export
  contract numeric(5, 2) check (contract between 0 and 60)
);
create table if not exists public.clock_days (
  badge text not null references public.clock_people(badge) on delete cascade,
  date date not null,
  -- couples entrée, sortie en minutes depuis minuit ; null = badge manquant
  spans jsonb not null default '[]' check (jsonb_typeof(spans) = 'array'),
  star boolean not null default false,
  -- heures en centièmes, telles que la pointeuse les donne
  worked numeric(6, 2),
  counted numeric(6, 2),
  corr jsonb not null default '[]' check (jsonb_typeof(corr) = 'array'),
  balance numeric(8, 2),
  imported_at timestamptz not null default now(),
  imported_by uuid default auth.uid(),
  primary key (badge, date)
);
create index if not exists clock_days_date on public.clock_days (date);

alter table public.clock_people enable row level security;
alter table public.clock_days enable row level security;
revoke all on public.clock_people, public.clock_days from anon, authenticated;
grant select, insert, update, delete on public.clock_people, public.clock_days to authenticated;
drop policy if exists clock_people_admin on public.clock_people;
drop policy if exists clock_days_admin on public.clock_days;
create policy clock_people_admin on public.clock_people for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy clock_days_admin on public.clock_days for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Tout ou rien : un jour déjà importé est remplacé, jamais doublé
create or replace function public.clock_import(p_people jsonb, p_days jsonb)
returns integer language plpgsql security invoker set search_path = public as $$
declare n integer;
begin
  if not public.is_admin() then raise exception 'Seul l''administrateur peut importer la pointeuse.'; end if;
  insert into public.clock_people (badge, name, service, contract)
    select badge, name, service, contract from jsonb_to_recordset(p_people) x(badge text, name text, service text, contract numeric)
    on conflict (badge) do update set name = excluded.name, service = excluded.service, contract = excluded.contract;
  insert into public.clock_days (badge, date, spans, star, worked, counted, corr, balance)
    select badge, date, spans, star, worked, counted, corr, balance
    from jsonb_to_recordset(p_days) x(badge text, date date, spans jsonb, star boolean, worked numeric, counted numeric, corr jsonb, balance numeric)
    on conflict (badge, date) do update set spans = excluded.spans, star = excluded.star, worked = excluded.worked, counted = excluded.counted,
      corr = excluded.corr, balance = excluded.balance, imported_at = now(), imported_by = auth.uid();
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.clock_import(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.clock_import(jsonb, jsonb) to authenticated;

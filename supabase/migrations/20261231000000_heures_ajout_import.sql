-- Heures des aides-chauffeurs : ajouter une journée depuis l'Espace Expédition, et importer un fichier Excel.
-- Réservé à ceux qui peuvent écrire dans le menu « heures » (administrateur, éditeur).

-- Journée créée par le bureau, et par qui (vide : créée sur le téléphone)
alter table public.helper_days add column if not exists added_by text;

create or replace function public.helper_day_add(p_employee uuid, p_date date, p_start integer, p_end integer, p_pause integer, p_driver text, p_truck text, p_tour text)
returns void language plpgsql security definer set search_path = public as $$
declare v_by text;
begin
  if not public.can_write('heures') then raise exception 'Accès refusé.'; end if;
  if not exists (select 1 from public.employees e where e.id = p_employee and e.deleted_at is null and ((e.active and e.job_title ~* 'aide')
      or exists (select 1 from public.helper_access a where a.employee_id = e.id) or exists (select 1 from public.helper_days d where d.employee_id = e.id))) then
    raise exception 'Cette personne n''est pas un aide-chauffeur.';
  end if;
  if p_date is null or p_date > (now() at time zone 'Europe/Paris')::date then raise exception 'Cette journée n''est pas encore arrivée.'; end if;
  if p_start is null or p_end is null or p_pause is null or p_start < 0 or p_end > 1439 or p_end <= p_start or p_pause < 0 or p_pause >= p_end - p_start then raise exception 'Ces heures ne sont pas possibles.'; end if;
  if length(trim(coalesce(p_driver, ''))) = 0 then raise exception 'Indiquez le chauffeur.'; end if;
  perform public.helper_lock_week(p_employee, p_date);
  select coalesce(nullif(full_name, ''), email) into v_by from public.members where id = auth.uid();
  insert into public.helper_days (employee_id, date, start_min, end_min, pause_min, driver, truck, tour, manual, added_by)
    values (p_employee, p_date, p_start, p_end, p_pause, trim(p_driver), nullif(trim(coalesce(p_truck, '')), ''), nullif(trim(coalesce(p_tour, '')), ''), true, v_by)
    on conflict (employee_id, date) do nothing;
  if not found then raise exception 'La journée du % existe déjà. Rechargez la page pour la modifier.', to_char(p_date, 'DD/MM/YYYY'); end if;
  perform public.helper_trace(p_employee, p_date, 'desk_add', jsonb_build_object('start_min', p_start, 'end_min', p_end, 'pause_min', p_pause));
  perform public.helper_unsign(p_employee, p_date, 'La journée du ' || to_char(p_date, 'DD/MM') || ' a été ajoutée. Relis ta semaine et signe à nouveau.');
end;
$$;

-- Tout ou rien. version : 0 pour une journée nouvelle, sinon celle qui a été montrée avant de confirmer
create or replace function public.helper_import(p_rows jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  if not public.can_write('heures') then raise exception 'Accès refusé.'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'Le fichier est vide.'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'Ce fichier est trop gros : 2000 journées au plus.'; end if;
  for r in select * from jsonb_to_recordset(p_rows) x(employee uuid, date date, version integer, start_min integer, end_min integer, pause_min integer, driver text, truck text, tour text)
    order by employee, date loop
    if r.version = 0 then
      perform public.helper_day_add(r.employee, r.date, r.start_min, r.end_min, r.pause_min, r.driver, r.truck, r.tour);
    else
      perform public.helper_day_save(r.employee, r.date, r.version, r.start_min, r.end_min, r.pause_min, r.driver, r.truck, r.tour);
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Une personne partie sans avoir eu de lien reste visible si elle a des heures
create or replace function public.helper_people()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.has_module('heures') then coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'name', e.name, 'current', e.active and coalesce(e.job_title, '') ~* 'aide',
      'link', a.employee_id is not null, 'active', coalesce(a.active, false), 'pin', a.pin_hash is not null, 'seen', a.last_seen_at) order by e.name), '[]') end
  from public.employees e left join public.helper_access a on a.employee_id = e.id
  where e.deleted_at is null and ((e.active and e.job_title ~* 'aide') or a.employee_id is not null
    or exists (select 1 from public.helper_days d where d.employee_id = e.id));
$$;

revoke execute on function public.helper_day_add(uuid, date, integer, integer, integer, text, text, text), public.helper_import(jsonb) from public, anon, authenticated;
grant execute on function public.helper_day_add(uuid, date, integer, integer, integer, text, text, text), public.helper_import(jsonb) to authenticated;

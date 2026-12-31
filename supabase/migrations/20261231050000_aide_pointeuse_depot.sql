-- Un aide-chauffeur qui badge à la pointeuse du dépôt n'a pas à noter ses heures sur son téléphone : il sort du menu « Heures aides-chauffeurs ».
alter table public.employees add column if not exists uses_clock boolean not null default false;

create or replace function public.helper_people()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.has_module('heures') then coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'name', e.name, 'current', e.active and not e.uses_clock and coalesce(e.job_title, '') ~* 'aide',
      'link', a.employee_id is not null, 'active', coalesce(a.active, false), 'pin', a.pin_hash is not null, 'seen', a.last_seen_at,
      'push', exists (select 1 from public.helper_push p where p.employee_id = e.id)) order by e.name), '[]') end
  from public.employees e left join public.helper_access a on a.employee_id = e.id
  where e.deleted_at is null and ((e.active and not e.uses_clock and e.job_title ~* 'aide') or a.employee_id is not null
    or exists (select 1 from public.helper_days d where d.employee_id = e.id));
$$;

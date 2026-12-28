-- Heures des aides-chauffeurs : saisie sur leur téléphone (lien personnel et code), signature, validation.
-- Les aides n'ont pas de compte : leur téléphone ne parle qu'au serveur de l'appli (service_role), jamais à la base.

create table if not exists public.helper_access (
  employee_id uuid primary key references public.employees(id),
  token text not null unique,
  active boolean not null default true,
  pin_hash text,
  tries integer not null default 0,
  locked_until timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.helper_sessions (
  token_hash text primary key,
  employee_id uuid not null references public.employees(id) on delete cascade,
  expires_at timestamptz not null
);

-- Heures en minutes depuis minuit, heure de Paris
create table if not exists public.helper_days (
  employee_id uuid not null references public.employees(id),
  date date not null,
  start_min integer not null check (start_min between 0 and 1439),
  end_min integer check (end_min between 1 and 1439),
  pause_min integer not null default 0 check (pause_min >= 0),
  pause_from integer,
  driver text not null check (length(driver) between 1 and 80),
  truck text check (length(truck) <= 80),
  tour text check (length(tour) <= 20),
  manual boolean not null default false,
  late boolean not null default false,
  fixes jsonb not null default '[]',
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (employee_id, date),
  check (end_min is null or (end_min > start_min and pause_min < end_min - start_min and pause_from is null))
);
create index if not exists helper_days_date on public.helper_days (date);

create table if not exists public.helper_weeks (
  employee_id uuid not null references public.employees(id),
  monday date not null check (extract(isodow from monday) = 1),
  signed_at timestamptz,
  signature text check (length(signature) <= 200000),
  ask text check (length(ask) <= 300),
  ask_by text,
  validated_at timestamptz,
  validated_by uuid,
  validated_by_name text,
  primary key (employee_id, monday)
);

-- Trace de chaque geste : heure du téléphone (at) et heure de réception (received_at)
create table if not exists public.helper_events (
  id uuid primary key,
  employee_id uuid not null references public.employees(id),
  date date not null,
  kind text not null,
  at timestamptz not null,
  received_at timestamptz not null default now(),
  data jsonb not null default '{}',
  actor uuid,
  actor_name text
);
create index if not exists helper_events_employee on public.helper_events (employee_id, date);

alter table public.helper_access enable row level security;
alter table public.helper_sessions enable row level security;
alter table public.helper_days enable row level security;
alter table public.helper_weeks enable row level security;
alter table public.helper_events enable row level security;
revoke all on public.helper_access, public.helper_sessions, public.helper_days, public.helper_weeks, public.helper_events from anon, authenticated;
grant select on public.helper_days, public.helper_weeks, public.helper_events to authenticated;
grant all on public.helper_access, public.helper_sessions, public.helper_days, public.helper_weeks, public.helper_events to service_role;

drop policy if exists helper_days_read on public.helper_days;
drop policy if exists helper_weeks_read on public.helper_weeks;
drop policy if exists helper_events_read on public.helper_events;
create policy helper_days_read on public.helper_days for select to authenticated using (public.has_module('heures'));
create policy helper_weeks_read on public.helper_weeks for select to authenticated using (public.has_module('heures'));
create policy helper_events_read on public.helper_events for select to authenticated using (public.has_module('heures'));

-- ---------------------------------------------------------------------
-- Côté téléphone : appelé uniquement par le serveur
-- ---------------------------------------------------------------------
-- Compte l'essai avant de vérifier le code : des essais simultanés ne contournent pas le blocage
create or replace function public.helper_try(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.helper_access;
begin
  select x.* into a from public.helper_access x join public.employees e on e.id = x.employee_id
    where x.token = p_token and x.active and e.active and e.deleted_at is null for update of x;
  if not found then return null; end if;
  if a.locked_until > now() then return jsonb_build_object('locked', true); end if;
  update public.helper_access set tries = case when tries >= 4 then 0 else tries + 1 end,
    locked_until = case when tries >= 4 then now() + interval '15 minutes' end
    where employee_id = a.employee_id;
  return jsonb_build_object('locked', false, 'employee_id', a.employee_id, 'pin_hash', a.pin_hash, 'left', 4 - a.tries);
end;
$$;

create or replace function public.helper_open(p_token text, p_pin_hash text, p_session text)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_emp uuid;
begin
  -- le code vérifié doit être encore le code en place (ou aucun code : première ouverture)
  update public.helper_access set pin_hash = p_pin_hash, tries = 0, locked_until = null, last_seen_at = now()
    where token = p_token and active and (pin_hash is null or pin_hash = p_pin_hash) returning employee_id into v_emp;
  if v_emp is null then return false; end if;
  delete from public.helper_sessions where expires_at < now();
  insert into public.helper_sessions values (p_session, v_emp, now() + interval '60 days');
  return true;
end;
$$;

create or replace function public.helper_lock_week(p_employee uuid, p_date date)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.helper_weeks (employee_id, monday) values (p_employee, date_trunc('week', p_date)::date) on conflict do nothing;
  perform 1 from public.helper_weeks where employee_id = p_employee and monday = date_trunc('week', p_date)::date for update;
end;
$$;

create or replace function public.helper_apply(p_employee uuid, p_event uuid, p_kind text, p_date date, p_at timestamptz, p_data jsonb, p_day jsonb, p_version integer)
returns text language plpgsql security definer set search_path = public as $$
begin
  perform public.helper_lock_week(p_employee, p_date);
  if exists (select 1 from public.helper_events where id = p_event) then return 'dup'; end if;
  if exists (select 1 from public.helper_weeks where employee_id = p_employee and monday = date_trunc('week', p_date)::date and validated_at is not null) then
    raise exception 'Cette semaine est déjà validée. Vois avec ton responsable.';
  end if;
  if coalesce((select version from public.helper_days where employee_id = p_employee and date = p_date), 0) <> p_version then return 'retry'; end if;
  insert into public.helper_events (id, employee_id, date, kind, at, data) values (p_event, p_employee, p_date, p_kind, p_at, p_data);
  insert into public.helper_days as d (employee_id, date, start_min, end_min, pause_min, pause_from, driver, truck, tour, manual, late, fixes)
    values (p_employee, p_date, (p_day ->> 'start_min')::int, (p_day ->> 'end_min')::int, (p_day ->> 'pause_min')::int, (p_day ->> 'pause_from')::int,
      p_day ->> 'driver', p_day ->> 'truck', p_day ->> 'tour', (p_day ->> 'manual')::boolean, (p_day ->> 'late')::boolean, p_day -> 'fixes')
    on conflict (employee_id, date) do update set start_min = excluded.start_min, end_min = excluded.end_min, pause_min = excluded.pause_min,
      pause_from = excluded.pause_from, driver = excluded.driver, truck = excluded.truck, tour = excluded.tour, manual = excluded.manual,
      late = excluded.late, fixes = excluded.fixes, version = d.version + 1, updated_at = now();
  -- des heures changées après la signature : il faut signer à nouveau
  update public.helper_weeks set signed_at = null, signature = null where employee_id = p_employee and monday = date_trunc('week', p_date)::date;
  return 'ok';
end;
$$;

create or replace function public.helper_total(p_employee uuid, p_monday date)
returns integer language sql stable security definer set search_path = public as $$
  -- vide si aucune journée, ou si une journée n'est pas terminée
  select case when count(*) = count(end_min) then sum(end_min - start_min - pause_min)::int end
  from public.helper_days where employee_id = p_employee and date between p_monday and p_monday + 6;
$$;

create or replace function public.helper_sign(p_employee uuid, p_event uuid, p_monday date, p_total integer, p_signature text, p_at timestamptz)
returns text language plpgsql security definer set search_path = public as $$
begin
  perform public.helper_lock_week(p_employee, p_monday);
  if exists (select 1 from public.helper_events where id = p_event) then return 'dup'; end if;
  if exists (select 1 from public.helper_weeks where employee_id = p_employee and monday = p_monday and validated_at is not null) then
    raise exception 'Cette semaine est déjà validée.';
  end if;
  if public.helper_total(p_employee, p_monday) is distinct from p_total then raise exception 'Tes heures ont changé. Relis ta semaine et signe à nouveau.'; end if;
  insert into public.helper_events (id, employee_id, date, kind, at, data) values (p_event, p_employee, p_monday, 'sign', p_at, jsonb_build_object('total', p_total));
  update public.helper_weeks set signed_at = p_at, signature = p_signature, ask = null, ask_by = null where employee_id = p_employee and monday = p_monday;
  return 'ok';
end;
$$;

-- ---------------------------------------------------------------------
-- Côté Espace Expédition
-- ---------------------------------------------------------------------
create or replace function public.helper_people()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.has_module('heures') then coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'name', e.name, 'current', e.active and e.job_title ~* 'aide',
      'link', a.employee_id is not null, 'active', coalesce(a.active, false), 'pin', a.pin_hash is not null, 'seen', a.last_seen_at) order by e.name), '[]') end
  from public.employees e left join public.helper_access a on a.employee_id = e.id
  where e.deleted_at is null and ((e.active and e.job_title ~* 'aide') or a.employee_id is not null);
$$;

create or replace function public.helper_trace(p_employee uuid, p_date date, p_kind text, p_data jsonb default '{}')
returns void language sql security definer set search_path = public as $$
  insert into public.helper_events (id, employee_id, date, kind, at, data, actor, actor_name)
  select gen_random_uuid(), p_employee, p_date, p_kind, now(), p_data, m.id, coalesce(nullif(m.full_name, ''), m.email) from public.members m where m.id = auth.uid();
$$;

-- Le lien n'est donné qu'à ceux qui gèrent les heures ; il est créé à la première demande
create or replace function public.helper_link(p_employee uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if not public.can_write('heures') then raise exception 'Accès refusé.'; end if;
  if not exists (select 1 from public.employees where id = p_employee and active and deleted_at is null and job_title ~* 'aide') then
    raise exception 'Cette personne n''est pas un aide-chauffeur actif.';
  end if;
  insert into public.helper_access (employee_id, token)
    values (p_employee, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict (employee_id) do nothing;
  if found then perform public.helper_trace(p_employee, current_date, 'link'); end if;
  select token into v from public.helper_access where employee_id = p_employee and active;
  if v is null then raise exception 'L''accès est coupé. Rétablissez-le d''abord.'; end if;
  return v;
end;
$$;

-- p_action : pin (nouveau code), cut (couper), restore (rétablir avec un nouveau lien)
create or replace function public.helper_access_set(p_employee uuid, p_action text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_write('heures') then raise exception 'Accès refusé.'; end if;
  if p_action = 'pin' then
    update public.helper_access set pin_hash = null, tries = 0, locked_until = null where employee_id = p_employee;
  elsif p_action = 'cut' then
    update public.helper_access set active = false where employee_id = p_employee;
  elsif p_action = 'restore' then
    update public.helper_access set active = true, pin_hash = null, tries = 0, locked_until = null,
      token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where employee_id = p_employee;
  else raise exception 'Action inconnue.'; end if;
  if not found then raise exception 'Aucun lien n''a encore été créé.'; end if;
  delete from public.helper_sessions where employee_id = p_employee;
  perform public.helper_trace(p_employee, current_date, p_action);
end;
$$;

create or replace function public.helper_validate(p_employee uuid, p_monday date, p_total integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_write('heures') then raise exception 'Accès refusé.'; end if;
  perform public.helper_lock_week(p_employee, p_monday);
  if public.helper_total(p_employee, p_monday) is distinct from p_total then raise exception 'Les heures viennent de changer. Rechargez la page.'; end if;
  update public.helper_weeks set validated_at = now(), validated_by = auth.uid(), ask = null, ask_by = null,
    validated_by_name = (select coalesce(nullif(full_name, ''), email) from public.members where id = auth.uid())
    where employee_id = p_employee and monday = p_monday and signed_at is not null and validated_at is null;
  if not found then raise exception 'Cette semaine n''est pas signée, ou elle est déjà validée.'; end if;
  perform public.helper_trace(p_employee, p_monday, 'validate', jsonb_build_object('total', p_total));
end;
$$;

-- Demander une correction : rouvre la semaine si elle était validée, et il faudra signer à nouveau
create or replace function public.helper_ask(p_employee uuid, p_monday date, p_text text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_write('heures') then raise exception 'Accès refusé.'; end if;
  if length(trim(coalesce(p_text, ''))) = 0 then raise exception 'Écrivez ce qu''il faut corriger.'; end if;
  if length(p_text) > 300 then raise exception 'Le message est trop long.'; end if;
  if not exists (select 1 from public.employees where id = p_employee and deleted_at is null) then raise exception 'Personne introuvable.'; end if;
  perform public.helper_lock_week(p_employee, p_monday);
  update public.helper_weeks set ask = trim(p_text), ask_by = (select coalesce(nullif(full_name, ''), email) from public.members where id = auth.uid()),
    signed_at = null, signature = null, validated_at = null, validated_by = null, validated_by_name = null
    where employee_id = p_employee and monday = p_monday;
  perform public.helper_trace(p_employee, p_monday, 'ask', jsonb_build_object('text', trim(p_text)));
end;
$$;

create or replace function public.helper_badge()
returns integer language sql stable security definer set search_path = public as $$
  select case when public.can_write('heures') then (select count(*)::int from public.helper_weeks where signed_at is not null and validated_at is null) else 0 end;
$$;

revoke execute on function public.helper_try(text), public.helper_open(text, text, text), public.helper_lock_week(uuid, date),
  public.helper_apply(uuid, uuid, text, date, timestamptz, jsonb, jsonb, integer), public.helper_total(uuid, date),
  public.helper_sign(uuid, uuid, date, integer, text, timestamptz), public.helper_trace(uuid, date, text, jsonb),
  public.helper_people(), public.helper_link(uuid), public.helper_access_set(uuid, text), public.helper_validate(uuid, date, integer),
  public.helper_ask(uuid, date, text), public.helper_badge() from public, anon, authenticated;
grant execute on function public.helper_try(text), public.helper_open(text, text, text),
  public.helper_apply(uuid, uuid, text, date, timestamptz, jsonb, jsonb, integer),
  public.helper_sign(uuid, uuid, date, integer, text, timestamptz) to service_role;
grant execute on function public.helper_people(), public.helper_link(uuid), public.helper_access_set(uuid, text),
  public.helper_validate(uuid, date, integer), public.helper_ask(uuid, date, text), public.helper_badge() to authenticated;

-- =====================================================================
-- Erreurs de livraison : toutes les personnes responsables, quel que soit
-- leur rôle (préparateur, chauffeur, télévendeur, commercial, service
-- commande, client, autre), plusieurs par erreur.
--  - error_people : répertoire des intervenants hors Collaborateurs
--    (télévendeurs, commerciaux…), sans effet sur planning et congés.
--  - error_responsibles : une ligne par personne responsable d'une erreur,
--    liée à un collaborateur (employee_id) ou à un intervenant (person_id).
--  - Les lignes « auto » sont déduites des anciennes colonnes picker,
--    other_resp, driver et origin (import Excel ou JSON) ; dès qu'une saisie
--    manuelle existe pour une erreur, elle n'est plus recalculée.
-- Droits : menu « erreurs » (lecture), éditeurs et administrateurs (écriture).
-- =====================================================================

create table if not exists public.error_people (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  role text not null default 'autre' check (role in ('televendeur', 'commercial', 'service_commande', 'client', 'autre')),
  note text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid,
  deleted_at timestamptz
);
create unique index if not exists error_people_name_role_idx on public.error_people (lower(trim(name)), role) where deleted_at is null;

create table if not exists public.error_responsibles (
  id uuid primary key default gen_random_uuid(),
  error_id uuid not null references public.delivery_errors (id) on delete cascade,
  role text not null check (role in ('preparateur', 'chauffeur', 'televendeur', 'commercial', 'service_commande', 'client', 'autre')),
  employee_id uuid references public.employees (id) on delete set null,
  person_id uuid references public.error_people (id) on delete set null,
  name text not null check (length(trim(name)) > 0),
  auto boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid
);
create index if not exists error_responsibles_error_idx on public.error_responsibles (error_id);
create index if not exists error_responsibles_emp_idx on public.error_responsibles (employee_id);
create index if not exists error_responsibles_person_idx on public.error_responsibles (person_id);

do $$
declare t text;
begin
  foreach t in array array['error_people', 'error_responsibles'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.touch_row()', t || '_touch', t);
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', t || '_audit', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.has_module(''erreurs''))', t || '_read', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.can_write(''erreurs''))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.can_write(''erreurs'')) with check (public.can_write(''erreurs''))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.can_write(''erreurs''))', t || '_delete', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Rôle déduit de l'origine de l'erreur, pour le champ « autre responsable »
create or replace function public.error_role_of_origin(o text)
returns text language sql immutable as $$
  select case
    when o ~* 'pr[ée]parateur|plan de chargement|d[ée]pose palette|film' then 'preparateur'
    when o ~* 'livreur' then 'chauffeur'
    when o ~* 't[ée]l[ée]vend' then 'televendeur'
    when o ~* 'commercial' then 'commercial'
    when o ~* 'web|sms|papier|commande client' then 'client'
    else 'autre'
  end;
$$;

-- Nom comparable : minuscules, sans accents ni espaces superflus (« Jerome Mo » = « Jérome Mo »)
create or replace function public.error_norm(s text)
returns text language sql immutable as $$
  select regexp_replace(lower(translate(trim(coalesce(s, '')), 'ÀÂÄÁÃÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝàâäáãçéèêëíìîïñóòôöõúùûüýÿ', 'AAAAACEEEEIIIINOOOOOUUUUYaaaaaceeeeiiiinooooouuuuyy')), '\s+', ' ', 'g');
$$;

-- Collaborateur correspondant à un nom saisi : nom complet, puis prénom seul s'il est unique ;
-- d'abord dans l'équipe attendue, puis dans toutes les équipes.
-- security definer : ne lit que l'identifiant et le nom, pour qu'un éditeur des erreurs sans le menu Équipe soit aussi reconnu
create or replace function public.error_match_employee(n text, team_hint text)
returns uuid language sql stable security definer set search_path = public as $$
  with c as (
    select id, team, public.error_norm(name) as nm from public.employees where deleted_at is null
  ),
  q as (select public.error_norm(n) as v),
  exact_team as (select id from c, q where nm = v and team = team_hint),
  exact_any as (select id from c, q where nm = v),
  first_team as (select id from c, q where split_part(nm, ' ', 1) = v and team = team_hint),
  first_any as (select id from c, q where split_part(nm, ' ', 1) = v)
  select coalesce(
    (select id from exact_team limit 1),
    (select id from exact_any where (select count(*) from exact_any) = 1 limit 1),
    (select id from first_team where (select count(*) from first_team) = 1 limit 1),
    (select id from first_any where (select count(*) from first_any) = 1 limit 1)
  );
$$;

-- Intervenant correspondant (créé s'il n'existe pas, pour les rôles hors Collaborateurs)
create or replace function public.error_person_for(n text, r text)
returns uuid language plpgsql security invoker set search_path = public as $$
declare pid uuid;
begin
  if r not in ('televendeur', 'commercial', 'service_commande', 'client', 'autre') then return null; end if;
  select id into pid from public.error_people where deleted_at is null and role = r and public.error_norm(name) = public.error_norm(n) limit 1;
  if pid is null and r in ('televendeur', 'commercial', 'service_commande') then
    insert into public.error_people (name, role) values (initcap(lower(trim(n))), r)
    on conflict do nothing returning id into pid;
    if pid is null then
      select id into pid from public.error_people where deleted_at is null and role = r and public.error_norm(name) = public.error_norm(n) limit 1;
    end if;
  end if;
  return pid;
end;
$$;

-- Recalcule les responsables « auto » d'une erreur, sauf si une saisie manuelle existe
create or replace function public.error_derive_responsibles(eid uuid)
returns void language plpgsql security invoker set search_path = public as $$
declare
  e public.delivery_errors%rowtype;
  part text;
  r text;
  emp uuid;
  per uuid;
begin
  select * into e from public.delivery_errors where id = eid;
  if not found or e.deleted_at is not null then return; end if;
  if exists (select 1 from public.error_responsibles where error_id = eid and not auto) then return; end if;
  delete from public.error_responsibles where error_id = eid and auto;

  -- préparateur(s)
  foreach part in array regexp_split_to_array(coalesce(e.picker, ''), '\s*(/|,|\+|&|\set\s)\s*') loop
    if length(trim(part)) > 0 then
      emp := public.error_match_employee(part, 'prep');
      insert into public.error_responsibles (error_id, role, employee_id, name, auto)
      values (eid, 'preparateur', emp, coalesce((select name from public.employees where id = emp), initcap(lower(trim(part)))), true);
    end if;
  end loop;

  -- autre responsable : rôle selon l'origine
  r := public.error_role_of_origin(e.origin);
  foreach part in array regexp_split_to_array(coalesce(e.other_resp, ''), '\s*(/|,|\+|&|\set\s)\s*') loop
    if length(trim(part)) > 0 then
      declare
        rr text := r;
        known record;
      begin
        emp := case when rr in ('preparateur', 'chauffeur') then public.error_match_employee(part, case rr when 'preparateur' then 'prep' else 'chauf' end) end;
        -- origine côté dépôt mais nom inconnu des Collaborateurs (fournisseur…) : rôle « autre »
        if emp is null and rr in ('preparateur', 'chauffeur') then rr := 'autre'; end if;
        per := null;
        if emp is null then
          -- un intervenant déjà connu sous ce nom garde son rôle (commercial qui prend une commande papier…)
          select id, role into known from public.error_people
          where deleted_at is null and public.error_norm(name) = public.error_norm(part)
          order by (role = rr) desc limit 1;
          if known.id is not null then
            per := known.id;
            rr := known.role;
          else
            per := public.error_person_for(part, rr);
          end if;
        end if;
        insert into public.error_responsibles (error_id, role, employee_id, person_id, name, auto)
        values (eid, rr, emp, per,
                coalesce((select name from public.employees where id = emp), (select name from public.error_people where id = per), initcap(lower(trim(part)))),
                true);
      end;
    end if;
  end loop;

  -- erreur du livreur sans autre nom : le chauffeur de la tournée
  if r = 'chauffeur' and coalesce(trim(e.other_resp), '') = '' and coalesce(trim(e.driver), '') <> '' then
    emp := public.error_match_employee(e.driver, 'chauf');
    insert into public.error_responsibles (error_id, role, employee_id, name, auto)
    values (eid, 'chauffeur', emp, coalesce((select name from public.employees where id = emp), initcap(lower(trim(e.driver)))), true);
  end if;
end;
$$;

create or replace function public.error_responsibles_sync()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  perform public.error_derive_responsibles(new.id);
  return null;
end;
$$;

drop trigger if exists delivery_errors_responsibles on public.delivery_errors;
create trigger delivery_errors_responsibles
  after insert or update of picker, other_resp, driver, origin on public.delivery_errors
  for each row execute function public.error_responsibles_sync();

revoke execute on function public.error_derive_responsibles(uuid) from public, anon;
grant execute on function public.error_derive_responsibles(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Reprise de l'existant
do $$
declare x record;
begin
  -- les intégrations commercial et télévendeur d'abord, pour que leurs noms soient connus du répertoire
  for x in select id from public.delivery_errors where deleted_at is null order by (coalesce(origin, '') ilike 'Intégration%' and origin not ilike '%Préparateur%') desc, date loop
    perform public.error_derive_responsibles(x.id);
  end loop;
end $$;

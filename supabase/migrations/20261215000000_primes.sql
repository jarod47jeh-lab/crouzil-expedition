-- =====================================================================
-- Primes mensuelles du dépôt (menu « primes ») : reprise de l'outil
-- « Primes du dépôt ». Calcul dans src/lib/domain/primes.ts.
--   bonus_settings : montants et critères (une seule ligne) ; écriture
--                    réservée à l'administrateur.
--   bonus_people   : métier de chaque collaborateur pour les primes
--                    (ch, ac, pr ou none) quand il diffère de sa fiche.
--   bonus_entries  : remarques du mois par collaborateur et absence
--                    injustifiée.
-- Lecture : menu Primes ; écriture des saisies : éditeur du menu Primes.
-- =====================================================================

create table if not exists public.bonus_settings (
  id smallint primary key default 1 check (id = 1),
  -- objet vide = réglages de départ de l'application
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid
);
insert into public.bonus_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.bonus_people (
  employee_id uuid primary key references public.employees (id) on delete cascade,
  role text not null check (role in ('ch', 'ac', 'pr', 'none')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid
);

create table if not exists public.bonus_entries (
  id uuid primary key default gen_random_uuid(),
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  employee_id uuid not null references public.employees (id) on delete cascade,
  -- métier au moment de la saisie (les critères en dépendent)
  role text not null check (role in ('ch', 'ac', 'pr')),
  -- nombre de remarques par critère : {"cond": 2, "ret": 1}
  counts jsonb not null default '{}'::jsonb,
  unjustified_absence boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid,
  unique (month, employee_id)
);
create index if not exists bonus_entries_month_idx on public.bonus_entries (month);

do $$
declare t text;
begin
  foreach t in array array['bonus_settings', 'bonus_people', 'bonus_entries'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.touch_row()', t || '_touch', t);
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', t || '_audit', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.has_module(''primes''))', t || '_read', t);
  end loop;
  foreach t in array array['bonus_people', 'bonus_entries'] loop
    execute format('create policy %I on public.%I for insert to authenticated with check (public.can_write(''primes''))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.can_write(''primes'')) with check (public.can_write(''primes''))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.can_write(''primes''))', t || '_delete', t);
  end loop;
end $$;

-- réglages : administrateur seulement, et la ligne ne se supprime pas
create policy bonus_settings_insert on public.bonus_settings for insert to authenticated with check (public.is_admin());
create policy bonus_settings_update on public.bonus_settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Historique : rattacher les tables au menu
create or replace function public.table_module(t text)
returns text language sql immutable set search_path = public as $$
  select case
    when t in ('leave_requests', 'day_marks', 'freelance_calls') then 'conges'
    when t in ('repairs', 'repair_photos') then 'reparations'
    when t = 'assets' then 'parc'
    when t in ('delivery_errors', 'delivery_volumes', 'error_justifications') then 'erreurs'
    when t = 'journal_entries' then 'journal'
    when t in ('employees', 'equipment_items', 'equipment_issues', 'qualification_types', 'qualifications') then 'equipe'
    when t = 'clients' then 'clients'
    when t = 'delivery_notes' then 'remontees'
    when t = 'tasks' then 'taches'
    when t in ('bonus_people', 'bonus_entries') then 'primes'
    else 'admin'
  end;
$$;

-- =====================================================================
-- Demandes d'achat : devis, réparations, matériel, tenues, travaux.
--
-- Lecture : menu « achats ». Saisie : administrateurs et éditeurs ayant ce menu.
-- Accord : seulement les personnes désignées dans purchase_settings, jamais sur
-- leur propre demande. Les colonnes d'état et de décision ne sont pas modifiables
-- directement (droits par colonne) : elles passent par les fonctions purchase_*().
-- =====================================================================

create table if not exists public.purchase_settings (
  id integer primary key default 1 check (id = 1),
  approvers uuid[] not null default '{}'
);
insert into public.purchase_settings (id) values (1) on conflict do nothing;

create table if not exists public.purchase_requests (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 160),
  kind text not null default 'materiel' check (kind in ('reparation', 'materiel', 'vehicule', 'tenue', 'travaux', 'autre')),
  reason text not null check (length(trim(reason)) between 1 and 4000),
  urgency text not null default 'Normal' check (urgency in ('Bloquant', 'Urgent', 'Normal')),
  -- montant estimé HT ; remplacé par celui du devis retenu à l'envoi
  amount numeric check (amount >= 0),
  needed_by date,
  asset_id uuid references public.assets (id) on delete set null,
  repair_id uuid references public.repairs (id) on delete set null,
  status text not null default 'draft' check (status in ('draft', 'pending', 'question', 'approved', 'refused', 'ordered', 'done')),
  submitted_at timestamptz,
  submitted_by uuid,
  submitted_by_name text,
  decided_at timestamptz,
  decided_by uuid,
  decided_by_name text,
  decision_note text,
  approved_amount numeric,
  final_amount numeric check (final_amount >= 0),
  closed_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid,
  deleted_at timestamptz
);
create index if not exists purchase_requests_status_idx on public.purchase_requests (status);
create index if not exists purchase_requests_repair_idx on public.purchase_requests (repair_id);
create index if not exists purchase_requests_asset_idx on public.purchase_requests (asset_id);

create table if not exists public.purchase_quotes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.purchase_requests (id) on delete cascade,
  -- fournisseur (« name » : c'est le libellé repris par l'historique)
  name text not null check (length(trim(name)) between 1 and 160),
  amount numeric not null check (amount >= 0),
  delay text,
  note text,
  chosen boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz,
  updated_by uuid
);
create index if not exists purchase_quotes_request_idx on public.purchase_quotes (request_id);
create unique index if not exists purchase_quotes_chosen_idx on public.purchase_quotes (request_id) where chosen;

create table if not exists public.purchase_files (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.purchase_requests (id) on delete cascade,
  quote_id uuid references public.purchase_quotes (id) on delete cascade,
  path text not null unique,
  name text not null check (length(name) between 1 and 200),
  mime text,
  size integer,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  check (split_part(path, '/', 1) = request_id::text)
);
create index if not exists purchase_files_request_idx on public.purchase_files (request_id);

create table if not exists public.purchase_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.purchase_requests (id) on delete cascade,
  kind text not null default 'msg' check (kind in ('msg', 'event')),
  author uuid references public.members (id) on delete set null,
  author_name text not null,
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists purchase_events_request_idx on public.purchase_events (request_id, created_at);

-- ---------------------------------------------------------------------
-- Outils
-- ---------------------------------------------------------------------
create or replace function public.purchase_is_approver(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m, public.purchase_settings s
    where s.id = 1 and m.id = p and m.id = any (s.approvers) and m.active and m.role <> 'sales'
      and (m.role = 'admin' or m.modules is null or 'achats' = any (m.modules)));
$$;

-- Le contenu n'est modifiable qu'avant l'envoi, ou quand la direction l'a renvoyé
create or replace function public.purchase_editable(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_write('achats') and exists (select 1 from public.purchase_requests
    where id = p_id and deleted_at is null and status in ('draft', 'question', 'refused'));
$$;

create or replace function public.purchase_can_attach(p_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select (public.can_write('achats') or public.purchase_is_approver(auth.uid()))
    and exists (select 1 from public.purchase_requests where id::text = split_part(p_path, '/', 1) and deleted_at is null);
$$;

create or replace function public.purchase_can_detach(p_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.purchase_requests where id::text = split_part(p_path, '/', 1) and public.purchase_editable(id));
$$;

create or replace function public.purchase_event(p_id uuid, p_kind text, p_body text)
returns void language sql security definer set search_path = public as $$
  insert into public.purchase_events (request_id, kind, author, author_name, body)
  values (p_id, p_kind, auth.uid(), public.field_name(auth.uid()), left(trim(p_body), 2000));
$$;

create or replace function public.purchase_lock()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.status not in ('draft', 'question', 'refused')
     and (new.title, new.kind, new.reason, new.urgency, new.amount, new.needed_by, new.asset_id, new.repair_id)
         is distinct from (old.title, old.kind, old.reason, old.urgency, old.amount, old.needed_by, old.asset_id, old.repair_id)
     -- la suppression d'un véhicule ou d'une réparation vide le lien, sans changer la demande
     and not ((new.title, new.kind, new.reason, new.urgency, new.amount, new.needed_by) is not distinct from (old.title, old.kind, old.reason, old.urgency, old.amount, old.needed_by)
              and (new.asset_id is null or new.asset_id is not distinct from old.asset_id)
              and (new.repair_id is null or new.repair_id is not distinct from old.repair_id)) then
    raise exception 'Cette demande est déjà envoyée : reprenez-la pour la modifier.';
  end if;
  -- une demande en cours ou acceptée compte dans le budget : elle ne disparaît pas sur un clic
  if old.deleted_at is null and new.deleted_at is not null and old.status not in ('draft', 'question', 'refused') and not public.is_admin() then
    raise exception 'Une demande envoyée ou acceptée ne peut être supprimée que par un administrateur.';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['purchase_settings', 'purchase_requests', 'purchase_quotes', 'purchase_files', 'purchase_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.has_module(''achats''))', t || '_read', t);
  end loop;
end $$;

grant insert (title, kind, reason, urgency, amount, needed_by, asset_id, repair_id) on public.purchase_requests to authenticated;
grant update (title, kind, reason, urgency, amount, needed_by, asset_id, repair_id, deleted_at) on public.purchase_requests to authenticated;
grant delete on public.purchase_requests to authenticated;
grant insert (request_id, name, amount, delay, note) on public.purchase_quotes to authenticated;
grant update (name, amount, delay, note) on public.purchase_quotes to authenticated;
grant delete on public.purchase_quotes to authenticated;
grant insert (request_id, quote_id, path, name, mime, size) on public.purchase_files to authenticated;
grant delete on public.purchase_files to authenticated;

drop policy if exists purchase_requests_insert on public.purchase_requests;
drop policy if exists purchase_requests_update on public.purchase_requests;
drop policy if exists purchase_requests_delete on public.purchase_requests;
create policy purchase_requests_insert on public.purchase_requests for insert to authenticated with check (public.can_write('achats'));
create policy purchase_requests_update on public.purchase_requests for update to authenticated using (public.can_write('achats')) with check (public.can_write('achats'));
create policy purchase_requests_delete on public.purchase_requests for delete to authenticated using (public.is_admin() and deleted_at is not null);

drop policy if exists purchase_quotes_insert on public.purchase_quotes;
drop policy if exists purchase_quotes_update on public.purchase_quotes;
drop policy if exists purchase_quotes_delete on public.purchase_quotes;
create policy purchase_quotes_insert on public.purchase_quotes for insert to authenticated with check (public.purchase_editable(request_id));
create policy purchase_quotes_update on public.purchase_quotes for update to authenticated using (public.purchase_editable(request_id)) with check (public.purchase_editable(request_id));
create policy purchase_quotes_delete on public.purchase_quotes for delete to authenticated using (public.purchase_editable(request_id));

drop policy if exists purchase_files_insert on public.purchase_files;
drop policy if exists purchase_files_delete on public.purchase_files;
-- une facture ou un bon de livraison s'ajoute aussi après l'accord ; un fichier de devis, non
create policy purchase_files_insert on public.purchase_files for insert to authenticated
  with check (public.purchase_can_attach(path) and (quote_id is null or (public.purchase_editable(request_id)
    and exists (select 1 from public.purchase_quotes q where q.id = quote_id and q.request_id = purchase_files.request_id))));
create policy purchase_files_delete on public.purchase_files for delete to authenticated using (public.purchase_editable(request_id));

drop trigger if exists purchase_requests_lock on public.purchase_requests;
create trigger purchase_requests_lock before update on public.purchase_requests for each row execute function public.purchase_lock();
drop trigger if exists purchase_requests_touch on public.purchase_requests;
create trigger purchase_requests_touch before insert or update on public.purchase_requests for each row execute function public.touch_row();
drop trigger if exists purchase_quotes_touch on public.purchase_quotes;
create trigger purchase_quotes_touch before insert or update on public.purchase_quotes for each row execute function public.touch_row();
drop trigger if exists purchase_requests_audit on public.purchase_requests;
create trigger purchase_requests_audit after insert or update or delete on public.purchase_requests for each row execute function public.audit_row();
drop trigger if exists purchase_quotes_audit on public.purchase_quotes;
create trigger purchase_quotes_audit after insert or update or delete on public.purchase_quotes for each row execute function public.audit_row();
drop trigger if exists purchase_files_audit on public.purchase_files;
create trigger purchase_files_audit after insert or update or delete on public.purchase_files for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- Actions
-- ---------------------------------------------------------------------
create or replace function public.purchase_choose_quote(p_quote uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_req uuid;
begin
  select request_id into v_req from public.purchase_quotes where id = p_quote;
  if v_req is null or not public.purchase_editable(v_req) then raise exception 'Ce devis ne peut plus être changé.'; end if;
  perform 1 from public.purchase_requests where id = v_req for update;
  update public.purchase_quotes set chosen = false where request_id = v_req and chosen and id <> p_quote;
  update public.purchase_quotes set chosen = true where id = p_quote and not chosen;
end;
$$;

create or replace function public.purchase_submit(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_amount numeric; r public.purchase_requests;
begin
  select * into r from public.purchase_requests where id = p_id for update;
  if not public.purchase_editable(p_id) then raise exception 'Cette demande ne peut pas être envoyée.'; end if;
  if not exists (select 1 from public.members m where public.purchase_is_approver(m.id) and m.id <> auth.uid() and m.id is distinct from r.created_by) then
    raise exception 'Personne n''est désigné pour donner l''accord. Un administrateur doit le régler dans Demandes d''achat.';
  end if;
  v_amount := coalesce((select amount from public.purchase_quotes where request_id = p_id and chosen), r.amount);
  if v_amount is null then raise exception 'Indiquez un montant, ou retenez un devis.'; end if;
  update public.purchase_requests set status = 'pending', amount = v_amount, submitted_at = clock_timestamp(), submitted_by = auth.uid(),
    submitted_by_name = public.field_name(auth.uid()), decided_at = null, decided_by = null, decided_by_name = null, decision_note = null, approved_amount = null
  where id = p_id;
  perform public.purchase_event(p_id, 'event', 'Demande envoyée à la direction');
end;
$$;

create or replace function public.purchase_withdraw(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_write('achats') then raise exception 'Accès refusé.'; end if;
  update public.purchase_requests set status = 'draft' where id = p_id and status = 'pending' and deleted_at is null;
  if not found then raise exception 'La direction a déjà répondu à cette demande.'; end if;
  perform public.purchase_event(p_id, 'event', 'Demande reprise pour modification');
end;
$$;

-- p_seen : envoi que la personne a sous les yeux ; si la demande a été reprise et renvoyée entre-temps, on refuse
create or replace function public.purchase_decide(p_id uuid, p_decision text, p_note text, p_seen timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare r public.purchase_requests; v_note text := nullif(left(trim(p_note), 1500), '');
begin
  if not public.purchase_is_approver(auth.uid()) then raise exception 'Réservé aux personnes désignées pour donner l''accord.'; end if;
  if p_decision not in ('approved', 'refused', 'question') then raise exception 'Décision inconnue.'; end if;
  if p_decision <> 'approved' and v_note is null then raise exception 'Expliquez votre réponse en quelques mots.'; end if;
  select * into r from public.purchase_requests where id = p_id and deleted_at is null for update;
  if not found or r.status <> 'pending' then raise exception 'Cette demande n''attend plus de réponse.'; end if;
  if auth.uid() in (r.submitted_by, r.created_by) then raise exception 'Vous ne pouvez pas répondre à votre propre demande.'; end if;
  if date_trunc('milliseconds', r.submitted_at) is distinct from date_trunc('milliseconds', p_seen) then raise exception 'La demande a changé : relisez-la avant de répondre.'; end if;
  update public.purchase_requests set status = p_decision, decided_at = now(), decided_by = auth.uid(), decided_by_name = public.field_name(auth.uid()),
    decision_note = v_note, approved_amount = case when p_decision = 'approved' then amount end
  where id = p_id;
  perform public.purchase_event(p_id, 'event', case p_decision when 'approved' then 'Demande acceptée' when 'refused' then 'Demande refusée' else 'Précision demandée' end || coalesce(' : ' || v_note, ''));
end;
$$;

-- Après l'accord : commandé, puis réglé avec le montant réel. Le retour en arrière corrige une erreur de clic.
create or replace function public.purchase_advance(p_id uuid, p_to text, p_amount numeric default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_write('achats') then raise exception 'Accès refusé.'; end if;
  if p_to not in ('approved', 'ordered', 'done') then raise exception 'Étape inconnue.'; end if;
  if p_to = 'done' and p_amount is null then raise exception 'Indiquez le montant réglé.'; end if;
  update public.purchase_requests set status = p_to, final_amount = case when p_to = 'done' then p_amount end, closed_on = case when p_to = 'done' then (now() at time zone 'Europe/Paris')::date end
  where id = p_id and status in ('approved', 'ordered', 'done') and status <> p_to and deleted_at is null;
  if not found then raise exception 'Cette demande n''a pas encore été acceptée.'; end if;
  perform public.purchase_event(p_id, 'event', case p_to when 'approved' then 'Revenue à « Acceptée »' when 'ordered' then 'Commande passée' else 'Réglée' end);
end;
$$;

create or replace function public.purchase_comment(p_id uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.can_write('achats') or public.purchase_is_approver(auth.uid())) then raise exception 'Accès refusé.'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Le message est vide.'; end if;
  if not exists (select 1 from public.purchase_requests where id = p_id and deleted_at is null) then raise exception 'Demande introuvable.'; end if;
  perform public.purchase_event(p_id, 'msg', p_body);
end;
$$;

create or replace function public.purchase_save_approvers(p_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Réservé aux administrateurs.'; end if;
  update public.purchase_settings set approvers = array(
    select m.id from public.members m where m.id = any (p_ids) and m.active and m.role <> 'sales' and (m.role = 'admin' or m.modules is null or 'achats' = any (m.modules)))
  where id = 1;
end;
$$;

-- Ce qui m'attend : à décider si je donne l'accord, à préciser si c'est ma demande
create or replace function public.purchase_badge()
returns integer language sql stable security definer set search_path = public as $$
  select case when public.has_module('achats') then (select count(*)::int from public.purchase_requests
    where deleted_at is null and (
      (status = 'pending' and public.purchase_is_approver(auth.uid()) and auth.uid() is distinct from submitted_by and auth.uid() is distinct from created_by)
      or (status = 'question' and auth.uid() in (submitted_by, created_by)))) else 0 end;
$$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'purchase\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  -- les trois premières servent dans les règles d'accès des tables et du stockage
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('purchase_editable', 'purchase_can_attach', 'purchase_can_detach', 'purchase_choose_quote', 'purchase_submit', 'purchase_withdraw',
      'purchase_decide', 'purchase_advance', 'purchase_comment', 'purchase_save_approvers', 'purchase_badge') loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Pièces jointes (stockage privé, 20 Mo par fichier)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('purchase-files', 'purchase-files', false, 20971520, array[
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.oasis.opendocument.text', 'application/vnd.oasis.opendocument.spreadsheet'])
on conflict (id) do nothing;
drop policy if exists purchase_files_read on storage.objects;
drop policy if exists purchase_files_write on storage.objects;
drop policy if exists purchase_files_remove on storage.objects;
create policy purchase_files_read on storage.objects for select to authenticated using (bucket_id = 'purchase-files' and public.has_module('achats'));
create policy purchase_files_write on storage.objects for insert to authenticated with check (bucket_id = 'purchase-files' and public.purchase_can_attach(name));
create policy purchase_files_remove on storage.objects for delete to authenticated using (bucket_id = 'purchase-files' and public.purchase_can_detach(name));

-- ---------------------------------------------------------------------
-- Historique et corbeille
-- ---------------------------------------------------------------------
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
    when t = 'field_reports' then 'terrain'
    when t in ('purchase_requests', 'purchase_quotes', 'purchase_files') then 'achats'
    else 'admin'
  end;
$$;

create or replace view public.trash
with (security_invoker = true)
as
  select 'employees'::text as table_name, id, name as label, deleted_at, updated_by from public.employees where deleted_at is not null
  union all select 'leave_requests', id, type || ' du ' || to_char(start_date, 'DD/MM/YYYY'), deleted_at, updated_by from public.leave_requests where deleted_at is not null
  union all select 'assets', id, name, deleted_at, updated_by from public.assets where deleted_at is not null
  union all select 'repairs', id, label, deleted_at, updated_by from public.repairs where deleted_at is not null
  union all select 'clients', id, name, deleted_at, updated_by from public.clients where deleted_at is not null
  union all select 'delivery_errors', id, client_name || ' (' || to_char(date, 'DD/MM/YYYY') || ')', deleted_at, updated_by from public.delivery_errors where deleted_at is not null
  union all select 'journal_entries', id, left(body, 80), deleted_at, updated_by from public.journal_entries where deleted_at is not null
  union all select 'announcements', id, left(body, 80), deleted_at, updated_by from public.announcements where deleted_at is not null
  union all select 'delivery_notes', id, coalesce(client_name || ' : ', '') || left(body, 70), deleted_at, updated_by from public.delivery_notes where deleted_at is not null
  union all select 'tasks', id, left(title, 80), deleted_at, updated_by from public.tasks where deleted_at is not null
  union all select 'equipment_items', id, name, deleted_at, updated_by from public.equipment_items where deleted_at is not null
  union all select 'equipment_issues', i.id, coalesce(it.name, 'Dotation') || ' · ' || coalesce(e.name, ''), i.deleted_at, i.updated_by
    from public.equipment_issues i left join public.equipment_items it on it.id = i.item_id left join public.employees e on e.id = i.employee_id
    where i.deleted_at is not null
  union all select 'qualification_types', id, name, deleted_at, updated_by from public.qualification_types where deleted_at is not null
  union all select 'qualifications', q.id, coalesce(t.name, 'Qualification') || ' · ' || coalesce(e.name, ''), q.deleted_at, q.updated_by
    from public.qualifications q left join public.qualification_types t on t.id = q.type_id left join public.employees e on e.id = q.employee_id
    where q.deleted_at is not null
  union all select 'purchase_requests', id, left(title, 80), deleted_at, updated_by from public.purchase_requests where deleted_at is not null;

create or replace function public.purge_trash(days integer default 30)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  t text;
  n integer := 0;
  c integer;
begin
  if session_user not in ('postgres', 'supabase_admin') and not public.is_admin() then
    raise exception 'forbidden';
  end if;
  foreach t in array array['purchase_requests', 'leave_requests', 'repairs', 'delivery_errors', 'journal_entries', 'announcements', 'delivery_notes', 'tasks', 'equipment_issues', 'equipment_items', 'qualifications', 'qualification_types', 'clients', 'assets', 'employees'] loop
    execute format('delete from public.%I where deleted_at < now() - make_interval(days => $1)', t) using days;
    get diagnostics c = row_count;
    n := n + c;
  end loop;
  return n;
end;
$$;

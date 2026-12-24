-- =====================================================================
-- Remontées terrain : l'outil des commerciaux.
--
-- 1. Rôle « Commercial » (sales) : il ne voit QUE les remontées terrain.
--    is_member() l'exclut, donc toute table protégée par is_member(),
--    has_module() ou can_write() lui est fermée, y compris les futures.
-- 2. Les tables field_* n'ont aucune règle d'accès : on ne les lit et on ne
--    les écrit que par les fonctions field_*(), qui contrôlent les droits.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Rôle Commercial
-- ---------------------------------------------------------------------
alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check
  check (role in ('admin', 'editor', 'contributor', 'reader', 'sales'));

create or replace function public.is_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m where m.id = auth.uid() and m.active and m.role <> 'sales');
$$;

create or replace function public.has_module(m text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.members
    where id = auth.uid() and active
      and case when role = 'sales' then m = 'terrain'
               else role = 'admin' or modules is null or m = any (modules) end
  );
$$;

-- Un commercial lit sa propre fiche de compte, pas celles des autres
drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated
  using (public.is_member() or id = auth.uid());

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
    else 'admin'
  end;
$$;

-- L'historique contient l'ancien et le nouveau contenu des lignes : jamais pour un commercial
drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated
  using (public.is_admin() or (public.is_member() and table_name <> 'settings' and public.has_module(public.table_module(table_name))));

-- ---------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------
create table if not exists public.field_settings (
  id integer primary key default 1 check (id = 1),
  -- catégorie -> compte qui la reçoit
  routes jsonb not null default '{}'::jsonb,
  -- comptes prévenus quand un ticket urgent dépasse le délai
  direction uuid[] not null default '{}',
  urgent_minutes integer not null default 60 check (urgent_minutes between 5 and 1440)
);
insert into public.field_settings (id) values (1) on conflict do nothing;

create table if not exists public.field_reports (
  -- identifiant choisi par le téléphone : un renvoi après coupure ne crée pas de doublon
  id uuid primary key,
  category text not null check (category in ('cmd', 'stk', 'con', 'cli', 'aut')),
  client_id uuid references public.clients (id) on delete set null,
  client_name text not null check (length(client_name) between 1 and 160),
  urgent boolean not null default false,
  status text not null default 'new' check (status in ('new', 'seen', 'doing', 'done')),
  author uuid references public.members (id) on delete set null,
  author_name text not null,
  assignee uuid references public.members (id) on delete set null,
  assignee_name text,
  -- heure de saisie sur le téléphone (peut précéder created_at si hors réseau)
  written_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  taken_at timestamptz,
  closed_at timestamptz,
  escalated_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists field_reports_created_idx on public.field_reports (created_at desc);
create index if not exists field_reports_open_idx on public.field_reports (created_at) where status in ('new', 'seen') and urgent;

create table if not exists public.field_messages (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.field_reports (id) on delete cascade,
  kind text not null default 'msg' check (kind in ('msg', 'event')),
  author uuid references public.members (id) on delete set null,
  author_name text not null,
  body text not null check (length(body) <= 2000),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists field_messages_report_idx on public.field_messages (report_id, created_at);

create table if not exists public.field_photos (
  path text primary key,
  report_id uuid not null references public.field_reports (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists field_photos_report_idx on public.field_photos (report_id);

create table if not exists public.field_broadcasts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('Rupture', 'Retard de tournée', 'Information')),
  body text not null check (length(body) between 1 and 1000),
  author uuid references public.members (id) on delete set null,
  author_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.field_notifications (
  id bigint generated always as identity primary key,
  member_id uuid not null references public.members (id) on delete cascade,
  report_id uuid references public.field_reports (id) on delete cascade,
  broadcast_id uuid references public.field_broadcasts (id) on delete cascade,
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  -- pris par le serveur pour l'envoi sur le téléphone ou par e-mail
  sent_at timestamptz
);
create index if not exists field_notifications_member_idx on public.field_notifications (member_id, created_at desc);
create index if not exists field_notifications_todo_idx on public.field_notifications (created_at) where sent_at is null;

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  member_id uuid not null references public.members (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_member_idx on public.push_subscriptions (member_id);

do $$
declare t text;
begin
  foreach t in array array['field_settings', 'field_reports', 'field_messages', 'field_photos', 'field_broadcasts', 'field_notifications', 'push_subscriptions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

drop trigger if exists field_reports_audit on public.field_reports;
create trigger field_reports_audit after insert or update or delete on public.field_reports
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- 3. Outils internes (non appelables depuis l'interface)
-- ---------------------------------------------------------------------
create or replace function public.field_name(p uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(trim(full_name), ''), split_part(email, '@', 1)) from public.members where id = p;
$$;

-- Comptes qui traitent les remontées : administrateurs, et éditeurs ayant ce menu
create or replace function public.field_is_staff(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where id = p and active
    and (role = 'admin' or (role = 'editor' and (modules is null or 'terrain' = any (modules)))));
$$;

create or replace function public.field_notify(p_to uuid[], p_report uuid, p_broadcast uuid, p_title text, p_body text)
returns void language sql security definer set search_path = public as $$
  insert into public.field_notifications (member_id, report_id, broadcast_id, title, body)
  select distinct m.id, p_report, p_broadcast, left(p_title, 120), left(p_body, 240)
  from public.members m
  where m.id = any (p_to) and m.active and m.id is distinct from auth.uid();
$$;

create or replace function public.field_event(p_report uuid, p_body text)
returns void language sql security definer set search_path = public as $$
  insert into public.field_messages (report_id, kind, author, author_name, body)
  values (p_report, 'event', auth.uid(), coalesce(public.field_name(auth.uid()), 'Espace Expédition'), p_body);
$$;

create or replace function public.field_cat(c text)
returns text language sql immutable set search_path = public as $$
  select case c when 'cmd' then 'Erreur commande' when 'stk' then 'Stock' when 'con' then 'Concurrence' when 'cli' then 'Mise à jour client' else 'Autre remarque' end;
$$;

-- ---------------------------------------------------------------------
-- 4. Actions
-- ---------------------------------------------------------------------

-- Nouvelle remontée. Renvoyer deux fois le même identifiant est sans effet.
create or replace function public.field_create(
  p_id uuid, p_category text, p_client_id uuid, p_client_name text, p_urgent boolean, p_body text, p_written_at timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_to uuid;
  v_name text;
  v_author uuid;
begin
  if not (public.has_module('terrain') and (public.my_role() = 'sales' or public.field_is_staff(v_me))) then
    raise exception 'Vous n''avez pas le droit d''envoyer une remontée.';
  end if;
  select author into v_author from public.field_reports where id = p_id;
  if found then
    if v_author is distinct from v_me then raise exception 'Identifiant déjà utilisé.'; end if;
    return;
  end if;
  if p_client_id is not null then
    select name into v_name from public.clients where id = p_client_id and deleted_at is null;
  end if;
  v_name := coalesce(v_name, nullif(trim(p_client_name), ''));
  if v_name is null then raise exception 'Choisissez un client.'; end if;

  select (routes ->> p_category)::uuid into v_to from public.field_settings where id = 1;
  if v_to is not null and not public.field_is_staff(v_to) then v_to := null; end if;

  insert into public.field_reports (id, category, client_id, client_name, urgent, author, author_name, assignee, assignee_name, written_at)
  values (p_id, p_category, (select id from public.clients where id = p_client_id), left(v_name, 160), coalesce(p_urgent, false), v_me, public.field_name(v_me),
          v_to, public.field_name(v_to), least(coalesce(p_written_at, now()), now()));
  if nullif(trim(p_body), '') is not null then
    insert into public.field_messages (report_id, author, author_name, body)
    values (p_id, v_me, public.field_name(v_me), left(trim(p_body), 2000));
  end if;
  -- sans destinataire réglé, tous les administrateurs sont prévenus : rien ne se perd
  perform public.field_notify(
    case when v_to is not null then array[v_to] else array(select id from public.members where role = 'admin' and active) end,
    p_id, null,
    case when p_urgent then 'Urgent : ' else '' end || public.field_cat(p_category),
    left(v_name, 160) || ', par ' || public.field_name(v_me));
end;
$$;

-- Le dépôt ouvre la remontée : « Vu »
create or replace function public.field_open(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_module('terrain') then raise exception 'Accès refusé.'; end if;
  update public.field_notifications set read_at = now() where member_id = auth.uid() and report_id = p_id and read_at is null;
  -- « Vu » = vu par la personne chargée du ticket (ou par n'importe quel responsable s'il n'y en a pas)
  if public.field_is_staff(auth.uid()) then
    update public.field_reports set status = 'seen', updated_at = now()
    where id = p_id and status = 'new' and author is distinct from auth.uid() and (assignee is null or assignee = auth.uid());
  end if;
end;
$$;

create or replace function public.field_take(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.field_reports;
begin
  if not public.field_is_staff(auth.uid()) then raise exception 'Réservé aux responsables.'; end if;
  update public.field_reports
     set status = 'doing', taken_at = now(), assignee = auth.uid(), assignee_name = public.field_name(auth.uid()), updated_at = now()
   where id = p_id and status in ('new', 'seen') returning * into r;
  if not found then raise exception 'Cette remontée est déjà prise en charge.'; end if;
  perform public.field_event(p_id, r.assignee_name || ' a pris en charge');
  perform public.field_notify(array[r.author], p_id, null, 'Prise en charge', r.client_name || ' : ' || r.assignee_name || ' s''en occupe.');
end;
$$;

create or replace function public.field_assign(p_id uuid, p_to uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.field_reports;
begin
  if not public.field_is_staff(auth.uid()) then raise exception 'Réservé aux responsables.'; end if;
  if not public.field_is_staff(p_to) then raise exception 'Cette personne ne traite pas les remontées.'; end if;
  -- la nouvelle personne doit prendre en charge à son tour
  update public.field_reports
     set assignee = p_to, assignee_name = public.field_name(p_to), status = case when p_to = auth.uid() then status when status = 'doing' then 'seen' else status end, updated_at = now()
   where id = p_id and status <> 'done' and assignee is distinct from p_to returning * into r;
  if not found then return; end if;
  perform public.field_event(p_id, 'Transmis à ' || r.assignee_name);
  perform public.field_notify(array[p_to], p_id, null, case when r.urgent then 'Urgent : ' else '' end || 'remontée transmise', r.client_name || ', par ' || r.author_name);
  perform public.field_notify(array_remove(array[r.author], p_to), p_id, null, 'Remontée transmise', r.client_name || ' : suivie par ' || r.assignee_name);
end;
$$;

create or replace function public.field_reply(p_msg uuid, p_id uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.field_reports; v text := left(trim(p_body), 2000);
begin
  if not (public.my_role() = 'sales' or public.field_is_staff(auth.uid())) then raise exception 'Accès refusé.'; end if;
  if coalesce(v, '') = '' then raise exception 'Le message est vide.'; end if;
  select * into r from public.field_reports where id = p_id for update;
  if not found then raise exception 'Remontée introuvable.'; end if;
  if exists (select 1 from public.field_messages where id = p_msg) then return; end if;
  if r.status = 'done' then raise exception 'Cette remontée est close.'; end if;
  insert into public.field_messages (id, report_id, author, author_name, body) values (p_msg, p_id, auth.uid(), public.field_name(auth.uid()), v);
  update public.field_reports
     set updated_at = now(), status = case when status = 'new' and public.field_is_staff(auth.uid()) then 'seen' else status end
   where id = p_id;
  perform public.field_notify(array[r.author, r.assignee], p_id, null, public.field_name(auth.uid()) || ' a répondu', r.client_name || ' : ' || v);
end;
$$;

create or replace function public.field_close(p_id uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.field_reports; v text := left(trim(p_body), 1500);
begin
  if not public.field_is_staff(auth.uid()) then raise exception 'Réservé aux responsables.'; end if;
  if coalesce(v, '') = '' then raise exception 'Indiquez ce qui a été fait.'; end if;
  update public.field_reports set status = 'done', closed_at = now(), updated_at = now() where id = p_id and status <> 'done' returning * into r;
  if not found then raise exception 'Cette remontée est déjà close.'; end if;
  perform public.field_event(p_id, 'Résolu : ' || v);
  perform public.field_notify(array[r.author, r.assignee], p_id, null, 'Résolu', r.client_name || ' : ' || v);
end;
$$;

-- Photo déjà déposée dans le stockage sous <id de la remontée>/<fichier>
create or replace function public.field_can_attach(p_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.field_reports r
    where r.id::text = split_part(p_path, '/', 1) and public.has_module('terrain')
      and (r.author = auth.uid() or public.field_is_staff(auth.uid())));
$$;
create or replace function public.field_add_photo(p_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.field_can_attach(p_path) then raise exception 'Accès refusé.'; end if;
  insert into public.field_photos (path, report_id) values (p_path, split_part(p_path, '/', 1)::uuid) on conflict do nothing;
end;
$$;

create or replace function public.field_send_info(p_kind text, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.field_is_staff(auth.uid()) then raise exception 'Réservé aux responsables.'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Le message est vide.'; end if;
  insert into public.field_broadcasts (kind, body, author, author_name)
  values (p_kind, left(trim(p_body), 1000), auth.uid(), public.field_name(auth.uid())) returning id into v_id;
  perform public.field_notify(array(select id from public.members where role = 'sales' and active), null, v_id, p_kind, trim(p_body));
end;
$$;

create or replace function public.field_read_all()
returns void language sql security definer set search_path = public as $$
  update public.field_notifications set read_at = now() where member_id = auth.uid() and read_at is null;
$$;

create or replace function public.field_save_settings(p_routes jsonb, p_direction uuid[], p_minutes integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Réservé aux administrateurs.'; end if;
  update public.field_settings set
    routes = (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each_text(p_routes) as t(k, v)
              where k in ('cmd', 'stk', 'con', 'cli', 'aut') and public.field_is_staff(nullif(v, '')::uuid)),
    direction = array(select x from unnest(p_direction) x where public.field_is_staff(x)),
    urgent_minutes = p_minutes
  where id = 1;
end;
$$;

create or replace function public.field_subscribe(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_module('terrain') then raise exception 'Accès refusé.'; end if;
  if p_endpoint !~ '^https://' then raise exception 'Adresse invalide.'; end if;
  -- un téléphone partagé reçoit les notifications du dernier compte connecté
  insert into public.push_subscriptions (endpoint, member_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;
create or replace function public.field_unsubscribe(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and member_id = auth.uid();
$$;

-- ---------------------------------------------------------------------
-- 5. Lecture : tout l'écran en un appel
-- ---------------------------------------------------------------------
create or replace function public.field_feed(p_limit integer default 500)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_staff boolean := public.field_is_staff(auth.uid());
begin
  if not public.has_module('terrain') then raise exception 'Accès refusé.'; end if;
  return jsonb_build_object(
    'now', now(),
    'me', jsonb_build_object('id', auth.uid(), 'name', public.field_name(auth.uid()), 'staff', v_staff, 'admin', public.is_admin()),
    'minutes', (select urgent_minutes from public.field_settings where id = 1),
    'routes', (select coalesce(jsonb_object_agg(k, public.field_name(v::uuid)), '{}'::jsonb) from public.field_settings s, jsonb_each_text(s.routes) as t(k, v) where public.field_is_staff(v::uuid)),
    'settings', case when public.is_admin() then (select to_jsonb(s) from public.field_settings s where id = 1) end,
    'staff', case when v_staff then (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', public.field_name(id)) order by public.field_name(id)), '[]'::jsonb) from public.members where public.field_is_staff(id)) else '[]'::jsonb end,
    -- nom et tournée seulement : ni contact, ni notes internes
    'clients', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]'::jsonb) from public.clients where deleted_at is null),
    'reports', (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object(
        'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'author', m.author, 'author_name', m.author_name, 'body', m.body, 'created_at', m.created_at) order by m.created_at, m.id), '[]'::jsonb) from public.field_messages m where m.report_id = r.id),
        'photos', (select coalesce(jsonb_agg(p.path order by p.path), '[]'::jsonb) from public.field_photos p where p.report_id = r.id)
      ) order by r.created_at desc), '[]'::jsonb)
      from (select * from public.field_reports order by (status <> 'done') desc, created_at desc limit least(p_limit, 2000)) r),
    'infos', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'body', b.body, 'author_name', b.author_name, 'created_at', b.created_at,
        'sent', (select count(*) from public.field_notifications n where n.broadcast_id = b.id),
        'read', (select count(*) from public.field_notifications n where n.broadcast_id = b.id and n.read_at is not null)) order by b.created_at desc), '[]'::jsonb)
      from (select * from public.field_broadcasts order by created_at desc limit 40) b),
    'notifications', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'report_id', n.report_id, 'broadcast_id', n.broadcast_id, 'title', n.title, 'body', n.body, 'created_at', n.created_at, 'read', n.read_at is not null) order by n.id desc), '[]'::jsonb)
      from (select * from public.field_notifications where member_id = auth.uid() order by id desc limit 60) n)
  );
end;
$$;

create or replace function public.field_badge()
returns integer language sql stable security definer set search_path = public as $$
  select case when public.field_is_staff(auth.uid())
    then (select count(*)::int from public.field_reports where status in ('new', 'seen') and (assignee is null or assignee = auth.uid())) else 0 end;
$$;

-- ---------------------------------------------------------------------
-- 6. Relance et envoi : réservés au serveur
-- ---------------------------------------------------------------------

-- Ticket urgent toujours pas pris en charge après le délai : la direction est prévenue, une seule fois
create or replace function public.field_escalate()
returns integer language plpgsql security definer set search_path = public as $$
declare s public.field_settings; r public.field_reports; n integer := 0;
begin
  select * into s from public.field_settings where id = 1;
  for r in
    update public.field_reports set escalated_at = now(), updated_at = now()
    where urgent and status in ('new', 'seen') and escalated_at is null and created_at < now() - make_interval(mins => s.urgent_minutes)
    returning *
  loop
    n := n + 1;
    insert into public.field_messages (report_id, kind, author_name, body)
    values (r.id, 'event', 'Espace Expédition', case when cardinality(s.direction) > 0 then 'Délai dépassé : direction prévenue' else 'Délai dépassé' end);
    perform public.field_notify(s.direction || array[r.assignee, r.author], r.id, null, 'Délai dépassé', r.client_name || ' : urgent non pris en charge depuis ' || s.urgent_minutes || ' min');
  end loop;
  return n;
end;
$$;

-- Réserve les notifications à envoyer : deux serveurs en parallèle n'envoient jamais la même
create or replace function public.field_claim_notifications()
returns table (id bigint, email text, report_id uuid, title text, body text, subs jsonb)
language sql security definer set search_path = public as $$
  with c as (
    update public.field_notifications n set sent_at = now()
    where n.id in (select x.id from public.field_notifications x where x.sent_at is null and x.created_at > now() - interval '6 hours' order by x.id limit 200 for update skip locked)
    returning n.*
  )
  select c.id, m.email, c.report_id, c.title, c.body,
    (select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'keys', jsonb_build_object('p256dh', p.p256dh, 'auth', p.auth))), '[]'::jsonb) from public.push_subscriptions p where p.member_id = c.member_id)
  from c join public.members m on m.id = c.member_id;
$$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'field\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('field_create', 'field_open', 'field_take', 'field_assign', 'field_reply', 'field_close', 'field_can_attach', 'field_add_photo',
      'field_send_info', 'field_read_all', 'field_save_settings', 'field_subscribe', 'field_unsubscribe', 'field_feed', 'field_badge') loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on function public.field_escalate(), public.field_claim_notifications() to service_role;
grant select, delete on public.push_subscriptions to service_role;

-- ---------------------------------------------------------------------
-- 7. Photos (stockage privé)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('field-photos', 'field-photos', false) on conflict (id) do nothing;
drop policy if exists field_photos_read on storage.objects;
drop policy if exists field_photos_write on storage.objects;
create policy field_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'field-photos' and public.has_module('terrain'));
create policy field_photos_write on storage.objects for insert to authenticated
  with check (bucket_id = 'field-photos' and public.field_can_attach(name));

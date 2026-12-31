-- Remontées terrain : date de la prochaine livraison avec rappel avant celle-ci,
-- et réglages ouverts à des responsables choisis par un administrateur.
-- À exécuter avant de publier le code ; le code précédent continue de fonctionner avec.

alter table public.field_reports add column if not exists deliver_on date;
alter table public.field_reports add column if not exists reminded_at timestamptz;
create index if not exists field_reports_deliver_idx on public.field_reports (deliver_on) where status <> 'done' and reminded_at is null;
-- comptes non administrateurs qui peuvent modifier les réglages de cet outil, et de lui seul
alter table public.field_settings add column if not exists managers uuid[] not null default '{}';

create or replace function public.field_is_manager(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where id = p and active and role = 'admin')
    or (public.field_is_staff(p) and exists (select 1 from public.field_settings where id = 1 and p = any (managers)));
$$;

-- Samedi, dimanche ou jour férié
create or replace function public.field_day_off(d date)
returns boolean language plpgsql immutable set search_path = public as $$
declare y integer := extract(year from d); a integer; b integer; c integer; h integer; l integer; m integer; v date;
begin
  if extract(isodow from d) > 5 or to_char(d, 'MM-DD') in ('01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25') then return true; end if;
  -- dimanche de Pâques (calendrier grégorien)
  a := y % 19; b := y / 100; c := y % 100;
  h := (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30;
  l := (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  v := make_date(y, (h + l - 7 * m + 114) / 31, (h + l - 7 * m + 114) % 31 + 1);
  return d in (v + 1, v + 39, v + 50);
end;
$$;

-- Dernier jour travaillé avant la livraison
create or replace function public.field_eve(d date)
returns date language plpgsql immutable set search_path = public as $$
declare v date := d - 1;
begin
  while public.field_day_off(v) loop v := v - 1; end loop;
  return v;
end;
$$;

drop function if exists public.field_create(uuid, text, uuid, text, boolean, text, timestamptz);
create or replace function public.field_create(
  p_id uuid, p_category text, p_client_id uuid, p_client_name text, p_urgent boolean, p_body text, p_written_at timestamptz default null, p_deliver_on date default null)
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

  insert into public.field_reports (id, category, client_id, client_name, urgent, author, author_name, assignee, assignee_name, written_at, deliver_on)
  values (p_id, p_category, (select id from public.clients where id = p_client_id), left(v_name, 160), coalesce(p_urgent, false), v_me, public.field_name(v_me),
          v_to, public.field_name(v_to), least(coalesce(p_written_at, now()), now()),
          -- une date aberrante ne doit pas bloquer l'envoi depuis le téléphone
          case when p_deliver_on between current_date - 31 and current_date + 366 then p_deliver_on end);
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

-- Le dépôt précise ou corrige la date ; le rappel repart
create or replace function public.field_set_delivery(p_id uuid, p_on date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.field_is_staff(auth.uid()) then raise exception 'Réservé aux responsables.'; end if;
  if p_on not between current_date and current_date + 366 then raise exception 'Choisissez une date à venir.'; end if;
  update public.field_reports set deliver_on = p_on, reminded_at = null, updated_at = now()
   where id = p_id and status <> 'done' and deliver_on is distinct from p_on;
  if found then
    perform public.field_event(p_id, case when p_on is null then 'Date de livraison retirée' else 'Prochaine livraison le ' || to_char(p_on, 'DD/MM') end);
  end if;
end;
$$;

drop function if exists public.field_save_settings(jsonb, uuid[], integer);
create or replace function public.field_save_settings(p_routes jsonb, p_direction uuid[], p_minutes integer, p_managers uuid[] default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.field_is_manager(auth.uid()) then raise exception 'Réservé aux responsables des réglages.'; end if;
  update public.field_settings set
    routes = (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each_text(p_routes) as t(k, v)
              where k in ('cmd', 'stk', 'con', 'cli', 'aut') and public.field_is_staff(nullif(v, '')::uuid)),
    direction = array(select x from unnest(p_direction) x where public.field_is_staff(x)),
    urgent_minutes = p_minutes,
    -- seul un administrateur choisit qui a accès aux réglages
    managers = case when p_managers is not null and public.is_admin() then array(select x from unnest(p_managers) x where public.field_is_staff(x)) else managers end
  where id = 1;
end;
$$;

create or replace function public.field_feed(p_limit integer default 500)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_staff boolean := public.field_is_staff(auth.uid());
begin
  if not public.has_module('terrain') then raise exception 'Accès refusé.'; end if;
  return jsonb_build_object(
    'now', now(),
    'me', jsonb_build_object('id', auth.uid(), 'name', public.field_name(auth.uid()), 'staff', v_staff, 'admin', public.is_admin(), 'manager', public.field_is_manager(auth.uid())),
    'minutes', (select urgent_minutes from public.field_settings where id = 1),
    'routes', (select coalesce(jsonb_object_agg(k, public.field_name(v::uuid)), '{}'::jsonb) from public.field_settings s, jsonb_each_text(s.routes) as t(k, v) where public.field_is_staff(v::uuid)),
    'settings', case when public.field_is_manager(auth.uid()) then (select to_jsonb(s) from public.field_settings s where id = 1) end,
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

-- Appelée toutes les 5 minutes : urgents non pris en charge, puis rappels avant livraison
drop function if exists public.field_escalate();
create or replace function public.field_escalate(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = public as $$
declare
  s public.field_settings; r public.field_reports; n integer := 0;
  t timestamp := p_now at time zone 'Europe/Paris';
begin
  select * into s from public.field_settings where id = 1;
  for r in
    update public.field_reports set escalated_at = p_now, updated_at = now()
    where urgent and status in ('new', 'seen') and escalated_at is null and created_at < p_now - make_interval(mins => s.urgent_minutes)
    returning *
  loop
    n := n + 1;
    insert into public.field_messages (report_id, kind, author_name, body)
    values (r.id, 'event', 'Espace Expédition', case when cardinality(s.direction) > 0 then 'Délai dépassé : direction prévenue' else 'Délai dépassé' end);
    perform public.field_notify(s.direction || array[r.assignee, r.author], r.id, null, 'Délai dépassé', r.client_name || ' : urgent non pris en charge depuis '
      || case when s.urgent_minutes < 60 then s.urgent_minutes || ' min' else s.urgent_minutes / 60 || ' h' || coalesce(' ' || nullif(s.urgent_minutes % 60, 0), '') end);
  end loop;

  -- Dernier jour travaillé avant la livraison, dès 7 h ; jamais la nuit, ni dans les 2 h qui suivent l'envoi. Une seule fois par date.
  if t::time >= time '07:00' and t::time < time '19:00' then
    for r in
      update public.field_reports set reminded_at = p_now, updated_at = now()
      where status <> 'done' and reminded_at is null and deliver_on >= t::date and public.field_eve(deliver_on) <= t::date
        and created_at < p_now - interval '2 hours'
      returning *
    loop
      n := n + 1;
      insert into public.field_messages (report_id, kind, author_name, body)
      values (r.id, 'event', 'Espace Expédition', 'Rappel : livraison le ' || to_char(r.deliver_on, 'DD/MM') || ', pas encore résolu');
      perform public.field_notify(
        s.direction || r.author || case when r.assignee is not null then array[r.assignee] else array(select id from public.members where role = 'admin' and active) end,
        r.id, null, 'À régler avant la livraison', r.client_name || ' : livraison le ' || to_char(r.deliver_on, 'DD/MM') || ', pas encore résolu');
    end loop;
  end if;
  return n;
end;
$$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('field_is_manager', 'field_day_off', 'field_eve', 'field_create', 'field_set_delivery', 'field_save_settings', 'field_feed', 'field_escalate') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function public.field_create(uuid, text, uuid, text, boolean, text, timestamptz, date), public.field_set_delivery(uuid, date),
  public.field_save_settings(jsonb, uuid[], integer, uuid[]), public.field_feed(integer) to authenticated;
grant execute on function public.field_escalate(timestamptz) to service_role;

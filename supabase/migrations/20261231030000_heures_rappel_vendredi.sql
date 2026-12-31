-- Heures des aides-chauffeurs.
-- 1. La signature commence avec la semaine du 28/12/2026 : les semaines d'avant sont validées d'office, et le restent si leurs heures changent.
-- 2. Rappel du vendredi sur le téléphone des aides dont la semaine n'est pas signée.

-- Même date que SIGN_FROM dans src/lib/domain/aides.ts
create or replace function public.helper_sign_from()
returns date language sql immutable set search_path = public as $$ select date '2026-12-28' $$;

create or replace function public.helper_week_history()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.monday < public.helper_sign_from() then
    new.ask := null;
    new.ask_by := null;
    if new.validated_at is null then
      if tg_op = 'UPDATE' and old.validated_at is not null then
        new.validated_at := old.validated_at;
        new.validated_by := old.validated_by;
        new.validated_by_name := old.validated_by_name;
      else
        new.validated_at := now();
        new.validated_by := auth.uid();
        new.validated_by_name := coalesce((select coalesce(nullif(full_name, ''), email) from public.members where id = auth.uid()), 'l''Espace Expédition');
      end if;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists helper_week_history on public.helper_weeks;
create trigger helper_week_history before insert or update on public.helper_weeks for each row execute function public.helper_week_history();
-- ce qui serait resté ouvert avant cette date
update public.helper_weeks set ask = null where monday < public.helper_sign_from() and validated_at is null;

-- Téléphones qui acceptent les notifications
create table if not exists public.helper_push (
  endpoint text primary key,
  employee_id uuid not null references public.employees (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists helper_push_employee on public.helper_push (employee_id);
-- Un rappel par aide et par semaine
create table if not exists public.helper_reminders (
  employee_id uuid not null references public.employees (id) on delete cascade,
  monday date not null,
  sent_at timestamptz not null default now(),
  primary key (employee_id, monday)
);
alter table public.helper_push enable row level security;
alter table public.helper_reminders enable row level security;
revoke all on public.helper_push, public.helper_reminders from anon, authenticated;
grant select, insert, update, delete on public.helper_push, public.helper_reminders to service_role;

create or replace function public.helper_subscribe(p_employee uuid, p_endpoint text, p_p256dh text, p_auth text)
returns void language sql security definer set search_path = public as $$
  insert into public.helper_push (endpoint, employee_id, p256dh, auth) values (p_endpoint, p_employee, p_p256dh, p_auth)
  on conflict (endpoint) do update set employee_id = excluded.employee_id, p256dh = excluded.p256dh, auth = excluded.auth;
$$;

-- Le vendredi de 15 h à 20 h, heure de Paris : réserve et renvoie les rappels à envoyer. Appelée toutes les 5 minutes.
create or replace function public.helper_claim_reminders(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare t timestamp := p_now at time zone 'Europe/Paris'; v_monday date := date_trunc('week', t)::date; r jsonb;
begin
  if extract(isodow from t) <> 5 or t::time < time '15:00' or t::time >= time '20:00' or v_monday < public.helper_sign_from() then return '[]'; end if;
  with c as (
    insert into public.helper_reminders (employee_id, monday)
    select a.employee_id, v_monday from public.helper_access a join public.employees e on e.id = a.employee_id
    where a.active and e.active and e.deleted_at is null
      and exists (select 1 from public.helper_push p where p.employee_id = a.employee_id)
      and exists (select 1 from public.helper_days d where d.employee_id = a.employee_id and d.date between v_monday and v_monday + 6)
      and not exists (select 1 from public.helper_weeks w where w.employee_id = a.employee_id and w.monday = v_monday and (w.signed_at is not null or w.validated_at is not null))
    on conflict do nothing returning employee_id)
  select coalesce(jsonb_agg(jsonb_build_object('employee', c.employee_id, 'monday', v_monday, 'token', a.token,
    'subs', (select jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'keys', jsonb_build_object('p256dh', p.p256dh, 'auth', p.auth))) from public.helper_push p where p.employee_id = c.employee_id))), '[]')
    into r from c join public.helper_access a on a.employee_id = c.employee_id;
  return r;
end;
$$;

-- Liste du bureau : dit aussi si le téléphone de l'aide accepte les rappels
create or replace function public.helper_people()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.has_module('heures') then coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'name', e.name, 'current', e.active and coalesce(e.job_title, '') ~* 'aide',
      'link', a.employee_id is not null, 'active', coalesce(a.active, false), 'pin', a.pin_hash is not null, 'seen', a.last_seen_at,
      'push', exists (select 1 from public.helper_push p where p.employee_id = e.id)) order by e.name), '[]') end
  from public.employees e left join public.helper_access a on a.employee_id = e.id
  where e.deleted_at is null and ((e.active and e.job_title ~* 'aide') or a.employee_id is not null
    or exists (select 1 from public.helper_days d where d.employee_id = e.id));
$$;

revoke execute on function public.helper_sign_from(), public.helper_week_history(), public.helper_subscribe(uuid, text, text, text), public.helper_claim_reminders(timestamptz) from public, anon, authenticated;
grant execute on function public.helper_subscribe(uuid, text, text, text), public.helper_claim_reminders(timestamptz) to service_role;

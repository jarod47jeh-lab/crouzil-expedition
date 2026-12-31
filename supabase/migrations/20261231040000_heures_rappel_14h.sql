-- Rappel de signature à 14 h, avancé au jeudi quand le vendredi est férié.
-- Le vendredi de 14 h à 20 h, heure de Paris, ou le jeudi si le vendredi est férié : réserve et renvoie les rappels à envoyer. Appelée toutes les 5 minutes.
create or replace function public.helper_claim_reminders(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare t timestamp := p_now at time zone 'Europe/Paris'; v_monday date := date_trunc('week', t)::date; v_day date := v_monday + 4; r jsonb;
begin
  -- seuls les jours fériés à date fixe peuvent tomber un vendredi
  if to_char(v_day, 'MM-DD') in ('01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25') then v_day := v_day - 1; end if;
  if t::date <> v_day or t::time < time '14:00' or t::time >= time '20:00' or v_monday < public.helper_sign_from() then return '[]'; end if;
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

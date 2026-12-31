-- Heures des aides-chauffeurs : valider une semaine dont l'aide a signé la fiche papier.
-- signed_at sans signature = signée sur papier. Une modification ensuite annule tout, comme pour une signature au téléphone (helper_unsign).
create or replace function public.helper_validate_paper(p_employee uuid, p_monday date, p_total integer, p_signed date)
returns void language plpgsql security definer set search_path = public as $$
declare v_last date;
begin
  if not public.can_write('heures') then raise exception 'Accès refusé.'; end if;
  if p_monday is null or p_monday <> date_trunc('week', p_monday)::date then raise exception 'Semaine illisible.'; end if;
  perform public.helper_lock_week(p_employee, p_monday);
  select max(date) into v_last from public.helper_days where employee_id = p_employee and date between p_monday and p_monday + 6;
  if v_last is null then raise exception 'Aucune heure saisie cette semaine.'; end if;
  if exists (select 1 from public.helper_days where employee_id = p_employee and date between p_monday and p_monday + 6 and end_min is null) then
    raise exception 'Une journée n''est pas terminée.';
  end if;
  if p_total is null or public.helper_total(p_employee, p_monday) is distinct from p_total then raise exception 'Les heures viennent de changer. Rechargez la page.'; end if;
  if p_signed is null then raise exception 'Indiquez la date de signature.'; end if;
  if p_signed > (now() at time zone 'Europe/Paris')::date then raise exception 'La date de signature n''est pas encore arrivée.'; end if;
  if p_signed < v_last then raise exception 'La signature doit dater du % ou d''après : c''est le dernier jour travaillé.', to_char(v_last, 'DD/MM/YYYY'); end if;
  update public.helper_weeks set signed_at = (p_signed + time '12:00') at time zone 'Europe/Paris', signature = null, validated_at = now(), validated_by = auth.uid(), ask = null, ask_by = null,
    validated_by_name = (select coalesce(nullif(full_name, ''), email) from public.members where id = auth.uid())
    where employee_id = p_employee and monday = p_monday and signed_at is null and validated_at is null;
  if not found then raise exception 'Cette semaine est déjà signée ou validée. Rechargez la page.'; end if;
  perform public.helper_trace(p_employee, p_monday, 'validate_paper', jsonb_build_object('total', p_total, 'signed', p_signed));
end;
$$;
revoke execute on function public.helper_validate_paper(uuid, date, integer, date) from public, anon, authenticated;
grant execute on function public.helper_validate_paper(uuid, date, integer, date) to authenticated;

-- Une semaine validée sans signature est rouverte aussi quand ses heures changent
create or replace function public.helper_unsign(p_employee uuid, p_date date, p_text text)
returns void language sql security definer set search_path = public as $$
  update public.helper_weeks w set signed_at = null, signature = null, validated_at = null, validated_by = null, validated_by_name = null,
    ask = case when exists (select 1 from public.helper_days d where d.employee_id = p_employee and d.date between w.monday and w.monday + 6) then coalesce(w.ask, p_text) end,
    ask_by = (select coalesce(nullif(full_name, ''), email) from public.members where id = auth.uid())
  where w.employee_id = p_employee and w.monday = date_trunc('week', p_date)::date and (w.signed_at is not null or w.validated_at is not null);
$$;

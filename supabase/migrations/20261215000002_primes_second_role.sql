-- Primes : un collaborateur peut avoir un deuxième métier (ex. préparateur et
-- aide-chauffeur). Il est alors noté dans chacun et touche les deux primes :
-- une saisie par mois, par collaborateur et par métier.
alter table public.bonus_people
  add column if not exists extra_role text check (extra_role in ('ch', 'ac', 'pr'));

alter table public.bonus_entries drop constraint if exists bonus_entries_month_employee_id_key;
alter table public.bonus_entries drop constraint if exists bonus_entries_month_employee_id_role_key;
alter table public.bonus_entries add constraint bonus_entries_month_employee_id_role_key unique (month, employee_id, role);

-- error_match_employee (SECURITY DEFINER) ne sert qu'au calcul des responsables
-- d'erreurs : elle ne doit pas être appelable sans être connecté.
revoke execute on function public.error_match_employee(text, text) from public, anon;
grant execute on function public.error_match_employee(text, text) to authenticated;

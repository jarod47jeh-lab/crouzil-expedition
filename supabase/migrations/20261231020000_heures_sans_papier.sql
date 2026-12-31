-- Les aides signent désormais tous dans l'application : plus de validation sur fiche papier.
-- Les semaines déjà validées ainsi restent validées (signed_at sans signature = signée sur papier).
drop function if exists public.helper_validate_paper(uuid, date, integer, date);

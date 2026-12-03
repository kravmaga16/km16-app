DO $migration$
DECLARE
  target regprocedure;
  definition text;
  hardened text;
  guard constant text := $guard$BEGIN
  IF (SELECT auth.jwt()->>'aal') IS DISTINCT FROM 'aal2' THEN
    RAISE EXCEPTION 'Double authentification requise' USING ERRCODE = '42501';
  END IF;
$guard$;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'public.km16_admin_archive_external_client(text,text,text)'::regprocedure,
    'public.km16_admin_claim_followup(uuid,text,text)'::regprocedure,
    'public.km16_admin_external_attendance(text,text)'::regprocedure,
    'public.km16_admin_external_candidates(uuid)'::regprocedure,
    'public.km16_admin_external_payment_audit(text)'::regprocedure,
    'public.km16_admin_external_payment_statuses(text)'::regprocedure,
    'public.km16_admin_external_payment_summary(text)'::regprocedure,
    'public.km16_admin_member_attendance(uuid[])'::regprocedure,
    'public.km16_admin_member_candidates(uuid)'::regprocedure,
    'public.km16_admin_merge_external_clients(text,text,text,text)'::regprocedure,
    'public.km16_admin_stage_reminders(text)'::regprocedure,
    'public.km16_admin_update_external_client(text,text,jsonb)'::regprocedure
  ]
  LOOP
    definition := pg_get_functiondef(target);
    IF position(guard IN definition) > 0 THEN CONTINUE; END IF;
    hardened := regexp_replace(definition, '\mbegin\M', guard, 'i');
    IF hardened = definition THEN RAISE EXCEPTION 'Corps PL/pgSQL introuvable pour %', target; END IF;
    EXECUTE hardened;
  END LOOP;
END;
$migration$;

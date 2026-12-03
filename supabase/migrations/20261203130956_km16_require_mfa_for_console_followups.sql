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
    'public.km16_admin_followup_dashboard()'::regprocedure,
    'public.km16_admin_processing_items(text)'::regprocedure,
    'public.km16_admin_membership_counts()'::regprocedure,
    'public.km16_admin_record_followup(uuid,text)'::regprocedure,
    'public.km16_admin_followup_history(uuid[])'::regprocedure,
    'public.km16_admin_followup_delivery_history(uuid[])'::regprocedure,
    'public.km16_admin_scheduled_campaigns_list()'::regprocedure,
    'public.km16_admin_action_progress_list()'::regprocedure,
    'public.km16_admin_action_progress_set(text,boolean)'::regprocedure
  ]
  LOOP
    definition := pg_get_functiondef(target);
    IF position(guard IN definition) > 0 THEN
      CONTINUE;
    END IF;
    hardened := regexp_replace(definition, '\mbegin\M', guard, 'i');
    IF hardened = definition THEN
      RAISE EXCEPTION 'Corps PL/pgSQL introuvable pour %', target;
    END IF;
    EXECUTE hardened;
  END LOOP;
END;
$migration$;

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
    'public.km16_admin_health_documents(text)'::regprocedure,
    'public.km16_admin_scheduled_campaign_approve(text,boolean)'::regprocedure,
    'public.km16_admin_stripe_reconciliation(text)'::regprocedure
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

DO $migration$
DECLARE
  definition text;
  hardened text;
BEGIN
  definition := pg_get_functiondef('public.km16_ops_is_admin()'::regprocedure);
  hardened := regexp_replace(definition, 'select[[:space:]]+exists', 'select coalesce((select auth.jwt()->>''aal'') = ''aal2'', false) and exists', 'i');
  IF hardened = definition THEN RAISE EXCEPTION 'Contrôle administrateur introuvable'; END IF;
  EXECUTE hardened;

  definition := pg_get_functiondef('public.km16_instructor_courses(uuid,uuid,boolean,text,boolean)'::regprocedure);
  hardened := regexp_replace(definition, '\mbegin\M', $guard$BEGIN
  IF (SELECT auth.jwt()->>'aal') IS DISTINCT FROM 'aal2' THEN
    RAISE EXCEPTION 'Double authentification requise' USING ERRCODE = '42501';
  END IF;
$guard$, 'i');
  IF hardened = definition THEN RAISE EXCEPTION 'Contrôle instructeur introuvable'; END IF;
  EXECUTE hardened;
END;
$migration$;

CREATE POLICY km16_mfa_booking_member_links ON public.km16_booking_member_links
AS RESTRICTIVE FOR ALL TO authenticated
USING ((SELECT auth.jwt()->>'aal') = 'aal2')
WITH CHECK ((SELECT auth.jwt()->>'aal') = 'aal2');

CREATE POLICY km16_mfa_course_attendance ON public.km16_course_attendance
AS RESTRICTIVE FOR ALL TO authenticated
USING ((SELECT auth.jwt()->>'aal') = 'aal2')
WITH CHECK ((SELECT auth.jwt()->>'aal') = 'aal2');

CREATE POLICY km16_mfa_news_read ON public.km16_news
AS RESTRICTIVE FOR SELECT TO authenticated
USING ((published_at IS NOT NULL AND published_at <= now() AND (expires_at IS NULL OR expires_at > now()))
       OR (SELECT auth.jwt()->>'aal') = 'aal2');

CREATE POLICY km16_mfa_news_insert ON public.km16_news
AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK ((SELECT auth.jwt()->>'aal') = 'aal2');

CREATE POLICY km16_mfa_news_update ON public.km16_news
AS RESTRICTIVE FOR UPDATE TO authenticated
USING ((SELECT auth.jwt()->>'aal') = 'aal2')
WITH CHECK ((SELECT auth.jwt()->>'aal') = 'aal2');

CREATE POLICY km16_mfa_news_delete ON public.km16_news
AS RESTRICTIVE FOR DELETE TO authenticated
USING ((SELECT auth.jwt()->>'aal') = 'aal2');

CREATE POLICY km16_mfa_news_image_insert ON storage.objects
AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (bucket_id <> 'km16-news-images' OR (SELECT auth.jwt()->>'aal') = 'aal2');

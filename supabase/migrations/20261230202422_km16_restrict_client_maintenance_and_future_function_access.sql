-- Defense in depth: browser roles must never have whole-table maintenance privileges.
-- Existing row permissions, RLS policies and service-role permissions remain unchanged.
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE
  public.km16_booking_external_links,
  public.km16_booking_member_links,
  public.km16_course_attendance
FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES FROM anon, authenticated;
-- New postgres-owned functions require explicit EXECUTE authorization.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
-- Trigger-only functions are not frontend RPC endpoints.
REVOKE EXECUTE ON FUNCTION public.km16_schedule_guard(), public.km16_set_order_season() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.km16_schedule_guard(), public.km16_set_order_season() TO service_role;
-- Do not remove intended CRUD or public catalogue access.
DO $guard$
BEGIN
 IF EXISTS (
  SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p')
  AND (has_table_privilege('anon',c.oid,'TRUNCATE') OR has_table_privilege('authenticated',c.oid,'TRUNCATE')
    OR has_table_privilege('anon',c.oid,'TRIGGER') OR has_table_privilege('authenticated',c.oid,'TRIGGER'))
 ) THEN RAISE EXCEPTION 'Unexpected client maintenance privileges'; END IF;
 IF NOT has_table_privilege('anon','public.km16_videos','SELECT')
   OR NOT has_table_privilege('authenticated','public.km16_purchases','SELECT')
   OR NOT has_table_privilege('authenticated','public.km16_course_attendance','INSERT')
   OR NOT has_table_privilege('authenticated','public.km16_booking_member_links','UPDATE')
 THEN RAISE EXCEPTION 'Required application grants missing'; END IF;
END $guard$;

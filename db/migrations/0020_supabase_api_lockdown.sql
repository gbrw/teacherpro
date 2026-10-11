-- When the database is hosted on Supabase, its Data API exposes the public schema to the anon and authenticated roles
-- with default grants. TeacherPro never uses that API: every read and write goes through the server as teacherpro_app.
-- Remove those grants (FORCE RLS already denies them rows). On Neon or plain PostgreSQL these roles do not exist: no-op.
DO $$
DECLARE r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I',r);
   EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I',r);
   EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I',r);
   EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I',r);
   EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I',r);
   EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I',r);
   EXECUTE format('REVOKE ALL ON SCHEMA private FROM %I',r);
  END IF;
 END LOOP;
END $$;

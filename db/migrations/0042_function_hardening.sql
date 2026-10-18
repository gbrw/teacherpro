-- Hardening from a security review (Supabase advisor and privilege audit):
-- * private.actor_id() gets a fixed search_path.
-- * Functions that still had the default EXECUTE for PUBLIC lose it. The browser roles (anon, authenticated) never
--   had access to the private schema, so this only narrows what the server's own database roles can call. The app
--   keeps settings_mutate explicitly; trigger functions need no EXECUTE to fire.
ALTER FUNCTION private.actor_id() SET search_path=pg_catalog;
REVOKE ALL ON FUNCTION private.profile_forget_email() FROM PUBLIC;
GRANT teacherpro_bootstrap, teacherpro_erasure, teacherpro_academic TO CURRENT_USER;
REVOKE ALL ON FUNCTION private.referral_code(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.report_templates_erase() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.settings_mutate(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.settings_mutate(jsonb) TO teacherpro_app;
REVOKE teacherpro_bootstrap, teacherpro_erasure, teacherpro_academic FROM CURRENT_USER;

-- Commercial defaults are deliberately not seeded. This narrowly scoped procedure
-- is executable only by the migration owner through the provisioning CLI.
GRANT teacherpro_bootstrap TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_bootstrap;
GRANT INSERT,UPDATE ON subscription_plans,plan_features TO teacherpro_bootstrap;
CREATE FUNCTION private.configure_trial(days integer, student_limit integer, class_limit integer, year_limit integer) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE pid uuid; BEGIN
 IF days NOT BETWEEN 1 AND 365 OR student_limit<1 OR class_limit<1 OR year_limit<1 THEN RAISE EXCEPTION 'INVALID_CONFIGURATION'; END IF;
 INSERT INTO public.subscription_plans(code,name,trial_days) VALUES('trial','Trial',days)
 ON CONFLICT(code) DO UPDATE SET trial_days=excluded.trial_days RETURNING id INTO pid;
 INSERT INTO public.plan_features(plan_id,feature_key,limit_value) VALUES(pid,'max_students',student_limit),(pid,'max_classes',class_limit),(pid,'max_academic_years',year_limit)
 ON CONFLICT(plan_id,feature_key) DO UPDATE SET limit_value=excluded.limit_value;
END $$;
ALTER FUNCTION private.configure_trial(integer,integer,integer,integer) OWNER TO teacherpro_bootstrap;
REVOKE ALL ON FUNCTION private.configure_trial(integer,integer,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.configure_trial(integer,integer,integer,integer) TO CURRENT_USER;
REVOKE CREATE ON SCHEMA private FROM teacherpro_bootstrap;
REVOKE teacherpro_bootstrap FROM CURRENT_USER;

-- Owner request 2026-11-02:
-- 1. The plans stack. EXAMS now includes everything in GRADES (grades, official sheets and statistics) on top of the exam
--    designer, so moving up a plan never takes a feature away (FREE was already included in every plan).
-- 2. The active-section limit follows the plan instead of one value for everyone: FREE 10, GRADES 15, EXAMS 20,
--    PRO 30, the trial 20 (it has grades and exams). Each plan's value is the new subscription_plans.max_sections;
--    platform_limits.max_active_sections is now only the fallback for a plan with no value (10). The per-plan class
--    limit (max_classes) rises with it, so a school can use all its sections in separate classes.
-- An account already above its new limit is not blocked: only new or restored sections are counted (as before).
-- Rollback: restore section_over_limit and plan_info from 0045, the EXAMS features to false and the limits to 6.

GRANT teacherpro_plans TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_plans;

UPDATE plan_features f SET enabled=true,limit_value=NULL
 FROM subscription_plans p
 WHERE p.id=f.plan_id AND p.code IN('exams_1m','exams_12m') AND f.feature_key IN('grades','advanced_reports','advanced_analytics');

-- Per-plan section limits (old plans kept for history follow what they sold).
ALTER TABLE subscription_plans ADD COLUMN max_sections integer CHECK(max_sections BETWEEN 1 AND 1000);
UPDATE subscription_plans SET max_sections=CASE
  WHEN code='free' THEN 10
  WHEN code ~ '^(grades|basic|subscription)_' THEN 15
  WHEN code ~ '^(exams|plus)_' OR code='trial' THEN 20
  WHEN code ~ '^pro_' THEN 30 END;
UPDATE plan_features f SET limit_value=p.max_sections
 FROM subscription_plans p
 WHERE p.id=f.plan_id AND f.feature_key='max_classes' AND p.max_sections IS NOT NULL AND f.limit_value<p.max_sections;
UPDATE platform_limits SET value=10,updated_at=now() WHERE key='max_active_sections' AND value<10;

-- The school's limit: its plan's value, else the platform fallback. A school always has one subscription row; when a
-- period ends it is moved to FREE, so the row's plan is the one in force.
CREATE OR REPLACE FUNCTION private.section_limit_of(wid uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT COALESCE(
  (SELECT p.max_sections FROM subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.workspace_id=wid),
  (SELECT value FROM platform_limits WHERE key='max_active_sections'))
$$;
ALTER FUNCTION private.section_limit_of(uuid) OWNER TO teacherpro_plans;
REVOKE ALL ON FUNCTION private.section_limit_of(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION private.section_over_limit(wid uuid,yid uuid,class_id uuid,section_id uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE lim integer;n integer;adding integer;BEGIN
 lim:=private.section_limit_of(wid);
 IF lim IS NULL THEN RETURN false;END IF;
 IF section_id IS NOT NULL THEN
  -- A section of an archived class does not count until the class is restored.
  IF EXISTS(SELECT 1 FROM classes c WHERE c.id=class_id AND c.archived_at IS NOT NULL) THEN RETURN false;END IF;
  adding:=1;
 ELSE
  SELECT count(*) INTO adding FROM sections x WHERE x.class_id=section_over_limit.class_id AND x.archived_at IS NULL;
 END IF;
 SELECT count(*) INTO n FROM sections x JOIN classes c ON c.id=x.class_id
  WHERE x.workspace_id=wid AND x.academic_year_id=yid AND x.archived_at IS NULL AND c.archived_at IS NULL
   AND (section_id IS NULL OR x.id<>section_id) AND (section_id IS NOT NULL OR c.id<>section_over_limit.class_id);
 RETURN n+adding>lim;
END $$;

CREATE OR REPLACE FUNCTION private.plan_info(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('planCode',p.code,'planName',p.name,'ai',private.ai_plan(wid),'free',p.code='free',
  'sectionLimit',private.section_limit_of(wid),
  'activeSections',(SELECT count(*) FROM sections x JOIN classes c ON c.id=x.class_id JOIN academic_years y ON y.id=x.academic_year_id
    WHERE x.workspace_id=wid AND x.archived_at IS NULL AND c.archived_at IS NULL AND y.is_current))
 FROM subscriptions s JOIN subscription_plans p ON p.id=s.plan_id
 WHERE s.workspace_id=wid AND EXISTS(SELECT 1 FROM workspace_members m WHERE m.workspace_id=wid AND m.profile_id=private.actor_id() AND m.status='active')
$$;

REVOKE CREATE ON SCHEMA private FROM teacherpro_plans;
REVOKE teacherpro_plans FROM CURRENT_USER;

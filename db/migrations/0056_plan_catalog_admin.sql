-- Owner request 2026-11-02: manage the plans from the admin panel without a developer. One card per plan (FREE, the
-- 30-day trial, GRADES, EXAMS, PRO) holds its name, one-line description, «most chosen» badge, monthly and yearly price
-- and whether each is offered, its features, its limits (students, classes, academic years) and its active-section limit.
-- A save updates every row of the plan together (monthly and yearly), takes effect at once for every school on it, and
-- is written to the platform audit log with its reason and the before/after values.
-- Reading needs plans.read; saving needs plans.write.
-- Rollback: drop private.plan_catalog, private.plan_tier, private.plan_tier_save, the policies plan_role_write and
-- plan_role_insert on subscription_plans/plan_features, and the columns tagline and highlight.
GRANT teacherpro_plans TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_plans;

ALTER TABLE subscription_plans ADD COLUMN tagline text CHECK(tagline IS NULL OR char_length(tagline) BETWEEN 1 AND 150);
ALTER TABLE subscription_plans ADD COLUMN highlight boolean NOT NULL DEFAULT false;

-- The first descriptions (the pricing page showed them from code until now). The plan tables force row security and the
-- migrating owner has no policy on them, so this policy exists only inside this migration's transaction.
CREATE POLICY migration_0056 ON subscription_plans TO CURRENT_USER USING(true) WITH CHECK(true);
UPDATE subscription_plans SET tagline=CASE
  WHEN code ~ '^grades_' THEN 'الدرجات والمعدلات والكشوف'
  WHEN code ~ '^exams_' THEN 'كل ما في الدرجات، مع الامتحانات والاختبارات'
  WHEN code ~ '^pro_' THEN 'كل المزايا مع الذكاء الاصطناعي'
  WHEN code='free' THEN 'دائمة، لكل مدرّس' END,
 highlight=code ~ '^pro_'
 WHERE code IN('free','grades_1m','grades_12m','exams_1m','exams_12m','pro_1m','pro_12m');
DROP POLICY migration_0056 ON subscription_plans;

-- What the plan functions may change. The app never holds this role; only the functions below run as it.
GRANT UPDATE(name,tagline,highlight,price_iqd,published,max_sections,version) ON subscription_plans TO teacherpro_plans;
CREATE POLICY plan_role_write ON subscription_plans FOR UPDATE TO teacherpro_plans USING(true) WITH CHECK(true);
GRANT INSERT, UPDATE(enabled,limit_value) ON plan_features TO teacherpro_plans;
CREATE POLICY plan_role_write ON plan_features FOR UPDATE TO teacherpro_plans USING(true) WITH CHECK(true);
CREATE POLICY plan_role_insert ON plan_features FOR INSERT TO teacherpro_plans WITH CHECK(true);
CREATE POLICY plan_role_tier_audit_read ON platform_audit_logs FOR SELECT TO teacherpro_plans USING(action='plan.tier');
-- The pricing page shows the FREE card as the admin set it (name, description, section limit); it is public anyway.
CREATE POLICY free_plan_public ON subscription_plans FOR SELECT TO teacherpro_app USING(code='free');

-- The rows of one plan: FREE and the trial are one row each; a paid plan is its monthly and yearly rows.
CREATE FUNCTION private.plan_tier(tier text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 WITH r AS (SELECT p.* FROM subscription_plans p
   WHERE (tier IN('free','trial') AND p.code=tier) OR (tier IN('grades','exams','pro') AND p.code IN(tier||'_1m',tier||'_12m'))),
 h AS (SELECT * FROM r ORDER BY period_months NULLS FIRST LIMIT 1)
 SELECT jsonb_build_object('tier',tier,
  'name',regexp_replace(h.name,' · (شهري|سنوي)$',''),
  'tagline',COALESCE(h.tagline,''),
  'highlight',h.highlight,
  'version',(SELECT max(version) FROM r),
  'maxSections',h.max_sections,
  'periods',(SELECT COALESCE(jsonb_object_agg(x.period_months::text,jsonb_build_object('price',x.price_iqd,'published',x.published)),'{}') FROM r x WHERE x.period_months IS NOT NULL),
  'features',(SELECT COALESCE(jsonb_object_agg(f.feature_key,f.enabled),'{}') FROM plan_features f WHERE f.plan_id=h.id AND f.enabled IS NOT NULL),
  'limits',(SELECT COALESCE(jsonb_object_agg(f.feature_key,f.limit_value),'{}') FROM plan_features f WHERE f.plan_id=h.id AND f.limit_value IS NOT NULL),
  'schools',(SELECT count(*) FROM subscriptions s WHERE s.plan_id IN(SELECT id FROM r) AND s.status IN('active','trialing')))
 FROM h
$$;

CREATE FUNCTION private.plan_catalog() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.admin_permission('plans.read') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 RETURN (SELECT COALESCE(jsonb_agg(x.j ORDER BY x.o),'[]') FROM
  (SELECT private.plan_tier(t) j,o FROM unnest(ARRAY['free','trial','grades','exams','pro']) WITH ORDINALITY u(t,o)) x WHERE x.j IS NOT NULL);
END $$;

-- cmd: {operationId, tier, baseVersion, name, tagline, highlight, maxSections,
--       features: {10 booleans}, limits: {max_students, max_classes, max_academic_years},
--       periods: {"1": {price, published}, "12": {price, published}} (paid plans; {} for FREE and the trial), reason}
CREATE FUNCTION private.plan_tier_save(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();op uuid;tier text;paid boolean;ids uuid[];cur bigint;before jsonb;after jsonb;k text;per text;
 feature_keys text[]:=ARRAY['export_pdf','export_excel','advanced_reports','academic_rollover','offline_mode','backup_export','advanced_analytics','exam_designer','grades','ai'];
 limit_keys text[]:=ARRAY['max_students','max_classes','max_academic_years'];
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.admin_permission('plans.write') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF jsonb_typeof(cmd)<>'object'
  OR cmd-ARRAY['operationId','tier','baseVersion','name','tagline','highlight','maxSections','features','limits','periods','reason']<>'{}'::jsonb
  OR (SELECT count(*) FROM jsonb_object_keys(cmd))<>11 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 tier:=cmd->>'tier';
 IF tier IS NULL OR tier NOT IN('free','trial','grades','exams','pro') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 paid:=tier IN('grades','exams','pro');
 BEGIN op:=(cmd->>'operationId')::uuid;EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 IF op IS NULL
  OR jsonb_typeof(cmd->'name')<>'string' OR char_length(btrim(cmd->>'name')) NOT BETWEEN 2 AND 60 OR btrim(cmd->>'name') ~ ' · (شهري|سنوي)$'
  OR jsonb_typeof(cmd->'tagline')<>'string' OR char_length(btrim(cmd->>'tagline'))>150
  OR jsonb_typeof(cmd->'highlight')<>'boolean'
  OR jsonb_typeof(cmd->'baseVersion')<>'number' OR (cmd->>'baseVersion') !~ '^\d{1,15}$'
  OR jsonb_typeof(cmd->'maxSections')<>'number' OR (cmd->>'maxSections') !~ '^\d{1,4}$' OR (cmd->>'maxSections')::integer NOT BETWEEN 1 AND 1000
  OR jsonb_typeof(cmd->'features')<>'object' OR jsonb_typeof(cmd->'limits')<>'object' OR jsonb_typeof(cmd->'periods')<>'object'
  OR jsonb_typeof(cmd->'reason')<>'string' OR char_length(btrim(cmd->>'reason')) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(cmd->'features'))<>10
  OR EXISTS(SELECT 1 FROM jsonb_each(cmd->'features') e WHERE NOT e.key=ANY(feature_keys) OR jsonb_typeof(e.value)<>'boolean') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(cmd->'limits'))<>3
  OR EXISTS(SELECT 1 FROM jsonb_each(cmd->'limits') e WHERE NOT e.key=ANY(limit_keys) OR jsonb_typeof(e.value)<>'number' OR e.value::text !~ '^\d{1,7}$' OR e.value::text::integer NOT BETWEEN 1 AND 1000000) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF paid THEN
  IF (SELECT count(*) FROM jsonb_object_keys(cmd->'periods'))<>2 OR NOT (cmd->'periods' ? '1' AND cmd->'periods' ? '12') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  FOREACH per IN ARRAY ARRAY['1','12'] LOOP
   IF jsonb_typeof(cmd->'periods'->per)<>'object' OR ((cmd->'periods'->per)-ARRAY['price','published'])<>'{}'::jsonb
    OR jsonb_typeof(cmd->'periods'->per->'published')<>'boolean' OR jsonb_typeof(cmd->'periods'->per->'price')<>'number'
    OR (cmd->'periods'->per->>'price') !~ '^\d{1,9}$' OR (cmd->'periods'->per->>'price')::integer NOT BETWEEN 1 AND 100000000 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  END LOOP;
 ELSIF cmd->'periods'<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';
 END IF;

 PERFORM 1 FROM subscription_plans p WHERE (tier IN('free','trial') AND p.code=tier) OR (paid AND p.code IN(tier||'_1m',tier||'_12m')) FOR UPDATE;
 SELECT array_agg(p.id),max(p.version) INTO ids,cur FROM subscription_plans p WHERE (tier IN('free','trial') AND p.code=tier) OR (paid AND p.code IN(tier||'_1m',tier||'_12m'));
 IF ids IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 -- The same operation sent twice (a retried request) returns the plan as it is now.
 IF EXISTS(SELECT 1 FROM platform_audit_logs WHERE actor_id=actor AND operation_id=op) THEN RETURN private.plan_tier(tier);END IF;
 IF (cmd->>'baseVersion')::bigint<>cur THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 before:=private.plan_tier(tier);

 UPDATE subscription_plans p SET
   name=CASE WHEN p.period_months=1 THEN btrim(cmd->>'name')||' · شهري' WHEN p.period_months=12 THEN btrim(cmd->>'name')||' · سنوي' ELSE btrim(cmd->>'name') END,
   tagline=NULLIF(btrim(cmd->>'tagline'),''),
   highlight=(cmd->>'highlight')::boolean,
   max_sections=(cmd->>'maxSections')::integer,
   price_iqd=CASE WHEN paid THEN (cmd->'periods'->(p.period_months::text)->>'price')::integer ELSE p.price_iqd END,
   published=CASE WHEN paid THEN (cmd->'periods'->(p.period_months::text)->>'published')::boolean ELSE p.published END
  WHERE p.id=ANY(ids);
 FOREACH k IN ARRAY feature_keys LOOP
  INSERT INTO plan_features(plan_id,feature_key,enabled) SELECT i,k,(cmd->'features'->>k)::boolean FROM unnest(ids) i
  ON CONFLICT(plan_id,feature_key) DO UPDATE SET enabled=excluded.enabled,limit_value=NULL;
 END LOOP;
 FOREACH k IN ARRAY limit_keys LOOP
  INSERT INTO plan_features(plan_id,feature_key,limit_value) SELECT i,k,(cmd->'limits'->>k)::integer FROM unnest(ids) i
  ON CONFLICT(plan_id,feature_key) DO UPDATE SET limit_value=excluded.limit_value,enabled=NULL;
 END LOOP;

 after:=private.plan_tier(tier);
 INSERT INTO platform_audit_logs(actor_id,source,action,target_type,target_id,reason,operation_id,metadata)
 VALUES(actor,'platform_admin','plan.tier','plan_tier',md5('plan_tier:'||tier)::uuid,btrim(cmd->>'reason'),op,
  jsonb_build_object('tier',tier,'before',before-'version'-'schools','after',after-'version'-'schools'));
 RETURN after;
END $$;

DO $$DECLARE f text;BEGIN FOREACH f IN ARRAY ARRAY['plan_tier(text)','plan_catalog()','plan_tier_save(jsonb)'] LOOP
 EXECUTE format('ALTER FUNCTION private.%s OWNER TO teacherpro_plans',f);
 EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC',f);
END LOOP;END $$;
GRANT EXECUTE ON FUNCTION private.plan_catalog(), private.plan_tier_save(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_plans;
REVOKE teacherpro_plans FROM CURRENT_USER;

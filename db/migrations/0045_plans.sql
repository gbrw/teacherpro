-- Plans of the 2026-11 development plan: a permanent FREE plan (students, classes, attendance and its reports), GRADES,
-- EXAMS and PRO (the only plan with AI), monthly or yearly; a one-time 30-day trial of grades and exams without AI for
-- new accounts; at most 6 active sections per account.
-- * A subscription that ends (trial, paid, cancelled) is moved to FREE instead of becoming read-only, so attendance and
--   the student lists keep working and no data is lost. The move is made by private.subscription_lapse_mine(), which the
--   server calls at the start of every request, so no scheduler is needed.
-- * Grades are written only with the «grades» feature, enforced by triggers on the grade tables (reads and exports stay
--   open); exams were already gated by «exam_designer»; AI answers need «ai» (PRO), or a trial that started before this
--   migration (those trials keep what they were promised until they end).
-- * The section limit is a trigger on sections and classes; the year rollover is exempt so no account above the limit
--   is ever blocked from moving to a new year, and nothing is deleted.
-- Rollback notes: docs/development-plan-gaps.md.
CREATE ROLE teacherpro_plans NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_plans, teacherpro_bootstrap, teacherpro_files, teacherpro_guard TO CURRENT_USER;
GRANT USAGE, CREATE ON SCHEMA private TO teacherpro_plans, teacherpro_bootstrap, teacherpro_files;
GRANT USAGE ON SCHEMA public TO teacherpro_plans;
GRANT EXECUTE ON FUNCTION private.actor_id() TO teacherpro_plans;

-- ---------- platform-wide limits (changed by the platform owner) ----------
CREATE TABLE platform_limits(
 key text PRIMARY KEY CHECK(key IN('max_active_sections','ai_text_monthly','ai_vision_monthly')),
 value integer NOT NULL CHECK(value BETWEEN 0 AND 100000),
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO platform_limits(key,value) VALUES('max_active_sections',6),('ai_text_monthly',100),('ai_vision_monthly',20);
ALTER TABLE platform_limits ENABLE ROW LEVEL SECURITY;ALTER TABLE platform_limits FORCE ROW LEVEL SECURITY;
GRANT SELECT ON platform_limits TO teacherpro_plans, teacherpro_files;
CREATE POLICY plan_role_read ON platform_limits FOR SELECT TO teacherpro_plans USING(true);
CREATE POLICY files_read ON platform_limits FOR SELECT TO teacherpro_files USING(true);

-- Trials running when this migration is applied keep their AI until they end.
ALTER TABLE subscriptions ADD COLUMN legacy_trial_ai boolean NOT NULL DEFAULT false;
UPDATE subscriptions s SET legacy_trial_ai=true FROM subscription_plans p WHERE p.id=s.plan_id AND p.code='trial' AND s.status='trialing' AND s.current_period_end>now();

GRANT SELECT ON subscriptions, subscription_plans, plan_features, workspace_members, sections, classes TO teacherpro_plans;
GRANT UPDATE(plan_id,status,starts_at,current_period_end,canceled_at,legacy_trial_ai,version) ON subscriptions TO teacherpro_plans;
GRANT SELECT ON subscription_plans, plan_features TO teacherpro_files;
CREATE POLICY plan_role_scope ON subscriptions TO teacherpro_plans USING(true) WITH CHECK(true);
CREATE POLICY plan_role_read ON subscription_plans FOR SELECT TO teacherpro_plans USING(true);
CREATE POLICY plan_role_read ON plan_features FOR SELECT TO teacherpro_plans USING(true);
CREATE POLICY plan_role_read ON workspace_members FOR SELECT TO teacherpro_plans USING(true);
CREATE POLICY plan_role_read ON sections FOR SELECT TO teacherpro_plans USING(true);
CREATE POLICY plan_role_read ON classes FOR SELECT TO teacherpro_plans USING(true);
CREATE POLICY files_plans_read ON subscription_plans FOR SELECT TO teacherpro_files USING(true);
CREATE POLICY files_features_read ON plan_features FOR SELECT TO teacherpro_files USING(true);

-- ---------- the catalogue ----------
-- Feature defaults for every plan, then each plan's own values.
CREATE FUNCTION pg_temp.set_features(plan text, f jsonb) RETURNS void LANGUAGE sql AS $f$
 INSERT INTO plan_features(plan_id,feature_key,enabled) SELECT p.id,e.key,(e.value)::text::boolean FROM subscription_plans p, jsonb_each(f) e WHERE p.code=plan
 ON CONFLICT(plan_id,feature_key) DO UPDATE SET enabled=excluded.enabled,limit_value=NULL
$f$;
CREATE FUNCTION pg_temp.set_limits(plan text, students integer, classes integer, years integer) RETURNS void LANGUAGE sql AS $f$
 INSERT INTO plan_features(plan_id,feature_key,limit_value) SELECT p.id,v.k,v.n FROM subscription_plans p, (VALUES('max_students',students),('max_classes',classes),('max_academic_years',years)) v(k,n) WHERE p.code=plan
 ON CONFLICT(plan_id,feature_key) DO UPDATE SET limit_value=excluded.limit_value,enabled=NULL
$f$;
INSERT INTO subscription_plans(code,name,trial_days,price_iqd,period_months,published) VALUES
 ('free','المجانية',1,NULL,NULL,false),
 ('grades_1m','الدرجات · شهري',1,5000,1,true),('grades_12m','الدرجات · سنوي',1,45000,12,true),
 ('exams_1m','الامتحانات · شهري',1,7000,1,true),('exams_12m','الامتحانات · سنوي',1,60000,12,true)
ON CONFLICT(code) DO UPDATE SET name=excluded.name,price_iqd=excluded.price_iqd,period_months=excluded.period_months,published=excluded.published,active=true;
UPDATE subscription_plans SET name='الشاملة PRO · شهري',price_iqd=12000,published=true,active=true WHERE code='pro_1m';
UPDATE subscription_plans SET name='الشاملة PRO · سنوي',price_iqd=100000,published=true,active=true WHERE code='pro_12m';
-- Old offers leave the price list; a plan still used by a subscription stays active so its row stays valid.
UPDATE subscription_plans p SET published=false,active=EXISTS(SELECT 1 FROM subscriptions s WHERE s.plan_id=p.id)
 WHERE code ~ '^(basic|plus|subscription)_' OR code IN('pro_3m','pro_6m');
DO $$DECLARE base jsonb:='{"export_pdf":true,"export_excel":true,"offline_mode":true,"backup_export":true,"academic_rollover":true}';
 off jsonb:='{"advanced_reports":false,"advanced_analytics":false,"exam_designer":false,"grades":false,"ai":false}';
 grades jsonb:='{"grades":true,"advanced_reports":true,"advanced_analytics":true}';
 exams jsonb:='{"exam_designer":true}';
 p text;BEGIN
 PERFORM pg_temp.set_features('free',base||off);
 FOREACH p IN ARRAY ARRAY['grades_1m','grades_12m'] LOOP PERFORM pg_temp.set_features(p,base||off||grades);END LOOP;
 FOREACH p IN ARRAY ARRAY['exams_1m','exams_12m'] LOOP PERFORM pg_temp.set_features(p,base||off||exams);END LOOP;
 FOREACH p IN ARRAY ARRAY['pro_1m','pro_12m'] LOOP PERFORM pg_temp.set_features(p,base||off||grades||exams||'{"ai":true}');END LOOP;
 -- The 30-day trial: grades and exams, no AI.
 PERFORM pg_temp.set_features('trial',base||off||grades||exams);
 -- Plans kept only for their history behave like what they sold; none is offered any more.
 FOR p IN SELECT code FROM subscription_plans WHERE code ~ '^(basic|subscription)_' LOOP PERFORM pg_temp.set_features(p,base||off||grades);END LOOP;
 FOR p IN SELECT code FROM subscription_plans WHERE code ~ '^plus_' LOOP PERFORM pg_temp.set_features(p,base||off||grades||exams);END LOOP;
 FOR p IN SELECT code FROM subscription_plans WHERE code IN('pro_3m','pro_6m') LOOP PERFORM pg_temp.set_features(p,base||off||grades||exams||'{"ai":true}');END LOOP;
 -- Six active sections is the platform limit; classes can never exceed sections.
 FOR p IN SELECT code FROM subscription_plans LOOP PERFORM pg_temp.set_limits(p,1000,6,50);END LOOP;
END $$;

-- The trial is now 30 days, once per email (trial_history, 0040).
ALTER TABLE subscription_plans DROP CONSTRAINT fixed_initial_trial;
UPDATE subscription_plans SET trial_days=30,trial_months=1,name='تجربة مجانية · 30 يومًا' WHERE code='trial';
ALTER TABLE subscription_plans ADD CONSTRAINT fixed_initial_trial CHECK(code<>'trial' OR (trial_days=30 AND trial_months IS NOT DISTINCT FROM 1));
ALTER TABLE subscription_plans ALTER COLUMN trial_months SET DEFAULT 1;
-- New offers are monthly or yearly.
ALTER TABLE subscription_plans ADD CONSTRAINT monthly_or_yearly CHECK(period_months IS NULL OR NOT published OR period_months IN(1,12));

CREATE OR REPLACE FUNCTION private.configure_trial(days integer, student_limit integer, class_limit integer, year_limit integer) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE pid uuid; BEGIN
 IF days IS DISTINCT FROM 30 OR student_limit<1 OR class_limit<1 OR year_limit<1 THEN RAISE EXCEPTION 'INVALID_CONFIGURATION'; END IF;
 INSERT INTO public.subscription_plans(code,name,trial_days,trial_months) VALUES('trial','تجربة مجانية · 30 يومًا',30,1)
 ON CONFLICT(code) DO UPDATE SET trial_days=excluded.trial_days RETURNING id INTO pid;
 INSERT INTO public.plan_features(plan_id,feature_key,limit_value) VALUES(pid,'max_students',student_limit),(pid,'max_classes',class_limit),(pid,'max_academic_years',year_limit)
 ON CONFLICT(plan_id,feature_key) DO UPDATE SET limit_value=excluded.limit_value;
END $$;
CREATE OR REPLACE FUNCTION private.configure_trial_features(input jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE pid uuid;k text;BEGIN SELECT id INTO pid FROM subscription_plans WHERE code='trial';IF pid IS NULL THEN RAISE EXCEPTION 'TRIAL_NOT_CONFIGURED';END IF;
 IF jsonb_typeof(input)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(input))<>10 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 FOREACH k IN ARRAY ARRAY['export_pdf','export_excel','advanced_reports','academic_rollover','offline_mode','backup_export','advanced_analytics','exam_designer','grades','ai'] LOOP
 IF input->k IS NULL OR jsonb_typeof(input->k)<>'boolean' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO plan_features(plan_id,feature_key,enabled) VALUES(pid,k,(input->>k)::boolean) ON CONFLICT(plan_id,feature_key) DO UPDATE SET enabled=excluded.enabled,limit_value=NULL;
 END LOOP;END $$;
CREATE OR REPLACE FUNCTION private.configure_plan(input jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE pid uuid;k text;BEGIN
 IF jsonb_typeof(input)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(input))<>7 OR COALESCE(input->>'priceIqd','') !~ '^\d+$' OR COALESCE(input->>'periodMonths','') !~ '^\d+$' OR jsonb_typeof(input->'published') IS DISTINCT FROM 'boolean' OR jsonb_typeof(input->'features') IS DISTINCT FROM 'object' OR jsonb_typeof(input->'limits') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF input->>'code' !~ '^[a-z][a-z0-9_]{1,39}$' OR input->>'code' IN('trial','free') OR char_length(input->>'name') NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(input->'features'))<>10 OR (SELECT count(*) FROM jsonb_object_keys(input->'limits'))<>3 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF (input->>'periodMonths')::integer NOT IN(1,12) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO subscription_plans(code,name,trial_days,price_iqd,period_months,published) VALUES(input->>'code',input->>'name',1,(input->>'priceIqd')::integer,(input->>'periodMonths')::integer,(input->>'published')::boolean)
 ON CONFLICT(code) DO UPDATE SET name=excluded.name,price_iqd=excluded.price_iqd,period_months=excluded.period_months,published=excluded.published RETURNING id INTO pid;
 FOREACH k IN ARRAY ARRAY['export_pdf','export_excel','advanced_reports','academic_rollover','offline_mode','backup_export','advanced_analytics','exam_designer','grades','ai'] LOOP
 IF jsonb_typeof(input->'features'->k)<>'boolean' OR input->'features'->k IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO plan_features(plan_id,feature_key,enabled) VALUES(pid,k,(input->'features'->>k)::boolean) ON CONFLICT(plan_id,feature_key) DO UPDATE SET enabled=excluded.enabled,limit_value=NULL;
 END LOOP;
 FOREACH k IN ARRAY ARRAY['max_students','max_classes','max_academic_years'] LOOP
 IF input->'limits'->k IS NULL OR (input->'limits'->>k) !~ '^\d+$' OR (input->'limits'->>k)::integer>1000000 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO plan_features(plan_id,feature_key,limit_value) VALUES(pid,k,(input->'limits'->>k)::integer) ON CONFLICT(plan_id,feature_key) DO UPDATE SET limit_value=excluded.limit_value,enabled=NULL;
 END LOOP;RETURN pid;
END $$;

-- ---------- what a school has ----------
-- The FREE plan "never ends": it uses a far date so every existing period check keeps working.
CREATE FUNCTION private.plan_feature(wid uuid,feature text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT COALESCE((SELECT CASE WHEN feature='ai' AND s.legacy_trial_ai AND s.status='trialing' THEN true ELSE f.enabled END
  FROM subscriptions s LEFT JOIN plan_features f ON f.plan_id=s.plan_id AND f.feature_key=feature
  WHERE s.workspace_id=wid AND s.status IN('active','trialing') AND s.current_period_end>clock_timestamp()),false)
$$;
-- 'legacy' for a trial that started before this migration (old daily AI allowances), 'pro' for a plan with AI, else null.
CREATE FUNCTION private.ai_plan(wid uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT CASE WHEN s.legacy_trial_ai AND s.status='trialing' THEN 'legacy'
  WHEN EXISTS(SELECT 1 FROM plan_features f WHERE f.plan_id=s.plan_id AND f.feature_key='ai' AND f.enabled) THEN 'pro' END
 FROM subscriptions s WHERE s.workspace_id=wid AND s.status IN('active','trialing') AND s.current_period_end>clock_timestamp()
$$;
-- Plan code and extras for the subscription page (members only).
CREATE FUNCTION private.plan_info(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('planCode',p.code,'planName',p.name,'ai',private.ai_plan(wid),'free',p.code='free',
  'sectionLimit',(SELECT value FROM platform_limits WHERE key='max_active_sections'),
  'activeSections',(SELECT count(*) FROM sections x JOIN classes c ON c.id=x.class_id JOIN academic_years y ON y.id=x.academic_year_id
    WHERE x.workspace_id=wid AND x.archived_at IS NULL AND c.archived_at IS NULL AND y.is_current))
 FROM subscriptions s JOIN subscription_plans p ON p.id=s.plan_id
 WHERE s.workspace_id=wid AND EXISTS(SELECT 1 FROM workspace_members m WHERE m.workspace_id=wid AND m.profile_id=private.actor_id() AND m.status='active')
$$;
GRANT SELECT ON academic_years TO teacherpro_plans;
CREATE POLICY plan_role_read ON academic_years FOR SELECT TO teacherpro_plans USING(true);
CREATE OR REPLACE FUNCTION private.entitlements(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('status',CASE WHEN s.current_period_end<=now() AND s.status IN('trialing','active') THEN 'expired' ELSE s.status END,'endsAt',s.current_period_end,'canceledAt',s.canceled_at,
 'features',jsonb_build_object('export_pdf',false,'export_excel',false,'advanced_reports',false,'academic_rollover',false,'offline_mode',false,'backup_export',false,'advanced_analytics',false,'exam_designer',false,'grades',false,'ai',false)
   ||COALESCE((SELECT jsonb_object_agg(f.feature_key,f.enabled) FROM plan_features f WHERE f.plan_id=s.plan_id AND f.enabled IS NOT NULL),'{}')
   ||CASE WHEN s.legacy_trial_ai AND s.status='trialing' THEN '{"ai":true}'::jsonb ELSE '{}'::jsonb END,
 'limits',jsonb_build_object('max_students',null,'max_classes',null,'max_academic_years',null)||COALESCE((SELECT jsonb_object_agg(f.feature_key,f.limit_value) FROM plan_features f WHERE f.plan_id=s.plan_id AND f.limit_value IS NOT NULL),'{}'),
 'plan',private.plan_info(wid)) FROM subscriptions s WHERE s.workspace_id=wid AND private.is_member(wid)
$$;

-- An ended subscription (trial, paid, cancelled) becomes FREE: active, with a far end date. Called by the server at the
-- start of each request for the signed-in teacher's schools.
CREATE FUNCTION private.subscription_lapse_mine() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();free_id uuid;n integer;BEGIN
 IF actor IS NULL THEN RETURN 0;END IF;
 SELECT id INTO free_id FROM subscription_plans WHERE code='free';
 UPDATE subscriptions s SET plan_id=free_id,status='active',starts_at=now(),current_period_end='9999-12-31 00:00:00+00',canceled_at=NULL,legacy_trial_ai=false,version=version+1
 WHERE s.workspace_id IN(SELECT m.workspace_id FROM workspace_members m WHERE m.profile_id=actor AND m.status='active')
  AND s.plan_id<>free_id AND (s.status IN('expired','canceled','past_due') OR s.current_period_end<=now());
 GET DIAGNOSTICS n=ROW_COUNT;RETURN n;
END $$;
-- Leaving FREE for a paid plan or a trial starts the new period today, not at FREE's far end date.
CREATE FUNCTION private.subscription_from_free() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE free_id uuid;months integer;BEGIN
 SELECT id INTO free_id FROM subscription_plans WHERE code='free';
 IF OLD.plan_id=free_id AND NEW.plan_id<>free_id AND NEW.current_period_end>=OLD.current_period_end THEN
  SELECT period_months INTO months FROM subscription_plans WHERE id=NEW.plan_id;
  NEW.starts_at:=now();
  NEW.current_period_end:=now()+COALESCE(make_interval(months=>months),NEW.current_period_end-OLD.current_period_end);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER subscription_from_free BEFORE UPDATE OF plan_id ON subscriptions FOR EACH ROW EXECUTE FUNCTION private.subscription_from_free();

-- The referral month: a FREE inviter gets a month of the trial plan (no AI); others get a month added. Moving to FREE
-- is never a «first payment», and upgrading from FREE (status already active) is.
CREATE OR REPLACE FUNCTION private.referral_reward() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE r referrals%ROWTYPE;s subscriptions%ROWTYPE;scode text;trial_id uuid;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN NULL;END IF;
 IF EXISTS(SELECT 1 FROM subscription_plans WHERE id=NEW.plan_id AND (code IN('trial','free') OR price_iqd IS NULL)) THEN RETURN NULL;END IF;
 SELECT * INTO r FROM referrals WHERE referred_workspace_id=NEW.workspace_id AND rewarded_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF EXISTS(SELECT 1 FROM referrals WHERE referrer_workspace_id=r.referrer_workspace_id AND rewarded_at IS NOT NULL) THEN RETURN NULL;END IF;
 PERFORM 1 FROM workspaces WHERE id=r.referrer_workspace_id AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT * INTO s FROM subscriptions WHERE workspace_id=r.referrer_workspace_id FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT code INTO scode FROM subscription_plans WHERE id=s.plan_id;
 SELECT id INTO trial_id FROM subscription_plans WHERE code='trial';
 IF scode='free' OR s.status NOT IN('active','trialing') OR s.current_period_end<=now() THEN
  UPDATE subscriptions SET plan_id=trial_id,status='trialing',starts_at=now(),current_period_end=now()+interval '1 month',canceled_at=NULL,legacy_trial_ai=false,version=version+1 WHERE id=s.id;
 ELSE
  UPDATE subscriptions SET current_period_end=s.current_period_end+interval '1 month',version=version+1 WHERE id=s.id;
 END IF;
 UPDATE workspaces SET version=version+1 WHERE id=r.referrer_workspace_id;
 UPDATE referrals SET rewarded_at=now() WHERE referred_workspace_id=r.referred_workspace_id;
 RETURN NULL;
END $$;
DROP TRIGGER referral_reward ON subscriptions;
CREATE TRIGGER referral_reward AFTER UPDATE OF status, plan_id ON subscriptions FOR EACH ROW
 WHEN (NEW.status='active' AND (OLD.status IS DISTINCT FROM 'active' OR OLD.plan_id IS DISTINCT FROM NEW.plan_id)) EXECUTE FUNCTION private.referral_reward();

-- ---------- grades need the «grades» feature ----------
-- Reading and exporting stay open on every plan; writing needs the feature. Erasing a school and the year rollover are
-- exempt so an account never gets stuck.
-- Runs as the writing role (SECURITY INVOKER), so the exempt roles can be recognised; the lookup is a definer helper.
CREATE FUNCTION private.grades_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
DECLARE wid uuid;BEGIN
 IF current_user IN('teacherpro_erasure','teacherpro_deletion','teacherpro_rollover') THEN RETURN COALESCE(NEW,OLD);END IF;
 wid:=CASE WHEN TG_OP='DELETE' THEN OLD.workspace_id ELSE NEW.workspace_id END;
 IF NOT private.plan_feature(wid,'grades') THEN RAISE EXCEPTION 'FEATURE_NOT_IN_PLAN';END IF;
 RETURN COALESCE(NEW,OLD);
END $$;
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['grade_books','grade_columns','grades','dated_scores'] LOOP
 EXECUTE format('CREATE TRIGGER grades_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.grades_guard()',t);
END LOOP;END $$;

-- ---------- six active sections ----------
-- Would this new or restored section (or restored class) go over the limit? Counts active sections of active classes in
-- the same year.
CREATE FUNCTION private.section_over_limit(wid uuid,yid uuid,class_id uuid,section_id uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE lim integer;n integer;adding integer;BEGIN
 SELECT value INTO lim FROM platform_limits WHERE key='max_active_sections';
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
-- Runs as the writing role (SECURITY INVOKER) so the year rollover can be recognised and exempted.
CREATE FUNCTION private.section_limit() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
BEGIN
 IF current_user IN('teacherpro_rollover','teacherpro_erasure','teacherpro_deletion') THEN RETURN NEW;END IF;
 IF NEW.archived_at IS NOT NULL THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' AND OLD.archived_at IS NULL THEN RETURN NEW;END IF;
 IF TG_TABLE_NAME='sections' THEN
  IF private.section_over_limit(NEW.workspace_id,NEW.academic_year_id,NEW.class_id,NEW.id) THEN RAISE EXCEPTION 'SECTION_LIMIT';END IF;
 ELSIF private.section_over_limit(NEW.workspace_id,NEW.academic_year_id,NEW.id,NULL) THEN RAISE EXCEPTION 'SECTION_LIMIT';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER section_limit BEFORE INSERT OR UPDATE OF archived_at ON sections FOR EACH ROW EXECUTE FUNCTION private.section_limit();
CREATE TRIGGER section_limit BEFORE UPDATE OF archived_at ON classes FOR EACH ROW EXECUTE FUNCTION private.section_limit();

-- ---------- AI: PRO (monthly allowance) or a trial from before this migration (old daily allowance) ----------
CREATE OR REPLACE FUNCTION private.ai_take(wid uuid,kind text,fid uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.files_actor();used integer;plan text;lim integer;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.files_member_of(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF kind IS NULL OR kind NOT IN('summary','solve','ask') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 plan:=private.ai_plan(wid);
 IF plan IS NULL THEN RAISE EXCEPTION 'AI_NOT_IN_PLAN';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('ai:'||wid::text,0));
 IF plan='legacy' THEN
  SELECT count(*) INTO used FROM ai_requests r WHERE r.workspace_id=wid AND r.kind<>'query' AND (r.created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date;
  lim:=20;
 ELSE
  SELECT count(*) INTO used FROM ai_requests r WHERE r.workspace_id=wid AND date_trunc('month',r.created_at AT TIME ZONE 'Asia/Baghdad')=date_trunc('month',now() AT TIME ZONE 'Asia/Baghdad');
  SELECT value INTO lim FROM platform_limits WHERE key='ai_text_monthly';
 END IF;
 IF used>=lim THEN RAISE EXCEPTION 'AI_LIMIT';END IF;
 INSERT INTO ai_requests(workspace_id,actor_id,file_id,kind) VALUES(wid,actor,fid,kind);
 RETURN lim-used-1;
END $$;
CREATE OR REPLACE FUNCTION private.ai_left(wid uuid) RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE plan text;BEGIN
 IF NOT private.files_member_of(wid) THEN RETURN NULL;END IF;
 plan:=private.ai_plan(wid);
 IF plan IS NULL THEN RETURN 0;END IF;
 IF plan='legacy' THEN RETURN greatest(0,20-(SELECT count(*)::integer FROM ai_requests r WHERE r.workspace_id=wid AND r.kind<>'query' AND (r.created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date));END IF;
 RETURN greatest(0,(SELECT value FROM platform_limits WHERE key='ai_text_monthly')-(SELECT count(*)::integer FROM ai_requests r WHERE r.workspace_id=wid AND date_trunc('month',r.created_at AT TIME ZONE 'Asia/Baghdad')=date_trunc('month',now() AT TIME ZONE 'Asia/Baghdad')));
END $$;
CREATE OR REPLACE FUNCTION private.ask_take(wid uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.files_actor();used integer;plan text;lim integer;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.files_member_of(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 plan:=private.ai_plan(wid);
 IF plan IS NULL THEN RAISE EXCEPTION 'AI_NOT_IN_PLAN';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('ai:'||wid::text,0));
 IF plan='legacy' THEN
  SELECT count(*) INTO used FROM ai_requests r WHERE r.workspace_id=wid AND r.kind='query' AND (r.created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date;
  lim:=60;
 ELSE
  -- PRO: file answers and assistant questions share one monthly allowance.
  SELECT count(*) INTO used FROM ai_requests r WHERE r.workspace_id=wid AND date_trunc('month',r.created_at AT TIME ZONE 'Asia/Baghdad')=date_trunc('month',now() AT TIME ZONE 'Asia/Baghdad');
  SELECT value INTO lim FROM platform_limits WHERE key='ai_text_monthly';
 END IF;
 IF used>=lim THEN RAISE EXCEPTION 'AI_LIMIT';END IF;
 INSERT INTO ai_requests(workspace_id,actor_id,file_id,kind) VALUES(wid,actor,NULL,'query');
 RETURN lim-used-1;
END $$;
CREATE OR REPLACE FUNCTION private.ask_left(wid uuid) RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE plan text;BEGIN
 IF NOT private.files_member_of(wid) THEN RETURN NULL;END IF;
 plan:=private.ai_plan(wid);
 IF plan IS NULL THEN RETURN 0;END IF;
 IF plan='legacy' THEN RETURN greatest(0,60-(SELECT count(*)::integer FROM ai_requests r WHERE r.workspace_id=wid AND r.kind='query' AND (r.created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date));END IF;
 RETURN private.ai_left(wid);
END $$;

-- Onboarding (copied from 0040): the trial now lasts the trial plan's days (30) instead of a fixed three months.
CREATE OR REPLACE FUNCTION private.onboard(input jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id(); wid uuid; yid uuid; cid uuid; pid uuid; days integer; max_classes integer; receipt public.onboarding_receipts%ROWTYPE; mail text:=lower(btrim(COALESCE(input->>'signInEmail',''))); used boolean:=false;
 digest text:=encode(sha256(convert_to(input::text,'UTF8')),'hex'); item jsonb; sub text; sec text; position integer:=0; section_position integer; sid uuid;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,0));
 SELECT * INTO receipt FROM public.onboarding_receipts WHERE actor_id=actor;
 IF FOUND THEN
   IF EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND status<>'active') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.workspace_members m JOIN public.workspaces w ON w.id=m.workspace_id WHERE m.workspace_id=receipt.workspace_id AND m.profile_id=actor AND m.status='active' AND w.status='active') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
   IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT'; END IF;
   RETURN receipt.workspace_id;
 END IF;
 IF EXISTS(SELECT 1 FROM public.profiles WHERE id=actor) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF jsonb_array_length(input->'subjects') NOT BETWEEN 1 AND 60 OR jsonb_array_length(input->'classes') NOT BETWEEN 1 AND 30 THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
 PERFORM (input->>'operationId')::uuid;
 SELECT id,trial_days INTO pid,days FROM public.subscription_plans WHERE code='trial' AND active;
 IF pid IS NULL THEN RAISE EXCEPTION 'TRIAL_NOT_CONFIGURED'; END IF;
 SELECT limit_value INTO max_classes FROM public.plan_features WHERE plan_id=pid AND feature_key='max_classes';
 IF max_classes IS NULL THEN RAISE EXCEPTION 'TRIAL_NOT_CONFIGURED'; END IF;
 IF jsonb_array_length(input->'classes')>max_classes THEN RAISE EXCEPTION 'ENTITLEMENT_LIMIT'; END IF;
 INSERT INTO public.profiles(id,full_name) VALUES(actor,input->>'fullName');
 INSERT INTO public.workspaces(name,school_name,created_by,passing_score) VALUES(input->>'workspaceName',input->>'schoolName',actor,(input->>'passingScore')::numeric) RETURNING id INTO wid;
 INSERT INTO public.workspace_members(workspace_id,profile_id,role) VALUES(wid,actor,'owner');
 INSERT INTO public.academic_years(workspace_id,name,starts_on,ends_on) VALUES(wid,input->>'yearName',(input->>'startsOn')::date,(input->>'endsOn')::date) RETURNING id INTO yid;
 FOR sub IN SELECT jsonb_array_elements_text(input->'subjects') LOOP INSERT INTO public.subjects(workspace_id,name) VALUES(wid,sub); END LOOP;
 FOR item IN SELECT jsonb_array_elements(input->'classes') LOOP
   IF jsonb_array_length(item->'sections') NOT BETWEEN 1 AND 15 THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
   IF item ? 'subjects' AND (jsonb_typeof(item->'subjects')<>'array' OR jsonb_array_length(item->'subjects')>30) THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
   INSERT INTO public.classes(workspace_id,academic_year_id,name,sort_order) VALUES(wid,yid,item->>'name',position) RETURNING id INTO cid;
   position:=position+1;section_position:=0;
   FOR sec IN SELECT jsonb_array_elements_text(item->'sections') LOOP
     INSERT INTO public.sections(workspace_id,academic_year_id,class_id,name,sort_order) VALUES(wid,yid,cid,sec,section_position);section_position:=section_position+1;
   END LOOP;
   -- A class subject must be one of the workspace subjects sent above.
   FOR sub IN SELECT jsonb_array_elements_text(COALESCE(item->'subjects','[]'::jsonb)) LOOP
     SELECT id INTO sid FROM public.subjects WHERE workspace_id=wid AND name=sub;
     IF sid IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
     INSERT INTO public.class_subjects(workspace_id,academic_year_id,class_id,subject_id) VALUES(wid,yid,cid,sid);
   END LOOP;
 END LOOP;
 -- One trial per sign-in email, even after the account was deleted: a returning email starts without a trial.
 IF mail<>'' THEN
   INSERT INTO public.trial_history(email_hash) VALUES(encode(sha256(convert_to(mail,'UTF8')),'hex')) ON CONFLICT DO NOTHING;
   used:=NOT FOUND;
 END IF;
 IF used THEN
   INSERT INTO public.subscriptions(workspace_id,plan_id,status,current_period_end) VALUES(wid,pid,'expired',now()+interval '1 second');
 ELSE
   INSERT INTO public.subscriptions(workspace_id,plan_id,status,current_period_end) VALUES(wid,pid,'trialing',now()+make_interval(days=>days));
 END IF;
 INSERT INTO public.onboarding_receipts(actor_id,operation_id,payload_hash,workspace_id) VALUES(actor,(input->>'operationId')::uuid,digest,wid);
 INSERT INTO public.audit_logs(workspace_id,actor_id,action,operation_id) VALUES(wid,actor,'workspace.onboarded',(input->>'operationId')::uuid);
 RETURN wid;
END $$;

-- Ownership and access.
DO $$DECLARE f text;BEGIN FOREACH f IN ARRAY ARRAY['plan_feature(uuid,text)','ai_plan(uuid)','plan_info(uuid)','subscription_lapse_mine()','subscription_from_free()','section_over_limit(uuid,uuid,uuid,uuid)'] LOOP
 EXECUTE format('ALTER FUNCTION private.%s OWNER TO teacherpro_plans',f);
 EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC',f);
END LOOP;END $$;
GRANT EXECUTE ON FUNCTION private.subscription_lapse_mine(), private.plan_info(uuid), private.plan_feature(uuid,text) TO teacherpro_app;
GRANT EXECUTE ON FUNCTION private.plan_info(uuid) TO teacherpro_academic;
GRANT EXECUTE ON FUNCTION private.ai_plan(uuid), private.plan_feature(uuid,text) TO teacherpro_files, teacherpro_plans;
GRANT EXECUTE ON FUNCTION private.ai_plan(uuid) TO teacherpro_app;
-- The two guards run as whichever role writes grades or sections; their only lookups (a yes/no per school) are open to it.
GRANT EXECUTE ON FUNCTION private.plan_feature(uuid,text), private.section_over_limit(uuid,uuid,uuid,uuid) TO PUBLIC;
REVOKE CREATE ON SCHEMA private FROM teacherpro_plans, teacherpro_bootstrap, teacherpro_files;
REVOKE teacherpro_plans, teacherpro_bootstrap, teacherpro_files, teacherpro_guard FROM CURRENT_USER;

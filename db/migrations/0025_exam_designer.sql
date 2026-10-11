-- Exam paper designer: a new plan feature (exam_designer, plus/pro plans and the trial) and saved exams per workspace.
GRANT teacherpro_bootstrap, teacherpro_academic, teacherpro_erasure TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_bootstrap, teacherpro_academic, teacherpro_erasure;

-- 1. The feature key joins the fixed list every plan configuration must state.
CREATE OR REPLACE FUNCTION private.configure_plan(input jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE pid uuid;k text;BEGIN
 IF jsonb_typeof(input)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(input))<>7 OR COALESCE(input->>'priceIqd','') !~ '^\d+$' OR COALESCE(input->>'periodMonths','') !~ '^\d+$' OR jsonb_typeof(input->'published') IS DISTINCT FROM 'boolean' OR jsonb_typeof(input->'features') IS DISTINCT FROM 'object' OR jsonb_typeof(input->'limits') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF input->>'code' !~ '^[a-z][a-z0-9_]{1,39}$' OR input->>'code'='trial' OR char_length(input->>'name') NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(input->'features'))<>8 OR (SELECT count(*) FROM jsonb_object_keys(input->'limits'))<>3 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO subscription_plans(code,name,trial_days,price_iqd,period_months,published) VALUES(input->>'code',input->>'name',1,(input->>'priceIqd')::integer,(input->>'periodMonths')::integer,(input->>'published')::boolean)
 ON CONFLICT(code) DO UPDATE SET name=excluded.name,price_iqd=excluded.price_iqd,period_months=excluded.period_months,published=excluded.published RETURNING id INTO pid;
 IF (input->>'periodMonths')::integer NOT IN(1,3,6,12) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 FOREACH k IN ARRAY ARRAY['export_pdf','export_excel','advanced_reports','academic_rollover','offline_mode','backup_export','advanced_analytics','exam_designer'] LOOP
 IF jsonb_typeof(input->'features'->k)<>'boolean' OR input->'features'->k IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO plan_features(plan_id,feature_key,enabled) VALUES(pid,k,(input->'features'->>k)::boolean) ON CONFLICT(plan_id,feature_key) DO UPDATE SET enabled=excluded.enabled,limit_value=NULL;
 END LOOP;
 FOREACH k IN ARRAY ARRAY['max_students','max_classes','max_academic_years'] LOOP
 IF input->'limits'->k IS NULL OR (input->'limits'->>k) !~ '^\d+$' OR (input->'limits'->>k)::integer>1000000 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO plan_features(plan_id,feature_key,limit_value) VALUES(pid,k,(input->'limits'->>k)::integer) ON CONFLICT(plan_id,feature_key) DO UPDATE SET limit_value=excluded.limit_value,enabled=NULL;
 END LOOP;RETURN pid;
END $$;
CREATE OR REPLACE FUNCTION private.configure_trial_features(input jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE pid uuid;k text;BEGIN SELECT id INTO pid FROM subscription_plans WHERE code='trial';IF pid IS NULL THEN RAISE EXCEPTION 'TRIAL_NOT_CONFIGURED';END IF;
 IF jsonb_typeof(input)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(input))<>8 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 FOREACH k IN ARRAY ARRAY['export_pdf','export_excel','advanced_reports','academic_rollover','offline_mode','backup_export','advanced_analytics','exam_designer'] LOOP
 IF input->k IS NULL OR jsonb_typeof(input->k)<>'boolean' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO plan_features(plan_id,feature_key,enabled) VALUES(pid,k,(input->>k)::boolean) ON CONFLICT(plan_id,feature_key) DO UPDATE SET enabled=excluded.enabled,limit_value=NULL;
 END LOOP;END $$;
CREATE OR REPLACE FUNCTION private.entitlements(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('status',CASE WHEN s.current_period_end<=now() AND s.status IN('trialing','active') THEN 'expired' ELSE s.status END,'endsAt',s.current_period_end,'canceledAt',s.canceled_at,
 'features',jsonb_build_object('export_pdf',false,'export_excel',false,'advanced_reports',false,'academic_rollover',false,'offline_mode',false,'backup_export',false,'advanced_analytics',false,'exam_designer',false)||COALESCE((SELECT jsonb_object_agg(f.feature_key,f.enabled) FROM plan_features f WHERE f.plan_id=s.plan_id AND f.enabled IS NOT NULL),'{}'),
 'limits',jsonb_build_object('max_students',null,'max_classes',null,'max_academic_years',null)||COALESCE((SELECT jsonb_object_agg(f.feature_key,f.limit_value) FROM plan_features f WHERE f.plan_id=s.plan_id AND f.limit_value IS NOT NULL),'{}')) FROM subscriptions s WHERE s.workspace_id=wid AND private.is_member(wid)
$$;
GRANT EXECUTE ON FUNCTION private.entitlements(uuid) TO teacherpro_academic;
-- Existing plans: on for the plus and pro plans and the trial, off elsewhere.
INSERT INTO plan_features(plan_id,feature_key,enabled)
 SELECT id,'exam_designer',(code='trial' OR code ~ '^(plus|pro)_') FROM subscription_plans
 ON CONFLICT(plan_id,feature_key) DO NOTHING;

-- 2. Saved exams. Any active member may write; the plan must include the feature and the subscription be active.
CREATE TABLE exams(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES workspaces(id),title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 150),
 document jsonb NOT NULL CHECK(jsonb_typeof(document)='object' AND octet_length(document::text)<=262144),
 created_by uuid NOT NULL REFERENCES profiles(id),updated_by uuid NOT NULL REFERENCES profiles(id),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),version bigint NOT NULL DEFAULT 1 CHECK(version>0));
CREATE INDEX exams_workspace ON exams(workspace_id,updated_at DESC);
ALTER TABLE exams ENABLE ROW LEVEL SECURITY;ALTER TABLE exams FORCE ROW LEVEL SECURITY;
CREATE POLICY exams_read ON exams FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id));
CREATE POLICY exams_helper ON exams TO teacherpro_academic USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id));
GRANT SELECT ON exams TO teacherpro_app;GRANT SELECT,INSERT,UPDATE,DELETE ON exams TO teacherpro_academic;

CREATE FUNCTION private.exam_save(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid;act text:=cmd->>'action';eid uuid;ver bigint;doc jsonb:=cmd->'document';t text:=btrim(cmd->>'title');e exams%ROWTYPE;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF jsonb_typeof(cmd) IS DISTINCT FROM 'object' OR act IS NULL OR act NOT IN('create','update','delete') OR COALESCE(cmd->>'workspaceId','') !~ '^[0-9a-fA-F-]{36}$'
  OR cmd-ARRAY['action','workspaceId','examId','version','title','document']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF act IN('create','update') AND (t IS NULL OR char_length(t) NOT BETWEEN 1 AND 150 OR jsonb_typeof(doc) IS DISTINCT FROM 'object' OR octet_length(doc::text)>262144) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF act IN('update','delete') AND (COALESCE(cmd->>'examId','') !~ '^[0-9a-fA-F-]{36}$' OR COALESCE(cmd->>'version','') !~ '^\d+$') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 wid:=(cmd->>'workspaceId')::uuid;
 PERFORM 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id JOIN workspaces w ON w.id=m.workspace_id
  WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' AND w.status='active' FOR SHARE OF m;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 IF COALESCE((private.entitlements(wid)->'features'->>'exam_designer')::boolean,false) IS NOT TRUE THEN RAISE EXCEPTION 'FEATURE_NOT_ENABLED';END IF;
 IF act='create' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('exams.'||wid::text,0));
  IF (SELECT count(*) FROM exams WHERE workspace_id=wid)>=300 THEN RAISE EXCEPTION 'ENTITLEMENT_LIMIT';END IF;
  INSERT INTO exams(workspace_id,title,document,created_by,updated_by) VALUES(wid,t,doc,actor,actor) RETURNING * INTO e;
 ELSE
  eid:=(cmd->>'examId')::uuid;ver:=(cmd->>'version')::bigint;
  SELECT * INTO e FROM exams WHERE id=eid AND workspace_id=wid FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
  IF e.version<>ver THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
  IF act='delete' THEN DELETE FROM exams WHERE id=eid;RETURN jsonb_build_object('id',eid,'deleted',true);END IF;
  UPDATE exams SET title=t,document=doc,updated_by=actor,updated_at=now(),version=version+1 WHERE id=eid RETURNING * INTO e;
 END IF;
 RETURN jsonb_build_object('id',e.id,'version',e.version,'updatedAt',e.updated_at);
END $$;
ALTER FUNCTION private.exam_save(jsonb) OWNER TO teacherpro_academic;
REVOKE ALL ON FUNCTION private.exam_save(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.exam_save(jsonb) TO teacherpro_app;

-- 3. Erasing a workspace removes its exams together with its report templates.
GRANT SELECT,DELETE ON exams TO teacherpro_erasure;
CREATE POLICY erasure_scope ON exams TO teacherpro_erasure USING(true) WITH CHECK(true);
CREATE OR REPLACE FUNCTION private.report_templates_erase() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN DELETE FROM report_templates WHERE workspace_id=NEW.id;DELETE FROM exams WHERE workspace_id=NEW.id;RETURN NULL;END $$;

REVOKE CREATE ON SCHEMA private FROM teacherpro_bootstrap, teacherpro_academic, teacherpro_erasure;
REVOKE teacherpro_bootstrap, teacherpro_academic, teacherpro_erasure FROM CURRENT_USER;

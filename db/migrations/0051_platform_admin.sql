-- Phase 6 of the 2026-11 plan: the platform owner manages the platform limits (active sections, monthly AI text and
-- photo allowances, the estimated cost of an AI request) from the admin panel instead of SQL, and reads AI use per school
-- and per kind for a month, with an estimated cost. Every change is written to the platform audit log with its reason.
-- Reading needs plans.read; changing needs plans.write; the usage report needs overview.read.
-- Rollback: drop private.platform_limits_list, private.platform_limit_set and private.ai_usage_report; restore the key
-- check of platform_limits from 0045 (after deleting the two cost rows).
GRANT teacherpro_plans, teacherpro_guard TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_plans;

ALTER TABLE platform_limits DROP CONSTRAINT platform_limits_key_check;
ALTER TABLE platform_limits ADD CONSTRAINT platform_limits_key_check CHECK(key IN('max_active_sections','ai_text_monthly','ai_vision_monthly','ai_cost_text_iqd','ai_cost_vision_iqd'));
-- Row security is forced on platform_limits; this policy lets the migration (a member of teacherpro_plans) add rows. The
-- role itself has no INSERT privilege, so the app can never add a limit.
CREATE POLICY plan_role_insert ON platform_limits FOR INSERT TO teacherpro_plans WITH CHECK(true);
-- Estimated dinars per request; 0 until the owner measures real use (the plan asks for 50–100 real requests first).
INSERT INTO platform_limits(key,value) VALUES('ai_cost_text_iqd',0),('ai_cost_vision_iqd',0) ON CONFLICT(key) DO NOTHING;

GRANT UPDATE(value,updated_at) ON platform_limits TO teacherpro_plans;
CREATE POLICY plan_role_write ON platform_limits FOR UPDATE TO teacherpro_plans USING(true) WITH CHECK(true);
GRANT SELECT ON ai_requests TO teacherpro_plans;
CREATE POLICY plan_role_read ON ai_requests FOR SELECT TO teacherpro_plans USING(true);
GRANT SELECT ON workspaces TO teacherpro_plans;
CREATE POLICY plan_role_read ON workspaces FOR SELECT TO teacherpro_plans USING(true);
GRANT SELECT, INSERT ON platform_audit_logs TO teacherpro_plans;
CREATE POLICY plan_role_audit_read ON platform_audit_logs FOR SELECT TO teacherpro_plans USING(action='limit.update');
CREATE POLICY plan_role_audit ON platform_audit_logs FOR INSERT TO teacherpro_plans WITH CHECK(true);
GRANT EXECUTE ON FUNCTION private.admin_permission(text) TO teacherpro_plans;

CREATE FUNCTION private.platform_limits_list() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.admin_permission('plans.read') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 RETURN (SELECT jsonb_object_agg(key,jsonb_build_object('value',value,'updatedAt',updated_at)) FROM platform_limits);
END $$;
-- cmd: {operationId, key, value, reason}
CREATE FUNCTION private.platform_limit_set(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();old integer;val integer;op uuid;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.admin_permission('plans.write') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF jsonb_typeof(cmd)<>'object' OR cmd-ARRAY['operationId','key','value','reason']<>'{}'::jsonb OR jsonb_typeof(cmd->'value')<>'number'
  OR char_length(btrim(COALESCE(cmd->>'reason',''))) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 BEGIN op:=(cmd->>'operationId')::uuid;val:=(cmd->>'value')::integer;EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 IF val<>(cmd->>'value')::numeric THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 -- Sensible bounds per key: at least one section, allowances within reason.
 IF (cmd->>'key'='max_active_sections' AND val NOT BETWEEN 1 AND 200)
  OR (cmd->>'key' IN('ai_text_monthly','ai_vision_monthly') AND val NOT BETWEEN 0 AND 10000)
  OR (cmd->>'key' IN('ai_cost_text_iqd','ai_cost_vision_iqd') AND val NOT BETWEEN 0 AND 100000) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 SELECT value INTO old FROM platform_limits WHERE key=cmd->>'key' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF EXISTS(SELECT 1 FROM platform_audit_logs WHERE actor_id=actor AND operation_id=op) THEN RETURN jsonb_build_object('key',cmd->>'key','value',(SELECT value FROM platform_limits WHERE key=cmd->>'key'));END IF;
 UPDATE platform_limits SET value=val,updated_at=now() WHERE key=cmd->>'key';
 INSERT INTO platform_audit_logs(actor_id,source,action,target_type,target_id,reason,operation_id,metadata)
 VALUES(actor,'platform_admin','limit.update','platform_limit',md5('platform_limit:'||(cmd->>'key'))::uuid,btrim(cmd->>'reason'),op,jsonb_build_object('key',cmd->>'key','before',old,'after',val));
 RETURN jsonb_build_object('key',cmd->>'key','value',val);
END $$;
-- AI use in one Baghdad month ('YYYY-MM'): per school (top 200) and per kind, with the estimated cost.
CREATE FUNCTION private.ai_usage_report(month text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE start_at timestamptz;end_at timestamptz;text_cost integer;vision_cost integer;BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.admin_permission('overview.read') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF month IS NULL OR month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 start_at:=((month||'-01')::date::timestamp) AT TIME ZONE 'Asia/Baghdad';
 end_at:=(((month||'-01')::date+interval '1 month')::timestamp) AT TIME ZONE 'Asia/Baghdad';
 SELECT value INTO text_cost FROM platform_limits WHERE key='ai_cost_text_iqd';
 SELECT value INTO vision_cost FROM platform_limits WHERE key='ai_cost_vision_iqd';
 RETURN jsonb_build_object('month',month,'costText',COALESCE(text_cost,0),'costVision',COALESCE(vision_cost,0),
  'kinds',(SELECT COALESCE(jsonb_object_agg(kind,n),'{}') FROM (SELECT kind,count(*) n FROM ai_requests WHERE created_at>=start_at AND created_at<end_at GROUP BY kind) k),
  'schools',(SELECT COALESCE(jsonb_agg(jsonb_build_object('workspaceId',x.workspace_id,'name',w.name,'school',w.school_name,'text',x.text_n,'vision',x.vision_n,
     'cost',x.text_n*COALESCE(text_cost,0)+x.vision_n*COALESCE(vision_cost,0)) ORDER BY x.text_n+x.vision_n DESC),'[]')
   FROM (SELECT workspace_id,count(*) FILTER (WHERE kind<>'roster') text_n,count(*) FILTER (WHERE kind='roster') vision_n
     FROM ai_requests WHERE created_at>=start_at AND created_at<end_at GROUP BY workspace_id ORDER BY count(*) DESC LIMIT 200) x
   JOIN workspaces w ON w.id=x.workspace_id));
END $$;

DO $$DECLARE f text;BEGIN FOREACH f IN ARRAY ARRAY['platform_limits_list()','platform_limit_set(jsonb)','ai_usage_report(text)'] LOOP
 EXECUTE format('ALTER FUNCTION private.%s OWNER TO teacherpro_plans',f);
 EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC',f);
END LOOP;END $$;
GRANT EXECUTE ON FUNCTION private.platform_limits_list(), private.platform_limit_set(jsonb), private.ai_usage_report(text) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_plans;
REVOKE teacherpro_plans, teacherpro_guard FROM CURRENT_USER;

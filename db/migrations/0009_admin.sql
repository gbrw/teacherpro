CREATE ROLE teacherpro_admin NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_admin,teacherpro_guard,teacherpro_bootstrap TO CURRENT_USER;
GRANT USAGE,CREATE ON SCHEMA private TO teacherpro_admin,teacherpro_guard,teacherpro_bootstrap;
GRANT USAGE ON SCHEMA public TO teacherpro_admin;
ALTER TABLE subscription_plans ADD COLUMN version bigint NOT NULL DEFAULT 1 CHECK(version>0);
CREATE TABLE platform_admin_roles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code text NOT NULL UNIQUE,name text NOT NULL,permissions jsonb NOT NULL CHECK(jsonb_typeof(permissions)='array'),version bigint NOT NULL DEFAULT 1 CHECK(version>0));
CREATE TABLE platform_admin_members(profile_id uuid PRIMARY KEY REFERENCES profiles(id),role_id uuid NOT NULL REFERENCES platform_admin_roles(id),status text NOT NULL CHECK(status IN('active','revoked')),version bigint NOT NULL DEFAULT 1 CHECK(version>0));
CREATE TABLE platform_audit_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),actor_id uuid REFERENCES profiles(id),source text NOT NULL CHECK(source IN('platform_admin','schema_owner')),action text NOT NULL,target_type text NOT NULL,target_id uuid NOT NULL,reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 5 AND 500),operation_id uuid NOT NULL,metadata jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(actor_id,operation_id));
CREATE INDEX platform_audit_time ON platform_audit_logs(created_at DESC);
CREATE TABLE platform_admin_receipts(actor_id uuid NOT NULL REFERENCES profiles(id),operation_id uuid NOT NULL,payload_hash text NOT NULL,result jsonb NOT NULL,PRIMARY KEY(actor_id,operation_id));
CREATE TABLE private.platform_provision_receipts(operation_id uuid PRIMARY KEY,payload_hash text NOT NULL);
CREATE TABLE operational_flags(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),key text NOT NULL UNIQUE CHECK(key IN('allow_trial_onboarding','allow_checkout','allow_offline_download','allow_report_export','allow_promotion')),enabled boolean NOT NULL DEFAULT true,version bigint NOT NULL DEFAULT 1 CHECK(version>0));
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['platform_admin_roles','platform_admin_members','platform_audit_logs','platform_admin_receipts','operational_flags'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY owner_provision ON public.%I TO teacherpro_bootstrap USING(true) WITH CHECK(true)',t);
 END LOOP;END $$;
ALTER TABLE private.platform_provision_receipts ENABLE ROW LEVEL SECURITY;ALTER TABLE private.platform_provision_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_provision ON private.platform_provision_receipts TO teacherpro_bootstrap USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE ON platform_admin_roles,platform_admin_members TO teacherpro_bootstrap;
GRANT SELECT,INSERT ON platform_audit_logs,private.platform_provision_receipts TO teacherpro_bootstrap;
GRANT SELECT ON platform_admin_roles,platform_admin_members,operational_flags TO teacherpro_guard;
CREATE POLICY guard_read ON platform_admin_roles FOR SELECT TO teacherpro_guard USING(true);
CREATE POLICY guard_read ON platform_admin_members FOR SELECT TO teacherpro_guard USING(true);
CREATE POLICY guard_read ON operational_flags FOR SELECT TO teacherpro_guard USING(true);
INSERT INTO operational_flags(key) VALUES('allow_trial_onboarding'),('allow_checkout'),('allow_offline_download'),('allow_report_export'),('allow_promotion');
INSERT INTO platform_admin_roles(code,name,permissions) VALUES
 ('operator','مدير المنصة','["overview.read","users.read","users.suspend","workspaces.read","workspaces.suspend","plans.read","plans.write","subscriptions.read","trials.extend","payments.read","audit.read","flags.read","flags.write","support.read"]'),
 ('auditor','مراجع','["overview.read","users.read","workspaces.read","plans.read","subscriptions.read","payments.read","audit.read","flags.read","support.read"]'),
 ('support','دعم','["users.read","workspaces.read","subscriptions.read","support.read"]');
CREATE FUNCTION private.admin_identity() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('actorId',p.id,'roleName',r.name,'permissions',r.permissions) FROM profiles p JOIN platform_admin_members m ON m.profile_id=p.id JOIN platform_admin_roles r ON r.id=m.role_id WHERE p.id=private.actor_id() AND p.status='active' AND m.status='active'
$$;
ALTER FUNCTION private.admin_identity() OWNER TO teacherpro_guard;REVOKE ALL ON FUNCTION private.admin_identity() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.admin_identity() TO teacherpro_app,teacherpro_admin;
CREATE FUNCTION private.admin_permission(permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT EXISTS(SELECT 1 FROM profiles p JOIN platform_admin_members m ON m.profile_id=p.id JOIN platform_admin_roles r ON r.id=m.role_id WHERE p.id=private.actor_id() AND p.status='active' AND m.status='active' AND r.permissions ? permission)
$$;
ALTER FUNCTION private.admin_permission(text) OWNER TO teacherpro_guard;REVOKE ALL ON FUNCTION private.admin_permission(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.admin_permission(text),private.actor_id() TO teacherpro_app,teacherpro_admin;
CREATE FUNCTION private.flag_enabled(flag text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$SELECT COALESCE((SELECT enabled FROM operational_flags WHERE key=flag),false)$$;
ALTER FUNCTION private.flag_enabled(text) OWNER TO teacherpro_guard;REVOKE ALL ON FUNCTION private.flag_enabled(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.flag_enabled(text) TO teacherpro_app;

-- No table or role privileges are added to teacherpro_app. The NOLOGIN helper
-- reads account/workspace metadata and usage counts through specific policies.
GRANT SELECT ON profiles,workspace_members,workspaces,subscriptions,subscription_plans,plan_features,payment_checkouts,platform_admin_roles,platform_admin_members,platform_audit_logs,platform_admin_receipts,operational_flags TO teacherpro_admin;
GRANT SELECT(workspace_id) ON students,classes,academic_years TO teacherpro_admin;
GRANT UPDATE(status,version) ON profiles,workspaces TO teacherpro_admin;
GRANT UPDATE(status,current_period_end,version) ON subscriptions TO teacherpro_admin;
GRANT UPDATE(version) ON platform_admin_members,platform_admin_roles TO teacherpro_admin;
GRANT UPDATE(enabled,version) ON operational_flags TO teacherpro_admin;
GRANT UPDATE(version) ON subscription_plans TO teacherpro_admin;
GRANT INSERT ON platform_audit_logs,platform_admin_receipts TO teacherpro_admin;
CREATE POLICY admin_profile_read ON profiles FOR SELECT TO teacherpro_admin USING(id=private.actor_id() OR private.admin_permission('users.read') OR private.admin_permission('users.suspend') OR private.admin_permission('workspaces.read') OR private.admin_permission('audit.read') OR private.admin_permission('overview.read'));
CREATE POLICY admin_profile_write ON profiles FOR UPDATE TO teacherpro_admin USING(id=private.actor_id() OR private.admin_permission('users.suspend')) WITH CHECK(id<>private.actor_id() AND private.admin_permission('users.suspend'));
CREATE POLICY admin_membership_metadata ON workspace_members FOR SELECT TO teacherpro_admin USING(private.admin_permission('users.read') OR private.admin_permission('workspaces.read'));
CREATE POLICY admin_workspace_read ON workspaces FOR SELECT TO teacherpro_admin USING(private.admin_permission('workspaces.read') OR private.admin_permission('workspaces.suspend') OR private.admin_permission('subscriptions.read') OR private.admin_permission('trials.extend') OR private.admin_permission('payments.read') OR private.admin_permission('overview.read'));
CREATE POLICY admin_workspace_write ON workspaces FOR UPDATE TO teacherpro_admin USING(private.admin_permission('workspaces.suspend') OR private.admin_permission('trials.extend')) WITH CHECK(private.admin_permission('workspaces.suspend') OR private.admin_permission('trials.extend'));
CREATE POLICY admin_sub_read ON subscriptions FOR SELECT TO teacherpro_admin USING(private.admin_permission('subscriptions.read') OR private.admin_permission('trials.extend') OR private.admin_permission('overview.read'));
CREATE POLICY admin_sub_write ON subscriptions FOR UPDATE TO teacherpro_admin USING(private.admin_permission('trials.extend')) WITH CHECK(private.admin_permission('trials.extend'));
CREATE POLICY admin_plan_read ON subscription_plans FOR SELECT TO teacherpro_admin USING(private.admin_permission('plans.read') OR private.admin_permission('plans.write') OR private.admin_permission('subscriptions.read') OR private.admin_permission('trials.extend'));
CREATE POLICY admin_plan_lock ON subscription_plans FOR UPDATE TO teacherpro_admin USING(private.admin_permission('plans.write')) WITH CHECK(false);
CREATE POLICY admin_features_read ON plan_features FOR SELECT TO teacherpro_admin USING(private.admin_permission('plans.read') OR private.admin_permission('plans.write'));
CREATE POLICY admin_payments_read ON payment_checkouts FOR SELECT TO teacherpro_admin USING(private.admin_permission('payments.read') OR private.admin_permission('overview.read'));
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['students','classes','academic_years'] LOOP EXECUTE format('CREATE POLICY admin_usage ON public.%I FOR SELECT TO teacherpro_admin USING(private.admin_permission(''workspaces.read''))',t);END LOOP;END $$;
CREATE POLICY admin_role_read ON platform_admin_roles FOR SELECT TO teacherpro_admin USING(EXISTS(SELECT 1 FROM platform_admin_members m WHERE m.profile_id=private.actor_id() AND m.role_id=platform_admin_roles.id AND m.status='active'));
CREATE POLICY admin_role_lock ON platform_admin_roles FOR UPDATE TO teacherpro_admin USING(EXISTS(SELECT 1 FROM platform_admin_members m WHERE m.profile_id=private.actor_id() AND m.role_id=platform_admin_roles.id AND m.status='active')) WITH CHECK(false);
CREATE POLICY admin_member_read ON platform_admin_members FOR SELECT TO teacherpro_admin USING(profile_id=private.actor_id() OR private.admin_permission('users.suspend'));
CREATE POLICY admin_member_lock ON platform_admin_members FOR UPDATE TO teacherpro_admin USING(profile_id=private.actor_id()) WITH CHECK(false);
CREATE POLICY admin_audit_read ON platform_audit_logs FOR SELECT TO teacherpro_admin USING(private.admin_permission('audit.read'));
CREATE POLICY admin_audit_insert ON platform_audit_logs FOR INSERT TO teacherpro_admin WITH CHECK(actor_id=private.actor_id() AND source='platform_admin' AND private.admin_identity() IS NOT NULL);
CREATE POLICY admin_receipt_self ON platform_admin_receipts TO teacherpro_admin USING(actor_id=private.actor_id() AND private.admin_identity() IS NOT NULL) WITH CHECK(actor_id=private.actor_id() AND private.admin_identity() IS NOT NULL);
CREATE POLICY admin_flags_read ON operational_flags FOR SELECT TO teacherpro_admin USING(private.admin_permission('flags.read') OR private.admin_permission('flags.write'));
CREATE POLICY admin_flags_write ON operational_flags FOR UPDATE TO teacherpro_admin USING(private.admin_permission('flags.write')) WITH CHECK(private.admin_permission('flags.write'));
GRANT EXECUTE ON FUNCTION private.configure_plan(jsonb),private.configure_trial(integer,integer,integer,integer),private.configure_trial_features(jsonb) TO teacherpro_admin;

CREATE FUNCTION private.admin_authorize(permission text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE rid uuid;BEGIN
 PERFORM 1 FROM profiles WHERE id=private.actor_id() AND status='active' FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT role_id INTO rid FROM platform_admin_members WHERE profile_id=private.actor_id() AND status='active' FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM platform_admin_roles WHERE id=rid AND permissions ? permission FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
END $$;
ALTER FUNCTION private.admin_authorize(text) OWNER TO teacherpro_admin;REVOKE ALL ON FUNCTION private.admin_authorize(text) FROM PUBLIC;

CREATE FUNCTION private.admin_snapshot(tab text,page integer,query text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE identity jsonb:=private.admin_identity();permission text;items jsonb:='[]';total bigint:=0;overview jsonb;support jsonb;offset_rows integer;BEGIN
 permission:=CASE tab WHEN 'overview' THEN 'overview.read' WHEN 'users' THEN 'users.read' WHEN 'workspaces' THEN 'workspaces.read' WHEN 'plans' THEN 'plans.read' WHEN 'subscriptions' THEN 'subscriptions.read' WHEN 'payments' THEN 'payments.read' WHEN 'audit' THEN 'audit.read' WHEN 'flags' THEN 'flags.read' WHEN 'support' THEN 'support.read' END;
 IF identity IS NULL OR permission IS NULL OR NOT private.admin_permission(permission) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF page NOT BETWEEN 1 AND 10000 OR char_length(query)>80 OR page IS NULL OR query IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;offset_rows:=(page-1)*25;
 IF tab='overview' THEN
 SELECT jsonb_build_object('users',(SELECT count(*) FROM profiles),'workspaces',(SELECT count(*) FROM workspaces),'suspendedUsers',(SELECT count(*) FROM profiles WHERE status='suspended'),'suspendedWorkspaces',(SELECT count(*) FROM workspaces WHERE status='suspended'),'activeSubscriptions',(SELECT count(*) FROM subscriptions WHERE status='active' AND current_period_end>now()),'trialSubscriptions',(SELECT count(*) FROM subscriptions WHERE status='trialing' AND current_period_end>now()),'expiredSubscriptions',(SELECT count(*) FROM subscriptions WHERE status='expired' OR (status IN('active','trialing') AND current_period_end<=now())),'testCheckouts',(SELECT count(*) FROM payment_checkouts)) INTO overview;
 ELSIF tab='users' THEN
 SELECT count(*) INTO total FROM profiles WHERE strpos(lower(full_name),lower(query))>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',p.id,'version',p.version,'name',p.full_name,'status',p.status,'createdAt',p.created_at,'centralAdmin',EXISTS(SELECT 1 FROM platform_admin_members am WHERE am.profile_id=p.id AND am.status='active'),'workspaceCount',(SELECT count(*) FROM workspace_members m WHERE m.profile_id=p.id AND m.status='active')) row FROM profiles p WHERE strpos(lower(p.full_name),lower(query))>0 ORDER BY p.created_at DESC,p.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='workspaces' THEN
 SELECT count(*) INTO total FROM workspaces WHERE strpos(lower(name||' '||school_name),lower(query))>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',w.id,'version',w.version,'name',w.name,'schoolName',w.school_name,'status',w.status,'ownerName',(SELECT full_name FROM profiles WHERE id=w.created_by),'createdAt',w.created_at,'students',(SELECT count(*) FROM students WHERE workspace_id=w.id),'classes',(SELECT count(*) FROM classes WHERE workspace_id=w.id),'years',(SELECT count(*) FROM academic_years WHERE workspace_id=w.id)) row FROM workspaces w WHERE strpos(lower(w.name||' '||w.school_name),lower(query))>0 ORDER BY w.created_at DESC,w.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='plans' THEN
 SELECT count(*) INTO total FROM subscription_plans WHERE strpos(lower(name||' '||code),lower(query))>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',p.id,'version',p.version,'code',p.code,'name',p.name,'active',p.active,'published',p.published,'trialDays',p.trial_days,'priceIqd',p.price_iqd,'periodMonths',p.period_months,'features',jsonb_build_object('export_pdf',false,'export_excel',false,'advanced_reports',false,'academic_rollover',false,'offline_mode',false,'backup_export',false,'advanced_analytics',false)||COALESCE((SELECT jsonb_object_agg(feature_key,enabled) FROM plan_features WHERE plan_id=p.id AND enabled IS NOT NULL),'{}'),'limits',jsonb_build_object('max_students',null,'max_classes',null,'max_academic_years',null)||COALESCE((SELECT jsonb_object_agg(feature_key,limit_value) FROM plan_features WHERE plan_id=p.id AND limit_value IS NOT NULL),'{}')) row FROM subscription_plans p WHERE strpos(lower(p.name||' '||p.code),lower(query))>0 ORDER BY p.code,p.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='subscriptions' THEN
 SELECT count(*) INTO total FROM subscriptions s JOIN workspaces w ON w.id=s.workspace_id WHERE strpos(lower(w.name),lower(query))>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',s.id,'version',s.version,'workspaceId',w.id,'workspaceName',w.name,'planName',p.name,'planCode',p.code,'status',CASE WHEN s.status IN('active','trialing') AND s.current_period_end<=now() THEN 'expired' ELSE s.status END,'endsAt',s.current_period_end) row FROM subscriptions s JOIN workspaces w ON w.id=s.workspace_id JOIN subscription_plans p ON p.id=s.plan_id WHERE strpos(lower(w.name),lower(query))>0 ORDER BY s.current_period_end,s.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='payments' THEN
 SELECT count(*) INTO total FROM payment_checkouts c JOIN workspaces w ON w.id=c.workspace_id WHERE strpos(lower(w.name||' '||c.plan_name),lower(query))>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',c.id,'version',1,'workspaceName',w.name,'planName',c.plan_name,'amountIqd',c.amount_iqd,'environment',c.environment,'status',c.status,'createdAt',c.created_at,'verifiedAt',c.verified_at) row FROM payment_checkouts c JOIN workspaces w ON w.id=c.workspace_id WHERE strpos(lower(w.name||' '||c.plan_name),lower(query))>0 ORDER BY c.created_at DESC,c.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='audit' THEN
 SELECT count(*) INTO total FROM platform_audit_logs WHERE strpos(lower(action||' '||reason),lower(query))>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',l.id,'version',1,'actorName',COALESCE((SELECT full_name FROM profiles WHERE id=l.actor_id),'مالك قاعدة البيانات'),'action',l.action,'targetType',l.target_type,'targetId',l.target_id,'reason',l.reason,'createdAt',l.created_at,'operationId',l.operation_id,'metadata',l.metadata) row FROM platform_audit_logs l WHERE strpos(lower(l.action||' '||l.reason),lower(query))>0 ORDER BY l.created_at DESC,l.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='flags' THEN
 SELECT count(*) INTO total FROM operational_flags WHERE strpos(key,query)>0;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'version',version,'key',key,'enabled',enabled) ORDER BY key),'[]') INTO items FROM operational_flags WHERE strpos(key,query)>0;
 ELSIF tab='support' THEN support:=jsonb_build_object('runtimeRole','teacherpro_app','livePaymentsEnabled',false,'servicesConfigured',true);
 END IF;
 RETURN jsonb_build_object('identity',identity,'tab',tab,'page',page,'total',total,'rows',items,'overview',overview,'support',support);
END $$;
ALTER FUNCTION private.admin_snapshot(text,integer,text) OWNER TO teacherpro_admin;REVOKE ALL ON FUNCTION private.admin_snapshot(text,integer,text) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.admin_snapshot(text,integer,text) TO teacherpro_app;

CREATE FUNCTION private.admin_mutate(input jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();op uuid:=(input->>'operationId')::uuid;target uuid:=(input->>'targetId')::uuid;permission text;digest text:=encode(sha256(convert_to(input::text,'UTF8')),'hex');receipt platform_admin_receipts%ROWTYPE;before_data jsonb;after_data jsonb;result jsonb;kind text;old_version bigint;plan subscription_plans%ROWTYPE;sub subscriptions%ROWTYPE;wid uuid;next_end timestamptz;
BEGIN
 permission:=CASE input->>'action' WHEN 'user.status' THEN 'users.suspend' WHEN 'workspace.status' THEN 'workspaces.suspend' WHEN 'plan.create' THEN 'plans.write' WHEN 'plan.update' THEN 'plans.write' WHEN 'trial.configure' THEN 'plans.write' WHEN 'trial.extend' THEN 'trials.extend' WHEN 'flag.update' THEN 'flags.write' END;
 IF permission IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;PERFORM private.admin_authorize(permission);
 IF input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR input->>'reason' IS NULL OR char_length(btrim(input->>'reason')) NOT BETWEEN 5 AND 500 OR op IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text||op::text,0));
 SELECT * INTO receipt FROM platform_admin_receipts WHERE actor_id=actor AND operation_id=op;
 IF FOUND THEN IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN receipt.result;END IF;
 IF input->>'action'='user.status' THEN
 IF EXISTS(SELECT 1 FROM platform_admin_members WHERE profile_id=target AND status='active') OR target=actor THEN RAISE EXCEPTION 'PROTECTED_ADMIN';END IF;
 kind:='profile';SELECT jsonb_build_object('status',status,'version',version),version INTO before_data,old_version FROM profiles WHERE id=target FOR UPDATE;
 IF before_data IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF EXISTS(SELECT 1 FROM platform_admin_members WHERE profile_id=target AND status='active') OR target=actor THEN RAISE EXCEPTION 'PROTECTED_ADMIN';END IF;
 IF before_data->>'status' NOT IN('active','suspended') OR input->>'status' NOT IN('active','suspended') OR input->>'status' IS NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
 IF old_version IS DISTINCT FROM (input->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF before_data->>'status'=input->>'status' THEN RAISE EXCEPTION 'NO_CHANGE';END IF;
 UPDATE profiles SET status=input->>'status',version=version+1 WHERE id=target RETURNING jsonb_build_object('status',status,'version',version) INTO after_data;
 ELSIF input->>'action'='workspace.status' THEN
 kind:='workspace';SELECT jsonb_build_object('status',status,'version',version),version INTO before_data,old_version FROM workspaces WHERE id=target FOR UPDATE;
 IF before_data IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF before_data->>'status' NOT IN('active','suspended') OR input->>'status' NOT IN('active','suspended') OR input->>'status' IS NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
 IF old_version IS DISTINCT FROM (input->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF before_data->>'status'=input->>'status' THEN RAISE EXCEPTION 'NO_CHANGE';END IF;
 UPDATE workspaces SET status=input->>'status',version=version+1 WHERE id=target RETURNING jsonb_build_object('status',status,'version',version) INTO after_data;
 ELSIF input->>'action' IN('plan.create','plan.update','trial.configure') THEN
 kind:='plan';
 IF input->>'action'='plan.create' THEN
 PERFORM pg_advisory_xact_lock(hashtextextended('platform.plan.'||(input->'config'->>'code'),0));
 IF EXISTS(SELECT 1 FROM subscription_plans WHERE code=input->'config'->>'code') THEN RAISE EXCEPTION 'DUPLICATE_CODE';END IF;
 target:=private.configure_plan(input->'config');
 ELSE
 SELECT * INTO plan FROM subscription_plans WHERE id=target FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF plan.version IS DISTINCT FROM (input->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 before_data:=jsonb_build_object('name',plan.name,'priceIqd',plan.price_iqd,'periodMonths',plan.period_months,'published',plan.published,'trialDays',plan.trial_days,'version',plan.version,'features',(SELECT jsonb_object_agg(feature_key,COALESCE(to_jsonb(enabled),to_jsonb(limit_value))) FROM plan_features WHERE plan_id=target));
 IF input->>'action'='trial.configure' THEN
 IF plan.code<>'trial' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF char_length(input->>'name') NOT BETWEEN 2 AND 100 OR input->>'name' IS NULL OR (input->>'trialDays')::integer NOT BETWEEN 1 AND 365 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM private.configure_trial((input->>'trialDays')::integer,(input->'limits'->>'max_students')::integer,(input->'limits'->>'max_classes')::integer,(input->'limits'->>'max_academic_years')::integer);
 PERFORM private.configure_trial_features(input->'features');
 -- The provisioning function owns the change; a constrained name setter follows.
 PERFORM private.admin_trial_name(target,input->>'name');
 ELSE
 IF plan.code='trial' OR plan.code IS DISTINCT FROM input->'config'->>'code' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM private.configure_plan(input->'config');
 END IF;
 END IF;
 IF input->>'action'<>'plan.create' THEN PERFORM private.admin_plan_version(target);END IF;
 SELECT jsonb_build_object('name',name,'priceIqd',price_iqd,'periodMonths',period_months,'published',published,'trialDays',trial_days,'version',version,'features',(SELECT jsonb_object_agg(feature_key,COALESCE(to_jsonb(enabled),to_jsonb(limit_value))) FROM plan_features WHERE plan_id=target)) INTO after_data FROM subscription_plans WHERE id=target;
 ELSIF input->>'action'='trial.extend' THEN
 kind:='subscription';SELECT workspace_id INTO wid FROM subscriptions WHERE id=target;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 PERFORM 1 FROM workspaces WHERE id=wid AND status='active' FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
 SELECT * INTO sub FROM subscriptions WHERE id=target FOR UPDATE;
 IF sub.version IS DISTINCT FROM (input->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF sub.status NOT IN('trialing','expired') OR NOT EXISTS(SELECT 1 FROM subscription_plans WHERE id=sub.plan_id AND code='trial' AND active) THEN RAISE EXCEPTION 'NOT_TRIAL';END IF;
 IF (input->>'days')::integer NOT BETWEEN 1 AND 90 OR input->>'days' IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 next_end:=greatest(now(),sub.current_period_end)+make_interval(days=>(input->>'days')::integer);IF next_end>now()+interval '365 days' THEN RAISE EXCEPTION 'TRIAL_EXTENSION_LIMIT';END IF;
 before_data:=jsonb_build_object('status',sub.status,'endsAt',sub.current_period_end,'version',sub.version);
 UPDATE subscriptions SET status='trialing',current_period_end=next_end,version=version+1 WHERE id=target RETURNING jsonb_build_object('status',status,'endsAt',current_period_end,'version',version) INTO after_data;
 UPDATE workspaces SET version=version+1 WHERE id=wid;
 ELSIF input->>'action'='flag.update' THEN
 kind:='flag';SELECT jsonb_build_object('key',key,'enabled',enabled,'version',version),version INTO before_data,old_version FROM operational_flags WHERE id=target FOR UPDATE;IF before_data IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF old_version IS DISTINCT FROM (input->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF jsonb_typeof(input->'enabled') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF (before_data->>'enabled')::boolean=(input->>'enabled')::boolean THEN RAISE EXCEPTION 'NO_CHANGE';END IF;
 UPDATE operational_flags SET enabled=(input->>'enabled')::boolean,version=version+1 WHERE id=target RETURNING jsonb_build_object('key',key,'enabled',enabled,'version',version) INTO after_data;
 END IF;
 result:=jsonb_build_object('targetId',target);
 INSERT INTO platform_admin_receipts VALUES(actor,op,digest,result);
 INSERT INTO platform_audit_logs(actor_id,source,action,target_type,target_id,reason,operation_id,metadata) VALUES(actor,'platform_admin',input->>'action',kind,target,btrim(input->>'reason'),op,jsonb_build_object('before',before_data,'after',after_data));
 RETURN result;
END $$;
-- Only this guarded function can invoke the two narrowly scoped setters.
CREATE FUNCTION private.admin_trial_name(pid uuid,new_name text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$UPDATE subscription_plans SET name=new_name WHERE id=pid AND code='trial'$$;
CREATE FUNCTION private.admin_plan_version(pid uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$UPDATE subscription_plans SET version=version+1 WHERE id=pid$$;
ALTER FUNCTION private.admin_trial_name(uuid,text) OWNER TO teacherpro_bootstrap;ALTER FUNCTION private.admin_plan_version(uuid) OWNER TO teacherpro_bootstrap;
REVOKE ALL ON FUNCTION private.admin_trial_name(uuid,text),private.admin_plan_version(uuid) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.admin_trial_name(uuid,text),private.admin_plan_version(uuid) TO teacherpro_admin;
ALTER FUNCTION private.admin_mutate(jsonb) OWNER TO teacherpro_admin;REVOKE ALL ON FUNCTION private.admin_mutate(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.admin_mutate(jsonb) TO teacherpro_app;

CREATE FUNCTION private.provision_platform_admin(input jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE uid uuid:=(input->>'profileId')::uuid;rid uuid;op uuid:=(input->>'operationId')::uuid;digest text:=encode(sha256(convert_to(input::text,'UTF8')),'hex');old_hash text;before_data jsonb;BEGIN
 IF input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR input->>'reason' IS NULL OR char_length(btrim(input->>'reason')) NOT BETWEEN 5 AND 500 OR input->>'status' NOT IN('active','revoked') OR input->>'status' IS NULL OR uid IS NULL OR op IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('platform.provision',0));SELECT payload_hash INTO old_hash FROM private.platform_provision_receipts WHERE operation_id=op;
 IF FOUND THEN IF old_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN;END IF;
 SELECT id INTO rid FROM platform_admin_roles WHERE code=input->>'roleCode';IF rid IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF NOT EXISTS(SELECT 1 FROM profiles WHERE id=uid) THEN
 IF input->>'fullName' IS NULL OR char_length(btrim(input->>'fullName')) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO profiles(id,full_name) VALUES(uid,btrim(input->>'fullName'));
 END IF;
 PERFORM 1 FROM profiles WHERE id=uid FOR UPDATE;
 SELECT jsonb_build_object('roleId',role_id,'status',status,'version',version) INTO before_data FROM platform_admin_members WHERE profile_id=uid;
 IF before_data IS NOT NULL AND (before_data->>'version')::bigint IS DISTINCT FROM (input->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF before_data IS NULL AND COALESCE((input->>'baseVersion')::bigint,0)<>0 THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 INSERT INTO platform_admin_members(profile_id,role_id,status) VALUES(uid,rid,input->>'status') ON CONFLICT(profile_id) DO UPDATE SET role_id=excluded.role_id,status=excluded.status,version=platform_admin_members.version+1;
 INSERT INTO private.platform_provision_receipts VALUES(op,digest);
 INSERT INTO platform_audit_logs(source,action,target_type,target_id,reason,operation_id,metadata) VALUES('schema_owner','admin.provision','profile',uid,input->>'reason',op,jsonb_build_object('before',before_data,'after',jsonb_build_object('roleId',rid,'status',input->>'status')));
END $$;
ALTER FUNCTION private.provision_platform_admin(jsonb) OWNER TO teacherpro_bootstrap;REVOKE ALL ON FUNCTION private.provision_platform_admin(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.provision_platform_admin(jsonb) TO CURRENT_USER;
-- Owner provisioning and feature updates must invalidate administrator editors.
CREATE FUNCTION private.plan_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$BEGIN IF NEW.version=OLD.version THEN NEW.version:=OLD.version+1;END IF;RETURN NEW;END $$;
REVOKE ALL ON FUNCTION private.plan_revision() FROM PUBLIC;
CREATE TRIGGER plan_revision BEFORE UPDATE ON subscription_plans FOR EACH ROW EXECUTE FUNCTION private.plan_revision();
CREATE FUNCTION private.plan_feature_revision() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$BEGIN UPDATE subscription_plans SET version=version+1 WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.plan_id ELSE NEW.plan_id END;RETURN NULL;END $$;
ALTER FUNCTION private.plan_feature_revision() OWNER TO teacherpro_bootstrap;REVOKE ALL ON FUNCTION private.plan_feature_revision() FROM PUBLIC;
CREATE TRIGGER plan_feature_revision AFTER INSERT OR UPDATE OR DELETE ON plan_features FOR EACH ROW EXECUTE FUNCTION private.plan_feature_revision();
CREATE FUNCTION private.configure_platform_role(input jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE rid uuid;op uuid:=(input->>'operationId')::uuid;digest text:=encode(sha256(convert_to(input::text,'UTF8')),'hex');old_hash text;old_version bigint;BEGIN
 IF input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR input->>'reason' IS NULL OR char_length(btrim(input->>'reason')) NOT BETWEEN 5 AND 500 OR COALESCE(input->>'code','') !~ '^[a-z][a-z0-9_]{1,39}$' OR input->>'name' IS NULL OR char_length(btrim(input->>'name')) NOT BETWEEN 2 AND 100 OR jsonb_typeof(input->'permissions') IS DISTINCT FROM 'array' OR op IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF jsonb_array_length(input->'permissions') NOT BETWEEN 1 AND 14 OR EXISTS(SELECT 1 FROM jsonb_array_elements(input->'permissions') p WHERE jsonb_typeof(p)<>'string') OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(input->'permissions') p WHERE p NOT IN('overview.read','users.read','users.suspend','workspaces.read','workspaces.suspend','plans.read','plans.write','subscriptions.read','trials.extend','payments.read','audit.read','flags.read','flags.write','support.read')) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('platform.provision',0));SELECT payload_hash INTO old_hash FROM private.platform_provision_receipts WHERE operation_id=op;
 IF FOUND THEN IF old_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN;END IF;
 SELECT id,version INTO rid,old_version FROM platform_admin_roles WHERE code=input->>'code' FOR UPDATE;
 IF FOUND AND old_version IS DISTINCT FROM (input->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF rid IS NULL AND COALESCE((input->>'baseVersion')::bigint,0)<>0 THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 INSERT INTO platform_admin_roles(code,name,permissions) VALUES(input->>'code',btrim(input->>'name'),input->'permissions') ON CONFLICT(code) DO UPDATE SET name=excluded.name,permissions=excluded.permissions,version=platform_admin_roles.version+1 RETURNING id INTO rid;
 INSERT INTO private.platform_provision_receipts VALUES(op,digest);
 INSERT INTO platform_audit_logs(source,action,target_type,target_id,reason,operation_id,metadata) VALUES('schema_owner','admin.role_configured','role',rid,input->>'reason',op,jsonb_build_object('code',input->>'code','permissions',input->'permissions'));
END $$;
ALTER FUNCTION private.configure_platform_role(jsonb) OWNER TO teacherpro_bootstrap;REVOKE ALL ON FUNCTION private.configure_platform_role(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.configure_platform_role(jsonb) TO CURRENT_USER;
REVOKE CREATE ON SCHEMA private FROM teacherpro_admin,teacherpro_guard,teacherpro_bootstrap;
REVOKE teacherpro_admin,teacherpro_guard,teacherpro_bootstrap FROM CURRENT_USER;

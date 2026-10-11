-- Subscriptions are requested through WhatsApp and activated manually by a platform admin after payment.
-- New permission subscriptions.activate; every role that could extend trials receives it.
GRANT teacherpro_admin, teacherpro_bootstrap TO CURRENT_USER;
GRANT UPDATE(plan_id,canceled_at) ON subscriptions TO teacherpro_admin;
CREATE POLICY admin_sub_activate_read ON subscriptions FOR SELECT TO teacherpro_admin USING(private.admin_permission('subscriptions.activate'));
CREATE POLICY admin_sub_activate ON subscriptions FOR UPDATE TO teacherpro_admin USING(private.admin_permission('subscriptions.activate')) WITH CHECK(private.admin_permission('subscriptions.activate'));
CREATE POLICY admin_workspace_activate_read ON workspaces FOR SELECT TO teacherpro_admin USING(private.admin_permission('subscriptions.activate'));
CREATE POLICY admin_workspace_activate ON workspaces FOR UPDATE TO teacherpro_admin USING(private.admin_permission('subscriptions.activate')) WITH CHECK(private.admin_permission('subscriptions.activate'));
CREATE POLICY admin_plan_activate_read ON subscription_plans FOR SELECT TO teacherpro_admin USING(private.admin_permission('subscriptions.activate'));
UPDATE platform_admin_roles SET permissions=permissions||'["subscriptions.activate"]'::jsonb,version=version+1 WHERE permissions ? 'trials.extend' AND NOT permissions ? 'subscriptions.activate';

CREATE OR REPLACE FUNCTION private.admin_mutate(input jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();op uuid:=(input->>'operationId')::uuid;target uuid:=(input->>'targetId')::uuid;permission text;digest text:=encode(sha256(convert_to(input::text,'UTF8')),'hex');receipt platform_admin_receipts%ROWTYPE;before_data jsonb;after_data jsonb;result jsonb;kind text;old_version bigint;plan subscription_plans%ROWTYPE;sub subscriptions%ROWTYPE;wid uuid;next_end timestamptz;
BEGIN
 permission:=CASE input->>'action' WHEN 'user.status' THEN 'users.suspend' WHEN 'workspace.status' THEN 'workspaces.suspend' WHEN 'plan.create' THEN 'plans.write' WHEN 'plan.update' THEN 'plans.write' WHEN 'trial.configure' THEN 'plans.write' WHEN 'trial.extend' THEN 'trials.extend' WHEN 'subscription.activate' THEN 'subscriptions.activate' WHEN 'flag.update' THEN 'flags.write' END;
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
 ELSIF input->>'action'='subscription.activate' THEN
 -- Manual activation after a payment confirmed outside the platform (WhatsApp request). Extends from the later of now or the current paid/trial end.
 kind:='subscription';SELECT workspace_id INTO wid FROM subscriptions WHERE id=target;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 PERFORM 1 FROM workspaces WHERE id=wid AND status='active' FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
 SELECT * INTO sub FROM subscriptions WHERE id=target FOR UPDATE;
 IF sub.version IS DISTINCT FROM (input->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF input->>'paymentMethod' IS NULL OR input->>'paymentMethod' NOT IN('cash','zain_cash','bank_transfer','other') OR input->>'paymentReference' IS NULL OR char_length(btrim(input->>'paymentReference')) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 SELECT * INTO plan FROM subscription_plans WHERE id=(input->>'planId')::uuid AND active AND code<>'trial' AND price_iqd IS NOT NULL AND period_months IS NOT NULL;IF NOT FOUND THEN RAISE EXCEPTION 'PLAN_UNAVAILABLE';END IF;
 next_end:=CASE WHEN sub.status IN('active','trialing') AND sub.current_period_end>now() THEN sub.current_period_end ELSE now() END+make_interval(months=>plan.period_months);
 before_data:=jsonb_build_object('status',sub.status,'planId',sub.plan_id,'endsAt',sub.current_period_end,'canceledAt',sub.canceled_at,'version',sub.version);
 UPDATE subscriptions SET status='active',plan_id=plan.id,current_period_end=next_end,canceled_at=NULL,version=version+1 WHERE id=target RETURNING jsonb_build_object('status',status,'planId',plan_id,'planName',plan.name,'amountIqd',plan.price_iqd,'periodMonths',plan.period_months,'paymentMethod',input->>'paymentMethod','paymentReference',btrim(input->>'paymentReference'),'endsAt',current_period_end,'version',version) INTO after_data;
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

CREATE OR REPLACE FUNCTION private.configure_platform_role(input jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE rid uuid;op uuid:=(input->>'operationId')::uuid;digest text:=encode(sha256(convert_to(input::text,'UTF8')),'hex');old_hash text;old_version bigint;BEGIN
 IF input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR input->>'reason' IS NULL OR char_length(btrim(input->>'reason')) NOT BETWEEN 5 AND 500 OR COALESCE(input->>'code','') !~ '^[a-z][a-z0-9_]{1,39}$' OR input->>'name' IS NULL OR char_length(btrim(input->>'name')) NOT BETWEEN 2 AND 100 OR jsonb_typeof(input->'permissions') IS DISTINCT FROM 'array' OR op IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF jsonb_array_length(input->'permissions') NOT BETWEEN 1 AND 15 OR EXISTS(SELECT 1 FROM jsonb_array_elements(input->'permissions') p WHERE jsonb_typeof(p)<>'string') OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(input->'permissions') p WHERE p NOT IN('overview.read','users.read','users.suspend','workspaces.read','workspaces.suspend','plans.read','plans.write','subscriptions.read','trials.extend','subscriptions.activate','payments.read','audit.read','flags.read','flags.write','support.read')) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('platform.provision',0));SELECT payload_hash INTO old_hash FROM private.platform_provision_receipts WHERE operation_id=op;
 IF FOUND THEN IF old_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN;END IF;
 SELECT id,version INTO rid,old_version FROM platform_admin_roles WHERE code=input->>'code' FOR UPDATE;
 IF FOUND AND old_version IS DISTINCT FROM (input->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF rid IS NULL AND COALESCE((input->>'baseVersion')::bigint,0)<>0 THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 INSERT INTO platform_admin_roles(code,name,permissions) VALUES(input->>'code',btrim(input->>'name'),input->'permissions') ON CONFLICT(code) DO UPDATE SET name=excluded.name,permissions=excluded.permissions,version=platform_admin_roles.version+1 RETURNING id INTO rid;
 INSERT INTO private.platform_provision_receipts VALUES(op,digest);
 INSERT INTO platform_audit_logs(source,action,target_type,target_id,reason,operation_id,metadata) VALUES('schema_owner','admin.role_configured','role',rid,input->>'reason',op,jsonb_build_object('code',input->>'code','permissions',input->'permissions'));
END $$;
REVOKE teacherpro_admin, teacherpro_bootstrap FROM CURRENT_USER;

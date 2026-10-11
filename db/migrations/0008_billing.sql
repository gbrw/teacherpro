-- Sandbox receipts never activate or extend a real subscription.
ALTER TABLE subscription_plans ADD COLUMN price_iqd integer CHECK(price_iqd BETWEEN 1 AND 100000000),ADD COLUMN period_months integer CHECK(period_months BETWEEN 1 AND 12),ADD COLUMN published boolean NOT NULL DEFAULT false;
CREATE POLICY published_plans ON subscription_plans FOR SELECT TO teacherpro_app USING(active AND published AND price_iqd IS NOT NULL AND period_months IS NOT NULL);
CREATE POLICY published_features ON plan_features FOR SELECT TO teacherpro_app USING(EXISTS(SELECT 1 FROM subscription_plans p WHERE p.id=plan_id AND p.active AND p.published));
CREATE TABLE payment_checkouts(
 id uuid PRIMARY KEY,workspace_id uuid NOT NULL REFERENCES workspaces(id),actor_id uuid NOT NULL REFERENCES profiles(id),operation_id uuid NOT NULL,payload_hash text NOT NULL,
 plan_id uuid NOT NULL REFERENCES subscription_plans(id),plan_name text NOT NULL,amount_iqd integer NOT NULL CHECK(amount_iqd>0),period_months integer NOT NULL CHECK(period_months BETWEEN 1 AND 12),entitlements jsonb NOT NULL,
 environment text NOT NULL DEFAULT 'test' CHECK(environment='test'),status text NOT NULL DEFAULT 'creating' CHECK(status IN('creating','pending','verified','failed')),provider_id text UNIQUE,checkout_url text,created_at timestamptz NOT NULL DEFAULT now(),verified_at timestamptz,
 UNIQUE(workspace_id,actor_id,operation_id),CHECK((status='verified')=(verified_at IS NOT NULL))
);
CREATE INDEX checkout_history ON payment_checkouts(workspace_id,created_at DESC);
CREATE TABLE billing_operation_receipts(workspace_id uuid NOT NULL REFERENCES workspaces(id),actor_id uuid NOT NULL REFERENCES profiles(id),operation_id uuid NOT NULL,payload_hash text NOT NULL,PRIMARY KEY(workspace_id,actor_id,operation_id));
ALTER TABLE payment_checkouts ENABLE ROW LEVEL SECURITY;ALTER TABLE payment_checkouts FORCE ROW LEVEL SECURITY;
ALTER TABLE billing_operation_receipts ENABLE ROW LEVEL SECURITY;ALTER TABLE billing_operation_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped_checkout ON payment_checkouts FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id) AND EXISTS(SELECT 1 FROM workspace_members m WHERE m.workspace_id=payment_checkouts.workspace_id AND m.profile_id=private.actor_id() AND m.role IN('owner','admin')));
CREATE POLICY scoped_receipt ON billing_operation_receipts FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id) AND actor_id=private.actor_id());
CREATE POLICY bootstrap_access ON payment_checkouts TO teacherpro_bootstrap USING(true) WITH CHECK(true);
CREATE POLICY bootstrap_access ON billing_operation_receipts TO teacherpro_bootstrap USING(true) WITH CHECK(true);
GRANT SELECT ON payment_checkouts,billing_operation_receipts TO teacherpro_app;
GRANT SELECT,INSERT,UPDATE ON payment_checkouts TO teacherpro_bootstrap;GRANT SELECT,INSERT ON billing_operation_receipts TO teacherpro_bootstrap;
GRANT SELECT ON students TO teacherpro_bootstrap;
GRANT UPDATE ON subscriptions,workspaces TO teacherpro_bootstrap;
GRANT UPDATE(version) ON profiles,workspace_members TO teacherpro_bootstrap;
GRANT teacherpro_bootstrap, teacherpro_guard TO CURRENT_USER;GRANT CREATE ON SCHEMA private TO teacherpro_bootstrap;
GRANT EXECUTE ON FUNCTION private.is_member(uuid) TO teacherpro_bootstrap;

CREATE FUNCTION private.entitlements(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('status',CASE WHEN s.current_period_end<=now() AND s.status IN('trialing','active') THEN 'expired' ELSE s.status END,'endsAt',s.current_period_end,
 'features',jsonb_build_object('export_pdf',false,'export_excel',false,'advanced_reports',false,'academic_rollover',false,'offline_mode',false,'backup_export',false,'advanced_analytics',false)||COALESCE((SELECT jsonb_object_agg(f.feature_key,f.enabled) FROM plan_features f WHERE f.plan_id=s.plan_id AND f.enabled IS NOT NULL),'{}'),
 'limits',jsonb_build_object('max_students',null,'max_classes',null,'max_academic_years',null)||COALESCE((SELECT jsonb_object_agg(f.feature_key,f.limit_value) FROM plan_features f WHERE f.plan_id=s.plan_id AND f.limit_value IS NOT NULL),'{}')) FROM subscriptions s WHERE s.workspace_id=wid AND private.is_member(wid)
$$;
REVOKE ALL ON FUNCTION private.entitlements(uuid) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.entitlements(uuid) TO teacherpro_app;
CREATE FUNCTION private.billing_snapshot(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('workspace',jsonb_build_object('id',w.id,'name',w.name,'schoolName',w.school_name,'version',w.version,'role',m.role),
 'subscription',jsonb_build_object('id',s.id,'version',s.version,'planName',p.name,'entitlements',private.entitlements(wid)),
 'usage',jsonb_build_object('max_students',(SELECT count(*) FROM students WHERE workspace_id=wid),'max_classes',(SELECT count(*) FROM classes WHERE workspace_id=wid),'max_academic_years',(SELECT count(*) FROM academic_years WHERE workspace_id=wid)),
 'plans',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',q.id,'code',q.code,'name',q.name,'priceIqd',q.price_iqd,'periodMonths',q.period_months,
 'features',COALESCE((SELECT jsonb_object_agg(f.feature_key,f.enabled) FROM plan_features f WHERE f.plan_id=q.id AND f.enabled IS NOT NULL),'{}'),
 'limits',COALESCE((SELECT jsonb_object_agg(f.feature_key,f.limit_value) FROM plan_features f WHERE f.plan_id=q.id AND f.limit_value IS NOT NULL),'{}')) ORDER BY q.price_iqd,q.code) FROM subscription_plans q WHERE q.active AND q.published AND q.price_iqd IS NOT NULL AND q.period_months IS NOT NULL),'[]'),
 'checkouts',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'planName',c.plan_name,'amountIqd',c.amount_iqd,'periodMonths',c.period_months,'status',c.status,'url',c.checkout_url,'createdAt',c.created_at,'verifiedAt',c.verified_at,'environment',c.environment) ORDER BY c.created_at DESC) FROM (SELECT * FROM payment_checkouts WHERE workspace_id=wid ORDER BY created_at DESC LIMIT 50) c),'[]'))
 FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id AND m.profile_id=private.actor_id() JOIN subscriptions s ON s.workspace_id=w.id JOIN subscription_plans p ON p.id=s.plan_id WHERE w.id=wid AND private.is_member(wid)
$$;
REVOKE ALL ON FUNCTION private.billing_snapshot(uuid) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.billing_snapshot(uuid) TO teacherpro_app;

CREATE FUNCTION private.configure_plan(input jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE pid uuid;k text;BEGIN
 IF jsonb_typeof(input)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(input))<>7 OR COALESCE(input->>'priceIqd','') !~ '^\d+$' OR COALESCE(input->>'periodMonths','') !~ '^\d+$' OR jsonb_typeof(input->'published') IS DISTINCT FROM 'boolean' OR jsonb_typeof(input->'features') IS DISTINCT FROM 'object' OR jsonb_typeof(input->'limits') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF input->>'code' !~ '^[a-z][a-z0-9_]{1,39}$' OR input->>'code'='trial' OR char_length(input->>'name') NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(input->'features'))<>7 OR (SELECT count(*) FROM jsonb_object_keys(input->'limits'))<>3 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO subscription_plans(code,name,trial_days,price_iqd,period_months,published) VALUES(input->>'code',input->>'name',1,(input->>'priceIqd')::integer,(input->>'periodMonths')::integer,(input->>'published')::boolean)
 ON CONFLICT(code) DO UPDATE SET name=excluded.name,price_iqd=excluded.price_iqd,period_months=excluded.period_months,published=excluded.published RETURNING id INTO pid;
 FOREACH k IN ARRAY ARRAY['export_pdf','export_excel','advanced_reports','academic_rollover','offline_mode','backup_export','advanced_analytics'] LOOP
 IF jsonb_typeof(input->'features'->k)<>'boolean' OR input->'features'->k IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO plan_features(plan_id,feature_key,enabled) VALUES(pid,k,(input->'features'->>k)::boolean) ON CONFLICT(plan_id,feature_key) DO UPDATE SET enabled=excluded.enabled,limit_value=NULL;
 END LOOP;
 FOREACH k IN ARRAY ARRAY['max_students','max_classes','max_academic_years'] LOOP
 IF input->'limits'->k IS NULL OR (input->'limits'->>k) !~ '^\d+$' OR (input->'limits'->>k)::integer>1000000 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO plan_features(plan_id,feature_key,limit_value) VALUES(pid,k,(input->'limits'->>k)::integer) ON CONFLICT(plan_id,feature_key) DO UPDATE SET limit_value=excluded.limit_value,enabled=NULL;
 END LOOP;RETURN pid;
END $$;
ALTER FUNCTION private.configure_plan(jsonb) OWNER TO teacherpro_bootstrap;REVOKE ALL ON FUNCTION private.configure_plan(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.configure_plan(jsonb) TO CURRENT_USER;
-- Existing trial features are explicitly provisioned; absent features stay denied.
CREATE FUNCTION private.configure_trial_features(input jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE pid uuid;k text;BEGIN SELECT id INTO pid FROM subscription_plans WHERE code='trial';IF pid IS NULL THEN RAISE EXCEPTION 'TRIAL_NOT_CONFIGURED';END IF;
 IF jsonb_typeof(input)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(input))<>7 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 FOREACH k IN ARRAY ARRAY['export_pdf','export_excel','advanced_reports','academic_rollover','offline_mode','backup_export','advanced_analytics'] LOOP
 IF input->k IS NULL OR jsonb_typeof(input->k)<>'boolean' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO plan_features(plan_id,feature_key,enabled) VALUES(pid,k,(input->>k)::boolean) ON CONFLICT(plan_id,feature_key) DO UPDATE SET enabled=excluded.enabled,limit_value=NULL;
 END LOOP;END $$;
ALTER FUNCTION private.configure_trial_features(jsonb) OWNER TO teacherpro_bootstrap;REVOKE ALL ON FUNCTION private.configure_trial_features(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.configure_trial_features(jsonb) TO CURRENT_USER;

CREATE FUNCTION private.billing_mutate(input jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE wid uuid:=(input->>'workspaceId')::uuid;actor uuid:=private.actor_id();op uuid:=(input->>'operationId')::uuid;digest text:=encode(sha256(convert_to(input::text,'UTF8')),'hex');w workspaces%ROWTYPE;s subscriptions%ROWTYPE;p subscription_plans%ROWTYPE;c payment_checkouts%ROWTYPE;receipt billing_operation_receipts%ROWTYPE;
BEGIN
 SELECT * INTO w FROM workspaces WHERE id=wid FOR UPDATE;IF NOT FOUND OR w.status<>'active' OR NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM profiles WHERE id=actor AND status='active' FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM workspace_members WHERE workspace_id=wid AND profile_id=actor AND status='active' AND role IN('owner','admin') FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF input->>'action'='checkout.create' THEN
 SELECT * INTO c FROM payment_checkouts WHERE workspace_id=wid AND actor_id=actor AND operation_id=op;
 IF FOUND THEN IF c.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN jsonb_build_object('id',c.id,'claimed',false,'amountIqd',c.amount_iqd,'planName',c.plan_name);END IF;
 ELSIF input->>'action'='subscription.cancel' THEN
 SELECT * INTO receipt FROM billing_operation_receipts WHERE workspace_id=wid AND actor_id=actor AND operation_id=op;
 IF FOUND THEN IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN '{}'::jsonb;END IF;
 ELSE RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF w.version IS DISTINCT FROM (input->>'workspaceVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 SELECT * INTO s FROM subscriptions WHERE workspace_id=wid FOR UPDATE;
 IF input->>'action'='subscription.cancel' THEN
 IF s.version IS DISTINCT FROM (input->>'subscriptionVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF char_length(btrim(input->>'reason')) NOT BETWEEN 5 AND 500 OR input->>'reason' IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 UPDATE subscriptions SET status='canceled',version=version+1 WHERE id=s.id;UPDATE workspaces SET version=version+1 WHERE id=wid;
 INSERT INTO billing_operation_receipts VALUES(wid,actor,op,digest);
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id,metadata) VALUES(wid,actor,'subscription.canceled',op,jsonb_build_object('reason',input->>'reason'));
 RETURN '{}'::jsonb;
 END IF;
 IF EXISTS(SELECT 1 FROM payment_checkouts WHERE workspace_id=wid AND status IN('creating','pending')) THEN RAISE EXCEPTION 'CHECKOUT_PENDING';END IF;
 SELECT * INTO p FROM subscription_plans WHERE id=(input->>'planId')::uuid AND active AND published AND price_iqd IS NOT NULL AND period_months IS NOT NULL FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'PLAN_UNAVAILABLE';END IF;
 INSERT INTO payment_checkouts(id,workspace_id,actor_id,operation_id,payload_hash,plan_id,plan_name,amount_iqd,period_months,entitlements) VALUES(gen_random_uuid(),wid,actor,op,digest,p.id,p.name,p.price_iqd,p.period_months,COALESCE((SELECT jsonb_object_agg(feature_key,COALESCE(to_jsonb(enabled),to_jsonb(limit_value))) FROM plan_features WHERE plan_id=p.id),'{}')) RETURNING * INTO c;
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id,metadata) VALUES(wid,actor,'checkout.test_created',op,jsonb_build_object('checkoutId',c.id,'amountIqd',c.amount_iqd));
 RETURN jsonb_build_object('id',c.id,'claimed',true,'amountIqd',c.amount_iqd,'planName',c.plan_name);
END $$;
ALTER FUNCTION private.billing_mutate(jsonb) OWNER TO teacherpro_bootstrap;REVOKE ALL ON FUNCTION private.billing_mutate(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.billing_mutate(jsonb) TO teacherpro_app;

-- Only trusted server code calls this after authenticated provider retrieval.
-- It records TEST verification and has no subscription-granting code path.
CREATE FUNCTION private.payment_test_record(input jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE c payment_checkouts%ROWTYPE;next_status text;BEGIN
 SELECT * INTO c FROM payment_checkouts WHERE id=(input->>'referenceId')::uuid FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF c.environment<>'test' OR input->>'currency' IS DISTINCT FROM 'IQD' OR (input->>'amountIqd')::integer IS DISTINCT FROM c.amount_iqd OR input->>'providerId' IS NULL OR char_length(input->>'providerId') NOT BETWEEN 1 AND 200 OR (c.provider_id IS NOT NULL AND c.provider_id<>input->>'providerId') THEN RAISE EXCEPTION 'PAYMENT_MISMATCH';END IF;
 IF COALESCE(input->>'url','') !~ '^https://checkout\.thewayl\.com/' THEN RAISE EXCEPTION 'PAYMENT_MISMATCH';END IF;
 next_status:=CASE input->>'status' WHEN 'paid' THEN 'verified' WHEN 'failed' THEN 'failed' WHEN 'pending' THEN 'pending' ELSE NULL END;
 IF next_status IS NULL OR (next_status='verified' AND (input->>'completedAt') IS NULL) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF c.status IN('verified','failed') THEN RETURN;END IF;
 UPDATE payment_checkouts SET provider_id=input->>'providerId',checkout_url=input->>'url',status=next_status,verified_at=CASE WHEN next_status='verified' THEN now() ELSE NULL END WHERE id=c.id;
 IF next_status IN('verified','failed') THEN INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id,metadata) VALUES(c.workspace_id,c.actor_id,'checkout.test_'||next_status,c.operation_id,jsonb_build_object('checkoutId',c.id,'providerId',input->>'providerId'));END IF;
END $$;
ALTER FUNCTION private.payment_test_record(jsonb) OWNER TO teacherpro_bootstrap;REVOKE ALL ON FUNCTION private.payment_test_record(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.payment_test_record(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_bootstrap;REVOKE teacherpro_bootstrap, teacherpro_guard FROM CURRENT_USER;

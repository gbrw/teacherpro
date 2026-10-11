-- Fixed first trial and four paid durations. Preserve existing subscription periods.
GRANT teacherpro_bootstrap TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_bootstrap;
ALTER TABLE subscription_plans ADD COLUMN trial_months integer;
UPDATE subscription_plans SET trial_days=90,trial_months=3 WHERE code='trial';
INSERT INTO subscription_plans(code,name,trial_days,trial_months) VALUES('trial','تجربة مجانية · 3 أشهر',90,3) ON CONFLICT(code) DO NOTHING;
ALTER TABLE subscription_plans ADD CONSTRAINT fixed_initial_trial CHECK(code<>'trial' OR (trial_days=90 AND trial_months IS NOT DISTINCT FROM 3));
ALTER TABLE subscription_plans ALTER COLUMN trial_months SET DEFAULT 3;
INSERT INTO plan_features(plan_id,feature_key,limit_value) SELECT p.id,v.key,v.value FROM subscription_plans p CROSS JOIN (VALUES('max_students',100),('max_classes',10),('max_academic_years',5)) v(key,value) WHERE p.code='trial' ON CONFLICT(plan_id,feature_key) DO NOTHING;
-- Unpriced drafts: no guessed commercial price or automatic publication.
INSERT INTO subscription_plans(code,name,trial_days,period_months,published) VALUES('subscription_1m','شهري',1,1,false),('subscription_3m','3 أشهر',1,3,false),('subscription_6m','6 أشهر',1,6,false),('subscription_12m','سنوي',1,12,false) ON CONFLICT(code) DO NOTHING;
-- Preserve legacy records with unsupported durations, but remove them from offers.
UPDATE subscription_plans SET active=false,published=false WHERE code<>'trial' AND period_months IS NOT NULL AND period_months NOT IN(1,3,6,12);
ALTER TABLE subscription_plans ADD CONSTRAINT supported_paid_duration CHECK(period_months IS NULL OR NOT active OR period_months IN(1,3,6,12));
CREATE OR REPLACE FUNCTION private.configure_trial(days integer, student_limit integer, class_limit integer, year_limit integer) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE pid uuid; BEGIN
 IF days IS DISTINCT FROM 90 OR student_limit<1 OR class_limit<1 OR year_limit<1 THEN RAISE EXCEPTION 'INVALID_CONFIGURATION'; END IF;
 INSERT INTO public.subscription_plans(code,name,trial_days) VALUES('trial','تجربة مجانية · 3 أشهر',90)
 ON CONFLICT(code) DO UPDATE SET trial_days=excluded.trial_days RETURNING id INTO pid;
 INSERT INTO public.plan_features(plan_id,feature_key,limit_value) VALUES(pid,'max_students',student_limit),(pid,'max_classes',class_limit),(pid,'max_academic_years',year_limit)
 ON CONFLICT(plan_id,feature_key) DO UPDATE SET limit_value=excluded.limit_value;
END $$;

CREATE OR REPLACE FUNCTION private.configure_plan(input jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE pid uuid;k text;BEGIN
 IF jsonb_typeof(input)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(input))<>7 OR COALESCE(input->>'priceIqd','') !~ '^\d+$' OR COALESCE(input->>'periodMonths','') !~ '^\d+$' OR jsonb_typeof(input->'published') IS DISTINCT FROM 'boolean' OR jsonb_typeof(input->'features') IS DISTINCT FROM 'object' OR jsonb_typeof(input->'limits') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF input->>'code' !~ '^[a-z][a-z0-9_]{1,39}$' OR input->>'code'='trial' OR char_length(input->>'name') NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(input->'features'))<>7 OR (SELECT count(*) FROM jsonb_object_keys(input->'limits'))<>3 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO subscription_plans(code,name,trial_days,price_iqd,period_months,published) VALUES(input->>'code',input->>'name',1,(input->>'priceIqd')::integer,(input->>'periodMonths')::integer,(input->>'published')::boolean)
 ON CONFLICT(code) DO UPDATE SET name=excluded.name,price_iqd=excluded.price_iqd,period_months=excluded.period_months,published=excluded.published RETURNING id INTO pid;
 IF (input->>'periodMonths')::integer NOT IN(1,3,6,12) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 FOREACH k IN ARRAY ARRAY['export_pdf','export_excel','advanced_reports','academic_rollover','offline_mode','backup_export','advanced_analytics'] LOOP
 IF jsonb_typeof(input->'features'->k)<>'boolean' OR input->'features'->k IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO plan_features(plan_id,feature_key,enabled) VALUES(pid,k,(input->'features'->>k)::boolean) ON CONFLICT(plan_id,feature_key) DO UPDATE SET enabled=excluded.enabled,limit_value=NULL;
 END LOOP;
 FOREACH k IN ARRAY ARRAY['max_students','max_classes','max_academic_years'] LOOP
 IF input->'limits'->k IS NULL OR (input->'limits'->>k) !~ '^\d+$' OR (input->'limits'->>k)::integer>1000000 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 INSERT INTO plan_features(plan_id,feature_key,limit_value) VALUES(pid,k,(input->'limits'->>k)::integer) ON CONFLICT(plan_id,feature_key) DO UPDATE SET limit_value=excluded.limit_value,enabled=NULL;
 END LOOP;RETURN pid;
END $$;

CREATE OR REPLACE FUNCTION private.onboard(input jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id(); wid uuid; yid uuid; cid uuid; pid uuid; days integer; max_classes integer; receipt public.onboarding_receipts%ROWTYPE;
 digest text:=encode(sha256(convert_to(input::text,'UTF8')),'hex'); item jsonb; sub text; sec text; position integer:=0; section_position integer;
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
 IF jsonb_array_length(input->'subjects') NOT BETWEEN 1 AND 20 OR jsonb_array_length(input->'classes') NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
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
   INSERT INTO public.classes(workspace_id,academic_year_id,name,sort_order) VALUES(wid,yid,item->>'name',position) RETURNING id INTO cid;
   position:=position+1;section_position:=0;
   FOR sec IN SELECT jsonb_array_elements_text(item->'sections') LOOP
     INSERT INTO public.sections(workspace_id,academic_year_id,class_id,name,sort_order) VALUES(wid,yid,cid,sec,section_position);section_position:=section_position+1;
   END LOOP;
 END LOOP;
 INSERT INTO public.subscriptions(workspace_id,plan_id,status,current_period_end) VALUES(wid,pid,'trialing',((now() AT TIME ZONE 'UTC')+interval '3 months') AT TIME ZONE 'UTC');
 INSERT INTO public.onboarding_receipts(actor_id,operation_id,payload_hash,workspace_id) VALUES(actor,(input->>'operationId')::uuid,digest,wid);
 INSERT INTO public.audit_logs(workspace_id,actor_id,action,operation_id) VALUES(wid,actor,'workspace.onboarded',(input->>'operationId')::uuid);
 RETURN wid;
END $$;
ALTER FUNCTION private.onboard(jsonb) OWNER TO teacherpro_bootstrap;
REVOKE ALL ON FUNCTION private.onboard(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.onboard(jsonb) TO teacherpro_app;

-- Owner provisioning permission is temporary, revoked at end of migration.
-- No app mutation grants: Phase 2 introduces guarded academic write procedures.
REVOKE CREATE ON SCHEMA private FROM teacherpro_guard, teacherpro_bootstrap;
REVOKE teacherpro_guard, teacherpro_bootstrap FROM CURRENT_USER;

ALTER FUNCTION private.configure_trial(integer,integer,integer,integer) OWNER TO teacherpro_bootstrap;
ALTER FUNCTION private.configure_plan(jsonb) OWNER TO teacherpro_bootstrap;
REVOKE CREATE ON SCHEMA private FROM teacherpro_bootstrap;
REVOKE teacherpro_bootstrap FROM CURRENT_USER;

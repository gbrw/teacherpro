-- Workspace deletion on the owner's request (sent through WhatsApp): a platform admin suspends the workspace, then erases personal data.
-- Personal text (student names, codes, phones, notes, attendance notes, promotion reasons, audit reasons, workspace and member names) is anonymized.
-- Grades and attendance statuses remain only as unlinkable statistics. Supabase Auth users are deleted separately in the Supabase dashboard.
CREATE ROLE teacherpro_erasure NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_erasure, teacherpro_admin, teacherpro_bootstrap TO CURRENT_USER;
GRANT USAGE,CREATE ON SCHEMA private TO teacherpro_erasure;GRANT USAGE ON SCHEMA public TO teacherpro_erasure;
GRANT SELECT,UPDATE(code,name,phone,notes) ON students TO teacherpro_erasure;
GRANT SELECT,UPDATE(notes) ON attendance_records TO teacherpro_erasure;
GRANT SELECT,UPDATE(reason) ON promotion_records TO teacherpro_erasure;
GRANT SELECT,UPDATE(metadata) ON audit_logs TO teacherpro_erasure;
GRANT SELECT,UPDATE(revoked_at) ON workspace_invitations TO teacherpro_erasure;
GRANT SELECT,UPDATE(status,version) ON workspace_members TO teacherpro_erasure;
GRANT SELECT,UPDATE(full_name,status,version) ON profiles TO teacherpro_erasure;
GRANT SELECT,UPDATE(name,school_name,status,version) ON workspaces TO teacherpro_erasure;
GRANT SELECT ON platform_admin_members TO teacherpro_erasure;
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['students','attendance_records','promotion_records','audit_logs','workspace_invitations','workspace_members','profiles','workspaces','platform_admin_members'] LOOP
 EXECUTE format('CREATE POLICY erasure_scope ON public.%I TO teacherpro_erasure USING(true) WITH CHECK(true)',t);
END LOOP;END $$;

CREATE OR REPLACE FUNCTION private.student_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF current_user='teacherpro_erasure' THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.workspace_id<>OLD.workspace_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE';END IF;
  IF TG_TABLE_NAME='student_enrollments' THEN IF NEW.student_id<>OLD.student_id OR NEW.academic_year_id<>OLD.academic_year_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE';END IF;
  ELSE
   PERFORM 1 FROM student_enrollments e JOIN academic_years y ON y.id=e.academic_year_id AND y.workspace_id=e.workspace_id WHERE e.workspace_id=NEW.workspace_id AND e.student_id=NEW.id AND y.status<>'open';
   IF FOUND THEN RAISE EXCEPTION 'YEAR_CLOSED';END IF;
  END IF;NEW.version:=OLD.version+1;
 END IF;NEW.updated_at:=clock_timestamp();
 IF TG_TABLE_NAME='student_enrollments' THEN
  PERFORM 1 FROM academic_years y JOIN classes c ON c.workspace_id=y.workspace_id AND c.academic_year_id=y.id JOIN sections s ON s.workspace_id=c.workspace_id AND s.academic_year_id=y.id AND s.class_id=c.id JOIN students st ON st.workspace_id=y.workspace_id
   WHERE y.workspace_id=NEW.workspace_id AND y.id=NEW.academic_year_id AND y.status='open' AND c.id=NEW.class_id AND s.id=NEW.section_id AND c.archived_at IS NULL AND s.archived_at IS NULL AND st.id=NEW.student_id AND st.archived_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PLACEMENT';END IF;
 END IF;RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION private.attendance_row_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE session attendance_sessions%ROWTYPE;y academic_years%ROWTYPE;BEGIN
 IF current_user='teacherpro_erasure' THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.workspace_id<>OLD.workspace_id OR NEW.academic_year_id<>OLD.academic_year_id OR NEW.class_id<>OLD.class_id OR NEW.section_id<>OLD.section_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE';END IF;
  IF TG_TABLE_NAME='attendance_sessions' THEN IF NEW.subject_id IS DISTINCT FROM OLD.subject_id OR NEW.session_date<>OLD.session_date THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE';END IF;
  ELSE IF NEW.session_id<>OLD.session_id OR NEW.enrollment_id<>OLD.enrollment_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE';END IF;END IF;
  NEW.version:=OLD.version+1;
 END IF;NEW.updated_at:=clock_timestamp();
 SELECT * INTO y FROM academic_years WHERE workspace_id=NEW.workspace_id AND id=NEW.academic_year_id AND status='open';IF NOT FOUND THEN RAISE EXCEPTION 'YEAR_CLOSED';END IF;
 PERFORM 1 FROM sections sec JOIN classes c ON c.workspace_id=sec.workspace_id AND c.id=sec.class_id AND c.academic_year_id=sec.academic_year_id WHERE sec.workspace_id=NEW.workspace_id AND sec.id=NEW.section_id AND sec.class_id=NEW.class_id AND sec.academic_year_id=NEW.academic_year_id AND sec.archived_at IS NULL AND c.archived_at IS NULL;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PLACEMENT';END IF;
 IF TG_TABLE_NAME='attendance_sessions' THEN
  IF NEW.session_date<y.starts_on OR NEW.session_date>y.ends_on THEN RAISE EXCEPTION 'DATE_OUTSIDE_YEAR';END IF;
  IF TG_OP='INSERT' AND NEW.subject_id IS NOT NULL THEN PERFORM 1 FROM class_subjects cs JOIN subjects s ON s.workspace_id=cs.workspace_id AND s.id=cs.subject_id WHERE cs.workspace_id=NEW.workspace_id AND cs.academic_year_id=NEW.academic_year_id AND cs.class_id=NEW.class_id AND cs.subject_id=NEW.subject_id AND cs.archived_at IS NULL AND s.archived_at IS NULL;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_SUBJECT';END IF;END IF;
 ELSE
  SELECT * INTO session FROM attendance_sessions WHERE workspace_id=NEW.workspace_id AND id=NEW.session_id AND academic_year_id=NEW.academic_year_id AND class_id=NEW.class_id AND section_id=NEW.section_id AND archived_at IS NULL;IF NOT FOUND THEN RAISE EXCEPTION 'ENTITY_ARCHIVED';END IF;
  PERFORM 1 FROM student_enrollments e JOIN students s ON s.workspace_id=e.workspace_id AND s.id=e.student_id WHERE e.workspace_id=NEW.workspace_id AND e.id=NEW.enrollment_id AND e.academic_year_id=NEW.academic_year_id AND e.class_id=NEW.class_id AND e.section_id=NEW.section_id AND e.status='active' AND s.archived_at IS NULL;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_RECORD';END IF;
 END IF;RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION private.promotion_immutable_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$ BEGIN
 IF current_user='teacherpro_erasure' THEN RETURN NEW;END IF;
 IF TG_TABLE_NAME='promotion_batches' THEN
  IF (to_jsonb(NEW)-ARRAY['status','version','executed_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','version','executed_at']) OR OLD.status<>'preview' OR NEW.status<>'executed' OR NEW.executed_at IS NULL THEN RAISE EXCEPTION 'BATCH_IMMUTABLE';END IF;NEW.version:=OLD.version+1;
 ELSE
  IF (to_jsonb(NEW)-'new_enrollment_id') IS DISTINCT FROM (to_jsonb(OLD)-'new_enrollment_id') OR OLD.new_enrollment_id IS NOT NULL OR NEW.new_enrollment_id IS NULL OR NEW.decision='skip' THEN RAISE EXCEPTION 'BATCH_IMMUTABLE';END IF;
 END IF;RETURN NEW;END $$;

CREATE FUNCTION private.erase_workspace(wid uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE n_students integer;n_notes integer;n_reasons integer;n_profiles integer;BEGIN
 PERFORM 1 FROM workspaces WHERE id=wid AND status='suspended' FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
 UPDATE students SET code='DEL-'||replace(id::text,'-',''),name='طالب محذوف',phone='',notes='' WHERE workspace_id=wid;GET DIAGNOSTICS n_students=ROW_COUNT;
 UPDATE attendance_records SET notes='' WHERE workspace_id=wid AND notes<>'';GET DIAGNOSTICS n_notes=ROW_COUNT;
 UPDATE promotion_records SET reason='محذوف للخصوصية' WHERE workspace_id=wid AND reason<>'';GET DIAGNOSTICS n_reasons=ROW_COUNT;
 UPDATE audit_logs SET metadata=metadata-'reason' WHERE workspace_id=wid AND metadata ? 'reason';
 UPDATE workspace_invitations SET revoked_at=now() WHERE workspace_id=wid AND accepted_at IS NULL AND revoked_at IS NULL;
 UPDATE profiles p SET full_name='مستخدم محذوف',status='deleted',version=version+1 WHERE p.id IN(SELECT profile_id FROM workspace_members WHERE workspace_id=wid)
  AND NOT EXISTS(SELECT 1 FROM workspace_members o JOIN workspaces w ON w.id=o.workspace_id WHERE o.profile_id=p.id AND o.workspace_id<>wid AND o.status='active' AND w.status<>'archived')
  AND NOT EXISTS(SELECT 1 FROM platform_admin_members a WHERE a.profile_id=p.id AND a.status='active');GET DIAGNOSTICS n_profiles=ROW_COUNT;
 UPDATE workspace_members SET status='revoked',version=version+1 WHERE workspace_id=wid AND status='active';
 UPDATE workspaces SET name='مساحة محذوفة',school_name='محذوفة',status='archived',version=version+1 WHERE id=wid;
 RETURN jsonb_build_object('status','archived','students',n_students,'attendanceNotes',n_notes,'promotionReasons',n_reasons,'profiles',n_profiles);
END $$;
ALTER FUNCTION private.erase_workspace(uuid) OWNER TO teacherpro_erasure;REVOKE ALL ON FUNCTION private.erase_workspace(uuid) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.erase_workspace(uuid) TO teacherpro_admin;

CREATE POLICY admin_workspace_erase_read ON workspaces FOR SELECT TO teacherpro_admin USING(private.admin_permission('workspaces.erase'));
CREATE POLICY admin_workspace_erase ON workspaces FOR UPDATE TO teacherpro_admin USING(private.admin_permission('workspaces.erase')) WITH CHECK(private.admin_permission('workspaces.erase'));
UPDATE platform_admin_roles SET permissions=permissions||'["workspaces.erase"]'::jsonb,version=version+1 WHERE permissions ? 'workspaces.suspend' AND NOT permissions ? 'workspaces.erase';

CREATE OR REPLACE FUNCTION private.admin_mutate(input jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();op uuid:=(input->>'operationId')::uuid;target uuid:=(input->>'targetId')::uuid;permission text;digest text:=encode(sha256(convert_to(input::text,'UTF8')),'hex');receipt platform_admin_receipts%ROWTYPE;before_data jsonb;after_data jsonb;result jsonb;kind text;old_version bigint;plan subscription_plans%ROWTYPE;sub subscriptions%ROWTYPE;wid uuid;next_end timestamptz;
BEGIN
 permission:=CASE input->>'action' WHEN 'user.status' THEN 'users.suspend' WHEN 'workspace.status' THEN 'workspaces.suspend' WHEN 'plan.create' THEN 'plans.write' WHEN 'plan.update' THEN 'plans.write' WHEN 'trial.configure' THEN 'plans.write' WHEN 'trial.extend' THEN 'trials.extend' WHEN 'subscription.activate' THEN 'subscriptions.activate' WHEN 'workspace.erase' THEN 'workspaces.erase' WHEN 'flag.update' THEN 'flags.write' END;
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
 ELSIF input->>'action'='workspace.erase' THEN
 -- Irreversible anonymization on the owner's request. Two steps: the workspace must already be suspended, and its exact name is retyped.
 kind:='workspace';SELECT jsonb_build_object('status',status,'version',version,'name',name),version INTO before_data,old_version FROM workspaces WHERE id=target FOR UPDATE;
 IF before_data IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF old_version IS DISTINCT FROM (input->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF before_data->>'status'<>'suspended' THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
 IF input->>'confirmName' IS DISTINCT FROM before_data->>'name' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 after_data:=private.erase_workspace(target);before_data:=before_data-'name';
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
 IF jsonb_array_length(input->'permissions') NOT BETWEEN 1 AND 16 OR EXISTS(SELECT 1 FROM jsonb_array_elements(input->'permissions') p WHERE jsonb_typeof(p)<>'string') OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(input->'permissions') p WHERE p NOT IN('overview.read','users.read','users.suspend','workspaces.read','workspaces.suspend','workspaces.erase','plans.read','plans.write','subscriptions.read','trials.extend','subscriptions.activate','payments.read','audit.read','flags.read','flags.write','support.read')) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('platform.provision',0));SELECT payload_hash INTO old_hash FROM private.platform_provision_receipts WHERE operation_id=op;
 IF FOUND THEN IF old_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN;END IF;
 SELECT id,version INTO rid,old_version FROM platform_admin_roles WHERE code=input->>'code' FOR UPDATE;
 IF FOUND AND old_version IS DISTINCT FROM (input->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF rid IS NULL AND COALESCE((input->>'baseVersion')::bigint,0)<>0 THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 INSERT INTO platform_admin_roles(code,name,permissions) VALUES(input->>'code',btrim(input->>'name'),input->'permissions') ON CONFLICT(code) DO UPDATE SET name=excluded.name,permissions=excluded.permissions,version=platform_admin_roles.version+1 RETURNING id INTO rid;
 INSERT INTO private.platform_provision_receipts VALUES(op,digest);
 INSERT INTO platform_audit_logs(source,action,target_type,target_id,reason,operation_id,metadata) VALUES('schema_owner','admin.role_configured','role',rid,input->>'reason',op,jsonb_build_object('code',input->>'code','permissions',input->'permissions'));
END $$;
REVOKE CREATE ON SCHEMA private FROM teacherpro_erasure;
REVOKE teacherpro_erasure, teacherpro_admin, teacherpro_bootstrap FROM CURRENT_USER;

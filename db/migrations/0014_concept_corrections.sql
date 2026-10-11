-- Concept corrections after review (2026-10-11).
-- 1) Second-round exam column kind and the workspace allowance for the overall year result (passed / second round / failed).
-- 2) Cancellation stops renewal only: the paid or trial period stays usable until it ends, instead of becoming read-only at once.
ALTER TABLE grade_columns DROP CONSTRAINT grade_columns_kind_check;
ALTER TABLE grade_columns ADD CONSTRAINT grade_columns_kind_check CHECK(kind IN('daily','homework','oral','activity','quiz','monthly','first_term','mid_year','second_term','final_exam','second_round','custom'));
ALTER TABLE workspaces ADD COLUMN second_round_max_subjects integer NOT NULL DEFAULT 3 CHECK(second_round_max_subjects BETWEEN 0 AND 20);
ALTER TABLE subscriptions ADD COLUMN canceled_at timestamptz;

CREATE OR REPLACE FUNCTION private.academic_snapshot(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('workspace',jsonb_build_object('id',w.id,'name',w.name,'schoolName',w.school_name,'version',w.version,'role',m.role,
  'subscriptionStatus',CASE WHEN s.current_period_end<=now() AND s.status IN ('active','trialing') THEN 'expired' ELSE s.status END,
  'subscriptionEndsAt',s.current_period_end,'secondRoundMaxSubjects',w.second_round_max_subjects,'limits',jsonb_build_object(
   'maxClasses',(SELECT limit_value FROM public.plan_features WHERE plan_id=s.plan_id AND feature_key='max_classes'),
   'maxYears',(SELECT limit_value FROM public.plan_features WHERE plan_id=s.plan_id AND feature_key='max_academic_years'))),
 'years',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'startsOn',starts_on,'endsOn',ends_on,'status',status,'isCurrent',is_current,'version',version) ORDER BY starts_on DESC,id) FROM public.academic_years WHERE workspace_id=w.id),'[]'),
 'subjects',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'archived',archived_at IS NOT NULL,'version',version) ORDER BY name,id) FROM public.subjects WHERE workspace_id=w.id),'[]'),
 'classes',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'yearId',c.academic_year_id,'sortOrder',c.sort_order,'archived',c.archived_at IS NOT NULL,'version',c.version,
  'subjectIds',COALESCE((SELECT jsonb_agg(subject_id ORDER BY subject_id) FROM public.class_subjects WHERE workspace_id=w.id AND class_id=c.id AND archived_at IS NULL),'[]')) ORDER BY c.sort_order,c.id) FROM public.classes c WHERE c.workspace_id=w.id),'[]'),
 'sections',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'yearId',academic_year_id,'classId',class_id,'sortOrder',sort_order,'archived',archived_at IS NOT NULL,'version',version) ORDER BY sort_order,id) FROM public.sections WHERE workspace_id=w.id),'[]'))
 FROM public.workspaces w JOIN public.workspace_members m ON m.workspace_id=w.id AND m.profile_id=private.actor_id() AND m.status='active'
 JOIN public.subscriptions s ON s.workspace_id=w.id WHERE w.id=wid AND private.is_member(w.id)
$$;

GRANT UPDATE(second_round_max_subjects) ON workspaces TO teacherpro_academic;
CREATE OR REPLACE FUNCTION private.settings_snapshot(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('workspace',jsonb_build_object('id',w.id,'name',w.name,'schoolName',w.school_name,'passingScore',w.passing_score,'secondRoundMaxSubjects',w.second_round_max_subjects,'timezone',w.timezone,'version',w.version,'role',m.role,'editable',m.role IN('owner','admin') AND EXISTS(SELECT 1 FROM subscriptions s WHERE s.workspace_id=wid AND s.status IN('active','trialing') AND s.current_period_end>now())), 'profile',jsonb_build_object('fullName',p.full_name,'version',p.version))
 FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id AND m.profile_id=private.actor_id() AND m.status='active' JOIN profiles p ON p.id=m.profile_id AND p.status='active' WHERE w.id=wid AND private.is_member(wid)
$$;
GRANT teacherpro_academic TO CURRENT_USER;
CREATE OR REPLACE FUNCTION private.settings_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid:=(cmd->>'workspaceId')::uuid;op uuid:=(cmd->>'operationId')::uuid;act text:=cmd->>'action';pv bigint;wv bigint;member_role text;score numeric;rounds integer;digest text:=encode(sha256(convert_to(cmd::text,'UTF8')),'hex');receipt settings_operation_receipts%ROWTYPE;result jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF op IS NULL OR act IS NULL OR act NOT IN('profile.update','workspace.update') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 SELECT m.role,p.version INTO member_role,pv FROM workspace_members m JOIN profiles p ON p.id=m.profile_id WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' FOR SHARE OF m FOR UPDATE OF p;
 IF member_role IS NULL OR (act='workspace.update' AND member_role NOT IN('owner','admin')) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT version INTO wv FROM workspaces WHERE id=wid AND status='active' FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT * INTO receipt FROM settings_operation_receipts WHERE workspace_id=wid AND actor_id=actor AND operation_id=op;
 IF FOUND THEN IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN receipt.result;END IF;
 IF cmd->>'workspaceVersion' IS NULL OR wv<>(cmd->>'workspaceVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF act='profile.update' THEN
  IF cmd->>'profileVersion' IS NULL OR pv<>(cmd->>'profileVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
  IF jsonb_typeof(cmd->'fullName') IS DISTINCT FROM 'string' OR char_length(btrim(cmd->>'fullName')) NOT BETWEEN 2 AND 100 OR cmd-ARRAY['action','workspaceId','workspaceVersion','operationId','profileVersion','fullName']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  UPDATE profiles SET full_name=btrim(cmd->>'fullName'),version=version+1 WHERE id=actor;
 ELSE
  PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp() FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
  IF jsonb_typeof(cmd->'name') IS DISTINCT FROM 'string' OR jsonb_typeof(cmd->'schoolName') IS DISTINCT FROM 'string' OR jsonb_typeof(cmd->'passingScore') IS DISTINCT FROM 'number' OR jsonb_typeof(cmd->'secondRoundMaxSubjects') IS DISTINCT FROM 'number' OR char_length(btrim(cmd->>'name')) NOT BETWEEN 2 AND 100 OR char_length(btrim(cmd->>'schoolName')) NOT BETWEEN 2 AND 100 OR cmd-ARRAY['action','workspaceId','workspaceVersion','operationId','name','schoolName','passingScore','secondRoundMaxSubjects']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  score:=(cmd->>'passingScore')::numeric;IF score<0 OR score>100 OR score<>round(score,2) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF (cmd->>'secondRoundMaxSubjects')::numeric NOT BETWEEN 0 AND 20 OR (cmd->>'secondRoundMaxSubjects')::numeric<>trunc((cmd->>'secondRoundMaxSubjects')::numeric) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;rounds:=(cmd->>'secondRoundMaxSubjects')::integer;
  UPDATE workspaces SET name=btrim(cmd->>'name'),school_name=btrim(cmd->>'schoolName'),passing_score=score,second_round_max_subjects=rounds WHERE id=wid;
 END IF;
 UPDATE workspaces SET version=version+1 WHERE id=wid;
 result:=jsonb_build_object('workspaceVersion',wv+1);
 INSERT INTO settings_operation_receipts(workspace_id,actor_id,operation_id,payload_hash,result) VALUES(wid,actor,op,digest,result);
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id) VALUES(wid,actor,act,op);
 RETURN result;
END $$;
REVOKE teacherpro_academic FROM CURRENT_USER;

CREATE OR REPLACE FUNCTION private.entitlements(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('status',CASE WHEN s.current_period_end<=now() AND s.status IN('trialing','active') THEN 'expired' ELSE s.status END,'endsAt',s.current_period_end,'canceledAt',s.canceled_at,
 'features',jsonb_build_object('export_pdf',false,'export_excel',false,'advanced_reports',false,'academic_rollover',false,'offline_mode',false,'backup_export',false,'advanced_analytics',false)||COALESCE((SELECT jsonb_object_agg(f.feature_key,f.enabled) FROM plan_features f WHERE f.plan_id=s.plan_id AND f.enabled IS NOT NULL),'{}'),
 'limits',jsonb_build_object('max_students',null,'max_classes',null,'max_academic_years',null)||COALESCE((SELECT jsonb_object_agg(f.feature_key,f.limit_value) FROM plan_features f WHERE f.plan_id=s.plan_id AND f.limit_value IS NOT NULL),'{}')) FROM subscriptions s WHERE s.workspace_id=wid AND private.is_member(wid)
$$;
GRANT teacherpro_bootstrap TO CURRENT_USER;
CREATE OR REPLACE FUNCTION private.billing_mutate(input jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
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
 IF s.status NOT IN('active','trialing') OR s.current_period_end<=now() OR s.canceled_at IS NOT NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
 UPDATE subscriptions SET canceled_at=now(),version=version+1 WHERE id=s.id;UPDATE workspaces SET version=version+1 WHERE id=wid;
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
REVOKE teacherpro_bootstrap FROM CURRENT_USER;

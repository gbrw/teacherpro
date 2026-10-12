-- Exemption (الإعفاء), switched on in settings: a subject whose annual work is 90 or more is exempt (its final grade is
-- the annual work), and a student whose annual average over all subjects is 85 or more with no subject below 75 is
-- generally exempt. The rule is applied when results are calculated; the setting travels with the school snapshot.
ALTER TABLE workspaces ADD COLUMN exemption_enabled boolean NOT NULL DEFAULT false;
GRANT teacherpro_academic TO CURRENT_USER;
GRANT UPDATE(exemption_enabled) ON workspaces TO teacherpro_academic;
CREATE OR REPLACE FUNCTION private.settings_snapshot(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('workspace',jsonb_build_object('id',w.id,'name',w.name,'schoolName',w.school_name,'passingScore',w.passing_score,'secondRoundMaxSubjects',w.second_round_max_subjects,'principalName',w.principal_name,'exemptionEnabled',w.exemption_enabled,'timezone',w.timezone,'version',w.version,'role',m.role,'editable',m.role IN('owner','admin') AND EXISTS(SELECT 1 FROM subscriptions s WHERE s.workspace_id=wid AND s.status IN('active','trialing') AND s.current_period_end>now())), 'profile',jsonb_build_object('fullName',p.full_name,'version',p.version))
 FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id AND m.profile_id=private.actor_id() AND m.status='active' JOIN profiles p ON p.id=m.profile_id AND p.status='active' WHERE w.id=wid AND private.is_member(wid)
$$;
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
  IF jsonb_typeof(cmd->'name') IS DISTINCT FROM 'string' OR jsonb_typeof(cmd->'schoolName') IS DISTINCT FROM 'string' OR jsonb_typeof(cmd->'passingScore') IS DISTINCT FROM 'number' OR jsonb_typeof(cmd->'secondRoundMaxSubjects') IS DISTINCT FROM 'number' OR char_length(btrim(cmd->>'name')) NOT BETWEEN 2 AND 100 OR char_length(btrim(cmd->>'schoolName')) NOT BETWEEN 2 AND 100 OR cmd-ARRAY['action','workspaceId','workspaceVersion','operationId','name','schoolName','passingScore','secondRoundMaxSubjects','principalName','exemptionEnabled']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
   IF cmd ? 'exemptionEnabled' AND jsonb_typeof(cmd->'exemptionEnabled') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
   IF cmd ? 'principalName' AND (jsonb_typeof(cmd->'principalName') IS DISTINCT FROM 'string' OR char_length(btrim(cmd->>'principalName'))>100) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  score:=(cmd->>'passingScore')::numeric;IF score<0 OR score>100 OR score<>round(score,2) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF (cmd->>'secondRoundMaxSubjects')::numeric NOT BETWEEN 0 AND 20 OR (cmd->>'secondRoundMaxSubjects')::numeric<>trunc((cmd->>'secondRoundMaxSubjects')::numeric) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;rounds:=(cmd->>'secondRoundMaxSubjects')::integer;
  UPDATE workspaces SET name=btrim(cmd->>'name'),school_name=btrim(cmd->>'schoolName'),passing_score=score,second_round_max_subjects=rounds,principal_name=CASE WHEN cmd ? 'principalName' THEN btrim(cmd->>'principalName') ELSE principal_name END,exemption_enabled=CASE WHEN cmd ? 'exemptionEnabled' THEN (cmd->>'exemptionEnabled')::boolean ELSE exemption_enabled END WHERE id=wid;
 END IF;
 UPDATE workspaces SET version=version+1 WHERE id=wid;
 result:=jsonb_build_object('workspaceVersion',wv+1);
 INSERT INTO settings_operation_receipts(workspace_id,actor_id,operation_id,payload_hash,result) VALUES(wid,actor,op,digest,result);
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id) VALUES(wid,actor,act,op);
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION private.academic_snapshot(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('workspace',jsonb_build_object('id',w.id,'name',w.name,'schoolName',w.school_name,'version',w.version,'role',m.role,
  'subscriptionStatus',CASE WHEN s.current_period_end<=now() AND s.status IN ('active','trialing') THEN 'expired' ELSE s.status END,
  'subscriptionEndsAt',s.current_period_end,'secondRoundMaxSubjects',w.second_round_max_subjects,'exemptionEnabled',w.exemption_enabled,'limits',jsonb_build_object(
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
REVOKE teacherpro_academic FROM CURRENT_USER;

CREATE TABLE settings_operation_receipts(workspace_id uuid NOT NULL REFERENCES workspaces(id),actor_id uuid NOT NULL REFERENCES profiles(id),operation_id uuid NOT NULL,payload_hash text NOT NULL,result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(workspace_id,actor_id,operation_id));
ALTER TABLE settings_operation_receipts ENABLE ROW LEVEL SECURITY;ALTER TABLE settings_operation_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY settings_self ON settings_operation_receipts TO teacherpro_app USING(actor_id=private.actor_id() AND private.is_member(workspace_id));
CREATE POLICY settings_helper ON settings_operation_receipts TO teacherpro_academic USING(actor_id=private.actor_id() AND private.is_member(workspace_id)) WITH CHECK(actor_id=private.actor_id() AND private.is_member(workspace_id));
GRANT SELECT ON settings_operation_receipts TO teacherpro_app;GRANT SELECT,INSERT ON settings_operation_receipts TO teacherpro_academic;
GRANT UPDATE(name,school_name,passing_score) ON workspaces TO teacherpro_academic;
GRANT UPDATE(full_name) ON profiles TO teacherpro_academic;
CREATE FUNCTION private.settings_snapshot(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('workspace',jsonb_build_object('id',w.id,'name',w.name,'schoolName',w.school_name,'passingScore',w.passing_score,'timezone',w.timezone,'version',w.version,'role',m.role,'editable',m.role IN('owner','admin') AND EXISTS(SELECT 1 FROM subscriptions s WHERE s.workspace_id=wid AND s.status IN('active','trialing') AND s.current_period_end>now())), 'profile',jsonb_build_object('fullName',p.full_name,'version',p.version))
 FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id AND m.profile_id=private.actor_id() AND m.status='active' JOIN profiles p ON p.id=m.profile_id AND p.status='active' WHERE w.id=wid AND private.is_member(wid)
$$;
REVOKE ALL ON FUNCTION private.settings_snapshot(uuid) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.settings_snapshot(uuid) TO teacherpro_app,teacherpro_academic;
CREATE FUNCTION private.settings_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid:=(cmd->>'workspaceId')::uuid;op uuid:=(cmd->>'operationId')::uuid;act text:=cmd->>'action';pv bigint;wv bigint;member_role text;score numeric;digest text:=encode(sha256(convert_to(cmd::text,'UTF8')),'hex');receipt settings_operation_receipts%ROWTYPE;result jsonb;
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
  IF jsonb_typeof(cmd->'name') IS DISTINCT FROM 'string' OR jsonb_typeof(cmd->'schoolName') IS DISTINCT FROM 'string' OR jsonb_typeof(cmd->'passingScore') IS DISTINCT FROM 'number' OR char_length(btrim(cmd->>'name')) NOT BETWEEN 2 AND 100 OR char_length(btrim(cmd->>'schoolName')) NOT BETWEEN 2 AND 100 OR cmd-ARRAY['action','workspaceId','workspaceVersion','operationId','name','schoolName','passingScore']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  score:=(cmd->>'passingScore')::numeric;IF score<0 OR score>100 OR score<>round(score,2) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  UPDATE workspaces SET name=btrim(cmd->>'name'),school_name=btrim(cmd->>'schoolName'),passing_score=score WHERE id=wid;
 END IF;
 UPDATE workspaces SET version=version+1 WHERE id=wid;
 result:=jsonb_build_object('workspaceVersion',wv+1);
 INSERT INTO settings_operation_receipts(workspace_id,actor_id,operation_id,payload_hash,result) VALUES(wid,actor,op,digest,result);
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id) VALUES(wid,actor,act,op);
 RETURN result;
END $$;
-- A non-superuser migration owner must be able to SET ROLE, and the new owner needs CREATE on the schema.
GRANT teacherpro_academic TO CURRENT_USER;GRANT CREATE ON SCHEMA private TO teacherpro_academic;
ALTER FUNCTION private.settings_mutate(jsonb) OWNER TO teacherpro_academic;
REVOKE CREATE ON SCHEMA private FROM teacherpro_academic;REVOKE teacherpro_academic FROM CURRENT_USER;
REVOKE ALL ON FUNCTION private.settings_mutate(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.settings_mutate(jsonb) TO teacherpro_app;

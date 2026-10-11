-- Workspace members and invitation links. The owner invites admins or teachers, an admin invites teachers.
-- Only a SHA-256 hash of each token is stored; the plain token is returned once, at creation.
CREATE ROLE teacherpro_members NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_members, teacherpro_guard TO CURRENT_USER;
GRANT USAGE,CREATE ON SCHEMA private TO teacherpro_members;GRANT USAGE ON SCHEMA public TO teacherpro_members;
GRANT EXECUTE ON FUNCTION private.actor_id(),private.is_member(uuid) TO teacherpro_members;

CREATE TABLE workspace_invitations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES workspaces(id),
 role text NOT NULL CHECK(role IN('admin','teacher')),token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 created_by uuid NOT NULL REFERENCES profiles(id),created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL,
 accepted_by uuid REFERENCES profiles(id),accepted_at timestamptz,revoked_at timestamptz,
 CHECK((accepted_by IS NULL)=(accepted_at IS NULL)),CHECK(expires_at>created_at)
);
CREATE INDEX invitation_workspace ON workspace_invitations(workspace_id,created_at DESC);
ALTER TABLE workspace_invitations ENABLE ROW LEVEL SECURITY;ALTER TABLE workspace_invitations FORCE ROW LEVEL SECURITY;

-- The helper role is reachable only through the two SECURITY DEFINER functions below, which enforce every rule.
CREATE POLICY members_invitations ON workspace_invitations TO teacherpro_members USING(true) WITH CHECK(true);
CREATE POLICY members_membership ON workspace_members TO teacherpro_members USING(true) WITH CHECK(true);
CREATE POLICY members_profiles ON profiles TO teacherpro_members USING(true) WITH CHECK(true);
CREATE POLICY members_workspaces ON workspaces TO teacherpro_members USING(true) WITH CHECK(true);
CREATE POLICY members_subscriptions ON subscriptions FOR SELECT TO teacherpro_members USING(true);
CREATE POLICY members_audit ON audit_logs FOR INSERT TO teacherpro_members WITH CHECK(actor_id=private.actor_id());
GRANT SELECT,INSERT,UPDATE ON workspace_invitations TO teacherpro_members;
GRANT SELECT,INSERT ON workspace_members,profiles TO teacherpro_members;GRANT UPDATE(role,status,version) ON workspace_members TO teacherpro_members;
GRANT SELECT ON workspaces,subscriptions TO teacherpro_members;GRANT UPDATE(version) ON workspaces TO teacherpro_members;
GRANT INSERT ON audit_logs TO teacherpro_members;

CREATE FUNCTION private.members_snapshot(wid uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();my_role text;BEGIN
 IF actor IS NULL OR NOT private.is_member(wid) THEN RETURN NULL;END IF;
 SELECT role INTO my_role FROM workspace_members WHERE workspace_id=wid AND profile_id=actor AND status='active';
 RETURN jsonb_build_object('workspace',(SELECT jsonb_build_object('id',id,'name',name,'schoolName',school_name,'version',version) FROM workspaces WHERE id=wid),'role',my_role,
  'members',COALESCE((SELECT jsonb_agg(jsonb_build_object('profileId',p.id,'name',p.full_name,'role',m.role,'version',m.version,'self',p.id=actor) ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,p.full_name) FROM workspace_members m JOIN profiles p ON p.id=m.profile_id WHERE m.workspace_id=wid AND m.status='active'),'[]'),
  'invitations',CASE WHEN my_role IN('owner','admin') THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',i.id,'role',i.role,'createdAt',i.created_at,'expiresAt',i.expires_at) ORDER BY i.created_at DESC) FROM workspace_invitations i WHERE i.workspace_id=wid AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now()),'[]') ELSE '[]'::jsonb END);
END $$;

CREATE FUNCTION private.members_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();act text:=cmd->>'action';wid uuid;my_role text;target_role text;token text;inv workspace_invitations%ROWTYPE;result jsonb;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF act IS NULL OR act NOT IN('invite.create','invite.revoke','member.remove','member.role','invite.accept') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF act='invite.accept' THEN
  IF COALESCE(cmd->>'token','') !~ '^[a-f0-9]{64}$' OR cmd-ARRAY['action','token','fullName']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  SELECT * INTO inv FROM workspace_invitations WHERE token_hash=encode(sha256(convert_to(cmd->>'token','UTF8')),'hex') FOR UPDATE;
  IF NOT FOUND OR inv.revoked_at IS NOT NULL OR inv.expires_at<=now() THEN RAISE EXCEPTION 'INVITATION_INVALID';END IF;
  IF inv.accepted_at IS NOT NULL THEN IF inv.accepted_by=actor THEN RETURN jsonb_build_object('workspaceId',inv.workspace_id);END IF;RAISE EXCEPTION 'INVITATION_INVALID';END IF;
  PERFORM 1 FROM workspaces WHERE id=inv.workspace_id AND status='active' FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'INVITATION_INVALID';END IF;
  IF EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=inv.workspace_id AND profile_id=actor AND status='active') THEN RAISE EXCEPTION 'ALREADY_MEMBER';END IF;
  IF EXISTS(SELECT 1 FROM profiles WHERE id=actor AND status<>'active') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
  IF NOT EXISTS(SELECT 1 FROM profiles WHERE id=actor) THEN
   IF jsonb_typeof(cmd->'fullName') IS DISTINCT FROM 'string' OR char_length(btrim(cmd->>'fullName')) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'NAME_REQUIRED';END IF;
   INSERT INTO profiles(id,full_name) VALUES(actor,btrim(cmd->>'fullName'));
  END IF;
  INSERT INTO workspace_members(workspace_id,profile_id,role) VALUES(inv.workspace_id,actor,inv.role) ON CONFLICT(workspace_id,profile_id) DO UPDATE SET role=excluded.role,status='active',version=workspace_members.version+1;
  UPDATE workspace_invitations SET accepted_by=actor,accepted_at=now() WHERE id=inv.id;
  UPDATE workspaces SET version=version+1 WHERE id=inv.workspace_id;
  INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id,metadata) VALUES(inv.workspace_id,actor,'member.joined',inv.id,jsonb_build_object('role',inv.role,'invitationId',inv.id));
  RETURN jsonb_build_object('workspaceId',inv.workspace_id);
 END IF;
 wid:=(cmd->>'workspaceId')::uuid;
 SELECT m.role INTO my_role FROM workspace_members m JOIN profiles p ON p.id=m.profile_id WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' FOR SHARE OF m;
 PERFORM 1 FROM workspaces WHERE id=wid AND status='active' FOR UPDATE;
 IF NOT FOUND OR my_role IS NULL OR my_role NOT IN('owner','admin') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF act='invite.create' THEN
  IF cmd-ARRAY['action','workspaceId','role']<>'{}'::jsonb OR cmd->>'role' IS NULL OR cmd->>'role' NOT IN('admin','teacher') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF cmd->>'role'='admin' AND my_role<>'owner' THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
  PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp();IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
  IF (SELECT count(*) FROM workspace_invitations WHERE workspace_id=wid AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now())>=20 THEN RAISE EXCEPTION 'INVITATION_LIMIT';END IF;
  token:=encode(sha256(convert_to(gen_random_uuid()::text||gen_random_uuid()::text||clock_timestamp()::text,'UTF8')),'hex');
  INSERT INTO workspace_invitations(workspace_id,role,token_hash,created_by,expires_at) VALUES(wid,cmd->>'role',encode(sha256(convert_to(token,'UTF8')),'hex'),actor,now()+interval '7 days') RETURNING * INTO inv;
  INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id,metadata) VALUES(wid,actor,'invite.created',inv.id,jsonb_build_object('role',inv.role,'invitationId',inv.id));
  RETURN jsonb_build_object('invitationId',inv.id,'token',token,'expiresAt',inv.expires_at);
 ELSIF act='invite.revoke' THEN
  IF cmd-ARRAY['action','workspaceId','invitationId']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  SELECT * INTO inv FROM workspace_invitations WHERE id=(cmd->>'invitationId')::uuid AND workspace_id=wid FOR UPDATE;
  IF NOT FOUND OR inv.accepted_at IS NOT NULL OR inv.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
  IF inv.role='admin' AND my_role<>'owner' THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
  UPDATE workspace_invitations SET revoked_at=now() WHERE id=inv.id;result:=jsonb_build_object('invitationId',inv.id);
 ELSE
  IF (cmd->>'profileId')::uuid=actor THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
  SELECT role INTO target_role FROM workspace_members WHERE workspace_id=wid AND profile_id=(cmd->>'profileId')::uuid AND status='active' FOR UPDATE;
  IF target_role IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
  IF target_role='owner' OR (my_role='admin' AND target_role<>'teacher') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
  IF act='member.remove' THEN
   IF cmd-ARRAY['action','workspaceId','profileId']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
   UPDATE workspace_members SET status='revoked',version=version+1 WHERE workspace_id=wid AND profile_id=(cmd->>'profileId')::uuid;
  ELSE
   IF cmd-ARRAY['action','workspaceId','profileId','role']<>'{}'::jsonb OR cmd->>'role' IS NULL OR cmd->>'role' NOT IN('admin','teacher') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
   IF my_role<>'owner' THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
   UPDATE workspace_members SET role=cmd->>'role',version=version+1 WHERE workspace_id=wid AND profile_id=(cmd->>'profileId')::uuid;
  END IF;
  result:=jsonb_build_object('profileId',cmd->>'profileId');
 END IF;
 UPDATE workspaces SET version=version+1 WHERE id=wid;
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id,metadata) VALUES(wid,actor,act,gen_random_uuid(),COALESCE(cmd-ARRAY['action','workspaceId','token'],'{}'::jsonb));
 RETURN result;
END $$;
ALTER FUNCTION private.members_snapshot(uuid) OWNER TO teacherpro_members;ALTER FUNCTION private.members_mutate(jsonb) OWNER TO teacherpro_members;
REVOKE ALL ON FUNCTION private.members_snapshot(uuid),private.members_mutate(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.members_snapshot(uuid),private.members_mutate(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_members;
REVOKE teacherpro_members, teacherpro_guard FROM CURRENT_USER;

-- Exams may now carry pictures (resized in the browser), so a document may reach 2 MB.
ALTER TABLE exams DROP CONSTRAINT exams_document_check;
ALTER TABLE exams ADD CONSTRAINT exams_document_check CHECK(jsonb_typeof(document)='object' AND octet_length(document::text)<=2097152);
GRANT teacherpro_academic TO CURRENT_USER;GRANT CREATE ON SCHEMA private TO teacherpro_academic;
CREATE OR REPLACE FUNCTION private.exam_save(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid;act text:=cmd->>'action';eid uuid;ver bigint;doc jsonb:=cmd->'document';t text:=btrim(cmd->>'title');e exams%ROWTYPE;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF jsonb_typeof(cmd) IS DISTINCT FROM 'object' OR act IS NULL OR act NOT IN('create','update','delete') OR COALESCE(cmd->>'workspaceId','') !~ '^[0-9a-fA-F-]{36}$'
  OR cmd-ARRAY['action','workspaceId','examId','version','title','document']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF act IN('create','update') AND (t IS NULL OR char_length(t) NOT BETWEEN 1 AND 150 OR jsonb_typeof(doc) IS DISTINCT FROM 'object' OR octet_length(doc::text)>2097152) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF act IN('update','delete') AND (COALESCE(cmd->>'examId','') !~ '^[0-9a-fA-F-]{36}$' OR COALESCE(cmd->>'version','') !~ '^\d+$') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 wid:=(cmd->>'workspaceId')::uuid;
 PERFORM 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id JOIN workspaces w ON w.id=m.workspace_id
  WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' AND w.status='active' FOR SHARE OF m;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 IF COALESCE((private.entitlements(wid)->'features'->>'exam_designer')::boolean,false) IS NOT TRUE THEN RAISE EXCEPTION 'FEATURE_NOT_ENABLED';END IF;
 IF act='create' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('exams.'||wid::text,0));
  IF (SELECT count(*) FROM exams WHERE workspace_id=wid)>=300 THEN RAISE EXCEPTION 'ENTITLEMENT_LIMIT';END IF;
  INSERT INTO exams(workspace_id,title,document,created_by,updated_by) VALUES(wid,t,doc,actor,actor) RETURNING * INTO e;
 ELSE
  eid:=(cmd->>'examId')::uuid;ver:=(cmd->>'version')::bigint;
  SELECT * INTO e FROM exams WHERE id=eid AND workspace_id=wid FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
  IF e.version<>ver THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
  IF act='delete' THEN DELETE FROM exams WHERE id=eid;RETURN jsonb_build_object('id',eid,'deleted',true);END IF;
  UPDATE exams SET title=t,document=doc,updated_by=actor,updated_at=now(),version=version+1 WHERE id=eid RETURNING * INTO e;
 END IF;
 RETURN jsonb_build_object('id',e.id,'version',e.version,'updatedAt',e.updated_at);
END $$;
REVOKE ALL ON FUNCTION private.exam_save(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.exam_save(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_academic;REVOKE teacherpro_academic FROM CURRENT_USER;

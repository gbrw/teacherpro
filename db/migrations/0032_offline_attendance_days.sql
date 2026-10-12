-- Attendance marked without internet: a new day can be created with an id chosen on the device, so the queued day and
-- the marks saved into it keep the same id on the device and on the server. Such a day skips the workspace version
-- check (other saves change it while the device is offline); creating the same day twice is still rejected.
GRANT teacherpro_attendance TO CURRENT_USER;
CREATE OR REPLACE FUNCTION private.attendance_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid:=(cmd->>'workspaceId')::uuid;op uuid:=(cmd->>'operationId')::uuid;act text:=cmd->>'action';sid uuid:=COALESCE((cmd->>'targetId')::uuid,(cmd->>'sessionId')::uuid);yid uuid;cid uuid;secid uuid;subid uuid;day date;wv bigint;receipt attendance_operation_receipts%ROWTYPE;session attendance_sessions%ROWTYPE;row jsonb;eid uuid;mark text;note text;prior attendance_records%ROWTYPE;rv bigint;seen uuid[]:=ARRAY[]::uuid[];affected int:=0;result jsonb;changes jsonb:='[]';digest text:=encode(sha256(convert_to(cmd::text,'UTF8')),'hex');
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 PERFORM 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' AND m.role IN('owner','admin','teacher') FOR SHARE OF m,p;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT version INTO wv FROM workspaces WHERE id=wid AND status='active' FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT * INTO receipt FROM attendance_operation_receipts WHERE workspace_id=wid AND actor_id=actor AND operation_id=op;IF FOUND THEN IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN receipt.result;END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp() FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 IF act<>'attendance.save' AND NOT (act='session.create' AND cmd ? 'sessionId') AND wv IS DISTINCT FROM (cmd->>'workspaceVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF op IS NULL OR act IS NULL OR act NOT IN('session.create','session.archive','session.restore','session.includeNew','attendance.save') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF act='session.create' THEN
  yid:=(cmd->>'yearId')::uuid;cid:=(cmd->>'classId')::uuid;secid:=(cmd->>'sectionId')::uuid;subid:=(cmd->>'subjectId')::uuid;day:=(cmd->>'date')::date;
  IF day IS NULL OR day<'1900-01-01' OR day>'9999-12-31' OR jsonb_typeof(cmd->'defaultPresent') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF EXISTS(SELECT 1 FROM attendance_sessions WHERE workspace_id=wid AND academic_year_id=yid AND class_id=cid AND section_id=secid AND subject_id IS NOT DISTINCT FROM subid AND session_date=day) THEN RAISE EXCEPTION 'DUPLICATE_SESSION';END IF;
  IF cmd ? 'sessionId' THEN IF COALESCE(cmd->>'sessionId','') !~ '^[0-9a-fA-F-]{36}$' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;sid:=(cmd->>'sessionId')::uuid;ELSE sid:=gen_random_uuid();END IF;
   INSERT INTO attendance_sessions(id,workspace_id,academic_year_id,class_id,section_id,subject_id,session_date) VALUES(sid,wid,yid,cid,secid,subid,day);
 ELSE
  SELECT * INTO session FROM attendance_sessions WHERE workspace_id=wid AND id=sid;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
  IF act<>'attendance.save' AND session.version IS DISTINCT FROM (cmd->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
  IF session.archived_at IS NOT NULL AND act<>'session.restore' THEN RAISE EXCEPTION 'ENTITY_ARCHIVED';END IF;
  yid:=session.academic_year_id;cid:=session.class_id;secid:=session.section_id;
  PERFORM 1 FROM academic_years WHERE workspace_id=wid AND id=yid AND status='open';IF NOT FOUND THEN RAISE EXCEPTION 'YEAR_CLOSED';END IF;
 END IF;
 IF act IN('session.create','session.includeNew') THEN
  INSERT INTO attendance_records(workspace_id,academic_year_id,class_id,section_id,session_id,enrollment_id,status)
  SELECT wid,yid,cid,secid,sid,e.id,CASE WHEN act='session.create' AND (cmd->>'defaultPresent')::boolean THEN 'present' ELSE NULL END FROM student_enrollments e JOIN students s ON s.workspace_id=e.workspace_id AND s.id=e.student_id WHERE e.workspace_id=wid AND e.academic_year_id=yid AND e.class_id=cid AND e.section_id=secid AND e.status='active' AND s.archived_at IS NULL AND NOT EXISTS(SELECT 1 FROM attendance_records r WHERE r.workspace_id=wid AND r.session_id=sid AND r.enrollment_id=e.id);
  GET DIAGNOSTICS affected=ROW_COUNT;IF affected=0 THEN IF act='session.create' THEN RAISE EXCEPTION 'EMPTY_ROSTER';ELSE RAISE EXCEPTION 'NO_NEW_STUDENTS';END IF;END IF;
  IF act='session.includeNew' THEN UPDATE attendance_sessions SET version=version+1 WHERE workspace_id=wid AND id=sid;END IF;
 ELSIF act='session.archive' THEN
  IF char_length(COALESCE(btrim(cmd->>'reason'),'')) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;UPDATE attendance_sessions SET archived_at=now() WHERE workspace_id=wid AND id=sid;
 ELSIF act='session.restore' THEN
  IF session.archived_at IS NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;UPDATE attendance_sessions SET archived_at=NULL WHERE workspace_id=wid AND id=sid;
 ELSE
  IF jsonb_typeof(cmd->'records') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;IF jsonb_array_length(cmd->'records') NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  FOR row IN SELECT value FROM jsonb_array_elements(cmd->'records') LOOP
   eid:=(row->>'enrollmentId')::uuid;mark:=row->>'status';note:=btrim(row->>'notes');IF eid IS NULL OR note IS NULL OR char_length(note)>500 OR (mark IS NOT NULL AND mark NOT IN('present','absent','late','excused')) OR NOT (row ? 'status') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
   IF eid=ANY(seen) THEN RAISE EXCEPTION 'DUPLICATE_RECORD';END IF;seen:=array_append(seen,eid);
   SELECT * INTO prior FROM attendance_records WHERE workspace_id=wid AND session_id=sid AND enrollment_id=eid;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_RECORD';END IF;IF prior.version IS DISTINCT FROM (row->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
   UPDATE attendance_records SET status=mark,notes=note WHERE workspace_id=wid AND session_id=sid AND enrollment_id=eid RETURNING version INTO rv;
   changes:=changes||jsonb_build_array(jsonb_build_object('enrollmentId',eid,'before',prior.status,'after',mark,'beforeVersion',prior.version,'afterVersion',rv,'notesChanged',prior.notes IS DISTINCT FROM note));affected:=affected+1;
  END LOOP;
 END IF;
 UPDATE workspaces SET version=version+1 WHERE id=wid RETURNING version INTO wv;result:=jsonb_build_object('workspaceVersion',wv,'sessionId',sid,'saved',affected);
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id,metadata) VALUES(wid,actor,act,op,jsonb_build_object('sessionId',sid,'reason',cmd->>'reason','defaultPresent',cmd->'defaultPresent','saved',affected,'changes',changes));
 INSERT INTO attendance_operation_receipts(workspace_id,actor_id,operation_id,payload_hash,result) VALUES(wid,actor,op,digest,result);RETURN result;
END $$;
REVOKE teacherpro_attendance FROM CURRENT_USER;

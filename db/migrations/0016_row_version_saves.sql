-- Cell and record saves rely on their own row versions, not the workspace version.
-- Two devices or tabs (or a queued offline edit) no longer conflict because something unrelated changed in the workspace.
-- Structural operations (columns, policies, sessions) keep the workspace-level check.
GRANT teacherpro_grades, teacherpro_attendance TO CURRENT_USER;
CREATE OR REPLACE FUNCTION private.grade_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid:=(cmd->>'workspaceId')::uuid;op uuid:=(cmd->>'operationId')::uuid;act text:=cmd->>'action';tid uuid:=(cmd->>'targetId')::uuid;bid uuid:=(cmd->>'bookId')::uuid;yid uuid;cid uuid;sid uuid;
 digest text:=encode(sha256(convert_to(cmd::text,'UTF8')),'hex');receipt grade_operation_receipts%ROWTYPE;entity jsonb;book grade_books%ROWTYPE;wv bigint;row jsonb;eid uuid;colid uuid;score_value numeric;cellversion bigint;previous_score numeric;previous_version bigint;seen text[]:=ARRAY[]::text[];key text;next_order int;neighbor uuid;old_order int;ids uuid[];passing numeric;kinds text[]:=ARRAY['first_term','mid_year','second_term','final_exam'];i int;result jsonb;changes jsonb:='[]';
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 PERFORM 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' AND m.role IN('owner','admin','teacher') FOR SHARE OF m,p;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT version,passing_score INTO wv,passing FROM workspaces WHERE id=wid AND status='active' FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT * INTO receipt FROM grade_operation_receipts WHERE workspace_id=wid AND actor_id=actor AND operation_id=op;IF FOUND THEN IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN receipt.result;END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp() FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 IF act<>'grades.save' AND wv IS DISTINCT FROM (cmd->>'workspaceVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF op IS NULL OR act IS NULL OR act NOT IN('book.create','column.create','column.update','column.archive','column.restore','column.move','policy.update','grades.save') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF act='book.create' THEN
  yid:=(cmd->>'yearId')::uuid;cid:=(cmd->>'classId')::uuid;sid:=(cmd->>'subjectId')::uuid;
  PERFORM 1 FROM class_subjects cs JOIN subjects s ON s.workspace_id=cs.workspace_id AND s.id=cs.subject_id WHERE cs.workspace_id=wid AND cs.academic_year_id=yid AND cs.class_id=cid AND cs.subject_id=sid AND cs.archived_at IS NULL AND s.archived_at IS NULL;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_SUBJECT';END IF;
 ELSE
  IF act LIKE 'column.%' AND act<>'column.create' THEN SELECT to_jsonb(c) INTO entity FROM grade_columns c WHERE workspace_id=wid AND id=tid;bid:=(entity->>'book_id')::uuid;
  ELSIF act='policy.update' THEN bid:=tid;SELECT to_jsonb(b) INTO entity FROM grade_books b WHERE workspace_id=wid AND id=tid;END IF;
  IF cmd ? 'targetId' THEN IF entity IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;IF entity->>'version' IS DISTINCT FROM cmd->>'baseVersion' THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;END IF;
  SELECT * INTO book FROM grade_books WHERE workspace_id=wid AND id=bid;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;yid:=book.academic_year_id;cid:=book.class_id;
 END IF;
 PERFORM 1 FROM academic_years y JOIN classes c ON c.workspace_id=y.workspace_id AND c.academic_year_id=y.id WHERE y.workspace_id=wid AND y.id=yid AND y.status='open' AND c.id=cid AND c.archived_at IS NULL;IF NOT FOUND THEN RAISE EXCEPTION 'YEAR_CLOSED';END IF;
 IF act LIKE 'column.%' AND entity->>'archived_at' IS NOT NULL AND act<>'column.restore' THEN RAISE EXCEPTION 'ENTITY_ARCHIVED';END IF;
 IF act IN('column.create','column.restore') AND (SELECT count(*) FROM grade_columns WHERE workspace_id=wid AND book_id=bid AND archived_at IS NULL)>=40 THEN RAISE EXCEPTION 'COLUMN_LIMIT';END IF;
 CASE act
 WHEN 'book.create' THEN
  IF EXISTS(SELECT 1 FROM grade_books WHERE workspace_id=wid AND academic_year_id=yid AND class_id=cid AND subject_id=sid) THEN RAISE EXCEPTION 'DUPLICATE_BOOK';END IF;
  bid:=gen_random_uuid();ids:=ARRAY[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  INSERT INTO grade_books(id,workspace_id,academic_year_id,class_id,subject_id,policy) VALUES(bid,wid,yid,cid,sid,'{}');
  FOR i IN 1..4 LOOP INSERT INTO grade_columns(id,workspace_id,book_id,name,kind,max_score,sort_order) VALUES(ids[i],wid,bid,kinds[i],kinds[i],100,i-1);END LOOP;
  UPDATE grade_books SET policy=jsonb_build_object('annualIds',ids[1:3],'annualWeights',ARRAY[1,1,1],'examId',ids[4],'annualWeight',1,'examWeight',1,'missing','incomplete','rounding','half_up','decimals',2,'passingScore',passing,'passBasis','rounded') WHERE workspace_id=wid AND id=bid;
 WHEN 'column.create' THEN
  SELECT COALESCE(max(sort_order),-1)+1 INTO next_order FROM grade_columns WHERE workspace_id=wid AND book_id=bid;tid:=gen_random_uuid();INSERT INTO grade_columns(id,workspace_id,book_id,name,kind,max_score,sort_order) VALUES(tid,wid,bid,btrim(cmd->>'name'),cmd->>'kind',(cmd->>'maxScore')::numeric,next_order);
 WHEN 'column.update' THEN UPDATE grade_columns SET name=btrim(cmd->>'name'),kind=cmd->>'kind',max_score=(cmd->>'maxScore')::numeric,enabled=(cmd->>'enabled')::boolean WHERE workspace_id=wid AND id=tid;
 WHEN 'column.archive' THEN IF char_length(COALESCE(btrim(cmd->>'reason'),'')) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;UPDATE grade_columns SET archived_at=now() WHERE workspace_id=wid AND id=tid;
 WHEN 'column.restore' THEN IF entity->>'archived_at' IS NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;UPDATE grade_columns SET archived_at=NULL WHERE workspace_id=wid AND id=tid;
 WHEN 'column.move' THEN
  IF cmd->>'direction' IS NULL OR cmd->>'direction' NOT IN('up','down') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;old_order:=(entity->>'sort_order')::int;
  SELECT id,sort_order INTO neighbor,next_order FROM grade_columns WHERE workspace_id=wid AND book_id=bid AND archived_at IS NULL AND CASE WHEN cmd->>'direction'='up' THEN sort_order<old_order ELSE sort_order>old_order END ORDER BY CASE WHEN cmd->>'direction'='up' THEN -sort_order ELSE sort_order END,id LIMIT 1;
  IF neighbor IS NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;UPDATE grade_columns SET sort_order=CASE WHEN id=tid THEN next_order ELSE old_order END WHERE workspace_id=wid AND id IN(tid,neighbor);
 WHEN 'policy.update' THEN PERFORM private.validate_grading_policy(cmd->'policy',wid,bid);UPDATE grade_books SET policy=cmd->'policy' WHERE workspace_id=wid AND id=bid;
 ELSE
  IF jsonb_typeof(cmd->'cells') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;IF jsonb_array_length(cmd->'cells') NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  FOR row IN SELECT value FROM jsonb_array_elements(cmd->'cells') LOOP
   eid:=(row->>'enrollmentId')::uuid;colid:=(row->>'columnId')::uuid;score_value:=(row->>'score')::numeric;key:=eid::text||':'||colid::text;
   IF key=ANY(seen) THEN RAISE EXCEPTION 'DUPLICATE_CELL';END IF;seen:=array_append(seen,key);
   PERFORM 1 FROM grade_columns WHERE workspace_id=wid AND book_id=bid AND id=colid AND enabled AND archived_at IS NULL;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_CELL';END IF;
   SELECT version,score INTO previous_version,previous_score FROM grades WHERE workspace_id=wid AND enrollment_id=eid AND column_id=colid;
   IF COALESCE(previous_version,0) IS DISTINCT FROM (row->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
   INSERT INTO grades(workspace_id,academic_year_id,class_id,book_id,column_id,enrollment_id,score) VALUES(wid,yid,cid,bid,colid,eid,score_value) ON CONFLICT(enrollment_id,column_id) DO UPDATE SET score=excluded.score RETURNING version INTO cellversion;
   changes:=changes||jsonb_build_array(jsonb_build_object('enrollmentId',eid,'columnId',colid,'before',previous_score,'after',score_value,'beforeVersion',COALESCE(previous_version,0),'afterVersion',cellversion));
  END LOOP;
 END CASE;
 UPDATE workspaces SET version=version+1 WHERE id=wid RETURNING version INTO wv;result:=jsonb_build_object('workspaceVersion',wv,'bookId',bid,'targetId',tid,'saved',jsonb_array_length(changes));
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id,metadata) VALUES(wid,actor,act,op,jsonb_build_object('bookId',bid,'targetId',tid,'reason',cmd->>'reason','before',entity,'changes',changes));
 INSERT INTO grade_operation_receipts(workspace_id,actor_id,operation_id,payload_hash,result) VALUES(wid,actor,op,digest,result);RETURN result;
END $$;

CREATE OR REPLACE FUNCTION private.attendance_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid:=(cmd->>'workspaceId')::uuid;op uuid:=(cmd->>'operationId')::uuid;act text:=cmd->>'action';sid uuid:=COALESCE((cmd->>'targetId')::uuid,(cmd->>'sessionId')::uuid);yid uuid;cid uuid;secid uuid;subid uuid;day date;wv bigint;receipt attendance_operation_receipts%ROWTYPE;session attendance_sessions%ROWTYPE;row jsonb;eid uuid;mark text;note text;prior attendance_records%ROWTYPE;rv bigint;seen uuid[]:=ARRAY[]::uuid[];affected int:=0;result jsonb;changes jsonb:='[]';digest text:=encode(sha256(convert_to(cmd::text,'UTF8')),'hex');
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 PERFORM 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' AND m.role IN('owner','admin','teacher') FOR SHARE OF m,p;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT version INTO wv FROM workspaces WHERE id=wid AND status='active' FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT * INTO receipt FROM attendance_operation_receipts WHERE workspace_id=wid AND actor_id=actor AND operation_id=op;IF FOUND THEN IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN receipt.result;END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp() FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 IF act<>'attendance.save' AND wv IS DISTINCT FROM (cmd->>'workspaceVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF op IS NULL OR act IS NULL OR act NOT IN('session.create','session.archive','session.restore','session.includeNew','attendance.save') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF act='session.create' THEN
  yid:=(cmd->>'yearId')::uuid;cid:=(cmd->>'classId')::uuid;secid:=(cmd->>'sectionId')::uuid;subid:=(cmd->>'subjectId')::uuid;day:=(cmd->>'date')::date;
  IF day IS NULL OR day<'1900-01-01' OR day>'9999-12-31' OR jsonb_typeof(cmd->'defaultPresent') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF EXISTS(SELECT 1 FROM attendance_sessions WHERE workspace_id=wid AND academic_year_id=yid AND class_id=cid AND section_id=secid AND subject_id IS NOT DISTINCT FROM subid AND session_date=day) THEN RAISE EXCEPTION 'DUPLICATE_SESSION';END IF;
  sid:=gen_random_uuid();INSERT INTO attendance_sessions(id,workspace_id,academic_year_id,class_id,section_id,subject_id,session_date) VALUES(sid,wid,yid,cid,secid,subid,day);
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
REVOKE teacherpro_grades, teacherpro_attendance FROM CURRENT_USER;

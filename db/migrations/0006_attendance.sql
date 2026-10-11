CREATE ROLE teacherpro_attendance NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_attendance, teacherpro_guard TO CURRENT_USER;GRANT USAGE,CREATE ON SCHEMA private TO teacherpro_attendance;GRANT USAGE ON SCHEMA public TO teacherpro_attendance;
GRANT EXECUTE ON FUNCTION private.actor_id(),private.is_member(uuid) TO teacherpro_attendance;
ALTER TABLE sections ADD CONSTRAINT section_attendance_scope UNIQUE(workspace_id,academic_year_id,class_id,id);
ALTER TABLE student_enrollments ADD CONSTRAINT enrollment_attendance_scope UNIQUE(workspace_id,academic_year_id,class_id,section_id,id);
CREATE TABLE attendance_sessions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL,academic_year_id uuid NOT NULL,class_id uuid NOT NULL,section_id uuid NOT NULL,subject_id uuid,session_date date NOT NULL CHECK(session_date>='1900-01-01'),
 archived_at timestamptz,version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(workspace_id,academic_year_id,class_id,section_id) REFERENCES sections(workspace_id,academic_year_id,class_id,id),FOREIGN KEY(workspace_id,subject_id) REFERENCES subjects(workspace_id,id),
 UNIQUE(workspace_id,id),UNIQUE(workspace_id,academic_year_id,class_id,section_id,id),UNIQUE NULLS NOT DISTINCT(workspace_id,academic_year_id,class_id,section_id,subject_id,session_date)
);
CREATE TABLE attendance_records(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL,academic_year_id uuid NOT NULL,class_id uuid NOT NULL,section_id uuid NOT NULL,session_id uuid NOT NULL,enrollment_id uuid NOT NULL,
 status text CHECK(status IN('present','absent','late','excused')),notes text NOT NULL DEFAULT '' CHECK(char_length(notes)<=500),version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(workspace_id,academic_year_id,class_id,section_id,session_id) REFERENCES attendance_sessions(workspace_id,academic_year_id,class_id,section_id,id),
 FOREIGN KEY(workspace_id,academic_year_id,class_id,section_id,enrollment_id) REFERENCES student_enrollments(workspace_id,academic_year_id,class_id,section_id,id),UNIQUE(session_id,enrollment_id)
);
CREATE TABLE attendance_operation_receipts(workspace_id uuid NOT NULL REFERENCES workspaces(id),actor_id uuid NOT NULL REFERENCES profiles(id),operation_id uuid NOT NULL,payload_hash text NOT NULL,result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(workspace_id,actor_id,operation_id));
CREATE INDEX attendance_period ON attendance_sessions(workspace_id,academic_year_id,class_id,section_id,session_date);CREATE INDEX attendance_student ON attendance_records(workspace_id,enrollment_id,session_id);
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['attendance_sessions','attendance_records','attendance_operation_receipts'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY attendance_read ON public.%I FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id))',t);
 EXECUTE format('CREATE POLICY attendance_scope ON public.%I TO teacherpro_attendance USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id))',t);
 END LOOP;END $$;
DROP POLICY attendance_read ON attendance_operation_receipts;DROP POLICY attendance_scope ON attendance_operation_receipts;
CREATE POLICY receipt_self ON attendance_operation_receipts FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id) AND actor_id=private.actor_id());
CREATE POLICY attendance_scope ON attendance_operation_receipts TO teacherpro_attendance USING(private.is_member(workspace_id) AND actor_id=private.actor_id()) WITH CHECK(private.is_member(workspace_id) AND actor_id=private.actor_id());
GRANT SELECT ON attendance_sessions,attendance_records,attendance_operation_receipts TO teacherpro_app;
GRANT SELECT,INSERT,UPDATE ON attendance_sessions,attendance_records TO teacherpro_attendance;GRANT SELECT,INSERT ON attendance_operation_receipts TO teacherpro_attendance;GRANT INSERT ON audit_logs TO teacherpro_attendance;
GRANT SELECT ON profiles,workspace_members,workspaces,academic_years,classes,sections,subjects,class_subjects,students,student_enrollments,subscriptions TO teacherpro_attendance;
GRANT UPDATE(version) ON profiles,workspace_members,workspaces,subscriptions TO teacherpro_attendance;
CREATE POLICY attendance_profile ON profiles TO teacherpro_attendance USING(id=private.actor_id() AND status='active') WITH CHECK(id=private.actor_id() AND status='active');
CREATE POLICY attendance_member ON workspace_members TO teacherpro_attendance USING(profile_id=private.actor_id() AND status='active') WITH CHECK(profile_id=private.actor_id() AND status='active');
CREATE POLICY attendance_workspace ON workspaces TO teacherpro_attendance USING(private.is_member(id)) WITH CHECK(private.is_member(id));
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['academic_years','classes','sections','subjects','class_subjects','students','student_enrollments','subscriptions'] LOOP EXECUTE format('CREATE POLICY attendance_read ON public.%I TO teacherpro_attendance USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id))',t);END LOOP;END $$;
CREATE POLICY attendance_audit ON audit_logs FOR INSERT TO teacherpro_attendance WITH CHECK(actor_id=private.actor_id() AND private.is_member(workspace_id));
GRANT SELECT ON attendance_records TO teacherpro_students;
CREATE POLICY student_read ON attendance_records FOR SELECT TO teacherpro_students USING(private.is_member(workspace_id));
GRANT SELECT ON attendance_sessions TO teacherpro_academic;
CREATE POLICY academic_read ON attendance_sessions FOR SELECT TO teacherpro_academic USING(private.is_member(workspace_id));
CREATE FUNCTION private.attendance_year_dates_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$ BEGIN
 IF NEW.starts_on IS DISTINCT FROM OLD.starts_on OR NEW.ends_on IS DISTINCT FROM OLD.ends_on THEN
  IF EXISTS(SELECT 1 FROM attendance_sessions WHERE workspace_id=OLD.workspace_id AND academic_year_id=OLD.id AND (session_date<NEW.starts_on OR session_date>NEW.ends_on)) THEN RAISE EXCEPTION 'ATTENDANCE_YEAR_DATES';END IF;
 END IF;RETURN NEW;END $$;
REVOKE ALL ON FUNCTION private.attendance_year_dates_guard() FROM PUBLIC;
CREATE TRIGGER attendance_year_dates_guard BEFORE UPDATE ON academic_years FOR EACH ROW EXECUTE FUNCTION private.attendance_year_dates_guard();
CREATE FUNCTION private.enrollment_attendance_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$ BEGIN
 IF NEW.class_id<>OLD.class_id OR NEW.section_id<>OLD.section_id THEN
  IF EXISTS(SELECT 1 FROM attendance_records WHERE workspace_id=OLD.workspace_id AND enrollment_id=OLD.id) THEN RAISE EXCEPTION 'ATTENDANCE_DEPENDENCY';END IF;
 END IF;RETURN NEW;END $$;
REVOKE ALL ON FUNCTION private.enrollment_attendance_guard() FROM PUBLIC;
CREATE TRIGGER enrollment_attendance_guard BEFORE UPDATE ON student_enrollments FOR EACH ROW EXECUTE FUNCTION private.enrollment_attendance_guard();
CREATE FUNCTION private.attendance_row_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE session attendance_sessions%ROWTYPE;y academic_years%ROWTYPE;BEGIN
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
REVOKE ALL ON FUNCTION private.attendance_row_guard() FROM PUBLIC;
CREATE TRIGGER attendance_guard BEFORE INSERT OR UPDATE ON attendance_sessions FOR EACH ROW EXECUTE FUNCTION private.attendance_row_guard();
CREATE TRIGGER attendance_guard BEFORE INSERT OR UPDATE ON attendance_records FOR EACH ROW EXECUTE FUNCTION private.attendance_row_guard();
CREATE FUNCTION private.attendance_snapshot(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('roster',private.student_snapshot(wid),
 'sessions',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'yearId',academic_year_id,'classId',class_id,'sectionId',section_id,'subjectId',subject_id,'date',session_date,'archived',archived_at IS NOT NULL,'version',version) ORDER BY session_date DESC,id) FROM attendance_sessions WHERE workspace_id=wid),'[]'),
 'records',COALESCE((SELECT jsonb_agg(jsonb_build_object('sessionId',session_id,'enrollmentId',enrollment_id,'status',status,'notes',notes,'version',version) ORDER BY session_id,enrollment_id) FROM attendance_records WHERE workspace_id=wid),'[]')) WHERE private.is_member(wid)
$$;
REVOKE ALL ON FUNCTION private.attendance_snapshot(uuid) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.attendance_snapshot(uuid) TO teacherpro_app;
CREATE FUNCTION private.attendance_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid:=(cmd->>'workspaceId')::uuid;op uuid:=(cmd->>'operationId')::uuid;act text:=cmd->>'action';sid uuid:=COALESCE((cmd->>'targetId')::uuid,(cmd->>'sessionId')::uuid);yid uuid;cid uuid;secid uuid;subid uuid;day date;wv bigint;receipt attendance_operation_receipts%ROWTYPE;session attendance_sessions%ROWTYPE;row jsonb;eid uuid;mark text;note text;prior attendance_records%ROWTYPE;rv bigint;seen uuid[]:=ARRAY[]::uuid[];affected int:=0;result jsonb;changes jsonb:='[]';digest text:=encode(sha256(convert_to(cmd::text,'UTF8')),'hex');
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 PERFORM 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' AND m.role IN('owner','admin','teacher') FOR SHARE OF m,p;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT version INTO wv FROM workspaces WHERE id=wid AND status='active' FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT * INTO receipt FROM attendance_operation_receipts WHERE workspace_id=wid AND actor_id=actor AND operation_id=op;IF FOUND THEN IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN receipt.result;END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp() FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 IF wv IS DISTINCT FROM (cmd->>'workspaceVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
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
ALTER FUNCTION private.attendance_mutate(jsonb) OWNER TO teacherpro_attendance;REVOKE ALL ON FUNCTION private.attendance_mutate(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.attendance_mutate(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_attendance;REVOKE teacherpro_attendance, teacherpro_guard FROM CURRENT_USER;

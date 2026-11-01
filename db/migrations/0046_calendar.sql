-- Phase 2 of the 2026-11 plan: attendance gains «إجازة» (leave) beside «غياب بعذر» (excused); each school sets its
-- working days, number of periods and holidays; and the teacher keeps a weekly timetable (day × period → section and
-- subject). All of it is on every plan, including FREE. Calendar data is erased with the school.
-- Rollback: drop the calendar functions, the three tables and the role; restore attendance_mutate from 0032 and the
-- status check without 'leave' (after changing any 'leave' marks to 'excused').
CREATE ROLE teacherpro_calendar NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_calendar, teacherpro_attendance, teacherpro_guard TO CURRENT_USER;
GRANT USAGE, CREATE ON SCHEMA private TO teacherpro_calendar, teacherpro_attendance;
GRANT USAGE ON SCHEMA public TO teacherpro_calendar;
GRANT EXECUTE ON FUNCTION private.actor_id(), private.is_member(uuid) TO teacherpro_calendar;

-- ---------- attendance: «إجازة» ----------
ALTER TABLE attendance_records DROP CONSTRAINT attendance_records_status_check;
ALTER TABLE attendance_records ADD CONSTRAINT attendance_records_status_check CHECK(status IN('present','absent','late','excused','leave'));
-- attendance_mutate (copied from 0032), now accepting «leave».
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
   eid:=(row->>'enrollmentId')::uuid;mark:=row->>'status';note:=btrim(row->>'notes');IF eid IS NULL OR note IS NULL OR char_length(note)>500 OR (mark IS NOT NULL AND mark NOT IN('present','absent','late','excused','leave')) OR NOT (row ? 'status') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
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

-- ---------- the school calendar ----------
-- Working days use 0=Sunday … 6=Saturday (Iraqi default: Sunday to Thursday).
CREATE TABLE school_calendars(
 workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
 weekdays smallint[] NOT NULL DEFAULT '{0,1,2,3,4}' CHECK(cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ '{0,1,2,3,4,5,6}'::smallint[]),
 periods smallint NOT NULL DEFAULT 7 CHECK(periods BETWEEN 1 AND 12),
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE school_holidays(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 100),
 starts_on date NOT NULL,
 ends_on date NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(ends_on>=starts_on AND ends_on-starts_on<=180)
);
CREATE INDEX school_holidays_workspace ON school_holidays(workspace_id, starts_on);
CREATE TABLE timetable_slots(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 weekday smallint NOT NULL CHECK(weekday BETWEEN 0 AND 6),
 period smallint NOT NULL CHECK(period BETWEEN 1 AND 12),
 section_id uuid NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
 subject_id uuid REFERENCES subjects(id) ON DELETE SET NULL,
 starts_at time,
 ends_at time,
 note text NOT NULL DEFAULT '' CHECK(char_length(note)<=100),
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id, weekday, period),
 CHECK(starts_at IS NULL OR ends_at IS NULL OR ends_at>starts_at)
);
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['school_calendars','school_holidays','timetable_slots'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY calendar_scope ON public.%I TO teacherpro_calendar USING(true) WITH CHECK(true)',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO teacherpro_calendar',t);
END LOOP;END $$;
GRANT SELECT ON sections, classes, subjects, subscriptions, workspaces TO teacherpro_calendar;
GRANT INSERT ON audit_logs TO teacherpro_calendar;
CREATE POLICY calendar_read ON sections FOR SELECT TO teacherpro_calendar USING(true);
CREATE POLICY calendar_read ON classes FOR SELECT TO teacherpro_calendar USING(true);
CREATE POLICY calendar_read ON subjects FOR SELECT TO teacherpro_calendar USING(true);
CREATE POLICY calendar_read ON subscriptions FOR SELECT TO teacherpro_calendar USING(true);
CREATE POLICY calendar_read ON workspaces FOR SELECT TO teacherpro_calendar USING(true);
CREATE POLICY calendar_audit ON audit_logs FOR INSERT TO teacherpro_calendar WITH CHECK(true);

-- The school's calendar: working days, periods, holidays and the timetable (members only).
CREATE FUNCTION private.calendar_snapshot(wid uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE c school_calendars;BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.is_member(wid) THEN RETURN NULL;END IF;
 SELECT * INTO c FROM school_calendars WHERE workspace_id=wid;
 RETURN jsonb_build_object(
  'weekdays',to_jsonb(COALESCE(c.weekdays,'{0,1,2,3,4}'::smallint[])),
  'periods',COALESCE(c.periods,7),
  'version',COALESCE(c.version,0),
  'holidays',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',h.id,'name',h.name,'startsOn',h.starts_on,'endsOn',h.ends_on) ORDER BY h.starts_on),'[]') FROM school_holidays h WHERE h.workspace_id=wid),
  'slots',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'weekday',s.weekday,'period',s.period,'sectionId',s.section_id,'subjectId',s.subject_id,
     'startsAt',to_char(s.starts_at,'HH24:MI'),'endsAt',to_char(s.ends_at,'HH24:MI'),'note',s.note,'version',s.version) ORDER BY s.weekday,s.period),'[]')
   FROM timetable_slots s WHERE s.workspace_id=wid));
END $$;
-- cmd: {workspaceId, operationId, action, …}
--  days.save {weekdays[], periods, baseVersion}; holiday.create {name, startsOn, endsOn}; holiday.delete {id};
--  slot.save {weekday, period, sectionId, subjectId?, startsAt?, endsAt?, note?}; slot.delete {weekday, period}
CREATE FUNCTION private.calendar_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid;act text:=cmd->>'action';c school_calendars;days smallint[];per integer;rid uuid;
 sec uuid;subj uuid;t1 time;t2 time;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF jsonb_typeof(cmd)<>'object' OR cmd->>'workspaceId' IS NULL OR cmd->>'operationId' IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 BEGIN wid:=(cmd->>'workspaceId')::uuid;PERFORM (cmd->>'operationId')::uuid;EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 IF NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('calendar:'||wid::text,0));
 IF act='days.save' THEN
  IF cmd-ARRAY['action','workspaceId','operationId','weekdays','periods','baseVersion']<>'{}'::jsonb OR jsonb_typeof(cmd->'weekdays')<>'array' OR jsonb_typeof(cmd->'periods')<>'number' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  BEGIN
   SELECT array_agg(DISTINCT v::smallint ORDER BY v::smallint) INTO days FROM jsonb_array_elements_text(cmd->'weekdays') v;
   per:=(cmd->>'periods')::integer;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'INVALID_INPUT';END;
  SELECT * INTO c FROM school_calendars WHERE workspace_id=wid FOR UPDATE;
  IF COALESCE(c.version,0) IS DISTINCT FROM (cmd->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
  BEGIN
   INSERT INTO school_calendars(workspace_id,weekdays,periods) VALUES(wid,days,per)
   ON CONFLICT(workspace_id) DO UPDATE SET weekdays=excluded.weekdays,periods=excluded.periods,version=school_calendars.version+1,updated_at=now();
  EXCEPTION WHEN check_violation OR not_null_violation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 ELSIF act='holiday.create' THEN
  IF cmd-ARRAY['action','workspaceId','operationId','name','startsOn','endsOn']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF (SELECT count(*) FROM school_holidays WHERE workspace_id=wid)>=100 THEN RAISE EXCEPTION 'ENTITLEMENT_LIMIT';END IF;
  BEGIN
   INSERT INTO school_holidays(workspace_id,name,starts_on,ends_on) VALUES(wid,btrim(cmd->>'name'),(cmd->>'startsOn')::date,(cmd->>'endsOn')::date) RETURNING id INTO rid;
  EXCEPTION WHEN check_violation OR not_null_violation OR invalid_datetime_format OR datetime_field_overflow THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 ELSIF act='holiday.delete' THEN
  IF cmd-ARRAY['action','workspaceId','operationId','id']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  DELETE FROM school_holidays WHERE workspace_id=wid AND id=(cmd->>'id')::uuid RETURNING id INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 ELSIF act='slot.save' THEN
  IF cmd-ARRAY['action','workspaceId','operationId','weekday','period','sectionId','subjectId','startsAt','endsAt','note']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  BEGIN
   sec:=(cmd->>'sectionId')::uuid;subj:=NULLIF(cmd->>'subjectId','')::uuid;
   t1:=NULLIF(cmd->>'startsAt','')::time;t2:=NULLIF(cmd->>'endsAt','')::time;
  EXCEPTION WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow THEN RAISE EXCEPTION 'INVALID_INPUT';END;
  -- The section and subject must be this school's, and not archived.
  IF NOT EXISTS(SELECT 1 FROM sections x JOIN classes k ON k.id=x.class_id WHERE x.id=sec AND x.workspace_id=wid AND x.archived_at IS NULL AND k.archived_at IS NULL) THEN RAISE EXCEPTION 'INVALID_PLACEMENT';END IF;
  IF subj IS NOT NULL AND NOT EXISTS(SELECT 1 FROM subjects WHERE id=subj AND workspace_id=wid AND archived_at IS NULL) THEN RAISE EXCEPTION 'INVALID_SUBJECT';END IF;
  BEGIN
   INSERT INTO timetable_slots(workspace_id,weekday,period,section_id,subject_id,starts_at,ends_at,note)
   VALUES(wid,(cmd->>'weekday')::smallint,(cmd->>'period')::smallint,sec,subj,t1,t2,btrim(COALESCE(cmd->>'note','')))
   ON CONFLICT(workspace_id,weekday,period) DO UPDATE SET section_id=excluded.section_id,subject_id=excluded.subject_id,starts_at=excluded.starts_at,ends_at=excluded.ends_at,note=excluded.note,version=timetable_slots.version+1,updated_at=now()
   RETURNING id INTO rid;
  EXCEPTION WHEN check_violation OR not_null_violation OR invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 ELSIF act='slot.delete' THEN
  IF cmd-ARRAY['action','workspaceId','operationId','weekday','period']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  BEGIN
   DELETE FROM timetable_slots WHERE workspace_id=wid AND weekday=(cmd->>'weekday')::smallint AND period=(cmd->>'period')::smallint RETURNING id INTO rid;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'INVALID_INPUT';END;
  IF rid IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 ELSE RAISE EXCEPTION 'INVALID_INPUT';
 END IF;
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id) VALUES(wid,actor,'calendar.'||act,(cmd->>'operationId')::uuid);
 RETURN jsonb_build_object('id',rid);
END $$;
-- Erasing a school (private.erase_workspace: status «archived», school name «محذوفة») also removes its calendar.
CREATE FUNCTION private.calendar_erase() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
BEGIN
 DELETE FROM timetable_slots WHERE workspace_id=NEW.id;
 DELETE FROM school_holidays WHERE workspace_id=NEW.id;
 DELETE FROM school_calendars WHERE workspace_id=NEW.id;
 RETURN NULL;
END $$;
CREATE TRIGGER calendar_erase AFTER UPDATE OF status ON workspaces FOR EACH ROW WHEN (NEW.status='archived' AND NEW.school_name='محذوفة' AND OLD.status IS DISTINCT FROM 'archived') EXECUTE FUNCTION private.calendar_erase();

DO $$DECLARE f text;BEGIN FOREACH f IN ARRAY ARRAY['calendar_snapshot(uuid)','calendar_mutate(jsonb)','calendar_erase()'] LOOP
 EXECUTE format('ALTER FUNCTION private.%s OWNER TO teacherpro_calendar',f);
 EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC',f);
END LOOP;END $$;
GRANT EXECUTE ON FUNCTION private.calendar_snapshot(uuid), private.calendar_mutate(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_calendar, teacherpro_attendance;
REVOKE teacherpro_calendar, teacherpro_attendance, teacherpro_guard FROM CURRENT_USER;

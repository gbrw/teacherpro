CREATE ROLE teacherpro_grades NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_grades, teacherpro_guard TO CURRENT_USER;GRANT USAGE,CREATE ON SCHEMA private TO teacherpro_grades;GRANT USAGE ON SCHEMA public TO teacherpro_grades;
GRANT EXECUTE ON FUNCTION private.actor_id(),private.is_member(uuid) TO teacherpro_grades;
CREATE TABLE grade_books(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL,academic_year_id uuid NOT NULL,class_id uuid NOT NULL,subject_id uuid NOT NULL,
 policy jsonb NOT NULL,version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(workspace_id,academic_year_id,class_id) REFERENCES classes(workspace_id,academic_year_id,id),FOREIGN KEY(workspace_id,subject_id) REFERENCES subjects(workspace_id,id),
 UNIQUE(workspace_id,academic_year_id,class_id,subject_id),UNIQUE(workspace_id,id),UNIQUE(workspace_id,academic_year_id,class_id,id)
);
CREATE TABLE grade_columns(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL,book_id uuid NOT NULL,name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 100),
 kind text NOT NULL CHECK(kind IN('daily','homework','oral','activity','quiz','monthly','first_term','mid_year','second_term','final_exam','custom')),
 max_score numeric NOT NULL CHECK(max_score>0 AND max_score<=10000 AND max_score=round(max_score,2)),enabled boolean NOT NULL DEFAULT true,archived_at timestamptz,
 sort_order integer NOT NULL CHECK(sort_order>=0),version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(workspace_id,book_id) REFERENCES grade_books(workspace_id,id),UNIQUE(workspace_id,book_id,id),UNIQUE(workspace_id,book_id,name)
);
ALTER TABLE student_enrollments ADD CONSTRAINT enrollment_grade_scope UNIQUE(workspace_id,academic_year_id,class_id,id);
CREATE TABLE grades(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL,academic_year_id uuid NOT NULL,class_id uuid NOT NULL,book_id uuid NOT NULL,column_id uuid NOT NULL,enrollment_id uuid NOT NULL,
 score numeric CHECK(score IS NULL OR (score>=0 AND score<=10000 AND score=round(score,2))),version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(workspace_id,academic_year_id,class_id,book_id) REFERENCES grade_books(workspace_id,academic_year_id,class_id,id),
 FOREIGN KEY(workspace_id,book_id,column_id) REFERENCES grade_columns(workspace_id,book_id,id),
 FOREIGN KEY(workspace_id,academic_year_id,class_id,enrollment_id) REFERENCES student_enrollments(workspace_id,academic_year_id,class_id,id),UNIQUE(enrollment_id,column_id)
);
CREATE TABLE grade_operation_receipts(workspace_id uuid NOT NULL REFERENCES workspaces(id),actor_id uuid NOT NULL REFERENCES profiles(id),operation_id uuid NOT NULL,payload_hash text NOT NULL,result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(workspace_id,actor_id,operation_id));
CREATE INDEX grades_book ON grades(workspace_id,book_id,enrollment_id);CREATE INDEX grade_column_order ON grade_columns(workspace_id,book_id,sort_order,id);
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['grade_books','grade_columns','grades','grade_operation_receipts'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY member_read ON public.%I FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id))',t);
 EXECUTE format('CREATE POLICY grade_scope ON public.%I TO teacherpro_grades USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id))',t);
 END LOOP;END $$;
DROP POLICY member_read ON grade_operation_receipts;DROP POLICY grade_scope ON grade_operation_receipts;
CREATE POLICY receipt_self ON grade_operation_receipts FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id) AND actor_id=private.actor_id());
CREATE POLICY grade_scope ON grade_operation_receipts TO teacherpro_grades USING(private.is_member(workspace_id) AND actor_id=private.actor_id()) WITH CHECK(private.is_member(workspace_id) AND actor_id=private.actor_id());
GRANT SELECT ON grade_books,grade_columns,grades,grade_operation_receipts TO teacherpro_app;
GRANT SELECT,INSERT,UPDATE ON grade_books,grade_columns,grades TO teacherpro_grades;GRANT SELECT,INSERT ON grade_operation_receipts TO teacherpro_grades;GRANT INSERT ON audit_logs TO teacherpro_grades;
GRANT SELECT ON profiles,workspace_members,workspaces,academic_years,classes,sections,subjects,class_subjects,students,student_enrollments,subscriptions TO teacherpro_grades;
GRANT UPDATE(version) ON profiles,workspace_members,workspaces,subscriptions TO teacherpro_grades;
CREATE POLICY grade_profile ON profiles TO teacherpro_grades USING(id=private.actor_id() AND status='active') WITH CHECK(id=private.actor_id() AND status='active');
CREATE POLICY grade_member ON workspace_members TO teacherpro_grades USING(profile_id=private.actor_id() AND status='active') WITH CHECK(profile_id=private.actor_id() AND status='active');
CREATE POLICY grade_workspace ON workspaces TO teacherpro_grades USING(private.is_member(id)) WITH CHECK(private.is_member(id));
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['academic_years','classes','sections','subjects','class_subjects','students','student_enrollments','subscriptions'] LOOP EXECUTE format('CREATE POLICY grade_read ON public.%I TO teacherpro_grades USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id))',t);END LOOP;END $$;
CREATE POLICY grade_audit ON audit_logs FOR INSERT TO teacherpro_grades WITH CHECK(actor_id=private.actor_id() AND private.is_member(workspace_id));
GRANT SELECT ON grades TO teacherpro_students;
CREATE POLICY student_read ON grades FOR SELECT TO teacherpro_students USING(private.is_member(workspace_id));
CREATE FUNCTION private.enrollment_grade_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$ BEGIN
 IF NEW.class_id<>OLD.class_id THEN PERFORM 1 FROM grades WHERE workspace_id=OLD.workspace_id AND enrollment_id=OLD.id;
  IF FOUND THEN RAISE EXCEPTION 'GRADE_DEPENDENCY';END IF;
 END IF;RETURN NEW;END $$;
REVOKE ALL ON FUNCTION private.enrollment_grade_guard() FROM PUBLIC;
CREATE TRIGGER enrollment_grade_guard BEFORE UPDATE ON student_enrollments FOR EACH ROW EXECUTE FUNCTION private.enrollment_grade_guard();

CREATE FUNCTION private.validate_grading_policy(cfg jsonb,wid uuid,bid uuid) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE cid uuid;weight numeric;seen uuid[]:=ARRAY[]::uuid[];BEGIN
 IF jsonb_typeof(cfg)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(cfg))<>10 OR EXISTS(SELECT 1 FROM jsonb_object_keys(cfg) k WHERE k NOT IN('annualIds','annualWeights','examId','annualWeight','examWeight','missing','rounding','decimals','passingScore','passBasis')) THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;
 IF jsonb_typeof(cfg->'annualIds') IS DISTINCT FROM 'array' OR jsonb_typeof(cfg->'annualWeights') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;
 IF jsonb_array_length(cfg->'annualIds') NOT BETWEEN 1 AND 20 OR jsonb_array_length(cfg->'annualIds')<>jsonb_array_length(cfg->'annualWeights') THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;
 IF cfg->>'missing' IS NULL OR cfg->>'missing' NOT IN('incomplete','zero','ignore') OR cfg->>'rounding' IS NULL OR cfg->>'rounding' NOT IN('none','half_up') OR cfg->>'passBasis' IS NULL OR cfg->>'passBasis' NOT IN('raw','rounded') THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;
 FOREACH cid IN ARRAY ARRAY[(cfg->>'examId')::uuid] LOOP IF cid IS NULL THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;seen:=array_append(seen,cid);END LOOP;
 FOR cid IN SELECT value::uuid FROM jsonb_array_elements_text(cfg->'annualIds') LOOP IF cid IS NULL OR cid=ANY(seen) THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;seen:=array_append(seen,cid);END LOOP;
 FOREACH cid IN ARRAY seen LOOP PERFORM 1 FROM grade_columns WHERE workspace_id=wid AND book_id=bid AND id=cid AND enabled AND archived_at IS NULL;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;END LOOP;
 FOR weight IN SELECT value::numeric FROM jsonb_array_elements_text(cfg->'annualWeights') UNION ALL SELECT (cfg->>'annualWeight')::numeric UNION ALL SELECT (cfg->>'examWeight')::numeric LOOP IF weight IS NULL OR weight NOT BETWEEN 1 AND 100 OR weight<>trunc(weight) THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;END LOOP;
 weight:=(cfg->>'decimals')::numeric;IF weight IS NULL OR weight NOT BETWEEN 0 AND 2 OR weight<>trunc(weight) THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;
 weight:=(cfg->>'passingScore')::numeric;IF weight IS NULL OR weight NOT BETWEEN 0 AND 100 OR weight<>round(weight,2) THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;
END $$;
REVOKE ALL ON FUNCTION private.validate_grading_policy(jsonb,uuid,uuid) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.validate_grading_policy(jsonb,uuid,uuid) TO teacherpro_grades;
CREATE FUNCTION private.grade_row_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE bid uuid;yid uuid;cid uuid;book grade_books%ROWTYPE;column_row grade_columns%ROWTYPE;BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.workspace_id<>OLD.workspace_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE';END IF;
  IF TG_TABLE_NAME='grade_books' THEN IF NEW.academic_year_id<>OLD.academic_year_id OR NEW.class_id<>OLD.class_id OR NEW.subject_id<>OLD.subject_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE';END IF;
  ELSE IF NEW.book_id<>OLD.book_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE';END IF;END IF;
  IF TG_TABLE_NAME='grades' THEN IF NEW.column_id<>OLD.column_id OR NEW.enrollment_id<>OLD.enrollment_id OR NEW.academic_year_id<>OLD.academic_year_id OR NEW.class_id<>OLD.class_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE';END IF;END IF;
  NEW.version:=OLD.version+1;
 END IF;NEW.updated_at:=clock_timestamp();
 IF TG_TABLE_NAME='grade_books' THEN bid:=NEW.id;yid:=NEW.academic_year_id;cid:=NEW.class_id;
 ELSE bid:=NEW.book_id;SELECT * INTO book FROM grade_books WHERE workspace_id=NEW.workspace_id AND id=bid;yid:=book.academic_year_id;cid:=book.class_id;END IF;
 PERFORM 1 FROM academic_years y JOIN classes c ON c.workspace_id=y.workspace_id AND c.academic_year_id=y.id WHERE y.workspace_id=NEW.workspace_id AND y.id=yid AND y.status='open' AND c.id=cid AND c.archived_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'YEAR_CLOSED';END IF;
 IF TG_TABLE_NAME='grade_books' AND TG_OP='UPDATE' THEN PERFORM private.validate_grading_policy(NEW.policy,NEW.workspace_id,bid);END IF;
 IF TG_TABLE_NAME='grade_columns' AND TG_OP='UPDATE' THEN
  IF NEW.max_score<OLD.max_score AND EXISTS(SELECT 1 FROM grades WHERE workspace_id=NEW.workspace_id AND column_id=NEW.id AND score>NEW.max_score) THEN RAISE EXCEPTION 'MAX_BELOW_EXISTING';END IF;
  IF (NOT NEW.enabled OR NEW.archived_at IS NOT NULL) AND (book.policy->'annualIds' ? NEW.id::text OR book.policy->>'examId'=NEW.id::text) THEN RAISE EXCEPTION 'POLICY_COLUMN';END IF;
 END IF;
 IF TG_TABLE_NAME='grades' THEN
  SELECT * INTO column_row FROM grade_columns WHERE workspace_id=NEW.workspace_id AND book_id=bid AND id=NEW.column_id AND enabled AND archived_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_CELL';END IF;
  IF NEW.score IS NOT NULL AND (NEW.score<0 OR NEW.score>column_row.max_score OR NEW.score<>round(NEW.score,2)) THEN RAISE EXCEPTION 'SCORE_RANGE';END IF;
  PERFORM 1 FROM student_enrollments e JOIN students s ON s.workspace_id=e.workspace_id AND s.id=e.student_id WHERE e.workspace_id=NEW.workspace_id AND e.id=NEW.enrollment_id AND e.academic_year_id=yid AND e.class_id=cid AND e.status='active' AND s.archived_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_CELL';END IF;
 END IF;RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.grade_row_guard() FROM PUBLIC;
CREATE TRIGGER grade_guard BEFORE INSERT OR UPDATE ON grade_books FOR EACH ROW EXECUTE FUNCTION private.grade_row_guard();
CREATE TRIGGER grade_guard BEFORE INSERT OR UPDATE ON grade_columns FOR EACH ROW EXECUTE FUNCTION private.grade_row_guard();
CREATE TRIGGER grade_guard BEFORE INSERT OR UPDATE ON grades FOR EACH ROW EXECUTE FUNCTION private.grade_row_guard();

CREATE FUNCTION private.grade_snapshot(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('roster',private.student_snapshot(wid),
 'books',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'yearId',academic_year_id,'classId',class_id,'subjectId',subject_id,'policy',policy,'version',version) ORDER BY id) FROM grade_books WHERE workspace_id=wid),'[]'),
 'columns',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'bookId',book_id,'name',name,'kind',kind,'maxScore',max_score,'enabled',enabled,'archived',archived_at IS NOT NULL,'sortOrder',sort_order,'version',version) ORDER BY sort_order,id) FROM grade_columns WHERE workspace_id=wid),'[]'),
 'cells',COALESCE((SELECT jsonb_agg(jsonb_build_object('bookId',book_id,'columnId',column_id,'enrollmentId',enrollment_id,'score',score,'version',version) ORDER BY enrollment_id,column_id) FROM grades WHERE workspace_id=wid),'[]')) WHERE private.is_member(wid)
$$;
REVOKE ALL ON FUNCTION private.grade_snapshot(uuid) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.grade_snapshot(uuid) TO teacherpro_app;
CREATE FUNCTION private.grade_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid:=(cmd->>'workspaceId')::uuid;op uuid:=(cmd->>'operationId')::uuid;act text:=cmd->>'action';tid uuid:=(cmd->>'targetId')::uuid;bid uuid:=(cmd->>'bookId')::uuid;yid uuid;cid uuid;sid uuid;
 digest text:=encode(sha256(convert_to(cmd::text,'UTF8')),'hex');receipt grade_operation_receipts%ROWTYPE;entity jsonb;book grade_books%ROWTYPE;wv bigint;row jsonb;eid uuid;colid uuid;score_value numeric;cellversion bigint;previous_score numeric;previous_version bigint;seen text[]:=ARRAY[]::text[];key text;next_order int;neighbor uuid;old_order int;ids uuid[];passing numeric;kinds text[]:=ARRAY['first_term','mid_year','second_term','final_exam'];i int;result jsonb;changes jsonb:='[]';
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 PERFORM 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' AND m.role IN('owner','admin','teacher') FOR SHARE OF m,p;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT version,passing_score INTO wv,passing FROM workspaces WHERE id=wid AND status='active' FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT * INTO receipt FROM grade_operation_receipts WHERE workspace_id=wid AND actor_id=actor AND operation_id=op;IF FOUND THEN IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN receipt.result;END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp() FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 IF wv IS DISTINCT FROM (cmd->>'workspaceVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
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
ALTER FUNCTION private.grade_mutate(jsonb) OWNER TO teacherpro_grades;REVOKE ALL ON FUNCTION private.grade_mutate(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.grade_mutate(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_grades;REVOKE teacherpro_grades, teacherpro_guard FROM CURRENT_USER;
-- Autosave needs a different fixed quota from onboarding/configuration forms.
GRANT teacherpro_bootstrap TO CURRENT_USER;GRANT CREATE ON SCHEMA private TO teacherpro_bootstrap;
CREATE FUNCTION private.consume_grade_rate_limit(bucket text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private AS $$ DECLARE n int;BEGIN
 IF bucket !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'INVALID_BUCKET';END IF;
 INSERT INTO rate_limits(key,window_start,hits) VALUES(bucket,date_trunc('minute',clock_timestamp()),1) ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN rate_limits.window_start<date_trunc('minute',clock_timestamp()) THEN 1 ELSE rate_limits.hits+1 END,window_start=date_trunc('minute',clock_timestamp()) RETURNING hits INTO n;
 DELETE FROM rate_limits WHERE window_start<now()-interval '1 day';RETURN n<=120;END $$;
ALTER FUNCTION private.consume_grade_rate_limit(text) OWNER TO teacherpro_bootstrap;REVOKE ALL ON FUNCTION private.consume_grade_rate_limit(text) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.consume_grade_rate_limit(text) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_bootstrap;REVOKE teacherpro_bootstrap FROM CURRENT_USER;

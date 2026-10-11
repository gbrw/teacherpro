CREATE ROLE teacherpro_students NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_students, teacherpro_guard TO CURRENT_USER;
GRANT USAGE,CREATE ON SCHEMA private TO teacherpro_students;
GRANT USAGE ON SCHEMA public TO teacherpro_students;
GRANT EXECUTE ON FUNCTION private.actor_id(),private.is_member(uuid) TO teacherpro_students;
CREATE TABLE students(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL REFERENCES workspaces(id),
 code text NOT NULL CHECK(char_length(code) BETWEEN 1 AND 40 AND code ~ '^[A-Za-z0-9][A-Za-z0-9_-]*$'),
 name text NOT NULL CHECK(char_length(name) BETWEEN 2 AND 150),phone text NOT NULL DEFAULT '' CHECK(char_length(phone)<=30),notes text NOT NULL DEFAULT '' CHECK(char_length(notes)<=1000),
 archived_at timestamptz,version bigint NOT NULL DEFAULT 1 CHECK(version>0),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(workspace_id,id)
);
CREATE UNIQUE INDEX student_code_unique ON students(workspace_id,lower(code));
ALTER TABLE sections ADD CONSTRAINT section_scope_identity UNIQUE(workspace_id,academic_year_id,class_id,id);
CREATE TABLE student_enrollments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL,student_id uuid NOT NULL,academic_year_id uuid NOT NULL,class_id uuid NOT NULL,section_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'active' CHECK(status IN('active','withdrawn')),version bigint NOT NULL DEFAULT 1 CHECK(version>0),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(workspace_id,student_id) REFERENCES students(workspace_id,id),
 FOREIGN KEY(workspace_id,academic_year_id,class_id) REFERENCES classes(workspace_id,academic_year_id,id),
 FOREIGN KEY(workspace_id,academic_year_id,class_id,section_id) REFERENCES sections(workspace_id,academic_year_id,class_id,id),
 UNIQUE(workspace_id,student_id,academic_year_id),UNIQUE(workspace_id,id)
);
CREATE TABLE student_operation_receipts(workspace_id uuid NOT NULL REFERENCES workspaces(id),actor_id uuid NOT NULL REFERENCES profiles(id),operation_id uuid NOT NULL,payload_hash text NOT NULL,result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(workspace_id,actor_id,operation_id));
CREATE INDEX enrollment_class ON student_enrollments(workspace_id,academic_year_id,class_id,section_id);
CREATE INDEX student_search ON students(workspace_id,name,id);
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['students','student_enrollments','student_operation_receipts'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY member_read ON public.%I FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id))',t);
 EXECUTE format('CREATE POLICY student_scope ON public.%I TO teacherpro_students USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id))',t);
 END LOOP;END $$;
DROP POLICY member_read ON student_operation_receipts;
CREATE POLICY receipt_self ON student_operation_receipts FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id) AND actor_id=private.actor_id());
DROP POLICY student_scope ON student_operation_receipts;
CREATE POLICY student_scope ON student_operation_receipts TO teacherpro_students USING(private.is_member(workspace_id) AND actor_id=private.actor_id()) WITH CHECK(private.is_member(workspace_id) AND actor_id=private.actor_id());
GRANT SELECT ON students,student_enrollments,student_operation_receipts TO teacherpro_app;
GRANT SELECT,INSERT,UPDATE ON students,student_enrollments TO teacherpro_students;
GRANT SELECT,INSERT ON student_operation_receipts TO teacherpro_students;
GRANT INSERT ON audit_logs TO teacherpro_students;
GRANT SELECT ON profiles,workspace_members,workspaces,academic_years,classes,sections,subscriptions,subscription_plans,plan_features TO teacherpro_students;
GRANT UPDATE(version) ON profiles,workspace_members,workspaces,subscriptions TO teacherpro_students;
CREATE POLICY student_profile ON profiles TO teacherpro_students USING(id=private.actor_id() AND status='active') WITH CHECK(id=private.actor_id() AND status='active');
CREATE POLICY student_member ON workspace_members TO teacherpro_students USING(profile_id=private.actor_id() AND status='active') WITH CHECK(profile_id=private.actor_id() AND status='active');
CREATE POLICY student_workspace ON workspaces TO teacherpro_students USING(private.is_member(id)) WITH CHECK(private.is_member(id));
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['academic_years','classes','sections','subscriptions'] LOOP EXECUTE format('CREATE POLICY student_read ON public.%I TO teacherpro_students USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id))',t);END LOOP;END $$;
CREATE POLICY student_plan ON subscription_plans FOR SELECT TO teacherpro_students USING(EXISTS(SELECT 1 FROM subscriptions s WHERE s.plan_id=subscription_plans.id));
CREATE POLICY student_feature ON plan_features FOR SELECT TO teacherpro_students USING(EXISTS(SELECT 1 FROM subscriptions s WHERE s.plan_id=plan_features.plan_id));
CREATE POLICY student_audit ON audit_logs FOR INSERT TO teacherpro_students WITH CHECK(actor_id=private.actor_id() AND private.is_member(workspace_id));
-- Academic procedures can enforce dependency protection through the same RLS.
GRANT SELECT ON students,student_enrollments TO teacherpro_academic,teacherpro_bootstrap;
CREATE POLICY academic_read ON students FOR SELECT TO teacherpro_academic USING(private.is_member(workspace_id));
CREATE POLICY academic_read ON student_enrollments FOR SELECT TO teacherpro_academic USING(private.is_member(workspace_id));
CREATE POLICY bootstrap_test_read ON students FOR SELECT TO teacherpro_bootstrap USING(private.is_member(workspace_id));
CREATE POLICY bootstrap_test_read ON student_enrollments FOR SELECT TO teacherpro_bootstrap USING(private.is_member(workspace_id));
CREATE FUNCTION private.student_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.workspace_id<>OLD.workspace_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE';END IF;
  IF TG_TABLE_NAME='student_enrollments' THEN IF NEW.student_id<>OLD.student_id OR NEW.academic_year_id<>OLD.academic_year_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE';END IF;
  ELSE
   PERFORM 1 FROM student_enrollments e JOIN academic_years y ON y.id=e.academic_year_id AND y.workspace_id=e.workspace_id WHERE e.workspace_id=NEW.workspace_id AND e.student_id=NEW.id AND y.status<>'open';
   IF FOUND THEN RAISE EXCEPTION 'YEAR_CLOSED';END IF;
  END IF;NEW.version:=OLD.version+1;
 END IF;NEW.updated_at:=clock_timestamp();
 IF TG_TABLE_NAME='student_enrollments' THEN
  PERFORM 1 FROM academic_years y JOIN classes c ON c.workspace_id=y.workspace_id AND c.academic_year_id=y.id JOIN sections s ON s.workspace_id=c.workspace_id AND s.academic_year_id=y.id AND s.class_id=c.id JOIN students st ON st.workspace_id=y.workspace_id
   WHERE y.workspace_id=NEW.workspace_id AND y.id=NEW.academic_year_id AND y.status='open' AND c.id=NEW.class_id AND s.id=NEW.section_id AND c.archived_at IS NULL AND s.archived_at IS NULL AND st.id=NEW.student_id AND st.archived_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PLACEMENT';END IF;
 END IF;RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.student_guard() FROM PUBLIC;
CREATE TRIGGER student_guard BEFORE INSERT OR UPDATE ON students FOR EACH ROW EXECUTE FUNCTION private.student_guard();
CREATE TRIGGER enrollment_guard BEFORE INSERT OR UPDATE ON student_enrollments FOR EACH ROW EXECUTE FUNCTION private.student_guard();
CREATE FUNCTION private.academic_dependency_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$ BEGIN
 IF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN
  IF TG_TABLE_NAME='classes' THEN PERFORM 1 FROM student_enrollments e JOIN students s ON s.workspace_id=e.workspace_id AND s.id=e.student_id WHERE e.workspace_id=NEW.workspace_id AND e.class_id=NEW.id AND e.status='active' AND s.archived_at IS NULL;
  ELSE PERFORM 1 FROM student_enrollments e JOIN students s ON s.workspace_id=e.workspace_id AND s.id=e.student_id WHERE e.workspace_id=NEW.workspace_id AND e.section_id=NEW.id AND e.status='active' AND s.archived_at IS NULL;END IF;
  IF FOUND THEN RAISE EXCEPTION 'ENTITY_IN_USE';END IF;
 END IF;RETURN NEW;END $$;
REVOKE ALL ON FUNCTION private.academic_dependency_guard() FROM PUBLIC;
CREATE TRIGGER dependency_guard BEFORE UPDATE ON classes FOR EACH ROW EXECUTE FUNCTION private.academic_dependency_guard();
CREATE TRIGGER dependency_guard BEFORE UPDATE ON sections FOR EACH ROW EXECUTE FUNCTION private.academic_dependency_guard();
CREATE FUNCTION private.student_snapshot(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('academic',private.academic_snapshot(wid),
 'students',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'code',code,'name',name,'phone',phone,'notes',notes,'archived',archived_at IS NOT NULL,'version',version) ORDER BY name,id) FROM students WHERE workspace_id=wid),'[]'),
 'enrollments',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'studentId',student_id,'yearId',academic_year_id,'classId',class_id,'sectionId',section_id,'status',status,'version',version) ORDER BY created_at,id) FROM student_enrollments WHERE workspace_id=wid),'[]'),
 'maxStudents',(SELECT f.limit_value FROM plan_features f JOIN subscriptions s ON s.plan_id=f.plan_id WHERE s.workspace_id=wid AND f.feature_key='max_students')) WHERE private.is_member(wid)
$$;
REVOKE ALL ON FUNCTION private.student_snapshot(uuid) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.student_snapshot(uuid) TO teacherpro_app;
CREATE FUNCTION private.student_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid:=(cmd->>'workspaceId')::uuid;op uuid:=(cmd->>'operationId')::uuid;act text:=cmd->>'action';tid uuid:=(cmd->>'targetId')::uuid;sid uuid; yid uuid:=(cmd->>'yearId')::uuid;cid uuid:=(cmd->>'classId')::uuid;sec uuid:=(cmd->>'sectionId')::uuid;
 digest text:=encode(sha256(convert_to(cmd::text,'UTF8')),'hex');receipt student_operation_receipts%ROWTYPE;entity jsonb;wv bigint;limit_count int;live_count int;row jsonb;batch jsonb;seen text[]:=ARRAY[]::text[];added int:=0;skipped int:=0;result jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 PERFORM 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' AND m.role IN('owner','admin','teacher') FOR SHARE OF m,p;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT version INTO wv FROM workspaces WHERE id=wid AND status='active' FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT * INTO receipt FROM student_operation_receipts WHERE workspace_id=wid AND actor_id=actor AND operation_id=op;
 IF FOUND THEN IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN receipt.result;END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp() FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 IF wv IS DISTINCT FROM (cmd->>'workspaceVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF op IS NULL OR act IS NULL OR act NOT IN('student.create','student.update','student.archive','student.restore','enrollment.create','enrollment.update','students.import') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF act IN('student.archive','enrollment.update') AND char_length(COALESCE(btrim(cmd->>'reason'),'')) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF act IN('student.update','student.archive','student.restore') THEN SELECT to_jsonb(s) INTO entity FROM students s WHERE workspace_id=wid AND id=tid;
 ELSIF act='enrollment.update' THEN SELECT to_jsonb(e) INTO entity FROM student_enrollments e WHERE workspace_id=wid AND id=tid;yid:=(entity->>'academic_year_id')::uuid;END IF;
 IF act IN('student.update','student.archive','student.restore','enrollment.update') THEN
  IF entity IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
  IF entity->>'version' IS DISTINCT FROM cmd->>'baseVersion' THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 END IF;
 IF act IN('student.update','student.archive','student.restore') THEN
  IF act='student.restore' AND entity->>'archived_at' IS NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
  IF act<>'student.restore' AND entity->>'archived_at' IS NOT NULL THEN RAISE EXCEPTION 'ENTITY_ARCHIVED';END IF;
  PERFORM 1 FROM student_enrollments e JOIN academic_years y ON y.id=e.academic_year_id AND y.workspace_id=e.workspace_id WHERE e.workspace_id=wid AND e.student_id=tid AND y.status<>'open';IF FOUND THEN RAISE EXCEPTION 'YEAR_CLOSED';END IF;
 END IF;
 IF act LIKE 'enrollment.%' THEN
  sid:=CASE WHEN act='enrollment.create' THEN (cmd->>'studentId')::uuid ELSE (entity->>'student_id')::uuid END;
  PERFORM 1 FROM students WHERE workspace_id=wid AND id=sid AND archived_at IS NULL;IF NOT FOUND THEN RAISE EXCEPTION 'ENTITY_ARCHIVED';END IF;
 END IF;
 IF act IN('student.create','students.import','enrollment.create','enrollment.update') THEN
  PERFORM 1 FROM academic_years WHERE workspace_id=wid AND id=yid AND status='open';IF NOT FOUND THEN RAISE EXCEPTION 'YEAR_CLOSED';END IF;
  PERFORM 1 FROM classes c JOIN sections s ON s.workspace_id=c.workspace_id AND s.academic_year_id=c.academic_year_id AND s.class_id=c.id WHERE c.workspace_id=wid AND c.academic_year_id=yid AND c.id=cid AND s.id=sec AND c.archived_at IS NULL AND s.archived_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PLACEMENT';END IF;
 END IF;
 SELECT f.limit_value INTO limit_count FROM plan_features f JOIN subscriptions s ON s.plan_id=f.plan_id WHERE s.workspace_id=wid AND f.feature_key='max_students';SELECT count(*) INTO live_count FROM students WHERE workspace_id=wid AND archived_at IS NULL;
 IF act IN('student.create','students.import') THEN
  batch:=CASE WHEN act='student.create' THEN jsonb_build_array(cmd) ELSE cmd->'rows' END;
  IF jsonb_typeof(batch) IS DISTINCT FROM 'array' OR jsonb_array_length(batch) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF act='students.import' AND (cmd->>'policy' IS NULL OR cmd->>'policy' NOT IN('reject','skip')) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  FOR row IN SELECT value FROM jsonb_array_elements(batch) LOOP
   IF lower(btrim(row->>'code'))=ANY(seen) THEN RAISE EXCEPTION 'DUPLICATE_CODE';END IF;seen:=array_append(seen,lower(btrim(row->>'code')));
   PERFORM 1 FROM students WHERE workspace_id=wid AND lower(code)=lower(btrim(row->>'code'));
   IF FOUND THEN IF act='students.import' AND cmd->>'policy'='skip' THEN skipped:=skipped+1;CONTINUE;ELSE RAISE EXCEPTION 'DUPLICATE_CODE';END IF;END IF;
   IF limit_count IS NULL OR live_count+added>=limit_count THEN RAISE EXCEPTION 'ENTITLEMENT_LIMIT';END IF;
   INSERT INTO students(workspace_id,code,name,phone,notes) VALUES(wid,btrim(row->>'code'),btrim(row->>'name'),COALESCE(btrim(row->>'phone'),''),COALESCE(btrim(row->>'notes'),'')) RETURNING id INTO sid;
   INSERT INTO student_enrollments(workspace_id,student_id,academic_year_id,class_id,section_id) VALUES(wid,sid,yid,cid,sec);added:=added+1;
  END LOOP;
 ELSIF act='student.update' THEN
  IF EXISTS(SELECT 1 FROM students WHERE workspace_id=wid AND id<>tid AND lower(code)=lower(btrim(cmd->>'code'))) THEN RAISE EXCEPTION 'DUPLICATE_CODE';END IF;
  UPDATE students SET code=btrim(cmd->>'code'),name=btrim(cmd->>'name'),phone=cmd->>'phone',notes=cmd->>'notes' WHERE workspace_id=wid AND id=tid;
 ELSIF act='student.archive' THEN UPDATE students SET archived_at=now() WHERE workspace_id=wid AND id=tid;
 ELSIF act='student.restore' THEN
  IF limit_count IS NULL OR live_count>=limit_count THEN RAISE EXCEPTION 'ENTITLEMENT_LIMIT';END IF;UPDATE students SET archived_at=NULL WHERE workspace_id=wid AND id=tid;
 ELSIF act='enrollment.create' THEN
  IF EXISTS(SELECT 1 FROM student_enrollments WHERE workspace_id=wid AND student_id=sid AND academic_year_id=yid) THEN RAISE EXCEPTION 'DUPLICATE_ENROLLMENT';END IF;
  INSERT INTO student_enrollments(workspace_id,student_id,academic_year_id,class_id,section_id) VALUES(wid,sid,yid,cid,sec);
 ELSE UPDATE student_enrollments SET class_id=cid,section_id=sec,status=cmd->>'status' WHERE workspace_id=wid AND id=tid;
 END IF;
 UPDATE workspaces SET version=version+1 WHERE id=wid RETURNING version INTO wv;
 result:=jsonb_build_object('workspaceVersion',wv,'added',added,'skipped',skipped,'studentId',COALESCE(tid,sid));
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id,metadata) VALUES(wid,actor,act,op,jsonb_build_object('targetId',tid,'studentId',sid,'yearId',yid,'added',added,'skipped',skipped,'reason',cmd->>'reason'));
 INSERT INTO student_operation_receipts(workspace_id,actor_id,operation_id,payload_hash,result) VALUES(wid,actor,op,digest,result);RETURN result;
END $$;
ALTER FUNCTION private.student_mutate(jsonb) OWNER TO teacherpro_students;
REVOKE ALL ON FUNCTION private.student_mutate(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.student_mutate(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_students;REVOKE teacherpro_students, teacherpro_guard FROM CURRENT_USER;

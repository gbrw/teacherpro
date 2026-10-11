-- Permanent deletion of a student, section, class, subject or academic year with everything linked to it (enrolments,
-- grades, attendance, grade books, promotion history). Owner or admin only, active subscription, the exact name
-- retyped, and a preview of the counts first. A dedicated NOLOGIN role holds the DELETE rights; RLS still limits it to
-- the actor's own workspaces. The current year and a workspace's only year cannot be deleted.
CREATE ROLE teacherpro_deletion NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_deletion, teacherpro_guard TO CURRENT_USER;
GRANT USAGE,CREATE ON SCHEMA private TO teacherpro_deletion;GRANT USAGE ON SCHEMA public TO teacherpro_deletion;
GRANT EXECUTE ON FUNCTION private.actor_id(),private.is_member(uuid) TO teacherpro_deletion;
GRANT SELECT,DELETE ON students,student_enrollments,grades,grade_columns,grade_books,class_subjects,attendance_sessions,attendance_records,promotion_batches,promotion_records,sections,classes,subjects,academic_years TO teacherpro_deletion;
GRANT SELECT ON workspace_members,profiles,subscriptions TO teacherpro_deletion;
GRANT SELECT,UPDATE(version) ON workspaces TO teacherpro_deletion;
GRANT INSERT ON audit_logs TO teacherpro_deletion;
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['students','student_enrollments','grades','grade_columns','grade_books','class_subjects','attendance_sessions','attendance_records','promotion_batches','promotion_records','sections','classes','subjects','academic_years','workspace_members','subscriptions'] LOOP
 EXECUTE format('CREATE POLICY deletion_scope ON public.%I TO teacherpro_deletion USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id))',t);
END LOOP;END $$;
CREATE POLICY deletion_scope ON workspaces TO teacherpro_deletion USING(private.is_member(id)) WITH CHECK(private.is_member(id));
CREATE POLICY deletion_scope ON profiles FOR SELECT TO teacherpro_deletion USING(id=private.actor_id());
CREATE POLICY deletion_scope ON audit_logs FOR INSERT TO teacherpro_deletion WITH CHECK(private.is_member(workspace_id));

CREATE FUNCTION private.academic_delete(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid;k text:=cmd->>'kind';tid uuid;nm text;preview boolean;yid uuid;
 enr uuid[];bks uuid[];secs uuid[];clss uuid[];sess uuid[];bats uuid[];counts jsonb;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF jsonb_typeof(cmd) IS DISTINCT FROM 'object' OR cmd-ARRAY['workspaceId','kind','targetId','confirmName','preview']<>'{}'::jsonb
  OR k IS NULL OR k NOT IN('student','section','class','subject','year')
  OR COALESCE(cmd->>'workspaceId','') !~ '^[0-9a-fA-F-]{36}$' OR COALESCE(cmd->>'targetId','') !~ '^[0-9a-fA-F-]{36}$'
  OR jsonb_typeof(cmd->'preview') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 wid:=(cmd->>'workspaceId')::uuid;tid:=(cmd->>'targetId')::uuid;preview:=(cmd->>'preview')::boolean;
 PERFORM 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id JOIN workspaces w ON w.id=m.workspace_id
  WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND m.role IN('owner','admin') AND p.status='active' AND w.status='active';
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 PERFORM 1 FROM workspaces WHERE id=wid FOR UPDATE;
 -- The rows that go with the target.
 IF k='student' THEN
  SELECT name INTO nm FROM students WHERE workspace_id=wid AND id=tid;
  SELECT COALESCE(array_agg(id),'{}') INTO enr FROM student_enrollments WHERE workspace_id=wid AND student_id=tid;
  bks:='{}';secs:='{}';clss:='{}';sess:='{}';
 ELSIF k='section' THEN
  SELECT name,academic_year_id INTO nm,yid FROM sections WHERE workspace_id=wid AND id=tid;
  secs:=ARRAY[tid];clss:='{}';bks:='{}';
 ELSIF k='class' THEN
  SELECT name,academic_year_id INTO nm,yid FROM classes WHERE workspace_id=wid AND id=tid;
  clss:=ARRAY[tid];
  SELECT COALESCE(array_agg(id),'{}') INTO secs FROM sections WHERE workspace_id=wid AND class_id=tid;
  SELECT COALESCE(array_agg(id),'{}') INTO bks FROM grade_books WHERE workspace_id=wid AND class_id=tid;
 ELSIF k='subject' THEN
  SELECT name INTO nm FROM subjects WHERE workspace_id=wid AND id=tid;
  secs:='{}';clss:='{}';enr:='{}';
  SELECT COALESCE(array_agg(id),'{}') INTO bks FROM grade_books WHERE workspace_id=wid AND subject_id=tid;
 ELSE
  SELECT name INTO nm FROM academic_years WHERE workspace_id=wid AND id=tid;
  IF nm IS NOT NULL AND EXISTS(SELECT 1 FROM academic_years WHERE workspace_id=wid AND id=tid AND is_current) THEN RAISE EXCEPTION 'DELETE_CURRENT_YEAR';END IF;
  IF nm IS NOT NULL AND (SELECT count(*) FROM academic_years WHERE workspace_id=wid)<2 THEN RAISE EXCEPTION 'DELETE_ONLY_YEAR';END IF;
  SELECT COALESCE(array_agg(id),'{}') INTO clss FROM classes WHERE workspace_id=wid AND academic_year_id=tid;
  SELECT COALESCE(array_agg(id),'{}') INTO secs FROM sections WHERE workspace_id=wid AND academic_year_id=tid;
  SELECT COALESCE(array_agg(id),'{}') INTO bks FROM grade_books WHERE workspace_id=wid AND academic_year_id=tid;
 END IF;
 IF nm IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF k IN('section','class','year') THEN
  SELECT COALESCE(array_agg(id),'{}') INTO enr FROM student_enrollments WHERE workspace_id=wid AND (section_id=ANY(secs) OR class_id=ANY(clss) OR (k='year' AND academic_year_id=tid));
 END IF;
 SELECT COALESCE(array_agg(id),'{}') INTO sess FROM attendance_sessions WHERE workspace_id=wid
  AND (section_id=ANY(secs) OR class_id=ANY(clss) OR (k='year' AND academic_year_id=tid) OR (k='subject' AND subject_id=tid));
 SELECT COALESCE(array_agg(id),'{}') INTO bats FROM promotion_batches WHERE workspace_id=wid
  AND (source_section_id=ANY(secs) OR source_class_id=ANY(clss) OR reference_book_id=ANY(bks) OR (k='year' AND (source_year_id=tid OR target_year_id=tid)));
 counts:=jsonb_build_object(
  'students',CASE WHEN k='student' THEN 1 ELSE 0 END,
  'enrollments',cardinality(enr),
  'grades',(SELECT count(*) FROM grades WHERE workspace_id=wid AND (enrollment_id=ANY(enr) OR book_id=ANY(bks))),
  'attendance',(SELECT count(*) FROM attendance_records WHERE workspace_id=wid AND (enrollment_id=ANY(enr) OR session_id=ANY(sess))),
  'sessions',cardinality(sess),
  'books',cardinality(bks),
  'sections',cardinality(secs),
  'classes',cardinality(clss),
  'promotions',(SELECT count(*) FROM promotion_records WHERE workspace_id=wid AND (batch_id=ANY(bats) OR source_enrollment_id=ANY(enr) OR new_enrollment_id=ANY(enr) OR target_section_id=ANY(secs) OR (k='student' AND student_id=tid))));
 IF preview THEN RETURN jsonb_build_object('name',nm,'counts',counts);END IF;
 IF btrim(COALESCE(cmd->>'confirmName','')) IS DISTINCT FROM btrim(nm) THEN RAISE EXCEPTION 'CONFIRM_NAME';END IF;
 -- Children first, so no foreign key is left pointing at a deleted row.
 DELETE FROM promotion_records WHERE workspace_id=wid AND (batch_id=ANY(bats) OR source_enrollment_id=ANY(enr) OR new_enrollment_id=ANY(enr) OR target_section_id=ANY(secs) OR (k='student' AND student_id=tid));
 DELETE FROM promotion_batches WHERE workspace_id=wid AND id=ANY(bats);
 DELETE FROM attendance_records WHERE workspace_id=wid AND (enrollment_id=ANY(enr) OR session_id=ANY(sess));
 DELETE FROM attendance_sessions WHERE workspace_id=wid AND id=ANY(sess);
 DELETE FROM grades WHERE workspace_id=wid AND (enrollment_id=ANY(enr) OR book_id=ANY(bks));
 DELETE FROM grade_columns WHERE workspace_id=wid AND book_id=ANY(bks);
 DELETE FROM grade_books WHERE workspace_id=wid AND id=ANY(bks);
 DELETE FROM student_enrollments WHERE workspace_id=wid AND id=ANY(enr);
 IF k='student' THEN DELETE FROM students WHERE workspace_id=wid AND id=tid;END IF;
 IF k='subject' THEN DELETE FROM class_subjects WHERE workspace_id=wid AND subject_id=tid;DELETE FROM subjects WHERE workspace_id=wid AND id=tid;END IF;
 IF k IN('class','year') THEN DELETE FROM class_subjects WHERE workspace_id=wid AND class_id=ANY(clss);END IF;
 DELETE FROM sections WHERE workspace_id=wid AND id=ANY(secs);
 DELETE FROM classes WHERE workspace_id=wid AND id=ANY(clss);
 IF k='year' THEN DELETE FROM academic_years WHERE workspace_id=wid AND id=tid;END IF;
 UPDATE workspaces SET version=version+1 WHERE id=wid;
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id,metadata) VALUES(wid,actor,k||'.delete',gen_random_uuid(),jsonb_build_object('targetId',tid,'counts',counts));
 RETURN jsonb_build_object('deleted',true,'counts',counts);
END $$;
ALTER FUNCTION private.academic_delete(jsonb) OWNER TO teacherpro_deletion;
REVOKE ALL ON FUNCTION private.academic_delete(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.academic_delete(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_deletion;REVOKE teacherpro_deletion, teacherpro_guard FROM CURRENT_USER;

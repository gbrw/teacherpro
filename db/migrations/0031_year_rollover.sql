-- Starting a new school year with one button. In a single transaction: the current year is closed (kept read-only as
-- the archive), a new current year is created with the same classes, sections, class subjects and grade-book
-- structure (no scores), and every active student is enrolled according to the teacher's per-class decisions:
-- promoted to the chosen next class, kept in the same class, or leaving (graduated or moved to a class the teacher
-- does not teach). Owner or admin only, active subscription, idempotent by operation id.
CREATE ROLE teacherpro_rollover NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_rollover, teacherpro_guard TO CURRENT_USER;
GRANT USAGE,CREATE ON SCHEMA private TO teacherpro_rollover;GRANT USAGE ON SCHEMA public TO teacherpro_rollover;
GRANT EXECUTE ON FUNCTION private.actor_id(),private.is_member(uuid) TO teacherpro_rollover;
GRANT SELECT,INSERT ON classes,sections,class_subjects,grade_books,grade_columns,student_enrollments,promotion_operation_receipts TO teacherpro_rollover;
GRANT SELECT,INSERT,UPDATE(status,is_current,version,updated_at) ON academic_years TO teacherpro_rollover;
GRANT SELECT ON students,workspace_members,profiles,subscriptions,plan_features TO teacherpro_rollover;
GRANT SELECT,UPDATE(version) ON workspaces TO teacherpro_rollover;
GRANT INSERT ON audit_logs TO teacherpro_rollover;
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['classes','sections','class_subjects','grade_books','grade_columns','student_enrollments','promotion_operation_receipts','academic_years','students','workspace_members','subscriptions'] LOOP
 EXECUTE format('CREATE POLICY rollover_scope ON public.%I TO teacherpro_rollover USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id))',t);
END LOOP;END $$;
CREATE POLICY rollover_scope ON workspaces TO teacherpro_rollover USING(private.is_member(id)) WITH CHECK(private.is_member(id));
CREATE POLICY rollover_scope ON profiles FOR SELECT TO teacherpro_rollover USING(id=private.actor_id());
CREATE POLICY rollover_scope ON audit_logs FOR INSERT TO teacherpro_rollover WITH CHECK(private.is_member(workspace_id));
CREATE POLICY rollover_plan ON plan_features FOR SELECT TO teacherpro_rollover USING(EXISTS(SELECT 1 FROM subscriptions s WHERE s.plan_id=plan_features.plan_id));

-- cmd: {workspaceId, workspaceVersion, operationId, sourceYearId, name, startsOn, endsOn, confirmed: true,
--       students: [{enrollmentId, decision: promote|repeat|leave, targetClassId (a class of the closing year) | null}]}
-- Every active enrolment of the closing year must appear exactly once.
CREATE FUNCTION private.year_rollover(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid;op uuid;digest text;receipt record;src academic_years%ROWTYPE;nid uuid;
 cmap jsonb:='{}';smap jsonb:='{}';colmap jsonb;pol jsonb;max_years integer;c record;s record;b record;item jsonb;en record;newc uuid;news uuid;newb uuid;
 tc uuid;ts uuid;total integer;promoted integer:=0;repeated integer:=0;leaving integer:=0;outcome jsonb;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF jsonb_typeof(cmd) IS DISTINCT FROM 'object'
  OR cmd-ARRAY['workspaceId','workspaceVersion','operationId','sourceYearId','name','startsOn','endsOn','confirmed','students']<>'{}'::jsonb
  OR cmd->'confirmed' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(cmd->'students') IS DISTINCT FROM 'array'
  OR jsonb_array_length(cmd->'students')>20000
  OR COALESCE(cmd->>'workspaceId','') !~ '^[0-9a-fA-F-]{36}$' OR COALESCE(cmd->>'operationId','') !~ '^[0-9a-fA-F-]{36}$'
  OR COALESCE(cmd->>'sourceYearId','') !~ '^[0-9a-fA-F-]{36}$' OR jsonb_typeof(cmd->'workspaceVersion') IS DISTINCT FROM 'number'
  OR char_length(btrim(COALESCE(cmd->>'name',''))) NOT BETWEEN 2 AND 100
  OR COALESCE(cmd->>'startsOn','') !~ '^\d{4}-\d{2}-\d{2}$' OR COALESCE(cmd->>'endsOn','') !~ '^\d{4}-\d{2}-\d{2}$'
  OR (cmd->>'endsOn')::date<(cmd->>'startsOn')::date THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 wid:=(cmd->>'workspaceId')::uuid;op:=(cmd->>'operationId')::uuid;
 PERFORM 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id JOIN workspaces w ON w.id=m.workspace_id
  WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND m.role IN('owner','admin') AND p.status='active' AND w.status='active';
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 PERFORM 1 FROM workspaces WHERE id=wid FOR UPDATE;
 digest:=encode(sha256(convert_to(cmd::text,'UTF8')),'hex');
 SELECT payload_hash,result INTO receipt FROM promotion_operation_receipts WHERE workspace_id=wid AND actor_id=actor AND operation_id=op;
 IF FOUND THEN IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN receipt.result;END IF;
 IF (SELECT version FROM workspaces WHERE id=wid)<>(cmd->>'workspaceVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 SELECT * INTO src FROM academic_years WHERE workspace_id=wid AND id=(cmd->>'sourceYearId')::uuid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF NOT src.is_current OR src.status<>'open' THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
 IF EXISTS(SELECT 1 FROM academic_years WHERE workspace_id=wid AND name=btrim(cmd->>'name')) THEN RAISE EXCEPTION 'DUPLICATE_NAME';END IF;
 -- The plan limits how many years are kept; the new year counts.
 SELECT f.limit_value INTO max_years FROM plan_features f JOIN subscriptions su ON su.plan_id=f.plan_id WHERE su.workspace_id=wid AND f.feature_key='max_academic_years';
 IF max_years IS NULL OR (SELECT count(*) FROM academic_years WHERE workspace_id=wid)>=max_years THEN RAISE EXCEPTION 'ENTITLEMENT_LIMIT';END IF;
 -- The closing year becomes the read-only archive; the new year is current.
 UPDATE academic_years SET is_current=false,status='closed',version=version+1,updated_at=now() WHERE id=src.id;
 INSERT INTO academic_years(workspace_id,name,starts_on,ends_on,status,is_current) VALUES(wid,btrim(cmd->>'name'),(cmd->>'startsOn')::date,(cmd->>'endsOn')::date,'open',true) RETURNING id INTO nid;
 FOR c IN SELECT * FROM classes WHERE workspace_id=wid AND academic_year_id=src.id AND archived_at IS NULL ORDER BY sort_order,name LOOP
  INSERT INTO classes(workspace_id,academic_year_id,name,sort_order) VALUES(wid,nid,c.name,c.sort_order) RETURNING id INTO newc;
  cmap:=cmap||jsonb_build_object(c.id::text,newc);
  FOR s IN SELECT * FROM sections WHERE workspace_id=wid AND academic_year_id=src.id AND class_id=c.id AND archived_at IS NULL ORDER BY sort_order,name LOOP
   INSERT INTO sections(workspace_id,academic_year_id,class_id,name,sort_order) VALUES(wid,nid,newc,s.name,s.sort_order) RETURNING id INTO news;
   smap:=smap||jsonb_build_object(s.id::text,news);
  END LOOP;
  INSERT INTO class_subjects(workspace_id,academic_year_id,class_id,subject_id)
   SELECT wid,nid,newc,subject_id FROM class_subjects WHERE workspace_id=wid AND academic_year_id=src.id AND class_id=c.id AND archived_at IS NULL;
  FOR b IN SELECT * FROM grade_books WHERE workspace_id=wid AND academic_year_id=src.id AND class_id=c.id LOOP
   -- Columns get their new ids first, so the copied policy can point at the copies from the start.
   SELECT COALESCE(jsonb_object_agg(id::text,gen_random_uuid()),'{}') INTO colmap FROM grade_columns WHERE workspace_id=wid AND book_id=b.id AND kind<>'second_round';
   pol:=b.policy;
   IF pol ? 'annualIds' THEN
    pol:=jsonb_set(pol,'{annualIds}',COALESCE((SELECT jsonb_agg(colmap->a.id ORDER BY a.n) FROM jsonb_array_elements_text(b.policy->'annualIds') WITH ORDINALITY a(id,n)),'[]'));
   END IF;
   IF pol ? 'examId' THEN pol:=jsonb_set(pol,'{examId}',COALESCE(colmap->(b.policy->>'examId'),'null'));END IF;
   newb:=gen_random_uuid();
   INSERT INTO grade_books(id,workspace_id,academic_year_id,class_id,subject_id,policy) VALUES(newb,wid,nid,newc,b.subject_id,pol);
   INSERT INTO grade_columns(id,workspace_id,book_id,name,kind,max_score,enabled,archived_at,sort_order)
    SELECT (colmap->>id::text)::uuid,wid,newb,name,kind,max_score,enabled,archived_at,sort_order FROM grade_columns WHERE workspace_id=wid AND book_id=b.id AND kind<>'second_round';
  END LOOP;
 END LOOP;
 SELECT count(*) INTO total FROM student_enrollments e JOIN students st ON st.id=e.student_id
  WHERE e.workspace_id=wid AND e.academic_year_id=src.id AND e.status='active' AND st.archived_at IS NULL;
 IF jsonb_array_length(cmd->'students')<>total THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 FOR item IN SELECT * FROM jsonb_array_elements(cmd->'students') LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR item-ARRAY['enrollmentId','decision','targetClassId']<>'{}'::jsonb
   OR COALESCE(item->>'enrollmentId','') !~ '^[0-9a-fA-F-]{36}$' OR COALESCE(item->>'decision','') NOT IN('promote','repeat','leave') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  SELECT e.* INTO en FROM student_enrollments e JOIN students st ON st.id=e.student_id
   WHERE e.workspace_id=wid AND e.id=(item->>'enrollmentId')::uuid AND e.academic_year_id=src.id AND e.status='active' AND st.archived_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF item->>'decision'='leave' THEN leaving:=leaving+1;CONTINUE;END IF;
  IF item->>'decision'='repeat' THEN
   tc:=(cmap->>en.class_id::text)::uuid;ts:=(smap->>en.section_id::text)::uuid;repeated:=repeated+1;
  ELSE
   IF COALESCE(item->>'targetClassId','') !~ '^[0-9a-fA-F-]{36}$' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
   tc:=(cmap->>(item->>'targetClassId'))::uuid;ts:=NULL;promoted:=promoted+1;
   -- Same section letter in the next class when it exists.
   SELECT ns.id INTO ts FROM sections ns JOIN sections os ON os.id=en.section_id
    WHERE ns.workspace_id=wid AND ns.academic_year_id=nid AND ns.class_id=tc AND ns.name=os.name;
  END IF;
  IF tc IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF ts IS NULL THEN SELECT id INTO ts FROM sections WHERE workspace_id=wid AND academic_year_id=nid AND class_id=tc ORDER BY sort_order,name LIMIT 1;END IF;
  IF ts IS NULL THEN
   INSERT INTO sections(workspace_id,academic_year_id,class_id,name,sort_order) VALUES(wid,nid,tc,'أ',0) RETURNING id INTO ts;
  END IF;
  BEGIN
   INSERT INTO student_enrollments(workspace_id,student_id,academic_year_id,class_id,section_id) VALUES(wid,en.student_id,nid,tc,ts);
  EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 END LOOP;
 UPDATE workspaces SET version=version+1 WHERE id=wid;
 outcome:=jsonb_build_object('yearId',nid,'promoted',promoted,'repeated',repeated,'left',leaving);
 INSERT INTO promotion_operation_receipts(workspace_id,actor_id,operation_id,payload_hash,result) VALUES(wid,actor,op,digest,outcome);
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id,metadata) VALUES(wid,actor,'year.rollover',op,outcome||jsonb_build_object('closedYearId',src.id));
 RETURN outcome;
END $$;
ALTER FUNCTION private.year_rollover(jsonb) OWNER TO teacherpro_rollover;
REVOKE ALL ON FUNCTION private.year_rollover(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.year_rollover(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_rollover;
REVOKE teacherpro_rollover, teacherpro_guard FROM CURRENT_USER;

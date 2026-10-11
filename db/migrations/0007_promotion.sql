CREATE ROLE teacherpro_promotion NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_promotion, teacherpro_guard TO CURRENT_USER;GRANT USAGE,CREATE ON SCHEMA private TO teacherpro_promotion;GRANT USAGE ON SCHEMA public TO teacherpro_promotion;
GRANT EXECUTE ON FUNCTION private.actor_id(),private.is_member(uuid) TO teacherpro_promotion;
ALTER TABLE student_enrollments ADD CONSTRAINT promotion_enrollment_student UNIQUE(workspace_id,student_id,academic_year_id,id);
CREATE TABLE promotion_batches(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL,actor_id uuid NOT NULL REFERENCES profiles(id),source_year_id uuid NOT NULL,target_year_id uuid NOT NULL,source_class_id uuid NOT NULL,source_section_id uuid NOT NULL,reference_book_id uuid,
 source_hash text NOT NULL CHECK(source_hash ~ '^[a-f0-9]{64}$'),workspace_version bigint NOT NULL CHECK(workspace_version>0),status text NOT NULL DEFAULT 'preview' CHECK(status IN('preview','executed')),version bigint NOT NULL DEFAULT 1 CHECK(version>0),created_at timestamptz NOT NULL DEFAULT now(),executed_at timestamptz,
 FOREIGN KEY(workspace_id,source_year_id,source_class_id,source_section_id) REFERENCES sections(workspace_id,academic_year_id,class_id,id),FOREIGN KEY(workspace_id,target_year_id) REFERENCES academic_years(workspace_id,id),FOREIGN KEY(workspace_id,source_year_id,source_class_id,reference_book_id) REFERENCES grade_books(workspace_id,academic_year_id,class_id,id),CHECK(source_year_id<>target_year_id),CHECK((status='executed')=(executed_at IS NOT NULL)),UNIQUE(workspace_id,id),UNIQUE(workspace_id,source_year_id,target_year_id,id)
);
CREATE TABLE promotion_records(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid NOT NULL,batch_id uuid NOT NULL,source_year_id uuid NOT NULL,target_year_id uuid NOT NULL,student_id uuid NOT NULL,source_enrollment_id uuid NOT NULL,source_version bigint NOT NULL CHECK(source_version>0),student_version bigint NOT NULL CHECK(student_version>0),
 suggested text NOT NULL CHECK(suggested IN('promote','repeat','skip')),decision text NOT NULL CHECK(decision IN('promote','repeat','skip')),target_class_id uuid,target_section_id uuid,reason text NOT NULL CHECK(char_length(reason)<=500),annual_average numeric,final_grade numeric,passed boolean,new_enrollment_id uuid,
 FOREIGN KEY(workspace_id,source_year_id,target_year_id,batch_id) REFERENCES promotion_batches(workspace_id,source_year_id,target_year_id,id),FOREIGN KEY(workspace_id,student_id,source_year_id,source_enrollment_id) REFERENCES student_enrollments(workspace_id,student_id,academic_year_id,id),FOREIGN KEY(workspace_id,target_year_id,target_class_id,target_section_id) REFERENCES sections(workspace_id,academic_year_id,class_id,id),FOREIGN KEY(workspace_id,student_id,target_year_id,new_enrollment_id) REFERENCES student_enrollments(workspace_id,student_id,academic_year_id,id),
 CHECK((decision='skip' AND target_class_id IS NULL AND target_section_id IS NULL AND new_enrollment_id IS NULL) OR (decision<>'skip' AND target_class_id IS NOT NULL AND target_section_id IS NOT NULL)),CHECK(decision=suggested OR char_length(btrim(reason))>=5),UNIQUE(batch_id,source_enrollment_id),UNIQUE(batch_id,student_id),UNIQUE(new_enrollment_id)
);
CREATE TABLE promotion_operation_receipts(workspace_id uuid NOT NULL REFERENCES workspaces(id),actor_id uuid NOT NULL REFERENCES profiles(id),operation_id uuid NOT NULL,payload_hash text NOT NULL,result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(workspace_id,actor_id,operation_id));
CREATE INDEX promotion_history ON promotion_batches(workspace_id,created_at DESC);CREATE INDEX promotion_student ON promotion_records(workspace_id,student_id,batch_id);
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['promotion_batches','promotion_records','promotion_operation_receipts'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY member_read ON public.%I FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id))',t);
 EXECUTE format('CREATE POLICY promotion_scope ON public.%I TO teacherpro_promotion USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id))',t);
 END LOOP;END $$;
DROP POLICY member_read ON promotion_operation_receipts;DROP POLICY promotion_scope ON promotion_operation_receipts;
CREATE POLICY receipt_self ON promotion_operation_receipts FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id) AND actor_id=private.actor_id());
CREATE POLICY promotion_scope ON promotion_operation_receipts TO teacherpro_promotion USING(private.is_member(workspace_id) AND actor_id=private.actor_id()) WITH CHECK(private.is_member(workspace_id) AND actor_id=private.actor_id());
GRANT SELECT ON promotion_batches,promotion_records,promotion_operation_receipts TO teacherpro_app;
GRANT SELECT,INSERT,UPDATE ON promotion_batches,promotion_records TO teacherpro_promotion;GRANT SELECT,INSERT ON promotion_operation_receipts TO teacherpro_promotion;GRANT INSERT ON student_enrollments,audit_logs TO teacherpro_promotion;
GRANT SELECT ON profiles,workspace_members,workspaces,academic_years,classes,sections,subjects,class_subjects,students,student_enrollments,grade_books,grade_columns,grades,attendance_sessions,attendance_records,subscriptions,plan_features TO teacherpro_promotion;
GRANT UPDATE(version) ON profiles,workspace_members,workspaces,subscriptions TO teacherpro_promotion;
GRANT UPDATE(enabled) ON plan_features TO teacherpro_promotion;
CREATE POLICY promotion_profile ON profiles TO teacherpro_promotion USING(id=private.actor_id() AND status='active') WITH CHECK(id=private.actor_id() AND status='active');
CREATE POLICY promotion_member ON workspace_members TO teacherpro_promotion USING(profile_id=private.actor_id() AND status='active') WITH CHECK(profile_id=private.actor_id() AND status='active');
CREATE POLICY promotion_workspace ON workspaces TO teacherpro_promotion USING(private.is_member(id)) WITH CHECK(private.is_member(id));
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['academic_years','classes','sections','subjects','class_subjects','students','student_enrollments','grade_books','grade_columns','grades','attendance_sessions','attendance_records','subscriptions'] LOOP EXECUTE format('CREATE POLICY promotion_read ON public.%I TO teacherpro_promotion USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id))',t);END LOOP;END $$;
CREATE POLICY promotion_feature ON plan_features FOR SELECT TO teacherpro_promotion USING(EXISTS(SELECT 1 FROM subscriptions s WHERE s.plan_id=plan_features.plan_id));
CREATE POLICY promotion_feature_lock ON plan_features FOR UPDATE TO teacherpro_promotion USING(EXISTS(SELECT 1 FROM subscriptions s WHERE s.plan_id=plan_features.plan_id)) WITH CHECK(false);
CREATE POLICY promotion_enrollment ON student_enrollments FOR INSERT TO teacherpro_promotion WITH CHECK(private.is_member(workspace_id));
CREATE POLICY promotion_audit ON audit_logs FOR INSERT TO teacherpro_promotion WITH CHECK(actor_id=private.actor_id() AND private.is_member(workspace_id));
CREATE FUNCTION private.promotion_source_hash(wid uuid,source_year uuid,target_year uuid) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private SET timezone='UTC' AS $$
 SELECT encode(sha256(convert_to(jsonb_build_object(
 'years',(SELECT jsonb_agg(to_jsonb(y) ORDER BY id) FROM academic_years y WHERE workspace_id=wid AND id IN(source_year,target_year)),
 'classes',(SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM classes c WHERE workspace_id=wid AND academic_year_id IN(source_year,target_year)),
 'sections',(SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM sections s WHERE workspace_id=wid AND academic_year_id IN(source_year,target_year)),
 'students',(SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM students s WHERE workspace_id=wid AND EXISTS(SELECT 1 FROM student_enrollments e WHERE e.workspace_id=wid AND e.student_id=s.id AND e.academic_year_id=source_year)),
 'enrollments',(SELECT jsonb_agg(to_jsonb(e) ORDER BY id) FROM student_enrollments e WHERE workspace_id=wid AND academic_year_id IN(source_year,target_year)),
 'books',(SELECT jsonb_agg(to_jsonb(b) ORDER BY id) FROM grade_books b WHERE workspace_id=wid AND academic_year_id=source_year),
 'columns',(SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM grade_columns c WHERE workspace_id=wid AND EXISTS(SELECT 1 FROM grade_books b WHERE b.workspace_id=wid AND b.id=c.book_id AND b.academic_year_id=source_year)),
 'grades',(SELECT jsonb_agg(to_jsonb(g) ORDER BY id) FROM grades g WHERE workspace_id=wid AND academic_year_id=source_year),
 'sessions',(SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM attendance_sessions s WHERE workspace_id=wid AND academic_year_id=source_year),
 'attendance',(SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM attendance_records r WHERE workspace_id=wid AND academic_year_id=source_year)
 )::text,'UTF8')),'hex') WHERE private.is_member(wid)
$$;
REVOKE ALL ON FUNCTION private.promotion_source_hash(uuid,uuid,uuid) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.promotion_source_hash(uuid,uuid,uuid) TO teacherpro_app,teacherpro_promotion;
CREATE FUNCTION private.promotion_snapshot(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('grades',private.grade_snapshot(wid),'attendance',private.attendance_snapshot(wid),
 'enabled',COALESCE((SELECT f.enabled FROM plan_features f JOIN subscriptions s ON s.plan_id=f.plan_id WHERE s.workspace_id=wid AND f.feature_key='academic_rollover'),false),
 'batches',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'sourceYearId',source_year_id,'sourceClassId',source_class_id,'sourceSectionId',source_section_id,'targetYearId',target_year_id,'referenceBookId',reference_book_id,'status',status,'version',version,'workspaceVersion',workspace_version,'sourceHash',source_hash,'createdAt',created_at,'executedAt',executed_at) ORDER BY created_at DESC,id) FROM promotion_batches WHERE workspace_id=wid),'[]'),
 'records',COALESCE((SELECT jsonb_agg(jsonb_build_object('batchId',batch_id,'studentId',student_id,'sourceEnrollmentId',source_enrollment_id,'sourceVersion',source_version,'studentVersion',student_version,'suggested',suggested,'decision',decision,'targetClassId',target_class_id,'targetSectionId',target_section_id,'reason',reason,'annualAverage',annual_average,'finalGrade',final_grade,'passed',passed,'newEnrollmentId',new_enrollment_id) ORDER BY batch_id,student_id) FROM promotion_records WHERE workspace_id=wid),'[]')) WHERE private.is_member(wid)
$$;
REVOKE ALL ON FUNCTION private.promotion_snapshot(uuid) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.promotion_snapshot(uuid) TO teacherpro_app;
CREATE FUNCTION private.promotion_immutable_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$ BEGIN
 IF TG_TABLE_NAME='promotion_batches' THEN
  IF (to_jsonb(NEW)-ARRAY['status','version','executed_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','version','executed_at']) OR OLD.status<>'preview' OR NEW.status<>'executed' OR NEW.executed_at IS NULL THEN RAISE EXCEPTION 'BATCH_IMMUTABLE';END IF;NEW.version:=OLD.version+1;
 ELSE
  IF (to_jsonb(NEW)-'new_enrollment_id') IS DISTINCT FROM (to_jsonb(OLD)-'new_enrollment_id') OR OLD.new_enrollment_id IS NOT NULL OR NEW.new_enrollment_id IS NULL OR NEW.decision='skip' THEN RAISE EXCEPTION 'BATCH_IMMUTABLE';END IF;
 END IF;RETURN NEW;END $$;
REVOKE ALL ON FUNCTION private.promotion_immutable_guard() FROM PUBLIC;
CREATE TRIGGER promotion_immutable BEFORE UPDATE ON promotion_batches FOR EACH ROW EXECUTE FUNCTION private.promotion_immutable_guard();
CREATE TRIGGER promotion_immutable BEFORE UPDATE ON promotion_records FOR EACH ROW EXECUTE FUNCTION private.promotion_immutable_guard();
-- computed_rows is supplied only by server code after exact grading calculations; browser commands cannot include it.
CREATE FUNCTION private.promotion_mutate(cmd jsonb,computed_rows jsonb DEFAULT NULL,expected_hash text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid:=(cmd->>'workspaceId')::uuid;op uuid:=(cmd->>'operationId')::uuid;act text:=cmd->>'action';bid uuid:=(cmd->>'batchId')::uuid;wv bigint;receipt promotion_operation_receipts%ROWTYPE;batch promotion_batches%ROWTYPE;source_year academic_years%ROWTYPE;target_year academic_years%ROWTYPE;yid uuid;tyid uuid;cid uuid;secid uuid;bookid uuid;row jsonb;choice jsonb;eid uuid;student uuid;ev bigint;sv bigint;decision text;reason text;newid uuid;count_rows int:=0;included int:=0;seen uuid[]:=ARRAY[]::uuid[];hash text;rec promotion_records%ROWTYPE;result jsonb;digest text:=encode(sha256(convert_to(cmd::text,'UTF8')),'hex');
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 PERFORM 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' AND m.role IN('owner','admin') FOR SHARE OF m,p;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT version INTO wv FROM workspaces WHERE id=wid AND status='active' FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT * INTO receipt FROM promotion_operation_receipts WHERE workspace_id=wid AND actor_id=actor AND operation_id=op;IF FOUND THEN IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN receipt.result;END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp() FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 PERFORM 1 FROM plan_features f JOIN subscriptions s ON s.plan_id=f.plan_id WHERE s.workspace_id=wid AND f.feature_key='academic_rollover' AND f.enabled FOR SHARE OF f;IF NOT FOUND THEN RAISE EXCEPTION 'FEATURE_DISABLED';END IF;
 IF wv IS DISTINCT FROM (cmd->>'workspaceVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF op IS NULL OR act IS NULL OR act NOT IN('promotion.preview','promotion.execute') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF act='promotion.preview' THEN yid:=(cmd->>'sourceYearId')::uuid;tyid:=(cmd->>'targetYearId')::uuid;cid:=(cmd->>'sourceClassId')::uuid;secid:=(cmd->>'sourceSectionId')::uuid;bookid:=(cmd->>'referenceBookId')::uuid;
 ELSE
  SELECT * INTO batch FROM promotion_batches WHERE workspace_id=wid AND id=bid FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
  IF batch.status='executed' THEN RAISE EXCEPTION 'BATCH_ALREADY_EXECUTED';END IF;IF batch.version IS DISTINCT FROM (cmd->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
  IF cmd->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'CONFIRMATION_REQUIRED';END IF;
  IF wv<>batch.workspace_version THEN RAISE EXCEPTION 'PREVIEW_STALE';END IF;yid:=batch.source_year_id;tyid:=batch.target_year_id;cid:=batch.source_class_id;secid:=batch.source_section_id;bookid:=batch.reference_book_id;
 END IF;
 SELECT * INTO source_year FROM academic_years WHERE workspace_id=wid AND id=yid;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_YEARS';END IF;SELECT * INTO target_year FROM academic_years WHERE workspace_id=wid AND id=tyid;IF NOT FOUND OR tyid=yid OR target_year.starts_on<=source_year.ends_on THEN RAISE EXCEPTION 'INVALID_YEARS';END IF;IF target_year.status<>'open' THEN RAISE EXCEPTION 'YEAR_CLOSED';END IF;
 PERFORM 1 FROM sections WHERE workspace_id=wid AND academic_year_id=yid AND class_id=cid AND id=secid;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PLACEMENT';END IF;
 IF bookid IS NOT NULL THEN PERFORM 1 FROM grade_books WHERE workspace_id=wid AND academic_year_id=yid AND class_id=cid AND id=bookid;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_REFERENCE';END IF;END IF;
 hash:=private.promotion_source_hash(wid,yid,tyid);
 IF act='promotion.preview' THEN
  IF expected_hash IS DISTINCT FROM hash THEN RAISE EXCEPTION 'PREVIEW_STALE';END IF;
  IF jsonb_typeof(cmd->'choices') IS DISTINCT FROM 'array' OR jsonb_typeof(computed_rows) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  SELECT count(*) INTO count_rows FROM student_enrollments e JOIN students s ON s.workspace_id=e.workspace_id AND s.id=e.student_id WHERE e.workspace_id=wid AND e.academic_year_id=yid AND e.class_id=cid AND e.section_id=secid AND e.status='active' AND s.archived_at IS NULL;
  IF count_rows=0 THEN RAISE EXCEPTION 'EMPTY_ROSTER';END IF;IF count_rows>200 THEN RAISE EXCEPTION 'PROMOTION_LIMIT';END IF;IF count_rows<>jsonb_array_length(cmd->'choices') OR count_rows<>jsonb_array_length(computed_rows) THEN RAISE EXCEPTION 'ROSTER_CHANGED';END IF;
  bid:=gen_random_uuid();INSERT INTO promotion_batches(id,workspace_id,actor_id,source_year_id,target_year_id,source_class_id,source_section_id,reference_book_id,source_hash,workspace_version) VALUES(bid,wid,actor,yid,tyid,cid,secid,bookid,hash,wv+1);
  FOR choice IN SELECT value FROM jsonb_array_elements(cmd->'choices') LOOP
   eid:=(choice->>'sourceEnrollmentId')::uuid;IF eid IS NULL OR eid=ANY(seen) THEN RAISE EXCEPTION 'DUPLICATE_STUDENT';END IF;seen:=array_append(seen,eid);
   SELECT e.student_id,e.version,s.version INTO student,ev,sv FROM student_enrollments e JOIN students s ON s.workspace_id=e.workspace_id AND s.id=e.student_id WHERE e.workspace_id=wid AND e.id=eid AND e.academic_year_id=yid AND e.class_id=cid AND e.section_id=secid AND e.status='active' AND s.archived_at IS NULL;IF NOT FOUND THEN RAISE EXCEPTION 'ROSTER_CHANGED';END IF;
   SELECT value INTO row FROM jsonb_array_elements(computed_rows) WHERE value->>'sourceEnrollmentId'=eid::text;IF NOT FOUND OR (row->>'studentId')::uuid IS DISTINCT FROM student OR (row->>'sourceVersion')::bigint IS DISTINCT FROM ev OR (row->>'studentVersion')::bigint IS DISTINCT FROM sv THEN RAISE EXCEPTION 'PREVIEW_STALE';END IF;
   decision:=choice->>'decision';reason:=btrim(choice->>'reason');IF decision IS NULL OR decision NOT IN('promote','repeat','skip') OR reason IS NULL OR char_length(reason)>500 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
   IF decision IS DISTINCT FROM row->>'suggested' AND char_length(reason)<5 THEN RAISE EXCEPTION 'OVERRIDE_REASON';END IF;
   IF decision<>'skip' THEN
    IF EXISTS(SELECT 1 FROM student_enrollments WHERE workspace_id=wid AND student_id=student AND academic_year_id=tyid) THEN RAISE EXCEPTION 'DESTINATION_ENROLLMENT_EXISTS';END IF;
    PERFORM 1 FROM sections s JOIN classes c ON c.workspace_id=s.workspace_id AND c.academic_year_id=s.academic_year_id AND c.id=s.class_id WHERE s.workspace_id=wid AND s.academic_year_id=tyid AND s.class_id=(choice->>'targetClassId')::uuid AND s.id=(choice->>'targetSectionId')::uuid AND s.archived_at IS NULL AND c.archived_at IS NULL;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PLACEMENT';END IF;included:=included+1;
   ELSIF choice->>'targetClassId' IS NOT NULL OR choice->>'targetSectionId' IS NOT NULL THEN RAISE EXCEPTION 'INVALID_PLACEMENT';END IF;
   INSERT INTO promotion_records(workspace_id,batch_id,source_year_id,target_year_id,student_id,source_enrollment_id,source_version,student_version,suggested,decision,target_class_id,target_section_id,reason,annual_average,final_grade,passed) VALUES(wid,bid,yid,tyid,student,eid,ev,sv,row->>'suggested',decision,(choice->>'targetClassId')::uuid,(choice->>'targetSectionId')::uuid,reason,(row->>'annualAverage')::numeric,(row->>'finalGrade')::numeric,(row->>'passed')::boolean);
  END LOOP;IF included=0 THEN RAISE EXCEPTION 'NO_PROMOTIONS';END IF;
 ELSE
  IF batch.source_hash IS DISTINCT FROM hash THEN RAISE EXCEPTION 'PREVIEW_STALE';END IF;
  FOR rec IN SELECT * FROM promotion_records WHERE workspace_id=wid AND batch_id=bid ORDER BY student_id LOOP
   IF rec.decision<>'skip' THEN
    IF EXISTS(SELECT 1 FROM student_enrollments WHERE workspace_id=wid AND student_id=rec.student_id AND academic_year_id=tyid) THEN RAISE EXCEPTION 'DESTINATION_ENROLLMENT_EXISTS';END IF;
    newid:=gen_random_uuid();INSERT INTO student_enrollments(id,workspace_id,student_id,academic_year_id,class_id,section_id) VALUES(newid,wid,rec.student_id,tyid,rec.target_class_id,rec.target_section_id);
    UPDATE promotion_records SET new_enrollment_id=newid WHERE workspace_id=wid AND id=rec.id;included:=included+1;
   END IF;
  END LOOP;IF included=0 THEN RAISE EXCEPTION 'NO_PROMOTIONS';END IF;UPDATE promotion_batches SET status='executed',executed_at=clock_timestamp() WHERE workspace_id=wid AND id=bid;
 END IF;
 UPDATE workspaces SET version=version+1 WHERE id=wid RETURNING version INTO wv;result:=jsonb_build_object('batchId',bid,'workspaceVersion',wv,'count',included);
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id,metadata) VALUES(wid,actor,act,op,jsonb_build_object('batchId',bid,'sourceYearId',yid,'targetYearId',tyid,'count',included,'sourceHash',hash));
 INSERT INTO promotion_operation_receipts(workspace_id,actor_id,operation_id,payload_hash,result) VALUES(wid,actor,op,digest,result);RETURN result;
END $$;
ALTER FUNCTION private.promotion_mutate(jsonb,jsonb,text) OWNER TO teacherpro_promotion;REVOKE ALL ON FUNCTION private.promotion_mutate(jsonb,jsonb,text) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.promotion_mutate(jsonb,jsonb,text) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_promotion;REVOKE teacherpro_promotion, teacherpro_guard FROM CURRENT_USER;
-- Feature provisioning remains owner-only and explicit; missing flags deny rollover.
GRANT teacherpro_bootstrap TO CURRENT_USER;GRANT CREATE ON SCHEMA private TO teacherpro_bootstrap;
CREATE FUNCTION private.configure_rollover(plan_code text,allow_rollover boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$ DECLARE pid uuid;BEGIN
 IF allow_rollover IS NULL THEN RAISE EXCEPTION 'INVALID_CONFIGURATION';END IF;SELECT id INTO pid FROM subscription_plans WHERE code=plan_code;IF NOT FOUND THEN RAISE EXCEPTION 'PLAN_NOT_FOUND';END IF;
 INSERT INTO plan_features(plan_id,feature_key,enabled) VALUES(pid,'academic_rollover',allow_rollover) ON CONFLICT(plan_id,feature_key) DO UPDATE SET enabled=excluded.enabled;END $$;
ALTER FUNCTION private.configure_rollover(text,boolean) OWNER TO teacherpro_bootstrap;REVOKE ALL ON FUNCTION private.configure_rollover(text,boolean) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.configure_rollover(text,boolean) TO CURRENT_USER;
REVOKE CREATE ON SCHEMA private FROM teacherpro_bootstrap;REVOKE teacherpro_bootstrap FROM CURRENT_USER;

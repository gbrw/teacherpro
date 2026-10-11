-- Additive Phase 2 migration. No data deletion or changes to prior migrations.
CREATE ROLE teacherpro_academic NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_academic, teacherpro_guard TO CURRENT_USER;
GRANT USAGE,CREATE ON SCHEMA private TO teacherpro_academic;
GRANT USAGE ON SCHEMA public TO teacherpro_academic;
GRANT EXECUTE ON FUNCTION private.actor_id(),private.is_member(uuid) TO teacherpro_academic;
ALTER TABLE subjects ADD COLUMN archived_at timestamptz;
ALTER TABLE classes ADD COLUMN archived_at timestamptz;
ALTER TABLE sections ADD COLUMN archived_at timestamptz;
ALTER TABLE academic_years ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE subjects ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE classes ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE sections ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE class_subjects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, academic_year_id uuid NOT NULL,
 class_id uuid NOT NULL, subject_id uuid NOT NULL, archived_at timestamptz, version bigint NOT NULL DEFAULT 1 CHECK(version>0), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(workspace_id,academic_year_id,class_id) REFERENCES classes(workspace_id,academic_year_id,id),
 FOREIGN KEY(workspace_id,subject_id) REFERENCES subjects(workspace_id,id),
 UNIQUE(workspace_id,academic_year_id,class_id,subject_id)
);
CREATE TABLE academic_operation_receipts (
 workspace_id uuid NOT NULL REFERENCES workspaces(id), actor_id uuid NOT NULL REFERENCES profiles(id), operation_id uuid NOT NULL,
 payload_hash text NOT NULL, result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id,actor_id,operation_id)
);
ALTER TABLE class_subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_subjects FORCE ROW LEVEL SECURITY;
ALTER TABLE academic_operation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_operation_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY member_read ON class_subjects FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id));
CREATE POLICY self_receipt ON academic_operation_receipts FOR SELECT TO teacherpro_app USING(actor_id=private.actor_id() AND private.is_member(workspace_id));
GRANT SELECT ON class_subjects,academic_operation_receipts TO teacherpro_app;
CREATE INDEX classes_year_order ON classes(workspace_id,academic_year_id,sort_order,id);
CREATE INDEX sections_class_order ON sections(workspace_id,academic_year_id,class_id,sort_order,id);
CREATE INDEX assignments_subject ON class_subjects(workspace_id,subject_id);
GRANT SELECT ON profiles,workspaces,workspace_members,subscriptions,subscription_plans,plan_features TO teacherpro_academic;
GRANT UPDATE(version) ON profiles,workspaces,workspace_members,subscriptions TO teacherpro_academic;
GRANT SELECT,INSERT,UPDATE ON academic_years,subjects,classes,sections,class_subjects TO teacherpro_academic;
GRANT SELECT,INSERT ON academic_operation_receipts TO teacherpro_academic;
GRANT INSERT ON audit_logs TO teacherpro_academic;
CREATE POLICY academic_profile ON profiles TO teacherpro_academic USING(id=private.actor_id() AND status='active') WITH CHECK(id=private.actor_id() AND status='active');
CREATE POLICY academic_membership ON workspace_members TO teacherpro_academic USING(profile_id=private.actor_id() AND status='active') WITH CHECK(profile_id=private.actor_id() AND status='active');
CREATE POLICY academic_workspace ON workspaces TO teacherpro_academic USING(private.is_member(id)) WITH CHECK(private.is_member(id));
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['academic_years','subjects','classes','sections','class_subjects','subscriptions'] LOOP
  EXECUTE format('CREATE POLICY academic_scope ON public.%I TO teacherpro_academic USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id))',t);
 END LOOP;
END $$;
CREATE POLICY academic_plans ON subscription_plans FOR SELECT TO teacherpro_academic USING(EXISTS(SELECT 1 FROM subscriptions s WHERE s.plan_id=subscription_plans.id));
CREATE POLICY academic_features ON plan_features FOR SELECT TO teacherpro_academic USING(EXISTS(SELECT 1 FROM subscriptions s WHERE s.plan_id=plan_features.plan_id));
CREATE POLICY academic_receipt ON academic_operation_receipts TO teacherpro_academic USING(actor_id=private.actor_id() AND private.is_member(workspace_id)) WITH CHECK(actor_id=private.actor_id() AND private.is_member(workspace_id));
CREATE POLICY academic_audit ON audit_logs FOR INSERT TO teacherpro_academic WITH CHECK(actor_id=private.actor_id() AND private.is_member(workspace_id));

-- Trigger defense also covers writes by other future runtime procedures.
CREATE FUNCTION private.academic_row_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE ystatus text; parent_archived timestamptz; BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.workspace_id<>OLD.workspace_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE'; END IF;
  IF TG_TABLE_NAME IN ('classes','sections','class_subjects') THEN IF NEW.academic_year_id<>OLD.academic_year_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE'; END IF; END IF;
  IF TG_TABLE_NAME IN ('sections','class_subjects') THEN IF NEW.class_id<>OLD.class_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE'; END IF; END IF;
  IF TG_TABLE_NAME='class_subjects' THEN IF NEW.subject_id<>OLD.subject_id THEN RAISE EXCEPTION 'SCOPE_IMMUTABLE'; END IF; END IF;
  NEW.version:=OLD.version+1;
 END IF;
 NEW.updated_at:=clock_timestamp();
 IF TG_TABLE_NAME='academic_years' AND TG_OP='UPDATE' THEN
  IF OLD.status='archived' THEN RAISE EXCEPTION 'YEAR_CLOSED'; END IF;
  IF OLD.status<>'open' AND (NEW.name<>OLD.name OR NEW.starts_on<>OLD.starts_on OR NEW.ends_on<>OLD.ends_on) THEN RAISE EXCEPTION 'YEAR_CLOSED'; END IF;
  IF NEW.status<>OLD.status AND NOT ((OLD.status='open' AND NEW.status='closed') OR (OLD.status='closed' AND NEW.status IN('open','archived'))) THEN RAISE EXCEPTION 'INVALID_TRANSITION'; END IF;
  IF NEW.status='archived' AND NEW.is_current THEN RAISE EXCEPTION 'ARCHIVE_CURRENT_YEAR'; END IF;
 END IF;
 IF TG_TABLE_NAME IN ('classes','sections','class_subjects') THEN
  SELECT status INTO ystatus FROM public.academic_years WHERE workspace_id=NEW.workspace_id AND id=NEW.academic_year_id;
  IF ystatus IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF ystatus<>'open' THEN RAISE EXCEPTION 'YEAR_CLOSED'; END IF;
  IF TG_TABLE_NAME IN ('sections','class_subjects') THEN
   SELECT archived_at INTO parent_archived FROM public.classes WHERE workspace_id=NEW.workspace_id AND academic_year_id=NEW.academic_year_id AND id=NEW.class_id;
   IF parent_archived IS NOT NULL THEN RAISE EXCEPTION 'ENTITY_ARCHIVED'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['academic_years','subjects','classes','sections','class_subjects'] LOOP
  EXECUTE format('CREATE TRIGGER academic_row_guard BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.academic_row_guard()',t);
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.academic_row_guard() FROM PUBLIC;

CREATE FUNCTION private.academic_snapshot(wid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('workspace',jsonb_build_object('id',w.id,'name',w.name,'schoolName',w.school_name,'version',w.version,'role',m.role,
  'subscriptionStatus',CASE WHEN s.current_period_end<=now() AND s.status IN ('active','trialing') THEN 'expired' ELSE s.status END,
  'subscriptionEndsAt',s.current_period_end,'limits',jsonb_build_object(
   'maxClasses',(SELECT limit_value FROM public.plan_features WHERE plan_id=s.plan_id AND feature_key='max_classes'),
   'maxYears',(SELECT limit_value FROM public.plan_features WHERE plan_id=s.plan_id AND feature_key='max_academic_years'))),
 'years',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'startsOn',starts_on,'endsOn',ends_on,'status',status,'isCurrent',is_current,'version',version) ORDER BY starts_on DESC,id) FROM public.academic_years WHERE workspace_id=w.id),'[]'),
 'subjects',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'archived',archived_at IS NOT NULL,'version',version) ORDER BY name,id) FROM public.subjects WHERE workspace_id=w.id),'[]'),
 'classes',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'yearId',c.academic_year_id,'sortOrder',c.sort_order,'archived',c.archived_at IS NOT NULL,'version',c.version,
  'subjectIds',COALESCE((SELECT jsonb_agg(subject_id ORDER BY subject_id) FROM public.class_subjects WHERE workspace_id=w.id AND class_id=c.id AND archived_at IS NULL),'[]')) ORDER BY c.sort_order,c.id) FROM public.classes c WHERE c.workspace_id=w.id),'[]'),
 'sections',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'yearId',academic_year_id,'classId',class_id,'sortOrder',sort_order,'archived',archived_at IS NOT NULL,'version',version) ORDER BY sort_order,id) FROM public.sections WHERE workspace_id=w.id),'[]'))
 FROM public.workspaces w JOIN public.workspace_members m ON m.workspace_id=w.id AND m.profile_id=private.actor_id() AND m.status='active'
 JOIN public.subscriptions s ON s.workspace_id=w.id WHERE w.id=wid AND private.is_member(w.id)
$$;
REVOKE ALL ON FUNCTION private.academic_snapshot(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.academic_snapshot(uuid) TO teacherpro_app;

CREATE FUNCTION private.academic_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id(); wid uuid:=(cmd->>'workspaceId')::uuid; op uuid:=(cmd->>'operationId')::uuid;
 act text:=cmd->>'action'; kind text:=split_part(act,'.',1); tid uuid:=COALESCE((cmd->>'targetId')::uuid,gen_random_uuid());
 digest text:=encode(sha256(convert_to(cmd::text,'UTF8')),'hex'); wversion bigint; membership_role text; entity jsonb; receipt public.academic_operation_receipts%ROWTYPE;
 yid uuid; cid uuid; sid uuid; neighbor uuid; old_order integer; new_order integer; ystatus text; max_count integer; existing_count integer; target_version bigint; result jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
 SELECT m.role INTO membership_role FROM public.workspace_members m JOIN public.profiles p ON p.id=m.profile_id
 WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' FOR SHARE OF m,p;
 IF membership_role IS NULL OR membership_role NOT IN ('owner','admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 -- All academic operations lock the same workspace row: closes, quota checks,
 -- current-year switches and reorder operations cannot race each other.
 SELECT version INTO wversion FROM public.workspaces WHERE id=wid AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO receipt FROM public.academic_operation_receipts WHERE workspace_id=wid AND actor_id=actor AND operation_id=op;
 IF FOUND THEN IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT'; END IF; RETURN receipt.result; END IF;
 PERFORM 1 FROM public.subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY'; END IF;
 IF wversion<>(cmd->>'workspaceVersion')::bigint OR cmd->>'workspaceVersion' IS NULL THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 IF act NOT IN ('year.create','year.update','year.current','year.close','year.reopen','year.archive','subject.create','subject.update','subject.archive','subject.restore','class.create','class.update','class.archive','class.restore','class.move','class.subjects','section.create','section.update','section.archive','section.restore','section.move') OR act IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
 IF op IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
 IF act IN ('year.reopen','year.archive') AND char_length(COALESCE(btrim(cmd->>'reason'),'')) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
 IF cmd ? 'targetId' THEN
  CASE kind
   WHEN 'year' THEN SELECT to_jsonb(y) INTO entity FROM public.academic_years y WHERE workspace_id=wid AND id=tid;
   WHEN 'subject' THEN SELECT to_jsonb(s) INTO entity FROM public.subjects s WHERE workspace_id=wid AND id=tid;
   WHEN 'class' THEN SELECT to_jsonb(c) INTO entity FROM public.classes c WHERE workspace_id=wid AND id=tid;
   WHEN 'section' THEN SELECT to_jsonb(s) INTO entity FROM public.sections s WHERE workspace_id=wid AND id=tid;
  END CASE;
  IF entity IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF entity->>'version' IS DISTINCT FROM cmd->>'baseVersion' THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 ELSIF act NOT IN ('year.create','subject.create','class.create','section.create') THEN RAISE EXCEPTION 'INVALID_INPUT';
 END IF;
 IF kind IN ('class','section') THEN
  IF act='class.create' THEN yid:=(cmd->>'yearId')::uuid;
  ELSIF act='section.create' THEN cid:=(cmd->>'classId')::uuid;
  ELSIF kind='class' THEN yid:=(entity->>'academic_year_id')::uuid;
  ELSE cid:=(entity->>'class_id')::uuid; END IF;
  IF cid IS NOT NULL THEN
   SELECT academic_year_id INTO yid FROM public.classes WHERE workspace_id=wid AND id=cid AND archived_at IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'ENTITY_ARCHIVED'; END IF;
  END IF;
  SELECT status INTO ystatus FROM public.academic_years WHERE workspace_id=wid AND id=yid;
  IF ystatus IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF ystatus<>'open' THEN RAISE EXCEPTION 'YEAR_CLOSED'; END IF;
  IF entity->>'archived_at' IS NOT NULL AND act NOT IN ('class.restore','section.restore') THEN RAISE EXCEPTION 'ENTITY_ARCHIVED'; END IF;
 END IF;
 IF kind='subject' AND entity->>'archived_at' IS NOT NULL AND act<>'subject.restore' THEN RAISE EXCEPTION 'ENTITY_ARCHIVED'; END IF;
 IF act IN ('year.create','class.create','class.restore') THEN
  SELECT f.limit_value INTO max_count FROM public.plan_features f JOIN public.subscriptions s ON s.plan_id=f.plan_id
  WHERE s.workspace_id=wid AND f.feature_key=CASE WHEN act='year.create' THEN 'max_academic_years' ELSE 'max_classes' END;
  IF act='year.create' THEN SELECT count(*) INTO existing_count FROM public.academic_years WHERE workspace_id=wid;
  ELSE SELECT count(*) INTO existing_count FROM public.classes WHERE workspace_id=wid AND academic_year_id=yid AND archived_at IS NULL; END IF;
  IF max_count IS NULL OR existing_count>=max_count THEN RAISE EXCEPTION 'ENTITLEMENT_LIMIT'; END IF;
 END IF;
 CASE act
  WHEN 'year.create' THEN INSERT INTO public.academic_years(id,workspace_id,name,starts_on,ends_on,is_current) VALUES(tid,wid,btrim(cmd->>'name'),(cmd->>'startsOn')::date,(cmd->>'endsOn')::date,false);
  WHEN 'year.update' THEN
   IF entity->>'status'<>'open' THEN RAISE EXCEPTION 'YEAR_CLOSED'; END IF;
   UPDATE public.academic_years SET name=btrim(cmd->>'name'),starts_on=(cmd->>'startsOn')::date,ends_on=(cmd->>'endsOn')::date WHERE id=tid AND workspace_id=wid;
  WHEN 'year.current' THEN
   IF entity->>'status'='archived' THEN RAISE EXCEPTION 'INVALID_TRANSITION'; END IF;
   UPDATE public.academic_years SET is_current=false WHERE workspace_id=wid AND is_current AND id<>tid;
   UPDATE public.academic_years SET is_current=true WHERE workspace_id=wid AND id=tid;
  WHEN 'year.close' THEN
   IF entity->>'status'<>'open' THEN RAISE EXCEPTION 'INVALID_TRANSITION'; END IF;
   UPDATE public.academic_years SET status='closed' WHERE workspace_id=wid AND id=tid;
  WHEN 'year.reopen' THEN
   IF entity->>'status'<>'closed' THEN RAISE EXCEPTION 'INVALID_TRANSITION'; END IF;
   UPDATE public.academic_years SET status='open' WHERE workspace_id=wid AND id=tid;
  WHEN 'year.archive' THEN
   IF entity->>'status'<>'closed' OR (entity->>'is_current')::boolean THEN RAISE EXCEPTION 'ARCHIVE_CURRENT_YEAR'; END IF;
   UPDATE public.academic_years SET status='archived' WHERE workspace_id=wid AND id=tid;
  WHEN 'subject.create' THEN INSERT INTO public.subjects(id,workspace_id,name) VALUES(tid,wid,btrim(cmd->>'name'));
  WHEN 'subject.update' THEN UPDATE public.subjects SET name=btrim(cmd->>'name') WHERE workspace_id=wid AND id=tid;
  WHEN 'subject.archive' THEN
   PERFORM 1 FROM public.class_subjects cs JOIN public.classes c ON c.id=cs.class_id AND c.workspace_id=cs.workspace_id JOIN public.academic_years y ON y.id=cs.academic_year_id AND y.workspace_id=cs.workspace_id
   WHERE cs.workspace_id=wid AND cs.subject_id=tid AND cs.archived_at IS NULL AND c.archived_at IS NULL AND y.status='open';
   IF FOUND THEN RAISE EXCEPTION 'SUBJECT_IN_USE'; END IF;
   UPDATE public.subjects SET archived_at=now() WHERE workspace_id=wid AND id=tid;
  WHEN 'subject.restore' THEN
   IF entity->>'archived_at' IS NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION'; END IF;
   UPDATE public.subjects SET archived_at=NULL WHERE workspace_id=wid AND id=tid;
  WHEN 'class.create' THEN
   SELECT COALESCE(max(sort_order),-1)+1 INTO new_order FROM public.classes WHERE workspace_id=wid AND academic_year_id=yid;
   INSERT INTO public.classes(id,workspace_id,academic_year_id,name,sort_order) VALUES(tid,wid,yid,btrim(cmd->>'name'),new_order);
  WHEN 'class.update' THEN UPDATE public.classes SET name=btrim(cmd->>'name') WHERE workspace_id=wid AND id=tid;
  WHEN 'class.archive' THEN UPDATE public.classes SET archived_at=now() WHERE workspace_id=wid AND id=tid;
  WHEN 'class.restore' THEN
   IF entity->>'archived_at' IS NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION'; END IF;
   PERFORM 1 FROM public.class_subjects cs JOIN public.subjects s ON s.workspace_id=cs.workspace_id AND s.id=cs.subject_id
    WHERE cs.workspace_id=wid AND cs.class_id=tid AND cs.archived_at IS NULL AND s.archived_at IS NOT NULL;
   IF FOUND THEN RAISE EXCEPTION 'INVALID_SUBJECT'; END IF;
   UPDATE public.classes SET archived_at=NULL WHERE workspace_id=wid AND id=tid;
  WHEN 'section.create' THEN
   SELECT COALESCE(max(sort_order),-1)+1 INTO new_order FROM public.sections WHERE workspace_id=wid AND class_id=cid;
   INSERT INTO public.sections(id,workspace_id,academic_year_id,class_id,name,sort_order) VALUES(tid,wid,yid,cid,btrim(cmd->>'name'),new_order);
  WHEN 'section.update' THEN UPDATE public.sections SET name=btrim(cmd->>'name') WHERE workspace_id=wid AND id=tid;
  WHEN 'section.archive' THEN UPDATE public.sections SET archived_at=now() WHERE workspace_id=wid AND id=tid;
  WHEN 'section.restore' THEN
   IF entity->>'archived_at' IS NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION'; END IF;
   UPDATE public.sections SET archived_at=NULL WHERE workspace_id=wid AND id=tid;
  WHEN 'class.subjects' THEN
   IF jsonb_typeof(cmd->'subjectIds') IS DISTINCT FROM 'array' OR jsonb_array_length(cmd->'subjectIds')>100 THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
   FOR sid IN SELECT value::uuid FROM jsonb_array_elements_text(cmd->'subjectIds') LOOP
    PERFORM 1 FROM public.subjects WHERE workspace_id=wid AND id=sid AND archived_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_SUBJECT'; END IF;
   END LOOP;
   UPDATE public.class_subjects SET archived_at=now() WHERE workspace_id=wid AND class_id=tid AND archived_at IS NULL AND subject_id NOT IN(SELECT value::uuid FROM jsonb_array_elements_text(cmd->'subjectIds'));
   FOR sid IN SELECT value::uuid FROM jsonb_array_elements_text(cmd->'subjectIds') LOOP
    INSERT INTO public.class_subjects(workspace_id,academic_year_id,class_id,subject_id) VALUES(wid,yid,tid,sid)
    ON CONFLICT(workspace_id,academic_year_id,class_id,subject_id) DO UPDATE SET archived_at=NULL;
   END LOOP;
   UPDATE public.classes SET version=version+1 WHERE workspace_id=wid AND id=tid;
  ELSE -- Both reorder actions have already passed tenant/year/version checks.
   IF cmd->>'direction' NOT IN ('up','down') OR cmd->>'direction' IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
   old_order:=(entity->>'sort_order')::integer;
   IF act='class.move' THEN
    SELECT id,sort_order INTO neighbor,new_order FROM public.classes WHERE workspace_id=wid AND academic_year_id=yid AND archived_at IS NULL
     AND CASE WHEN cmd->>'direction'='up' THEN sort_order<old_order ELSE sort_order>old_order END
     ORDER BY CASE WHEN cmd->>'direction'='up' THEN -sort_order ELSE sort_order END,id LIMIT 1;
    IF neighbor IS NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION'; END IF;
    UPDATE public.classes SET sort_order=CASE WHEN id=tid THEN new_order ELSE old_order END WHERE workspace_id=wid AND id IN(tid,neighbor);
   ELSE
    SELECT id,sort_order INTO neighbor,new_order FROM public.sections WHERE workspace_id=wid AND class_id=cid AND archived_at IS NULL
     AND CASE WHEN cmd->>'direction'='up' THEN sort_order<old_order ELSE sort_order>old_order END
     ORDER BY CASE WHEN cmd->>'direction'='up' THEN -sort_order ELSE sort_order END,id LIMIT 1;
    IF neighbor IS NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION'; END IF;
    UPDATE public.sections SET sort_order=CASE WHEN id=tid THEN new_order ELSE old_order END WHERE workspace_id=wid AND id IN(tid,neighbor);
   END IF;
 END CASE;
 UPDATE public.workspaces SET version=version+1 WHERE id=wid RETURNING version INTO wversion;
 CASE kind
  WHEN 'year' THEN SELECT version INTO target_version FROM public.academic_years WHERE workspace_id=wid AND id=tid;
  WHEN 'subject' THEN SELECT version INTO target_version FROM public.subjects WHERE workspace_id=wid AND id=tid;
  WHEN 'class' THEN SELECT version INTO target_version FROM public.classes WHERE workspace_id=wid AND id=tid;
  WHEN 'section' THEN SELECT version INTO target_version FROM public.sections WHERE workspace_id=wid AND id=tid;
 END CASE;
 result:=jsonb_build_object('targetId',tid,'version',target_version,'workspaceVersion',wversion);
 INSERT INTO public.audit_logs(workspace_id,actor_id,action,operation_id,metadata) VALUES(wid,actor,'academic.'||act,op,jsonb_build_object('targetId',tid,'beforeVersion',entity->'version','afterVersion',target_version,'reason',cmd->>'reason'));
 INSERT INTO public.academic_operation_receipts(workspace_id,actor_id,operation_id,payload_hash,result) VALUES(wid,actor,op,digest,result);
 RETURN result;
END $$;
ALTER FUNCTION private.academic_mutate(jsonb) OWNER TO teacherpro_academic;
REVOKE ALL ON FUNCTION private.academic_mutate(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.academic_mutate(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_academic;
REVOKE teacherpro_academic, teacherpro_guard FROM CURRENT_USER;

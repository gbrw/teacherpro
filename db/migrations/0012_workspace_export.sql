-- Academic data export only. Never includes authentication, financial or internal receipts.
CREATE FUNCTION private.workspace_export(wid uuid, expected_version bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
DECLARE w workspaces%ROWTYPE;e jsonb;t text;n bigint;total bigint:=0;data jsonb:='{}';counts jsonb:='{}';records jsonb;
BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.is_member(wid) OR NOT EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=wid AND profile_id=private.actor_id() AND status='active' AND role='owner') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT * INTO w FROM workspaces WHERE id=wid;
 IF w.version<>expected_version THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 e:=private.entitlements(wid);
 IF e->>'status' NOT IN('active','trialing') OR (e->>'endsAt')::timestamptz<=now() THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 IF COALESCE((e->'features'->>'backup_export')::boolean,false)=false THEN RAISE EXCEPTION 'FEATURE_NOT_ENABLED';END IF;
 IF NOT private.flag_enabled('allow_report_export') THEN RAISE EXCEPTION 'FEATURE_DISABLED';END IF;
 FOREACH t IN ARRAY ARRAY['academic_years','subjects','classes','sections','class_subjects','students','student_enrollments','grade_books','grade_columns','grades','attendance_sessions','attendance_records','promotion_batches','promotion_records'] LOOP
  EXECUTE format('SELECT count(*) FROM public.%I WHERE workspace_id=$1',t) INTO n USING wid;
  total:=total+n;IF total>100000 THEN RAISE EXCEPTION 'EXPORT_LIMIT';END IF;
  EXECUTE format('SELECT COALESCE(jsonb_agg(to_jsonb(r)),''[]''::jsonb) FROM public.%I r WHERE workspace_id=$1',t) INTO records USING wid;
  data:=data||jsonb_build_object(t,records);counts:=counts||jsonb_build_object(t,n);
  IF octet_length(data::text)>26214400 THEN RAISE EXCEPTION 'EXPORT_LIMIT';END IF;
 END LOOP;
 RETURN jsonb_build_object('format','teacherpro-academic-export','schemaVersion',1,'createdAt',now(),'workspaceId',wid,'workspaceVersion',w.version,'workspace',jsonb_build_object('id',w.id,'name',w.name,'school_name',w.school_name,'passing_score',w.passing_score),'demo',false,'recordCounts',counts,'data',data);
END $$;
REVOKE ALL ON FUNCTION private.workspace_export(uuid,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.workspace_export(uuid,bigint) TO teacherpro_app;
-- Existing plan settings remain explicit: administrators can now enable backup_export.

-- One free trial per email. Deleting the account and signing up again with the same email used to start a new
-- three-month trial. Every email that started a trial is now kept as a one-way hash (not the email itself, so a deleted
-- account stays forgotten); onboarding with a known hash creates the school with an expired subscription instead.
GRANT teacherpro_bootstrap, teacherpro_erasure TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_bootstrap, teacherpro_erasure;
CREATE TABLE trial_history(
 email_hash text PRIMARY KEY CHECK(email_hash ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE trial_history ENABLE ROW LEVEL SECURITY;ALTER TABLE trial_history FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON trial_history TO teacherpro_bootstrap, teacherpro_erasure;
CREATE POLICY trial_scope ON trial_history TO teacherpro_bootstrap USING(true) WITH CHECK(true);
CREATE POLICY erasure_scope ON trial_history TO teacherpro_erasure USING(true) WITH CHECK(true);
-- Everyone who already has an account has had their trial.
INSERT INTO trial_history(email_hash) SELECT DISTINCT encode(sha256(convert_to(email,'UTF8')),'hex') FROM profiles WHERE email IS NOT NULL ON CONFLICT DO NOTHING;

-- input.signInEmail is added by the server from the verified session (never taken from the browser).
CREATE OR REPLACE FUNCTION private.onboard(input jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id(); wid uuid; yid uuid; cid uuid; pid uuid; days integer; max_classes integer; receipt public.onboarding_receipts%ROWTYPE; mail text:=lower(btrim(COALESCE(input->>'signInEmail',''))); used boolean:=false;
 digest text:=encode(sha256(convert_to(input::text,'UTF8')),'hex'); item jsonb; sub text; sec text; position integer:=0; section_position integer; sid uuid;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,0));
 SELECT * INTO receipt FROM public.onboarding_receipts WHERE actor_id=actor;
 IF FOUND THEN
   IF EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND status<>'active') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.workspace_members m JOIN public.workspaces w ON w.id=m.workspace_id WHERE m.workspace_id=receipt.workspace_id AND m.profile_id=actor AND m.status='active' AND w.status='active') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
   IF receipt.payload_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT'; END IF;
   RETURN receipt.workspace_id;
 END IF;
 IF EXISTS(SELECT 1 FROM public.profiles WHERE id=actor) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF jsonb_array_length(input->'subjects') NOT BETWEEN 1 AND 60 OR jsonb_array_length(input->'classes') NOT BETWEEN 1 AND 30 THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
 PERFORM (input->>'operationId')::uuid;
 SELECT id,trial_days INTO pid,days FROM public.subscription_plans WHERE code='trial' AND active;
 IF pid IS NULL THEN RAISE EXCEPTION 'TRIAL_NOT_CONFIGURED'; END IF;
 SELECT limit_value INTO max_classes FROM public.plan_features WHERE plan_id=pid AND feature_key='max_classes';
 IF max_classes IS NULL THEN RAISE EXCEPTION 'TRIAL_NOT_CONFIGURED'; END IF;
 IF jsonb_array_length(input->'classes')>max_classes THEN RAISE EXCEPTION 'ENTITLEMENT_LIMIT'; END IF;
 INSERT INTO public.profiles(id,full_name) VALUES(actor,input->>'fullName');
 INSERT INTO public.workspaces(name,school_name,created_by,passing_score) VALUES(input->>'workspaceName',input->>'schoolName',actor,(input->>'passingScore')::numeric) RETURNING id INTO wid;
 INSERT INTO public.workspace_members(workspace_id,profile_id,role) VALUES(wid,actor,'owner');
 INSERT INTO public.academic_years(workspace_id,name,starts_on,ends_on) VALUES(wid,input->>'yearName',(input->>'startsOn')::date,(input->>'endsOn')::date) RETURNING id INTO yid;
 FOR sub IN SELECT jsonb_array_elements_text(input->'subjects') LOOP INSERT INTO public.subjects(workspace_id,name) VALUES(wid,sub); END LOOP;
 FOR item IN SELECT jsonb_array_elements(input->'classes') LOOP
   IF jsonb_array_length(item->'sections') NOT BETWEEN 1 AND 15 THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
   IF item ? 'subjects' AND (jsonb_typeof(item->'subjects')<>'array' OR jsonb_array_length(item->'subjects')>30) THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
   INSERT INTO public.classes(workspace_id,academic_year_id,name,sort_order) VALUES(wid,yid,item->>'name',position) RETURNING id INTO cid;
   position:=position+1;section_position:=0;
   FOR sec IN SELECT jsonb_array_elements_text(item->'sections') LOOP
     INSERT INTO public.sections(workspace_id,academic_year_id,class_id,name,sort_order) VALUES(wid,yid,cid,sec,section_position);section_position:=section_position+1;
   END LOOP;
   -- A class subject must be one of the workspace subjects sent above.
   FOR sub IN SELECT jsonb_array_elements_text(COALESCE(item->'subjects','[]'::jsonb)) LOOP
     SELECT id INTO sid FROM public.subjects WHERE workspace_id=wid AND name=sub;
     IF sid IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
     INSERT INTO public.class_subjects(workspace_id,academic_year_id,class_id,subject_id) VALUES(wid,yid,cid,sid);
   END LOOP;
 END LOOP;
 -- One trial per sign-in email, even after the account was deleted: a returning email starts without a trial.
 IF mail<>'' THEN
   INSERT INTO public.trial_history(email_hash) VALUES(encode(sha256(convert_to(mail,'UTF8')),'hex')) ON CONFLICT DO NOTHING;
   used:=NOT FOUND;
 END IF;
 IF used THEN
   INSERT INTO public.subscriptions(workspace_id,plan_id,status,current_period_end) VALUES(wid,pid,'expired',now()+interval '1 second');
 ELSE
   INSERT INTO public.subscriptions(workspace_id,plan_id,status,current_period_end) VALUES(wid,pid,'trialing',((now() AT TIME ZONE 'UTC')+interval '3 months') AT TIME ZONE 'UTC');
 END IF;
 INSERT INTO public.onboarding_receipts(actor_id,operation_id,payload_hash,workspace_id) VALUES(actor,(input->>'operationId')::uuid,digest,wid);
 INSERT INTO public.audit_logs(workspace_id,actor_id,action,operation_id) VALUES(wid,actor,'workspace.onboarded',(input->>'operationId')::uuid);
 RETURN wid;
END $$;

CREATE OR REPLACE FUNCTION private.account_delete(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();w record;erased integer:=0;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF cmd->>'confirm' IS DISTINCT FROM 'احذف حسابي' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM 1 FROM profiles WHERE id=actor AND status IN('active','suspended') FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF EXISTS(SELECT 1 FROM platform_admin_members WHERE profile_id=actor AND status='active') THEN RAISE EXCEPTION 'PROTECTED_ADMIN';END IF;
 FOR w IN SELECT m.workspace_id id,m.role FROM workspace_members m JOIN workspaces ws ON ws.id=m.workspace_id
  WHERE m.profile_id=actor AND m.status='active' AND ws.status<>'archived' ORDER BY m.workspace_id FOR UPDATE OF ws LOOP
  IF w.role='owner' THEN
   UPDATE workspaces SET status='suspended',version=version+1 WHERE id=w.id AND status<>'suspended';
   DELETE FROM teacher_files WHERE workspace_id=w.id;
   DELETE FROM ai_requests WHERE workspace_id=w.id;
   PERFORM private.erase_workspace(w.id);
   erased:=erased+1;
  ELSE
   UPDATE workspace_members SET status='revoked',version=version+1 WHERE workspace_id=w.id AND profile_id=actor;
  END IF;
 END LOOP;
 -- The email is forgotten with the profile; only its one-way hash stays, so it cannot take a second trial.
 INSERT INTO trial_history(email_hash) SELECT encode(sha256(convert_to(email,'UTF8')),'hex') FROM profiles WHERE id=actor AND email IS NOT NULL ON CONFLICT DO NOTHING;
 UPDATE profiles SET full_name='مستخدم محذوف',status='deleted',version=version+1 WHERE id=actor AND status<>'deleted';
 RETURN jsonb_build_object('workspaces',erased);
END $$;

REVOKE CREATE ON SCHEMA private FROM teacherpro_bootstrap, teacherpro_erasure;
REVOKE teacherpro_bootstrap, teacherpro_erasure FROM CURRENT_USER;

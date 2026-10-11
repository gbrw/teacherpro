-- Run ONLY on a new dedicated database as its schema owner/migrator.
CREATE ROLE teacherpro_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE teacherpro_guard NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE teacherpro_bootstrap NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA public, private TO teacherpro_app, teacherpro_guard, teacherpro_bootstrap;
GRANT teacherpro_guard, teacherpro_bootstrap TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_guard, teacherpro_bootstrap;
CREATE FUNCTION private.actor_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.actor_id',true),'')::uuid $$;
REVOKE ALL ON FUNCTION private.actor_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.actor_id() TO teacherpro_app, teacherpro_guard, teacherpro_bootstrap;

CREATE TABLE profiles (
 id uuid PRIMARY KEY, full_name text NOT NULL CHECK(char_length(full_name) BETWEEN 2 AND 100),
 status text NOT NULL DEFAULT 'active' CHECK(status IN('active','suspended','deleting','deleted')),
 created_at timestamptz NOT NULL DEFAULT now(), version bigint NOT NULL DEFAULT 1 CHECK(version>0)
);
CREATE TABLE workspaces (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(char_length(name) BETWEEN 2 AND 100),
 school_name text NOT NULL CHECK(char_length(school_name) BETWEEN 2 AND 100),
 created_by uuid NOT NULL REFERENCES profiles(id), status text NOT NULL DEFAULT 'active' CHECK(status IN('active','suspended','archived')),
 passing_score numeric NOT NULL CHECK(passing_score BETWEEN 0 AND 100), timezone text NOT NULL DEFAULT 'Asia/Baghdad',
 created_at timestamptz NOT NULL DEFAULT now(), version bigint NOT NULL DEFAULT 1 CHECK(version>0)
);
CREATE TABLE workspace_members (
 workspace_id uuid NOT NULL REFERENCES workspaces(id), profile_id uuid NOT NULL REFERENCES profiles(id),
 role text NOT NULL CHECK(role IN('owner','admin','teacher')), status text NOT NULL DEFAULT 'active' CHECK(status IN('active','revoked')),
 version bigint NOT NULL DEFAULT 1 CHECK(version>0), PRIMARY KEY(workspace_id,profile_id)
);
CREATE INDEX membership_actor ON workspace_members(profile_id,status,workspace_id);
CREATE TABLE academic_years (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id),
 name text NOT NULL CHECK(char_length(name) BETWEEN 2 AND 100), starts_on date NOT NULL, ends_on date NOT NULL CHECK(ends_on>=starts_on),
 status text NOT NULL DEFAULT 'open' CHECK(status IN('open','closed','archived')), is_current boolean NOT NULL DEFAULT true,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0), UNIQUE(workspace_id,id), UNIQUE(workspace_id,name)
);
CREATE UNIQUE INDEX one_current_year ON academic_years(workspace_id) WHERE is_current;
CREATE TABLE subjects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id),
 name text NOT NULL CHECK(char_length(name) BETWEEN 2 AND 100), version bigint NOT NULL DEFAULT 1 CHECK(version>0), UNIQUE(workspace_id,id), UNIQUE(workspace_id,name)
);
CREATE TABLE classes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, academic_year_id uuid NOT NULL,
 name text NOT NULL CHECK(char_length(name) BETWEEN 2 AND 100), sort_order integer NOT NULL CHECK(sort_order>=0), version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 FOREIGN KEY(workspace_id,academic_year_id) REFERENCES academic_years(workspace_id,id),
 UNIQUE(workspace_id,academic_year_id,id), UNIQUE(workspace_id,academic_year_id,name)
);
CREATE TABLE sections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, academic_year_id uuid NOT NULL, class_id uuid NOT NULL,
 name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 100), sort_order integer NOT NULL CHECK(sort_order>=0), version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 FOREIGN KEY(workspace_id,academic_year_id,class_id) REFERENCES classes(workspace_id,academic_year_id,id),
 UNIQUE(workspace_id,academic_year_id,id), UNIQUE(workspace_id,academic_year_id,class_id,name)
);
CREATE TABLE subscription_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL,
 trial_days integer NOT NULL CHECK(trial_days BETWEEN 1 AND 365), active boolean NOT NULL DEFAULT true
);
CREATE TABLE plan_features (
 plan_id uuid NOT NULL REFERENCES subscription_plans(id), feature_key text NOT NULL,
 enabled boolean, limit_value integer CHECK(limit_value>=0), PRIMARY KEY(plan_id,feature_key),
 CHECK((enabled IS NULL) <> (limit_value IS NULL))
);
CREATE TABLE subscriptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL UNIQUE REFERENCES workspaces(id), plan_id uuid NOT NULL REFERENCES subscription_plans(id),
 status text NOT NULL CHECK(status IN('trialing','active','past_due','canceled','expired')), starts_at timestamptz NOT NULL DEFAULT now(),
 current_period_end timestamptz NOT NULL CHECK(current_period_end>starts_at), version bigint NOT NULL DEFAULT 1 CHECK(version>0), UNIQUE(workspace_id,id)
);
CREATE TABLE onboarding_receipts (
 actor_id uuid PRIMARY KEY REFERENCES profiles(id), operation_id uuid NOT NULL, payload_hash text NOT NULL,
 workspace_id uuid NOT NULL REFERENCES workspaces(id), committed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE audit_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id), actor_id uuid NOT NULL REFERENCES profiles(id),
 action text NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), metadata jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_workspace_time ON audit_logs(workspace_id,created_at DESC);
CREATE TABLE private.rate_limits (key text PRIMARY KEY, window_start timestamptz NOT NULL, hits integer NOT NULL);
CREATE INDEX rate_limit_expiry ON private.rate_limits(window_start);

-- Dedicated guard can only read the three identity/membership tables. No academic privileges.
GRANT SELECT ON profiles,workspaces,workspace_members TO teacherpro_guard;
CREATE FUNCTION private.is_member(wid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT EXISTS(SELECT 1 FROM public.workspace_members m JOIN public.profiles p ON p.id=m.profile_id JOIN public.workspaces w ON w.id=m.workspace_id
 WHERE m.workspace_id=wid AND m.profile_id=private.actor_id() AND m.status='active' AND p.status='active' AND w.status='active')
$$;
ALTER FUNCTION private.is_member(uuid) OWNER TO teacherpro_guard;
REVOKE ALL ON FUNCTION private.is_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_member(uuid) TO teacherpro_app;

-- Runtime roles are neither table owners nor members of the helper roles.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['profiles','workspaces','workspace_members','academic_years','subjects','classes','sections','subscription_plans','plan_features','subscriptions','onboarding_receipts','audit_logs'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
   EXECUTE format('CREATE POLICY bootstrap_access ON public.%I TO teacherpro_bootstrap USING (true) WITH CHECK (true)',t);
 END LOOP;
END $$;
ALTER TABLE private.rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.rate_limits FORCE ROW LEVEL SECURITY;
CREATE POLICY bootstrap_rate ON private.rate_limits TO teacherpro_bootstrap USING(true) WITH CHECK(true);
CREATE POLICY guard_read ON profiles FOR SELECT TO teacherpro_guard USING(true);
CREATE POLICY guard_read ON workspaces FOR SELECT TO teacherpro_guard USING(true);
CREATE POLICY guard_read ON workspace_members FOR SELECT TO teacherpro_guard USING(true);
CREATE POLICY self_profile ON profiles FOR SELECT TO teacherpro_app USING(id=private.actor_id());
CREATE POLICY member_workspace ON workspaces FOR SELECT TO teacherpro_app USING(private.is_member(id));
CREATE POLICY member_membership ON workspace_members FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id));
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['academic_years','subjects','classes','sections','subscriptions','audit_logs'] LOOP
   EXECUTE format('CREATE POLICY member_read ON public.%I FOR SELECT TO teacherpro_app USING (private.is_member(workspace_id))',t);
 END LOOP;
END $$;
CREATE POLICY self_receipt ON onboarding_receipts FOR SELECT TO teacherpro_app USING(actor_id=private.actor_id());
CREATE POLICY plans_read ON subscription_plans FOR SELECT TO teacherpro_app USING(EXISTS(SELECT 1 FROM subscriptions s WHERE s.plan_id=subscription_plans.id));
CREATE POLICY features_read ON plan_features FOR SELECT TO teacherpro_app USING(EXISTS(SELECT 1 FROM subscriptions s WHERE s.plan_id=plan_features.plan_id));
GRANT SELECT ON profiles,workspaces,workspace_members,academic_years,subjects,classes,sections,subscriptions,subscription_plans,plan_features,onboarding_receipts TO teacherpro_app;
GRANT SELECT,INSERT ON profiles,workspaces,workspace_members,academic_years,subjects,classes,sections,subscriptions,onboarding_receipts,audit_logs TO teacherpro_bootstrap;
GRANT SELECT ON subscription_plans,plan_features TO teacherpro_bootstrap;
GRANT SELECT,INSERT,UPDATE,DELETE ON private.rate_limits TO teacherpro_bootstrap;

CREATE FUNCTION private.consume_rate_limit(bucket text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,private AS $$
DECLARE n integer; BEGIN
 IF bucket !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'INVALID_BUCKET'; END IF;
 INSERT INTO private.rate_limits(key,window_start,hits) VALUES(bucket,date_trunc('minute',clock_timestamp()),1)
 ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN rate_limits.window_start<date_trunc('minute',clock_timestamp()) THEN 1 ELSE rate_limits.hits+1 END,
 window_start=date_trunc('minute',clock_timestamp()) RETURNING hits INTO n;
 DELETE FROM private.rate_limits WHERE window_start < now()-interval '1 day';
 RETURN n<=10;
END $$;
ALTER FUNCTION private.consume_rate_limit(text) OWNER TO teacherpro_bootstrap;
REVOKE ALL ON FUNCTION private.consume_rate_limit(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.consume_rate_limit(text) TO teacherpro_app;

CREATE FUNCTION private.onboard(input jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id(); wid uuid; yid uuid; cid uuid; pid uuid; days integer; max_classes integer; receipt public.onboarding_receipts%ROWTYPE;
 digest text:=encode(sha256(convert_to(input::text,'UTF8')),'hex'); item jsonb; sub text; sec text; position integer:=0; section_position integer;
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
 IF jsonb_array_length(input->'subjects') NOT BETWEEN 1 AND 20 OR jsonb_array_length(input->'classes') NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'INVALID_INPUT'; END IF;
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
   INSERT INTO public.classes(workspace_id,academic_year_id,name,sort_order) VALUES(wid,yid,item->>'name',position) RETURNING id INTO cid;
   position:=position+1;section_position:=0;
   FOR sec IN SELECT jsonb_array_elements_text(item->'sections') LOOP
     INSERT INTO public.sections(workspace_id,academic_year_id,class_id,name,sort_order) VALUES(wid,yid,cid,sec,section_position);section_position:=section_position+1;
   END LOOP;
 END LOOP;
 INSERT INTO public.subscriptions(workspace_id,plan_id,status,current_period_end) VALUES(wid,pid,'trialing',now()+make_interval(days=>days));
 INSERT INTO public.onboarding_receipts(actor_id,operation_id,payload_hash,workspace_id) VALUES(actor,(input->>'operationId')::uuid,digest,wid);
 INSERT INTO public.audit_logs(workspace_id,actor_id,action,operation_id) VALUES(wid,actor,'workspace.onboarded',(input->>'operationId')::uuid);
 RETURN wid;
END $$;
ALTER FUNCTION private.onboard(jsonb) OWNER TO teacherpro_bootstrap;
REVOKE ALL ON FUNCTION private.onboard(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.onboard(jsonb) TO teacherpro_app;

-- Owner provisioning permission is temporary, revoked at end of migration.
-- No app mutation grants: Phase 2 introduces guarded academic write procedures.
REVOKE CREATE ON SCHEMA private FROM teacherpro_guard, teacherpro_bootstrap;
REVOKE teacherpro_guard, teacherpro_bootstrap FROM CURRENT_USER;

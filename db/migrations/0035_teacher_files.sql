-- «ملفاتي»: teaching files (PDF, Word, images) kept per school, and the AI helper's daily allowance.
-- The bytes live in Supabase Storage (bucket teacher-files, folder = school id); this database keeps the list and
-- decides who may touch which folder (private.file_member, used by the storage policies set up separately).
CREATE ROLE teacherpro_files NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE TABLE teacher_files(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id),
 path text NOT NULL UNIQUE CHECK(path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'),
 name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 200),
 mime text NOT NULL CHECK(mime IN('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png','image/webp')),
 size bigint NOT NULL CHECK(size>0 AND size<=10485760),
 created_by uuid NOT NULL REFERENCES profiles(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX teacher_files_workspace ON teacher_files(workspace_id,created_at DESC);
CREATE TABLE ai_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id),
 actor_id uuid NOT NULL REFERENCES profiles(id),
 file_id uuid,
 kind text NOT NULL CHECK(kind IN('summary','solve','ask')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_requests_day ON ai_requests(workspace_id,created_at);
ALTER TABLE teacher_files ENABLE ROW LEVEL SECURITY;ALTER TABLE teacher_files FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_requests ENABLE ROW LEVEL SECURITY;ALTER TABLE ai_requests FORCE ROW LEVEL SECURITY;
GRANT SELECT ON teacher_files TO teacherpro_app;
CREATE POLICY member_read ON teacher_files FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id));

GRANT teacherpro_files, teacherpro_guard TO CURRENT_USER;
GRANT USAGE,CREATE ON SCHEMA private TO teacherpro_files;GRANT USAGE ON SCHEMA public TO teacherpro_files;
GRANT EXECUTE ON FUNCTION private.actor_id(),private.is_member(uuid) TO teacherpro_files;
GRANT SELECT,INSERT,DELETE ON teacher_files TO teacherpro_files;GRANT SELECT,INSERT ON ai_requests TO teacherpro_files;
GRANT SELECT ON workspace_members,profiles,subscriptions,workspaces TO teacherpro_files;
CREATE POLICY files_scope ON teacher_files TO teacherpro_files USING(true) WITH CHECK(true);
CREATE POLICY files_scope ON ai_requests TO teacherpro_files USING(true) WITH CHECK(true);
CREATE POLICY files_lookup ON workspace_members FOR SELECT TO teacherpro_files USING(true);
CREATE POLICY files_lookup ON profiles FOR SELECT TO teacherpro_files USING(true);
CREATE POLICY files_lookup ON subscriptions FOR SELECT TO teacherpro_files USING(true);
CREATE POLICY files_lookup ON workspaces FOR SELECT TO teacherpro_files USING(true);

-- The acting teacher: the app sets app.actor_id; Supabase Storage passes the signed-in user in request.jwt.claims.
CREATE FUNCTION private.files_actor() RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT COALESCE(NULLIF(current_setting('app.actor_id',true),''),NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$$;
CREATE FUNCTION private.files_member_of(wid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT EXISTS(SELECT 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id JOIN workspaces w ON w.id=m.workspace_id
  WHERE m.workspace_id=wid AND m.profile_id=private.files_actor() AND m.status='active' AND p.status='active' AND w.status='active')
$$;
-- For the storage policies: the first folder of an object's path must be a school the signed-in teacher belongs to.
CREATE FUNCTION private.file_member(folder text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT folder ~ '^[0-9a-f-]{36}$' AND private.files_member_of(folder::uuid)
$$;
CREATE FUNCTION private.file_register(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.files_actor();wid uuid;used bigint;fid uuid;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF jsonb_typeof(cmd) IS DISTINCT FROM 'object' OR cmd-ARRAY['workspaceId','path','name','mime','size']<>'{}'::jsonb
  OR COALESCE(cmd->>'workspaceId','') !~ '^[0-9a-f-]{36}$' OR jsonb_typeof(cmd->'size') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 wid:=(cmd->>'workspaceId')::uuid;
 IF NOT private.files_member_of(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF split_part(cmd->>'path','/',1)<>wid::text THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 -- Up to 200 MB of files per school.
 SELECT COALESCE(sum(size),0) INTO used FROM teacher_files WHERE workspace_id=wid;
 IF used+(cmd->>'size')::bigint>209715200 THEN RAISE EXCEPTION 'FILES_QUOTA';END IF;
 BEGIN
  INSERT INTO teacher_files(workspace_id,path,name,mime,size,created_by) VALUES(wid,cmd->>'path',btrim(cmd->>'name'),cmd->>'mime',(cmd->>'size')::bigint,actor) RETURNING id INTO fid;
 EXCEPTION WHEN check_violation OR unique_violation OR not_null_violation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 RETURN jsonb_build_object('id',fid);
END $$;
CREATE FUNCTION private.file_delete(wid uuid,fid uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE removed text;BEGIN
 IF private.files_actor() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.files_member_of(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 DELETE FROM teacher_files WHERE workspace_id=wid AND id=fid RETURNING path INTO removed;
 IF removed IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 RETURN removed;
END $$;
-- Ten AI answers per school per day (Baghdad time); returns how many are left after this one.
CREATE FUNCTION private.ai_take(wid uuid,kind text,fid uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.files_actor();used integer;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.files_member_of(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF kind IS NULL OR kind NOT IN('summary','solve','ask') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('ai:'||wid::text,0));
 SELECT count(*) INTO used FROM ai_requests WHERE workspace_id=wid AND (created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date;
 IF used>=10 THEN RAISE EXCEPTION 'AI_LIMIT';END IF;
 INSERT INTO ai_requests(workspace_id,actor_id,file_id,kind) VALUES(wid,actor,fid,kind);
 RETURN 9-used;
END $$;
CREATE FUNCTION private.ai_left(wid uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT CASE WHEN private.files_member_of(wid) THEN greatest(0,10-(SELECT count(*)::integer FROM ai_requests WHERE workspace_id=wid AND (created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date)) END
$$;
DO $$DECLARE f text;BEGIN FOREACH f IN ARRAY ARRAY['files_actor()','files_member_of(uuid)','file_member(text)','file_register(jsonb)','file_delete(uuid,uuid)','ai_take(uuid,text,uuid)','ai_left(uuid)'] LOOP
 EXECUTE format('ALTER FUNCTION private.%s OWNER TO teacherpro_files',f);
 EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC',f);
END LOOP;END $$;
GRANT EXECUTE ON FUNCTION private.files_actor() TO teacherpro_files;
GRANT EXECUTE ON FUNCTION private.file_register(jsonb),private.file_delete(uuid,uuid),private.ai_take(uuid,text,uuid),private.ai_left(uuid),private.file_member(text) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_files;
-- Supabase Storage checks its policies as the signed-in user (role authenticated). That role gets this one question
-- in its own schema, never the private schema itself.
CREATE SCHEMA storage_rules;
GRANT USAGE,CREATE ON SCHEMA storage_rules TO teacherpro_files;
CREATE FUNCTION storage_rules.teacher_file(folder text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT private.file_member(folder)
$$;
ALTER FUNCTION storage_rules.teacher_file(text) OWNER TO teacherpro_files;
REVOKE ALL ON FUNCTION storage_rules.teacher_file(text) FROM PUBLIC;
REVOKE CREATE ON SCHEMA storage_rules FROM teacherpro_files;
DO $$BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
  GRANT USAGE ON SCHEMA storage_rules TO authenticated;
  GRANT EXECUTE ON FUNCTION storage_rules.teacher_file(text) TO authenticated;
 END IF;
END $$;
REVOKE teacherpro_files, teacherpro_guard FROM CURRENT_USER;

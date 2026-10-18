-- «اسأل مسار»: questions to the assistant are counted apart from file answers. Sixty questions per school per Baghdad
-- day (they are short, and only the question text reaches the AI provider, never student rows); the 20 file answers of
-- 0037 are no longer reduced by them.
GRANT teacherpro_files TO CURRENT_USER;GRANT CREATE ON SCHEMA private TO teacherpro_files;
ALTER TABLE ai_requests DROP CONSTRAINT ai_requests_kind_check;
ALTER TABLE ai_requests ADD CONSTRAINT ai_requests_kind_check CHECK(kind IN('summary','solve','ask','query'));
CREATE OR REPLACE FUNCTION private.ai_take(wid uuid,kind text,fid uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.files_actor();used integer;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.files_member_of(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF kind IS NULL OR kind NOT IN('summary','solve','ask') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('ai:'||wid::text,0));
 SELECT count(*) INTO used FROM ai_requests r WHERE r.workspace_id=wid AND r.kind<>'query' AND (r.created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date;
 IF used>=20 THEN RAISE EXCEPTION 'AI_LIMIT';END IF;
 INSERT INTO ai_requests(workspace_id,actor_id,file_id,kind) VALUES(wid,actor,fid,kind);
 RETURN 19-used;
END $$;
CREATE OR REPLACE FUNCTION private.ai_left(wid uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT CASE WHEN private.files_member_of(wid) THEN greatest(0,20-(SELECT count(*)::integer FROM ai_requests r WHERE r.workspace_id=wid AND r.kind<>'query' AND (r.created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date)) END
$$;
-- One question to the assistant; returns how many are left today.
CREATE FUNCTION private.ask_take(wid uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.files_actor();used integer;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.files_member_of(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('ask:'||wid::text,0));
 SELECT count(*) INTO used FROM ai_requests r WHERE r.workspace_id=wid AND r.kind='query' AND (r.created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date;
 IF used>=60 THEN RAISE EXCEPTION 'AI_LIMIT';END IF;
 INSERT INTO ai_requests(workspace_id,actor_id,file_id,kind) VALUES(wid,actor,NULL,'query');
 RETURN 59-used;
END $$;
CREATE FUNCTION private.ask_left(wid uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT CASE WHEN private.files_member_of(wid) THEN greatest(0,60-(SELECT count(*)::integer FROM ai_requests r WHERE r.workspace_id=wid AND r.kind='query' AND (r.created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date)) END
$$;
DO $$DECLARE f text;BEGIN FOREACH f IN ARRAY ARRAY['ask_take(uuid)','ask_left(uuid)'] LOOP
 EXECUTE format('ALTER FUNCTION private.%s OWNER TO teacherpro_files',f);
 EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC',f);
END LOOP;END $$;
GRANT EXECUTE ON FUNCTION private.ask_take(uuid),private.ask_left(uuid) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_files;REVOKE teacherpro_files FROM CURRENT_USER;

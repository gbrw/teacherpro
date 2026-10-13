-- The AI helper allows 20 answers per school per Baghdad day (was 10), now that two providers can answer.
GRANT teacherpro_files TO CURRENT_USER;GRANT CREATE ON SCHEMA private TO teacherpro_files;
CREATE OR REPLACE FUNCTION private.ai_take(wid uuid,kind text,fid uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.files_actor();used integer;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.files_member_of(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF kind IS NULL OR kind NOT IN('summary','solve','ask') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('ai:'||wid::text,0));
 SELECT count(*) INTO used FROM ai_requests WHERE workspace_id=wid AND (created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date;
 IF used>=20 THEN RAISE EXCEPTION 'AI_LIMIT';END IF;
 INSERT INTO ai_requests(workspace_id,actor_id,file_id,kind) VALUES(wid,actor,fid,kind);
 RETURN 19-used;
END $$;
CREATE OR REPLACE FUNCTION private.ai_left(wid uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT CASE WHEN private.files_member_of(wid) THEN greatest(0,20-(SELECT count(*)::integer FROM ai_requests WHERE workspace_id=wid AND (created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date)) END
$$;
REVOKE CREATE ON SCHEMA private FROM teacherpro_files;REVOKE teacherpro_files FROM CURRENT_USER;

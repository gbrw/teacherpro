-- Phase 5 of the 2026-11 plan: the PRO AI tools. Four new kinds of AI request:
--  roster   reading a class list from a photo (its own monthly allowance, platform_limits.ai_vision_monthly = 20);
--  generate questions written by AI; lesson  lesson preparation and summaries; analysis  suggestions from grade figures
--  (these three share the monthly text allowance, platform_limits.ai_text_monthly = 100, with file answers and questions).
-- Only the kind and the time are stored, never the photo, the text or a student's data.
-- Rollback: restore ai_take, ai_left and ask_take from 0045, drop private.ai_vision_take and private.ai_vision_left, and
-- the kind check without the four kinds (after deleting rows of those kinds).
GRANT teacherpro_files, teacherpro_guard TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_files;
ALTER TABLE ai_requests DROP CONSTRAINT ai_requests_kind_check;
ALTER TABLE ai_requests ADD CONSTRAINT ai_requests_kind_check CHECK(kind IN('summary','solve','ask','query','roster','generate','lesson','analysis'));
CREATE INDEX IF NOT EXISTS ai_requests_month ON ai_requests(workspace_id, created_at);

-- Text answers (everything except the photo reading) used this Baghdad month.
CREATE FUNCTION private.ai_text_used(wid uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT count(*)::integer FROM ai_requests r WHERE r.workspace_id=wid AND r.kind<>'roster'
  AND date_trunc('month',r.created_at AT TIME ZONE 'Asia/Baghdad')=date_trunc('month',now() AT TIME ZONE 'Asia/Baghdad')
$$;
CREATE OR REPLACE FUNCTION private.ai_take(wid uuid,kind text,fid uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.files_actor();used integer;plan text;lim integer;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.files_member_of(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF kind IS NULL OR kind NOT IN('summary','solve','ask','generate','lesson','analysis') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 plan:=private.ai_plan(wid);
 IF plan IS NULL THEN RAISE EXCEPTION 'AI_NOT_IN_PLAN';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('ai:'||wid::text,0));
 IF plan='legacy' THEN
  SELECT count(*) INTO used FROM ai_requests r WHERE r.workspace_id=wid AND r.kind NOT IN('query','roster') AND (r.created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date;
  lim:=20;
 ELSE
  used:=private.ai_text_used(wid);
  SELECT value INTO lim FROM platform_limits WHERE key='ai_text_monthly';
 END IF;
 IF used>=lim THEN RAISE EXCEPTION 'AI_LIMIT';END IF;
 INSERT INTO ai_requests(workspace_id,actor_id,file_id,kind) VALUES(wid,actor,fid,kind);
 RETURN lim-used-1;
END $$;
CREATE OR REPLACE FUNCTION private.ai_left(wid uuid) RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE plan text;BEGIN
 IF NOT private.files_member_of(wid) THEN RETURN NULL;END IF;
 plan:=private.ai_plan(wid);
 IF plan IS NULL THEN RETURN 0;END IF;
 IF plan='legacy' THEN RETURN greatest(0,20-(SELECT count(*)::integer FROM ai_requests r WHERE r.workspace_id=wid AND r.kind NOT IN('query','roster') AND (r.created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date));END IF;
 RETURN greatest(0,(SELECT value FROM platform_limits WHERE key='ai_text_monthly')-private.ai_text_used(wid));
END $$;
CREATE OR REPLACE FUNCTION private.ask_take(wid uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.files_actor();used integer;plan text;lim integer;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.files_member_of(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 plan:=private.ai_plan(wid);
 IF plan IS NULL THEN RAISE EXCEPTION 'AI_NOT_IN_PLAN';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('ai:'||wid::text,0));
 IF plan='legacy' THEN
  SELECT count(*) INTO used FROM ai_requests r WHERE r.workspace_id=wid AND r.kind='query' AND (r.created_at AT TIME ZONE 'Asia/Baghdad')::date=(now() AT TIME ZONE 'Asia/Baghdad')::date;
  lim:=60;
 ELSE
  used:=private.ai_text_used(wid);
  SELECT value INTO lim FROM platform_limits WHERE key='ai_text_monthly';
 END IF;
 IF used>=lim THEN RAISE EXCEPTION 'AI_LIMIT';END IF;
 INSERT INTO ai_requests(workspace_id,actor_id,file_id,kind) VALUES(wid,actor,NULL,'query');
 RETURN lim-used-1;
END $$;
-- Reading a class list from a photo: PRO (or a trial from before 0045), its own monthly allowance.
CREATE FUNCTION private.ai_vision_left(wid uuid) RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
BEGIN
 IF NOT private.files_member_of(wid) THEN RETURN NULL;END IF;
 IF private.ai_plan(wid) IS NULL THEN RETURN 0;END IF;
 RETURN greatest(0,(SELECT value FROM platform_limits WHERE key='ai_vision_monthly')-(SELECT count(*)::integer FROM ai_requests r WHERE r.workspace_id=wid AND r.kind='roster'
  AND date_trunc('month',r.created_at AT TIME ZONE 'Asia/Baghdad')=date_trunc('month',now() AT TIME ZONE 'Asia/Baghdad')));
END $$;
CREATE FUNCTION private.ai_vision_take(wid uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.files_actor();left_now integer;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.files_member_of(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF private.ai_plan(wid) IS NULL THEN RAISE EXCEPTION 'AI_NOT_IN_PLAN';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('ai:'||wid::text,0));
 left_now:=private.ai_vision_left(wid);
 IF left_now<=0 THEN RAISE EXCEPTION 'AI_LIMIT';END IF;
 INSERT INTO ai_requests(workspace_id,actor_id,file_id,kind) VALUES(wid,actor,NULL,'roster');
 RETURN left_now-1;
END $$;
DO $$DECLARE f text;BEGIN FOREACH f IN ARRAY ARRAY['ai_text_used(uuid)','ai_vision_left(uuid)','ai_vision_take(uuid)'] LOOP
 EXECUTE format('ALTER FUNCTION private.%s OWNER TO teacherpro_files',f);
 EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC',f);
END LOOP;END $$;
GRANT EXECUTE ON FUNCTION private.ai_vision_left(uuid), private.ai_vision_take(uuid) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_files;
REVOKE teacherpro_files, teacherpro_guard FROM CURRENT_USER;

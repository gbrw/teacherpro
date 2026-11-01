-- The school's authority (جهة المدرسة): Ministry of Education schools and the religious-endowment Islamic schools
-- print different official headers and teach different subjects. The teacher chooses it in settings, with the line
-- under the authority (the directorate). On every plan, FREE included; removed with the school.
-- The daily plan («دفتر الخطة») also gains the Iraqi lesson steps: introduction (التمهيد) and presentation (العرض).
-- Rollback: drop private.school_profile, private.school_profile_set, private.school_profile_erase, the trigger
-- school_profile_erase and the table school_profiles; drop lesson_plans.intro and lesson_plans.presentation and
-- restore plan_book_list / plan_book_mutate from 0052.
GRANT teacherpro_calendar, teacherpro_guard TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_calendar;

CREATE TABLE school_profiles(
 workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
 authority text NOT NULL DEFAULT 'ministry' CHECK(authority IN('ministry','sunni','shia')),
 directorate text NOT NULL DEFAULT '' CHECK(char_length(directorate)<=150),
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE school_profiles ENABLE ROW LEVEL SECURITY;ALTER TABLE school_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY calendar_scope ON school_profiles TO teacherpro_calendar USING(true) WITH CHECK(true);
GRANT SELECT, INSERT, UPDATE, DELETE ON school_profiles TO teacherpro_calendar;

-- Members read it; a school that never chose is a Ministry school (version 0).
CREATE FUNCTION private.school_profile(wid uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE p school_profiles;BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT * INTO p FROM school_profiles WHERE workspace_id=wid;
 IF NOT FOUND THEN RETURN jsonb_build_object('authority','ministry','directorate','','version',0);END IF;
 RETURN jsonb_build_object('authority',p.authority,'directorate',p.directorate,'version',p.version);
END $$;
-- cmd: {workspaceId, operationId, authority, directorate, baseVersion (0 before the first save)}
CREATE FUNCTION private.school_profile_set(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE wid uuid;p school_profiles;cur bigint;BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 BEGIN wid:=(cmd->>'workspaceId')::uuid;PERFORM (cmd->>'operationId')::uuid;EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 IF wid IS NULL OR NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 IF cmd-ARRAY['workspaceId','operationId','authority','directorate','baseVersion']<>'{}'::jsonb
  OR jsonb_typeof(cmd->'authority') IS DISTINCT FROM 'string' OR jsonb_typeof(cmd->'directorate') IS DISTINCT FROM 'string'
  OR jsonb_typeof(cmd->'baseVersion') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 SELECT * INTO p FROM school_profiles WHERE workspace_id=wid FOR UPDATE;
 cur:=COALESCE(p.version,0);
 IF cur<>(cmd->>'baseVersion')::numeric THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 BEGIN
  INSERT INTO school_profiles(workspace_id,authority,directorate) VALUES(wid,cmd->>'authority',btrim(cmd->>'directorate'))
  ON CONFLICT(workspace_id) DO UPDATE SET authority=excluded.authority,directorate=excluded.directorate,version=school_profiles.version+1,updated_at=now();
 EXCEPTION WHEN check_violation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 RETURN jsonb_build_object('version',cur+1);
END $$;
CREATE FUNCTION private.school_profile_erase() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
BEGIN DELETE FROM school_profiles WHERE workspace_id=NEW.id;RETURN NULL;END $$;
CREATE TRIGGER school_profile_erase AFTER UPDATE OF status ON workspaces FOR EACH ROW WHEN (NEW.status='archived' AND NEW.school_name='محذوفة' AND OLD.status IS DISTINCT FROM 'archived') EXECUTE FUNCTION private.school_profile_erase();

-- The lesson steps of the Iraqi daily plan.
ALTER TABLE lesson_plans ADD COLUMN intro text NOT NULL DEFAULT '' CHECK(char_length(intro)<=3000);
ALTER TABLE lesson_plans ADD COLUMN presentation text NOT NULL DEFAULT '' CHECK(char_length(presentation)<=3000);
CREATE OR REPLACE FUNCTION private.plan_book_list(wid uuid,from_day date,to_day date) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF from_day IS NULL OR to_day IS NULL OR to_day<from_day OR to_day-from_day>62 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',p.id,'day',p.day,'sectionId',p.section_id,'subjectId',p.subject_id,'period',p.period,'title',p.title,
   'objectives',p.objectives,'aids',p.aids,'method',p.method,'intro',p.intro,'presentation',p.presentation,'assessment',p.assessment,'homework',p.homework,'notes',p.notes,'version',p.version)
   ORDER BY p.day,p.period NULLS LAST,p.created_at),'[]')
  FROM lesson_plans p WHERE p.workspace_id=wid AND p.day BETWEEN from_day AND to_day);
END $$;
CREATE OR REPLACE FUNCTION private.plan_book_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid;p lesson_plans;rid uuid;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 BEGIN wid:=(cmd->>'workspaceId')::uuid;PERFORM (cmd->>'operationId')::uuid;EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 IF wid IS NULL OR NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 IF cmd->>'action'='plan.save' THEN
  IF cmd-ARRAY['action','workspaceId','operationId','id','baseVersion','day','sectionId','subjectId','period','title','objectives','aids','method','intro','presentation','assessment','homework','notes']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF NOT EXISTS(SELECT 1 FROM sections x JOIN classes c ON c.id=x.class_id WHERE x.id=(cmd->>'sectionId')::uuid AND x.workspace_id=wid) THEN RAISE EXCEPTION 'INVALID_PLACEMENT';END IF;
  IF NULLIF(cmd->>'subjectId','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM subjects WHERE id=(cmd->>'subjectId')::uuid AND workspace_id=wid) THEN RAISE EXCEPTION 'INVALID_SUBJECT';END IF;
  IF NULLIF(cmd->>'id','') IS NOT NULL THEN
   SELECT * INTO p FROM lesson_plans WHERE id=(cmd->>'id')::uuid AND workspace_id=wid FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
   IF p.version IS DISTINCT FROM (cmd->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
  END IF;
  BEGIN
   INSERT INTO lesson_plans(id,workspace_id,day,section_id,subject_id,period,title,objectives,aids,method,intro,presentation,assessment,homework,notes)
   VALUES(COALESCE(p.id,gen_random_uuid()),wid,(cmd->>'day')::date,(cmd->>'sectionId')::uuid,NULLIF(cmd->>'subjectId','')::uuid,NULLIF(cmd->>'period','')::smallint,
    btrim(cmd->>'title'),btrim(COALESCE(cmd->>'objectives','')),btrim(COALESCE(cmd->>'aids','')),btrim(COALESCE(cmd->>'method','')),
    btrim(COALESCE(cmd->>'intro','')),btrim(COALESCE(cmd->>'presentation','')),
    btrim(COALESCE(cmd->>'assessment','')),btrim(COALESCE(cmd->>'homework','')),btrim(COALESCE(cmd->>'notes','')))
   ON CONFLICT(id) DO UPDATE SET day=excluded.day,section_id=excluded.section_id,subject_id=excluded.subject_id,period=excluded.period,title=excluded.title,
    objectives=excluded.objectives,aids=excluded.aids,method=excluded.method,intro=excluded.intro,presentation=excluded.presentation,
    assessment=excluded.assessment,homework=excluded.homework,notes=excluded.notes,
    version=lesson_plans.version+1,updated_at=now()
   RETURNING id INTO rid;
  EXCEPTION WHEN check_violation OR not_null_violation OR invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 ELSIF cmd->>'action'='plan.delete' THEN
  DELETE FROM lesson_plans WHERE workspace_id=wid AND id=(cmd->>'id')::uuid RETURNING id INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 ELSE RAISE EXCEPTION 'INVALID_INPUT';
 END IF;
 RETURN jsonb_build_object('id',rid);
END $$;

DO $$DECLARE f text;BEGIN FOREACH f IN ARRAY ARRAY['school_profile(uuid)','school_profile_set(jsonb)','school_profile_erase()'] LOOP
 EXECUTE format('ALTER FUNCTION private.%s OWNER TO teacherpro_calendar',f);
 EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC',f);
END LOOP;END $$;
GRANT EXECUTE ON FUNCTION private.school_profile(uuid), private.school_profile_set(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_calendar;
REVOKE teacherpro_calendar, teacherpro_guard FROM CURRENT_USER;

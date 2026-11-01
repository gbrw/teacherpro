-- «دفتر الخطة»: the teacher's daily lesson plans. Each plan is for a day and a section (and usually a period of the
-- timetable and a subject): lesson title, objectives, aids, method, assessment, homework and notes. On every plan,
-- FREE included. Removed with the school.
-- Rollback: drop private.plan_book_list, private.plan_book_mutate, private.plan_book_erase, the trigger plan_book_erase
-- and the table lesson_plans.
GRANT teacherpro_calendar, teacherpro_guard TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_calendar;

CREATE TABLE lesson_plans(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 day date NOT NULL,
 section_id uuid NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
 subject_id uuid REFERENCES subjects(id) ON DELETE SET NULL,
 period smallint CHECK(period IS NULL OR period BETWEEN 1 AND 12),
 title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 200),
 objectives text NOT NULL DEFAULT '' CHECK(char_length(objectives)<=3000),
 aids text NOT NULL DEFAULT '' CHECK(char_length(aids)<=1000),
 method text NOT NULL DEFAULT '' CHECK(char_length(method)<=3000),
 assessment text NOT NULL DEFAULT '' CHECK(char_length(assessment)<=2000),
 homework text NOT NULL DEFAULT '' CHECK(char_length(homework)<=1000),
 notes text NOT NULL DEFAULT '' CHECK(char_length(notes)<=1000),
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lesson_plans_day ON lesson_plans(workspace_id, day);
ALTER TABLE lesson_plans ENABLE ROW LEVEL SECURITY;ALTER TABLE lesson_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY calendar_scope ON lesson_plans TO teacherpro_calendar USING(true) WITH CHECK(true);
GRANT SELECT, INSERT, UPDATE, DELETE ON lesson_plans TO teacherpro_calendar;

-- Plans between two days (at most 62 days), members only.
CREATE FUNCTION private.plan_book_list(wid uuid,from_day date,to_day date) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF from_day IS NULL OR to_day IS NULL OR to_day<from_day OR to_day-from_day>62 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',p.id,'day',p.day,'sectionId',p.section_id,'subjectId',p.subject_id,'period',p.period,'title',p.title,
   'objectives',p.objectives,'aids',p.aids,'method',p.method,'assessment',p.assessment,'homework',p.homework,'notes',p.notes,'version',p.version)
   ORDER BY p.day,p.period NULLS LAST,p.created_at),'[]')
  FROM lesson_plans p WHERE p.workspace_id=wid AND p.day BETWEEN from_day AND to_day);
END $$;
-- cmd: {workspaceId, operationId, action: 'plan.save', id?, baseVersion?, day, sectionId, subjectId?, period?, title, objectives,
--       aids, method, assessment, homework, notes} | {workspaceId, operationId, action: 'plan.delete', id}
CREATE FUNCTION private.plan_book_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid;p lesson_plans;rid uuid;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 BEGIN wid:=(cmd->>'workspaceId')::uuid;PERFORM (cmd->>'operationId')::uuid;EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 IF wid IS NULL OR NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 IF cmd->>'action'='plan.save' THEN
  IF cmd-ARRAY['action','workspaceId','operationId','id','baseVersion','day','sectionId','subjectId','period','title','objectives','aids','method','assessment','homework','notes']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF NOT EXISTS(SELECT 1 FROM sections x JOIN classes c ON c.id=x.class_id WHERE x.id=(cmd->>'sectionId')::uuid AND x.workspace_id=wid) THEN RAISE EXCEPTION 'INVALID_PLACEMENT';END IF;
  IF NULLIF(cmd->>'subjectId','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM subjects WHERE id=(cmd->>'subjectId')::uuid AND workspace_id=wid) THEN RAISE EXCEPTION 'INVALID_SUBJECT';END IF;
  IF NULLIF(cmd->>'id','') IS NOT NULL THEN
   SELECT * INTO p FROM lesson_plans WHERE id=(cmd->>'id')::uuid AND workspace_id=wid FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
   IF p.version IS DISTINCT FROM (cmd->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
  END IF;
  BEGIN
   INSERT INTO lesson_plans(id,workspace_id,day,section_id,subject_id,period,title,objectives,aids,method,assessment,homework,notes)
   VALUES(COALESCE(p.id,gen_random_uuid()),wid,(cmd->>'day')::date,(cmd->>'sectionId')::uuid,NULLIF(cmd->>'subjectId','')::uuid,NULLIF(cmd->>'period','')::smallint,
    btrim(cmd->>'title'),btrim(COALESCE(cmd->>'objectives','')),btrim(COALESCE(cmd->>'aids','')),btrim(COALESCE(cmd->>'method','')),
    btrim(COALESCE(cmd->>'assessment','')),btrim(COALESCE(cmd->>'homework','')),btrim(COALESCE(cmd->>'notes','')))
   ON CONFLICT(id) DO UPDATE SET day=excluded.day,section_id=excluded.section_id,subject_id=excluded.subject_id,period=excluded.period,title=excluded.title,
    objectives=excluded.objectives,aids=excluded.aids,method=excluded.method,assessment=excluded.assessment,homework=excluded.homework,notes=excluded.notes,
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
CREATE FUNCTION private.plan_book_erase() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
BEGIN DELETE FROM lesson_plans WHERE workspace_id=NEW.id;RETURN NULL;END $$;
CREATE TRIGGER plan_book_erase AFTER UPDATE OF status ON workspaces FOR EACH ROW WHEN (NEW.status='archived' AND NEW.school_name='محذوفة' AND OLD.status IS DISTINCT FROM 'archived') EXECUTE FUNCTION private.plan_book_erase();
DO $$DECLARE f text;BEGIN FOREACH f IN ARRAY ARRAY['plan_book_list(uuid,date,date)','plan_book_mutate(jsonb)','plan_book_erase()'] LOOP
 EXECUTE format('ALTER FUNCTION private.%s OWNER TO teacherpro_calendar',f);
 EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC',f);
END LOOP;END $$;
GRANT EXECUTE ON FUNCTION private.plan_book_list(uuid,date,date), private.plan_book_mutate(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_calendar;
REVOKE teacherpro_calendar, teacherpro_guard FROM CURRENT_USER;

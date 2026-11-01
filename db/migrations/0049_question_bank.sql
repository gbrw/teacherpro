-- Phase 4: the question bank. A teacher keeps questions (the same shape as online-quiz questions) labelled by subject,
-- stage, unit and difficulty, and reuses them in new quizzes. Saving and deleting need the exam feature; reading stays
-- open on every plan so nothing written is lost. Removed with the school.
-- Rollback: drop the functions private.bank_list, private.bank_mutate and private.bank_erase, the trigger bank_erase,
-- and the table question_bank.
GRANT teacherpro_quiz, teacherpro_guard TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_quiz;

CREATE TABLE question_bank(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 subject_id uuid REFERENCES subjects(id) ON DELETE SET NULL,
 stage text NOT NULL DEFAULT '' CHECK(char_length(stage)<=60),
 unit text NOT NULL DEFAULT '' CHECK(char_length(unit)<=100),
 difficulty text NOT NULL DEFAULT 'medium' CHECK(difficulty IN('easy','medium','hard')),
 question jsonb NOT NULL CHECK(private.quiz_valid(jsonb_build_array(question))),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX question_bank_workspace ON question_bank(workspace_id, created_at DESC);
ALTER TABLE question_bank ENABLE ROW LEVEL SECURITY;ALTER TABLE question_bank FORCE ROW LEVEL SECURITY;
CREATE POLICY quiz_scope ON question_bank TO teacherpro_quiz USING(true) WITH CHECK(true);
GRANT SELECT, INSERT, DELETE ON question_bank TO teacherpro_quiz;

-- q: {subjectId?, stage?, unit?, difficulty?, search?} — newest first, at most 300.
CREATE FUNCTION private.bank_list(wid uuid,q jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE term text:=lower(btrim(COALESCE(q->>'search','')));BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF jsonb_typeof(q)<>'object' OR char_length(term)>100 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 RETURN jsonb_build_object('enabled',private.plan_feature(wid,'exam_designer'),
  'stages',(SELECT COALESCE(jsonb_agg(DISTINCT stage),'[]') FROM question_bank WHERE workspace_id=wid AND stage<>''),
  'units',(SELECT COALESCE(jsonb_agg(DISTINCT unit),'[]') FROM question_bank WHERE workspace_id=wid AND unit<>''),
  'items',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',b.id,'subjectId',b.subject_id,'stage',b.stage,'unit',b.unit,'difficulty',b.difficulty,'question',b.question,'createdAt',b.created_at) ORDER BY b.created_at DESC),'[]')
   FROM (SELECT * FROM question_bank b WHERE b.workspace_id=wid
     AND (NULLIF(q->>'subjectId','') IS NULL OR b.subject_id=(q->>'subjectId')::uuid)
     AND (COALESCE(q->>'stage','')='' OR b.stage=q->>'stage')
     AND (COALESCE(q->>'unit','')='' OR b.unit=q->>'unit')
     AND (COALESCE(q->>'difficulty','')='' OR b.difficulty=q->>'difficulty')
     AND (term='' OR strpos(lower(b.question->>'text'),term)>0)
     ORDER BY b.created_at DESC LIMIT 300) b));
END $$;
-- cmd: {workspaceId, action: 'bank.save', items: [{question, subjectId?, stage, unit, difficulty}] (1–100)} | {workspaceId, action: 'bank.delete', id}
CREATE FUNCTION private.bank_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE wid uuid;it jsonb;n integer:=0;rid uuid;BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 BEGIN wid:=(cmd->>'workspaceId')::uuid;EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 IF wid IS NULL OR NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF NOT private.plan_feature(wid,'exam_designer') THEN RAISE EXCEPTION 'FEATURE_NOT_IN_PLAN';END IF;
 IF cmd->>'action'='bank.save' THEN
  IF jsonb_typeof(cmd->'items')<>'array' OR jsonb_array_length(cmd->'items') NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF (SELECT count(*) FROM question_bank WHERE workspace_id=wid)+jsonb_array_length(cmd->'items')>5000 THEN RAISE EXCEPTION 'ENTITLEMENT_LIMIT';END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(cmd->'items') LOOP
   IF NULLIF(it->>'subjectId','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM subjects WHERE id=(it->>'subjectId')::uuid AND workspace_id=wid) THEN RAISE EXCEPTION 'INVALID_SUBJECT';END IF;
   BEGIN
    INSERT INTO question_bank(workspace_id,subject_id,stage,unit,difficulty,question)
    VALUES(wid,NULLIF(it->>'subjectId','')::uuid,btrim(COALESCE(it->>'stage','')),btrim(COALESCE(it->>'unit','')),COALESCE(it->>'difficulty','medium'),it->'question');
   EXCEPTION WHEN check_violation OR not_null_violation OR invalid_text_representation THEN RAISE EXCEPTION 'INVALID_QUESTIONS';END;
   n:=n+1;
  END LOOP;
  RETURN jsonb_build_object('saved',n);
 ELSIF cmd->>'action'='bank.delete' THEN
  DELETE FROM question_bank WHERE workspace_id=wid AND id=(cmd->>'id')::uuid RETURNING id INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
  RETURN jsonb_build_object('id',rid);
 END IF;
 RAISE EXCEPTION 'INVALID_INPUT';
END $$;
-- Erasing a school (private.erase_workspace: status «archived», school name «محذوفة») also removes its bank and quizzes.
CREATE FUNCTION private.bank_erase() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
BEGIN
 DELETE FROM question_bank WHERE workspace_id=NEW.id;
 DELETE FROM quiz_attempts WHERE workspace_id=NEW.id;
 DELETE FROM quizzes WHERE workspace_id=NEW.id;
 RETURN NULL;
END $$;
CREATE TRIGGER bank_erase AFTER UPDATE OF status ON workspaces FOR EACH ROW WHEN (NEW.status='archived' AND NEW.school_name='محذوفة' AND OLD.status IS DISTINCT FROM 'archived') EXECUTE FUNCTION private.bank_erase();

DO $$DECLARE f text;BEGIN FOREACH f IN ARRAY ARRAY['bank_list(uuid,jsonb)','bank_mutate(jsonb)','bank_erase()'] LOOP
 EXECUTE format('ALTER FUNCTION private.%s OWNER TO teacherpro_quiz',f);
 EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC',f);
END LOOP;END $$;
GRANT EXECUTE ON FUNCTION private.bank_list(uuid,jsonb), private.bank_mutate(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_quiz;
REVOKE teacherpro_quiz, teacherpro_guard FROM CURRENT_USER;

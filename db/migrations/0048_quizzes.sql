-- Phase 4 of the 2026-11 plan: online quizzes. A teacher with the exam feature (EXAMS, PRO or the trial) writes a quiz
-- for one section (multiple choice, true/false, short answer, essay), opens it and shares its link or QR code. Students
-- need no account and pay nothing: a student types their name (owner decision 2026-11-01), answers, and submits once;
-- objective questions are marked at once, essays by the teacher. The typed name is matched to the section roster when it
-- is unambiguous, so the teacher sees which student it was; anything else is flagged for the teacher.
-- Answers never leave the server before submission. Attempts are resumed with a secret kept on the student's device.
-- Rollback: drop the quiz functions, the tables quiz_attempts and quizzes, and the role teacherpro_quiz.
CREATE ROLE teacherpro_quiz NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_quiz, teacherpro_guard TO CURRENT_USER;
GRANT USAGE, CREATE ON SCHEMA private TO teacherpro_quiz;
GRANT USAGE ON SCHEMA public TO teacherpro_quiz;
GRANT EXECUTE ON FUNCTION private.actor_id(), private.is_member(uuid) TO teacherpro_quiz;

CREATE TABLE quizzes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 section_id uuid NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
 subject_id uuid REFERENCES subjects(id) ON DELETE SET NULL,
 title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 150),
 instructions text NOT NULL DEFAULT '' CHECK(char_length(instructions)<=1000),
 -- [{id, type: mcq|tf|short|essay, text, points, choices?: [{id, text}], answer?}] — validated by private.quiz_valid.
 questions jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(questions)='array' AND octet_length(questions::text)<=200000),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN('draft','open','closed')),
 opens_at timestamptz,
 closes_at timestamptz,
 time_limit_minutes integer CHECK(time_limit_minutes IS NULL OR time_limit_minutes BETWEEN 1 AND 300),
 attempts_allowed integer NOT NULL DEFAULT 1 CHECK(attempts_allowed BETWEEN 1 AND 5),
 shuffle boolean NOT NULL DEFAULT false,
 show_score boolean NOT NULL DEFAULT true,
 -- The public link: /q/<token>. Random, unguessable, replaced when the teacher asks.
 token text NOT NULL UNIQUE DEFAULT left(replace(gen_random_uuid()::text,'-',''),24) CHECK(token ~ '^[0-9a-f]{24}$'),
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(closes_at IS NULL OR opens_at IS NULL OR closes_at>opens_at)
);
CREATE INDEX quizzes_workspace ON quizzes(workspace_id, created_at DESC);
CREATE TABLE quiz_attempts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 quiz_id uuid NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 student_name text NOT NULL CHECK(char_length(student_name) BETWEEN 2 AND 100),
 name_key text NOT NULL,
 enrollment_id uuid REFERENCES student_enrollments(id) ON DELETE SET NULL,
 secret_hash text NOT NULL CHECK(secret_hash ~ '^[0-9a-f]{64}$'),
 answers jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(answers)='object' AND octet_length(answers::text)<=100000),
 -- Per question: points awarded (objective at submission, essays by the teacher).
 marks jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(marks)='object'),
 score numeric,
 max_score numeric,
 status text NOT NULL DEFAULT 'in_progress' CHECK(status IN('in_progress','submitted','graded')),
 started_at timestamptz NOT NULL DEFAULT now(),
 deadline timestamptz,
 submitted_at timestamptz,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0)
);
CREATE INDEX quiz_attempts_quiz ON quiz_attempts(quiz_id, started_at);
CREATE INDEX quiz_attempts_name ON quiz_attempts(quiz_id, name_key);
DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['quizzes','quiz_attempts'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY quiz_scope ON public.%I TO teacherpro_quiz USING(true) WITH CHECK(true)',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO teacherpro_quiz',t);
END LOOP;END $$;
GRANT SELECT ON sections, classes, subjects, students, student_enrollments, subscriptions, plan_features, workspaces TO teacherpro_quiz;
CREATE POLICY quiz_read ON sections FOR SELECT TO teacherpro_quiz USING(true);
CREATE POLICY quiz_read ON classes FOR SELECT TO teacherpro_quiz USING(true);
CREATE POLICY quiz_read ON subjects FOR SELECT TO teacherpro_quiz USING(true);
CREATE POLICY quiz_read ON students FOR SELECT TO teacherpro_quiz USING(true);
CREATE POLICY quiz_read ON student_enrollments FOR SELECT TO teacherpro_quiz USING(true);
CREATE POLICY quiz_read ON subscriptions FOR SELECT TO teacherpro_quiz USING(true);
CREATE POLICY quiz_read ON plan_features FOR SELECT TO teacherpro_quiz USING(true);
CREATE POLICY quiz_read ON workspaces FOR SELECT TO teacherpro_quiz USING(true);
GRANT EXECUTE ON FUNCTION private.plan_feature(uuid,text) TO teacherpro_quiz;

-- A name compared loosely: spaces collapsed, Arabic letter variants unified, lower case.
CREATE FUNCTION private.quiz_name_key(n text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT lower(translate(regexp_replace(btrim(COALESCE(n,'')),'\s+',' ','g'),'أإآٱةىـ','اااايه'))
$$;
-- The questions are well formed: unique ids, known types, sensible points, choices and answers that fit the type.
CREATE FUNCTION private.quiz_valid(q jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE x jsonb;ids text[]:='{}';c jsonb;cids text[];BEGIN
 IF jsonb_typeof(q)<>'array' OR jsonb_array_length(q)>100 THEN RETURN false;END IF;
 FOR x IN SELECT * FROM jsonb_array_elements(q) LOOP
  IF jsonb_typeof(x)<>'object' OR COALESCE(x->>'id','') !~ '^[A-Za-z0-9_-]{1,40}$' OR x->>'id'=ANY(ids) THEN RETURN false;END IF;
  ids:=ids||(x->>'id');
  IF x->>'type' NOT IN('mcq','tf','short','essay') OR char_length(COALESCE(x->>'text',''))NOT BETWEEN 1 AND 4000 THEN RETURN false;END IF;
  IF jsonb_typeof(x->'points')<>'number' OR (x->>'points')::numeric<=0 OR (x->>'points')::numeric>100 THEN RETURN false;END IF;
  IF x->>'type'='mcq' THEN
   IF jsonb_typeof(x->'choices')<>'array' OR jsonb_array_length(x->'choices') NOT BETWEEN 2 AND 8 THEN RETURN false;END IF;
   cids:='{}';
   FOR c IN SELECT * FROM jsonb_array_elements(x->'choices') LOOP
    IF COALESCE(c->>'id','') !~ '^[A-Za-z0-9_-]{1,40}$' OR c->>'id'=ANY(cids) OR char_length(COALESCE(c->>'text','')) NOT BETWEEN 1 AND 1000 THEN RETURN false;END IF;
    cids:=cids||(c->>'id');
   END LOOP;
   IF NOT (x->>'answer')=ANY(cids) THEN RETURN false;END IF;
  ELSIF x->>'type'='tf' THEN
   IF jsonb_typeof(x->'answer')<>'boolean' THEN RETURN false;END IF;
  ELSIF x->>'type'='short' THEN
   IF jsonb_typeof(x->'answer')<>'array' OR jsonb_array_length(x->'answer') NOT BETWEEN 1 AND 10
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(x->'answer') a WHERE jsonb_typeof(a)<>'string' OR char_length(a#>>'{}') NOT BETWEEN 1 AND 200) THEN RETURN false;END IF;
  END IF;
 END LOOP;
 RETURN true;
END $$;
ALTER TABLE quizzes ADD CONSTRAINT quiz_questions_valid CHECK(private.quiz_valid(questions));
-- What a student sees: no answers.
CREATE FUNCTION private.quiz_public_questions(q jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT COALESCE(jsonb_agg(x-'answer' ORDER BY n),'[]') FROM jsonb_array_elements(q) WITH ORDINALITY t(x,n)
$$;
-- Marks objective answers; essays get null until the teacher marks them.
CREATE FUNCTION private.quiz_mark(q jsonb,answers jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,private AS $$
 SELECT COALESCE(jsonb_object_agg(x->>'id',
  CASE x->>'type'
   WHEN 'essay' THEN 'null'::jsonb
   WHEN 'mcq' THEN to_jsonb(CASE WHEN answers->>(x->>'id')=x->>'answer' THEN (x->>'points')::numeric ELSE 0 END)
   WHEN 'tf' THEN to_jsonb(CASE WHEN answers->(x->>'id')=x->'answer' THEN (x->>'points')::numeric ELSE 0 END)
   ELSE to_jsonb(CASE WHEN EXISTS(SELECT 1 FROM jsonb_array_elements_text(x->'answer') a WHERE private.quiz_name_key(a)=private.quiz_name_key(answers->>(x->>'id'))) THEN (x->>'points')::numeric ELSE 0 END)
  END),'{}') FROM jsonb_array_elements(q) x
$$;
CREATE FUNCTION private.quiz_total(q jsonb) RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT COALESCE(sum((x->>'points')::numeric),0) FROM jsonb_array_elements(q) x
$$;
-- Score so far: marked points; null while any essay waits for the teacher.
CREATE FUNCTION private.quiz_score(marks jsonb) RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM jsonb_each(marks) e WHERE jsonb_typeof(e.value)='null') THEN NULL ELSE COALESCE(sum((e.value#>>'{}')::numeric),0) END FROM jsonb_each(marks) e
$$;
CREATE FUNCTION private.quiz_is_open(z quizzes) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT z.status='open' AND (z.opens_at IS NULL OR z.opens_at<=now()) AND (z.closes_at IS NULL OR z.closes_at>now())
$$;

-- ---------- the teacher ----------
CREATE FUNCTION private.quiz_row(z quizzes) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('id',z.id,'sectionId',z.section_id,'subjectId',z.subject_id,'title',z.title,'instructions',z.instructions,
  'questions',z.questions,'status',z.status,'opensAt',z.opens_at,'closesAt',z.closes_at,'timeLimit',z.time_limit_minutes,
  'attemptsAllowed',z.attempts_allowed,'shuffle',z.shuffle,'showScore',z.show_score,'token',z.token,'version',z.version,
  'createdAt',z.created_at,'open',private.quiz_is_open(z),
  'attempts',(SELECT count(*) FROM quiz_attempts a WHERE a.quiz_id=z.id AND a.status<>'in_progress'),
  'toGrade',(SELECT count(*) FROM quiz_attempts a WHERE a.quiz_id=z.id AND a.status='submitted'))
$$;
CREATE FUNCTION private.quiz_snapshot(wid uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.is_member(wid) THEN RETURN NULL;END IF;
 RETURN jsonb_build_object('enabled',private.plan_feature(wid,'exam_designer'),
  'quizzes',(SELECT COALESCE(jsonb_agg(private.quiz_row(z) ORDER BY z.created_at DESC),'[]') FROM quizzes z WHERE z.workspace_id=wid));
END $$;
-- cmd: {workspaceId, operationId, action, …}
--  quiz.save {id?, baseVersion?, sectionId, subjectId?, title, instructions, questions, opensAt?, closesAt?, timeLimit?, attemptsAllowed, shuffle, showScore}
--  quiz.status {id, baseVersion, status: draft|open|closed}; quiz.relink {id, baseVersion}; quiz.delete {id}
--  attempt.mark {attemptId, baseVersion, marks: {questionId: points}} — the teacher marks essays (or corrects a mark)
CREATE FUNCTION private.quiz_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid;act text:=cmd->>'action';z quizzes;a quiz_attempts;rid uuid;m jsonb;k text;v jsonb;q jsonb;BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 BEGIN wid:=(cmd->>'workspaceId')::uuid;PERFORM (cmd->>'operationId')::uuid;EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 IF wid IS NULL OR NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 -- Writing quizzes is part of the exam feature; marking what students already sent stays possible on any plan.
 IF act<>'attempt.mark' AND NOT private.plan_feature(wid,'exam_designer') THEN RAISE EXCEPTION 'FEATURE_NOT_IN_PLAN';END IF;
 IF act='quiz.save' THEN
  IF cmd-ARRAY['action','workspaceId','operationId','id','baseVersion','sectionId','subjectId','title','instructions','questions','opensAt','closesAt','timeLimit','attemptsAllowed','shuffle','showScore']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF NOT EXISTS(SELECT 1 FROM sections x JOIN classes c ON c.id=x.class_id WHERE x.id=(cmd->>'sectionId')::uuid AND x.workspace_id=wid AND x.archived_at IS NULL AND c.archived_at IS NULL) THEN RAISE EXCEPTION 'INVALID_PLACEMENT';END IF;
  IF NULLIF(cmd->>'subjectId','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM subjects WHERE id=(cmd->>'subjectId')::uuid AND workspace_id=wid) THEN RAISE EXCEPTION 'INVALID_SUBJECT';END IF;
  IF NOT private.quiz_valid(cmd->'questions') THEN RAISE EXCEPTION 'INVALID_QUESTIONS';END IF;
  IF cmd ? 'id' AND NULLIF(cmd->>'id','') IS NOT NULL THEN
   SELECT * INTO z FROM quizzes WHERE id=(cmd->>'id')::uuid AND workspace_id=wid FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
   IF z.version IS DISTINCT FROM (cmd->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
   -- Once students answered, the questions stay as they were answered (marks depend on them).
   IF z.questions<>cmd->'questions' AND EXISTS(SELECT 1 FROM quiz_attempts WHERE quiz_id=z.id) THEN RAISE EXCEPTION 'QUIZ_ANSWERED';END IF;
  END IF;
  BEGIN
   INSERT INTO quizzes(id,workspace_id,section_id,subject_id,title,instructions,questions,opens_at,closes_at,time_limit_minutes,attempts_allowed,shuffle,show_score)
   VALUES(COALESCE(z.id,gen_random_uuid()),wid,(cmd->>'sectionId')::uuid,NULLIF(cmd->>'subjectId','')::uuid,btrim(cmd->>'title'),btrim(COALESCE(cmd->>'instructions','')),cmd->'questions',
    NULLIF(cmd->>'opensAt','')::timestamptz,NULLIF(cmd->>'closesAt','')::timestamptz,NULLIF(cmd->>'timeLimit','')::integer,COALESCE((cmd->>'attemptsAllowed')::integer,1),
    COALESCE((cmd->>'shuffle')::boolean,false),COALESCE((cmd->>'showScore')::boolean,true))
   ON CONFLICT(id) DO UPDATE SET section_id=excluded.section_id,subject_id=excluded.subject_id,title=excluded.title,instructions=excluded.instructions,questions=excluded.questions,
    opens_at=excluded.opens_at,closes_at=excluded.closes_at,time_limit_minutes=excluded.time_limit_minutes,attempts_allowed=excluded.attempts_allowed,shuffle=excluded.shuffle,
    show_score=excluded.show_score,version=quizzes.version+1,updated_at=now()
   RETURNING id INTO rid;
  EXCEPTION WHEN check_violation OR not_null_violation OR invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 ELSIF act IN('quiz.status','quiz.relink','quiz.delete') THEN
  SELECT * INTO z FROM quizzes WHERE id=(cmd->>'id')::uuid AND workspace_id=wid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
  IF act<>'quiz.delete' AND z.version IS DISTINCT FROM (cmd->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
  rid:=z.id;
  IF act='quiz.status' THEN
   IF cmd->>'status' NOT IN('draft','open','closed') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
   IF cmd->>'status'='open' AND jsonb_array_length(z.questions)=0 THEN RAISE EXCEPTION 'INVALID_QUESTIONS';END IF;
   UPDATE quizzes SET status=cmd->>'status',version=version+1,updated_at=now() WHERE id=z.id;
  ELSIF act='quiz.relink' THEN
   UPDATE quizzes SET token=left(replace(gen_random_uuid()::text,'-',''),24),version=version+1,updated_at=now() WHERE id=z.id;
  ELSE
   DELETE FROM quizzes WHERE id=z.id;
  END IF;
 ELSIF act='attempt.mark' THEN
  SELECT * INTO a FROM quiz_attempts WHERE id=(cmd->>'attemptId')::uuid AND workspace_id=wid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
  IF a.version IS DISTINCT FROM (cmd->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
  IF a.status='in_progress' THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
  SELECT questions INTO q FROM quizzes WHERE id=a.quiz_id;
  m:=a.marks;
  IF jsonb_typeof(cmd->'marks')<>'object' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  FOR k,v IN SELECT * FROM jsonb_each(cmd->'marks') LOOP
   IF NOT m ? k OR jsonb_typeof(v)<>'number' OR (v#>>'{}')::numeric<0
    OR (v#>>'{}')::numeric>(SELECT (x->>'points')::numeric FROM jsonb_array_elements(q) x WHERE x->>'id'=k) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
   m:=jsonb_set(m,ARRAY[k],v);
  END LOOP;
  UPDATE quiz_attempts SET marks=m,score=private.quiz_score(m),status=CASE WHEN private.quiz_score(m) IS NULL THEN 'submitted' ELSE 'graded' END,version=version+1 WHERE id=a.id;
  rid:=a.id;
 ELSE RAISE EXCEPTION 'INVALID_INPUT';
 END IF;
 RETURN jsonb_build_object('id',rid);
END $$;
-- Every submitted attempt of a quiz, with answers and marks, and how each question went (members only).
CREATE FUNCTION private.quiz_results(wid uuid,qid uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE z quizzes;BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 SELECT * INTO z FROM quizzes WHERE id=qid AND workspace_id=wid;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 RETURN jsonb_build_object('quiz',private.quiz_row(z),
  'attempts',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',a.id,'name',a.student_name,'enrollmentId',a.enrollment_id,
    'student',(SELECT s.name FROM student_enrollments e JOIN students s ON s.id=e.student_id WHERE e.id=a.enrollment_id),
    'answers',a.answers,'marks',a.marks,'score',a.score,'maxScore',a.max_score,'status',a.status,'startedAt',a.started_at,'submittedAt',a.submitted_at,'version',a.version)
   ORDER BY a.submitted_at),'[]') FROM quiz_attempts a WHERE a.quiz_id=z.id AND a.status<>'in_progress'),
  'roster',(SELECT COALESCE(jsonb_agg(jsonb_build_object('enrollmentId',e.id,'name',s.name) ORDER BY s.name),'[]') FROM student_enrollments e JOIN students s ON s.id=e.student_id
    WHERE e.workspace_id=wid AND e.section_id=z.section_id AND e.status='active'));
END $$;

-- ---------- the student (no account; called with no actor) ----------
-- The quiz behind a link, without answers. Null when the link is unknown.
CREATE FUNCTION private.quiz_public(tok text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE z quizzes;BEGIN
 IF tok IS NULL OR tok !~ '^[0-9a-f]{24}$' THEN RETURN NULL;END IF;
 SELECT * INTO z FROM quizzes WHERE token=tok;
 IF NOT FOUND OR z.status='draft' THEN RETURN NULL;END IF;
 RETURN jsonb_build_object('title',z.title,'instructions',z.instructions,'open',private.quiz_is_open(z),'closesAt',z.closes_at,
  'timeLimit',z.time_limit_minutes,'shuffle',z.shuffle,'count',jsonb_array_length(z.questions),'total',private.quiz_total(z.questions),
  'school',(SELECT w.school_name FROM workspaces w WHERE w.id=z.workspace_id),
  'subject',(SELECT s.name FROM subjects s WHERE s.id=z.subject_id),
  'section',(SELECT c.name||' · '||x.name FROM sections x JOIN classes c ON c.id=x.class_id WHERE x.id=z.section_id));
END $$;
-- Starts an attempt for a typed name and returns its id, the questions and the secret that resumes it on this device.
CREATE FUNCTION private.quiz_start(tok text,name text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE z quizzes;key text:=private.quiz_name_key(name);secret text:=left(replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),48);aid uuid;enr uuid;n integer;BEGIN
 IF tok IS NULL OR tok !~ '^[0-9a-f]{24}$' OR char_length(btrim(COALESCE(name,''))) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 SELECT * INTO z FROM quizzes WHERE token=tok FOR UPDATE;
 IF NOT FOUND OR z.status='draft' THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF NOT private.quiz_is_open(z) THEN RAISE EXCEPTION 'QUIZ_CLOSED';END IF;
 SELECT count(*) INTO n FROM quiz_attempts WHERE quiz_id=z.id AND name_key=key;
 IF n>=z.attempts_allowed THEN RAISE EXCEPTION 'NO_ATTEMPTS_LEFT';END IF;
 IF (SELECT count(*) FROM quiz_attempts WHERE quiz_id=z.id)>=2000 THEN RAISE EXCEPTION 'QUIZ_FULL';END IF;
 -- The roster student with exactly this name, if there is exactly one.
 SELECT CASE WHEN count(*)=1 THEN (array_agg(e.id))[1] END INTO enr FROM student_enrollments e JOIN students s ON s.id=e.student_id
  WHERE e.workspace_id=z.workspace_id AND e.section_id=z.section_id AND e.status='active' AND private.quiz_name_key(s.name)=key;
 INSERT INTO quiz_attempts(quiz_id,workspace_id,student_name,name_key,enrollment_id,secret_hash,deadline,max_score)
 VALUES(z.id,z.workspace_id,btrim(regexp_replace(name,'\s+',' ','g')),key,enr,encode(sha256(convert_to(secret,'UTF8')),'hex'),
  CASE WHEN z.time_limit_minutes IS NOT NULL THEN LEAST(now()+make_interval(mins=>z.time_limit_minutes),COALESCE(z.closes_at,'infinity')) ELSE z.closes_at END,
  private.quiz_total(z.questions))
 RETURNING id INTO aid;
 RETURN jsonb_build_object('attemptId',aid,'secret',secret,'questions',private.quiz_public_questions(z.questions),
  'deadline',(SELECT deadline FROM quiz_attempts WHERE id=aid),'attempt',n+1,'attemptsAllowed',z.attempts_allowed);
END $$;
CREATE FUNCTION private.quiz_attempt_of(aid uuid,secret text) RETURNS quiz_attempts LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE a quiz_attempts;BEGIN
 IF aid IS NULL OR secret IS NULL OR secret !~ '^[0-9a-f]{48}$' THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 SELECT * INTO a FROM quiz_attempts WHERE id=aid FOR UPDATE;
 IF NOT FOUND OR a.secret_hash<>encode(sha256(convert_to(secret,'UTF8')),'hex') THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 RETURN a;
END $$;
-- Resumes an attempt on the same device (after a reload or a lost connection).
CREATE FUNCTION private.quiz_resume(aid uuid,secret text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE a quiz_attempts:=private.quiz_attempt_of(aid,secret);z quizzes;BEGIN
 SELECT * INTO z FROM quizzes WHERE id=a.quiz_id;
 RETURN jsonb_build_object('attemptId',a.id,'status',a.status,'answers',a.answers,'deadline',a.deadline,'questions',private.quiz_public_questions(z.questions),
  'score',CASE WHEN z.show_score AND a.status<>'in_progress' THEN a.score END,'maxScore',a.max_score);
END $$;
-- Saves answers while the student works (only before the deadline). answers: {questionId: choiceId | true/false | text}.
CREATE FUNCTION private.quiz_save(aid uuid,secret text,answers jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE a quiz_attempts:=private.quiz_attempt_of(aid,secret);BEGIN
 IF a.status<>'in_progress' THEN RAISE EXCEPTION 'ALREADY_SUBMITTED';END IF;
 IF a.deadline IS NOT NULL AND now()>a.deadline+interval '30 seconds' THEN RAISE EXCEPTION 'TIME_UP';END IF;
 IF jsonb_typeof(answers)<>'object' OR octet_length(answers::text)>100000
  OR EXISTS(SELECT 1 FROM jsonb_each(answers) e WHERE jsonb_typeof(e.value) NOT IN('string','boolean') OR char_length(e.value#>>'{}')>4000) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 UPDATE quiz_attempts SET answers=quiz_save.answers,version=version+1 WHERE id=a.id;
 RETURN jsonb_build_object('saved',true);
END $$;
-- Submits once: a repeated submit returns the same result. Answers sent after the deadline are not taken; the last saved
-- ones are marked.
CREATE FUNCTION private.quiz_submit(aid uuid,secret text,answers jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE a quiz_attempts:=private.quiz_attempt_of(aid,secret);z quizzes;ans jsonb;m jsonb;BEGIN
 SELECT * INTO z FROM quizzes WHERE id=a.quiz_id;
 IF a.status='in_progress' THEN
  ans:=a.answers;
  IF answers IS NOT NULL AND (a.deadline IS NULL OR now()<=a.deadline+interval '30 seconds') THEN
   IF jsonb_typeof(answers)<>'object' OR octet_length(answers::text)>100000
    OR EXISTS(SELECT 1 FROM jsonb_each(answers) e WHERE jsonb_typeof(e.value) NOT IN('string','boolean') OR char_length(e.value#>>'{}')>4000) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
   ans:=answers;
  END IF;
  m:=private.quiz_mark(z.questions,ans);
  UPDATE quiz_attempts SET answers=ans,marks=m,score=private.quiz_score(m),status=CASE WHEN private.quiz_score(m) IS NULL THEN 'submitted' ELSE 'graded' END,
   submitted_at=clock_timestamp(),version=version+1 WHERE id=a.id RETURNING * INTO a;
 END IF;
 RETURN jsonb_build_object('status',a.status,'score',CASE WHEN z.show_score THEN a.score END,'maxScore',a.max_score,'showScore',z.show_score);
END $$;

DO $$DECLARE f text;BEGIN FOREACH f IN ARRAY ARRAY['quiz_row(quizzes)','quiz_snapshot(uuid)','quiz_mutate(jsonb)','quiz_results(uuid,uuid)','quiz_public(text)','quiz_start(text,text)',
  'quiz_attempt_of(uuid,text)','quiz_resume(uuid,text)','quiz_save(uuid,text,jsonb)','quiz_submit(uuid,text,jsonb)','quiz_name_key(text)','quiz_valid(jsonb)','quiz_public_questions(jsonb)',
  'quiz_mark(jsonb,jsonb)','quiz_total(jsonb)','quiz_score(jsonb)','quiz_is_open(quizzes)'] LOOP
 EXECUTE format('ALTER FUNCTION private.%s OWNER TO teacherpro_quiz',f);
 EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC',f);
END LOOP;END $$;
GRANT EXECUTE ON FUNCTION private.quiz_snapshot(uuid), private.quiz_mutate(jsonb), private.quiz_results(uuid,uuid), private.quiz_public(text),
 private.quiz_start(text,text), private.quiz_resume(uuid,text), private.quiz_save(uuid,text,jsonb), private.quiz_submit(uuid,text,jsonb) TO teacherpro_app;
-- The table check calls the validator as whoever writes the table.
GRANT EXECUTE ON FUNCTION private.quiz_valid(jsonb) TO PUBLIC;
REVOKE CREATE ON SCHEMA private FROM teacherpro_quiz;
REVOKE teacherpro_quiz, teacherpro_guard FROM CURRENT_USER;

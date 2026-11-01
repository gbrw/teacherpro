-- Phase 3 of the 2026-11 plan: every change to a grade is recorded (who, when, old and new score), whether it was made
-- online, offline or in bulk, because the triggers sit on the two score tables themselves. The teacher reads the history
-- of a grade book in the grade sheet. Rows are never edited; they are removed with the school (erasure) or the account.
-- Rollback: drop the triggers grade_history on grades and dated_scores, the trigger grade_history_erase, the functions
-- private.grade_change_log, private.grade_history_capture, private.grade_history and private.grade_history_erase, the
-- table grade_changes and the role teacherpro_gradelog.
CREATE ROLE teacherpro_gradelog NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_gradelog, teacherpro_guard TO CURRENT_USER;
GRANT USAGE, CREATE ON SCHEMA private TO teacherpro_gradelog;
GRANT USAGE ON SCHEMA public TO teacherpro_gradelog;
GRANT EXECUTE ON FUNCTION private.actor_id(), private.is_member(uuid) TO teacherpro_gradelog;

CREATE TABLE grade_changes(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 book_id uuid NOT NULL,
 column_id uuid NOT NULL,
 enrollment_id uuid NOT NULL,
 -- Set for daily/monthly scores of one day (dated_scores); null for a book cell (grades).
 day date,
 old_score numeric,
 new_score numeric,
 actor_id uuid REFERENCES profiles(id),
 changed_at timestamptz NOT NULL DEFAULT now(),
 CHECK(old_score IS DISTINCT FROM new_score)
);
CREATE INDEX grade_changes_book ON grade_changes(workspace_id, book_id, changed_at DESC);
CREATE INDEX grade_changes_cell ON grade_changes(enrollment_id, column_id);
ALTER TABLE grade_changes ENABLE ROW LEVEL SECURITY;ALTER TABLE grade_changes FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON grade_changes TO teacherpro_gradelog;
CREATE POLICY gradelog_scope ON grade_changes TO teacherpro_gradelog USING(true) WITH CHECK(true);
GRANT SELECT ON grade_columns, grade_books, student_enrollments, students, profiles TO teacherpro_gradelog;
CREATE POLICY gradelog_read ON grade_columns FOR SELECT TO teacherpro_gradelog USING(true);
CREATE POLICY gradelog_read ON grade_books FOR SELECT TO teacherpro_gradelog USING(true);
CREATE POLICY gradelog_read ON student_enrollments FOR SELECT TO teacherpro_gradelog USING(true);
CREATE POLICY gradelog_read ON students FOR SELECT TO teacherpro_gradelog USING(true);
CREATE POLICY gradelog_read ON profiles FOR SELECT TO teacherpro_gradelog USING(true);

-- Writes one history row (definer, so any writing role can log without reading or touching the table itself).
CREATE FUNCTION private.grade_change_log(wid uuid,book uuid,col uuid,enr uuid,d date,before numeric,after numeric) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 INSERT INTO grade_changes(workspace_id,book_id,column_id,enrollment_id,day,old_score,new_score,actor_id)
 SELECT wid,book,col,enr,d,before,after,a FROM (SELECT private.actor_id() a) x
 WHERE before IS DISTINCT FROM after AND (a IS NULL OR EXISTS(SELECT 1 FROM profiles WHERE id=a))
$$;
-- Runs as the writing role, so erasure, permanent deletion and the year rollover (which move or remove data, not marks)
-- are recognised and not logged.
CREATE FUNCTION private.grade_history_capture() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,private AS $$
DECLARE r record;d date;BEGIN
 IF current_user IN('teacherpro_erasure','teacherpro_deletion','teacherpro_rollover') THEN RETURN NULL;END IF;
 r:=CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
 d:=(to_jsonb(r)->>'day')::date;
 PERFORM private.grade_change_log(r.workspace_id,r.book_id,r.column_id,r.enrollment_id,d,
  CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.score END,
  CASE WHEN TG_OP='DELETE' THEN NULL ELSE NEW.score END);
 RETURN NULL;
END $$;
CREATE TRIGGER grade_history AFTER INSERT OR UPDATE OF score OR DELETE ON grades FOR EACH ROW EXECUTE FUNCTION private.grade_history_capture();
CREATE TRIGGER grade_history AFTER INSERT OR UPDATE OF score OR DELETE ON dated_scores FOR EACH ROW EXECUTE FUNCTION private.grade_history_capture();

-- The latest changes of one grade book, newest first (members only). Optional filters: one student, one column.
CREATE FUNCTION private.grade_history(wid uuid,book uuid,enr uuid,col uuid,lim integer) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF NOT EXISTS(SELECT 1 FROM grade_books WHERE workspace_id=wid AND id=book) THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',g.id,'at',g.changed_at,'day',g.day,'before',g.old_score,'after',g.new_score,
   'enrollmentId',g.enrollment_id,'student',st.name,'columnId',g.column_id,'column',c.name,'by',p.full_name) ORDER BY g.changed_at DESC,g.id DESC),'[]')
  FROM (SELECT * FROM grade_changes WHERE workspace_id=wid AND book_id=book AND (enr IS NULL OR enrollment_id=enr) AND (col IS NULL OR column_id=col)
        ORDER BY changed_at DESC,id DESC LIMIT GREATEST(1,LEAST(COALESCE(lim,200),500))) g
  LEFT JOIN grade_columns c ON c.id=g.column_id
  LEFT JOIN student_enrollments e ON e.id=g.enrollment_id
  LEFT JOIN students st ON st.id=e.student_id
  LEFT JOIN profiles p ON p.id=g.actor_id);
END $$;
-- Erasing a school (private.erase_workspace: status «archived», school name «محذوفة») also removes its grade history.
CREATE FUNCTION private.grade_history_erase() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
BEGIN DELETE FROM grade_changes WHERE workspace_id=NEW.id;RETURN NULL;END $$;
CREATE TRIGGER grade_history_erase AFTER UPDATE OF status ON workspaces FOR EACH ROW WHEN (NEW.status='archived' AND NEW.school_name='محذوفة' AND OLD.status IS DISTINCT FROM 'archived') EXECUTE FUNCTION private.grade_history_erase();

DO $$DECLARE f text;BEGIN FOREACH f IN ARRAY ARRAY['grade_change_log(uuid,uuid,uuid,uuid,date,numeric,numeric)','grade_history(uuid,uuid,uuid,uuid,integer)','grade_history_erase()'] LOOP
 EXECUTE format('ALTER FUNCTION private.%s OWNER TO teacherpro_gradelog',f);
 EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC',f);
END LOOP;END $$;
-- The capture trigger runs as whichever internal role writes grades, so those roles may add a history row. The app role
-- never may: it could otherwise write a false history entry.
DO $$DECLARE r text;BEGIN FOR r IN SELECT rolname FROM pg_roles WHERE rolname LIKE 'teacherpro_%' AND rolname NOT IN('teacherpro_app','teacherpro_migrator') LOOP
 EXECUTE format('GRANT EXECUTE ON FUNCTION private.grade_change_log(uuid,uuid,uuid,uuid,date,numeric,numeric) TO %I',r);
END LOOP;END $$;
GRANT EXECUTE ON FUNCTION private.grade_history(uuid,uuid,uuid,uuid,integer) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_gradelog;
REVOKE teacherpro_gradelog, teacherpro_guard FROM CURRENT_USER;

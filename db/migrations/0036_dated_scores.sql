-- Daily and monthly follow-up grades by date, like the attendance register: a homework, activity or oral grade for a
-- school day (never Friday or Saturday), and a monthly grade for a month (kept on the 1st). Term and final-exam grades
-- stay in the grades table. Deleting a student, column or book takes its dated grades with it.
GRANT teacherpro_grades TO CURRENT_USER;GRANT CREATE ON SCHEMA private TO teacherpro_grades;
CREATE TABLE dated_scores(
 workspace_id uuid NOT NULL,academic_year_id uuid NOT NULL,class_id uuid NOT NULL,book_id uuid NOT NULL,column_id uuid NOT NULL,enrollment_id uuid NOT NULL,
 day date NOT NULL,score numeric NOT NULL CHECK(score>=0 AND score<=10000 AND score=round(score,2)),updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(enrollment_id,column_id,day),
 FOREIGN KEY(workspace_id,academic_year_id,class_id,book_id) REFERENCES grade_books(workspace_id,academic_year_id,class_id,id) ON DELETE CASCADE,
 FOREIGN KEY(workspace_id,book_id,column_id) REFERENCES grade_columns(workspace_id,book_id,id) ON DELETE CASCADE,
 FOREIGN KEY(workspace_id,academic_year_id,class_id,enrollment_id) REFERENCES student_enrollments(workspace_id,academic_year_id,class_id,id) ON DELETE CASCADE
);
CREATE INDEX dated_scores_book ON dated_scores(workspace_id,book_id,day);
ALTER TABLE dated_scores ENABLE ROW LEVEL SECURITY;ALTER TABLE dated_scores FORCE ROW LEVEL SECURITY;
CREATE POLICY member_read ON dated_scores FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id));
CREATE POLICY grade_scope ON dated_scores TO teacherpro_grades USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id));
GRANT SELECT ON dated_scores TO teacherpro_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON dated_scores TO teacherpro_grades;

-- cmd: {workspaceId, bookId, cells: [{enrollmentId, columnId, day, score|null}]}. An empty score clears the day.
CREATE FUNCTION private.dated_save(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid:=(cmd->>'workspaceId')::uuid;bid uuid:=(cmd->>'bookId')::uuid;book grade_books%ROWTYPE;yr academic_years%ROWTYPE;
 cell jsonb;eid uuid;colid uuid;d date;score_value numeric;col grade_columns%ROWTYPE;saved int:=0;seen text[]:=ARRAY[]::text[];key text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 PERFORM 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' FOR SHARE OF m,p;IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM workspaces WHERE id=wid AND status='active';IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp();IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 SELECT * INTO book FROM grade_books WHERE workspace_id=wid AND id=bid;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 SELECT y.* INTO yr FROM academic_years y JOIN classes c ON c.workspace_id=y.workspace_id AND c.academic_year_id=y.id
  WHERE y.workspace_id=wid AND y.id=book.academic_year_id AND y.status='open' AND c.id=book.class_id AND c.archived_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'YEAR_CLOSED';END IF;
 IF jsonb_typeof(cmd->'cells') IS DISTINCT FROM 'array' OR jsonb_array_length(cmd->'cells') NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 FOR cell IN SELECT value FROM jsonb_array_elements(cmd->'cells') LOOP
  eid:=(cell->>'enrollmentId')::uuid;colid:=(cell->>'columnId')::uuid;d:=(cell->>'day')::date;score_value:=(cell->>'score')::numeric;
  IF eid IS NULL OR colid IS NULL OR d IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  key:=eid::text||':'||colid::text||':'||d::text;IF key=ANY(seen) THEN RAISE EXCEPTION 'DUPLICATE_CELL';END IF;seen:=array_append(seen,key);
  SELECT * INTO col FROM grade_columns WHERE workspace_id=wid AND book_id=bid AND id=colid AND enabled AND archived_at IS NULL;
  IF NOT FOUND OR col.kind IN('first_term','mid_year','second_term','final_exam','second_round') THEN RAISE EXCEPTION 'INVALID_CELL';END IF;
  IF d<yr.starts_on OR d>yr.ends_on THEN RAISE EXCEPTION 'DATE_OUTSIDE_YEAR';END IF;
  IF col.kind='monthly' THEN IF extract(day FROM d)<>1 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  ELSIF extract(dow FROM d) IN(5,6) THEN RAISE EXCEPTION 'HOLIDAY';END IF;
  PERFORM 1 FROM student_enrollments WHERE workspace_id=wid AND academic_year_id=book.academic_year_id AND class_id=book.class_id AND id=eid;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_CELL';END IF;
  IF score_value IS NULL THEN
   DELETE FROM dated_scores WHERE workspace_id=wid AND enrollment_id=eid AND column_id=colid AND day=d;
  ELSE
   IF score_value<0 OR score_value>col.max_score OR score_value<>round(score_value,2) THEN RAISE EXCEPTION 'SCORE_RANGE';END IF;
   INSERT INTO dated_scores(workspace_id,academic_year_id,class_id,book_id,column_id,enrollment_id,day,score)
    VALUES(wid,book.academic_year_id,book.class_id,bid,colid,eid,d,score_value)
    ON CONFLICT(enrollment_id,column_id,day) DO UPDATE SET score=excluded.score,updated_at=now();
  END IF;
  saved:=saved+1;
 END LOOP;
 RETURN jsonb_build_object('saved',saved);
END $$;
ALTER FUNCTION private.dated_save(jsonb) OWNER TO teacherpro_grades;
REVOKE ALL ON FUNCTION private.dated_save(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.dated_save(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_grades;REVOKE teacherpro_grades FROM CURRENT_USER;

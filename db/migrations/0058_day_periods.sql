-- Periods per weekday: a school day can have its own number of lessons (Sunday 5, Monday 0, Tuesday 2 …).
-- day_periods[1..7] = Sunday … Saturday, each 0 to 12. NULL keeps the old single «periods» for every day.
-- «periods» stays as the largest day, so older pages still draw the whole grid.
-- The two functions belong to teacherpro_calendar; replacing them needs that role for the length of the migration.
GRANT teacherpro_calendar TO CURRENT_USER;

ALTER TABLE school_calendars ADD COLUMN day_periods smallint[]
 CHECK(day_periods IS NULL OR (cardinality(day_periods)=7 AND 0<=ALL(day_periods) AND 12>=ALL(day_periods)));

CREATE OR REPLACE FUNCTION private.calendar_snapshot(wid uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE c school_calendars;BEGIN
 IF private.actor_id() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT private.is_member(wid) THEN RETURN NULL;END IF;
 SELECT * INTO c FROM school_calendars WHERE workspace_id=wid;
 RETURN jsonb_build_object(
  'weekdays',to_jsonb(COALESCE(c.weekdays,'{0,1,2,3,4}'::smallint[])),
  'periods',COALESCE(c.periods,7),
  'dayPeriods',to_jsonb(c.day_periods),
  'version',COALESCE(c.version,0),
  'holidays',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',h.id,'name',h.name,'startsOn',h.starts_on,'endsOn',h.ends_on) ORDER BY h.starts_on),'[]') FROM school_holidays h WHERE h.workspace_id=wid),
  'slots',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'weekday',s.weekday,'period',s.period,'sectionId',s.section_id,'subjectId',s.subject_id,
     'startsAt',to_char(s.starts_at,'HH24:MI'),'endsAt',to_char(s.ends_at,'HH24:MI'),'note',s.note,'version',s.version) ORDER BY s.weekday,s.period),'[]')
   FROM timetable_slots s WHERE s.workspace_id=wid));
END $$;

-- days.save {weekdays[], periods, dayPeriods?[7], baseVersion}. With dayPeriods, «periods» becomes the largest day,
-- and a day cannot be shortened below a lesson already in the timetable (PERIOD_HAS_LESSONS).
-- slot.save refuses a period beyond its day's count.
CREATE OR REPLACE FUNCTION private.calendar_mutate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid;act text:=cmd->>'action';c school_calendars;days smallint[];per integer;rid uuid;
 sec uuid;subj uuid;t1 time;t2 time;dp smallint[];BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF jsonb_typeof(cmd)<>'object' OR cmd->>'workspaceId' IS NULL OR cmd->>'operationId' IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 BEGIN wid:=(cmd->>'workspaceId')::uuid;PERFORM (cmd->>'operationId')::uuid;EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 IF NOT private.is_member(wid) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM 1 FROM subscriptions WHERE workspace_id=wid AND status IN('active','trialing') AND current_period_end>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('calendar:'||wid::text,0));
 IF act='days.save' THEN
  IF cmd-ARRAY['action','workspaceId','operationId','weekdays','periods','dayPeriods','baseVersion']<>'{}'::jsonb OR jsonb_typeof(cmd->'weekdays')<>'array' OR jsonb_typeof(cmd->'periods')<>'number'
   OR (cmd ? 'dayPeriods' AND (jsonb_typeof(cmd->'dayPeriods')<>'array' OR jsonb_array_length(cmd->'dayPeriods')<>7)) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  BEGIN
   SELECT array_agg(DISTINCT v::smallint ORDER BY v::smallint) INTO days FROM jsonb_array_elements_text(cmd->'weekdays') v;
   per:=(cmd->>'periods')::integer;
   IF cmd ? 'dayPeriods' THEN
    SELECT array_agg(v::smallint ORDER BY o) INTO dp FROM jsonb_array_elements_text(cmd->'dayPeriods') WITH ORDINALITY x(v,o);
    per:=GREATEST(1,(SELECT max(v) FROM unnest(dp) v));
   END IF;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'INVALID_INPUT';END;
  SELECT * INTO c FROM school_calendars WHERE workspace_id=wid FOR UPDATE;
  IF COALESCE(c.version,0) IS DISTINCT FROM (cmd->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
  IF dp IS NOT NULL AND EXISTS(SELECT 1 FROM timetable_slots s WHERE s.workspace_id=wid AND s.weekday=ANY(days) AND s.period>dp[s.weekday+1]) THEN
   RAISE EXCEPTION 'PERIOD_HAS_LESSONS';END IF;
  BEGIN
   INSERT INTO school_calendars(workspace_id,weekdays,periods,day_periods) VALUES(wid,days,per,dp)
   ON CONFLICT(workspace_id) DO UPDATE SET weekdays=excluded.weekdays,periods=excluded.periods,
    day_periods=CASE WHEN cmd ? 'dayPeriods' THEN excluded.day_periods ELSE school_calendars.day_periods END,
    version=school_calendars.version+1,updated_at=now();
  EXCEPTION WHEN check_violation OR not_null_violation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 ELSIF act='holiday.create' THEN
  IF cmd-ARRAY['action','workspaceId','operationId','name','startsOn','endsOn']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF (SELECT count(*) FROM school_holidays WHERE workspace_id=wid)>=100 THEN RAISE EXCEPTION 'ENTITLEMENT_LIMIT';END IF;
  BEGIN
   INSERT INTO school_holidays(workspace_id,name,starts_on,ends_on) VALUES(wid,btrim(cmd->>'name'),(cmd->>'startsOn')::date,(cmd->>'endsOn')::date) RETURNING id INTO rid;
  EXCEPTION WHEN check_violation OR not_null_violation OR invalid_datetime_format OR datetime_field_overflow THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 ELSIF act='holiday.delete' THEN
  IF cmd-ARRAY['action','workspaceId','operationId','id']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  DELETE FROM school_holidays WHERE workspace_id=wid AND id=(cmd->>'id')::uuid RETURNING id INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 ELSIF act='slot.save' THEN
  IF cmd-ARRAY['action','workspaceId','operationId','weekday','period','sectionId','subjectId','startsAt','endsAt','note']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  BEGIN
   sec:=(cmd->>'sectionId')::uuid;subj:=NULLIF(cmd->>'subjectId','')::uuid;
   t1:=NULLIF(cmd->>'startsAt','')::time;t2:=NULLIF(cmd->>'endsAt','')::time;
  EXCEPTION WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow THEN RAISE EXCEPTION 'INVALID_INPUT';END;
  -- A lesson only inside its day's periods.
  SELECT * INTO c FROM school_calendars WHERE workspace_id=wid;
  BEGIN
   IF c.day_periods IS NOT NULL AND (cmd->>'period')::integer>c.day_periods[(cmd->>'weekday')::integer+1] THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'INVALID_INPUT';END;
  -- The section and subject must be this school's, and not archived.
  IF NOT EXISTS(SELECT 1 FROM sections x JOIN classes k ON k.id=x.class_id WHERE x.id=sec AND x.workspace_id=wid AND x.archived_at IS NULL AND k.archived_at IS NULL) THEN RAISE EXCEPTION 'INVALID_PLACEMENT';END IF;
  IF subj IS NOT NULL AND NOT EXISTS(SELECT 1 FROM subjects WHERE id=subj AND workspace_id=wid AND archived_at IS NULL) THEN RAISE EXCEPTION 'INVALID_SUBJECT';END IF;
  BEGIN
   INSERT INTO timetable_slots(workspace_id,weekday,period,section_id,subject_id,starts_at,ends_at,note)
   VALUES(wid,(cmd->>'weekday')::smallint,(cmd->>'period')::smallint,sec,subj,t1,t2,btrim(COALESCE(cmd->>'note','')))
   ON CONFLICT(workspace_id,weekday,period) DO UPDATE SET section_id=excluded.section_id,subject_id=excluded.subject_id,starts_at=excluded.starts_at,ends_at=excluded.ends_at,note=excluded.note,version=timetable_slots.version+1,updated_at=now()
   RETURNING id INTO rid;
  EXCEPTION WHEN check_violation OR not_null_violation OR invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 ELSIF act='slot.delete' THEN
  IF cmd-ARRAY['action','workspaceId','operationId','weekday','period']<>'{}'::jsonb THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  BEGIN
   DELETE FROM timetable_slots WHERE workspace_id=wid AND weekday=(cmd->>'weekday')::smallint AND period=(cmd->>'period')::smallint RETURNING id INTO rid;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'INVALID_INPUT';END;
  IF rid IS NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 ELSE RAISE EXCEPTION 'INVALID_INPUT';
 END IF;
 INSERT INTO audit_logs(workspace_id,actor_id,action,operation_id) VALUES(wid,actor,'calendar.'||act,(cmd->>'operationId')::uuid);
 RETURN jsonb_build_object('id',rid);
END $$;

REVOKE teacherpro_calendar FROM CURRENT_USER;

-- 1) Optional policy key secondRound: 'with_annual' (default, annual effort + second-round exam with the final-exam weights) or 'exam_only'.
-- 2) Data ownership: academic backup export is enabled for every plan, including the trial.
-- 3) Student codes accept Arabic letters and Arabic-Indic digits.
CREATE OR REPLACE FUNCTION private.validate_grading_policy(cfg jsonb,wid uuid,bid uuid) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE cid uuid;weight numeric;seen uuid[]:=ARRAY[]::uuid[];BEGIN
 IF jsonb_typeof(cfg)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(cfg)) NOT IN(10,11) OR EXISTS(SELECT 1 FROM jsonb_object_keys(cfg) k WHERE k NOT IN('annualIds','annualWeights','examId','annualWeight','examWeight','missing','rounding','decimals','passingScore','passBasis','secondRound')) OR (cfg ? 'secondRound' AND COALESCE(cfg->>'secondRound','') NOT IN('with_annual','exam_only')) THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;
 IF jsonb_typeof(cfg->'annualIds') IS DISTINCT FROM 'array' OR jsonb_typeof(cfg->'annualWeights') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;
 IF jsonb_array_length(cfg->'annualIds') NOT BETWEEN 1 AND 20 OR jsonb_array_length(cfg->'annualIds')<>jsonb_array_length(cfg->'annualWeights') THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;
 IF cfg->>'missing' IS NULL OR cfg->>'missing' NOT IN('incomplete','zero','ignore') OR cfg->>'rounding' IS NULL OR cfg->>'rounding' NOT IN('none','half_up') OR cfg->>'passBasis' IS NULL OR cfg->>'passBasis' NOT IN('raw','rounded') THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;
 FOREACH cid IN ARRAY ARRAY[(cfg->>'examId')::uuid] LOOP IF cid IS NULL THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;seen:=array_append(seen,cid);END LOOP;
 FOR cid IN SELECT value::uuid FROM jsonb_array_elements_text(cfg->'annualIds') LOOP IF cid IS NULL OR cid=ANY(seen) THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;seen:=array_append(seen,cid);END LOOP;
 FOREACH cid IN ARRAY seen LOOP PERFORM 1 FROM grade_columns WHERE workspace_id=wid AND book_id=bid AND id=cid AND enabled AND archived_at IS NULL;IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;END LOOP;
 FOR weight IN SELECT value::numeric FROM jsonb_array_elements_text(cfg->'annualWeights') UNION ALL SELECT (cfg->>'annualWeight')::numeric UNION ALL SELECT (cfg->>'examWeight')::numeric LOOP IF weight IS NULL OR weight NOT BETWEEN 1 AND 100 OR weight<>trunc(weight) THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;END LOOP;
 weight:=(cfg->>'decimals')::numeric;IF weight IS NULL OR weight NOT BETWEEN 0 AND 2 OR weight<>trunc(weight) THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;
 weight:=(cfg->>'passingScore')::numeric;IF weight IS NULL OR weight NOT BETWEEN 0 AND 100 OR weight<>round(weight,2) THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;
END $$;

GRANT teacherpro_bootstrap TO CURRENT_USER;
UPDATE plan_features SET enabled=true WHERE feature_key='backup_export' AND enabled IS DISTINCT FROM true;
INSERT INTO plan_features(plan_id,feature_key,enabled) SELECT id,'backup_export',true FROM subscription_plans p WHERE NOT EXISTS(SELECT 1 FROM plan_features f WHERE f.plan_id=p.id AND f.feature_key='backup_export');
REVOKE teacherpro_bootstrap FROM CURRENT_USER;

ALTER TABLE students DROP CONSTRAINT students_code_check;
ALTER TABLE students ADD CONSTRAINT students_code_check CHECK(char_length(code) BETWEEN 1 AND 40 AND code ~ '^[A-Za-z0-9ء-ي٠-٩][A-Za-z0-9ء-ي٠-٩_-]*$');

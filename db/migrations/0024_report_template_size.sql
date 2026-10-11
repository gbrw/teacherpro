-- Report templates now carry an official-sheet header/footer and a small logo image (a data URL resized in the
-- browser), so a template may reach about 100 KB. The server still validates every field before it arrives here.
ALTER TABLE report_templates DROP CONSTRAINT report_templates_config_check;
ALTER TABLE report_templates ADD CONSTRAINT report_templates_config_check CHECK(jsonb_typeof(config)='object' AND octet_length(config::text)<=131072);

GRANT teacherpro_academic TO CURRENT_USER;GRANT CREATE ON SCHEMA private TO teacherpro_academic;
CREATE OR REPLACE FUNCTION private.report_template_save(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid;k text:=cmd->>'kind';cfg jsonb:=cmd->'template';BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF jsonb_typeof(cmd) IS DISTINCT FROM 'object' OR cmd-ARRAY['workspaceId','kind','template']<>'{}'::jsonb OR COALESCE(cmd->>'workspaceId','') !~ '^[0-9a-fA-F-]{36}$'
  OR k IS NULL OR k NOT IN('student','grades','attendance','monthly','results','passFail','year','official')
  OR COALESCE(jsonb_typeof(cfg),'missing') NOT IN('object','null') OR (jsonb_typeof(cfg)='object' AND octet_length(cfg::text)>131072) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 wid:=(cmd->>'workspaceId')::uuid;
 PERFORM 1 FROM workspace_members m JOIN profiles p ON p.id=m.profile_id JOIN workspaces w ON w.id=m.workspace_id
  WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND p.status='active' AND w.status='active';
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF jsonb_typeof(cfg)='object' THEN
  INSERT INTO report_templates(workspace_id,kind,config,updated_by) VALUES(wid,k,cfg,actor)
   ON CONFLICT(workspace_id,kind) DO UPDATE SET config=excluded.config,updated_by=excluded.updated_by,updated_at=now();
 ELSE
  DELETE FROM report_templates WHERE workspace_id=wid AND kind=k;
 END IF;
 RETURN jsonb_build_object('kind',k);
END $$;
REVOKE ALL ON FUNCTION private.report_template_save(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.report_template_save(jsonb) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_academic;REVOKE teacherpro_academic FROM CURRENT_USER;

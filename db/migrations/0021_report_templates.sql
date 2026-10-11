-- Saved report customization: one template per workspace and report kind (visible columns, order, widths, sections, texts).
-- Any active member may save; the content is presentation only and is validated by the server before it arrives here.
CREATE TABLE report_templates(workspace_id uuid NOT NULL REFERENCES workspaces(id),kind text NOT NULL CHECK(kind IN('student','grades','attendance','monthly','results','passFail','year','official')),config jsonb NOT NULL CHECK(jsonb_typeof(config)='object' AND octet_length(config::text)<=16384),updated_by uuid NOT NULL REFERENCES profiles(id),updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(workspace_id,kind));
ALTER TABLE report_templates ENABLE ROW LEVEL SECURITY;ALTER TABLE report_templates FORCE ROW LEVEL SECURITY;
CREATE POLICY report_templates_read ON report_templates FOR SELECT TO teacherpro_app USING(private.is_member(workspace_id));
CREATE POLICY report_templates_helper ON report_templates TO teacherpro_academic USING(private.is_member(workspace_id)) WITH CHECK(private.is_member(workspace_id));
GRANT SELECT ON report_templates TO teacherpro_app;GRANT SELECT,INSERT,UPDATE,DELETE ON report_templates TO teacherpro_academic;

CREATE FUNCTION private.report_template_save(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();wid uuid;k text:=cmd->>'kind';cfg jsonb:=cmd->'template';BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF jsonb_typeof(cmd) IS DISTINCT FROM 'object' OR cmd-ARRAY['workspaceId','kind','template']<>'{}'::jsonb OR COALESCE(cmd->>'workspaceId','') !~ '^[0-9a-fA-F-]{36}$'
  OR k IS NULL OR k NOT IN('student','grades','attendance','monthly','results','passFail','year','official')
  OR COALESCE(jsonb_typeof(cfg),'missing') NOT IN('object','null') OR (jsonb_typeof(cfg)='object' AND octet_length(cfg::text)>16384) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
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

-- Templates may hold names (teacher, signature, header). Erasing a workspace (it becomes archived) removes them too.
GRANT SELECT,DELETE ON report_templates TO teacherpro_erasure;
CREATE POLICY erasure_scope ON report_templates TO teacherpro_erasure USING(true) WITH CHECK(true);
CREATE FUNCTION private.report_templates_erase() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN DELETE FROM report_templates WHERE workspace_id=NEW.id;RETURN NULL;END $$;
CREATE TRIGGER workspaces_erase_report_templates AFTER UPDATE OF status ON workspaces FOR EACH ROW
 WHEN (NEW.status='archived' AND OLD.status IS DISTINCT FROM 'archived') EXECUTE FUNCTION private.report_templates_erase();

-- A non-superuser migration owner must be able to SET ROLE, and the new owners need CREATE on the schema.
GRANT teacherpro_academic, teacherpro_erasure TO CURRENT_USER;GRANT CREATE ON SCHEMA private TO teacherpro_academic, teacherpro_erasure;
ALTER FUNCTION private.report_template_save(jsonb) OWNER TO teacherpro_academic;
ALTER FUNCTION private.report_templates_erase() OWNER TO teacherpro_erasure;
REVOKE CREATE ON SCHEMA private FROM teacherpro_academic, teacherpro_erasure;REVOKE teacherpro_academic, teacherpro_erasure FROM CURRENT_USER;
REVOKE ALL ON FUNCTION private.report_template_save(jsonb) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.report_template_save(jsonb) TO teacherpro_app;
REVOKE ALL ON FUNCTION private.report_templates_erase() FROM PUBLIC;

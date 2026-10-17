-- Self-service account deletion from the settings page (it replaces the WhatsApp request). The teacher retypes
-- «احذف حسابي»; every school they own is erased exactly as an admin erasure does (0019: names and notes anonymized,
-- the school archived, report templates and exams removed), and their files list and AI log go too. A school they
-- only belong to keeps its data; their membership there is revoked. The profile ends as «مستخدم محذوف» with no email.
-- The file bytes are removed from storage by the server, and the sign-in itself is removed by a separate function
-- set up in the Supabase SQL editor (auth schema), both before and after this call.
GRANT teacherpro_erasure TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_erasure;
GRANT EXECUTE ON FUNCTION private.actor_id() TO teacherpro_erasure;
GRANT SELECT,DELETE ON teacher_files,ai_requests TO teacherpro_erasure;
CREATE POLICY erasure_scope ON teacher_files TO teacherpro_erasure USING(true) WITH CHECK(true);
CREATE POLICY erasure_scope ON ai_requests TO teacherpro_erasure USING(true) WITH CHECK(true);

-- cmd: {confirm: 'احذف حسابي'}. Returns {workspaces: <schools erased>}.
CREATE FUNCTION private.account_delete(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();w record;erased integer:=0;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF cmd->>'confirm' IS DISTINCT FROM 'احذف حسابي' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM 1 FROM profiles WHERE id=actor AND status IN('active','suspended') FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF EXISTS(SELECT 1 FROM platform_admin_members WHERE profile_id=actor AND status='active') THEN RAISE EXCEPTION 'PROTECTED_ADMIN';END IF;
 FOR w IN SELECT m.workspace_id id,m.role FROM workspace_members m JOIN workspaces ws ON ws.id=m.workspace_id
  WHERE m.profile_id=actor AND m.status='active' AND ws.status<>'archived' ORDER BY m.workspace_id FOR UPDATE OF ws LOOP
  IF w.role='owner' THEN
   UPDATE workspaces SET status='suspended',version=version+1 WHERE id=w.id AND status<>'suspended';
   DELETE FROM teacher_files WHERE workspace_id=w.id;
   DELETE FROM ai_requests WHERE workspace_id=w.id;
   PERFORM private.erase_workspace(w.id);
   erased:=erased+1;
  ELSE
   UPDATE workspace_members SET status='revoked',version=version+1 WHERE workspace_id=w.id AND profile_id=actor;
  END IF;
 END LOOP;
 UPDATE profiles SET full_name='مستخدم محذوف',status='deleted',version=version+1 WHERE id=actor AND status<>'deleted';
 RETURN jsonb_build_object('workspaces',erased);
END $$;
ALTER FUNCTION private.account_delete(jsonb) OWNER TO teacherpro_erasure;
REVOKE ALL ON FUNCTION private.account_delete(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.account_delete(jsonb) TO teacherpro_app;

REVOKE CREATE ON SCHEMA private FROM teacherpro_erasure;
REVOKE teacherpro_erasure FROM CURRENT_USER;

-- The admin panel no longer lists deleted accounts or erased schools (overview, users, schools, subscriptions).
-- Payment records and the audit log keep them, as history.
GRANT teacherpro_admin TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_admin;
CREATE OR REPLACE FUNCTION private.admin_snapshot(tab text,page integer,query text,filter text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE identity jsonb:=private.admin_identity();permission text;items jsonb:='[]';total bigint:=0;overview jsonb;support jsonb;offset_rows integer;q text:=lower(btrim(query));BEGIN
 permission:=CASE tab WHEN 'overview' THEN 'overview.read' WHEN 'users' THEN 'users.read' WHEN 'workspaces' THEN 'workspaces.read' WHEN 'plans' THEN 'plans.read' WHEN 'subscriptions' THEN 'subscriptions.read' WHEN 'payments' THEN 'payments.read' WHEN 'audit' THEN 'audit.read' WHEN 'flags' THEN 'flags.read' WHEN 'support' THEN 'support.read' END;
 IF identity IS NULL OR permission IS NULL OR NOT private.admin_permission(permission) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF page NOT BETWEEN 1 AND 10000 OR char_length(query)>80 OR page IS NULL OR query IS NULL OR filter IS NULL OR filter NOT IN('','trialing','active','expired','ending') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;offset_rows:=(page-1)*25;
 IF tab='overview' THEN
 SELECT jsonb_build_object('users',(SELECT count(*) FROM profiles WHERE status<>'deleted'),'workspaces',(SELECT count(*) FROM workspaces WHERE status<>'archived'),'suspendedUsers',(SELECT count(*) FROM profiles WHERE status='suspended'),'suspendedWorkspaces',(SELECT count(*) FROM workspaces WHERE status='suspended'),
  'activeSubscriptions',(SELECT count(*) FROM subscriptions s JOIN workspaces w ON w.id=s.workspace_id WHERE w.status<>'archived' AND s.status='active' AND s.current_period_end>now()),'trialSubscriptions',(SELECT count(*) FROM subscriptions s JOIN workspaces w ON w.id=s.workspace_id WHERE w.status<>'archived' AND s.status='trialing' AND s.current_period_end>now()),
  'expiredSubscriptions',(SELECT count(*) FROM subscriptions s JOIN workspaces w ON w.id=s.workspace_id WHERE w.status<>'archived' AND (s.status IN('expired','canceled') OR (s.status IN('active','trialing') AND s.current_period_end<=now()))),'testCheckouts',(SELECT count(*) FROM payment_checkouts),
  'newThisWeek',(SELECT count(*) FROM workspaces WHERE status<>'archived' AND created_at>now()-interval '7 days'),
  'endingSoon',(SELECT COALESCE(jsonb_agg(r ORDER BY (r->>'endsAt')),'[]') FROM (SELECT jsonb_build_object('id',s.id,'version',s.version,'workspaceName',w.name,'schoolName',w.school_name,'ownerName',o.full_name,'ownerEmail',o.email,'planName',p.name,'status',s.status,'endsAt',s.current_period_end) r
     FROM subscriptions s JOIN workspaces w ON w.id=s.workspace_id JOIN subscription_plans p ON p.id=s.plan_id LEFT JOIN profiles o ON o.id=w.created_by
     WHERE s.status IN('active','trialing') AND s.current_period_end>now() AND s.current_period_end<=now()+interval '7 days' AND w.status='active' ORDER BY s.current_period_end LIMIT 10) e),
  'recentWorkspaces',(SELECT COALESCE(jsonb_agg(r ORDER BY (r->>'createdAt') DESC),'[]') FROM (SELECT jsonb_build_object('id',w.id,'name',w.name,'schoolName',w.school_name,'ownerName',o.full_name,'ownerEmail',o.email,'createdAt',w.created_at,
     'planName',(SELECT p.name FROM subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.workspace_id=w.id),'students',(SELECT count(*) FROM students WHERE workspace_id=w.id)) r
     FROM workspaces w LEFT JOIN profiles o ON o.id=w.created_by WHERE w.status<>'archived' ORDER BY w.created_at DESC LIMIT 6) n)) INTO overview;
 ELSIF tab='users' THEN
 SELECT count(*) INTO total FROM profiles p WHERE p.status<>'deleted' AND strpos(lower(p.full_name||' '||COALESCE(p.email,'')),q)>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',p.id,'version',p.version,'name',p.full_name,'email',p.email,'status',p.status,'createdAt',p.created_at,'centralAdmin',EXISTS(SELECT 1 FROM platform_admin_members am WHERE am.profile_id=p.id AND am.status='active'),'workspaceCount',(SELECT count(*) FROM workspace_members m WHERE m.profile_id=p.id AND m.status='active')) row
  FROM profiles p WHERE p.status<>'deleted' AND strpos(lower(p.full_name||' '||COALESCE(p.email,'')),q)>0 ORDER BY p.created_at DESC,p.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='workspaces' THEN
 SELECT count(*) INTO total FROM workspaces w LEFT JOIN profiles o ON o.id=w.created_by WHERE w.status<>'archived' AND strpos(lower(w.name||' '||w.school_name||' '||w.id::text||' '||COALESCE(o.full_name,'')||' '||COALESCE(o.email,'')),q)>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',w.id,'version',w.version,'name',w.name,'schoolName',w.school_name,'status',w.status,'ownerName',o.full_name,'ownerEmail',o.email,'createdAt',w.created_at,'students',(SELECT count(*) FROM students WHERE workspace_id=w.id),'classes',(SELECT count(*) FROM classes WHERE workspace_id=w.id),'years',(SELECT count(*) FROM academic_years WHERE workspace_id=w.id)) row
  FROM workspaces w LEFT JOIN profiles o ON o.id=w.created_by WHERE w.status<>'archived' AND strpos(lower(w.name||' '||w.school_name||' '||w.id::text||' '||COALESCE(o.full_name,'')||' '||COALESCE(o.email,'')),q)>0 ORDER BY w.created_at DESC,w.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='plans' THEN
 SELECT count(*) INTO total FROM subscription_plans WHERE strpos(lower(name||' '||code),q)>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',p.id,'version',p.version,'code',p.code,'name',p.name,'active',p.active,'published',p.published,'trialDays',p.trial_days,'priceIqd',p.price_iqd,'periodMonths',p.period_months,'features',jsonb_build_object('export_pdf',false,'export_excel',false,'advanced_reports',false,'academic_rollover',false,'offline_mode',false,'backup_export',false,'advanced_analytics',false,'exam_designer',false)||COALESCE((SELECT jsonb_object_agg(feature_key,enabled) FROM plan_features WHERE plan_id=p.id AND enabled IS NOT NULL),'{}'),'limits',jsonb_build_object('max_students',null,'max_classes',null,'max_academic_years',null)||COALESCE((SELECT jsonb_object_agg(feature_key,limit_value) FROM plan_features WHERE plan_id=p.id AND limit_value IS NOT NULL),'{}')) row FROM subscription_plans p WHERE strpos(lower(p.name||' '||p.code),q)>0 ORDER BY p.code,p.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='subscriptions' THEN
 -- Search by school, workspace, teacher name or email; filter by status (trial, paid, expired, ending within 7 days).
 SELECT count(*) INTO total FROM subscriptions s JOIN workspaces w ON w.id=s.workspace_id LEFT JOIN profiles o ON o.id=w.created_by
  WHERE w.status<>'archived' AND strpos(lower(w.name||' '||w.school_name||' '||w.id::text||' '||COALESCE(o.full_name,'')||' '||COALESCE(o.email,'')),q)>0
   AND (filter='' OR (filter='trialing' AND s.status='trialing' AND s.current_period_end>now()) OR (filter='active' AND s.status='active' AND s.current_period_end>now())
    OR (filter='expired' AND (s.status IN('expired','canceled') OR (s.status IN('active','trialing') AND s.current_period_end<=now()))) OR (filter='ending' AND s.status IN('active','trialing') AND s.current_period_end>now() AND s.current_period_end<=now()+interval '7 days'));
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',s.id,'version',s.version,'workspaceId',w.id,'workspaceName',w.name,'schoolName',w.school_name,'ownerName',o.full_name,'ownerEmail',o.email,'planName',p.name,'planCode',p.code,'status',CASE WHEN s.status IN('active','trialing') AND s.current_period_end<=now() THEN 'expired' ELSE s.status END,'endsAt',s.current_period_end) row
  FROM subscriptions s JOIN workspaces w ON w.id=s.workspace_id JOIN subscription_plans p ON p.id=s.plan_id LEFT JOIN profiles o ON o.id=w.created_by
  WHERE w.status<>'archived' AND strpos(lower(w.name||' '||w.school_name||' '||w.id::text||' '||COALESCE(o.full_name,'')||' '||COALESCE(o.email,'')),q)>0
   AND (filter='' OR (filter='trialing' AND s.status='trialing' AND s.current_period_end>now()) OR (filter='active' AND s.status='active' AND s.current_period_end>now())
    OR (filter='expired' AND (s.status IN('expired','canceled') OR (s.status IN('active','trialing') AND s.current_period_end<=now()))) OR (filter='ending' AND s.status IN('active','trialing') AND s.current_period_end>now() AND s.current_period_end<=now()+interval '7 days'))
  ORDER BY s.current_period_end,s.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='payments' THEN
 -- Payments are confirmed outside the platform and recorded when an administrator activates a subscription.
 SELECT count(*) INTO total FROM platform_audit_logs l JOIN subscriptions s ON s.id=l.target_id JOIN workspaces w ON w.id=s.workspace_id LEFT JOIN profiles o ON o.id=w.created_by
  WHERE l.action='subscription.activate' AND strpos(lower(w.name||' '||w.school_name||' '||w.id::text||' '||COALESCE(o.full_name,'')||' '||COALESCE(o.email,'')||' '||COALESCE(l.metadata->'after'->>'paymentReference','')),q)>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',l.id,'version',1,'workspaceName',w.name,'schoolName',w.school_name,'ownerName',o.full_name,'ownerEmail',o.email,
   'planName',COALESCE(l.metadata->'after'->>'planName',''),'amountIqd',COALESCE((l.metadata->'after'->>'amountIqd')::bigint,0),'paymentMethod',l.metadata->'after'->>'paymentMethod','paymentReference',l.metadata->'after'->>'paymentReference',
   'recordedBy',COALESCE((SELECT full_name FROM profiles WHERE id=l.actor_id),''),'environment','manual','status','verified','createdAt',l.created_at,'verifiedAt',l.created_at) row
  FROM platform_audit_logs l JOIN subscriptions s ON s.id=l.target_id JOIN workspaces w ON w.id=s.workspace_id LEFT JOIN profiles o ON o.id=w.created_by
  WHERE l.action='subscription.activate' AND strpos(lower(w.name||' '||w.school_name||' '||w.id::text||' '||COALESCE(o.full_name,'')||' '||COALESCE(o.email,'')||' '||COALESCE(l.metadata->'after'->>'paymentReference','')),q)>0
  ORDER BY l.created_at DESC,l.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='audit' THEN
 SELECT count(*) INTO total FROM platform_audit_logs WHERE strpos(lower(action||' '||reason),q)>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',l.id,'version',1,'actorName',COALESCE((SELECT full_name FROM profiles WHERE id=l.actor_id),'مالك قاعدة البيانات'),'action',l.action,'targetType',l.target_type,'targetId',l.target_id,'reason',l.reason,'createdAt',l.created_at,'operationId',l.operation_id,'metadata',l.metadata) row FROM platform_audit_logs l WHERE strpos(lower(l.action||' '||l.reason),q)>0 ORDER BY l.created_at DESC,l.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='flags' THEN
 SELECT count(*) INTO total FROM operational_flags WHERE strpos(key,q)>0;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'version',version,'key',key,'enabled',enabled) ORDER BY key),'[]') INTO items FROM operational_flags WHERE strpos(key,q)>0;
 ELSIF tab='support' THEN support:=jsonb_build_object('runtimeRole','teacherpro_app','livePaymentsEnabled',false,'servicesConfigured',true);
 END IF;
 RETURN jsonb_build_object('identity',identity,'tab',tab,'page',page,'total',total,'rows',items,'overview',overview,'support',support,'filter',filter);
END $$;
REVOKE CREATE ON SCHEMA private FROM teacherpro_admin;
REVOKE teacherpro_admin FROM CURRENT_USER;

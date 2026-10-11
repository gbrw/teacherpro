-- Clearer central admin: profiles keep the sign-in email (copied from the verified session), and the admin snapshot
-- searches users, workspaces, subscriptions and trials by teacher name or email, filters subscriptions by status, and
-- the overview lists what needs attention (trials and subscriptions ending soon, newest schools).
ALTER TABLE profiles ADD COLUMN email text CHECK(email IS NULL OR (char_length(email) BETWEEN 3 AND 254 AND email=lower(email)));
CREATE INDEX profiles_email ON profiles(email);

-- Existing accounts: copy emails from the sign-in service where this database can read it (Supabase); otherwise
-- they fill in on the next visit.
DO $$BEGIN
 IF to_regclass('auth.users') IS NOT NULL THEN
  EXECUTE 'UPDATE public.profiles p SET email=lower(u.email) FROM auth.users u WHERE u.id=p.id AND u.email IS NOT NULL AND p.email IS NULL';
 END IF;
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

GRANT teacherpro_academic, teacherpro_admin TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_academic, teacherpro_admin;
GRANT UPDATE(email) ON profiles TO teacherpro_academic;
-- The server passes the email of the verified session; only the actor's own profile changes, and only when different.
CREATE FUNCTION private.sync_profile_email(new_email text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();e text:=lower(btrim(new_email));BEGIN
 IF actor IS NULL OR e IS NULL OR char_length(e) NOT BETWEEN 3 AND 254 OR e !~ '^[^@\s]+@[^@\s]+$' THEN RETURN;END IF;
 UPDATE profiles SET email=e WHERE id=actor AND status<>'deleted' AND email IS DISTINCT FROM e;
END $$;
ALTER FUNCTION private.sync_profile_email(text) OWNER TO teacherpro_academic;
REVOKE ALL ON FUNCTION private.sync_profile_email(text) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.sync_profile_email(text) TO teacherpro_app;

-- Erasing a workspace marks its people deleted; their email is forgotten with the name.
CREATE FUNCTION private.profile_forget_email() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN IF NEW.status='deleted' THEN NEW.email:=NULL;END IF;RETURN NEW;END $$;
CREATE TRIGGER profile_forget_email BEFORE UPDATE OF status ON profiles FOR EACH ROW EXECUTE FUNCTION private.profile_forget_email();

CREATE FUNCTION private.admin_snapshot(tab text,page integer,query text,filter text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE identity jsonb:=private.admin_identity();permission text;items jsonb:='[]';total bigint:=0;overview jsonb;support jsonb;offset_rows integer;q text:=lower(btrim(query));BEGIN
 permission:=CASE tab WHEN 'overview' THEN 'overview.read' WHEN 'users' THEN 'users.read' WHEN 'workspaces' THEN 'workspaces.read' WHEN 'plans' THEN 'plans.read' WHEN 'subscriptions' THEN 'subscriptions.read' WHEN 'payments' THEN 'payments.read' WHEN 'audit' THEN 'audit.read' WHEN 'flags' THEN 'flags.read' WHEN 'support' THEN 'support.read' END;
 IF identity IS NULL OR permission IS NULL OR NOT private.admin_permission(permission) THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 IF page NOT BETWEEN 1 AND 10000 OR char_length(query)>80 OR page IS NULL OR query IS NULL OR filter IS NULL OR filter NOT IN('','trialing','active','expired','ending') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;offset_rows:=(page-1)*25;
 IF tab='overview' THEN
 SELECT jsonb_build_object('users',(SELECT count(*) FROM profiles),'workspaces',(SELECT count(*) FROM workspaces),'suspendedUsers',(SELECT count(*) FROM profiles WHERE status='suspended'),'suspendedWorkspaces',(SELECT count(*) FROM workspaces WHERE status='suspended'),
  'activeSubscriptions',(SELECT count(*) FROM subscriptions WHERE status='active' AND current_period_end>now()),'trialSubscriptions',(SELECT count(*) FROM subscriptions WHERE status='trialing' AND current_period_end>now()),
  'expiredSubscriptions',(SELECT count(*) FROM subscriptions WHERE status='expired' OR (status IN('active','trialing') AND current_period_end<=now())),'testCheckouts',(SELECT count(*) FROM payment_checkouts),
  'newThisWeek',(SELECT count(*) FROM workspaces WHERE created_at>now()-interval '7 days'),
  'endingSoon',(SELECT COALESCE(jsonb_agg(r ORDER BY (r->>'endsAt')),'[]') FROM (SELECT jsonb_build_object('id',s.id,'version',s.version,'workspaceName',w.name,'schoolName',w.school_name,'ownerName',o.full_name,'ownerEmail',o.email,'planName',p.name,'status',s.status,'endsAt',s.current_period_end) r
     FROM subscriptions s JOIN workspaces w ON w.id=s.workspace_id JOIN subscription_plans p ON p.id=s.plan_id LEFT JOIN profiles o ON o.id=w.created_by
     WHERE s.status IN('active','trialing') AND s.current_period_end>now() AND s.current_period_end<=now()+interval '7 days' AND w.status='active' ORDER BY s.current_period_end LIMIT 10) e),
  'recentWorkspaces',(SELECT COALESCE(jsonb_agg(r ORDER BY (r->>'createdAt') DESC),'[]') FROM (SELECT jsonb_build_object('id',w.id,'name',w.name,'schoolName',w.school_name,'ownerName',o.full_name,'ownerEmail',o.email,'createdAt',w.created_at,
     'planName',(SELECT p.name FROM subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.workspace_id=w.id),'students',(SELECT count(*) FROM students WHERE workspace_id=w.id)) r
     FROM workspaces w LEFT JOIN profiles o ON o.id=w.created_by ORDER BY w.created_at DESC LIMIT 6) n)) INTO overview;
 ELSIF tab='users' THEN
 SELECT count(*) INTO total FROM profiles p WHERE strpos(lower(p.full_name||' '||COALESCE(p.email,'')),q)>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',p.id,'version',p.version,'name',p.full_name,'email',p.email,'status',p.status,'createdAt',p.created_at,'centralAdmin',EXISTS(SELECT 1 FROM platform_admin_members am WHERE am.profile_id=p.id AND am.status='active'),'workspaceCount',(SELECT count(*) FROM workspace_members m WHERE m.profile_id=p.id AND m.status='active')) row
  FROM profiles p WHERE strpos(lower(p.full_name||' '||COALESCE(p.email,'')),q)>0 ORDER BY p.created_at DESC,p.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='workspaces' THEN
 SELECT count(*) INTO total FROM workspaces w LEFT JOIN profiles o ON o.id=w.created_by WHERE strpos(lower(w.name||' '||w.school_name||' '||COALESCE(o.full_name,'')||' '||COALESCE(o.email,'')),q)>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',w.id,'version',w.version,'name',w.name,'schoolName',w.school_name,'status',w.status,'ownerName',o.full_name,'ownerEmail',o.email,'createdAt',w.created_at,'students',(SELECT count(*) FROM students WHERE workspace_id=w.id),'classes',(SELECT count(*) FROM classes WHERE workspace_id=w.id),'years',(SELECT count(*) FROM academic_years WHERE workspace_id=w.id)) row
  FROM workspaces w LEFT JOIN profiles o ON o.id=w.created_by WHERE strpos(lower(w.name||' '||w.school_name||' '||COALESCE(o.full_name,'')||' '||COALESCE(o.email,'')),q)>0 ORDER BY w.created_at DESC,w.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='plans' THEN
 SELECT count(*) INTO total FROM subscription_plans WHERE strpos(lower(name||' '||code),q)>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',p.id,'version',p.version,'code',p.code,'name',p.name,'active',p.active,'published',p.published,'trialDays',p.trial_days,'priceIqd',p.price_iqd,'periodMonths',p.period_months,'features',jsonb_build_object('export_pdf',false,'export_excel',false,'advanced_reports',false,'academic_rollover',false,'offline_mode',false,'backup_export',false,'advanced_analytics',false,'exam_designer',false)||COALESCE((SELECT jsonb_object_agg(feature_key,enabled) FROM plan_features WHERE plan_id=p.id AND enabled IS NOT NULL),'{}'),'limits',jsonb_build_object('max_students',null,'max_classes',null,'max_academic_years',null)||COALESCE((SELECT jsonb_object_agg(feature_key,limit_value) FROM plan_features WHERE plan_id=p.id AND limit_value IS NOT NULL),'{}')) row FROM subscription_plans p WHERE strpos(lower(p.name||' '||p.code),q)>0 ORDER BY p.code,p.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='subscriptions' THEN
 -- Search by school, workspace, teacher name or email; filter by status (trial, paid, expired, ending within 7 days).
 SELECT count(*) INTO total FROM subscriptions s JOIN workspaces w ON w.id=s.workspace_id LEFT JOIN profiles o ON o.id=w.created_by
  WHERE strpos(lower(w.name||' '||w.school_name||' '||COALESCE(o.full_name,'')||' '||COALESCE(o.email,'')),q)>0
   AND (filter='' OR (filter='trialing' AND s.status='trialing' AND s.current_period_end>now()) OR (filter='active' AND s.status='active' AND s.current_period_end>now())
    OR (filter='expired' AND (s.status='expired' OR (s.status IN('active','trialing') AND s.current_period_end<=now()))) OR (filter='ending' AND s.status IN('active','trialing') AND s.current_period_end>now() AND s.current_period_end<=now()+interval '7 days'));
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',s.id,'version',s.version,'workspaceId',w.id,'workspaceName',w.name,'schoolName',w.school_name,'ownerName',o.full_name,'ownerEmail',o.email,'planName',p.name,'planCode',p.code,'status',CASE WHEN s.status IN('active','trialing') AND s.current_period_end<=now() THEN 'expired' ELSE s.status END,'endsAt',s.current_period_end) row
  FROM subscriptions s JOIN workspaces w ON w.id=s.workspace_id JOIN subscription_plans p ON p.id=s.plan_id LEFT JOIN profiles o ON o.id=w.created_by
  WHERE strpos(lower(w.name||' '||w.school_name||' '||COALESCE(o.full_name,'')||' '||COALESCE(o.email,'')),q)>0
   AND (filter='' OR (filter='trialing' AND s.status='trialing' AND s.current_period_end>now()) OR (filter='active' AND s.status='active' AND s.current_period_end>now())
    OR (filter='expired' AND (s.status='expired' OR (s.status IN('active','trialing') AND s.current_period_end<=now()))) OR (filter='ending' AND s.status IN('active','trialing') AND s.current_period_end>now() AND s.current_period_end<=now()+interval '7 days'))
  ORDER BY s.current_period_end,s.id LIMIT 25 OFFSET offset_rows) data;
 ELSIF tab='payments' THEN
 SELECT count(*) INTO total FROM payment_checkouts c JOIN workspaces w ON w.id=c.workspace_id WHERE strpos(lower(w.name||' '||c.plan_name),q)>0;
 SELECT COALESCE(jsonb_agg(row),'[]') INTO items FROM (SELECT jsonb_build_object('id',c.id,'version',1,'workspaceName',w.name,'planName',c.plan_name,'amountIqd',c.amount_iqd,'environment',c.environment,'status',c.status,'createdAt',c.created_at,'verifiedAt',c.verified_at) row FROM payment_checkouts c JOIN workspaces w ON w.id=c.workspace_id WHERE strpos(lower(w.name||' '||c.plan_name),q)>0 ORDER BY c.created_at DESC,c.id LIMIT 25 OFFSET offset_rows) data;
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
ALTER FUNCTION private.admin_snapshot(text,integer,text,text) OWNER TO teacherpro_admin;
REVOKE ALL ON FUNCTION private.admin_snapshot(text,integer,text,text) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.admin_snapshot(text,integer,text,text) TO teacherpro_app;
DROP FUNCTION private.admin_snapshot(text,integer,text);
REVOKE CREATE ON SCHEMA private FROM teacherpro_academic, teacherpro_admin;
REVOKE teacherpro_academic, teacherpro_admin FROM CURRENT_USER;

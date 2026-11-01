-- «المساعدة وتطوير مسار»: feature requests with voting, and private bug reports.
-- Every teacher (any plan, trial or paid) may propose features, vote on published proposals and report problems; none
-- of this touches subscriptions, entitlements or AI allowances. A proposal stays private to its owner and the
-- moderators until a moderator publishes it. A bug report, its messages and its attachments are only ever seen by the
-- reporter and support staff. All access goes through the functions below, owned by teacherpro_feedback; the app
-- role has no table privileges, and every table forces row level security.
-- Admin permissions: feedback.moderate (proposals) and support.tickets (bug reports), held by platform admin roles.
-- Rollback: see docs/feedback-system.md (drop the functions, then the tables, sequence and role; no existing table is
-- altered except platform_admin_roles.permissions, which only gains the two permission names).
CREATE ROLE teacherpro_feedback NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT teacherpro_feedback, teacherpro_guard, teacherpro_bootstrap TO CURRENT_USER;
GRANT USAGE, CREATE ON SCHEMA private TO teacherpro_feedback;
GRANT USAGE ON SCHEMA public TO teacherpro_feedback;
GRANT EXECUTE ON FUNCTION private.actor_id(), private.admin_permission(text) TO teacherpro_feedback;

CREATE TABLE feedback_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 owner_id uuid NOT NULL REFERENCES profiles(id),
 title text NOT NULL CHECK(char_length(title) BETWEEN 5 AND 120),
 description text NOT NULL CHECK(char_length(description) BETWEEN 20 AND 4000),
 category text NOT NULL CHECK(category IN('grades','attendance','reports','exams','students','offline','design','other')),
 moderation_status text NOT NULL DEFAULT 'pending' CHECK(moderation_status IN('pending','needs_revision','approved','rejected','hidden')),
 implementation_status text NOT NULL DEFAULT 'collecting_votes' CHECK(implementation_status IN('collecting_votes','under_review','planned','in_progress','shipped','deferred')),
 moderation_note text NOT NULL DEFAULT '' CHECK(char_length(moderation_note)<=1000),
 published_at timestamptz,
 merged_into_id uuid REFERENCES feedback_requests(id),
 vote_count integer NOT NULL DEFAULT 0 CHECK(vote_count>=0),
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(merged_into_id IS NULL OR (moderation_status='hidden' AND merged_into_id<>id)),
 CHECK(moderation_status<>'approved' OR published_at IS NOT NULL)
);
CREATE INDEX feedback_requests_public ON feedback_requests(moderation_status, published_at DESC);
CREATE INDEX feedback_requests_votes ON feedback_requests(vote_count DESC) WHERE moderation_status='approved';
CREATE INDEX feedback_requests_owner ON feedback_requests(owner_id, created_at DESC);
CREATE TABLE feedback_votes(
 request_id uuid NOT NULL REFERENCES feedback_requests(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES profiles(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(request_id, user_id)
);
CREATE INDEX feedback_votes_user ON feedback_votes(user_id);
CREATE TABLE feedback_request_history(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL REFERENCES feedback_requests(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES profiles(id),
 action text NOT NULL CHECK(action IN('created','edited','approved','rejected','revision_requested','hidden','roadmap','merged_into','merged_from','resubmitted')),
 before jsonb NOT NULL DEFAULT '{}',
 after jsonb NOT NULL DEFAULT '{}',
 note text NOT NULL DEFAULT '' CHECK(char_length(note)<=1000),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX feedback_request_history_request ON feedback_request_history(request_id, created_at);

CREATE SEQUENCE bug_ticket_seq START 1001;
CREATE TABLE bug_reports(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ticket_number text NOT NULL UNIQUE CHECK(ticket_number ~ '^MSR-[0-9]{4,}$'),
 reporter_id uuid NOT NULL REFERENCES profiles(id),
 category text NOT NULL CHECK(category IN('functional','ui','data','performance','security','other')),
 description text NOT NULL CHECK(char_length(description) BETWEEN 10 AND 4000),
 steps text NOT NULL DEFAULT '' CHECK(char_length(steps)<=3000),
 expected text NOT NULL DEFAULT '' CHECK(char_length(expected)<=2000),
 actual text NOT NULL DEFAULT '' CHECK(char_length(actual)<=2000),
 route text NOT NULL DEFAULT '' CHECK(char_length(route)<=300 AND (route='' OR route ~ '^/[A-Za-z0-9/_\-]*$')),
 -- Only: app version, device class, screen size, browser language (see private.bug_report_create).
 diagnostics jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(diagnostics)='object' AND octet_length(diagnostics::text)<=1024),
 status text NOT NULL DEFAULT 'new' CHECK(status IN('new','triaged','in_progress','waiting_for_reporter','fixed','closed','reopened')),
 priority text NOT NULL DEFAULT 'medium' CHECK(priority IN('critical','high','medium','low')),
 assigned_to uuid REFERENCES profiles(id),
 staff_unread boolean NOT NULL DEFAULT true,
 reporter_unread boolean NOT NULL DEFAULT false,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bug_reports_reporter ON bug_reports(reporter_id, created_at DESC);
CREATE INDEX bug_reports_queue ON bug_reports(status, priority, updated_at DESC);
CREATE INDEX bug_reports_unread ON bug_reports(staff_unread) WHERE staff_unread;
CREATE TABLE bug_report_messages(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 report_id uuid NOT NULL REFERENCES bug_reports(id) ON DELETE CASCADE,
 sender_id uuid NOT NULL REFERENCES profiles(id),
 body text NOT NULL CHECK(char_length(body) BETWEEN 1 AND 4000),
 internal_only boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bug_report_messages_report ON bug_report_messages(report_id, created_at);
CREATE TABLE bug_report_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 report_id uuid NOT NULL REFERENCES bug_reports(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES profiles(id),
 kind text NOT NULL CHECK(kind IN('created','status','priority','assigned','reopened','confirmed')),
 before text NOT NULL DEFAULT '',
 after text NOT NULL DEFAULT '',
 staff_only boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bug_report_events_report ON bug_report_events(report_id, created_at);
-- Pictures attached to a proposal, a report or a report message. The bytes are in the private Storage bucket
-- feedback-files under «<owner id>/<uuid>»; files are shown only through short-lived signed links made after the
-- checks of private.feedback_attachment_path.
CREATE TABLE feedback_attachments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES profiles(id),
 request_id uuid REFERENCES feedback_requests(id) ON DELETE CASCADE,
 report_id uuid REFERENCES bug_reports(id) ON DELETE CASCADE,
 message_id uuid REFERENCES bug_report_messages(id) ON DELETE CASCADE,
 path text NOT NULL UNIQUE CHECK(path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'),
 mime text NOT NULL CHECK(mime IN('image/png','image/jpeg','image/webp')),
 size integer NOT NULL CHECK(size>0 AND size<=3145728),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((request_id IS NOT NULL)::int+(report_id IS NOT NULL)::int=1),
 CHECK(message_id IS NULL OR report_id IS NOT NULL),
 CHECK(split_part(path,'/',1)=owner_id::text)
);
CREATE INDEX feedback_attachments_request ON feedback_attachments(request_id) WHERE request_id IS NOT NULL;
CREATE INDEX feedback_attachments_report ON feedback_attachments(report_id) WHERE report_id IS NOT NULL;
-- The in-app inbox: written in the same transaction as the event, so nothing is lost when an outside channel fails.
CREATE TABLE feedback_notifications(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 recipient_id uuid NOT NULL REFERENCES profiles(id),
 kind text NOT NULL CHECK(kind IN('request_submitted','request_approved','request_rejected','request_revision','request_hidden','request_roadmap','request_merged','report_submitted','report_reply','report_status','report_reporter_reply')),
 title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 200),
 link text NOT NULL CHECK(link ~ '^/[A-Za-z0-9/_?=&\-]*$'),
 read_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX feedback_notifications_inbox ON feedback_notifications(recipient_id, created_at DESC);
CREATE INDEX feedback_notifications_unread ON feedback_notifications(recipient_id) WHERE read_at IS NULL;

DO $$DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['feedback_requests','feedback_votes','feedback_request_history','bug_reports','bug_report_messages','bug_report_events','feedback_attachments','feedback_notifications'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
 -- Only the feedback functions' owner reaches the rows; the functions apply the visibility rules row by row.
 EXECUTE format('CREATE POLICY feedback_scope ON public.%I TO teacherpro_feedback USING(true) WITH CHECK(true)',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO teacherpro_feedback',t);
END LOOP;END $$;
GRANT USAGE ON SEQUENCE bug_ticket_seq TO teacherpro_feedback;
GRANT SELECT ON profiles, platform_admin_members, platform_admin_roles TO teacherpro_feedback;
CREATE POLICY feedback_lookup ON profiles FOR SELECT TO teacherpro_feedback USING(true);
CREATE POLICY feedback_lookup ON platform_admin_members FOR SELECT TO teacherpro_feedback USING(true);
CREATE POLICY feedback_lookup ON platform_admin_roles FOR SELECT TO teacherpro_feedback USING(true);

-- The two permissions: platform operators get both, support staff get the tickets. Role configuration accepts them.
UPDATE platform_admin_roles SET permissions=permissions||'["feedback.moderate","support.tickets"]'::jsonb,version=version+1 WHERE code='operator' AND NOT permissions ? 'feedback.moderate';
UPDATE platform_admin_roles SET permissions=permissions||'["support.tickets"]'::jsonb,version=version+1 WHERE code='support' AND NOT permissions ? 'support.tickets';
CREATE OR REPLACE FUNCTION private.configure_platform_role(input jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE rid uuid;op uuid:=(input->>'operationId')::uuid;digest text:=encode(sha256(convert_to(input::text,'UTF8')),'hex');old_hash text;old_version bigint;BEGIN
 IF input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR input->>'reason' IS NULL OR char_length(btrim(input->>'reason')) NOT BETWEEN 5 AND 500 OR COALESCE(input->>'code','') !~ '^[a-z][a-z0-9_]{1,39}$' OR input->>'name' IS NULL OR char_length(btrim(input->>'name')) NOT BETWEEN 2 AND 100 OR jsonb_typeof(input->'permissions') IS DISTINCT FROM 'array' OR op IS NULL THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 IF jsonb_array_length(input->'permissions') NOT BETWEEN 1 AND 18 OR EXISTS(SELECT 1 FROM jsonb_array_elements(input->'permissions') p WHERE jsonb_typeof(p)<>'string') OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(input->'permissions') p WHERE p NOT IN('overview.read','users.read','users.suspend','workspaces.read','workspaces.suspend','workspaces.erase','plans.read','plans.write','subscriptions.read','trials.extend','subscriptions.activate','payments.read','audit.read','flags.read','flags.write','support.read','feedback.moderate','support.tickets')) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('platform.provision',0));SELECT payload_hash INTO old_hash FROM private.platform_provision_receipts WHERE operation_id=op;
 IF FOUND THEN IF old_hash<>digest THEN RAISE EXCEPTION 'OPERATION_CONFLICT';END IF;RETURN;END IF;
 SELECT id,version INTO rid,old_version FROM platform_admin_roles WHERE code=input->>'code' FOR UPDATE;
 IF FOUND AND old_version IS DISTINCT FROM (input->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF rid IS NULL AND COALESCE((input->>'baseVersion')::bigint,0)<>0 THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 INSERT INTO platform_admin_roles(code,name,permissions) VALUES(input->>'code',btrim(input->>'name'),input->'permissions') ON CONFLICT(code) DO UPDATE SET name=excluded.name,permissions=excluded.permissions,version=platform_admin_roles.version+1 RETURNING id INTO rid;
 INSERT INTO private.platform_provision_receipts VALUES(op,digest);
 INSERT INTO platform_audit_logs(source,action,target_type,target_id,reason,operation_id,metadata) VALUES('schema_owner','admin.role_configured','role',rid,input->>'reason',op,jsonb_build_object('code',input->>'code','permissions',input->'permissions'));
END $$;

-- ---------- helpers (not callable by the app) ----------
-- The acting teacher, only while their account is active.
CREATE FUNCTION private.feedback_actor() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE a uuid:=private.actor_id();BEGIN
 IF a IS NULL OR NOT EXISTS(SELECT 1 FROM profiles WHERE id=a AND status='active') THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 RETURN a;
END $$;
CREATE FUNCTION private.feedback_notify(recipient uuid,kind text,title text,link text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 INSERT INTO feedback_notifications(recipient_id,kind,title,link) VALUES(recipient,kind,left(title,200),link)
$$;
-- Every active admin holding a permission gets the same inbox item.
CREATE FUNCTION private.feedback_notify_staff(permission text,kind text,title text,link text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 INSERT INTO feedback_notifications(recipient_id,kind,title,link)
 SELECT m.profile_id,kind,left(title,200),link FROM platform_admin_members m JOIN platform_admin_roles r ON r.id=m.role_id JOIN profiles p ON p.id=m.profile_id
 WHERE m.status='active' AND p.status='active' AND r.permissions ? permission AND m.profile_id<>private.actor_id()
$$;
CREATE FUNCTION private.feedback_strict(cmd jsonb,allowed text[]) RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$BEGIN
 IF jsonb_typeof(cmd) IS DISTINCT FROM 'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(cmd) k WHERE NOT k=ANY(allowed)) THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
END $$;
-- Registers pictures already uploaded by the actor to their own folder (at most three per proposal, report or message).
CREATE FUNCTION private.feedback_attach(actor uuid,files jsonb,req uuid,rep uuid,msg uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE f jsonb;BEGIN
 IF files IS NULL OR files='null'::jsonb THEN RETURN;END IF;
 IF jsonb_typeof(files)<>'array' OR jsonb_array_length(files)>3 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 FOR f IN SELECT * FROM jsonb_array_elements(files) LOOP
  PERFORM private.feedback_strict(f,ARRAY['path','mime','size']);
  IF split_part(f->>'path','/',1)<>actor::text OR jsonb_typeof(f->'size')<>'number' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  BEGIN
   INSERT INTO feedback_attachments(owner_id,request_id,report_id,message_id,path,mime,size) VALUES(actor,req,rep,msg,f->>'path',f->>'mime',(f->>'size')::integer);
  EXCEPTION WHEN check_violation OR unique_violation OR not_null_violation OR invalid_text_representation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 END LOOP;
END $$;
CREATE FUNCTION private.feedback_attachments_of(req uuid,rep uuid,msg uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'mime',mime,'size',size) ORDER BY created_at),'[]') FROM feedback_attachments
 WHERE (req IS NOT NULL AND request_id=req) OR (msg IS NOT NULL AND message_id=msg) OR (rep IS NOT NULL AND msg IS NULL AND report_id=rep AND message_id IS NULL)
$$;
-- Daily limits, generous enough never to block reporting a real problem.
CREATE FUNCTION private.feedback_limit(actor uuid,what text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE n integer;BEGIN
 IF what='request' THEN SELECT count(*) INTO n FROM feedback_requests WHERE owner_id=actor AND created_at>now()-interval '1 day';IF n>=10 THEN RAISE EXCEPTION 'FEEDBACK_LIMIT';END IF;
 ELSIF what='report' THEN SELECT count(*) INTO n FROM bug_reports WHERE reporter_id=actor AND created_at>now()-interval '1 day';IF n>=30 THEN RAISE EXCEPTION 'FEEDBACK_LIMIT';END IF;
 ELSIF what='message' THEN SELECT count(*) INTO n FROM bug_report_messages WHERE sender_id=actor AND created_at>now()-interval '1 hour';IF n>=60 THEN RAISE EXCEPTION 'FEEDBACK_LIMIT';END IF;
 END IF;
END $$;
CREATE FUNCTION private.feedback_request_row(r feedback_requests,actor uuid,full_view boolean) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('id',r.id,'number',r.number,'title',r.title,'description',r.description,'category',r.category,
  'moderationStatus',r.moderation_status,'implementationStatus',r.implementation_status,'votes',r.vote_count,
  'voted',EXISTS(SELECT 1 FROM feedback_votes v WHERE v.request_id=r.id AND v.user_id=actor),
  'mine',r.owner_id=actor,'publishedAt',r.published_at,'createdAt',r.created_at,'updatedAt',r.updated_at,'version',r.version,
  'mergedInto',(SELECT jsonb_build_object('id',t.id,'number',t.number,'title',t.title) FROM feedback_requests t WHERE t.id=r.merged_into_id AND t.moderation_status='approved'),
  'note',CASE WHEN full_view OR r.owner_id=actor THEN r.moderation_note ELSE '' END,
  'attachments',private.feedback_attachments_of(r.id,NULL,NULL))
  ||CASE WHEN full_view THEN jsonb_build_object('owner',(SELECT jsonb_build_object('id',p.id,'name',p.full_name,'email',p.email) FROM profiles p WHERE p.id=r.owner_id)) ELSE '{}'::jsonb END
$$;

-- ---------- feature requests: teachers ----------
-- cmd: {title, description, category, attachments?} to create; {id, baseVersion, title, description, category} to edit
-- one's own pending or needs-revision proposal (it goes back to pending).
CREATE FUNCTION private.feedback_request_save(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();r feedback_requests;rid uuid;BEGIN
 PERFORM private.feedback_strict(cmd,ARRAY['id','baseVersion','title','description','category','attachments']);
 IF cmd ? 'id' THEN
  SELECT * INTO r FROM feedback_requests WHERE id=(cmd->>'id')::uuid FOR UPDATE;
  IF NOT FOUND OR r.owner_id<>actor THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
  IF r.moderation_status NOT IN('pending','needs_revision') THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
  IF r.version IS DISTINCT FROM (cmd->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
  BEGIN
   UPDATE feedback_requests SET title=btrim(cmd->>'title'),description=btrim(cmd->>'description'),category=cmd->>'category',moderation_status='pending',version=version+1,updated_at=now() WHERE id=r.id;
  EXCEPTION WHEN check_violation OR not_null_violation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
  INSERT INTO feedback_request_history(request_id,actor_id,action,before,after) VALUES(r.id,actor,CASE WHEN r.moderation_status='needs_revision' THEN 'resubmitted' ELSE 'edited' END,
   jsonb_build_object('title',r.title,'status',r.moderation_status),jsonb_build_object('title',btrim(cmd->>'title'),'status','pending'));
  IF r.moderation_status='needs_revision' THEN PERFORM private.feedback_notify_staff('feedback.moderate','request_submitted','اقتراح معدّل بانتظار المراجعة','/admin?tab=feedback');END IF;
  RETURN jsonb_build_object('id',r.id);
 END IF;
 PERFORM private.feedback_limit(actor,'request');
 BEGIN
  INSERT INTO feedback_requests(owner_id,title,description,category) VALUES(actor,btrim(cmd->>'title'),btrim(cmd->>'description'),cmd->>'category') RETURNING id INTO rid;
 EXCEPTION WHEN check_violation OR not_null_violation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 PERFORM private.feedback_attach(actor,cmd->'attachments',rid,NULL,NULL);
 INSERT INTO feedback_request_history(request_id,actor_id,action) VALUES(rid,actor,'created');
 PERFORM private.feedback_notify_staff('feedback.moderate','request_submitted','اقتراح جديد بانتظار المراجعة','/admin?tab=feedback');
 RETURN jsonb_build_object('id',rid);
END $$;
-- q: {scope: 'public'|'mine', search?, category?, sort?: 'newest'|'votes', page?}. Public: published proposals only.
CREATE FUNCTION private.feedback_request_list(q jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();page integer:=GREATEST(1,LEAST(1000,COALESCE((q->>'page')::integer,1)));term text:=lower(btrim(COALESCE(q->>'search','')));items jsonb;total bigint;BEGIN
 PERFORM private.feedback_strict(q,ARRAY['scope','search','category','sort','page']);
 IF q->>'scope' NOT IN('public','mine') OR char_length(term)>80 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 SELECT count(*),COALESCE(jsonb_agg(private.feedback_request_row(x,actor,false)),'[]') INTO total,items FROM (
  SELECT r.* FROM feedback_requests r
  WHERE (CASE WHEN q->>'scope'='mine' THEN r.owner_id=actor ELSE r.moderation_status='approved' AND r.merged_into_id IS NULL END)
   AND (term='' OR strpos(lower(r.title),term)>0 OR strpos(lower(r.description),term)>0)
   AND (COALESCE(q->>'category','')='' OR r.category=q->>'category')
  ORDER BY CASE WHEN q->>'sort'='votes' THEN r.vote_count END DESC NULLS LAST, COALESCE(r.published_at,r.created_at) DESC
  LIMIT 20 OFFSET (page-1)*20) x;
 SELECT count(*) INTO total FROM feedback_requests r WHERE (CASE WHEN q->>'scope'='mine' THEN r.owner_id=actor ELSE r.moderation_status='approved' AND r.merged_into_id IS NULL END)
   AND (term='' OR strpos(lower(r.title),term)>0 OR strpos(lower(r.description),term)>0) AND (COALESCE(q->>'category','')='' OR r.category=q->>'category');
 RETURN jsonb_build_object('items',items,'total',total,'page',page,'pageSize',20);
END $$;
-- A published proposal for anyone signed in; any other only for its owner and moderators. Owners see the history.
CREATE FUNCTION private.feedback_request_detail(rid uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();r feedback_requests;moderator boolean:=private.admin_permission('feedback.moderate');BEGIN
 SELECT * INTO r FROM feedback_requests WHERE id=rid;
 IF NOT FOUND OR NOT (moderator OR r.owner_id=actor OR (r.moderation_status='approved' AND r.merged_into_id IS NULL)) THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 RETURN private.feedback_request_row(r,actor,moderator)||jsonb_build_object('history',CASE WHEN moderator OR r.owner_id=actor THEN
  (SELECT COALESCE(jsonb_agg(jsonb_build_object('action',h.action,'note',h.note,'after',h.after,'at',h.created_at) ORDER BY h.created_at),'[]') FROM feedback_request_history h WHERE h.request_id=r.id)
  ELSE '[]'::jsonb END);
END $$;
-- Published proposals resembling a title being written (never anyone's unpublished one).
CREATE FUNCTION private.feedback_request_similar(title text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();words text[];BEGIN
 IF title IS NULL OR char_length(title)>120 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 SELECT array_agg(w) INTO words FROM (SELECT DISTINCT w FROM regexp_split_to_table(lower(title),'\s+') w WHERE char_length(w)>=3 LIMIT 8) s;
 IF words IS NULL THEN RETURN '[]'::jsonb;END IF;
 RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',x.id,'number',x.number,'title',x.title,'votes',x.vote_count)),'[]') FROM (
  SELECT r.id,r.number,r.title,r.vote_count,(SELECT count(*) FROM unnest(words) w WHERE strpos(lower(r.title),w)>0) hits
  FROM feedback_requests r WHERE r.moderation_status='approved' AND r.merged_into_id IS NULL ORDER BY hits DESC,r.vote_count DESC LIMIT 5) x WHERE x.hits>0);
END $$;
-- One vote per teacher on a published proposal still collecting interest; on=false withdraws it. The row is locked so
-- simultaneous clicks count once, and the count is recomputed from the votes themselves.
CREATE FUNCTION private.feedback_vote(rid uuid,on_vote boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();r feedback_requests;n integer;BEGIN
 SELECT * INTO r FROM feedback_requests WHERE id=rid FOR UPDATE;
 IF NOT FOUND OR r.moderation_status<>'approved' OR r.merged_into_id IS NOT NULL THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF on_vote AND r.implementation_status IN('shipped','deferred') THEN RAISE EXCEPTION 'VOTING_CLOSED';END IF;
 IF on_vote THEN INSERT INTO feedback_votes(request_id,user_id) VALUES(rid,actor) ON CONFLICT DO NOTHING;
 ELSE DELETE FROM feedback_votes WHERE request_id=rid AND user_id=actor;END IF;
 SELECT count(*) INTO n FROM feedback_votes WHERE request_id=rid;
 UPDATE feedback_requests SET vote_count=n WHERE id=rid;
 RETURN jsonb_build_object('voted',on_vote,'votes',n);
END $$;

-- ---------- feature requests: moderators ----------
CREATE FUNCTION private.feedback_admin_requests(q jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();page integer:=GREATEST(1,LEAST(1000,COALESCE((q->>'page')::integer,1)));term text:=lower(btrim(COALESCE(q->>'search','')));st text:=COALESCE(q->>'status','pending');items jsonb;total bigint;BEGIN
 IF NOT private.admin_permission('feedback.moderate') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM private.feedback_strict(q,ARRAY['status','search','category','sort','page']);
 IF st NOT IN('','pending','needs_revision','approved','rejected','hidden') OR char_length(term)>80 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 SELECT COALESCE(jsonb_agg(private.feedback_request_row(x,actor,true)),'[]') INTO items FROM (
  SELECT r.* FROM feedback_requests r WHERE (st='' OR r.moderation_status=st) AND (term='' OR strpos(lower(r.title),term)>0 OR r.number::text=term)
   AND (COALESCE(q->>'category','')='' OR r.category=q->>'category')
  ORDER BY CASE WHEN q->>'sort'='votes' THEN r.vote_count END DESC NULLS LAST, r.created_at DESC LIMIT 20 OFFSET (page-1)*20) x;
 SELECT count(*) INTO total FROM feedback_requests r WHERE (st='' OR r.moderation_status=st) AND (term='' OR strpos(lower(r.title),term)>0 OR r.number::text=term) AND (COALESCE(q->>'category','')='' OR r.category=q->>'category');
 RETURN jsonb_build_object('items',items,'total',total,'page',page,'pageSize',20,
  'pending',(SELECT count(*) FROM feedback_requests WHERE moderation_status='pending'));
END $$;
-- cmd: {id, baseVersion, action: approve|reject|revise|hide|roadmap|merge, note?, status?, targetId?}
CREATE FUNCTION private.feedback_moderate(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();r feedback_requests;t feedback_requests;act text:=cmd->>'action';note text:=btrim(COALESCE(cmd->>'note',''));n integer;link text;BEGIN
 IF NOT private.admin_permission('feedback.moderate') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM private.feedback_strict(cmd,ARRAY['id','baseVersion','action','note','status','targetId']);
 IF char_length(note)>1000 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 SELECT * INTO r FROM feedback_requests WHERE id=(cmd->>'id')::uuid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF r.version IS DISTINCT FROM (cmd->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF r.merged_into_id IS NOT NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
 link:='/help?idea='||r.id;
 IF act='approve' THEN
  IF r.moderation_status='approved' THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
  UPDATE feedback_requests SET moderation_status='approved',published_at=COALESCE(published_at,now()),moderation_note=note,version=version+1,updated_at=now() WHERE id=r.id;
  INSERT INTO feedback_request_history(request_id,actor_id,action,before,after,note) VALUES(r.id,actor,'approved',jsonb_build_object('status',r.moderation_status),jsonb_build_object('status','approved'),note);
  PERFORM private.feedback_notify(r.owner_id,'request_approved','نُشر اقتراحك: '||r.title,link);
 ELSIF act IN('reject','revise') THEN
  IF r.moderation_status NOT IN('pending','needs_revision') OR note='' THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
  UPDATE feedback_requests SET moderation_status=CASE WHEN act='reject' THEN 'rejected' ELSE 'needs_revision' END,moderation_note=note,version=version+1,updated_at=now() WHERE id=r.id;
  INSERT INTO feedback_request_history(request_id,actor_id,action,before,after,note) VALUES(r.id,actor,CASE WHEN act='reject' THEN 'rejected' ELSE 'revision_requested' END,jsonb_build_object('status',r.moderation_status),jsonb_build_object('status',CASE WHEN act='reject' THEN 'rejected' ELSE 'needs_revision' END),note);
  PERFORM private.feedback_notify(r.owner_id,CASE WHEN act='reject' THEN 'request_rejected' ELSE 'request_revision' END,CASE WHEN act='reject' THEN 'لم يُقبل اقتراحك: ' ELSE 'مطلوب تعديل اقتراحك: ' END||r.title,'/help?tab=mine');
 ELSIF act='hide' THEN
  IF r.moderation_status='hidden' THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
  UPDATE feedback_requests SET moderation_status='hidden',moderation_note=note,version=version+1,updated_at=now() WHERE id=r.id;
  INSERT INTO feedback_request_history(request_id,actor_id,action,before,after,note) VALUES(r.id,actor,'hidden',jsonb_build_object('status',r.moderation_status),jsonb_build_object('status','hidden'),note);
  PERFORM private.feedback_notify(r.owner_id,'request_hidden','أُخفي اقتراحك: '||r.title,'/help?tab=mine');
 ELSIF act='roadmap' THEN
  IF r.moderation_status<>'approved' OR cmd->>'status' NOT IN('collecting_votes','under_review','planned','in_progress','shipped','deferred') OR cmd->>'status'=r.implementation_status THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
  UPDATE feedback_requests SET implementation_status=cmd->>'status',version=version+1,updated_at=now() WHERE id=r.id;
  INSERT INTO feedback_request_history(request_id,actor_id,action,before,after,note) VALUES(r.id,actor,'roadmap',jsonb_build_object('implementation',r.implementation_status),jsonb_build_object('implementation',cmd->>'status'),note);
  PERFORM private.feedback_notify(r.owner_id,'request_roadmap','تحديث على اقتراحك: '||r.title,link);
  -- Voters hear about work starting and shipping, once per stage, the owner only once.
  IF cmd->>'status' IN('in_progress','shipped') THEN
   INSERT INTO feedback_notifications(recipient_id,kind,title,link)
   SELECT v.user_id,'request_roadmap',CASE WHEN cmd->>'status'='shipped' THEN 'أُضيف ما صوّتَّ له: ' ELSE 'بدأ العمل على ما صوّتَّ له: ' END||r.title,link
   FROM feedback_votes v WHERE v.request_id=r.id AND v.user_id<>r.owner_id;
  END IF;
 ELSIF act='merge' THEN
  -- Into a published proposal: each voter keeps one vote on it, the duplicate is hidden and points to it.
  SELECT * INTO t FROM feedback_requests WHERE id=(cmd->>'targetId')::uuid FOR UPDATE;
  IF NOT FOUND OR t.id=r.id OR t.moderation_status<>'approved' OR t.merged_into_id IS NOT NULL THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
  INSERT INTO feedback_votes(request_id,user_id,created_at) SELECT t.id,v.user_id,v.created_at FROM feedback_votes v WHERE v.request_id=r.id ON CONFLICT DO NOTHING;
  -- The duplicate's owner supports the merged proposal too.
  INSERT INTO feedback_votes(request_id,user_id) VALUES(t.id,r.owner_id) ON CONFLICT DO NOTHING;
  DELETE FROM feedback_votes WHERE request_id=r.id;
  SELECT count(*) INTO n FROM feedback_votes WHERE request_id=t.id;
  UPDATE feedback_requests SET vote_count=n,version=version+1,updated_at=now() WHERE id=t.id;
  UPDATE feedback_requests SET moderation_status='hidden',merged_into_id=t.id,published_at=COALESCE(published_at,now()),vote_count=0,moderation_note=note,version=version+1,updated_at=now() WHERE id=r.id;
  INSERT INTO feedback_request_history(request_id,actor_id,action,before,after,note) VALUES
   (r.id,actor,'merged_into',jsonb_build_object('status',r.moderation_status,'votes',r.vote_count),jsonb_build_object('into',t.id,'number',t.number),note),
   (t.id,actor,'merged_from',jsonb_build_object('votes',t.vote_count),jsonb_build_object('from',r.id,'number',r.number,'votes',n),note);
  PERFORM private.feedback_notify(r.owner_id,'request_merged','دُمج اقتراحك مع اقتراح مشابه: '||t.title,'/help?idea='||t.id);
 ELSE RAISE EXCEPTION 'INVALID_INPUT';
 END IF;
 RETURN jsonb_build_object('id',r.id);
END $$;

-- ---------- bug reports: teachers ----------
-- cmd: {category, description, steps?, expected?, actual?, route?, diagnostics?, attachments?}
CREATE FUNCTION private.bug_report_create(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();rid uuid;ticket text;d jsonb:=COALESCE(cmd->'diagnostics','{}');BEGIN
 PERFORM private.feedback_strict(cmd,ARRAY['category','description','steps','expected','actual','route','diagnostics','attachments']);
 -- Only these harmless facts are kept; anything else sent is dropped.
 IF jsonb_typeof(d)<>'object' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 SELECT COALESCE(jsonb_object_agg(k,left(v,80)),'{}') INTO d FROM jsonb_each_text(d) e(k,v) WHERE k IN('appVersion','device','screen','language');
 PERFORM private.feedback_limit(actor,'report');
 ticket:='MSR-'||lpad(nextval('bug_ticket_seq')::text,4,'0');
 BEGIN
  INSERT INTO bug_reports(ticket_number,reporter_id,category,description,steps,expected,actual,route,diagnostics,priority)
  VALUES(ticket,actor,cmd->>'category',btrim(cmd->>'description'),btrim(COALESCE(cmd->>'steps','')),btrim(COALESCE(cmd->>'expected','')),btrim(COALESCE(cmd->>'actual','')),COALESCE(cmd->>'route',''),d,
   CASE WHEN cmd->>'category'='security' THEN 'high' ELSE 'medium' END) RETURNING id INTO rid;
 EXCEPTION WHEN check_violation OR not_null_violation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 PERFORM private.feedback_attach(actor,cmd->'attachments',NULL,rid,NULL);
 INSERT INTO bug_report_events(report_id,actor_id,kind,after) VALUES(rid,actor,'created','new');
 PERFORM private.feedback_notify_staff('support.tickets','report_submitted',CASE WHEN cmd->>'category'='security' THEN 'بلاغ أمني جديد ' ELSE 'بلاغ جديد ' END||ticket,'/admin?tab=feedback&ticket='||rid);
 RETURN jsonb_build_object('id',rid,'ticketNumber',ticket);
END $$;
CREATE FUNCTION private.bug_report_row(b bug_reports,staff boolean) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT jsonb_build_object('id',b.id,'ticketNumber',b.ticket_number,'category',b.category,'description',b.description,'steps',b.steps,
  'expected',b.expected,'actual',b.actual,'route',b.route,'status',b.status,'priority',b.priority,'createdAt',b.created_at,'updatedAt',b.updated_at,
  'version',b.version,'unread',CASE WHEN staff THEN b.staff_unread ELSE b.reporter_unread END)
 ||CASE WHEN staff THEN jsonb_build_object('diagnostics',b.diagnostics,
   'reporter',(SELECT jsonb_build_object('id',p.id,'name',p.full_name,'email',p.email) FROM profiles p WHERE p.id=b.reporter_id),
   'assignedTo',(SELECT jsonb_build_object('id',p.id,'name',p.full_name) FROM profiles p WHERE p.id=b.assigned_to)) ELSE '{}'::jsonb END
$$;
CREATE FUNCTION private.bug_report_list_own(page integer) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();p integer:=GREATEST(1,LEAST(1000,COALESCE(page,1)));BEGIN
 RETURN jsonb_build_object('items',(SELECT COALESCE(jsonb_agg(private.bug_report_row(b,false) ORDER BY b.updated_at DESC),'[]') FROM (
   SELECT * FROM bug_reports WHERE reporter_id=actor ORDER BY updated_at DESC LIMIT 20 OFFSET (p-1)*20) b),
  'total',(SELECT count(*) FROM bug_reports WHERE reporter_id=actor),'page',p,'pageSize',20);
END $$;
-- The reporter or support staff; the reporter never sees internal notes or staff-only events. Opening marks it read.
CREATE FUNCTION private.bug_report_detail(rid uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();b bug_reports;staff boolean:=private.admin_permission('support.tickets');BEGIN
 SELECT * INTO b FROM bug_reports WHERE id=rid;
 IF NOT FOUND OR NOT (staff OR b.reporter_id=actor) THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF staff AND b.staff_unread THEN UPDATE bug_reports SET staff_unread=false WHERE id=rid;
 ELSIF b.reporter_id=actor AND b.reporter_unread THEN UPDATE bug_reports SET reporter_unread=false WHERE id=rid;END IF;
 RETURN private.bug_report_row(b,staff)||jsonb_build_object(
  'attachments',private.feedback_attachments_of(NULL,b.id,NULL),
  'messages',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',m.id,'body',m.body,'internal',m.internal_only,'at',m.created_at,
     'mine',m.sender_id=actor,'fromStaff',m.sender_id<>b.reporter_id,
     'sender',CASE WHEN staff OR m.sender_id=actor THEN (SELECT p.full_name FROM profiles p WHERE p.id=m.sender_id) ELSE NULL END,
     'attachments',private.feedback_attachments_of(NULL,b.id,m.id)) ORDER BY m.created_at),'[]')
   FROM bug_report_messages m WHERE m.report_id=b.id AND (staff OR NOT m.internal_only)),
  'events',(SELECT COALESCE(jsonb_agg(jsonb_build_object('kind',e.kind,'before',e.before,'after',e.after,'at',e.created_at) ORDER BY e.created_at),'[]')
   FROM bug_report_events e WHERE e.report_id=b.id AND (staff OR NOT e.staff_only)));
END $$;
-- cmd: {id, body, internal?, attachments?}. Internal notes are for staff only.
CREATE FUNCTION private.bug_report_reply(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();b bug_reports;staff boolean:=private.admin_permission('support.tickets');internal boolean:=COALESCE((cmd->>'internal')::boolean,false);mid uuid;BEGIN
 PERFORM private.feedback_strict(cmd,ARRAY['id','body','internal','attachments']);
 SELECT * INTO b FROM bug_reports WHERE id=(cmd->>'id')::uuid FOR UPDATE;
 IF NOT FOUND OR NOT (staff OR b.reporter_id=actor) THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF internal AND NOT staff THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM private.feedback_limit(actor,'message');
 BEGIN
  INSERT INTO bug_report_messages(report_id,sender_id,body,internal_only) VALUES(b.id,actor,btrim(cmd->>'body'),internal) RETURNING id INTO mid;
 EXCEPTION WHEN check_violation OR not_null_violation THEN RAISE EXCEPTION 'INVALID_INPUT';END;
 PERFORM private.feedback_attach(actor,cmd->'attachments',NULL,b.id,mid);
 IF internal THEN UPDATE bug_reports SET updated_at=now() WHERE id=b.id;
 ELSIF actor=b.reporter_id THEN
  UPDATE bug_reports SET staff_unread=true,status=CASE WHEN status='waiting_for_reporter' THEN 'triaged' ELSE status END,version=version+1,updated_at=now() WHERE id=b.id;
  PERFORM private.feedback_notify_staff('support.tickets','report_reporter_reply','ردّ جديد على البلاغ '||b.ticket_number,'/admin?tab=feedback&ticket='||b.id);
 ELSE
  UPDATE bug_reports SET reporter_unread=true,version=version+1,updated_at=now() WHERE id=b.id;
  PERFORM private.feedback_notify(b.reporter_id,'report_reply','ردّ الدعم على بلاغك '||b.ticket_number,'/help?ticket='||b.id);
 END IF;
 RETURN jsonb_build_object('id',mid);
END $$;
-- The reporter's own steps: confirm a fix (closes it) or reopen a fixed or closed report.
CREATE FUNCTION private.bug_report_reporter_action(rid uuid,act text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();b bug_reports;next_status text;BEGIN
 SELECT * INTO b FROM bug_reports WHERE id=rid FOR UPDATE;
 IF NOT FOUND OR b.reporter_id<>actor THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF act='confirm' AND b.status='fixed' THEN next_status:='closed';
 ELSIF act='reopen' AND b.status IN('fixed','closed') THEN next_status:='reopened';
 ELSE RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
 UPDATE bug_reports SET status=next_status,staff_unread=true,version=version+1,updated_at=now() WHERE id=rid;
 INSERT INTO bug_report_events(report_id,actor_id,kind,before,after) VALUES(rid,actor,CASE WHEN act='confirm' THEN 'confirmed' ELSE 'reopened' END,b.status,next_status);
 PERFORM private.feedback_notify_staff('support.tickets','report_reporter_reply',CASE WHEN act='confirm' THEN 'أكّد المبلِّغ الإصلاح '||b.ticket_number ELSE 'أعاد المبلِّغ فتح البلاغ '||b.ticket_number END,'/admin?tab=feedback&ticket='||rid);
 RETURN jsonb_build_object('status',next_status);
END $$;

-- ---------- bug reports: support staff ----------
CREATE FUNCTION private.bug_report_admin_list(q jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE page integer:=GREATEST(1,LEAST(1000,COALESCE((q->>'page')::integer,1)));term text:=upper(btrim(COALESCE(q->>'search','')));items jsonb;total bigint;BEGIN
 PERFORM private.feedback_actor();
 IF NOT private.admin_permission('support.tickets') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM private.feedback_strict(q,ARRAY['status','priority','category','search','unread','sort','page']);
 IF char_length(term)>80 THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 SELECT COALESCE(jsonb_agg(private.bug_report_row(x,true)),'[]') INTO items FROM (
  SELECT b.* FROM bug_reports b WHERE (COALESCE(q->>'status','')='' OR b.status=q->>'status') AND (COALESCE(q->>'priority','')='' OR b.priority=q->>'priority')
   AND (COALESCE(q->>'category','')='' OR b.category=q->>'category') AND (NOT COALESCE((q->>'unread')::boolean,false) OR b.staff_unread)
   AND (term='' OR b.ticket_number=term OR strpos(upper(b.description),term)>0)
  ORDER BY b.staff_unread DESC, CASE WHEN q->>'sort'='priority' THEN array_position(ARRAY['critical','high','medium','low'],b.priority) END NULLS LAST, b.updated_at DESC
  LIMIT 20 OFFSET (page-1)*20) x;
 SELECT count(*) INTO total FROM bug_reports b WHERE (COALESCE(q->>'status','')='' OR b.status=q->>'status') AND (COALESCE(q->>'priority','')='' OR b.priority=q->>'priority')
   AND (COALESCE(q->>'category','')='' OR b.category=q->>'category') AND (NOT COALESCE((q->>'unread')::boolean,false) OR b.staff_unread)
   AND (term='' OR b.ticket_number=term OR strpos(upper(b.description),term)>0);
 RETURN jsonb_build_object('items',items,'total',total,'page',page,'pageSize',20,'unread',(SELECT count(*) FROM bug_reports WHERE staff_unread),
  'staff',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name) ORDER BY p.full_name),'[]') FROM platform_admin_members m JOIN platform_admin_roles r ON r.id=m.role_id JOIN profiles p ON p.id=m.profile_id
    WHERE m.status='active' AND p.status='active' AND r.permissions ? 'support.tickets'));
END $$;
-- cmd: {id, baseVersion, status?, priority?, assignedTo? (null to unassign)}
CREATE FUNCTION private.bug_report_admin_update(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();b bug_reports;st text:=cmd->>'status';pr text:=cmd->>'priority';who uuid;BEGIN
 IF NOT private.admin_permission('support.tickets') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 PERFORM private.feedback_strict(cmd,ARRAY['id','baseVersion','status','priority','assignedTo']);
 SELECT * INTO b FROM bug_reports WHERE id=(cmd->>'id')::uuid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF b.version IS DISTINCT FROM (cmd->>'baseVersion')::bigint THEN RAISE EXCEPTION 'VERSION_CONFLICT';END IF;
 IF st IS NOT NULL AND st<>b.status THEN
  -- No going back to «new»; «reopened» only from fixed or closed.
  IF st NOT IN('triaged','in_progress','waiting_for_reporter','fixed','closed','reopened') OR (st='reopened' AND b.status NOT IN('fixed','closed')) THEN RAISE EXCEPTION 'INVALID_TRANSITION';END IF;
  UPDATE bug_reports SET status=st,reporter_unread=true,version=version+1,updated_at=now() WHERE id=b.id;
  INSERT INTO bug_report_events(report_id,actor_id,kind,before,after) VALUES(b.id,actor,'status',b.status,st);
  PERFORM private.feedback_notify(b.reporter_id,'report_status','تغيّرت حالة بلاغك '||b.ticket_number,'/help?ticket='||b.id);
 END IF;
 IF pr IS NOT NULL AND pr<>b.priority THEN
  IF pr NOT IN('critical','high','medium','low') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  UPDATE bug_reports SET priority=pr,version=version+1,updated_at=now() WHERE id=b.id;
  INSERT INTO bug_report_events(report_id,actor_id,kind,before,after,staff_only) VALUES(b.id,actor,'priority',b.priority,pr,true);
 END IF;
 IF cmd ? 'assignedTo' THEN
  who:=NULLIF(cmd->>'assignedTo','')::uuid;
  IF who IS NOT NULL AND NOT EXISTS(SELECT 1 FROM platform_admin_members m JOIN platform_admin_roles r ON r.id=m.role_id WHERE m.profile_id=who AND m.status='active' AND r.permissions ? 'support.tickets') THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
  IF who IS DISTINCT FROM b.assigned_to THEN
   UPDATE bug_reports SET assigned_to=who,version=version+1,updated_at=now() WHERE id=b.id;
   INSERT INTO bug_report_events(report_id,actor_id,kind,before,after,staff_only) VALUES(b.id,actor,'assigned',COALESCE(b.assigned_to::text,''),COALESCE(who::text,''),true);
  END IF;
 END IF;
 RETURN jsonb_build_object('id',b.id);
END $$;

-- ---------- attachments, inbox and counters ----------
-- The storage path of an attachment, only for whoever may see it: its owner; a published proposal's pictures for
-- anyone signed in; moderators for proposals; the reporter and support staff for reports.
CREATE FUNCTION private.feedback_attachment_path(aid uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();a feedback_attachments;ok boolean;BEGIN
 SELECT * INTO a FROM feedback_attachments WHERE id=aid;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF a.request_id IS NOT NULL THEN
  SELECT a.owner_id=actor OR private.admin_permission('feedback.moderate') OR (r.moderation_status='approved' AND r.merged_into_id IS NULL) INTO ok FROM feedback_requests r WHERE r.id=a.request_id;
 ELSE
  SELECT b.reporter_id=actor OR private.admin_permission('support.tickets') INTO ok FROM bug_reports b WHERE b.id=a.report_id;
  IF ok AND a.message_id IS NOT NULL AND NOT private.admin_permission('support.tickets') THEN
   SELECT NOT internal_only INTO ok FROM bug_report_messages WHERE id=a.message_id;
  END IF;
 END IF;
 IF NOT COALESCE(ok,false) THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 RETURN a.path;
END $$;
CREATE FUNCTION private.feedback_inbox(page integer) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();p integer:=GREATEST(1,LEAST(1000,COALESCE(page,1)));BEGIN
 RETURN jsonb_build_object('items',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',n.id,'kind',n.kind,'title',n.title,'link',n.link,'read',n.read_at IS NOT NULL,'at',n.created_at) ORDER BY n.created_at DESC),'[]')
  FROM (SELECT * FROM feedback_notifications WHERE recipient_id=actor ORDER BY created_at DESC LIMIT 30 OFFSET (p-1)*30) n),'page',p);
END $$;
-- ids: the notifications to mark read (only the actor's own); null marks all.
CREATE FUNCTION private.feedback_inbox_read(ids uuid[]) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();n integer;BEGIN
 UPDATE feedback_notifications SET read_at=now() WHERE recipient_id=actor AND read_at IS NULL AND (ids IS NULL OR id=ANY(ids));
 GET DIAGNOSTICS n=ROW_COUNT;RETURN n;
END $$;
CREATE FUNCTION private.feedback_counts() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.feedback_actor();BEGIN
 RETURN jsonb_build_object('notifications',(SELECT count(*) FROM feedback_notifications WHERE recipient_id=actor AND read_at IS NULL),
  'tickets',(SELECT count(*) FROM bug_reports WHERE reporter_id=actor AND reporter_unread),
  'pendingProposals',CASE WHEN private.admin_permission('feedback.moderate') THEN (SELECT count(*) FROM feedback_requests WHERE moderation_status='pending') END,
  'newReports',CASE WHEN private.admin_permission('support.tickets') THEN (SELECT count(*) FROM bug_reports WHERE staff_unread) END);
END $$;
-- For Storage policies (see the postgres-only part): a teacher uploads only into their own folder, and reads an object
-- only through the same checks as private.feedback_attachment_path.
CREATE FUNCTION private.feedback_storage_owner(folder text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
 SELECT folder ~ '^[0-9a-f-]{36}$' AND folder=COALESCE(NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'sub','') AND EXISTS(SELECT 1 FROM profiles WHERE id=folder::uuid AND status='active')
$$;
CREATE FUNCTION private.feedback_storage_read(object_name text) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE who text:=NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'sub';aid uuid;BEGIN
 IF who IS NULL OR who !~ '^[0-9a-f-]{36}$' THEN RETURN false;END IF;
 -- An object not yet registered is readable by its uploader only (checked right after upload).
 SELECT id INTO aid FROM feedback_attachments WHERE path=object_name;
 IF aid IS NULL THEN RETURN split_part(object_name,'/',1)=who;END IF;
 PERFORM set_config('app.actor_id',who,true);
 BEGIN PERFORM private.feedback_attachment_path(aid);RETURN true;
 EXCEPTION WHEN OTHERS THEN RETURN false;END;
END $$;

DO $$DECLARE f text;BEGIN FOREACH f IN ARRAY ARRAY['feedback_actor()','feedback_notify(uuid,text,text,text)','feedback_notify_staff(text,text,text,text)','feedback_strict(jsonb,text[])','feedback_attach(uuid,jsonb,uuid,uuid,uuid)','feedback_attachments_of(uuid,uuid,uuid)','feedback_limit(uuid,text)','feedback_request_row(feedback_requests,uuid,boolean)','feedback_request_save(jsonb)','feedback_request_list(jsonb)','feedback_request_detail(uuid)','feedback_request_similar(text)','feedback_vote(uuid,boolean)','feedback_admin_requests(jsonb)','feedback_moderate(jsonb)','bug_report_create(jsonb)','bug_report_row(bug_reports,boolean)','bug_report_list_own(integer)','bug_report_detail(uuid)','bug_report_reply(jsonb)','bug_report_reporter_action(uuid,text)','bug_report_admin_list(jsonb)','bug_report_admin_update(jsonb)','feedback_attachment_path(uuid)','feedback_inbox(integer)','feedback_inbox_read(uuid[])','feedback_counts()','feedback_storage_owner(text)','feedback_storage_read(text)'] LOOP
 EXECUTE format('ALTER FUNCTION private.%s OWNER TO teacherpro_feedback',f);
 EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC',f);
END LOOP;END $$;
-- The app calls only the entry points; the helpers stay with their owner.
GRANT EXECUTE ON FUNCTION private.feedback_request_save(jsonb),private.feedback_request_list(jsonb),private.feedback_request_detail(uuid),
 private.feedback_request_similar(text),private.feedback_vote(uuid,boolean),private.feedback_admin_requests(jsonb),private.feedback_moderate(jsonb),
 private.bug_report_create(jsonb),private.bug_report_list_own(integer),private.bug_report_detail(uuid),private.bug_report_reply(jsonb),
 private.bug_report_reporter_action(uuid,text),private.bug_report_admin_list(jsonb),private.bug_report_admin_update(jsonb),
 private.feedback_attachment_path(uuid),private.feedback_inbox(integer),private.feedback_inbox_read(uuid[]),private.feedback_counts() TO teacherpro_app;
-- Supabase Storage asks these two as the signed-in user (role authenticated), through storage_rules only.
CREATE FUNCTION storage_rules.feedback_upload(folder text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT private.feedback_storage_owner(folder)
$$;
CREATE FUNCTION storage_rules.feedback_read(object_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT private.feedback_storage_read(object_name)
$$;
GRANT USAGE, CREATE ON SCHEMA storage_rules TO teacherpro_feedback;
ALTER FUNCTION storage_rules.feedback_upload(text) OWNER TO teacherpro_feedback;
ALTER FUNCTION storage_rules.feedback_read(text) OWNER TO teacherpro_feedback;
REVOKE ALL ON FUNCTION storage_rules.feedback_upload(text), storage_rules.feedback_read(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.feedback_storage_owner(text), private.feedback_storage_read(text) TO teacherpro_feedback;
REVOKE CREATE ON SCHEMA storage_rules FROM teacherpro_feedback;
DO $$BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
  GRANT EXECUTE ON FUNCTION storage_rules.feedback_upload(text), storage_rules.feedback_read(text) TO authenticated;
 END IF;
END $$;
REVOKE CREATE ON SCHEMA private FROM teacherpro_feedback;
REVOKE teacherpro_feedback, teacherpro_guard, teacherpro_bootstrap FROM CURRENT_USER;

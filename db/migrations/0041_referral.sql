-- Invite a friend, get a free month. Each school's invite code is its short request code (the start of the school id,
-- as in 0038). A new teacher who signed up through a friend's link is recorded here right after onboarding (only a
-- brand-new school on its first trial counts). When that friend activates a paid plan for the first time, the inviting
-- school gets one month added to its subscription. The reward is given once per school: one friend only.
GRANT teacherpro_bootstrap TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_bootstrap;
CREATE TABLE referrals(
 referred_workspace_id uuid PRIMARY KEY REFERENCES workspaces(id),
 referrer_workspace_id uuid NOT NULL REFERENCES workspaces(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 rewarded_at timestamptz,
 CHECK(referred_workspace_id<>referrer_workspace_id)
);
CREATE INDEX referrals_referrer ON referrals(referrer_workspace_id);
-- One reward per inviting school.
CREATE UNIQUE INDEX referrals_one_reward ON referrals(referrer_workspace_id) WHERE rewarded_at IS NOT NULL;
ALTER TABLE referrals ENABLE ROW LEVEL SECURITY;ALTER TABLE referrals FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON referrals TO teacherpro_bootstrap;
CREATE POLICY referral_scope ON referrals TO teacherpro_bootstrap USING(true) WITH CHECK(true);

CREATE FUNCTION private.referral_code(wid uuid) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT upper(left(replace(wid::text,'-',''),8))
$$;

-- The invite card of a school: its code and whether a friend joined or the free month was already given.
CREATE FUNCTION private.referral_info(wid uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF NOT EXISTS(SELECT 1 FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id
  WHERE m.workspace_id=wid AND m.profile_id=actor AND m.status='active' AND w.status='active') THEN RAISE EXCEPTION 'FORBIDDEN';END IF;
 RETURN jsonb_build_object(
  'code',private.referral_code(wid),
  'joined',(SELECT count(*) FROM referrals WHERE referrer_workspace_id=wid),
  'rewardedAt',(SELECT rewarded_at FROM referrals WHERE referrer_workspace_id=wid AND rewarded_at IS NOT NULL));
END $$;

-- Called by the server right after onboarding when the teacher came through an invite link. Quietly ignores a code
-- that matches no school (or the teacher's own), and a school that is not new or not on its first trial.
CREATE FUNCTION private.referral_claim(code text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();mine uuid;theirs uuid;matches integer;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF code IS NULL OR code !~ '^[0-9A-Fa-f]{8}$' THEN RETURN false;END IF;
 SELECT w.id INTO mine FROM workspaces w JOIN subscriptions s ON s.workspace_id=w.id
  WHERE w.created_by=actor AND w.status='active' AND w.created_at>now()-interval '3 days' AND s.status='trialing'
  ORDER BY w.created_at DESC LIMIT 1;
 IF mine IS NULL THEN RETURN false;END IF;
 SELECT count(*),min(id::text)::uuid INTO matches,theirs FROM workspaces
  WHERE private.referral_code(id)=upper(code) AND status='active' AND created_by IS DISTINCT FROM actor;
 IF matches<>1 OR theirs=mine THEN RETURN false;END IF;
 INSERT INTO referrals(referred_workspace_id,referrer_workspace_id) VALUES(mine,theirs) ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $$;

-- A friend's first paid activation (by an administrator or a payment) adds one month to the inviting school, once.
CREATE FUNCTION private.referral_reward() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE r referrals%ROWTYPE;s subscriptions%ROWTYPE;trial boolean;
BEGIN
 -- The inviting school's own update below must not reward its own inviter.
 IF pg_trigger_depth()>1 THEN RETURN NULL;END IF;
 IF EXISTS(SELECT 1 FROM subscription_plans WHERE id=NEW.plan_id AND code='trial') THEN RETURN NULL;END IF;
 SELECT * INTO r FROM referrals WHERE referred_workspace_id=NEW.workspace_id AND rewarded_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF EXISTS(SELECT 1 FROM referrals WHERE referrer_workspace_id=r.referrer_workspace_id AND rewarded_at IS NOT NULL) THEN RETURN NULL;END IF;
 PERFORM 1 FROM workspaces WHERE id=r.referrer_workspace_id AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT * INTO s FROM subscriptions WHERE workspace_id=r.referrer_workspace_id FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 trial:=EXISTS(SELECT 1 FROM subscription_plans WHERE id=s.plan_id AND code='trial');
 UPDATE subscriptions SET
  status=CASE WHEN s.status IN('active','trialing') AND s.current_period_end>now() THEN s.status WHEN trial THEN 'trialing' ELSE 'active' END,
  current_period_end=greatest(s.current_period_end,now())+interval '1 month',
  canceled_at=CASE WHEN s.status IN('active','trialing') AND s.current_period_end>now() THEN canceled_at ELSE NULL END,
  version=version+1
 WHERE id=s.id;
 UPDATE workspaces SET version=version+1 WHERE id=r.referrer_workspace_id;
 UPDATE referrals SET rewarded_at=now() WHERE referred_workspace_id=r.referred_workspace_id;
 RETURN NULL;
END $$;
CREATE TRIGGER referral_reward AFTER UPDATE OF status ON subscriptions FOR EACH ROW
 WHEN (NEW.status='active' AND OLD.status IS DISTINCT FROM 'active') EXECUTE FUNCTION private.referral_reward();

ALTER FUNCTION private.referral_code(uuid) OWNER TO teacherpro_bootstrap;
ALTER FUNCTION private.referral_info(uuid) OWNER TO teacherpro_bootstrap;
ALTER FUNCTION private.referral_claim(text) OWNER TO teacherpro_bootstrap;
ALTER FUNCTION private.referral_reward() OWNER TO teacherpro_bootstrap;
REVOKE ALL ON FUNCTION private.referral_info(uuid),private.referral_claim(text),private.referral_reward() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.referral_info(uuid),private.referral_claim(text) TO teacherpro_app;
REVOKE CREATE ON SCHEMA private FROM teacherpro_bootstrap;
REVOKE teacherpro_bootstrap FROM CURRENT_USER;

-- Fix for 0040: the email hash is kept before any school is erased. Erasing a school also anonymizes members with no
-- other active school (email removed), so a teacher whose other membership was revoked first lost the hash.
GRANT teacherpro_erasure TO CURRENT_USER;
GRANT CREATE ON SCHEMA private TO teacherpro_erasure;
CREATE OR REPLACE FUNCTION private.account_delete(cmd jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=private.actor_id();w record;erased integer:=0;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED';END IF;
 IF cmd->>'confirm' IS DISTINCT FROM 'احذف حسابي' THEN RAISE EXCEPTION 'INVALID_INPUT';END IF;
 PERFORM 1 FROM profiles WHERE id=actor AND status IN('active','suspended') FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND';END IF;
 IF EXISTS(SELECT 1 FROM platform_admin_members WHERE profile_id=actor AND status='active') THEN RAISE EXCEPTION 'PROTECTED_ADMIN';END IF;
 -- The email is forgotten with the profile; only its one-way hash stays, so it cannot take a second trial.
 INSERT INTO trial_history(email_hash) SELECT encode(sha256(convert_to(lower(btrim(email)),'UTF8')),'hex') FROM profiles WHERE id=actor AND email IS NOT NULL ON CONFLICT DO NOTHING;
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
REVOKE CREATE ON SCHEMA private FROM teacherpro_erasure;
REVOKE teacherpro_erasure FROM CURRENT_USER;

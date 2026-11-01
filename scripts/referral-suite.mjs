import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Invite a friend: a new school claims the inviter's code once; the inviter gets one month when the friend first pays,
// and only for one friend. Codes of no school, the teacher's own code and returning (no-trial) schools are ignored.
export async function referralSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = name => {
    count++;
    console.log(`PASS referral: ${name}`);
  };
  const su = () => db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
  const as = async id => {
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [id]);
  };
  const input = email => ({
    operationId: randomUUID(),
    fullName: 'Teacher',
    schoolName: 'School',
    workspaceName: 'School',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A'], subjects: ['Math']}],
    signInEmail: email,
  });
  const onboard = async (id, email) => {
    await as(id);
    return (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input(email))])).rows[0].id;
  };
  const claim = async (id, code) => {
    await as(id);
    return (await db.query('SELECT private.referral_claim($1) ok', [code])).rows[0].ok;
  };
  const info = async (id, wid) => {
    await as(id);
    return (await db.query('SELECT private.referral_info($1) i', [wid])).rows[0].i;
  };
  const code = wid => wid.replace(/-/g, '').slice(0, 8).toUpperCase();
  const end = async wid => {
    await su();
    return (await db.query('SELECT status,current_period_end e FROM subscriptions WHERE workspace_id=$1', [wid]))
      .rows[0];
  };
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,100,10,4)');
    const paid = (
      await db.query(
        "INSERT INTO subscription_plans(code,name,trial_days,price_iqd,period_months,published) VALUES('referral_paid','Paid',1,5000,1,true) RETURNING id"
      )
    ).rows[0].id;
    const inviter = randomUUID(),
      friend = randomUUID(),
      second = randomUUID(),
      returning = randomUUID();
    const home = await onboard(inviter, 'inviter@example.com');
    const fw = await onboard(friend, 'friend@example.com');
    const sw = await onboard(second, 'second@example.com');
    assert.deepEqual(await info(inviter, home), {code: code(home), joined: 0, rewardedAt: null});
    await as(friend);
    await db.exec('SAVEPOINT referral_forbidden');
    await assert.rejects(db.query('SELECT private.referral_info($1)', [home]), /FORBIDDEN/);
    await db.exec('ROLLBACK TO SAVEPOINT referral_forbidden');
    pass('a school sees its own invite code; another teacher cannot read it');
    assert.equal(await claim(friend, 'ZZZZZZZZ'), false);
    assert.equal(await claim(friend, '00000000'), false);
    assert.equal(await claim(friend, code(fw)), false);
    assert.equal(await claim(friend, code(home).toLowerCase()), true);
    assert.equal(await claim(friend, code(sw)), false);
    assert.equal(await claim(second, code(home)), true);
    assert.equal((await info(inviter, home)).joined, 2);
    pass('a new school claims one inviter; unknown codes and its own code are ignored');
    // A deleted email signing up again has no trial, so it cannot be counted as an invited friend.
    await su();
    await db.query(
      "INSERT INTO trial_history(email_hash) VALUES(encode(sha256(convert_to('again@example.com','UTF8')),'hex'))"
    );
    await onboard(returning, 'again@example.com');
    assert.equal(await claim(returning, code(home)), false);
    pass('a returning email without a trial cannot be claimed as a friend');
    const before = await end(home);
    await db.query("UPDATE subscriptions SET status='active',plan_id=$2 WHERE workspace_id=$1", [fw, paid]);
    const after = await end(home);
    assert.equal(after.status, 'trialing');
    const days = (after.e - before.e) / 864e5;
    assert.ok(days >= 28 && days <= 31, String(days));
    assert.ok((await info(inviter, home)).rewardedAt);
    pass("the friend's first paid activation adds one month to the inviter");
    await su();
    await db.query("UPDATE subscriptions SET status='active',plan_id=$2 WHERE workspace_id=$1", [sw, paid]);
    assert.deepEqual(await end(home), after);
    await db.query("UPDATE subscriptions SET status='expired' WHERE workspace_id=$1", [fw]);
    await db.query("UPDATE subscriptions SET status='active' WHERE workspace_id=$1", [fw]);
    assert.deepEqual(await end(home), after);
    pass('the reward is given once: a second friend or a renewal adds nothing');
    // An expired inviter is revived for the month.
    const third = randomUUID(),
      later = randomUUID();
    const tw = await onboard(third, 'third@example.com');
    const lw = await onboard(later, 'later@example.com');
    assert.equal(await claim(later, code(tw)), true);
    await su();
    await db.query(
      "UPDATE subscriptions SET status='expired',current_period_end=starts_at+interval '1 second' WHERE workspace_id=$1",
      [tw]
    );
    await db.query("UPDATE subscriptions SET status='active',plan_id=$2 WHERE workspace_id=$1", [lw, paid]);
    const revived = await end(tw);
    assert.equal(revived.status, 'trialing');
    assert.ok(revived.e > new Date(Date.now() + 27 * 864e5));
    pass('an expired inviter gets the month from today');
    // FREE (0045): a friend moving to FREE is not a payment; upgrading from FREE is, and a FREE inviter gets a trial month.
    const host = randomUUID(),
      guest = randomUUID();
    const hw = await onboard(host, 'host@example.com');
    const gw = await onboard(guest, 'guest@example.com');
    assert.equal(await claim(guest, code(hw)), true);
    await su();
    const freePlan = (await db.query("SELECT id FROM subscription_plans WHERE code='free'")).rows[0].id;
    await db.query(
      "UPDATE subscriptions SET plan_id=$2,status='active',current_period_end='9999-12-31' WHERE workspace_id=$1",
      [gw, freePlan]
    );
    await db.query(
      "UPDATE subscriptions SET plan_id=$2,status='active',current_period_end='9999-12-31' WHERE workspace_id=$1",
      [hw, freePlan]
    );
    assert.equal((await info(host, hw)).rewardedAt, null);
    await su();
    await db.query('UPDATE subscriptions SET plan_id=$2 WHERE workspace_id=$1', [gw, paid]);
    assert.ok((await info(host, hw)).rewardedAt);
    await su();
    const hostSub = (
      await db.query(
        'SELECT p.code,s.status,s.current_period_end e FROM subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.workspace_id=$1',
        [hw]
      )
    ).rows[0];
    assert.equal(hostSub.code, 'trial');
    assert.equal(hostSub.status, 'trialing');
    const left = (hostSub.e - Date.now()) / 864e5;
    assert.ok(left > 27 && left < 32, String(left));
    pass('moving to FREE is not a payment; upgrading from FREE rewards the inviter, who gets a trial month');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} referral PostgreSQL checks passed.`);
}

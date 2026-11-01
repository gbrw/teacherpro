import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function billingSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n,
    a = randomUUID(),
    b = randomUUID();
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS billing: ${n}`);
  };
  const owner = async () => {
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  };
  const app = async actor => {
    await db.exec('RESET ROLE');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [actor]);
  };
  const failure = async (sql, params, re) => {
    await db.exec('SAVEPOINT rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT rejected');
      await db.exec('RELEASE SAVEPOINT rejected');
    }
  };
  const features = Object.fromEntries(
    [
      'export_pdf',
      'export_excel',
      'advanced_reports',
      'academic_rollover',
      'offline_mode',
      'backup_export',
      'advanced_analytics',
      'exam_designer',
      'grades',
      'ai',
    ].map(k => [k, k !== 'backup_export'])
  );
  const plan = {
    code: 'basic_test',
    name: 'Basic',
    priceIqd: 10000,
    periodMonths: 1,
    published: true,
    features,
    limits: {max_students: 100, max_classes: 5, max_academic_years: 4},
  };
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Billing Teacher',
    schoolName: 'School',
    workspaceName: 'Billing',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A']}],
  });
  const snap = async wid => (await db.query('SELECT private.billing_snapshot($1) state', [wid])).rows[0].state;
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,100,5,4)');
    await db.exec('GRANT UPDATE(role) ON workspace_members TO teacherpro_bootstrap');
    const pid = (await db.query('SELECT private.configure_plan($1::jsonb) id', [JSON.stringify(plan)])).rows[0].id;
    await failure(
      'SELECT private.configure_plan($1::jsonb)',
      [JSON.stringify({...plan, priceIqd: undefined})],
      /INVALID_INPUT/
    );
    pass('explicit owner-only plan configuration rejects incomplete prices');
    await db.query(
      "DELETE FROM plan_features WHERE plan_id=(SELECT id FROM subscription_plans WHERE code='trial') AND feature_key='export_pdf'"
    );
    await app(a);
    const wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    assert.equal((await snap(wid)).subscription.entitlements.features.export_pdf, false);
    pass('missing trial features default to denied');
    await failure('SELECT private.configure_plan($1::jsonb)', [JSON.stringify(plan)], /permission denied/);
    await failure("UPDATE subscriptions SET status='active' WHERE workspace_id=$1", [wid], /permission denied/);
    pass('runtime cannot configure plans or grant subscriptions');
    await owner();
    await db.query('SELECT private.configure_trial_features($1::jsonb)', [JSON.stringify(features)]);
    await app(a);
    const state = await snap(wid);
    assert.equal(state.subscription.entitlements.features.offline_mode, true);
    assert.equal(state.plans.find(p => p.id === pid).priceIqd, 10000);
    assert.equal(state.usage.max_classes, 1);
    pass('configured features, published prices and retained usage reach scoped snapshot');
    await app(b);
    const foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    assert.equal(await snap(wid), null);
    await app(a);
    assert.equal(await snap(foreign), null);
    pass('foreign workspaces and billing history remain invisible');
    const cmd = {
      action: 'checkout.create',
      workspaceId: wid,
      workspaceVersion: state.workspace.version,
      operationId: randomUUID(),
      planId: pid,
    };
    const claim = (await db.query('SELECT private.billing_mutate($1::jsonb) result', [JSON.stringify(cmd)])).rows[0]
      .result;
    assert.equal(claim.claimed, true);
    assert.equal(claim.amountIqd, 10000);
    const again = (await db.query('SELECT private.billing_mutate($1::jsonb) result', [JSON.stringify(cmd)])).rows[0]
      .result;
    assert.equal(again.id, claim.id);
    assert.equal(again.claimed, false);
    pass('one durable claim with server price; identical retry never authorizes another POST');
    await failure(
      'SELECT private.billing_mutate($1::jsonb)',
      [JSON.stringify({...cmd, operationId: randomUUID()})],
      /CHECKOUT_PENDING/
    );
    await failure(
      'SELECT private.billing_mutate($1::jsonb)',
      [JSON.stringify({...cmd, planId: randomUUID()})],
      /OPERATION_CONFLICT/
    );
    pass('open orders and changed idempotency payloads are blocked');
    const record = {
      referenceId: claim.id,
      providerId: 'test-provider-1',
      amountIqd: 10000,
      currency: 'IQD',
      url: 'https://checkout.thewayl.com/pay/TEST',
      status: 'paid',
      completedAt: '2026-10-09T10:00:00Z',
    };
    await failure(
      'SELECT private.payment_test_record($1::jsonb)',
      [JSON.stringify({...record, amountIqd: 1})],
      /PAYMENT_MISMATCH/
    );
    await failure(
      'SELECT private.payment_test_record($1::jsonb)',
      [JSON.stringify({...record, currency: 'USD'})],
      /PAYMENT_MISMATCH/
    );
    pass('verified provider values must match the immutable checkout snapshot');
    const before = (await snap(wid)).subscription;
    await db.query('SELECT private.payment_test_record($1::jsonb)', [JSON.stringify(record)]);
    const paid = await snap(wid);
    assert.equal(paid.checkouts[0].status, 'verified');
    assert.deepEqual(paid.subscription, before);
    await db.query('SELECT private.payment_test_record($1::jsonb)', [JSON.stringify(record)]);
    assert.equal((await snap(wid)).checkouts.length, 1);
    assert.deepEqual((await snap(wid)).subscription, before);
    pass('sandbox verification is idempotent and never activates or extends real access');
    await db.query('SELECT private.payment_test_record($1::jsonb)', [
      JSON.stringify({...record, status: 'pending', completedAt: null}),
    ]);
    assert.equal((await snap(wid)).checkouts[0].status, 'verified');
    pass('late pending deliveries cannot regress a verified receipt');
    await owner();
    await db.exec('SET LOCAL ROLE teacherpro_bootstrap');
    await db.query("UPDATE workspace_members SET role='teacher' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app(a);
    assert.equal((await snap(wid)).checkouts.length, 0);
    await failure(
      'SELECT private.billing_mutate($1::jsonb)',
      [JSON.stringify({...cmd, operationId: randomUUID()})],
      /FORBIDDEN/
    );
    pass('teachers see subscription and usage but cannot manage payment requests');
    await owner();
    await db.exec('SET LOCAL ROLE teacherpro_bootstrap');
    await db.query("UPDATE workspace_members SET role='owner' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app(a);
    const cancel = {
      action: 'subscription.cancel',
      workspaceId: wid,
      workspaceVersion: (await snap(wid)).workspace.version,
      subscriptionVersion: (await snap(wid)).subscription.version,
      operationId: randomUUID(),
      reason: 'No longer required',
    };
    const endsBefore = (await snap(wid)).subscription.entitlements.endsAt;
    await db.query('SELECT private.billing_mutate($1::jsonb)', [JSON.stringify(cancel)]);
    const canceled = await snap(wid);
    assert.equal(canceled.subscription.entitlements.status, 'trialing');
    assert.ok(canceled.subscription.entitlements.canceledAt);
    assert.equal(canceled.subscription.entitlements.endsAt, endsBefore);
    await failure(
      'SELECT private.billing_mutate($1::jsonb)',
      [
        JSON.stringify({
          ...cancel,
          operationId: randomUUID(),
          workspaceVersion: canceled.workspace.version,
          subscriptionVersion: canceled.subscription.version,
        }),
      ],
      /INVALID_TRANSITION/
    );
    await db.query('SELECT private.billing_mutate($1::jsonb)', [JSON.stringify(cancel)]);
    assert.equal((await snap(wid)).workspace.version, canceled.workspace.version);
    assert.ok((await db.query('SELECT private.grade_snapshot($1) state', [wid])).rows[0].state);
    pass(
      'cancellation keeps the paid period, retains academic reads, rejects a second cancellation and its replay changes no versions'
    );
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} billing PostgreSQL checks passed.`);
}

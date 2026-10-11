import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function subscriptionPolicySuite(db) {
  const owner = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS policy: ${n}`);
  };
  const reject = async (sql, params, re) => {
    await db.exec('SAVEPOINT rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT rejected');
      await db.exec('RELEASE SAVEPOINT rejected');
    }
  };
  await db.exec('BEGIN');
  try {
    const trial = (await db.query("SELECT trial_days,trial_months FROM subscription_plans WHERE code='trial'")).rows[0];
    assert.deepEqual(trial, {trial_days: 90, trial_months: 3});
    await reject('SELECT private.configure_trial(14,100,10,5)', [], /INVALID_CONFIGURATION/);
    await reject("UPDATE subscription_plans SET trial_months=2 WHERE code='trial'", [], /fixed_initial_trial/);
    pass('initial duration is fixed in database configuration and raw writes');
    const plans = (
      await db.query(
        "SELECT period_months,price_iqd FROM subscription_plans WHERE code LIKE 'subscription_%' AND active AND published ORDER BY period_months"
      )
    ).rows;
    assert.deepEqual(plans, [
      {period_months: 1, price_iqd: 5000},
      {period_months: 3, price_iqd: 12000},
      {period_months: 6, price_iqd: 21000},
      {period_months: 12, price_iqd: 36000},
    ]);
    pass('four published offers have approved exact IQD prices');
    const jan = (await db.query("SELECT (timestamp '2026-01-31 12:30:00'+interval '3 months')::text value")).rows[0]
      .value;
    assert.equal(jan, '2026-04-30 12:30:00');
    pass('calendar calculation clamps month ends');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    const actor = randomUUID();
    await db.query("SELECT set_config('app.actor_id',$1,true)", [actor]);
    const input = {
      operationId: randomUUID(),
      fullName: 'Policy Teacher',
      schoolName: 'Test school',
      workspaceName: 'Policy workspace',
      yearName: '2026–2027',
      startsOn: '2026-09-01',
      endsOn: '2027-06-30',
      passingScore: 50,
      subjects: ['Math'],
      classes: [{name: 'First', sections: ['A']}],
    };
    const wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input)])).rows[0].id;
    assert.equal(
      (
        await db.query(
          "SELECT current_period_end=(((starts_at AT TIME ZONE 'UTC')+interval '3 months') AT TIME ZONE 'UTC') exact FROM subscriptions WHERE workspace_id=$1",
          [wid]
        )
      ).rows[0].exact,
      true
    );
    pass('actual onboarding grants three calendar months from first creation');
    const before = (await db.query('SELECT current_period_end,version FROM subscriptions WHERE workspace_id=$1', [wid]))
      .rows[0];
    await db.query('SELECT private.onboard($1::jsonb)', [JSON.stringify(input)]);
    assert.deepEqual(
      (await db.query('SELECT current_period_end,version FROM subscriptions WHERE workspace_id=$1', [wid])).rows[0],
      before
    );
    await reject(
      'SELECT private.onboard($1::jsonb)',
      [JSON.stringify({...input, operationId: randomUUID()})],
      /OPERATION_CONFLICT/
    );
    pass('retry does not restart or extend a trial and another operation cannot claim it again');
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${owner.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
    const p = (await db.query("SELECT id FROM subscription_plans WHERE code='subscription_1m'")).rows[0].id;
    await reject('UPDATE subscription_plans SET period_months=2 WHERE id=$1', [p], /supported_paid_duration/);
    pass('unsupported active paid durations are rejected at SQL boundary');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${owner.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} subscription policy PostgreSQL checks passed.`);
}

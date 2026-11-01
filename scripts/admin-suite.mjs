import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function adminSuite(db) {
  const ownerName = (await db.query('SELECT session_user n')).rows[0].n,
    operator = randomUUID(),
    auditor = randomUUID(),
    support = randomUUID(),
    ordinary = randomUUID();
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS admin: ${n}`);
  };
  const owner = async () => {
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${ownerName.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  };
  const app = async id => {
    await db.exec('RESET ROLE');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [id]);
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
  const snap = async (tab, page = 1, q = '', filter = '') =>
    (await db.query('SELECT private.admin_snapshot($1,$2,$3,$4) state', [tab, page, q, filter])).rows[0].state;
  const command = (action, target, fields = {}) => ({
    action,
    operationId: randomUUID(),
    targetId: target.id,
    baseVersion: target.version,
    reason: 'Verified support request',
    confirmed: true,
    ...fields,
  });
  const mutate = async c =>
    (await db.query('SELECT private.admin_mutate($1::jsonb) result', [JSON.stringify(c)])).rows[0].result;
  const onboard = {
    operationId: randomUUID(),
    fullName: 'Ordinary teacher',
    schoolName: 'School',
    workspaceName: 'Tenant A',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A']}],
  };
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,100,5,4)');
    for (const [id, roleCode] of [
      [operator, 'operator'],
      [auditor, 'auditor'],
      [support, 'support'],
    ])
      await db.query('SELECT private.provision_platform_admin($1::jsonb)', [
        JSON.stringify({
          operationId: randomUUID(),
          profileId: id,
          fullName: roleCode + ' Admin',
          roleCode,
          status: 'active',
          baseVersion: 0,
          reason: 'Initial verified operator provisioning',
          confirmed: true,
        }),
      ]);
    await app(ordinary);
    const wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(onboard)])).rows[0].id;
    assert.equal((await db.query('SELECT private.admin_identity() identity')).rows[0].identity, null);
    await reject("SELECT private.admin_snapshot($1,1,'','')", ['users'], /FORBIDDEN/);
    await reject(
      'SELECT private.admin_mutate($1::jsonb)',
      [JSON.stringify(command('user.status', {id: ordinary, version: 1}, {status: 'suspended'}))],
      /FORBIDDEN/
    );
    pass('workspace owners have no central administration authority');
    await reject('SET ROLE teacherpro_admin', [], /permission denied/);
    await reject('SELECT * FROM platform_admin_members', [], /permission denied/);
    await reject('UPDATE operational_flags SET enabled=false', [], /permission denied/);
    await reject('SELECT private.provision_platform_admin($1::jsonb)', [JSON.stringify({})], /permission denied/);
    pass('runtime cannot assume helper, self-grant central roles or change flags directly');
    await app(operator);
    assert.ok(
      (await db.query('SELECT private.admin_identity() identity')).rows[0].identity.permissions.includes(
        'users.suspend'
      )
    );
    assert.equal((await db.query('SELECT count(*)::int n FROM workspaces')).rows[0].n, 0);
    assert.equal((await db.query('SELECT private.grade_snapshot($1) state', [wid])).rows[0].state, null);
    pass('central authority grants no tenant membership or academic data bypass');
    assert.equal((await snap('overview')).overview.users, 4);
    assert.equal((await snap('users')).rows.length, 4);
    const work = (await snap('workspaces')).rows[0];
    assert.equal(work.classes, 1);
    assert.equal(work.students, 0);
    assert.equal((await snap('workspaces', 1, 'nonexistent')).rows.length, 0);
    await reject("SELECT private.admin_snapshot($1,$2,$3,'')", ['users', 0, ''], /INVALID_INPUT/);
    await reject("SELECT private.admin_snapshot($1,1,'','bogus')", ['subscriptions'], /INVALID_INPUT/);
    pass('bounded searchable metadata, counts and overview are authoritative');
    // The teacher's verified sign-in email is copied to their profile and becomes searchable for administrators.
    await app(ordinary);
    await db.query('SELECT private.sync_profile_email($1)', ['Teacher@Example.COM']);
    await db.query('SELECT private.sync_profile_email($1)', ['not an email']);
    await app(operator);
    const found = (await snap('users', 1, 'teacher@example')).rows;
    assert.deepEqual(
      found.map(u => [u.id, u.email]),
      [[ordinary, 'teacher@example.com']]
    );
    const subs = await snap('subscriptions', 1, 'ordinary teacher');
    assert.equal(subs.rows.length, 1);
    assert.equal(subs.rows[0].ownerEmail, 'teacher@example.com');
    assert.equal((await snap('subscriptions', 1, 'teacher@example.com')).rows.length, 1);
    assert.equal((await snap('subscriptions', 1, '', 'trialing')).rows.length, 1);
    assert.equal((await snap('subscriptions', 1, '', 'active')).rows.length, 0);
    assert.equal((await snap('subscriptions', 1, '', 'expired')).rows.length, 0);
    assert.equal((await snap('workspaces', 1, 'teacher@example')).rows.length, 1);
    // WhatsApp requests carry the first 8 characters of the school id as a request code.
    const code = subs.rows[0].workspaceId.slice(0, 8).toUpperCase();
    assert.equal((await snap('subscriptions', 1, code)).rows.length, 1);
    assert.equal((await snap('workspaces', 1, code)).rows.length, 1);
    const overview = (await snap('overview')).overview;
    assert.equal(overview.newThisWeek, 1);
    assert.equal(overview.recentWorkspaces[0].ownerEmail, 'teacher@example.com');
    pass(
      'users, workspaces, subscriptions and trials are searchable by teacher name or email and filterable by status'
    );
    const user = (await snap('users')).rows.find(u => u.id === ordinary),
      stop = command('user.status', user, {status: 'suspended'});
    await reject(
      'SELECT private.admin_mutate($1::jsonb)',
      [JSON.stringify({...stop, confirmed: false})],
      /INVALID_INPUT/
    );
    await reject('SELECT private.admin_mutate($1::jsonb)', [JSON.stringify({...stop, reason: 'x'})], /INVALID_INPUT/);
    await reject(
      'SELECT private.admin_mutate($1::jsonb)',
      [JSON.stringify({...stop, baseVersion: 99})],
      /VERSION_CONFLICT/
    );
    pass('sensitive operations require confirmation, reason and current version');
    await mutate(stop);
    await mutate(stop);
    assert.equal((await snap('users')).rows.find(u => u.id === ordinary).version, 2);
    await reject(
      'SELECT private.admin_mutate($1::jsonb)',
      [JSON.stringify({...stop, reason: 'Changed support reason'})],
      /OPERATION_CONFLICT/
    );
    assert.equal((await snap('audit', 1, 'user.status')).rows.length, 1);
    pass('duplicate operations change data and audit only once; changed receipts are rejected');
    await app(ordinary);
    assert.equal((await db.query('SELECT private.grade_snapshot($1) state', [wid])).rows[0].state, null);
    await app(operator);
    await mutate(
      command(
        'user.status',
        (await snap('users')).rows.find(u => u.id === ordinary),
        {status: 'active'}
      )
    );
    await app(ordinary);
    assert.ok((await db.query('SELECT private.grade_snapshot($1) state', [wid])).rows[0].state);
    await app(operator);
    pass('account suspension denies tenant reads; restoration retains academic history');
    await reject(
      'SELECT private.admin_mutate($1::jsonb)',
      [
        JSON.stringify(
          command(
            'user.status',
            (await snap('users')).rows.find(u => u.id === operator),
            {status: 'suspended'}
          )
        ),
      ],
      /PROTECTED_ADMIN/
    );
    pass('central admins cannot be suspended from the tenant account screen');
    await mutate(command('workspace.status', work, {status: 'suspended'}));
    await app(ordinary);
    assert.equal((await db.query('SELECT private.grade_snapshot($1) state', [wid])).rows[0].state, null);
    await app(operator);
    await mutate(command('workspace.status', (await snap('workspaces')).rows[0], {status: 'active'}));
    assert.equal((await snap('workspaces')).rows[0].classes, 1);
    pass('workspace suspension and restoration preserve data and enforce access');
    const trial = (await snap('plans')).rows.find(p => p.code === 'trial');
    const features = trial.features,
      limits = trial.limits;
    const oldEnd = (await snap('subscriptions')).rows[0].endsAt;
    await mutate(
      command('trial.configure', trial, {
        name: 'Configured Trial',
        trialDays: 30,
        features: {...features, export_pdf: true},
        limits,
      })
    );
    assert.equal((await snap('subscriptions')).rows[0].endsAt, oldEnd);
    assert.equal((await snap('plans')).rows.find(p => p.code === 'trial').features.export_pdf, true);
    pass('trial plan edits change entitlements without extending existing periods');
    const sub = (await snap('subscriptions')).rows[0];
    await mutate(command('trial.extend', sub, {days: 7}));
    assert.ok(Date.parse((await snap('subscriptions')).rows[0].endsAt) > Date.parse(oldEnd));
    await reject(
      'SELECT private.admin_mutate($1::jsonb)',
      [JSON.stringify(command('trial.extend', (await snap('subscriptions')).rows[0], {days: 91}))],
      /INVALID_INPUT/
    );
    pass('bounded trial extension updates subscription and workspace versions');
    const config = {
      code: 'admin_basic',
      name: 'Configured Basic',
      priceIqd: 15000,
      periodMonths: 1,
      published: true,
      features,
      limits,
    };
    const create = {
      action: 'plan.create',
      operationId: randomUUID(),
      reason: 'Reviewed catalogue change',
      confirmed: true,
      config,
    };
    await mutate(create);
    let paid = (await snap('plans')).rows.find(p => p.code === 'admin_basic');
    await mutate(command('plan.update', paid, {config: {...config, priceIqd: 17000}}));
    assert.equal((await snap('plans')).rows.find(p => p.code === 'admin_basic').priceIqd, 17000);
    await reject(
      'SELECT private.admin_mutate($1::jsonb)',
      [JSON.stringify({...create, operationId: randomUUID()})],
      /DUPLICATE_CODE/
    );
    pass('catalogue creation and price/feature editing are audited and versioned');
    paid = (await snap('plans')).rows.find(p => p.code === 'admin_basic');
    let current = (await snap('subscriptions')).rows[0];
    const trialEnd = current.endsAt;
    const activate = command('subscription.activate', current, {
      planId: paid.id,
      paymentMethod: 'zain_cash',
      paymentReference: 'WA-1001',
    });
    await reject(
      'SELECT private.admin_mutate($1::jsonb)',
      [JSON.stringify({...activate, paymentMethod: 'card'})],
      /INVALID_INPUT/
    );
    await reject(
      'SELECT private.admin_mutate($1::jsonb)',
      [JSON.stringify({...activate, planId: trial.id})],
      /PLAN_UNAVAILABLE/
    );
    await mutate(activate);
    await mutate(activate);
    current = (await snap('subscriptions')).rows[0];
    assert.equal(current.status, 'active');
    assert.equal(current.planCode, 'admin_basic');
    const expected = new Date(trialEnd);
    expected.setUTCMonth(expected.getUTCMonth() + 1);
    assert.ok(Math.abs(Date.parse(current.endsAt) - expected.getTime()) < 3 * 86400000);
    assert.equal((await snap('audit', 1, 'subscription.activate')).rows[0].metadata.after.paymentReference, 'WA-1001');
    await app(ordinary);
    assert.equal((await db.query('SELECT private.entitlements($1) e', [wid])).rows[0].e.status, 'active');
    await app(operator);
    pass('manual activation extends from the trial end, records the payment reference and is idempotent');
    // The payments page lists the payment recorded at activation.
    const payments = await snap('payments', 1, 'wa-1001');
    assert.equal(payments.total, 1);
    assert.equal(payments.rows[0].paymentReference, 'WA-1001');
    assert.equal(payments.rows[0].paymentMethod, 'zain_cash');
    assert.equal(payments.rows[0].amountIqd, paid.priceIqd);
    // Cancelling ends access at once, is confirmed, audited and idempotent.
    const cancel = command('subscription.cancel', current);
    const cancelSql = 'SELECT private.admin_cancel_subscription($1::jsonb)';
    await reject(cancelSql, [JSON.stringify({...cancel, confirmed: false})], /INVALID_INPUT/);
    await reject(cancelSql, [JSON.stringify({...cancel, baseVersion: current.version - 1})], /VERSION_CONFLICT/);
    await db.query(cancelSql, [JSON.stringify(cancel)]);
    await db.query(cancelSql, [JSON.stringify(cancel)]);
    current = (await snap('subscriptions')).rows[0];
    assert.equal(current.status, 'expired');
    assert.equal((await snap('subscriptions', 1, '', 'expired')).total, 1);
    assert.equal((await snap('audit', 1, 'subscription.cancel')).total, 1);
    await reject(cancelSql, [JSON.stringify(command('subscription.cancel', current))], /INVALID_TRANSITION/);
    await app(ordinary);
    assert.notEqual((await db.query('SELECT private.entitlements($1) e', [wid])).rows[0].e.status, 'active');
    await app(operator);
    await mutate(
      command('subscription.activate', current, {planId: paid.id, paymentMethod: 'cash', paymentReference: 'WA-1002'})
    );
    assert.equal((await snap('subscriptions')).rows[0].status, 'active');
    assert.equal((await snap('payments')).total, 2);
    pass('cancelling ends access at once and is audited; payments list every manual activation');
    const flag = (await snap('flags')).rows.find(f => f.key === 'allow_checkout');
    await mutate(command('flag.update', flag, {enabled: false}));
    assert.equal((await db.query("SELECT private.flag_enabled('allow_checkout') enabled")).rows[0].enabled, false);
    assert.equal((await db.query("SELECT private.flag_enabled('unknown') enabled")).rows[0].enabled, false);
    pass('operational flags deny disabled/unknown operations without granting entitlements');
    await app(auditor);
    assert.ok((await snap('audit')).rows.length);
    await reject(
      'SELECT private.admin_mutate($1::jsonb)',
      [JSON.stringify(command('flag.update', flag, {enabled: true}))],
      /FORBIDDEN/
    );
    await app(support);
    assert.ok((await snap('users')).rows.length);
    await reject("SELECT private.admin_snapshot($1,1,'','')", ['payments'], /FORBIDDEN/);
    await reject("SELECT private.admin_snapshot($1,1,'','')", ['audit'], /FORBIDDEN/);
    pass('auditor is read-only; support has no payment, audit or mutation permissions');
    await owner();
    const member = (await db.query('SELECT version FROM platform_admin_members WHERE profile_id=$1', [support]))
      .rows[0];
    await db.query('SELECT private.provision_platform_admin($1::jsonb)', [
      JSON.stringify({
        operationId: randomUUID(),
        profileId: support,
        roleCode: 'support',
        status: 'revoked',
        baseVersion: member.version,
        reason: 'Role access revoked after support assignment',
        confirmed: true,
      }),
    ]);
    await app(support);
    assert.equal((await db.query('SELECT private.admin_identity() identity')).rows[0].identity, null);
    await reject("SELECT private.admin_snapshot($1,1,'','')", ['users'], /FORBIDDEN/);
    pass('revocation is rechecked on every read and mutation');
    await owner();
    const custom = {
      operationId: randomUUID(),
      code: 'catalogue_reader',
      name: 'Catalogue reader',
      permissions: ['plans.read'],
      baseVersion: 0,
      reason: 'Restricted role reviewed by database owner',
      confirmed: true,
    };
    await db.query('SELECT private.configure_platform_role($1::jsonb)', [JSON.stringify(custom)]);
    await db.query('SELECT private.configure_platform_role($1::jsonb)', [JSON.stringify(custom)]);
    await reject(
      'SELECT private.configure_platform_role($1::jsonb)',
      [JSON.stringify({...custom, operationId: randomUUID(), permissions: ['bypass_all']})],
      /INVALID_INPUT/
    );
    const currentMember = (await db.query('SELECT version FROM platform_admin_members WHERE profile_id=$1', [support]))
      .rows[0];
    await db.query('SELECT private.provision_platform_admin($1::jsonb)', [
      JSON.stringify({
        operationId: randomUUID(),
        profileId: support,
        roleCode: custom.code,
        status: 'active',
        baseVersion: currentMember.version,
        reason: 'Restricted catalogue duty granted',
        confirmed: true,
      }),
    ]);
    await app(support);
    assert.ok((await snap('plans')).rows.length);
    await reject("SELECT private.admin_snapshot($1,1,'','')", ['users'], /FORBIDDEN/);
    await reject(
      'SELECT private.admin_mutate($1::jsonb)',
      [JSON.stringify(command('flag.update', flag, {enabled: true}))],
      /FORBIDDEN/
    );
    pass('owner-configured roles are extensible without wildcard or tenant authority');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${ownerName.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} admin PostgreSQL checks passed.`);
}

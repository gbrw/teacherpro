import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
export async function securitySuite(db) {
  const original = (await db.query('SELECT session_user AS name')).rows[0].name;
  for (const name of (await readdir(new URL('../db/migrations/', import.meta.url)))
    .filter(f => f.endsWith('.sql'))
    .sort())
    await db.exec(await readFile(new URL(`../db/migrations/${name}`, import.meta.url), 'utf8'));
  let count = 0;
  const pass = name => {
    count++;
    console.log(`PASS ${name}`);
  };
  async function failure(sql, params, pattern) {
    await db.exec('SAVEPOINT rejected');
    try {
      await assert.rejects(db.query(sql, params), pattern);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT rejected');
      await db.exec('RELEASE SAVEPOINT rejected');
    }
  }
  const a = randomUUID(),
    b = randomUUID();
  const makeInput = () => ({
    operationId: randomUUID(),
    fullName: 'Test Teacher',
    schoolName: 'Test School',
    workspaceName: 'Test Workspace',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A', 'B']}],
  });
  const inputA = makeInput(),
    inputB = makeInput();
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial($1,$2,$3,$4)', [30, 100, 5, 2]);
    await db.exec('GRANT UPDATE ON workspace_members,profiles,workspaces TO teacherpro_bootstrap');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    const role = await db.query(
      'SELECT rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolinherit FROM pg_roles WHERE rolname=current_user'
    );
    assert.deepEqual(Object.values(role.rows[0]), [false, false, false, false, false]);
    pass('restricted application role');
    const tables = await db.query(
      "SELECT count(*)::integer AS total FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('profiles','workspaces','workspace_members','academic_years','subjects','classes','sections','subscriptions','subscription_plans','plan_features','onboarding_receipts','audit_logs') AND relrowsecurity AND relforcerowsecurity"
    );
    assert.equal(tables.rows[0].total, 12);
    pass('ENABLE and FORCE RLS on every foundation table');
    await failure('SELECT private.onboard($1::jsonb)', [JSON.stringify(inputA)], /UNAUTHENTICATED/);
    pass('onboarding rejects missing trusted context');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    const wa = (await db.query('SELECT private.onboard($1::jsonb) AS id', [JSON.stringify(inputA)])).rows[0].id;
    assert.equal((await db.query('SELECT private.onboard($1::jsonb) AS id', [JSON.stringify(inputA)])).rows[0].id, wa);
    assert.equal((await db.query('SELECT count(*)::integer AS n FROM workspaces')).rows[0].n, 1);
    pass('atomic onboarding and identical retry return one workspace');
    assert.equal((await db.query('SELECT count(*)::integer AS n FROM sections')).rows[0].n, 2);
    pass('onboarding preserves sections');
    const offers = (await db.query('SELECT code,period_months FROM subscription_plans WHERE published ORDER BY code'))
      .rows;
    assert.deepEqual(
      offers.map(r => r.code),
      ['exams_12m', 'exams_1m', 'grades_12m', 'grades_1m', 'pro_12m', 'pro_1m']
    );
    assert.ok(offers.every(r => [1, 12].includes(r.period_months)));
    pass('six published offers (grades, exams, PRO), monthly or yearly');
    await failure(
      'SELECT private.onboard($1::jsonb)',
      [JSON.stringify({...inputA, schoolName: 'Different School'})],
      /OPERATION_CONFLICT/
    );
    pass('payload mismatch cannot replay receipt');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [b]);
    const wb = (await db.query('SELECT private.onboard($1::jsonb) AS id', [JSON.stringify(inputB)])).rows[0].id;
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    for (const [table, key] of [
      ['workspaces', 'id'],
      ['workspace_members', 'workspace_id'],
      ['academic_years', 'workspace_id'],
      ['subjects', 'workspace_id'],
      ['classes', 'workspace_id'],
      ['sections', 'workspace_id'],
      ['subscriptions', 'workspace_id'],
    ]) {
      assert.equal((await db.query(`SELECT * FROM ${table} WHERE ${key}=$1`, [wb])).rows.length, 0);
    }
    pass('A cannot read B through IDs across all tenant foundation tables');
    await failure('UPDATE workspaces SET school_name=$1 WHERE id=$2', ['spoof', wb], /permission denied/);
    await failure('DELETE FROM workspaces WHERE id=$1', [wb], /permission denied/);
    await failure(
      "INSERT INTO workspace_members(workspace_id,profile_id,role) VALUES($1,$2,'owner')",
      [wb, a],
      /permission denied/
    );
    pass('A cannot edit/delete B or self-grant membership');
    await failure('SET ROLE teacherpro_bootstrap', [], /permission denied/);
    pass('app cannot assume bootstrap role');
    await failure('SELECT private.configure_trial(30,100,10,2)', [], /permission denied/);
    pass('app cannot change plan configuration');
    await failure('ALTER TABLE workspaces DISABLE ROW LEVEL SECURITY', [], /must be owner|permission denied/);
    pass('app cannot disable RLS');
    const c = randomUUID();
    await db.query("SELECT set_config('app.actor_id',$1,true)", [c]);
    await failure(
      'SELECT private.onboard($1::jsonb)',
      [JSON.stringify({...makeInput(), classes: [{name: 'First', sections: ['A', 'A']}]})],
      /unique constraint/
    );
    assert.equal((await db.query('SELECT * FROM profiles')).rows.length, 0);
    pass('partial onboarding rolls back profile and academic rows');
    await failure(
      'SELECT private.onboard($1::jsonb)',
      [
        JSON.stringify({
          ...makeInput(),
          classes: Array.from({length: 6}, (_, i) => ({name: `Class ${i}`, sections: ['A']})),
        }),
      ],
      /ENTITLEMENT_LIMIT/
    );
    pass('server-side trial class quota');
    for (let i = 0; i < 10; i++)
      assert.equal(
        (await db.query('SELECT private.consume_rate_limit($1) AS allowed', ['a'.repeat(64)])).rows[0].allowed,
        true
      );
    assert.equal(
      (await db.query('SELECT private.consume_rate_limit($1) AS allowed', ['a'.repeat(64)])).rows[0].allowed,
      false
    );
    pass('persistent rate limit rejects request eleven in one minute');
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
    await db.exec('SET LOCAL ROLE teacherpro_bootstrap');
    const yearA = (await db.query('SELECT id FROM academic_years WHERE workspace_id=$1', [wa])).rows[0].id;
    const classB = (await db.query('SELECT id FROM classes WHERE workspace_id=$1', [wb])).rows[0].id;
    await failure(
      "INSERT INTO sections(workspace_id,academic_year_id,class_id,name,sort_order) VALUES($1,$2,$3,'X',0)",
      [wa, yearA, classB],
      /foreign key constraint/
    );
    pass('composite FK rejects cross-workspace class');
    const year2 = (
      await db.query(
        "INSERT INTO academic_years(workspace_id,name,starts_on,ends_on,is_current) VALUES($1,'2027-2028','2027-09-01','2028-06-30',false) RETURNING id",
        [wa]
      )
    ).rows[0].id;
    const classA = (await db.query('SELECT id FROM classes WHERE workspace_id=$1', [wa])).rows[0].id;
    await failure(
      "INSERT INTO sections(workspace_id,academic_year_id,class_id,name,sort_order) VALUES($1,$2,$3,'X',0)",
      [wa, year2, classA],
      /foreign key constraint/
    );
    pass('composite FK rejects cross-year class');
    await db.query("UPDATE workspace_members SET status='revoked' WHERE workspace_id=$1 AND profile_id=$2", [wa, a]);
    await db.exec('RESET ROLE');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    assert.equal((await db.query('SELECT * FROM workspaces')).rows.length, 0);
    pass('revoked membership denies access');
    await failure('SELECT private.onboard($1::jsonb)', [JSON.stringify(inputA)], /FORBIDDEN/);
    pass('revoked membership cannot reuse onboarding procedure');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  assert.equal((await db.query('SELECT private.actor_id() AS id')).rows[0].id, null);
  pass('transaction-local identity is cleared on connection reuse');
  console.log(`${count} PostgreSQL security checks passed.`);
}

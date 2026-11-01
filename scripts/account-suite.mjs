import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Self-service account deletion: the exact phrase is required, the teacher's own school is erased (names, notes,
// files, exams), a school they only belong to keeps its data, and the profile ends deleted without an email.
export async function accountSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = name => {
    count++;
    console.log(`PASS account: ${name}`);
  };
  const su = () => db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
  const as = async id => {
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [id]);
  };
  const del = confirm => db.query('SELECT private.account_delete($1::jsonb) r', [JSON.stringify({confirm})]);
  const rejects = async (confirm, re) => {
    await db.exec('SAVEPOINT account_rejected');
    try {
      await assert.rejects(del(confirm), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT account_rejected');
      await db.exec('RELEASE SAVEPOINT account_rejected');
    }
  };
  const a = randomUUID(),
    b = randomUUID(),
    operator = randomUUID();
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Leaving Teacher',
    schoolName: 'School',
    workspaceName: 'School',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A'], subjects: ['Math']}],
  });
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,100,10,4)');
    await db.query('SELECT private.provision_platform_admin($1::jsonb)', [
      JSON.stringify({
        operationId: randomUUID(),
        profileId: operator,
        fullName: 'Account Operator',
        roleCode: 'operator',
        status: 'active',
        baseVersion: 0,
        reason: 'Operator provisioning for account checks',
        confirmed: true,
      }),
    ]);
    await as(b);
    const other = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await as(a);
    const wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    const st = (await db.query('SELECT private.student_snapshot($1) s', [wid])).rows[0].s;
    await db.query('SELECT private.student_mutate($1::jsonb)', [
      JSON.stringify({
        operationId: randomUUID(),
        workspaceId: wid,
        workspaceVersion: st.academic.workspace.version,
        action: 'student.create',
        code: 'S-1',
        name: 'Real Child',
        phone: '07700000000',
        notes: 'Private note',
        yearId: st.academic.years[0].id,
        classId: st.academic.classes[0].id,
        sectionId: st.academic.sections[0].id,
      }),
    ]);
    await db.query('SELECT private.file_register($1::jsonb)', [
      JSON.stringify({
        workspaceId: wid,
        path: `${wid}/${randomUUID()}`,
        name: 'ملف.pdf',
        mime: 'application/pdf',
        size: 900,
      }),
    ]);
    await db.query('SELECT private.exam_save($1::jsonb)', [
      JSON.stringify({action: 'create', workspaceId: wid, title: 'Exam', document: {header: {right: 'School'}}}),
    ]);
    await su();
    await db.query("UPDATE profiles SET email='leaving@example.com' WHERE id=$1", [a]);
    await db.query("INSERT INTO workspace_members(workspace_id,profile_id,role) VALUES($1,$2,'teacher')", [other, a]);
    await as(a);
    await rejects('احذف', /INVALID_INPUT/);
    await rejects(undefined, /INVALID_INPUT/);
    pass('the exact phrase «احذف حسابي» is required');
    assert.deepEqual((await del('احذف حسابي')).rows[0].r, {workspaces: 1});
    await su();
    const student = (await db.query('SELECT name,phone,notes FROM students WHERE workspace_id=$1', [wid])).rows[0];
    assert.deepEqual(student, {name: 'طالب محذوف', phone: '', notes: ''});
    assert.equal((await db.query('SELECT status FROM workspaces WHERE id=$1', [wid])).rows[0].status, 'archived');
    for (const t of ['teacher_files', 'exams', 'report_templates'])
      assert.equal((await db.query(`SELECT count(*)::int n FROM ${t} WHERE workspace_id=$1`, [wid])).rows[0].n, 0, t);
    assert.deepEqual((await db.query('SELECT full_name,status,email FROM profiles WHERE id=$1', [a])).rows[0], {
      full_name: 'مستخدم محذوف',
      status: 'deleted',
      email: null,
    });
    pass('the own school is erased with its files and exams; the profile is anonymized without an email');
    assert.equal(
      (await db.query('SELECT status FROM workspace_members WHERE workspace_id=$1 AND profile_id=$2', [other, a]))
        .rows[0].status,
      'revoked'
    );
    assert.equal((await db.query('SELECT status FROM workspaces WHERE id=$1', [other])).rows[0].status, 'active');
    assert.equal((await db.query('SELECT status FROM profiles WHERE id=$1', [b])).rows[0].status, 'active');
    pass('a school the teacher only belonged to keeps its data; only the membership is revoked');
    await as(a);
    await rejects('احذف حسابي', /NOT_FOUND/);
    assert.equal((await db.query('SELECT private.student_snapshot($1) s', [wid])).rows[0].s, null);
    pass('a deleted account cannot act again');
    await as(operator);
    const snap = async tab => (await db.query("SELECT private.admin_snapshot($1,1,'','') s", [tab])).rows[0].s;
    const users = await snap('users');
    assert.equal(
      users.rows.some(r => r.id === a),
      false
    );
    assert.equal(
      users.rows.some(r => r.id === b),
      true
    );
    const schools = await snap('workspaces');
    assert.equal(
      schools.rows.some(r => r.id === wid),
      false
    );
    assert.equal(
      schools.rows.some(r => r.id === other),
      true
    );
    assert.equal(
      (await snap('subscriptions')).rows.some(r => r.workspaceId === wid),
      false
    );
    pass('the admin panel no longer lists the deleted account or its erased school');
    // Signing up again with the same email: a new sign-in, but no second trial.
    const again = randomUUID(),
      fresh = randomUUID();
    const status = async id =>
      (
        await db.query(
          'SELECT s.status FROM subscriptions s JOIN workspaces w ON w.id=s.workspace_id WHERE w.created_by=$1',
          [id]
        )
      ).rows[0].status;
    await as(again);
    await db.query('SELECT private.onboard($1::jsonb)', [
      JSON.stringify({...input(), signInEmail: ' Leaving@Example.com '}),
    ]);
    await as(fresh);
    await db.query('SELECT private.onboard($1::jsonb)', [JSON.stringify({...input(), signInEmail: 'new@example.com'})]);
    await su();
    assert.equal(await status(again), 'expired');
    assert.equal(await status(fresh), 'trialing');
    assert.equal((await db.query("SELECT count(*)::int n FROM trial_history WHERE email_hash ~ '@'")).rows[0].n, 0);
    pass('a deleted email that signs up again gets no second trial; a new email does; only hashes are kept');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} account PostgreSQL checks passed.`);
}

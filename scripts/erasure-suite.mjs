import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function erasureSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n,
    owner = randomUUID(),
    operator = randomUUID();
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS erasure: ${n}`);
  };
  const su = async () => {
    await db.exec('RESET ROLE');
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
  };
  const as = async id => {
    await db.exec('RESET ROLE');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [id]);
  };
  const admin = async c =>
    (
      await db.query('SELECT private.admin_mutate($1::jsonb) r', [
        JSON.stringify({
          operationId: randomUUID(),
          reason: 'Owner requested deletion via WhatsApp',
          confirmed: true,
          ...c,
        }),
      ])
    ).rows[0].r;
  const reject = async (c, re) => {
    await db.exec('SAVEPOINT rejected');
    try {
      await assert.rejects(admin(c), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT rejected');
      await db.exec('RELEASE SAVEPOINT rejected');
    }
  };
  const version = async wid =>
    (await db.query("SELECT private.admin_snapshot('workspaces',1,'','') s")).rows[0].s.rows.find(r => r.id === wid)
      .version;
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,100,5,4)');
    await db.query('SELECT private.provision_platform_admin($1::jsonb)', [
      JSON.stringify({
        operationId: randomUUID(),
        profileId: operator,
        fullName: 'Erasure Operator',
        roleCode: 'operator',
        status: 'active',
        baseVersion: 0,
        reason: 'Operator provisioning for erasure checks',
        confirmed: true,
      }),
    ]);
    await as(owner);
    const wid = (
      await db.query('SELECT private.onboard($1::jsonb) id', [
        JSON.stringify({
          operationId: randomUUID(),
          fullName: 'Private Owner',
          schoolName: 'Private School',
          workspaceName: 'Private WS',
          yearName: '2026–2027',
          startsOn: '2026-09-01',
          endsOn: '2027-06-30',
          passingScore: 50,
          subjects: ['Math'],
          classes: [{name: 'First', sections: ['A']}],
        }),
      ])
    ).rows[0].id;
    const st = (await db.query('SELECT private.student_snapshot($1) s', [wid])).rows[0].s;
    const placement = {
      yearId: st.academic.years[0].id,
      classId: st.academic.classes[0].id,
      sectionId: st.academic.sections[0].id,
    };
    await db.query('SELECT private.student_mutate($1::jsonb)', [
      JSON.stringify({
        operationId: randomUUID(),
        workspaceId: wid,
        workspaceVersion: st.academic.workspace.version,
        action: 'student.create',
        code: 'S-77',
        name: 'Real Child Name',
        phone: '07700000000',
        notes: 'Private health note',
        ...placement,
      }),
    ]);
    await db.query('SELECT private.report_template_save($1::jsonb)', [
      JSON.stringify({workspaceId: wid, kind: 'grades', template: {teacher: 'Private Teacher Name'}}),
    ]);
    await db.query('SELECT private.exam_save($1::jsonb)', [
      JSON.stringify({
        action: 'create',
        workspaceId: wid,
        title: 'Private exam',
        document: {header: {right: 'Private School'}},
      }),
    ]);
    await as(operator);
    await reject(
      {action: 'workspace.erase', targetId: wid, baseVersion: await version(wid), confirmName: 'Private WS'},
      /INVALID_TRANSITION/
    );
    pass('an active workspace cannot be erased');
    await admin({action: 'workspace.status', targetId: wid, baseVersion: await version(wid), status: 'suspended'});
    await reject(
      {action: 'workspace.erase', targetId: wid, baseVersion: await version(wid), confirmName: 'Wrong name'},
      /INVALID_INPUT/
    );
    pass('the exact workspace name must be retyped');
    await admin({action: 'workspace.erase', targetId: wid, baseVersion: await version(wid), confirmName: 'Private WS'});
    await su();
    const student = (await db.query('SELECT code,name,phone,notes FROM students WHERE workspace_id=$1', [wid])).rows[0];
    assert.equal(student.name, 'طالب محذوف');
    assert.equal(student.phone, '');
    assert.equal(student.notes, '');
    assert.match(student.code, /^DEL-[a-f0-9]{32}$/);
    const ws = (await db.query('SELECT name,school_name,status FROM workspaces WHERE id=$1', [wid])).rows[0];
    // The admin panel no longer lists an erased school; its version is read directly.
    const erasedVersion = (await db.query('SELECT version FROM workspaces WHERE id=$1', [wid])).rows[0].version;
    assert.deepEqual(ws, {name: 'مساحة محذوفة', school_name: 'محذوفة', status: 'archived'});
    assert.equal(
      (await db.query('SELECT status,full_name FROM profiles WHERE id=$1', [owner])).rows[0].status,
      'deleted'
    );
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM platform_audit_logs WHERE action='workspace.erase' AND target_id=$1",
          [wid]
        )
      ).rows[0].n,
      1
    );
    assert.equal(
      (await db.query('SELECT count(*)::int n FROM report_templates WHERE workspace_id=$1', [wid])).rows[0].n,
      0
    );
    assert.equal((await db.query('SELECT count(*)::int n FROM exams WHERE workspace_id=$1', [wid])).rows[0].n, 0);
    pass(
      'student identity, notes, workspace and owner names are anonymized, report templates and exams removed; the action is audited'
    );
    await as(owner);
    assert.equal((await db.query('SELECT private.student_snapshot($1) s', [wid])).rows[0].s, null);
    await as(operator);
    await reject(
      {action: 'workspace.status', targetId: wid, baseVersion: Number(erasedVersion), status: 'active'},
      /INVALID_TRANSITION/
    );
    pass('the erased workspace is permanently closed');
    await su();
    await db.exec('SAVEPOINT direct');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await assert.rejects(db.query('SELECT private.erase_workspace($1)', [wid]), /permission denied/);
    await db.exec('ROLLBACK TO SAVEPOINT direct');
    pass('the runtime role cannot call the erasure function directly');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} erasure PostgreSQL checks passed.`);
}

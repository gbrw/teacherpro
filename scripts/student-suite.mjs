import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function studentSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  const a = randomUUID(),
    b = randomUUID();
  let wid,
    count = 0;
  const pass = n => {
    count++;
    console.log(`PASS students: ${n}`);
  };
  const snapshot = async (id = wid) =>
    (await db.query('SELECT private.student_snapshot($1) state', [id])).rows[0].state;
  const cmd = async (action, extra = {}) => ({
    operationId: randomUUID(),
    workspaceId: wid,
    workspaceVersion: (await snapshot()).academic.workspace.version,
    action,
    ...extra,
  });
  const write = async c =>
    (await db.query('SELECT private.student_mutate($1::jsonb) result', [JSON.stringify(c)])).rows[0].result;
  async function reject(sql, params, re) {
    await db.exec('SAVEPOINT rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT rejected');
      await db.exec('RELEASE SAVEPOINT rejected');
    }
  }
  const bad = (c, re) => reject('SELECT private.student_mutate($1::jsonb)', [JSON.stringify(c)], re);
  const academic = async (action, extra = {}) =>
    (await db.query('SELECT private.academic_mutate($1::jsonb) result', [JSON.stringify(await cmd(action, extra))]))
      .rows[0].result;
  const target = r => ({targetId: r.id, baseVersion: r.version});
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Student Teacher',
    schoolName: 'School',
    workspaceName: 'Students Workspace',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A', 'B']}],
  });
  const student = (code, name = 'Test Student') => ({code, name, phone: '+964 7701234567', notes: 'Test note'});
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,4,5,4)');
    await db.exec('GRANT UPDATE ON subscriptions,workspace_members TO teacherpro_bootstrap');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await bad({action: 'student.create'}, /UNAUTHENTICATED/);
    pass('no trusted context is rejected');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await db.query("SELECT set_config('app.actor_id',$1,true)", [b]);
    const other = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    const otherState = await snapshot(other);
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    let s = await snapshot();
    const placement = {
      yearId: s.academic.years[0].id,
      classId: s.academic.classes[0].id,
      sectionId: s.academic.sections[0].id,
    };
    assert.equal(await snapshot(other), null);
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM pg_class WHERE relname IN('students','student_enrollments','student_operation_receipts') AND relrowsecurity AND relforcerowsecurity"
        )
      ).rows[0].n,
      3
    );
    pass('snapshot isolation and FORCE RLS');
    const create = await cmd('student.create', {...student('ST-1'), ...placement});
    const first = await write(create);
    assert.deepEqual(await write(create), first);
    s = await snapshot();
    assert.equal(s.students.length, 1);
    assert.equal(s.enrollments.length, 1);
    pass('atomic student/enrollment creation and exact retry');
    await bad({...create, name: 'Changed'}, /OPERATION_CONFLICT/);
    await bad({...create, operationId: randomUUID()}, /VERSION_CONFLICT/);
    await bad(
      await cmd('student.update', {...target(s.students[0]), baseVersion: 999, ...student('ST-1')}),
      /VERSION_CONFLICT/
    );
    pass('payload mismatch and both stale versions denied');
    await bad(
      {...(await cmd('student.create', {...student('B-SPOOF'), ...placement})), workspaceId: other},
      /FORBIDDEN/
    );
    await bad(
      await cmd('student.create', {...student('X-SCOPE'), ...placement, sectionId: otherState.academic.sections[0].id}),
      /INVALID_PLACEMENT/
    );
    pass('workspace and section spoofing denied');
    await bad(await cmd('student.create', {...student('st-1'), ...placement}), /DUPLICATE_CODE/);
    await write(await cmd('student.update', {...target(s.students[0]), ...student('ST-1', 'Updated name')}));
    assert.equal((await snapshot()).students[0].name, 'Updated name');
    pass('case-insensitive codes and student updates');
    await reject("UPDATE students SET name='Raw'", [], /permission denied/);
    await reject('DELETE FROM student_enrollments', [], /permission denied/);
    await reject('SET ROLE teacherpro_students', [], /permission denied/);
    pass('raw DML and helper escalation denied');
    const batch = await cmd('students.import', {
      ...placement,
      policy: 'reject',
      rows: [student('ST-2'), student('st-1')],
    });
    await bad(batch, /DUPLICATE_CODE/);
    assert.equal((await snapshot()).students.length, 1);
    pass('failed import rolls back all rows');
    const skipped = await write(
      await cmd('students.import', {...placement, policy: 'skip', rows: [student('st-1'), student('ST-2')]})
    );
    assert.equal(skipped.added, 1);
    assert.equal(skipped.skipped, 1);
    assert.equal((await snapshot()).students.length, 2);
    pass('skip policy does not overwrite existing students');
    await bad(
      await cmd('students.import', {...placement, policy: 'skip', rows: [student('DUPE'), student('dupe')]}),
      /DUPLICATE_CODE/
    );
    await bad(
      await cmd('students.import', {
        ...placement,
        policy: 'reject',
        rows: [student('ST-3'), student('ST-4'), student('ST-5')],
      }),
      /ENTITLEMENT_LIMIT/
    );
    assert.equal((await snapshot()).students.length, 2);
    pass('within-file duplicates and import quota roll back atomically');
    s = await snapshot();
    const second = s.students.find(r => r.code === 'ST-2');
    await write(await cmd('student.archive', {...target(second), reason: 'Student left school'}));
    s = await snapshot();
    assert.equal(s.students.find(r => r.id === second.id).archived, true);
    assert.equal(s.enrollments.length, 2);
    await bad(await cmd('student.create', {...student('ST-2'), ...placement}), /DUPLICATE_CODE/);
    await write(await cmd('student.restore', target(s.students.find(r => r.id === second.id))));
    pass('archive and restore retain enrollment history and reserved code');
    s = await snapshot();
    const firstStudent = s.students.find(r => r.code === 'ST-1');
    await bad(await cmd('enrollment.create', {studentId: firstStudent.id, ...placement}), /DUPLICATE_ENROLLMENT/);
    const newYear = await academic('year.create', {name: '2027–2028', startsOn: '2027-09-01', endsOn: '2028-06-30'});
    const newClass = await academic('class.create', {yearId: newYear.targetId, name: 'Second'});
    const newSection = await academic('section.create', {classId: newClass.targetId, name: 'A'});
    const oldEnrollment = structuredClone((await snapshot()).enrollments.find(e => e.studentId === firstStudent.id));
    await write(
      await cmd('enrollment.create', {
        studentId: firstStudent.id,
        yearId: newYear.targetId,
        classId: newClass.targetId,
        sectionId: newSection.targetId,
      })
    );
    s = await snapshot();
    assert.deepEqual(
      s.enrollments.find(e => e.id === oldEnrollment.id),
      oldEnrollment
    );
    assert.equal(s.enrollments.filter(e => e.studentId === firstStudent.id).length, 2);
    pass('one enrollment per year, with prior history unchanged');
    await reject(
      'SELECT private.academic_mutate($1::jsonb)',
      [JSON.stringify(await cmd('class.archive', target(s.academic.classes.find(r => r.id === newClass.targetId))))],
      /ENTITY_IN_USE/
    );
    await reject(
      'SELECT private.academic_mutate($1::jsonb)',
      [
        JSON.stringify(
          await cmd('section.archive', target(s.academic.sections.find(r => r.id === newSection.targetId)))
        ),
      ],
      /ENTITY_IN_USE/
    );
    pass('active enrollments protect class and section archives');
    const e = s.enrollments.find(e => e.yearId === newYear.targetId);
    await write(
      await cmd('enrollment.update', {
        ...target(e),
        classId: newClass.targetId,
        sectionId: newSection.targetId,
        status: 'withdrawn',
        reason: 'Transferred to another school',
      })
    );
    s = await snapshot();
    assert.equal(s.enrollments.find(r => r.id === e.id).status, 'withdrawn');
    assert.deepEqual(
      s.enrollments.find(r => r.id === oldEnrollment.id),
      oldEnrollment
    );
    pass('withdrawal changes selected enrollment only');
    await academic('year.close', target(s.academic.years.find(y => y.id === placement.yearId)));
    s = await snapshot();
    await bad(
      await cmd('student.update', {
        ...target(s.students.find(r => r.id === firstStudent.id)),
        ...student('ST-1', 'Historical overwrite'),
      }),
      /YEAR_CLOSED/
    );
    await bad(
      await cmd('enrollment.update', {
        ...target(s.enrollments.find(r => r.id === oldEnrollment.id)),
        classId: placement.classId,
        sectionId: placement.sectionId,
        status: 'withdrawn',
        reason: 'Historical overwrite',
      }),
      /YEAR_CLOSED/
    );
    assert.equal(s.enrollments.length, 3);
    pass('closed-year identity and enrollment writes blocked; history readable');
    const owner = async () => {
      await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
      await db.exec('RESET ROLE');
      await db.exec('SET LOCAL ROLE teacherpro_bootstrap');
    };
    const app = async () => {
      await db.exec('RESET ROLE');
      await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
      await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    };
    const receipts = (await db.query('SELECT count(*)::int n FROM student_operation_receipts')).rows[0].n;
    await owner();
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM audit_logs WHERE action LIKE 'student.%' OR action LIKE 'students.%' OR action LIKE 'enrollment.%'"
        )
      ).rows[0].n,
      receipts
    );
    pass('one audit per committed operation');
    await db.query("UPDATE workspace_members SET role='teacher' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app();
    await write(
      await cmd('student.create', {
        ...student('TEACHER-1'),
        yearId: newYear.targetId,
        classId: newClass.targetId,
        sectionId: newSection.targetId,
      })
    );
    await write(
      await cmd('student.create', {
        ...student('ط-٠١'),
        yearId: newYear.targetId,
        classId: newClass.targetId,
        sectionId: newSection.targetId,
      })
    );
    pass('active teachers can manage student rosters');
    await owner();
    await db.query("UPDATE subscriptions SET status='expired' WHERE workspace_id=$1", [wid]);
    await app();
    await bad(
      await cmd('student.create', {
        ...student('EXPIRED'),
        yearId: newYear.targetId,
        classId: newClass.targetId,
        sectionId: newSection.targetId,
      }),
      /SUBSCRIPTION_READ_ONLY/
    );
    assert.deepEqual(await write(create), first);
    assert.equal((await snapshot()).students.length, 4);
    pass('expired subscription reads and safe retries without new writes');
    await owner();
    await db.query("UPDATE workspace_members SET status='revoked' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app();
    assert.equal(await snapshot(), null);
    assert.equal((await db.query('SELECT * FROM student_operation_receipts')).rows.length, 0);
    await bad(create, /FORBIDDEN/);
    pass('revocation blocks records, receipts and replay');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} student PostgreSQL checks passed.`);
}

import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function attendanceSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n,
    a = randomUUID(),
    b = randomUUID();
  let wid,
    count = 0;
  const pass = n => {
    count++;
    console.log(`PASS attendance: ${n}`);
  };
  const snapshot = async (id = wid) =>
    (await db.query('SELECT private.attendance_snapshot($1) state', [id])).rows[0].state;
  const cmd = async (action, extra = {}) => ({
    operationId: randomUUID(),
    workspaceId: wid,
    workspaceVersion: (await snapshot()).roster.academic.workspace.version,
    action,
    ...extra,
  });
  const write = async c =>
    (await db.query('SELECT private.attendance_mutate($1::jsonb) result', [JSON.stringify(c)])).rows[0].result;
  const otherWrite = async (fn, action, extra = {}) =>
    (await db.query(`SELECT private.${fn}($1::jsonb) result`, [JSON.stringify(await cmd(action, extra))])).rows[0]
      .result;
  async function reject(sql, params, re) {
    await db.exec('SAVEPOINT rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT rejected');
      await db.exec('RELEASE SAVEPOINT rejected');
    }
  }
  const bad = (c, re) => reject('SELECT private.attendance_mutate($1::jsonb)', [JSON.stringify(c)], re);
  const target = r => ({targetId: r.id, baseVersion: r.version});
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Attendance Teacher',
    schoolName: 'School',
    workspaceName: 'Attendance Workspace',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A', 'B']}],
  });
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
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(90,100,5,4)');
    await db.exec('GRANT UPDATE ON subscriptions,workspace_members TO teacherpro_bootstrap');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await bad({action: 'session.create'}, /UNAUTHENTICATED/);
    pass('trusted actor required');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [b]);
    const foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    const foreignState = await snapshot(foreign);
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    let s = await snapshot();
    const ac = s.roster.academic;
    const placement = {yearId: ac.years[0].id, classId: ac.classes[0].id, sectionId: ac.sections[0].id};
    assert.equal(await snapshot(foreign), null);
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM pg_class WHERE relname IN('attendance_sessions','attendance_records','attendance_operation_receipts') AND relrowsecurity AND relforcerowsecurity"
        )
      ).rows[0].n,
      3
    );
    pass('three FORCE RLS tables and scoped snapshot');
    const create = (date, extra = {}) =>
      cmd('session.create', {...placement, subjectId: null, date, defaultPresent: false, ...extra});
    await bad(await create('2026-10-09'), /EMPTY_ROSTER/);
    assert.equal((await snapshot()).sessions.length, 0);
    pass('empty roster rolls back session creation');
    for (const code of ['ST-1', 'ST-2'])
      await otherWrite('student_mutate', 'student.create', {
        ...placement,
        code,
        name: 'Test ' + code,
        phone: '',
        notes: '',
      });
    const operation = await create('2026-10-09'),
      receipt = await write(operation);
    assert.deepEqual(await write(operation), receipt);
    s = await snapshot();
    const sid = receipt.sessionId;
    assert.equal(s.sessions.length, 1);
    assert.equal(s.records.length, 2);
    assert.ok(s.records.every(r => r.status === null && r.version === 1));
    pass('atomic frozen roster starts unmarked, exact retry creates no duplicates');
    await bad({...operation, defaultPresent: true}, /OPERATION_CONFLICT/);
    await bad({...operation, operationId: randomUUID()}, /VERSION_CONFLICT/);
    await bad(await create('2026-10-09'), /DUPLICATE_SESSION/);
    await bad({...(await create('2026-10-10')), workspaceId: foreign}, /FORBIDDEN/);
    // A day created offline carries its own id and an old workspace version; it keeps that id on the server.
    const own = randomUUID();
    const offlineDay = {...(await create('2027-01-17', {sessionId: own})), workspaceVersion: 1};
    assert.equal((await write(offlineDay)).sessionId, own);
    assert.ok((await snapshot()).sessions.some(x => x.id === own && x.date === '2027-01-17'));
    await bad({...(await create('2027-01-17', {sessionId: randomUUID()})), workspaceVersion: 1}, /DUPLICATE_SESSION/);
    await bad(await create('2027-01-18', {sessionId: 'not-a-uuid'}), /INVALID_INPUT|invalid input syntax/);
    pass('a day created with its own id (offline) keeps that id and is still unique per date');
    await bad(
      await create('2026-10-10', {sectionId: foreignState.roster.academic.sections[0].id}),
      /INVALID_PLACEMENT/
    );
    pass('duplicates, receipt mismatch, stale workspace and scope spoof denied');
    await bad(await create('2028-10-10'), /DATE_OUTSIDE_YEAR/);
    await bad(await create('2026-10-10', {subjectId: ac.subjects[0].id}), /INVALID_SUBJECT/);
    await otherWrite('academic_mutate', 'class.subjects', {
      ...target((await snapshot()).roster.academic.classes[0]),
      subjectIds: [ac.subjects[0].id],
    });
    const subject = await write(await create('2026-10-09', {subjectId: ac.subjects[0].id, defaultPresent: true}));
    s = await snapshot();
    assert.ok(s.records.filter(r => r.sessionId === subject.sessionId).every(r => r.status === 'present'));
    pass('date bounds, assigned optional subjects and explicit default present');
    const eid = s.records.find(r => r.sessionId === sid).enrollmentId,
      otherEid = s.records.find(r => r.sessionId === sid && r.enrollmentId !== eid).enrollmentId;
    const row = (id, status, baseVersion = 1, notes = '') => ({enrollmentId: id, status, baseVersion, notes});
    const save = (records, id = sid) => cmd('attendance.save', {sessionId: id, records});
    await write(await save([row(eid, 'late', 1, 'Test note'), row(otherEid, 'excused')]));
    s = await snapshot();
    assert.equal(s.records.find(r => r.sessionId === sid && r.enrollmentId === eid).version, 2);
    pass('batch statuses and notes version atomically');
    await bad(await save([row(eid, 'absent', 2), row(otherEid, 'unknown', 2)]), /INVALID_INPUT/);
    assert.equal((await snapshot()).records.find(r => r.sessionId === sid && r.enrollmentId === eid).status, 'late');
    await bad(await save([row(eid, 'absent', 1)]), /VERSION_CONFLICT/);
    await bad(await save([row(eid, 'absent', 2), row(eid, 'present', 2)]), /DUPLICATE_RECORD/);
    await bad(await save([row(eid, 'absent', 2, 'x'.repeat(501))]), /INVALID_INPUT/);
    pass('invalid batches, record conflicts, duplicate rows and note limits roll back');
    await reject("UPDATE attendance_records SET status='present'", [], /permission denied/);
    await reject('DELETE FROM attendance_sessions', [], /permission denied/);
    await reject('SET ROLE teacherpro_attendance', [], /permission denied/);
    pass('raw writes, hard deletion and helper escalation denied');
    await otherWrite('student_mutate', 'student.create', {
      ...placement,
      sectionId: ac.sections[1].id,
      code: 'SECTION-B',
      name: 'Other section',
      phone: '',
      notes: '',
    });
    s = await snapshot();
    const cross = s.roster.enrollments.find(e => e.sectionId === ac.sections[1].id);
    await bad(await save([row(cross.id, 'present')]), /INVALID_RECORD/);
    await bad(await save([row(eid, 'absent', 2)], randomUUID()), /NOT_FOUND/);
    pass('cross-section and invalid-session records rejected');
    const enrollment = s.roster.enrollments.find(e => e.id === eid);
    await reject(
      'SELECT private.student_mutate($1::jsonb)',
      [
        JSON.stringify(
          await cmd('enrollment.update', {
            ...target(enrollment),
            classId: placement.classId,
            sectionId: ac.sections[1].id,
            status: 'active',
            reason: 'Change section placement',
          })
        ),
      ],
      /ATTENDANCE_DEPENDENCY/
    );
    pass('section transfers cannot orphan attendance history');
    await otherWrite('student_mutate', 'enrollment.update', {
      ...target(enrollment),
      classId: placement.classId,
      sectionId: placement.sectionId,
      status: 'withdrawn',
      reason: 'Student withdrew today',
    });
    await bad(await save([row(eid, 'absent', 2)]), /INVALID_RECORD/);
    assert.equal((await snapshot()).records.find(r => r.sessionId === sid && r.enrollmentId === eid).status, 'late');
    pass('withdrawal preserves historical records and blocks edits');
    await otherWrite('student_mutate', 'student.create', {
      ...placement,
      code: 'NEW',
      name: 'New Student',
      phone: '',
      notes: '',
    });
    s = await snapshot();
    const prior = structuredClone(s.records.filter(r => r.sessionId === sid));
    assert.equal(prior.length, 2);
    await write(await cmd('session.includeNew', target(s.sessions.find(r => r.id === sid))));
    s = await snapshot();
    assert.equal(s.records.filter(r => r.sessionId === sid).length, 3);
    assert.deepEqual(
      s.records.filter(r => r.sessionId === sid && [eid, otherEid].includes(r.enrollmentId)),
      prior
    );
    await bad(await cmd('session.includeNew', target(s.sessions.find(r => r.id === sid))), /NO_NEW_STUDENTS/);
    pass('new students are added explicitly without changing frozen prior rows');
    await write(
      await cmd('session.archive', {...target(s.sessions.find(r => r.id === sid)), reason: 'Preserve previous session'})
    );
    s = await snapshot();
    await bad(await save([row(otherEid, 'absent', 2)]), /ENTITY_ARCHIVED/);
    await bad(await create('2026-10-09'), /DUPLICATE_SESSION/);
    assert.equal(s.records.filter(r => r.sessionId === sid).length, 3);
    await write(await cmd('session.restore', target(s.sessions.find(r => r.id === sid))));
    s = await snapshot();
    assert.equal(s.sessions.find(r => r.id === sid).version, 4);
    pass('archive and restore retain roster and reserved daily scope');
    await reject(
      'SELECT private.academic_mutate($1::jsonb)',
      [
        JSON.stringify(
          await cmd('year.update', {
            ...target(s.roster.academic.years[0]),
            name: '2026–2027',
            startsOn: '2026-11-01',
            endsOn: '2027-06-30',
          })
        ),
      ],
      /ATTENDANCE_YEAR_DATES/
    );
    pass('year date edits cannot exclude attendance history');
    await otherWrite('academic_mutate', 'year.close', target(s.roster.academic.years[0]));
    await bad(await save([row(otherEid, 'absent', 2)]), /YEAR_CLOSED/);
    await bad(await create('2026-10-11'), /YEAR_CLOSED/);
    s = await snapshot();
    assert.equal(s.records.filter(r => r.sessionId === sid).length, 3);
    await otherWrite('academic_mutate', 'year.reopen', {
      ...target(s.roster.academic.years[0]),
      reason: 'Correct recorded attendance',
    });
    await write(await save([row(otherEid, null, 2)]));
    s = await snapshot();
    assert.equal(s.records.find(r => r.sessionId === sid && r.enrollmentId === otherEid).status, null);
    pass('closed history stays readable; reopening permits clearing to unmarked');
    const n = (await db.query('SELECT count(*)::int n FROM attendance_operation_receipts')).rows[0].n;
    await owner();
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM audit_logs WHERE action LIKE 'session.%' OR action='attendance.save'"
        )
      ).rows[0].n,
      n
    );
    await db.query("UPDATE workspace_members SET role='teacher' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app();
    await write(await save([row(otherEid, 'present', 3)]));
    pass('one audit per commit and active teacher access');
    await owner();
    await db.query("UPDATE subscriptions SET status='expired' WHERE workspace_id=$1", [wid]);
    await app();
    await bad(await save([row(otherEid, 'absent', 4)]), /SUBSCRIPTION_READ_ONLY/);
    assert.deepEqual(await write(operation), receipt);
    assert.ok(await snapshot());
    pass('expired subscriptions read history and replay committed requests safely');
    await owner();
    await db.query("UPDATE workspace_members SET status='revoked' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app();
    assert.equal(await snapshot(), null);
    assert.equal((await db.query('SELECT * FROM attendance_operation_receipts')).rows.length, 0);
    await bad(operation, /FORBIDDEN/);
    pass('revocation denies snapshots, receipts and replay');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} attendance PostgreSQL checks passed.`);
}

import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function promotionSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n,
    a = randomUUID(),
    b = randomUUID();
  let wid,
    count = 0;
  const pass = n => {
    count++;
    console.log(`PASS promotion: ${n}`);
  };
  const snapshot = async (id = wid) =>
    (await db.query('SELECT private.promotion_snapshot($1) state', [id])).rows[0].state;
  const cmd = async (action, extra = {}) => ({
    operationId: randomUUID(),
    workspaceId: wid,
    workspaceVersion: (await snapshot()).grades.roster.academic.workspace.version,
    action,
    ...extra,
  });
  const write = async (c, rows = null, hash = null) =>
    (
      await db.query('SELECT private.promotion_mutate($1::jsonb,$2::jsonb,$3::text) result', [
        JSON.stringify(c),
        rows === null ? null : JSON.stringify(rows),
        hash,
      ])
    ).rows[0].result;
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
  const bad = (c, re, rows = null, hash = null) =>
    reject(
      'SELECT private.promotion_mutate($1::jsonb,$2::jsonb,$3::text)',
      [JSON.stringify(c), rows === null ? null : JSON.stringify(rows), hash],
      re
    );
  const target = r => ({targetId: r.id, baseVersion: r.version});
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Promotion Teacher',
    schoolName: 'School',
    workspaceName: 'Promotion Workspace',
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
  };
  const bootstrap = async () => {
    await owner();
    await db.exec('SET LOCAL ROLE teacherpro_bootstrap');
  };
  const app = async () => {
    await db.exec('RESET ROLE');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
  };
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,100,5,4)');
    await db.query("SELECT private.configure_rollover('trial',false)");
    await db.exec('GRANT UPDATE ON subscriptions,workspace_members TO teacherpro_bootstrap');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await bad({action: 'promotion.preview'}, /UNAUTHENTICATED/);
    pass('trusted identity required');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [b]);
    const foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    let s = await snapshot();
    const ac = s.grades.roster.academic;
    const placement = {yearId: ac.years[0].id, classId: ac.classes[0].id, sectionId: ac.sections[0].id};
    assert.equal(await snapshot(foreign), null);
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM pg_class WHERE relname IN('promotion_batches','promotion_records','promotion_operation_receipts') AND relrowsecurity AND relforcerowsecurity"
        )
      ).rows[0].n,
      3
    );
    assert.equal(s.enabled, false);
    await bad(await cmd('promotion.preview'), /FEATURE_DISABLED/);
    await reject("SELECT private.configure_rollover('trial',true)", [], /permission denied/);
    pass('FORCE RLS, tenant isolation and explicit feature provisioning');
    await owner();
    await db.query("SELECT private.configure_rollover('trial',true)");
    await app();
    for (const code of ['ST-1', 'ST-2'])
      await otherWrite('student_mutate', 'student.create', {
        ...placement,
        code,
        name: 'Test ' + code,
        phone: '',
        notes: '',
      });
    const year = await otherWrite('academic_mutate', 'year.create', {
      name: '2027–2028',
      startsOn: '2027-09-01',
      endsOn: '2028-06-30',
    });
    const cls = await otherWrite('academic_mutate', 'class.create', {yearId: year.targetId, name: 'Second'});
    const section = await otherWrite('academic_mutate', 'section.create', {classId: cls.targetId, name: 'A'});
    const scope = {
      sourceYearId: placement.yearId,
      sourceClassId: placement.classId,
      sourceSectionId: placement.sectionId,
      targetYearId: year.targetId,
      referenceBookId: null,
    };
    await otherWrite('academic_mutate', 'class.subjects', {
      ...target((await snapshot()).grades.roster.academic.classes.find(c => c.id === placement.classId)),
      subjectIds: [ac.subjects[0].id],
    });
    const book = await otherWrite('grade_mutate', 'book.create', {
      yearId: placement.yearId,
      classId: placement.classId,
      subjectId: ac.subjects[0].id,
    });
    s = await snapshot();
    const ge = s.grades.roster.enrollments[0],
      gc = s.grades.columns.find(c => c.bookId === book.bookId);
    await otherWrite('grade_mutate', 'grades.save', {
      bookId: book.bookId,
      cells: [{enrollmentId: ge.id, columnId: gc.id, baseVersion: 0, score: 75}],
    });
    await otherWrite('attendance_mutate', 'session.create', {
      ...placement,
      subjectId: null,
      date: '2026-10-09',
      defaultPresent: true,
    });
    const hash = async (sp = scope) =>
      (await db.query('SELECT private.promotion_source_hash($1,$2,$3) hash', [wid, sp.sourceYearId, sp.targetYearId]))
        .rows[0].hash;
    const prepare = async (extra = {}) => {
      const state = await snapshot();
      const candidates = state.grades.roster.enrollments.filter(
        e =>
          e.yearId === placement.yearId &&
          e.classId === placement.classId &&
          e.sectionId === placement.sectionId &&
          e.status === 'active'
      );
      const choices = candidates.map(e => ({
        sourceEnrollmentId: e.id,
        decision: 'promote',
        targetClassId: cls.targetId,
        targetSectionId: section.targetId,
        reason: 'Manual reviewed decision',
      }));
      const command = await cmd('promotion.preview', {...scope, choices, ...extra});
      const rows = command.choices.map(choice => {
        const e = state.grades.roster.enrollments.find(e => e.id === choice.sourceEnrollmentId);
        const st = state.grades.roster.students.find(st => st.id === e?.studentId);
        return {
          ...choice,
          studentId: st?.id,
          sourceVersion: e?.version,
          studentVersion: st?.version,
          suggested: 'skip',
          annualAverage: null,
          finalGrade: null,
          passed: null,
        };
      });
      return {command, rows, hash: await hash(command)};
    };
    const p = await prepare(),
      before = structuredClone(await snapshot());
    await db.exec("SET LOCAL TIME ZONE 'Asia/Baghdad'");
    assert.equal(await hash(), p.hash);
    await db.exec("SET LOCAL TIME ZONE 'UTC'");
    const receipt = await write(p.command, p.rows, p.hash);
    assert.deepEqual(await write(p.command), receipt);
    s = await snapshot();
    assert.equal(s.batches.length, 1);
    assert.equal(s.records.length, 2);
    assert.deepEqual(s.grades.roster.enrollments, before.grades.roster.enrollments);
    pass(
      'immutable preview stores decisions and results without creating enrollments; exact replay and stable timezone hash'
    );
    await bad({...p.command, targetYearId: placement.yearId}, /OPERATION_CONFLICT/);
    await bad({...p.command, operationId: randomUUID()}, /VERSION_CONFLICT/, p.rows, p.hash);
    await bad(
      {
        ...(await cmd('promotion.execute', {batchId: receipt.batchId, baseVersion: 1, confirmed: true})),
        workspaceId: foreign,
      },
      /FORBIDDEN/
    );
    pass('receipt mismatch, stale workspace and workspace spoof denied');
    let invalid = await prepare({targetYearId: placement.yearId});
    await bad(invalid.command, /INVALID_YEARS/, invalid.rows, invalid.hash);
    invalid = await prepare({referenceBookId: randomUUID()});
    await bad(invalid.command, /INVALID_REFERENCE/, invalid.rows, invalid.hash);
    invalid = await prepare();
    await bad(invalid.command, /PREVIEW_STALE/, invalid.rows, '0'.repeat(64));
    await bad(
      {...invalid.command, choices: invalid.command.choices.slice(0, 1)},
      /ROSTER_CHANGED/,
      invalid.rows,
      invalid.hash
    );
    pass('year/reference scope, stale source fingerprints and complete roster validated');
    invalid = await prepare();
    await bad(
      {...invalid.command, choices: invalid.command.choices.map(c => ({...c, reason: ''}))},
      /OVERRIDE_REASON/,
      invalid.rows,
      invalid.hash
    );
    await bad(
      {...invalid.command, choices: invalid.command.choices.map(c => ({...c, targetSectionId: placement.sectionId}))},
      /INVALID_PLACEMENT/,
      invalid.rows,
      invalid.hash
    );
    await bad(
      {...invalid.command, choices: [invalid.command.choices[0], invalid.command.choices[0]]},
      /DUPLICATE_STUDENT/,
      invalid.rows,
      invalid.hash
    );
    pass('manual reasons, destination placement and duplicate sources roll back preview');
    await reject("UPDATE promotion_records SET decision='skip'", [], /permission denied/);
    await reject('DELETE FROM promotion_batches', [], /permission denied/);
    await reject('SET ROLE teacherpro_promotion', [], /permission denied/);
    pass('raw mutations, hard deletion and helper escalation denied');
    await bad(
      await cmd('promotion.execute', {batchId: receipt.batchId, baseVersion: 1, confirmed: false}),
      /CONFIRMATION_REQUIRED/
    );
    await bad(
      await cmd('promotion.execute', {batchId: receipt.batchId, baseVersion: 99, confirmed: true}),
      /VERSION_CONFLICT/
    );
    pass('execution requires confirmation and batch version');
    await otherWrite('grade_mutate', 'grades.save', {
      bookId: book.bookId,
      cells: [{enrollmentId: ge.id, columnId: gc.id, baseVersion: 1, score: 76}],
    });
    await bad(
      await cmd('promotion.execute', {batchId: receipt.batchId, baseVersion: 1, confirmed: true}),
      /PREVIEW_STALE/
    );
    pass('intervening runtime edits invalidate preview');
    const direct = await prepare(),
      directReceipt = await write(direct.command, direct.rows, direct.hash);
    await owner();
    await db.query('UPDATE grades SET score=77 WHERE enrollment_id=$1 AND column_id=$2', [ge.id, gc.id]);
    await app();
    await bad(
      await cmd('promotion.execute', {batchId: directReceipt.batchId, baseVersion: 1, confirmed: true}),
      /PREVIEW_STALE/
    );
    pass('source hash detects maintenance edits even without workspace revision');
    const atomic = await prepare(),
      atomicReceipt = await write(atomic.command, atomic.rows, atomic.hash);
    await owner();
    await db.exec('GRANT UPDATE ON student_enrollments TO teacherpro_promotion');
    await db.exec('SAVEPOINT immutable');
    await db.exec('SET LOCAL ROLE teacherpro_promotion');
    await reject(
      "UPDATE promotion_records SET reason='Changed' WHERE batch_id=$1",
      [atomicReceipt.batchId],
      /BATCH_IMMUTABLE/
    );
    await db.exec('ROLLBACK TO SAVEPOINT immutable');
    await db.exec('RELEASE SAVEPOINT immutable');
    await app();
    pass('helper trigger prevents editing saved decisions');
    await otherWrite(
      'academic_mutate',
      'year.close',
      target((await snapshot()).grades.roster.academic.years.find(y => y.id === placement.yearId))
    );
    const closed = await prepare(),
      closedReceipt = await write(closed.command, closed.rows, closed.hash);
    const old = structuredClone(await snapshot());
    const execute = await cmd('promotion.execute', {batchId: closedReceipt.batchId, baseVersion: 1, confirmed: true});
    await owner();
    const lastStudent = closed.rows
      .map(r => r.studentId)
      .sort()
      .at(-1);
    await db.exec(
      `CREATE FUNCTION private.test_promotion_atomic() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.academic_year_id='${year.targetId}'::uuid AND NEW.student_id='${lastStudent}'::uuid THEN RAISE EXCEPTION 'TEST_ATOMIC';END IF;RETURN NEW;END $$;CREATE TRIGGER test_promotion_atomic BEFORE INSERT ON student_enrollments FOR EACH ROW EXECUTE FUNCTION private.test_promotion_atomic();`
    );
    await app();
    await bad(execute, /TEST_ATOMIC/);
    assert.equal((await snapshot()).grades.roster.enrollments.filter(e => e.yearId === year.targetId).length, 0);
    assert.equal((await snapshot()).batches.find(b => b.id === closedReceipt.batchId).status, 'preview');
    await owner();
    await db.exec(
      'DROP TRIGGER test_promotion_atomic ON student_enrollments;DROP FUNCTION private.test_promotion_atomic()'
    );
    await app();
    pass('mid-execution failure rolls back all new enrollments and record updates');
    const result = await write(execute);
    assert.equal(result.count, 2);
    assert.deepEqual(await write(execute), result);
    s = await snapshot();
    assert.equal(s.batches.find(b => b.id === closedReceipt.batchId).status, 'executed');
    assert.equal(s.grades.roster.enrollments.filter(e => e.yearId === year.targetId).length, 2);
    assert.deepEqual(
      s.grades.roster.enrollments.filter(e => e.yearId === placement.yearId),
      old.grades.roster.enrollments.filter(e => e.yearId === placement.yearId)
    );
    assert.deepEqual(s.grades.cells, old.grades.cells);
    assert.deepEqual(s.attendance.records, old.attendance.records);
    assert.equal(
      s.grades.cells.filter(g =>
        s.grades.roster.enrollments.some(e => e.id === g.enrollmentId && e.yearId === year.targetId)
      ).length,
      0
    );
    pass('closed-source execution creates only new enrollments, preserves grades/attendance, and exact retry is safe');
    await bad(
      await cmd('promotion.execute', {batchId: closedReceipt.batchId, baseVersion: 2, confirmed: true}),
      /BATCH_ALREADY_EXECUTED/
    );
    const exists = await prepare();
    await bad(exists.command, /DESTINATION_ENROLLMENT_EXISTS/, exists.rows, exists.hash);
    pass('executed batches and existing destination enrollments cannot be duplicated');
    const receiptCount = (await db.query('SELECT count(*)::int n FROM promotion_operation_receipts')).rows[0].n;
    await bootstrap();
    assert.equal(
      (await db.query("SELECT count(*)::int n FROM audit_logs WHERE action LIKE 'promotion.%'")).rows[0].n,
      receiptCount
    );
    await db.query("UPDATE workspace_members SET role='teacher' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app();
    await bad(
      await cmd('promotion.execute', {batchId: closedReceipt.batchId, baseVersion: 2, confirmed: true}),
      /FORBIDDEN/
    );
    assert.ok(await snapshot());
    pass('one audit per operation; teachers read history but cannot execute');
    await bootstrap();
    await db.query("UPDATE workspace_members SET role='owner' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await owner();
    await db.query("SELECT private.configure_rollover('trial',false)");
    await app();
    await bad((await prepare()).command, /FEATURE_DISABLED/);
    assert.deepEqual(await write(execute), result);
    pass('disabled feature blocks new operations while committed replay remains safe');
    await owner();
    await db.query("SELECT private.configure_rollover('trial',true)");
    await bootstrap();
    await db.query("UPDATE subscriptions SET status='expired' WHERE workspace_id=$1", [wid]);
    await app();
    await bad((await prepare()).command, /SUBSCRIPTION_READ_ONLY/);
    assert.deepEqual(await write(execute), result);
    pass('expired subscriptions retain reads and committed receipts');
    await bootstrap();
    await db.query("UPDATE workspace_members SET status='revoked' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app();
    assert.equal(await snapshot(), null);
    assert.equal((await db.query('SELECT * FROM promotion_operation_receipts')).rows.length, 0);
    await bad(execute, /FORBIDDEN/);
    pass('revocation denies all promotion data and replay');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} promotion PostgreSQL checks passed.`);
}

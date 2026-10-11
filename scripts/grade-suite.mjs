import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function gradeSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n,
    a = randomUUID(),
    b = randomUUID();
  let wid,
    count = 0;
  const pass = n => {
    count++;
    console.log(`PASS grades: ${n}`);
  };
  const snapshot = async (id = wid) => (await db.query('SELECT private.grade_snapshot($1) state', [id])).rows[0].state;
  const cmd = async (action, extra = {}) => ({
    operationId: randomUUID(),
    workspaceId: wid,
    workspaceVersion: (await snapshot()).roster.academic.workspace.version,
    action,
    ...extra,
  });
  const write = async c =>
    (await db.query('SELECT private.grade_mutate($1::jsonb) result', [JSON.stringify(c)])).rows[0].result;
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
  const bad = (c, re) => reject('SELECT private.grade_mutate($1::jsonb)', [JSON.stringify(c)], re);
  const target = r => ({targetId: r.id, baseVersion: r.version});
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Grades Teacher',
    schoolName: 'School',
    workspaceName: 'Grades Workspace',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A']}],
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
    await bad({action: 'book.create'}, /UNAUTHENTICATED/);
    pass('trusted actor required');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [b]);
    const foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    let s = await snapshot(),
      ac = s.roster.academic;
    const placement = {yearId: ac.years[0].id, classId: ac.classes[0].id, sectionId: ac.sections[0].id};
    assert.equal(await snapshot(foreign), null);
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM pg_class WHERE relname IN('grade_books','grade_columns','grades','grade_operation_receipts') AND relrowsecurity AND relforcerowsecurity"
        )
      ).rows[0].n,
      4
    );
    pass('four FORCE RLS tables and isolated snapshots');
    for (const code of ['ST-1', 'ST-2'])
      await otherWrite('student_mutate', 'student.create', {
        ...placement,
        code,
        name: 'Test ' + code,
        phone: '',
        notes: '',
      });
    await otherWrite('academic_mutate', 'class.subjects', {...target(ac.classes[0]), subjectIds: [ac.subjects[0].id]});
    const create = await cmd('book.create', {
        yearId: placement.yearId,
        classId: placement.classId,
        subjectId: ac.subjects[0].id,
      }),
      receipt = await write(create);
    assert.deepEqual(await write(create), receipt);
    s = await snapshot();
    let book = s.books[0];
    const cols = s.columns.filter(c => c.bookId === book.id);
    assert.equal(cols.length, 4);
    assert.equal(book.policy.passingScore, 50);
    assert.equal(book.version, 2);
    pass('atomic default policy and four columns, with exact retry');
    await bad({...create, subjectId: randomUUID()}, /OPERATION_CONFLICT/);
    await bad({...create, operationId: randomUUID()}, /VERSION_CONFLICT/);
    await bad(
      await cmd('book.create', {yearId: placement.yearId, classId: placement.classId, subjectId: ac.subjects[0].id}),
      /DUPLICATE_BOOK/
    );
    await bad(
      {
        ...(await cmd('column.create', {bookId: book.id, name: 'Spoof', kind: 'custom', maxScore: 20})),
        workspaceId: foreign,
      },
      /FORBIDDEN/
    );
    pass('stale workspace, duplicate book, spoof and receipt mismatch denied');
    const eid = s.roster.enrollments[0].id;
    const cell = (columnId, score, baseVersion = 0) => ({enrollmentId: eid, columnId, score, baseVersion});
    const save = await cmd('grades.save', {bookId: book.id, cells: [cell(cols[0].id, 0), cell(cols[1].id, null)]});
    await write(save);
    s = await snapshot();
    assert.equal(s.cells[0].version, 1);
    assert.equal(s.cells.find(c => c.columnId === cols[0].id).score, 0);
    assert.equal(s.cells.find(c => c.columnId === cols[1].id).score, null);
    pass('zero and missing are distinct persisted cells');
    await bad(
      await cmd('grades.save', {bookId: book.id, cells: [cell(cols[0].id, 50, 1), cell(cols[2].id, 101)]}),
      /SCORE_RANGE/
    );
    assert.equal((await snapshot()).cells.find(c => c.columnId === cols[0].id).score, 0);
    await bad(await cmd('grades.save', {bookId: book.id, cells: [cell(cols[0].id, 5, 0)]}), /VERSION_CONFLICT/);
    await bad(
      await cmd('grades.save', {bookId: book.id, cells: [cell(cols[2].id, 5), cell(cols[2].id, 6)]}),
      /DUPLICATE_CELL/
    );
    pass('range, cell conflicts and duplicates roll back the entire batch');
    await reject('UPDATE grades SET score=100', [], /permission denied/);
    await reject('DELETE FROM grade_columns', [], /permission denied/);
    await reject('SET ROLE teacherpro_grades', [], /permission denied/);
    pass('raw writes, deletion and helper escalation denied');
    await write(await cmd('column.create', {bookId: book.id, name: 'Homework', kind: 'homework', maxScore: 20}));
    await write(
      await cmd('column.create', {bookId: book.id, name: 'Second round', kind: 'second_round', maxScore: 100})
    );
    {
      const st = await snapshot();
      const second = st.columns.find(c => c.kind === 'second_round');
      await write({
        ...(await cmd('grades.save', {bookId: book.id, cells: [cell(second.id, 40)]})),
        workspaceVersion: 1,
      });
      await bad(
        {
          ...(await cmd('column.create', {bookId: book.id, name: 'Stale', kind: 'custom', maxScore: 5})),
          workspaceVersion: 1,
        },
        /VERSION_CONFLICT/
      );
      await write(await cmd('grades.save', {bookId: book.id, cells: [cell(second.id, null, 1)]}));
    }
    s = await snapshot();
    let custom = s.columns.find(c => c.name === 'Homework');
    await write(await cmd('grades.save', {bookId: book.id, cells: [cell(custom.id, 15)]}));
    await bad(
      await cmd('column.update', {
        ...target(custom),
        name: custom.name,
        kind: custom.kind,
        maxScore: 10,
        enabled: true,
      }),
      /MAX_BELOW_EXISTING/
    );
    await bad(await cmd('column.archive', {...target(cols[0]), reason: 'Keep history'}), /POLICY_COLUMN/);
    pass('existing scores and policy references protect columns');
    await write(
      await cmd('column.update', {
        ...target(custom),
        name: 'Homework renamed',
        kind: 'daily',
        maxScore: 20,
        enabled: false,
      })
    );
    s = await snapshot();
    custom = s.columns.find(c => c.id === custom.id);
    await bad(await cmd('grades.save', {bookId: book.id, cells: [cell(custom.id, 10, 1)]}), /INVALID_CELL/);
    await bad(
      await cmd('policy.update', {
        ...target(s.books[0]),
        policy: {...book.policy, annualIds: [custom.id], annualWeights: [1]},
      }),
      /INVALID_POLICY/
    );
    pass('disabled columns cannot receive grades or enter policies');
    await write(await cmd('column.archive', {...target(custom), reason: 'Preserve old homework'}));
    s = await snapshot();
    custom = s.columns.find(c => c.id === custom.id);
    assert.equal(s.cells.find(c => c.columnId === custom.id).score, 15);
    await write(await cmd('column.restore', target(custom)));
    s = await snapshot();
    custom = s.columns.find(c => c.id === custom.id);
    assert.equal(custom.archived, false);
    assert.equal(custom.enabled, false);
    pass('archive and restore retain values and disabled state');
    await write(
      await cmd('column.update', {...target(custom), name: custom.name, kind: custom.kind, maxScore: 20, enabled: true})
    );
    s = await snapshot();
    custom = s.columns.find(c => c.id === custom.id);
    await write(await cmd('column.move', {...target(custom), direction: 'up'}));
    s = await snapshot();
    assert.equal(s.columns.find(c => c.id === custom.id).version, custom.version + 1);
    assert.equal(s.columns.find(c => c.id === cols[3].id).version, 2);
    pass('reordering versions both adjacent columns');
    for (const policy of [
      {...book.policy, missing: 'eval'},
      {...book.policy, annualWeights: [0, 1, 1]},
      {...book.policy, annualIds: [book.policy.examId], annualWeights: [1]},
      {...book.policy, formula: 'eval()'},
    ])
      await bad(await cmd('policy.update', {...target(s.books[0]), policy}), /INVALID_POLICY/);
    await bad(
      await cmd('policy.update', {...target(s.books[0]), policy: {...book.policy, secondRound: 'other'}}),
      /INVALID_POLICY/
    );
    await write(
      await cmd('policy.update', {...target(s.books[0]), policy: {...book.policy, secondRound: 'exam_only'}})
    );
    s = await snapshot();
    assert.equal(s.books[0].policy.secondRound, 'exam_only');
    await write(
      await cmd('policy.update', {
        ...target(s.books[0]),
        policy: {...book.policy, missing: 'zero', passingScore: 60, passBasis: 'raw'},
      })
    );
    assert.equal((await snapshot()).books[0].policy.missing, 'zero');
    pass('validated policy configuration rejects executable or invalid inputs');
    const second = await otherWrite('academic_mutate', 'class.create', {yearId: placement.yearId, name: 'Second'});
    const section = await otherWrite('academic_mutate', 'section.create', {classId: second.targetId, name: 'B'});
    s = await snapshot();
    await reject(
      'SELECT private.student_mutate($1::jsonb)',
      [
        JSON.stringify(
          await cmd('enrollment.update', {
            ...target(s.roster.enrollments.find(e => e.id === eid)),
            classId: second.targetId,
            sectionId: section.targetId,
            status: 'active',
            reason: 'Transfer classroom',
          })
        ),
      ],
      /GRADE_DEPENDENCY/
    );
    pass('enrollment transfers cannot orphan grade history');
    await otherWrite('student_mutate', 'student.create', {
      yearId: placement.yearId,
      classId: second.targetId,
      sectionId: section.targetId,
      code: 'OTHER',
      name: 'Other Student',
      phone: '',
      notes: '',
    });
    s = await snapshot();
    await bad(
      await cmd('grades.save', {
        bookId: book.id,
        cells: [
          {...cell(cols[2].id, 20), enrollmentId: s.roster.enrollments.find(e => e.classId === second.targetId).id},
        ],
      }),
      /INVALID_CELL/
    );
    pass('cross-class grade assignment denied');
    await otherWrite('academic_mutate', 'year.close', target(s.roster.academic.years[0]));
    await bad(await cmd('grades.save', {bookId: book.id, cells: [cell(cols[0].id, 50, 1)]}), /YEAR_CLOSED/);
    await bad(
      await cmd('column.create', {bookId: book.id, name: 'Closed', kind: 'custom', maxScore: 20}),
      /YEAR_CLOSED/
    );
    s = await snapshot();
    assert.equal(s.cells.length, 4);
    await otherWrite('academic_mutate', 'year.reopen', {
      ...target(s.roster.academic.years[0]),
      reason: 'Correct recorded marks',
    });
    await write(await cmd('grades.save', {bookId: book.id, cells: [cell(cols[0].id, null, 1)]}));
    assert.equal((await snapshot()).cells.find(c => c.columnId === cols[0].id).version, 2);
    pass('closed years preserve history; reopening and null clearing retain versions');
    const n = (await db.query('SELECT count(*)::int n FROM grade_operation_receipts')).rows[0].n;
    await owner();
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM audit_logs WHERE action IN('book.create','column.create','column.update','column.archive','column.restore','column.move','policy.update','grades.save')"
        )
      ).rows[0].n,
      n
    );
    await db.query("UPDATE workspace_members SET role='teacher' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app();
    await write(await cmd('grades.save', {bookId: book.id, cells: [cell(cols[0].id, 70, 2)]}));
    pass('one audit per commit and active teacher access');
    const bucket = 'a'.repeat(64);
    for (let i = 0; i < 120; i++)
      assert.equal((await db.query('SELECT private.consume_grade_rate_limit($1) ok', [bucket])).rows[0].ok, true);
    assert.equal((await db.query('SELECT private.consume_grade_rate_limit($1) ok', [bucket])).rows[0].ok, false);
    pass('autosave rate limit permits 120 requests per minute');
    await owner();
    await db.query("UPDATE subscriptions SET status='expired' WHERE workspace_id=$1", [wid]);
    await app();
    await bad(await cmd('grades.save', {bookId: book.id, cells: [cell(cols[0].id, 80, 3)]}), /SUBSCRIPTION_READ_ONLY/);
    assert.deepEqual(await write(create), receipt);
    assert.ok(await snapshot());
    pass('expired subscription reads and committed retries remain safe');
    await owner();
    await db.query("UPDATE workspace_members SET status='revoked' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app();
    assert.equal(await snapshot(), null);
    assert.equal((await db.query('SELECT * FROM grade_operation_receipts')).rows.length, 0);
    await bad(create, /FORBIDDEN/);
    pass('revocation denies snapshots and receipt replay');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} grade PostgreSQL checks passed.`);
}

import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Dated follow-up grades: members save a daily grade for a school day and a monthly grade for a month; Fridays and
// Saturdays, days outside the year, term columns, other schools and out-of-range scores are refused; an empty score
// clears the day; deleting the student takes the dated grades with it.
export async function datedSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n,
    a = randomUUID(),
    b = randomUUID();
  let wid,
    count = 0;
  const pass = n => {
    count++;
    console.log(`PASS dated: ${n}`);
  };
  const snapshot = async (id = wid) => (await db.query('SELECT private.grade_snapshot($1) state', [id])).rows[0].state;
  const cmd = async (action, extra = {}) => ({
    operationId: randomUUID(),
    workspaceId: wid,
    workspaceVersion: (await snapshot()).roster.academic.workspace.version,
    action,
    ...extra,
  });
  const call = async (fn, c) => (await db.query(`SELECT private.${fn}($1::jsonb) r`, [JSON.stringify(c)])).rows[0].r;
  const save = cells => call('dated_save', {workspaceId: wid, bookId, cells});
  async function rejects(cells, re, extra = {}) {
    await db.exec('SAVEPOINT dated_rejected');
    try {
      await assert.rejects(
        db.query('SELECT private.dated_save($1::jsonb)', [JSON.stringify({workspaceId: wid, bookId, cells, ...extra})]),
        re
      );
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT dated_rejected');
      await db.exec('RELEASE SAVEPOINT dated_rejected');
    }
  }
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Dated Teacher',
    schoolName: 'School',
    workspaceName: 'School',
    yearName: '2026–2027',
    // Starts mid-month: the first month's monthly grade (kept on the 1st) still belongs to the year.
    startsOn: '2026-09-15',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A']}],
  });
  let bookId;
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,100,5,4)');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [b]);
    const foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    let s = await snapshot();
    const ac = s.roster.academic;
    const placement = {yearId: ac.years[0].id, classId: ac.classes[0].id, sectionId: ac.sections[0].id};
    await call(
      'student_mutate',
      await cmd('student.create', {...placement, code: 'D-1', name: 'Student', phone: '', notes: ''})
    );
    const cls = (await snapshot()).roster.academic.classes[0];
    await call(
      'academic_mutate',
      await cmd('class.subjects', {targetId: cls.id, baseVersion: cls.version, subjectIds: [ac.subjects[0].id]})
    );
    await call(
      'grade_mutate',
      await cmd('book.create', {...placement, sectionId: undefined, subjectId: ac.subjects[0].id})
    );
    s = await snapshot();
    bookId = s.books[0].id;
    await call('grade_mutate', await cmd('column.create', {bookId, name: 'Homework', kind: 'homework', maxScore: 10}));
    await call('grade_mutate', await cmd('column.create', {bookId, name: 'Monthly', kind: 'monthly', maxScore: 10}));
    s = await snapshot();
    const col = kind => s.columns.find(c => c.bookId === bookId && c.kind === kind);
    const eid = s.roster.enrollments[0].id;
    const homework = col('homework').id,
      monthly = col('monthly').id;
    // 2026-10-04 is a Sunday, 2026-10-09 a Friday.
    assert.equal((await save([{enrollmentId: eid, columnId: homework, day: '2026-10-04', score: 8}])).saved, 1);
    await save([{enrollmentId: eid, columnId: homework, day: '2026-10-04', score: 9.5}]);
    await save([{enrollmentId: eid, columnId: monthly, day: '2026-10-01', score: 7}]);
    const rows = (
      await db.query('SELECT column_id,day::text,score::float n FROM dated_scores WHERE workspace_id=$1 ORDER BY day', [
        wid,
      ])
    ).rows;
    assert.deepEqual(
      rows.map(r => [r.column_id, r.day, r.n]),
      [
        [monthly, '2026-10-01', 7],
        [homework, '2026-10-04', 9.5],
      ]
    );
    pass('a daily grade for a school day and a monthly grade for a month are saved and updated');
    await rejects([{enrollmentId: eid, columnId: homework, day: '2026-10-09', score: 5}], /HOLIDAY/);
    await rejects([{enrollmentId: eid, columnId: homework, day: '2027-08-01', score: 5}], /DATE_OUTSIDE_YEAR/);
    await rejects([{enrollmentId: eid, columnId: monthly, day: '2026-10-05', score: 5}], /INVALID_INPUT/);
    await rejects([{enrollmentId: eid, columnId: homework, day: '2026-10-05', score: 11}], /SCORE_RANGE/);
    await rejects([{enrollmentId: eid, columnId: col('first_term').id, day: '2026-10-05', score: 5}], /INVALID_CELL/);
    await rejects([{enrollmentId: randomUUID(), columnId: homework, day: '2026-10-05', score: 5}], /INVALID_CELL/);
    await rejects([{enrollmentId: eid, columnId: homework, day: '2026-10-05', score: 5}], /FORBIDDEN/, {
      workspaceId: foreign,
    });
    pass(
      'holidays, days outside the year, mid-month monthly days, high scores, term columns and other schools are refused'
    );
    await save([{enrollmentId: eid, columnId: monthly, day: '2026-09-01', score: 6}]);
    await rejects([{enrollmentId: eid, columnId: homework, day: '2026-09-01', score: 5}], /DATE_OUTSIDE_YEAR/);
    await rejects([{enrollmentId: eid, columnId: monthly, day: '2026-08-01', score: 5}], /DATE_OUTSIDE_YEAR/);
    await save([{enrollmentId: eid, columnId: monthly, day: '2026-09-01', score: null}]);
    pass('a year starting mid-month keeps its first monthly grade, not a daily grade before it');
    await save([{enrollmentId: eid, columnId: homework, day: '2026-10-04', score: null}]);
    assert.equal(
      (await db.query('SELECT count(*)::int n FROM dated_scores WHERE workspace_id=$1', [wid])).rows[0].n,
      1
    );
    pass('an empty score clears the day');
    await db.exec('SAVEPOINT raw');
    await assert.rejects(db.query('DELETE FROM dated_scores WHERE workspace_id=$1', [wid]), /permission denied/);
    await db.exec('ROLLBACK TO SAVEPOINT raw');
    pass('the runtime cannot change dated grades directly');
    const student = s.roster.students[0];
    await call('academic_delete', {
      workspaceId: wid,
      kind: 'student',
      targetId: student.id,
      preview: false,
      confirmName: student.name,
    });
    assert.equal(
      (await db.query('SELECT count(*)::int n FROM dated_scores WHERE workspace_id=$1', [wid])).rows[0].n,
      0
    );
    pass('deleting the student removes the dated grades');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
  }
  console.log(`${count} dated PostgreSQL checks passed.`);
}

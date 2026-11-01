import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Starting a new year with one button: the current year closes as the archive, a new current year gets the same
// classes, sections, subjects and grade-book structure, and every student is promoted, kept or leaves.
export async function rolloverSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = name => {
    count++;
    console.log(`PASS rollover: ${name}`);
  };
  const as = async id => {
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [id]);
  };
  const owner = () => db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
  const rejects = async (cmd, re) => {
    await db.exec('SAVEPOINT rollover_rejected');
    try {
      await assert.rejects(db.query('SELECT private.year_rollover($1::jsonb)', [JSON.stringify(cmd)]), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT rollover_rejected');
      await db.exec('RELEASE SAVEPOINT rollover_rejected');
    }
  };
  const a = randomUUID(),
    b = randomUUID();
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Rollover Teacher',
    schoolName: 'School',
    workspaceName: 'School',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math', 'Science'],
    classes: [
      {name: 'First', sections: ['A', 'B'], subjects: ['Math', 'Science']},
      {name: 'Second', sections: ['A'], subjects: ['Math']},
    ],
  });
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,100,10,4)');
    await as(b);
    const foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await as(a);
    const wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    const snap = async () => (await db.query('SELECT private.grade_snapshot($1) s', [wid])).rows[0].s;
    const write = async (fn, action, extra) =>
      (
        await db.query(`SELECT private.${fn}($1::jsonb) r`, [
          JSON.stringify({
            action,
            operationId: randomUUID(),
            workspaceId: wid,
            workspaceVersion: (await snap()).roster.academic.workspace.version,
            ...extra,
          }),
        ])
      ).rows[0].r;
    let ac = (await snap()).roster.academic;
    const year = ac.years[0];
    const first = ac.classes.find(c => c.name === 'First'),
      second = ac.classes.find(c => c.name === 'Second');
    const secA = ac.sections.find(s => s.classId === first.id && s.name === 'A'),
      secB = ac.sections.find(s => s.classId === first.id && s.name === 'B'),
      sec2 = ac.sections.find(s => s.classId === second.id);
    const at = (cls, sec) => ({yearId: year.id, classId: cls.id, sectionId: sec.id});
    for (const [code, name, cls, sec] of [
      ['R1', 'Passes First A', first, secA],
      ['R2', 'Fails First A', first, secA],
      ['R3', 'Passes First B', first, secB],
      ['R4', 'Leaves Second', second, sec2],
    ])
      await write('student_mutate', 'student.create', {...at(cls, sec), code, name, phone: '', notes: ''});
    const math = ac.subjects.find(s => s.name === 'Math');
    await write('grade_mutate', 'book.create', {yearId: year.id, classId: first.id, subjectId: math.id});
    let s = await snap();
    const book = s.books[0],
      oldColumns = s.columns.filter(c => c.bookId === book.id);
    const e = code => s.roster.enrollments.find(x => x.studentId === s.roster.students.find(st => st.code === code).id);
    const students = [
      {enrollmentId: e('R1').id, decision: 'promote', targetClassId: second.id},
      {enrollmentId: e('R2').id, decision: 'repeat', targetClassId: null},
      {enrollmentId: e('R3').id, decision: 'promote', targetClassId: second.id},
      {enrollmentId: e('R4').id, decision: 'leave', targetClassId: null},
    ];
    const cmd = () => ({
      workspaceId: wid,
      workspaceVersion: s.roster.academic.workspace.version,
      operationId: randomUUID(),
      sourceYearId: year.id,
      name: '2027–2028',
      startsOn: '2027-09-01',
      endsOn: '2028-06-30',
      confirmed: true,
      students,
    });
    await rejects({...cmd(), confirmed: false}, /INVALID_INPUT/);
    await rejects({...cmd(), students: students.slice(1)}, /INVALID_INPUT/);
    await rejects({...cmd(), name: year.name}, /DUPLICATE_NAME/);
    await rejects({...cmd(), workspaceVersion: 1}, /VERSION_CONFLICT/);
    await rejects({...cmd(), workspaceId: foreign}, /FORBIDDEN/);
    await rejects(
      {...cmd(), students: students.map((x, i) => (i ? x : {...x, targetClassId: randomUUID()}))},
      /INVALID_INPUT/
    );
    pass('the command is confirmed, complete, current and scoped to the teacher');
    const command = cmd();
    const result = (await db.query('SELECT private.year_rollover($1::jsonb) r', [JSON.stringify(command)])).rows[0].r;
    assert.deepEqual([result.promoted, result.repeated, result.left], [2, 1, 1]);
    const again = (await db.query('SELECT private.year_rollover($1::jsonb) r', [JSON.stringify(command)])).rows[0].r;
    assert.deepEqual(again, result);
    pass('one button moves every student and a repeated click changes nothing');
    s = await snap();
    ac = s.roster.academic;
    const closed = ac.years.find(y => y.id === year.id),
      next = ac.years.find(y => y.id === result.yearId);
    assert.equal(closed.status, 'closed');
    assert.equal(closed.isCurrent, false);
    assert.equal(next.isCurrent, true);
    assert.equal(next.status, 'open');
    const newClasses = ac.classes.filter(c => c.yearId === next.id);
    assert.deepEqual(newClasses.map(c => c.name).sort(), ['First', 'Second']);
    assert.equal(ac.sections.filter(x => x.yearId === next.id).length, 3);
    const newFirst = newClasses.find(c => c.name === 'First'),
      newSecond = newClasses.find(c => c.name === 'Second');
    assert.deepEqual(newFirst.subjectIds, first.subjectIds);
    pass('the old year is the read-only archive; the new year has the same classes, sections and subjects');
    const inNew = s.roster.enrollments.filter(x => x.yearId === next.id);
    const where = code => inNew.find(x => x.studentId === s.roster.students.find(st => st.code === code).id);
    assert.equal(where('R1').classId, newSecond.id);
    assert.equal(where('R2').classId, newFirst.id);
    assert.equal(ac.sections.find(x => x.id === where('R2').sectionId).name, 'A');
    assert.equal(where('R3').classId, newSecond.id);
    assert.equal(where('R4'), undefined);
    assert.equal(s.roster.enrollments.filter(x => x.yearId === year.id).length, 4);
    pass('promoted students join the next class, failing ones stay in their class and section, leavers keep history');
    const newBook = s.books.find(x => x.yearId === next.id && x.classId === newFirst.id);
    const newColumns = s.columns.filter(c => c.bookId === newBook.id);
    assert.deepEqual(
      newColumns.map(c => c.name),
      oldColumns.map(c => c.name)
    );
    assert.ok(newBook.policy.annualIds.every(id => newColumns.some(c => c.id === id)));
    assert.ok(newColumns.some(c => c.id === newBook.policy.examId));
    assert.equal(s.cells.filter(c => c.bookId === newBook.id).length, 0);
    pass('grade books are copied with their columns and policy, without scores');
    await rejects({...cmd(), workspaceVersion: ac.workspace.version}, /INVALID_TRANSITION/);
    await owner();
    assert.equal(
      (await db.query("SELECT count(*)::int n FROM audit_logs WHERE workspace_id=$1 AND action='year.rollover'", [wid]))
        .rows[0].n,
      1
    );
    pass('the closed year cannot be rolled over twice and the rollover is audited');
    await db.exec('SAVEPOINT raw');
    await as(a);
    await assert.rejects(
      db.query('INSERT INTO academic_years(workspace_id,name,starts_on,ends_on) VALUES($1,$2,$3,$4)', [
        wid,
        'Raw',
        '2030-09-01',
        '2031-06-30',
      ]),
      /permission denied/
    );
    await db.exec('ROLLBACK TO SAVEPOINT raw');
    pass('the runtime cannot write years directly');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
  }
  console.log(`${count} rollover PostgreSQL checks passed.`);
}

import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Permanent deletion: owner or admin only, the exact name retyped, a preview first, and every linked row removed
// (enrolments, grades, attendance, grade books) without touching anything else.
export async function deleteSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = name => {
    count++;
    console.log(`PASS delete: ${name}`);
  };
  const as = async id => {
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [id]);
  };
  const owner = () => db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
  const rejects = async (cmd, re) => {
    await db.exec('SAVEPOINT delete_rejected');
    try {
      await assert.rejects(db.query('SELECT private.academic_delete($1::jsonb)', [JSON.stringify(cmd)]), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT delete_rejected');
      await db.exec('RELEASE SAVEPOINT delete_rejected');
    }
  };
  const a = randomUUID(),
    b = randomUUID();
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Delete Teacher',
    schoolName: 'School',
    workspaceName: 'Delete',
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
    const del = (kind, targetId, extra = {}) =>
      db
        .query('SELECT private.academic_delete($1::jsonb) r', [
          JSON.stringify({workspaceId: wid, kind, targetId, preview: false, ...extra}),
        ])
        .then(r => r.rows[0].r);
    let ac = (await snap()).roster.academic;
    const first = ac.classes.find(c => c.name === 'First'),
      second = ac.classes.find(c => c.name === 'Second');
    const secA = ac.sections.find(s => s.classId === first.id && s.name === 'A'),
      secB = ac.sections.find(s => s.classId === first.id && s.name === 'B'),
      sec2 = ac.sections.find(s => s.classId === second.id);
    const at = (cls, sec) => ({yearId: ac.years[0].id, classId: cls.id, sectionId: sec.id});
    for (const [code, name, cls, sec] of [
      ['S1', 'Student One', first, secA],
      ['S2', 'Student Two', first, secA],
      ['S3', 'Student Three', first, secB],
      ['S4', 'Student Four', second, sec2],
    ])
      await write('student_mutate', 'student.create', {...at(cls, sec), code, name, phone: '', notes: ''});
    const math = ac.subjects.find(s => s.name === 'Math'),
      science = ac.subjects.find(s => s.name === 'Science');
    await write('grade_mutate', 'book.create', {yearId: ac.years[0].id, classId: first.id, subjectId: math.id});
    let s = await snap();
    const s1 = s.roster.students.find(x => x.code === 'S1');
    const e1 = s.roster.enrollments.find(e => e.studentId === s1.id);
    const book = s.books[0],
      col = s.columns.find(c => c.bookId === book.id);
    await write('grade_mutate', 'grades.save', {
      bookId: book.id,
      cells: [{enrollmentId: e1.id, columnId: col.id, score: 80, baseVersion: 0}],
    });
    await write('attendance_mutate', 'session.create', {
      ...at(first, secA),
      subjectId: null,
      date: '2026-10-09',
      defaultPresent: true,
    });
    const n = async (table, where = 'TRUE', args = []) =>
      (await db.query(`SELECT count(*)::int n FROM ${table} WHERE workspace_id=$1 AND ${where}`, [wid, ...args]))
        .rows[0].n;
    assert.equal(await n('attendance_records'), 2);

    const preview = (
      await db.query('SELECT private.academic_delete($1::jsonb) r', [
        JSON.stringify({workspaceId: wid, kind: 'student', targetId: s1.id, preview: true}),
      ])
    ).rows[0].r;
    assert.equal(preview.name, 'Student One');
    assert.deepEqual([preview.counts.enrollments, preview.counts.grades, preview.counts.attendance], [1, 1, 1]);
    assert.equal(await n('students'), 4);
    pass('the preview lists what would go and deletes nothing');
    await rejects(
      {workspaceId: wid, kind: 'student', targetId: s1.id, preview: false, confirmName: 'Student'},
      /CONFIRM_NAME/
    );
    await rejects({workspaceId: foreign, kind: 'student', targetId: s1.id, preview: true}, /FORBIDDEN/);
    await rejects({workspaceId: wid, kind: 'student', targetId: randomUUID(), preview: true}, /NOT_FOUND/);
    await rejects({workspaceId: wid, kind: 'nope', targetId: s1.id, preview: true}, /INVALID_INPUT/);
    await owner();
    await db.query("UPDATE workspace_members SET role='teacher' WHERE workspace_id=$1", [wid]);
    await as(a);
    await rejects({workspaceId: wid, kind: 'student', targetId: s1.id, preview: true}, /FORBIDDEN/);
    await owner();
    await db.query("UPDATE workspace_members SET role='owner' WHERE workspace_id=$1", [wid]);
    await as(a);
    await db.exec('SAVEPOINT raw');
    await assert.rejects(db.query('DELETE FROM students WHERE workspace_id=$1', [wid]), /permission denied/);
    await db.exec('ROLLBACK TO SAVEPOINT raw');
    pass('a wrong name, another workspace, a teacher role and raw deletes are refused');

    await del('student', s1.id, {confirmName: 'Student One'});
    assert.equal(await n('students', 'id=$2', [s1.id]), 0);
    assert.equal(await n('grades'), 0);
    assert.equal(await n('attendance_records'), 1);
    assert.equal(await n('students'), 3);
    pass('deleting a student removes their enrolment, grades and attendance only');

    await del('section', secB.id, {confirmName: 'B'});
    assert.equal(await n('sections', 'id=$2', [secB.id]), 0);
    assert.equal(await n('students'), 3);
    assert.equal(await n('student_enrollments'), 2);
    pass('deleting a section removes its enrolments; the students stay, unenrolled');

    await del('subject', science.id, {confirmName: 'Science'});
    assert.equal(await n('subjects'), 1);
    assert.equal(await n('class_subjects', 'subject_id=$2', [science.id]), 0);
    pass('deleting a subject removes it from every class');

    await del('class', first.id, {confirmName: 'First'});
    assert.equal(await n('classes'), 1);
    assert.equal(await n('grade_books'), 0);
    assert.equal(await n('attendance_sessions'), 0);
    assert.equal(await n('student_enrollments'), 1);
    pass('deleting a class removes its sections, grade books, attendance and enrolments; other classes stay');

    ac = (await snap()).roster.academic;
    await rejects({workspaceId: wid, kind: 'year', targetId: ac.years[0].id, preview: true}, /DELETE_CURRENT_YEAR/);
    await write('academic_mutate', 'year.create', {name: '2027–2028', startsOn: '2027-09-01', endsOn: '2028-06-30'});
    const next = (await snap()).roster.academic.years.find(y => y.name === '2027–2028');
    await del('year', next.id, {confirmName: '2027–2028'});
    assert.equal(await n('academic_years'), 1);
    pass('the current year is protected; another year can be deleted');
    await owner();
    assert.equal(
      (await db.query("SELECT count(*)::int n FROM audit_logs WHERE workspace_id=$1 AND action LIKE '%.delete'", [wid]))
        .rows[0].n,
      5
    );
    pass('every deletion is audited');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
  }
  console.log(`${count} delete PostgreSQL checks passed.`);
}

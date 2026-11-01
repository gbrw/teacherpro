import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Phase 3: every grade change is recorded with who, when and the old and new score; another school cannot read it; the
// app cannot write a history row of its own; erasing the school removes the history.
export async function gradeHistorySuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS grade history: ${n}`);
  };
  const su = async () => {
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  };
  const as = async id => {
    await db.exec('RESET ROLE');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [id]);
  };
  const reject = async (sql, params, re) => {
    await db.exec('SAVEPOINT gh_rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT gh_rejected');
      await db.exec('RELEASE SAVEPOINT gh_rejected');
    }
  };
  const a = randomUUID(),
    b = randomUUID();
  const input = name => ({
    operationId: randomUUID(),
    fullName: name,
    schoolName: 'School',
    workspaceName: 'School',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A']}],
  });
  let wid;
  const academic = async () => (await db.query('SELECT private.academic_snapshot($1) s', [wid])).rows[0].s;
  const command = async (action, extra = {}) => ({
    operationId: randomUUID(),
    workspaceId: wid,
    workspaceVersion: (await academic()).workspace.version,
    action,
    ...extra,
  });
  const call = (fn, c) => db.query(`SELECT private.${fn}($1::jsonb) r`, [JSON.stringify(c)]).then(r => r.rows[0].r);
  const grades = async () => (await db.query('SELECT private.grade_snapshot($1) s', [wid])).rows[0].s;
  const history = async (book, id = wid) =>
    (await db.query('SELECT private.grade_history($1,$2,NULL,NULL,50) h', [id, book])).rows[0].h;
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,1000,6,50)');
    await as(b);
    const foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input('Other Teacher'))]))
      .rows[0].id;
    await as(a);
    wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input('History Teacher'))])).rows[0]
      .id;
    const ac = await academic();
    const placement = {yearId: ac.years[0].id, classId: ac.classes[0].id, sectionId: ac.sections[0].id};
    await call(
      'student_mutate',
      await command('student.create', {...placement, code: 'ST-1', name: 'علي حسن', phone: '', notes: ''})
    );
    await call(
      'academic_mutate',
      await command('class.subjects', {
        targetId: ac.classes[0].id,
        baseVersion: (await academic()).classes[0].version,
        subjectIds: [ac.subjects[0].id],
      })
    );
    await call(
      'grade_mutate',
      await command('book.create', {yearId: placement.yearId, classId: placement.classId, subjectId: ac.subjects[0].id})
    );
    let s = await grades();
    const book = s.books[0];
    const col = s.columns.find(c => c.bookId === book.id);
    const eid = s.roster.enrollments[0].id;
    const save = async (score, baseVersion) =>
      call(
        'grade_mutate',
        await command('grades.save', {
          bookId: book.id,
          cells: [{enrollmentId: eid, columnId: col.id, score, baseVersion}],
        })
      );
    await save(40, 0);
    s = await grades();
    await save(45, s.cells[0].version);
    s = await grades();
    await save(45, s.cells[0].version);
    s = await grades();
    await save(null, s.cells[0].version);
    const h = await history(book.id);
    assert.deepEqual(
      h.map(x => [x.before === null ? null : Number(x.before), x.after === null ? null : Number(x.after)]),
      [
        [45, null],
        [40, 45],
        [null, 40],
      ]
    );
    assert.ok(h.every(x => x.by === 'History Teacher' && x.student === 'علي حسن' && x.column === col.name));
    pass(
      'each change is recorded once, newest first, with who changed it, the student and the column; unchanged saves add nothing'
    );

    await as(b);
    await reject('SELECT private.grade_history($1,$2,NULL,NULL,50)', [wid, book.id], /FORBIDDEN/);
    await reject('SELECT private.grade_history($1,$2,NULL,NULL,50)', [foreign, book.id], /NOT_FOUND/);
    await as(a);
    await reject(
      'SELECT private.grade_change_log($1,$2,$3,$4,NULL,1,99)',
      [wid, book.id, col.id, eid],
      /permission denied/
    );
    await reject('SELECT * FROM grade_changes', [], /permission denied/);
    pass('another school cannot read the history, and the app cannot write or read history rows directly');

    // Erasing the school removes its history.
    await su();
    await db.query("UPDATE workspaces SET name='مساحة محذوفة',school_name='محذوفة',status='archived' WHERE id=$1", [
      wid,
    ]);
    assert.equal(
      Number((await db.query('SELECT count(*) n FROM grade_changes WHERE workspace_id=$1', [wid])).rows[0].n),
      0
    );
    pass('erasing a school removes its grade history');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} grade history PostgreSQL checks passed.`);
}

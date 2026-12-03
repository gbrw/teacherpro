import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// 2026-11 plans: a new account gets a 30-day trial of grades and exams without AI; when any period ends the school moves
// to the permanent FREE plan (students, sections and attendance keep working, grades become read-only, no data is lost);
// AI is PRO only; active sections follow the plan (FREE 10 … PRO 30, trial 20); upgrading from FREE starts the paid period today.
export async function plansSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS plans: ${n}`);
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
    await db.exec('SAVEPOINT plans_rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT plans_rejected');
      await db.exec('RELEASE SAVEPOINT plans_rejected');
    }
  };
  const teacher = randomUUID(),
    friend = randomUUID();
  const input = (sections = ['A']) => ({
    operationId: randomUUID(),
    fullName: 'Plans Teacher',
    schoolName: 'School',
    workspaceName: 'School',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections}],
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
  const entitlements = async () => (await db.query('SELECT private.entitlements($1) e', [wid])).rows[0].e;
  const sub = async () => {
    await su();
    const r = (
      await db.query(
        'SELECT p.code,s.status,s.starts_at,s.current_period_end e FROM subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.workspace_id=$1',
        [wid]
      )
    ).rows[0];
    await as(teacher);
    return r;
  };
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,1000,20,50)');
    await as(teacher);
    // Twenty-one sections cannot be created at sign-up (the trial allows twenty).
    await reject(
      'SELECT private.onboard($1::jsonb)',
      [
        JSON.stringify({
          ...input(),
          classes: [
            {name: 'First', sections: Array.from({length: 11}, (_, i) => `S${i + 1}`)},
            {name: 'Second', sections: Array.from({length: 10}, (_, i) => `T${i + 1}`)},
          ],
        }),
      ],
      /SECTION_LIMIT/
    );
    wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input(['A', 'B']))])).rows[0].id;
    let s = await sub();
    assert.equal(s.code, 'trial');
    assert.equal(s.status, 'trialing');
    const days = (s.e - s.starts_at) / 864e5;
    assert.ok(days > 29.9 && days < 30.1, String(days));
    let e = await entitlements();
    assert.equal(e.features.grades, true);
    assert.equal(e.features.exam_designer, true);
    assert.equal(e.features.ai, false);
    assert.equal(e.plan.planCode, 'trial');
    await reject("SELECT private.ai_take($1,'summary',NULL)", [wid], /AI_NOT_IN_PLAN/);
    pass(
      'a new account gets a 30-day trial of grades and exams without AI, and cannot start with more sections than the trial allows'
    );

    // Twenty active sections at most in the trial; archived ones do not count.
    let ac = await academic();
    const cls = ac.classes[0];
    for (const name of Array.from({length: 18}, (_, i) => `S${i + 3}`))
      await call('academic_mutate', await command('section.create', {classId: cls.id, name}));
    await reject(
      'SELECT private.academic_mutate($1::jsonb)',
      [JSON.stringify(await command('section.create', {classId: cls.id, name: 'S21'}))],
      /SECTION_LIMIT/
    );
    ac = await academic();
    const last = ac.sections.find(x => x.name === 'S20');
    await call('academic_mutate', await command('section.archive', {targetId: last.id, baseVersion: last.version}));
    await call('academic_mutate', await command('section.create', {classId: cls.id, name: 'S21'}));
    ac = await academic();
    const archived = ac.sections.find(x => x.name === 'S20');
    await reject(
      'SELECT private.academic_mutate($1::jsonb)',
      [JSON.stringify(await command('section.restore', {targetId: archived.id, baseVersion: archived.version}))],
      /SECTION_LIMIT/
    );
    e = await entitlements();
    assert.equal(e.plan.activeSections, 20);
    assert.equal(e.plan.sectionLimit, 20);
    pass('the trial allows twenty active sections; archiving frees a place and restoring past the limit is refused');

    // Grades work in the trial.
    const placement = {yearId: ac.years[0].id, classId: cls.id, sectionId: ac.sections[0].id};
    await call(
      'student_mutate',
      await command('student.create', {...placement, code: 'ST-1', name: 'Test One', phone: '', notes: ''})
    );
    await call(
      'academic_mutate',
      await command('class.subjects', {
        targetId: cls.id,
        baseVersion: (await academic()).classes[0].version,
        subjectIds: [ac.subjects[0].id],
      })
    );
    const gradeCmd = async (action, extra = {}) => ({
      operationId: randomUUID(),
      workspaceId: wid,
      workspaceVersion: (await academic()).workspace.version,
      action,
      ...extra,
    });
    await call(
      'grade_mutate',
      await gradeCmd('book.create', {yearId: placement.yearId, classId: cls.id, subjectId: ac.subjects[0].id})
    );
    const books = async () => (await db.query('SELECT private.grade_snapshot($1) s', [wid])).rows[0].s;
    assert.equal((await books()).books.length, 1);

    // The trial ends: the school moves to FREE on its next request.
    await su();
    await db.query(
      "UPDATE subscriptions SET current_period_end=now()-interval '1 minute',starts_at=now()-interval '31 days' WHERE workspace_id=$1",
      [wid]
    );
    await as(friend);
    assert.equal((await db.query('SELECT private.subscription_lapse_mine() n')).rows[0].n, 0);
    await as(teacher);
    assert.equal((await db.query('SELECT private.subscription_lapse_mine() n')).rows[0].n, 1);
    assert.equal((await db.query('SELECT private.subscription_lapse_mine() n')).rows[0].n, 0);
    s = await sub();
    assert.equal(s.code, 'free');
    assert.equal(s.status, 'active');
    e = await entitlements();
    assert.equal(e.status, 'active');
    assert.equal(e.features.grades, false);
    assert.equal(e.features.export_pdf, true);
    assert.equal(e.features.ai, false);
    assert.equal(e.plan.sectionLimit, 10);
    pass("an ended trial becomes FREE on the next request, only for that teacher's school");

    // FREE: students, sections and attendance keep working; grades stay readable but cannot change.
    await call(
      'student_mutate',
      await command('student.create', {...placement, code: 'ST-2', name: 'Test Two', phone: '', notes: ''})
    );
    const att = async (action, extra) => ({
      operationId: randomUUID(),
      workspaceId: wid,
      workspaceVersion: (await academic()).workspace.version,
      action,
      ...extra,
    });
    const day = await call(
      'attendance_mutate',
      await att('session.create', {...placement, subjectId: null, date: '2026-10-11', defaultPresent: true})
    );
    assert.ok(day.sessionId);
    assert.equal((await books()).books.length, 1);
    await reject(
      'SELECT private.grade_mutate($1::jsonb)',
      [
        JSON.stringify(
          await gradeCmd('column.create', {
            bookId: (await books()).books[0].id,
            name: 'New',
            kind: 'custom',
            maxScore: 20,
          })
        ),
      ],
      /FEATURE_NOT_IN_PLAN/
    );
    await reject("SELECT private.ai_take($1,'summary',NULL)", [wid], /AI_NOT_IN_PLAN/);
    pass('on FREE, students and attendance keep working; grades stay readable but cannot change; no AI');

    // Upgrading from FREE starts the paid period today (not at FREE's far end date).
    await su();
    await db.query(
      "UPDATE subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE code='grades_12m'),current_period_end=current_period_end+interval '12 months' WHERE workspace_id=$1",
      [wid]
    );
    s = await sub();
    const months = (s.e - Date.now()) / 864e5;
    assert.ok(months > 360 && months < 370, String(months));
    await call(
      'grade_mutate',
      await gradeCmd('column.create', {bookId: (await books()).books[0].id, name: 'New', kind: 'custom', maxScore: 20})
    );
    await reject("SELECT private.ai_take($1,'summary',NULL)", [wid], /AI_NOT_IN_PLAN/);
    await as(teacher);
    assert.equal((await entitlements()).plan.sectionLimit, 15);
    pass('upgrading from FREE starts twelve months from today; GRADES unlocks grades (15 sections) but not AI');

    // Year rollover is never blocked by the section limit.
    await su();
    const rollerSections = Number(
      (await db.query('SELECT count(*) n FROM sections WHERE workspace_id=$1 AND archived_at IS NULL', [wid])).rows[0].n
    );
    assert.equal(rollerSections, 20);
    await db.exec('SET LOCAL ROLE teacherpro_rollover');
    // The rollover role can add a section above the limit (as it does when it copies a year).
    const yid = ac.years[0].id;
    await db.query(
      "INSERT INTO sections(workspace_id,academic_year_id,class_id,name,sort_order) VALUES($1,$2,$3,'Rollover',99)",
      [wid, yid, cls.id]
    );
    await su();
    pass('the year rollover is exempt from the section limit, so no account is blocked from a new year');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} plans PostgreSQL checks passed.`);
}

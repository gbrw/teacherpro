import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// «دفتر الخطة»: daily lesson plans per day and section; versioned edits; another school sees nothing; works on FREE;
// erased with the school.
export async function planBookSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS plan book: ${n}`);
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
    await db.exec('SAVEPOINT plan_rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT plan_rejected');
      await db.exec('RELEASE SAVEPOINT plan_rejected');
    }
  };
  const a = randomUUID(),
    b = randomUUID();
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Plan Teacher',
    schoolName: 'School',
    workspaceName: 'School',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A']}],
  });
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,1000,6,50)');
    await as(b);
    const foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await as(a);
    const wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    const ac = (await db.query('SELECT private.academic_snapshot($1) s', [wid])).rows[0].s;
    const mutate = (cmd, id = wid) =>
      db
        .query('SELECT private.plan_book_mutate($1::jsonb) r', [
          JSON.stringify({workspaceId: id, operationId: randomUUID(), ...cmd}),
        ])
        .then(r => r.rows[0].r);
    const list = (id = wid) =>
      db.query("SELECT private.plan_book_list($1,'2026-11-01','2026-11-07') r", [id]).then(r => r.rows[0].r);
    const plan = {
      action: 'plan.save',
      day: '2026-11-02',
      sectionId: ac.sections[0].id,
      subjectId: ac.subjects[0].id,
      period: 2,
      title: 'جمع الكسور',
      objectives: 'أن يجمع الطالب كسرين لهما مقام واحد',
      aids: 'السبورة',
      method: 'الاستقراء',
      assessment: 'أسئلة شفهية',
      homework: 'تمارين ص 20',
      intro: 'مراجعة الكسور',
      presentation: 'أمثلة على السبورة',
      notes: '',
    };
    const {id} = await mutate(plan);
    let rows = await list();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, 'جمع الكسور');
    assert.equal(rows[0].intro, 'مراجعة الكسور');
    assert.equal(rows[0].presentation, 'أمثلة على السبورة');
    await mutate({...plan, id, baseVersion: 1, title: 'جمع الكسور المتشابهة'});
    await reject(
      'SELECT private.plan_book_mutate($1::jsonb)',
      [JSON.stringify({workspaceId: wid, operationId: randomUUID(), ...plan, id, baseVersion: 1})],
      /VERSION_CONFLICT/
    );
    rows = await list();
    assert.equal(rows[0].title, 'جمع الكسور المتشابهة');
    await reject(
      'SELECT private.plan_book_mutate($1::jsonb)',
      [JSON.stringify({workspaceId: wid, operationId: randomUUID(), ...plan, title: ''})],
      /INVALID_INPUT/
    );
    await reject(
      'SELECT private.plan_book_mutate($1::jsonb)',
      [JSON.stringify({workspaceId: wid, operationId: randomUUID(), ...plan, sectionId: randomUUID()})],
      /INVALID_PLACEMENT/
    );
    await reject("SELECT private.plan_book_list($1,'2026-11-01','2027-11-01') r", [wid], /INVALID_INPUT/);
    pass('a plan is saved for a day and section, edited with its version, and checked');

    await as(b);
    await reject("SELECT private.plan_book_list($1,'2026-11-01','2026-11-07') r", [wid], /FORBIDDEN/);
    await reject(
      'SELECT private.plan_book_mutate($1::jsonb)',
      [JSON.stringify({workspaceId: wid, operationId: randomUUID(), action: 'plan.delete', id})],
      /FORBIDDEN/
    );
    await reject(
      'SELECT private.plan_book_mutate($1::jsonb)',
      [JSON.stringify({workspaceId: foreign, operationId: randomUUID(), action: 'plan.delete', id})],
      /NOT_FOUND/
    );
    pass('another school can neither read nor change the plans');

    const profile = (id = wid) => db.query('SELECT private.school_profile($1) r', [id]).then(r => r.rows[0].r);
    const setProfile = (cmd, id = wid) =>
      db.query('SELECT private.school_profile_set($1::jsonb) r', [
        JSON.stringify({workspaceId: id, operationId: randomUUID(), ...cmd}),
      ]);
    await as(a);
    assert.deepEqual(await profile(), {authority: 'ministry', directorate: '', version: 0});
    await setProfile({authority: 'sunni', directorate: 'دائرة التعليم الديني', baseVersion: 0});
    assert.deepEqual(await profile(), {authority: 'sunni', directorate: 'دائرة التعليم الديني', version: 1});
    await reject(
      'SELECT private.school_profile_set($1::jsonb)',
      [
        JSON.stringify({
          workspaceId: wid,
          operationId: randomUUID(),
          authority: 'shia',
          directorate: '',
          baseVersion: 0,
        }),
      ],
      /VERSION_CONFLICT/
    );
    await reject(
      'SELECT private.school_profile_set($1::jsonb)',
      [
        JSON.stringify({
          workspaceId: wid,
          operationId: randomUUID(),
          authority: 'other',
          directorate: '',
          baseVersion: 1,
        }),
      ],
      /INVALID_INPUT/
    );
    await as(b);
    await reject('SELECT private.school_profile($1)', [wid], /FORBIDDEN/);
    await reject(
      'SELECT private.school_profile_set($1::jsonb)',
      [
        JSON.stringify({
          workspaceId: wid,
          operationId: randomUUID(),
          authority: 'shia',
          directorate: '',
          baseVersion: 1,
        }),
      ],
      /FORBIDDEN/
    );
    await as(a);
    pass('the school authority is chosen once per school, versioned, and private to it');

    await su();
    await db.query(
      "UPDATE subscriptions SET current_period_end=now()-interval '1 minute',starts_at=now()-interval '31 days' WHERE workspace_id=$1",
      [wid]
    );
    await as(a);
    await db.query('SELECT private.subscription_lapse_mine()');
    await mutate({...plan, day: '2026-11-03'});
    assert.equal((await list()).length, 2);
    pass('the plan book works on FREE');

    await mutate({action: 'plan.delete', id});
    assert.equal((await list()).length, 1);
    await su();
    await db.query("UPDATE workspaces SET name='مساحة محذوفة',school_name='محذوفة',status='archived' WHERE id=$1", [
      wid,
    ]);
    assert.equal(
      Number((await db.query('SELECT count(*) n FROM lesson_plans WHERE workspace_id=$1', [wid])).rows[0].n),
      0
    );
    assert.equal(
      Number((await db.query('SELECT count(*) n FROM school_profiles WHERE workspace_id=$1', [wid])).rows[0].n),
      0
    );
    await as(a);
    await reject('SELECT * FROM lesson_plans', [], /permission denied/);
    await reject('SELECT * FROM school_profiles', [], /permission denied/);
    pass('plans are deleted on request and with the school; the app has no direct access');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} plan book PostgreSQL checks passed.`);
}

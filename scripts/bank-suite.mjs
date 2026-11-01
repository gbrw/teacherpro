import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Phase 4: the question bank keeps well-formed questions with subject, stage, unit and difficulty; filters work; another
// school sees nothing; writing needs the exam feature while reading stays open; erasing the school removes the bank,
// quizzes and attempts.
export async function bankSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS bank: ${n}`);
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
    await db.exec('SAVEPOINT bank_rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT bank_rejected');
      await db.exec('RELEASE SAVEPOINT bank_rejected');
    }
  };
  const a = randomUUID(),
    b = randomUUID();
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Bank Teacher',
    schoolName: 'School',
    workspaceName: 'School',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math', 'Science'],
    classes: [{name: 'الأول', sections: ['أ']}],
  });
  const mcq = {
    id: 'q1',
    type: 'mcq',
    text: 'ناتج 2+2؟',
    points: 2,
    choices: [
      {id: 'a', text: '3'},
      {id: 'b', text: '4'},
    ],
    answer: 'b',
  };
  const tf = {id: 'q2', type: 'tf', text: 'الماء يغلي عند 100', points: 1, answer: true};
  const one = (sql, params) => db.query(sql, params).then(r => r.rows[0].r);
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,1000,6,50)');
    await as(b);
    const foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await as(a);
    const wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    const ac = (await db.query('SELECT private.academic_snapshot($1) s', [wid])).rows[0].s;
    const math = ac.subjects.find(s => s.name === 'Math').id;
    const save = items =>
      one('SELECT private.bank_mutate($1::jsonb) r', [JSON.stringify({workspaceId: wid, action: 'bank.save', items})]);
    const list = q => one('SELECT private.bank_list($1,$2::jsonb) r', [wid, JSON.stringify(q)]);
    assert.equal(
      (
        await save([
          {question: mcq, subjectId: math, stage: 'الأول المتوسط', unit: 'الجمع', difficulty: 'easy'},
          {question: tf, subjectId: null, stage: 'الأول المتوسط', unit: 'الحرارة', difficulty: 'hard'},
        ])
      ).saved,
      2
    );
    await reject(
      'SELECT private.bank_mutate($1::jsonb)',
      [JSON.stringify({workspaceId: wid, action: 'bank.save', items: [{question: {...mcq, answer: 'z'}}]})],
      /INVALID_QUESTIONS/
    );
    await reject(
      'SELECT private.bank_mutate($1::jsonb)',
      [JSON.stringify({workspaceId: wid, action: 'bank.save', items: [{question: tf, difficulty: 'impossible'}]})],
      /INVALID_QUESTIONS/
    );
    pass('well-formed questions are kept with subject, stage, unit and difficulty; broken ones are refused');

    assert.equal((await list({})).items.length, 2);
    assert.equal((await list({subjectId: math})).items.length, 1);
    assert.equal((await list({difficulty: 'hard'})).items[0].question.id, 'q2');
    assert.equal((await list({unit: 'الجمع'})).items.length, 1);
    assert.equal((await list({search: 'يغلي'})).items.length, 1);
    assert.deepEqual((await list({})).units.sort(), ['الجمع', 'الحرارة'].sort());
    pass('filters by subject, difficulty, unit and words in the question');

    await as(b);
    await reject('SELECT private.bank_list($1,$2::jsonb)', [wid, '{}'], /FORBIDDEN/);
    const id = (
      await (async () => {
        await as(a);
        return list({});
      })()
    ).items[0].id;
    await as(b);
    await reject(
      'SELECT private.bank_mutate($1::jsonb)',
      [JSON.stringify({workspaceId: wid, action: 'bank.delete', id})],
      /FORBIDDEN/
    );
    await reject(
      'SELECT private.bank_mutate($1::jsonb)',
      [JSON.stringify({workspaceId: foreign, action: 'bank.delete', id})],
      /NOT_FOUND/
    );
    await as(a);
    await one('SELECT private.bank_mutate($1::jsonb) r', [
      JSON.stringify({workspaceId: wid, action: 'bank.delete', id}),
    ]);
    assert.equal((await list({})).items.length, 1);
    pass('another school can neither read nor delete; the owner deletes');

    await su();
    await db.query(
      "UPDATE subscriptions SET current_period_end=now()-interval '1 minute',starts_at=now()-interval '31 days' WHERE workspace_id=$1",
      [wid]
    );
    await as(a);
    await db.query('SELECT private.subscription_lapse_mine()');
    await reject(
      'SELECT private.bank_mutate($1::jsonb)',
      [JSON.stringify({workspaceId: wid, action: 'bank.save', items: [{question: mcq}]})],
      /FEATURE_NOT_IN_PLAN/
    );
    const free = await list({});
    assert.equal(free.enabled, false);
    assert.equal(free.items.length, 1);
    pass('on FREE the bank stays readable but cannot change');

    await su();
    await db.query("UPDATE workspaces SET name='مساحة محذوفة',school_name='محذوفة',status='archived' WHERE id=$1", [
      wid,
    ]);
    assert.equal(
      Number((await db.query('SELECT count(*) n FROM question_bank WHERE workspace_id=$1', [wid])).rows[0].n),
      0
    );
    pass('erasing a school removes its question bank');
    await as(a);
    await reject('SELECT * FROM question_bank', [], /permission denied/);
    pass('the app has no direct access to the bank');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} bank PostgreSQL checks passed.`);
}

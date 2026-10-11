import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Saved exams: members write through private.exam_save only, versions prevent lost updates, and the plan feature
// and an active subscription are required.
export async function examSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = name => {
    count++;
    console.log(`PASS exams: ${name}`);
  };
  const as = async id => {
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [id]);
  };
  const owner = () => db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
  const rejects = async (sql, args, re) => {
    await db.exec('SAVEPOINT exam_rejected');
    try {
      await assert.rejects(db.query(sql, args), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT exam_rejected');
      await db.exec('RELEASE SAVEPOINT exam_rejected');
    }
  };
  const save = cmd => db.query('SELECT private.exam_save($1::jsonb) r', [JSON.stringify(cmd)]).then(r => r.rows[0].r);
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Exam Teacher',
    schoolName: 'School',
    workspaceName: 'Exams',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A']}],
  });
  const a = randomUUID(),
    b = randomUUID();
  const doc = {header: {right: 'School'}, style: {}, questions: [{id: 'q1', text: 'Define'}]};
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(90,100,10,4)');
    await as(b);
    const foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await as(a);
    const wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    const created = await save({action: 'create', workspaceId: wid, title: 'Final exam', document: doc});
    assert.equal(created.version, 1);
    const updated = await save({
      action: 'update',
      workspaceId: wid,
      examId: created.id,
      version: 1,
      title: 'Final exam v2',
      document: {...doc, questions: []},
    });
    assert.equal(updated.version, 2);
    const row = (await db.query('SELECT title,document FROM exams WHERE id=$1', [created.id])).rows[0];
    assert.equal(row.title, 'Final exam v2');
    assert.deepEqual(row.document.questions, []);
    pass('a member creates and updates an exam; each save raises the version');
    const exam = 'SELECT private.exam_save($1::jsonb)';
    await rejects(
      exam,
      [JSON.stringify({action: 'update', workspaceId: wid, examId: created.id, version: 1, title: 'x', document: doc})],
      /VERSION_CONFLICT/
    );
    await rejects(
      exam,
      [JSON.stringify({action: 'create', workspaceId: foreign, title: 'x', document: doc})],
      /FORBIDDEN/
    );
    await rejects(
      exam,
      [JSON.stringify({action: 'create', workspaceId: wid, title: '', document: doc})],
      /INVALID_INPUT/
    );
    await rejects(
      exam,
      [JSON.stringify({action: 'create', workspaceId: wid, title: 'x', document: {x: 'y'.repeat(2200000)}})],
      /INVALID_INPUT/
    );
    await rejects(
      exam,
      [JSON.stringify({action: 'create', workspaceId: wid, title: 'x', document: doc, extra: 1})],
      /INVALID_INPUT/
    );
    await rejects(
      'INSERT INTO exams(workspace_id,title,document,created_by,updated_by) VALUES($1,$2,$3,$4,$4)',
      [wid, 'raw', '{}', a],
      /permission denied/
    );
    await rejects('UPDATE exams SET title=$1', ['raw'], /permission denied/);
    pass('stale versions, foreign workspaces, invalid or oversized content and raw writes are rejected');
    await as(b);
    assert.equal((await db.query('SELECT count(*)::int n FROM exams WHERE workspace_id=$1', [wid])).rows[0].n, 0);
    pass('other accounts cannot read the exams');
    await owner();
    await db.query(
      "UPDATE plan_features SET enabled=false WHERE feature_key='exam_designer' AND plan_id=(SELECT id FROM subscription_plans WHERE code='trial')"
    );
    await as(a);
    await rejects(
      exam,
      [JSON.stringify({action: 'create', workspaceId: wid, title: 'x', document: doc})],
      /FEATURE_NOT_ENABLED/
    );
    await owner();
    await db.query(
      "UPDATE plan_features SET enabled=true WHERE feature_key='exam_designer' AND plan_id=(SELECT id FROM subscription_plans WHERE code='trial')"
    );
    await db.query("UPDATE subscriptions SET status='expired' WHERE workspace_id=$1", [wid]);
    await as(a);
    await rejects(
      exam,
      [JSON.stringify({action: 'create', workspaceId: wid, title: 'x', document: doc})],
      /SUBSCRIPTION_READ_ONLY/
    );
    assert.equal((await db.query('SELECT count(*)::int n FROM exams WHERE workspace_id=$1', [wid])).rows[0].n, 1);
    pass('a plan without the feature or an expired subscription cannot save; saved exams stay readable');
    await owner();
    await db.query("UPDATE subscriptions SET status='trialing' WHERE workspace_id=$1", [wid]);
    await as(a);
    await save({action: 'delete', workspaceId: wid, examId: created.id, version: 2});
    assert.equal((await db.query('SELECT count(*)::int n FROM exams WHERE workspace_id=$1', [wid])).rows[0].n, 0);
    pass('an exam is deleted with its current version');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
  }
  console.log(`${count} exam PostgreSQL checks passed.`);
}

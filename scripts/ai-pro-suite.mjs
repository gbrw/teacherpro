import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Phase 5: reading class lists from photos has its own monthly allowance (20) that does not use the text allowance;
// question generation, lesson preparation and grade analysis share the monthly text allowance (100); none of it exists
// without PRO.
export async function aiProSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS ai pro: ${n}`);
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
    await db.exec('SAVEPOINT ai_rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT ai_rejected');
      await db.exec('RELEASE SAVEPOINT ai_rejected');
    }
  };
  const one = (sql, params) => db.query(sql, params).then(r => r.rows[0].n);
  const a = randomUUID();
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'AI Teacher',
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
    await as(a);
    const wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    // A new trial: no AI at all.
    assert.equal(await one('SELECT private.ai_vision_left($1) n', [wid]), 0);
    await reject('SELECT private.ai_vision_take($1)', [wid], /AI_NOT_IN_PLAN/);
    await reject("SELECT private.ai_take($1,'generate',NULL)", [wid], /AI_NOT_IN_PLAN/);
    pass('no photo reading or AI generation without PRO');

    await su();
    await db.query(
      "UPDATE subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE code='pro_1m'),status='active' WHERE workspace_id=$1",
      [wid]
    );
    await as(a);
    assert.equal(await one('SELECT private.ai_vision_left($1) n', [wid]), 20);
    for (let i = 19; i >= 0; i--) assert.equal(await one('SELECT private.ai_vision_take($1) n', [wid]), i);
    await reject('SELECT private.ai_vision_take($1)', [wid], /AI_LIMIT/);
    assert.equal(await one('SELECT private.ai_left($1) n', [wid]), 100);
    pass('twenty photo readings a month on PRO, apart from the text allowance');

    for (const kind of ['generate', 'lesson', 'analysis'])
      await db.query('SELECT private.ai_take($1,$2,NULL)', [wid, kind]);
    await db.query('SELECT private.ask_take($1)', [wid]);
    assert.equal(await one('SELECT private.ai_left($1) n', [wid]), 96);
    await reject("SELECT private.ai_take($1,'roster',NULL)", [wid], /INVALID_INPUT/);
    pass('question generation, lesson preparation, analysis and questions share the monthly text allowance');

    await su();
    const kinds = (await db.query('SELECT kind FROM ai_requests WHERE workspace_id=$1', [wid])).rows.map(r => r.kind);
    assert.ok(kinds.includes('roster') && kinds.includes('generate'));
    const columns = (
      await db.query("SELECT column_name FROM information_schema.columns WHERE table_name='ai_requests'")
    ).rows.map(r => r.column_name);
    assert.ok(!columns.some(c => /text|image|content|prompt/.test(c)));
    pass('only the kind and time of each request are kept, never the photo or the text');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} ai pro PostgreSQL checks passed.`);
}

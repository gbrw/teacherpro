import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// «ملفاتي»: files are listed per school, only members register or delete them, a school has a 200 MB allowance, the
// storage policy helper recognises members (also from a Supabase Storage JWT), and AI answers are limited per day.
export async function filesSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = name => {
    count++;
    console.log(`PASS files: ${name}`);
  };
  const as = async id => {
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [id]);
  };
  const rejects = async (sql, params, re) => {
    await db.exec('SAVEPOINT files_rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT files_rejected');
      await db.exec('RELEASE SAVEPOINT files_rejected');
    }
  };
  const a = randomUUID(),
    b = randomUUID();
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Files Teacher',
    schoolName: 'School',
    workspaceName: 'School',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A'], subjects: ['Math']}],
  });
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,100,10,4)');
    await as(b);
    const foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await as(a);
    const wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    const file = (extra = {}) => ({
      workspaceId: wid,
      path: `${wid}/${randomUUID()}`,
      name: 'واجب الرياضيات.pdf',
      mime: 'application/pdf',
      size: 1200,
      ...extra,
    });
    const reg = c => db.query('SELECT private.file_register($1::jsonb) r', [JSON.stringify(c)]).then(r => r.rows[0].r);
    const saved = await reg(file());
    const listed = (await db.query('SELECT id,name FROM teacher_files WHERE workspace_id=$1', [wid])).rows;
    assert.deepEqual(
      listed.map(r => r.id),
      [saved.id]
    );
    pass('a member registers a file and sees it listed');
    await rejects(
      'SELECT private.file_register($1::jsonb)',
      [JSON.stringify(file({workspaceId: foreign, path: `${foreign}/${randomUUID()}`}))],
      /FORBIDDEN/
    );
    await rejects(
      'SELECT private.file_register($1::jsonb)',
      [JSON.stringify(file({path: `${foreign}/${randomUUID()}`}))],
      /INVALID_INPUT/
    );
    await rejects(
      'SELECT private.file_register($1::jsonb)',
      [JSON.stringify(file({mime: 'application/x-msdownload'}))],
      /INVALID_INPUT/
    );
    await rejects(
      'SELECT private.file_register($1::jsonb)',
      [JSON.stringify(file({size: 20 * 1024 * 1024}))],
      /INVALID_INPUT/
    );
    for (let i = 0; i < 19; i++) await reg(file({size: 10 * 1024 * 1024}));
    await rejects(
      'SELECT private.file_register($1::jsonb)',
      [JSON.stringify(file({size: 10 * 1024 * 1024}))],
      /FILES_QUOTA/
    );
    pass('other schools, wrong folders, other file types, big files and a full allowance are refused');
    assert.equal((await db.query('SELECT private.file_member($1) m', [wid])).rows[0].m, true);
    assert.equal((await db.query('SELECT private.file_member($1) m', [foreign])).rows[0].m, false);
    assert.equal((await db.query('SELECT private.file_member($1) m', ['../etc'])).rows[0].m, false);
    // Supabase Storage passes the signed-in user as JWT claims instead of app.actor_id.
    await db.query("SELECT set_config('app.actor_id','',true)");
    await db.query("SELECT set_config('request.jwt.claims',$1,true)", [JSON.stringify({sub: a})]);
    assert.equal((await db.query('SELECT private.file_member($1) m', [wid])).rows[0].m, true);
    await db.query("SELECT set_config('request.jwt.claims',$1,true)", [JSON.stringify({sub: b})]);
    assert.equal((await db.query('SELECT private.file_member($1) m', [wid])).rows[0].m, false);
    // The storage helper is checked from outside the app role, as Supabase Storage does.
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.query("SELECT set_config('request.jwt.claims',$1,true)", [JSON.stringify({sub: a})]);
    assert.equal((await db.query('SELECT storage_rules.teacher_file($1) m', [wid])).rows[0].m, true);
    assert.equal((await db.query('SELECT storage_rules.teacher_file($1) m', [foreign])).rows[0].m, false);
    await db.query("SELECT set_config('request.jwt.claims','',true)");
    await as(a);
    pass('the storage helper allows only members of the folder school, also from storage JWT claims');
    await rejects('SELECT private.file_delete($1,$2)', [foreign, saved.id], /FORBIDDEN/);
    assert.equal(
      (await db.query('SELECT private.file_delete($1,$2) p', [wid, saved.id])).rows[0].p.startsWith(wid),
      true
    );
    await rejects('SELECT private.file_delete($1,$2)', [wid, saved.id], /NOT_FOUND/);
    pass('members delete their school files; the path is returned for the storage object');
    // A new 30-day trial has no AI; PRO and trials from before migration 0045 do.
    assert.equal((await db.query('SELECT private.ai_left($1) n', [wid])).rows[0].n, 0);
    await rejects("SELECT private.ai_take($1,'summary',NULL)", [wid], /AI_NOT_IN_PLAN/);
    await rejects('SELECT private.ask_take($1)', [wid], /AI_NOT_IN_PLAN/);
    pass('a new trial has no AI answers or assistant questions');
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.query('UPDATE subscriptions SET legacy_trial_ai=true WHERE workspace_id=$1', [wid]);
    await as(a);
    assert.equal((await db.query('SELECT private.ai_left($1) n', [wid])).rows[0].n, 20);
    for (let i = 19; i >= 0; i--)
      assert.equal((await db.query("SELECT private.ai_take($1,'summary',NULL) n", [wid])).rows[0].n, i);
    await rejects("SELECT private.ai_take($1,'summary',NULL)", [wid], /AI_LIMIT/);
    await rejects("SELECT private.ai_take($1,'summary',NULL)", [foreign], /FORBIDDEN/);
    await rejects("SELECT private.ai_take($1,'hack',NULL)", [wid], /INVALID_INPUT/);
    assert.equal((await db.query('SELECT private.ai_left($1) n', [wid])).rows[0].n, 0);
    pass('twenty AI answers per school per day');
    // Questions to «اسأل مسار» are counted apart: file answers used up above do not block them, and they stop at sixty.
    assert.equal((await db.query('SELECT private.ask_left($1) n', [wid])).rows[0].n, 60);
    for (let i = 59; i >= 0; i--) assert.equal((await db.query('SELECT private.ask_take($1) n', [wid])).rows[0].n, i);
    await rejects('SELECT private.ask_take($1)', [wid], /AI_LIMIT/);
    await rejects('SELECT private.ask_take($1)', [foreign], /FORBIDDEN/);
    assert.equal((await db.query('SELECT private.ai_left($1) n', [wid])).rows[0].n, 0);
    pass('sixty assistant questions per school per day, counted apart from the file answers');
    // PRO: file answers and questions share one monthly allowance (100), counted from this month's requests.
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.query(
      "UPDATE subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE code='pro_1m'),status='active',legacy_trial_ai=false WHERE workspace_id=$1",
      [wid]
    );
    await db.query('DELETE FROM ai_requests WHERE workspace_id=$1', [wid]);
    await as(a);
    assert.equal((await db.query('SELECT private.ai_left($1) n', [wid])).rows[0].n, 100);
    for (let i = 0; i < 60; i++) await db.query("SELECT private.ai_take($1,'summary',NULL)", [wid]);
    assert.equal((await db.query('SELECT private.ask_left($1) n', [wid])).rows[0].n, 40);
    for (let i = 39; i >= 0; i--) assert.equal((await db.query('SELECT private.ask_take($1) n', [wid])).rows[0].n, i);
    await rejects("SELECT private.ai_take($1,'summary',NULL)", [wid], /AI_LIMIT/);
    pass('PRO has one monthly allowance of 100 shared by file answers and questions');
    await db.exec('SAVEPOINT raw');
    await assert.rejects(db.query('DELETE FROM teacher_files WHERE workspace_id=$1', [wid]), /permission denied/);
    await db.exec('ROLLBACK TO SAVEPOINT raw');
    pass('the runtime cannot change the file list directly');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
  }
  console.log(`${count} files PostgreSQL checks passed.`);
}

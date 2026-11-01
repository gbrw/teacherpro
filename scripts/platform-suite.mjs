import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Phase 6: platform limits are read with plans.read and changed with plans.write, within bounds, with a reason in the
// audit log, and a retried operation applies once; the monthly AI usage report needs overview.read and estimates cost.
export async function platformSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS platform: ${n}`);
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
    await db.exec('SAVEPOINT platform_rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT platform_rejected');
      await db.exec('RELEASE SAVEPOINT platform_rejected');
    }
  };
  const one = (sql, params = []) => db.query(sql, params).then(r => r.rows[0].r);
  const operator = randomUUID(),
    support = randomUUID(),
    teacher = randomUUID();
  await db.exec('BEGIN');
  try {
    await su();
    for (const [id, name] of [
      [operator, 'Operator'],
      [support, 'Support'],
      [teacher, 'Teacher'],
    ])
      await db.query('INSERT INTO profiles(id,full_name) VALUES($1,$2)', [id, name]);
    for (const [id, role] of [
      [operator, 'operator'],
      [support, 'support'],
    ])
      await db.query(
        "INSERT INTO platform_admin_members(profile_id,role_id,status) SELECT $1,id,'active' FROM platform_admin_roles WHERE code=$2",
        [id, role]
      );
    const set = cmd => `SELECT private.platform_limit_set('${JSON.stringify(cmd).replaceAll("'", "''")}'::jsonb) r`;

    await as(operator);
    const limits = await one('SELECT private.platform_limits_list() r');
    assert.equal(limits.max_active_sections.value, 10);
    assert.equal(limits.ai_cost_text_iqd.value, 0);
    for (const who of [support, teacher]) {
      await as(who);
      await reject('SELECT private.platform_limits_list() r', [], /FORBIDDEN/);
      await reject(
        set({operationId: randomUUID(), key: 'max_active_sections', value: 9, reason: 'محاولة غير مسموحة'}),
        [],
        /FORBIDDEN/
      );
    }
    pass('only admins with plan permissions read or change the platform limits');

    await as(operator);
    await reject(
      set({operationId: randomUUID(), key: 'max_active_sections', value: 0, reason: 'قيمة غير صالحة'}),
      [],
      /INVALID_INPUT/
    );
    await reject(
      set({operationId: randomUUID(), key: 'ai_text_monthly', value: 2.5, reason: 'قيمة كسرية'}),
      [],
      /INVALID_INPUT/
    );
    await reject(
      set({operationId: randomUUID(), key: 'max_active_sections', value: 8, reason: 'ق'}),
      [],
      /INVALID_INPUT/
    );
    await reject(
      set({operationId: randomUUID(), key: 'unknown', value: 1, reason: 'مفتاح غير معروف'}),
      [],
      /NOT_FOUND/
    );
    const op = randomUUID();
    await one(set({operationId: op, key: 'max_active_sections', value: 8, reason: 'زيادة الحد للمدارس الكبيرة'}));
    await one(set({operationId: op, key: 'max_active_sections', value: 8, reason: 'زيادة الحد للمدارس الكبيرة'}));
    await one(set({operationId: randomUUID(), key: 'ai_cost_text_iqd', value: 30, reason: 'كلفة تقديرية بعد التجربة'}));
    await su();
    const logs = (
      await db.query("SELECT metadata FROM platform_audit_logs WHERE action='limit.update' ORDER BY created_at")
    ).rows;
    assert.equal(logs.length, 2);
    assert.deepEqual(logs[0].metadata, {key: 'max_active_sections', before: 10, after: 8});
    assert.equal(
      Number((await db.query("SELECT value FROM platform_limits WHERE key='max_active_sections'")).rows[0].value),
      8
    );
    pass('changes stay within bounds, need a reason, are audited with before and after, and a retry applies once');

    // The usage report: per kind and per school, with the estimated cost.
    await db.query('SELECT private.configure_trial(30,1000,6,50)');
    await as(randomUUID());
    const wid = (
      await db.query('SELECT private.onboard($1::jsonb) id', [
        JSON.stringify({
          operationId: randomUUID(),
          fullName: 'Teacher',
          schoolName: 'مدرسة النور',
          workspaceName: 'مدرسة النور',
          yearName: '2026–2027',
          startsOn: '2026-09-01',
          endsOn: '2027-06-30',
          passingScore: 50,
          subjects: ['Math'],
          classes: [{name: 'First', sections: ['A']}],
        }),
      ])
    ).rows[0].id;
    await su();
    const month = (await db.query("SELECT to_char(now() AT TIME ZONE 'Asia/Baghdad','YYYY-MM') m")).rows[0].m;
    if (wid) {
      await db.query(
        "INSERT INTO ai_requests(workspace_id,actor_id,kind) VALUES($1,$2,'summary'),($1,$2,'generate'),($1,$2,'roster')",
        [wid, operator]
      );
      await as(operator);
      const report = await one('SELECT private.ai_usage_report($1) r', [month]);
      assert.equal(report.kinds.roster, 1);
      const school = report.schools.find(s => s.workspaceId === wid);
      assert.equal(school.text, 2);
      assert.equal(school.vision, 1);
      assert.equal(school.cost, 60);
    }
    await as(operator);
    await reject('SELECT private.ai_usage_report($1) r', ['2026-13'], /INVALID_INPUT/);
    await as(teacher);
    await reject('SELECT private.ai_usage_report($1) r', [month], /FORBIDDEN/);
    pass(
      'the monthly AI usage report counts text and photo requests per school with the estimated cost, for admins only'
    );
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} platform PostgreSQL checks passed.`);
}

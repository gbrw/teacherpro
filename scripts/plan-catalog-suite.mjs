import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// 0056: the platform owner edits each plan (FREE, trial, GRADES, EXAMS, PRO) from the admin panel. Reading needs
// plans.read, saving plans.write; a save updates the monthly and yearly rows together, takes effect at once for schools
// on the plan, is audited with before/after, applies once when retried, and refuses stale versions and bad values.
export async function planCatalogSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS plan catalog: ${n}`);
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
    await db.exec('SAVEPOINT catalog_rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT catalog_rejected');
      await db.exec('RELEASE SAVEPOINT catalog_rejected');
    }
  };
  const one = (sql, params = []) => db.query(sql, params).then(r => r.rows[0].r);
  const catalog = () => one('SELECT private.plan_catalog() r');
  const save = cmd => one('SELECT private.plan_tier_save($1::jsonb) r', [JSON.stringify(cmd)]);
  const saveSql = 'SELECT private.plan_tier_save($1::jsonb) r';
  const operator = randomUUID(),
    auditor = randomUUID(),
    support = randomUUID(),
    teacher = randomUUID();
  await db.exec('BEGIN');
  try {
    await su();
    for (const [id, name] of [
      [operator, 'Operator'],
      [auditor, 'Auditor'],
      [support, 'Support'],
      [teacher, 'Teacher'],
    ])
      await db.query('INSERT INTO profiles(id,full_name) VALUES($1,$2)', [id, name]);
    for (const [id, role] of [
      [operator, 'operator'],
      [auditor, 'auditor'],
      [support, 'support'],
    ])
      await db.query(
        "INSERT INTO platform_admin_members(profile_id,role_id,status) SELECT $1,id,'active' FROM platform_admin_roles WHERE code=$2",
        [id, role]
      );
    await db.query('SELECT private.configure_trial(30,1000,20,50)');

    // Reading: every plan as one card.
    await as(auditor);
    const tiers = await catalog();
    assert.deepEqual(
      tiers.map(t => t.tier),
      ['free', 'trial', 'grades', 'exams', 'pro']
    );
    const exams = tiers.find(t => t.tier === 'exams');
    assert.equal(exams.name, 'الامتحانات');
    assert.equal(exams.maxSections, 20);
    assert.equal(exams.features.grades, true);
    assert.equal(exams.periods['1'].price, 7000);
    assert.equal(exams.periods['12'].price, 60000);
    assert.equal(tiers.find(t => t.tier === 'free').maxSections, 10);
    assert.equal(tiers.find(t => t.tier === 'pro').highlight, true);
    for (const who of [support, teacher]) {
      await as(who);
      await reject('SELECT private.plan_catalog() r', [], /FORBIDDEN/);
    }
    pass('admins with plans.read see FREE, the trial, GRADES, EXAMS and PRO as one card each');

    const cmd = (t, extra = {}) => ({
      operationId: randomUUID(),
      tier: t.tier,
      baseVersion: t.version,
      name: t.name,
      tagline: t.tagline,
      highlight: t.highlight,
      maxSections: t.maxSections,
      features: t.features,
      limits: t.limits,
      periods: t.periods,
      reason: 'تعديل تجريبي للباقة',
      ...extra,
    });
    // Only plans.write saves.
    for (const who of [auditor, support, teacher]) {
      await as(who);
      await reject(saveSql, [JSON.stringify(cmd(exams))], /FORBIDDEN/);
    }
    pass('only admins with plans.write can save a plan');

    // A school on EXAMS (monthly) sees a change at once.
    await as(randomUUID());
    const wid = (
      await db.query('SELECT private.onboard($1::jsonb) id', [
        JSON.stringify({
          operationId: randomUUID(),
          fullName: 'Teacher',
          schoolName: 'School',
          workspaceName: 'School',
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
    await db.query(
      "UPDATE subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE code='exams_1m'),status='active' WHERE workspace_id=$1",
      [wid]
    );
    assert.equal(await one("SELECT private.plan_feature($1,'advanced_analytics') r", [wid]), true);

    await as(operator);
    const op = randomUUID();
    const change = cmd(exams, {
      operationId: op,
      name: 'الامتحانات والدرجات',
      tagline: 'وصف جديد',
      maxSections: 25,
      features: {...exams.features, advanced_analytics: false},
      limits: {...exams.limits, max_students: 2000},
      periods: {1: {price: 8000, published: true}, 12: {price: 70000, published: false}},
    });
    const saved = await save(change);
    assert.equal(saved.name, 'الامتحانات والدرجات');
    assert.equal(saved.maxSections, 25);
    assert.equal(saved.periods['1'].price, 8000);
    assert.equal(saved.periods['12'].published, false);
    assert.ok(saved.version > exams.version);
    // A retry of the same operation applies once.
    await save(change);
    await su();
    const rows = (
      await db.query(
        "SELECT code,name,price_iqd,published,max_sections,tagline FROM subscription_plans WHERE code IN('exams_1m','exams_12m') ORDER BY code"
      )
    ).rows;
    assert.deepEqual(
      rows.map(r => [r.code, r.name, r.price_iqd, r.published, r.max_sections, r.tagline]),
      [
        ['exams_12m', 'الامتحانات والدرجات · سنوي', 70000, false, 25, 'وصف جديد'],
        ['exams_1m', 'الامتحانات والدرجات · شهري', 8000, true, 25, 'وصف جديد'],
      ]
    );
    const feats = (
      await db.query(
        "SELECT p.code,f.feature_key k,f.enabled e,f.limit_value v FROM plan_features f JOIN subscription_plans p ON p.id=f.plan_id WHERE p.code IN('exams_1m','exams_12m') AND f.feature_key IN('advanced_analytics','max_students')"
      )
    ).rows;
    for (const r of feats) {
      if (r.k === 'advanced_analytics') assert.equal(r.e, false);
      else assert.equal(r.v, 2000);
    }
    assert.equal(feats.length, 4);
    assert.equal(await one("SELECT private.plan_feature($1,'advanced_analytics') r", [wid]), false);
    assert.equal(await one('SELECT private.section_limit_of($1) r', [wid]), 25);
    const logs = (
      await db.query("SELECT reason,metadata FROM platform_audit_logs WHERE action='plan.tier' AND operation_id=$1", [
        op,
      ])
    ).rows;
    assert.equal(logs.length, 1);
    assert.equal(logs[0].metadata.tier, 'exams');
    assert.equal(logs[0].metadata.before.maxSections, 20);
    assert.equal(logs[0].metadata.after.maxSections, 25);
    pass(
      'a save updates monthly and yearly together, reaches schools on the plan at once, is audited, and applies once'
    );

    // A stale editor is refused.
    await as(operator);
    await reject(saveSql, [JSON.stringify(cmd(exams))], /VERSION_CONFLICT/);
    pass('a save from an out-of-date screen is refused');

    // Bad values are refused.
    const fresh = (await catalog()).find(t => t.tier === 'exams');
    const free = (await catalog()).find(t => t.tier === 'free');
    for (const bad of [
      cmd(fresh, {reason: 'قصير'.slice(0, 2)}),
      cmd(fresh, {maxSections: 0}),
      cmd(fresh, {periods: {1: {price: 0, published: true}, 12: {price: 1, published: true}}}),
      cmd(fresh, {periods: {1: {price: 8000, published: true}}}),
      cmd(fresh, {features: {...fresh.features, unknown: true}}),
      cmd(fresh, {limits: {...fresh.limits, max_classes: 0}}),
      cmd(fresh, {name: 'الامتحانات · شهري'}),
      cmd(fresh, {tier: 'gold'}),
      cmd(free, {periods: {1: {price: 5000, published: true}}}),
    ])
      await reject(saveSql, [JSON.stringify(bad)], /INVALID_INPUT/);
    pass('bad values (no reason, zero sections or price, missing period, unknown feature, prices on FREE) are refused');

    // FREE: its section limit and features apply to schools on it.
    await su();
    await db.query(
      "UPDATE subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE code='free'),status='active',current_period_end='2999-01-01' WHERE workspace_id=$1",
      [wid]
    );
    await as(operator);
    await save(cmd(free, {maxSections: 12, features: {...free.features, grades: true}}));
    await su();
    assert.equal(await one('SELECT private.section_limit_of($1) r', [wid]), 12);
    assert.equal(await one("SELECT private.plan_feature($1,'grades') r", [wid]), true);
    pass('FREE is edited the same way, and its schools get the new section limit and features');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} plan catalog PostgreSQL checks passed.`);
}

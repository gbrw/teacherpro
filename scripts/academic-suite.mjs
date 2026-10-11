import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function academicSuite(db) {
  const original = (await db.query('SELECT session_user AS name')).rows[0].name;
  let count = 0;
  const pass = name => {
    count++;
    console.log(`PASS academic: ${name}`);
  };
  async function failure(sql, params, pattern) {
    await db.exec('SAVEPOINT rejected');
    try {
      await assert.rejects(db.query(sql, params), pattern);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT rejected');
      await db.exec('RELEASE SAVEPOINT rejected');
    }
  }
  const a = randomUUID(),
    b = randomUUID();
  let wid;
  const snapshot = async (id = wid) =>
    (await db.query('SELECT private.academic_snapshot($1) AS state', [id])).rows[0].state;
  const command = async (action, extra = {}) => ({
    operationId: randomUUID(),
    workspaceId: wid,
    workspaceVersion: (await snapshot()).workspace.version,
    action,
    ...extra,
  });
  const mutate = async cmd =>
    (await db.query('SELECT private.academic_mutate($1::jsonb) AS result', [JSON.stringify(cmd)])).rows[0].result;
  const reject = async (cmd, pattern) =>
    failure('SELECT private.academic_mutate($1::jsonb)', [JSON.stringify(cmd)], pattern);
  const target = row => ({targetId: row.id, baseVersion: row.version});
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Academic Teacher',
    schoolName: 'Academic School',
    workspaceName: 'Academic Workspace',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A', 'B']}],
  });
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial($1,$2,$3,$4)', [90, 100, 2, 3]);
    await db.exec('GRANT UPDATE ON workspace_members,subscriptions,classes TO teacherpro_bootstrap');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    wid = (await db.query('SELECT private.onboard($1::jsonb) AS id', [JSON.stringify(input())])).rows[0].id;
    await db.query("SELECT set_config('app.actor_id',$1,true)", [b]);
    const other = (await db.query('SELECT private.onboard($1::jsonb) AS id', [JSON.stringify(input())])).rows[0].id;
    const otherState = await snapshot(other);
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    let state = await snapshot();
    const year = state.years[0].id,
      cls = state.classes[0].id;
    assert.equal(await snapshot(other), null);
    assert.equal(state.workspace.role, 'owner');
    assert.equal(state.workspace.limits.maxClasses, 2);
    pass('snapshot is scoped and includes entitlement limits');
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM pg_class WHERE relname IN('class_subjects','academic_operation_receipts') AND relrowsecurity AND relforcerowsecurity"
        )
      ).rows[0].n,
      2
    );
    pass('new tables FORCE RLS');
    await reject({...(await command('year.close', target(otherState.years[0]))), workspaceId: other}, /FORBIDDEN/);
    await reject(await command('year.close', target(otherState.years[0])), /NOT_FOUND/);
    pass('cross-workspace mutations denied');
    await failure("UPDATE classes SET name='Raw' WHERE id=$1", [cls], /permission denied/);
    await failure('SET ROLE teacherpro_academic', [], /permission denied/);
    pass('raw writes and helper role assumption denied');
    const create = await command('subject.create', {name: 'Arabic'});
    const created = await mutate(create);
    assert.equal((await snapshot()).subjects.length, 2);
    assert.equal(created.version, 1);
    assert.deepEqual(await mutate(create), created);
    assert.equal((await snapshot()).subjects.length, 2);
    pass('same operation replay is idempotent');
    await reject({...create, name: 'Changed'}, /OPERATION_CONFLICT/);
    await reject({...create, operationId: randomUUID()}, /VERSION_CONFLICT/);
    pass('changed receipts and stale workspace versions denied');
    state = await snapshot();
    const math = state.subjects.find(s => s.name === 'Math');
    await reject(
      await command('subject.update', {...target(math), baseVersion: 999, name: 'Renamed'}),
      /VERSION_CONFLICT/
    );
    pass('stale entity version denied');
    await mutate(await command('class.subjects', {...target(state.classes[0]), subjectIds: [math.id]}));
    await reject(
      await command('subject.archive', target((await snapshot()).subjects.find(s => s.id === math.id))),
      /SUBJECT_IN_USE/
    );
    await reject(
      await command('class.subjects', {
        ...target((await snapshot()).classes[0]),
        subjectIds: [otherState.subjects[0].id],
      }),
      /INVALID_SUBJECT/
    );
    pass('assignments preserve subject scope and block in-use archive');
    const second = await mutate(await command('class.create', {yearId: year, name: 'Second'}));
    await reject(await command('class.create', {yearId: year, name: 'Third'}), /ENTITLEMENT_LIMIT/);
    pass('active class quota enforced');
    state = await snapshot();
    const before = state.classes.find(c => c.id === second.targetId).sortOrder;
    await mutate(
      await command('class.move', {...target(state.classes.find(c => c.id === second.targetId)), direction: 'up'})
    );
    state = await snapshot();
    assert.notEqual(state.classes.find(c => c.id === second.targetId).sortOrder, before);
    assert.equal(state.classes.find(c => c.id === cls).version, 3);
    pass('reorder versions both affected rows');
    const section = await mutate(await command('section.create', {classId: cls, name: 'C'}));
    state = await snapshot();
    await mutate(
      await command('section.update', {...target(state.sections.find(s => s.id === section.targetId)), name: 'D'})
    );
    state = await snapshot();
    await mutate(
      await command('section.move', {...target(state.sections.find(s => s.id === section.targetId)), direction: 'up'})
    );
    assert.equal((await snapshot()).sections.find(s => s.id === section.targetId).sortOrder, 1);
    pass('section create, edit and reorder');
    state = await snapshot();
    await mutate(await command('class.archive', target(state.classes.find(c => c.id === second.targetId))));
    const third = await mutate(await command('class.create', {yearId: year, name: 'Third'}));
    await reject(
      await command('class.restore', target((await snapshot()).classes.find(c => c.id === second.targetId))),
      /ENTITLEMENT_LIMIT/
    );
    pass('archive preserves history; restore respects quota');
    state = await snapshot();
    await mutate(await command('class.archive', target(state.classes.find(c => c.id === third.targetId))));
    await mutate(
      await command('class.restore', target((await snapshot()).classes.find(c => c.id === second.targetId)))
    );
    pass('restore works when quota is available');
    state = await snapshot();
    await mutate(await command('class.archive', target(state.classes.find(c => c.id === cls))));
    await mutate(await command('subject.archive', target((await snapshot()).subjects.find(s => s.id === math.id))));
    await reject(
      await command('class.restore', target((await snapshot()).classes.find(c => c.id === cls))),
      /INVALID_SUBJECT/
    );
    await mutate(await command('subject.restore', target((await snapshot()).subjects.find(s => s.id === math.id))));
    await mutate(await command('class.restore', target((await snapshot()).classes.find(c => c.id === cls))));
    pass('restoring a class cannot reactivate archived subject assignments');
    state = await snapshot();
    await mutate(await command('year.close', target(state.years.find(y => y.id === year))));
    state = await snapshot();
    await reject(
      await command('class.update', {...target(state.classes.find(c => c.id === cls)), name: 'Closed edit'}),
      /YEAR_CLOSED/
    );
    await reject(await command('section.create', {classId: cls, name: 'Closed'}), /YEAR_CLOSED/);
    await reject(
      await command('class.subjects', {...target(state.classes.find(c => c.id === cls)), subjectIds: []}),
      /YEAR_CLOSED/
    );
    pass('closed year prevents class, section and assignment writes');
    await reject(
      await command('year.reopen', {...target(state.years.find(y => y.id === year)), reason: 'x'}),
      /INVALID_INPUT/
    );
    await reject(
      await command('year.archive', {...target(state.years.find(y => y.id === year)), reason: 'Historical archive'}),
      /ARCHIVE_CURRENT_YEAR/
    );
    pass('reopening requires reason; current year cannot be archived');
    const historical = await snapshot();
    const newYear = await mutate(
      await command('year.create', {name: '2027–2028', startsOn: '2027-09-01', endsOn: '2028-06-30'})
    );
    state = await snapshot();
    await mutate(await command('year.current', target(state.years.find(y => y.id === newYear.targetId))));
    state = await snapshot();
    assert.equal(state.years.filter(y => y.isCurrent).length, 1);
    assert.deepEqual(state.classes, historical.classes);
    assert.deepEqual(state.sections, historical.sections);
    pass('switching current year preserves historical class and section data');
    await mutate(
      await command('year.reopen', {...target(state.years.find(y => y.id === year)), reason: 'Correct academic setup'})
    );
    state = await snapshot();
    await mutate(
      await command('class.update', {...target(state.classes.find(c => c.id === cls)), name: 'First updated'})
    );
    pass('reopen restores edits without deleting history');
    state = await snapshot();
    await mutate(await command('year.close', target(state.years.find(y => y.id === year))));
    state = await snapshot();
    await mutate(
      await command('year.archive', {...target(state.years.find(y => y.id === year)), reason: 'Historical archive'})
    );
    await mutate(await command('year.create', {name: '2028–2029', startsOn: '2028-09-01', endsOn: '2029-06-30'}));
    await reject(
      await command('year.create', {name: '2029–2030', startsOn: '2029-09-01', endsOn: '2030-06-30'}),
      /ENTITLEMENT_LIMIT/
    );
    pass('archived years retain their quota and records');
    const receipts = (await db.query('SELECT count(*)::int n FROM academic_operation_receipts')).rows[0].n;
    assert.equal(receipts, 23);
    const owner = async () => {
      await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
      await db.exec('RESET ROLE');
      await db.exec('SET LOCAL ROLE teacherpro_bootstrap');
    };
    const app = async () => {
      await db.exec('RESET ROLE');
      await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
      await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    };
    await owner();
    assert.equal(
      (await db.query("SELECT count(*)::int n FROM audit_logs WHERE action LIKE 'academic.%'")).rows[0].n,
      receipts
    );
    pass('each committed operation has one audit record and receipt');
    await failure("UPDATE classes SET name='Guard escape' WHERE id=$1", [cls], /YEAR_CLOSED/);
    pass('row trigger blocks closed-year writes by other runtime helpers');
    await db.query("UPDATE workspace_members SET role='teacher' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app();
    assert.equal((await snapshot()).workspace.role, 'teacher');
    await reject(await command('subject.create', {name: 'Forbidden teacher'}), /FORBIDDEN/);
    pass('teacher can read but cannot configure');
    await owner();
    await db.query("UPDATE workspace_members SET role='owner' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await db.query(
      "UPDATE subscriptions SET starts_at=now()-interval '2 days',current_period_end=now()-interval '1 day' WHERE workspace_id=$1",
      [wid]
    );
    await app();
    assert.equal((await snapshot()).workspace.subscriptionStatus, 'expired');
    await reject(await command('subject.create', {name: 'Expired write'}), /SUBSCRIPTION_READ_ONLY/);
    assert.deepEqual(await mutate(create), created);
    pass('expired subscription is read-only; committed retries remain safe');
    await owner();
    await db.query("UPDATE workspace_members SET status='revoked' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app();
    assert.equal(await snapshot(), null);
    await reject(create, /FORBIDDEN/);
    assert.equal((await db.query('SELECT * FROM academic_operation_receipts')).rows.length, 0);
    pass('revoked members lose snapshots, receipts and retry access');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} academic PostgreSQL checks passed.`);
}

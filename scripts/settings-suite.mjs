import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function settingsSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = s => {
    count++;
    console.log(`PASS settings: ${s}`);
  };
  const owner = () => db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`),
    app = async id => {
      await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
      await db.query("SELECT set_config('app.actor_id',$1,true)", [id]);
    };
  const reject = async (sql, args, re) => {
    await db.exec('SAVEPOINT rejected');
    try {
      await assert.rejects(db.query(sql, args), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT rejected');
      await db.exec('RELEASE SAVEPOINT rejected');
    }
  };
  const snap = async wid => (await db.query('SELECT private.settings_snapshot($1) state', [wid])).rows[0].state;
  const mutate = cmd => db.query('SELECT private.settings_mutate($1::jsonb) result', [JSON.stringify(cmd)]);
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Settings teacher',
    schoolName: 'Test school',
    workspaceName: 'Settings workspace',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A']}],
  });
  const a = randomUUID(),
    b = randomUUID();
  await db.exec('BEGIN');
  try {
    await app(a);
    const wa = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await app(b);
    const wb = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    assert.equal(await snap(wa), null);
    await app(a);
    const before = await snap(wa);
    // New schools have no second round.
    assert.equal(before.workspace.secondRoundMaxSubjects, 0);
    const cmd = {
      action: 'workspace.update',
      workspaceId: wa,
      workspaceVersion: before.workspace.version,
      operationId: randomUUID(),
      name: 'Changed workspace',
      schoolName: 'Changed school',
      passingScore: 60.25,
      secondRoundMaxSubjects: 2,
    };
    await reject('SELECT private.settings_mutate($1::jsonb)', [JSON.stringify({...cmd, workspaceId: wb})], /FORBIDDEN/);
    await reject('UPDATE workspaces SET name=$1 WHERE id=$2', ['Raw edit', wa], /permission denied/);
    await reject('UPDATE profiles SET full_name=$1 WHERE id=$2', ['Raw edit', a], /permission denied/);
    pass('cross-tenant settings reads/writes and raw runtime updates denied');
    const academic = (await db.query('SELECT private.academic_snapshot($1) state', [wa])).rows[0].state;
    const cl = academic.classes[0],
      sid = academic.subjects[0].id;
    await db.query('SELECT private.academic_mutate($1::jsonb)', [
      JSON.stringify({
        action: 'class.subjects',
        workspaceId: wa,
        workspaceVersion: before.workspace.version,
        operationId: randomUUID(),
        targetId: cl.id,
        baseVersion: cl.version,
        subjectIds: [sid],
      }),
    ]);
    let s = await snap(wa);
    const bookCommand = {
      action: 'book.create',
      workspaceId: wa,
      workspaceVersion: s.workspace.version,
      operationId: randomUUID(),
      yearId: cl.yearId,
      classId: cl.id,
      subjectId: sid,
    };
    await db.query('SELECT private.grade_mutate($1::jsonb)', [JSON.stringify(bookCommand)]);
    s = await snap(wa);
    cmd.workspaceVersion = s.workspace.version;
    const policies = (await db.query('SELECT policy FROM grade_books WHERE workspace_id=$1', [wa])).rows;
    await mutate(cmd);
    let changed = await snap(wa);
    assert.equal(changed.workspace.passingScore, 60.25);
    assert.equal(changed.workspace.secondRoundMaxSubjects, 2);
    assert.equal(
      (await db.query('SELECT private.academic_snapshot($1) s', [wa])).rows[0].s.workspace.secondRoundMaxSubjects,
      2
    );
    // The principal's name is saved with the school (it signs the reports); omitting it keeps the saved one.
    assert.equal(changed.workspace.principalName, '');
    await mutate({
      ...cmd,
      operationId: randomUUID(),
      workspaceVersion: changed.workspace.version,
      principalName: ' أ. علي حسين ',
    });
    changed = await snap(wa);
    assert.equal(changed.workspace.principalName, 'أ. علي حسين');
    await mutate({...cmd, operationId: randomUUID(), workspaceVersion: changed.workspace.version});
    changed = await snap(wa);
    assert.equal(changed.workspace.principalName, 'أ. علي حسين');
    // Exemption is off by default, switched on in settings and visible to the grade calculations.
    assert.equal(changed.workspace.exemptionEnabled, false);
    await mutate({
      ...cmd,
      operationId: randomUUID(),
      workspaceVersion: changed.workspace.version,
      exemptionEnabled: true,
    });
    changed = await snap(wa);
    assert.equal(changed.workspace.exemptionEnabled, true);
    assert.equal(
      (await db.query('SELECT private.academic_snapshot($1) s', [wa])).rows[0].s.workspace.exemptionEnabled,
      true
    );
    await reject(
      'SELECT private.settings_mutate($1::jsonb)',
      [
        JSON.stringify({
          ...cmd,
          operationId: randomUUID(),
          workspaceVersion: changed.workspace.version,
          exemptionEnabled: 'yes',
        }),
      ],
      /INVALID_INPUT/
    );
    await reject(
      'SELECT private.settings_mutate($1::jsonb)',
      [
        JSON.stringify({
          ...cmd,
          operationId: randomUUID(),
          workspaceVersion: changed.workspace.version,
          principalName: 'x'.repeat(101),
        }),
      ],
      /INVALID_INPUT/
    );
    assert.equal(changed.workspace.name, cmd.name);
    // The first save, two principal-name saves and the exemption save each advance the version once.
    assert.equal(changed.workspace.version, s.workspace.version + 4);
    assert.deepEqual((await db.query('SELECT policy FROM grade_books WHERE workspace_id=$1', [wa])).rows, policies);
    pass('workspace defaults change without altering existing grade policies');
    await mutate(cmd);
    assert.deepEqual(await snap(wa), changed);
    await reject(
      'SELECT private.settings_mutate($1::jsonb)',
      [JSON.stringify({...cmd, name: 'Different retry'})],
      /OPERATION_CONFLICT/
    );
    await reject(
      'SELECT private.settings_mutate($1::jsonb)',
      [JSON.stringify({...cmd, operationId: randomUUID()})],
      /VERSION_CONFLICT/
    );
    pass('exact retries do not duplicate writes and conflicting or stale requests fail');
    const profile = {
      action: 'profile.update',
      workspaceId: wa,
      workspaceVersion: changed.workspace.version,
      profileVersion: changed.profile.version,
      operationId: randomUUID(),
      fullName: 'Changed teacher',
    };
    await mutate(profile);
    changed = await snap(wa);
    assert.equal(changed.profile.fullName, profile.fullName);
    assert.equal(changed.profile.version, profile.profileVersion + 1);
    pass('trusted actor changes own name with profile version protection');
    await reject(
      'SELECT private.settings_mutate($1::jsonb)',
      [
        JSON.stringify({
          ...cmd,
          workspaceVersion: changed.workspace.version,
          operationId: randomUUID(),
          passingScore: 100.01,
        }),
      ],
      /INVALID_INPUT/
    );
    for (const secondRoundMaxSubjects of [21, 1.5, -1, '2'])
      await reject(
        'SELECT private.settings_mutate($1::jsonb)',
        [
          JSON.stringify({
            ...cmd,
            workspaceVersion: changed.workspace.version,
            operationId: randomUUID(),
            secondRoundMaxSubjects,
          }),
        ],
        /INVALID_INPUT/
      );
    await reject(
      'SELECT private.settings_mutate($1::jsonb)',
      [
        JSON.stringify({
          ...profile,
          workspaceVersion: changed.workspace.version,
          profileVersion: changed.profile.version,
          operationId: randomUUID(),
          role: 'owner',
        }),
      ],
      /INVALID_INPUT/
    );
    pass('SQL rejects invalid defaults and injected privilege fields');
    await owner();
    await db.query("UPDATE workspace_members SET role='teacher' WHERE workspace_id=$1 AND profile_id=$2", [wa, a]);
    await app(a);
    await reject(
      'SELECT private.settings_mutate($1::jsonb)',
      [JSON.stringify({...cmd, workspaceVersion: changed.workspace.version, operationId: randomUUID()})],
      /FORBIDDEN/
    );
    await mutate({
      ...profile,
      workspaceVersion: changed.workspace.version,
      profileVersion: changed.profile.version,
      operationId: randomUUID(),
      fullName: 'Teacher own name',
    });
    pass('teachers update their own profile but cannot configure workspaces');
    await owner();
    await db.query("UPDATE workspace_members SET role='owner' WHERE workspace_id=$1 AND profile_id=$2", [wa, a]);
    await db.query("UPDATE subscriptions SET status='canceled' WHERE workspace_id=$1", [wa]);
    await app(a);
    s = await snap(wa);
    assert.equal(s.workspace.editable, false);
    await reject(
      'SELECT private.settings_mutate($1::jsonb)',
      [JSON.stringify({...cmd, workspaceVersion: s.workspace.version, operationId: randomUUID()})],
      /SUBSCRIPTION_READ_ONLY/
    );
    await mutate({
      ...profile,
      workspaceVersion: s.workspace.version,
      profileVersion: s.profile.version,
      operationId: randomUUID(),
      fullName: 'Personal name after expiry',
    });
    pass('read-only subscription keeps personal settings available but blocks workspace changes');
    await owner();
    await db.query("UPDATE workspace_members SET status='revoked' WHERE workspace_id=$1 AND profile_id=$2", [wa, a]);
    await app(a);
    assert.equal(await snap(wa), null);
    await reject('SELECT private.settings_mutate($1::jsonb)', [JSON.stringify(cmd)], /FORBIDDEN/);
    pass('revoked members lose reads and previously committed retries');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} settings PostgreSQL checks passed.`);
}

import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function reportSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n,
    a = randomUUID(),
    b = randomUUID();
  let count = 0;
  const pass = name => {
    count++;
    console.log(`PASS reports: ${name}`);
  };
  const snapshot = async id =>
    (
      await db.query(
        "SELECT jsonb_build_object('grades',private.grade_snapshot($1),'attendance',private.attendance_snapshot($1)) state",
        [id]
      )
    ).rows[0].state;
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Report Teacher',
    schoolName: 'School',
    workspaceName: 'Reports',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A']}],
  });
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
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(90,100,5,4)');
    await db.exec('GRANT UPDATE ON subscriptions,workspace_members TO teacherpro_bootstrap');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    assert.deepEqual(await snapshot(randomUUID()), {grades: null, attendance: null});
    pass('missing trusted actor yields no snapshot');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [b]);
    const foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    const wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    assert.deepEqual(await snapshot(foreign), {grades: null, attendance: null});
    pass('foreign workspace reveals no grade or attendance data');
    const s = await snapshot(wid);
    assert.deepEqual(s.grades.roster, s.attendance.roster);
    assert.equal(s.grades.roster.academic.workspace.id, wid);
    pass('single-statement grade and attendance snapshots agree on roster and workspace');
    const ac = s.grades.roster.academic,
      placement = {yearId: ac.years[0].id, classId: ac.classes[0].id, sectionId: ac.sections[0].id};
    const command = async (action, extra) => ({
      action,
      operationId: randomUUID(),
      workspaceId: wid,
      workspaceVersion: (await snapshot(wid)).grades.roster.academic.workspace.version,
      ...extra,
    });
    await db.query('SELECT private.student_mutate($1::jsonb)', [
      JSON.stringify(
        await command('student.create', {...placement, code: 'R-1', name: 'Report Student', phone: '', notes: ''})
      ),
    ]);
    await db.query('SELECT private.attendance_mutate($1::jsonb)', [
      JSON.stringify(
        await command('session.create', {...placement, subjectId: null, date: '2026-10-09', defaultPresent: true})
      ),
    ]);
    const populated = await snapshot(wid);
    assert.equal(populated.attendance.records[0].status, 'present');
    assert.equal(populated.grades.roster.students.length, 1);
    assert.deepEqual(populated.grades.roster, populated.attendance.roster);
    pass('saved student and attendance data appear consistently');
    const before = JSON.stringify(populated);
    await snapshot(wid);
    assert.equal(JSON.stringify(await snapshot(wid)), before);
    pass('report reads do not mutate source versions or records');
    await owner();
    await db.query("UPDATE workspace_members SET role='teacher' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app();
    assert.ok((await snapshot(wid)).grades);
    pass('active teacher reads own scoped reports');
    await owner();
    await db.query("UPDATE subscriptions SET status='expired' WHERE workspace_id=$1", [wid]);
    await app();
    assert.ok((await snapshot(wid)).attendance);
    pass('expired subscription retains history for reading');
    await owner();
    await db.query("UPDATE workspace_members SET status='revoked' WHERE workspace_id=$1 AND profile_id=$2", [wid, a]);
    await app();
    assert.deepEqual(await snapshot(wid), {grades: null, attendance: null});
    pass('revoked membership denies both report sources');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} report PostgreSQL checks passed.`);
}

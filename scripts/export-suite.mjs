import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function exportSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = s => {
    count++;
    console.log(`PASS export: ${s}`);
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
  await db.exec('BEGIN');
  try {
    await db.exec("UPDATE plan_features SET enabled=true WHERE feature_key='backup_export'");
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    const a = randomUUID(),
      b = randomUUID();
    const make = () => ({
      operationId: randomUUID(),
      fullName: 'Export teacher',
      schoolName: 'Test school',
      workspaceName: 'Export workspace',
      yearName: '2026–2027',
      startsOn: '2026-09-01',
      endsOn: '2027-06-30',
      passingScore: 50,
      subjects: ['Math'],
      classes: [{name: 'First', sections: ['A']}],
    });
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    const wa = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(make())])).rows[0].id;
    await db.query("SELECT set_config('app.actor_id',$1,true)", [b]);
    const wb = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(make())])).rows[0].id;
    await reject('SELECT private.workspace_export($1,1)', [wa], /FORBIDDEN/);
    pass('another workspace owner cannot export by guessing its ID');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    const doc = (await db.query('SELECT private.workspace_export($1,1) value', [wa])).rows[0].value;
    assert.equal(doc.workspaceId, wa);
    assert.equal(Object.keys(doc.data).length, 14);
    assert.equal(doc.recordCounts.academic_years, 1);
    assert.equal(doc.data.academic_years[0].workspace_id, wa);
    assert.equal(
      doc.data.academic_years.some(r => r.workspace_id === wb),
      false
    );
    assert.equal(doc.data.profiles, undefined);
    pass('complete academic table manifest excludes credentials and other tenants');
    await reject('SELECT private.workspace_export($1,999)', [wa], /VERSION_CONFLICT/);
    pass('stale workspace versions are rejected');
    await db.query("SELECT set_config('app.actor_id','',true)");
    await reject('SELECT private.workspace_export($1,1)', [wa], /UNAUTHENTICATED/);
    pass('missing trusted identity rejected');
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec(
      "UPDATE workspace_members SET role='admin' WHERE workspace_id='" + wa + "' AND profile_id='" + a + "'"
    );
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    await reject('SELECT private.workspace_export($1,1)', [wa], /FORBIDDEN/);
    pass('workspace administrator is not an owner');
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.query("UPDATE workspace_members SET role='owner' WHERE workspace_id=$1 AND profile_id=$2", [wa, a]);
    await db.exec("UPDATE plan_features SET enabled=false WHERE feature_key='backup_export'");
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    await reject('SELECT private.workspace_export($1,1)', [wa], /FEATURE_NOT_ENABLED/);
    pass('direct SQL cannot bypass the plan feature');
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec(
      "UPDATE plan_features SET enabled=true WHERE feature_key='backup_export';UPDATE operational_flags SET enabled=false WHERE key='allow_report_export'"
    );
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    await reject('SELECT private.workspace_export($1,1)', [wa], /FEATURE_DISABLED/);
    pass('operational export pause also blocks direct SQL');
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec("UPDATE operational_flags SET enabled=true WHERE key='allow_report_export'");
    await db.query("UPDATE subscriptions SET status='canceled' WHERE workspace_id=$1", [wa]);
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [a]);
    await reject('SELECT private.workspace_export($1,1)', [wa], /SUBSCRIPTION_READ_ONLY/);
    pass('inactive subscription cannot export');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} export PostgreSQL checks passed.`);
}

import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function membersSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n,
    owner = randomUUID(),
    teacher = randomUUID(),
    admin = randomUUID(),
    outsider = randomUUID();
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS members: ${n}`);
  };
  const as = async id => {
    await db.exec('RESET ROLE');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [id]);
  };
  const mutate = async c =>
    (await db.query('SELECT private.members_mutate($1::jsonb) r', [JSON.stringify(c)])).rows[0].r;
  const snap = async wid => (await db.query('SELECT private.members_snapshot($1) s', [wid])).rows[0].s;
  const reject = async (c, re) => {
    await db.exec('SAVEPOINT rejected');
    try {
      await assert.rejects(mutate(c), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT rejected');
      await db.exec('RELEASE SAVEPOINT rejected');
    }
  };
  const onboard = {
    operationId: randomUUID(),
    fullName: 'Owner',
    schoolName: 'School',
    workspaceName: 'Members WS',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A']}],
  };
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,100,5,4)');
    await as(owner);
    const wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(onboard)])).rows[0].id;
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM pg_class WHERE relname='workspace_invitations' AND relrowsecurity AND relforcerowsecurity"
        )
      ).rows[0].n,
      1
    );
    await db.exec('SAVEPOINT direct');
    await assert.rejects(db.query('SELECT * FROM workspace_invitations'), /permission denied/);
    await db.exec('ROLLBACK TO SAVEPOINT direct');
    pass('invitations are RLS-forced and unreadable to the runtime role');
    const invite = await mutate({action: 'invite.create', workspaceId: wid, role: 'teacher'});
    assert.match(invite.token, /^[a-f0-9]{64}$/);
    await db.exec('RESET ROLE');
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    assert.equal(
      (await db.query('SELECT count(*)::int n FROM workspace_invitations WHERE token_hash=$1', [invite.token])).rows[0]
        .n,
      0
    );
    pass('only the token hash is stored');
    await as(teacher);
    assert.equal(await snap(wid), null);
    await reject({action: 'invite.accept', token: invite.token}, /NAME_REQUIRED/);
    assert.equal(
      (await mutate({action: 'invite.accept', token: invite.token, fullName: 'New Teacher'})).workspaceId,
      wid
    );
    assert.equal((await mutate({action: 'invite.accept', token: invite.token})).workspaceId, wid);
    let s = await snap(wid);
    assert.equal(s.role, 'teacher');
    assert.equal(s.invitations.length, 0);
    assert.ok((await db.query('SELECT private.grade_snapshot($1) s', [wid])).rows[0].s);
    pass('accepting creates the profile and membership once; teachers see members but not invitations');
    await reject({action: 'invite.create', workspaceId: wid, role: 'teacher'}, /FORBIDDEN/);
    await as(outsider);
    await reject({action: 'invite.accept', token: invite.token, fullName: 'Outsider'}, /INVITATION_INVALID/);
    pass('used links and teacher-created invitations are refused');
    await as(owner);
    const adminInvite = await mutate({action: 'invite.create', workspaceId: wid, role: 'admin'});
    await as(admin);
    await mutate({action: 'invite.accept', token: adminInvite.token, fullName: 'Co Admin'});
    await reject({action: 'invite.create', workspaceId: wid, role: 'admin'}, /FORBIDDEN/);
    const extra = await mutate({action: 'invite.create', workspaceId: wid, role: 'teacher'});
    s = await snap(wid);
    assert.equal(s.invitations.length, 1);
    await reject({action: 'member.remove', workspaceId: wid, profileId: owner}, /FORBIDDEN/);
    await reject({action: 'member.role', workspaceId: wid, profileId: teacher, role: 'admin'}, /FORBIDDEN/);
    await mutate({action: 'invite.revoke', workspaceId: wid, invitationId: extra.invitationId});
    await as(outsider);
    await reject({action: 'invite.accept', token: extra.token, fullName: 'Late'}, /INVITATION_INVALID/);
    pass('admins invite teachers only, cannot touch the owner or change roles; revoked links stop working');
    await as(admin);
    await mutate({action: 'member.remove', workspaceId: wid, profileId: teacher});
    await as(teacher);
    assert.equal(await snap(wid), null);
    assert.equal((await db.query('SELECT private.grade_snapshot($1) s', [wid])).rows[0].s, null);
    pass('removing a member revokes access immediately');
    await as(owner);
    await mutate({action: 'member.role', workspaceId: wid, profileId: admin, role: 'teacher'});
    s = await snap(wid);
    assert.equal(s.members.find(m => m.profileId === admin).role, 'teacher');
    await reject({action: 'member.remove', workspaceId: wid, profileId: owner}, /FORBIDDEN/);
    await reject({action: 'invite.create', workspaceId: wid, role: 'owner'}, /INVALID_INPUT/);
    await reject({action: 'invite.create', workspaceId: wid, role: 'teacher', extra: 1}, /INVALID_INPUT/);
    pass('the owner changes roles; owner role cannot be invited or removed; inputs are strict');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} members PostgreSQL checks passed.`);
}

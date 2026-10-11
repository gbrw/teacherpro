import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Onboarding by school stage: each class's subjects are linked at creation, unknown subjects are rejected,
// and a secondary school with several branches may hold more than 20 subjects.
export async function stageSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = name => {
    count++;
    console.log(`PASS stages: ${name}`);
  };
  const as = async id => {
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [id]);
  };
  const subjects = Array.from({length: 25}, (_, i) => `مادة ${i + 1}`);
  const input = classes => ({
    operationId: randomUUID(),
    fullName: 'Stage Teacher',
    schoolName: 'ثانوية النور',
    workspaceName: 'Stages',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects,
    classes,
  });
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(90,500,30,4)');
    await as(randomUUID());
    await db.exec('SAVEPOINT unknown');
    await assert.rejects(
      db.query('SELECT private.onboard($1::jsonb)', [
        JSON.stringify(input([{name: 'الرابع العلمي', sections: ['أ'], subjects: ['غير موجودة']}])),
      ]),
      /INVALID_INPUT/
    );
    await db.exec('ROLLBACK TO SAVEPOINT unknown');
    pass('a class subject must be one of the workspace subjects');
    const wid = (
      await db.query('SELECT private.onboard($1::jsonb) id', [
        JSON.stringify(
          input([
            {name: 'الأول المتوسط', sections: ['أ', 'ب'], subjects: subjects.slice(0, 11)},
            {name: 'الرابع العلمي', sections: ['أ'], subjects: subjects.slice(5, 13)},
            {name: 'الرابع الإسلامي', sections: ['أ'], subjects: subjects.slice(15, 24)},
            {name: 'صف التقوية', sections: ['أ']},
          ])
        ),
      ])
    ).rows[0].id;
    const academic = (await db.query('SELECT private.academic_snapshot($1) s', [wid])).rows[0].s;
    assert.equal(academic.subjects.length, 25);
    const linked = Object.fromEntries(academic.classes.map(c => [c.name, c.subjectIds.length]));
    assert.deepEqual(linked, {'الأول المتوسط': 11, 'الرابع العلمي': 8, 'الرابع الإسلامي': 9, 'صف التقوية': 0});
    assert.deepEqual(
      academic.classes.map(c => c.name),
      ['الأول المتوسط', 'الرابع العلمي', 'الرابع الإسلامي', 'صف التقوية']
    );
    pass('classes keep their order and get their own subjects; 25 workspace subjects are accepted');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
  }
  console.log(`${count} stage PostgreSQL checks passed.`);
}

import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Phase 2: «إجازة» is a mark of its own; each school sets its working days, periods and holidays; the weekly timetable
// maps day × period to one of the school's sections; another school can neither read nor change any of it; erasing a
// school removes its calendar; everything works on FREE.
export async function calendarSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS calendar: ${n}`);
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
    await db.exec('SAVEPOINT cal_rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT cal_rejected');
      await db.exec('RELEASE SAVEPOINT cal_rejected');
    }
  };
  const a = randomUUID(),
    b = randomUUID();
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Calendar Teacher',
    schoolName: 'School',
    workspaceName: 'School',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'First', sections: ['A', 'B']}],
  });
  let wid, foreign;
  const snap = async (id = wid) => (await db.query('SELECT private.calendar_snapshot($1) s', [id])).rows[0].s;
  const mutate = (cmd, id = wid) =>
    db
      .query('SELECT private.calendar_mutate($1::jsonb) r', [
        JSON.stringify({workspaceId: id, operationId: randomUUID(), ...cmd}),
      ])
      .then(r => r.rows[0].r);
  const bad = (cmd, re, id = wid) =>
    reject(
      'SELECT private.calendar_mutate($1::jsonb)',
      [JSON.stringify({workspaceId: id, operationId: randomUUID(), ...cmd})],
      re
    );
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,1000,6,50)');
    await as(b);
    foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await as(a);
    wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    const ac = (await db.query('SELECT private.academic_snapshot($1) s', [wid])).rows[0].s;
    const foreignAc = (await db.query('SELECT private.academic_snapshot($1) s', [foreign])).rows[0].s;
    assert.equal(foreignAc, null);

    // Defaults: Sunday to Thursday, seven periods, nothing else.
    let s = await snap();
    assert.deepEqual(s.weekdays, [0, 1, 2, 3, 4]);
    assert.equal(s.periods, 7);
    assert.deepEqual(s.slots, []);
    assert.equal(await snap(foreign), null);
    pass('a school starts with Sunday to Thursday and seven periods; another school sees nothing');

    await mutate({action: 'days.save', weekdays: [6, 0, 1, 2, 3, 4], periods: 6, baseVersion: 0});
    s = await snap();
    assert.deepEqual(s.weekdays, [0, 1, 2, 3, 4, 6]);
    assert.equal(s.periods, 6);
    await bad({action: 'days.save', weekdays: [0], periods: 6, baseVersion: 0}, /VERSION_CONFLICT/);
    await bad({action: 'days.save', weekdays: [], periods: 6, baseVersion: 1}, /INVALID_INPUT/);
    await bad({action: 'days.save', weekdays: [7], periods: 6, baseVersion: 1}, /INVALID_INPUT/);
    await bad({action: 'days.save', weekdays: [0], periods: 13, baseVersion: 1}, /INVALID_INPUT/);
    await bad({action: 'days.save', weekdays: [0], periods: 5, baseVersion: 1, extra: 1}, /INVALID_INPUT/);
    pass('working days and periods are saved with version checks; bad days, periods and fields are refused');

    const h = await mutate({
      action: 'holiday.create',
      name: 'عطلة نصف السنة',
      startsOn: '2027-01-25',
      endsOn: '2027-02-05',
    });
    assert.equal((await snap()).holidays.length, 1);
    await bad({action: 'holiday.create', name: 'خطأ', startsOn: '2027-02-05', endsOn: '2027-01-25'}, /INVALID_INPUT/);
    await bad({action: 'holiday.create', name: '', startsOn: '2027-02-05', endsOn: '2027-02-05'}, /INVALID_INPUT/);
    await bad({action: 'holiday.delete', id: h.id}, /FORBIDDEN/, foreign);
    await mutate({action: 'holiday.delete', id: h.id});
    assert.equal((await snap()).holidays.length, 0);
    pass('holidays are added and removed; reversed dates and empty names are refused');

    const [secA, secB] = ac.sections;
    await mutate({
      action: 'slot.save',
      weekday: 0,
      period: 1,
      sectionId: secA.id,
      subjectId: ac.subjects[0].id,
      startsAt: '08:00',
      endsAt: '08:45',
      note: 'القاعة 3',
    });
    await mutate({
      action: 'slot.save',
      weekday: 0,
      period: 1,
      sectionId: secB.id,
      subjectId: null,
      startsAt: '',
      endsAt: '',
    });
    s = await snap();
    assert.equal(s.slots.length, 1);
    assert.equal(s.slots[0].sectionId, secB.id);
    assert.equal(s.slots[0].version, 2);
    await bad(
      {action: 'slot.save', weekday: 0, period: 2, sectionId: secA.id, startsAt: '09:00', endsAt: '08:00'},
      /INVALID_INPUT/
    );
    await bad({action: 'slot.save', weekday: 9, period: 2, sectionId: secA.id}, /INVALID_INPUT/);
    await bad({action: 'slot.save', weekday: 1, period: 1, sectionId: randomUUID()}, /INVALID_PLACEMENT/);
    await as(b);
    await bad({action: 'slot.save', weekday: 1, period: 1, sectionId: secA.id}, /INVALID_PLACEMENT/, foreign);
    await bad({action: 'slot.delete', weekday: 0, period: 1}, /FORBIDDEN/);
    await as(a);
    await mutate({action: 'slot.delete', weekday: 0, period: 1});
    await bad({action: 'slot.delete', weekday: 0, period: 1}, /NOT_FOUND/);
    await mutate({action: 'slot.save', weekday: 2, period: 3, sectionId: secA.id});
    pass("one class per day and period; another school's section or school is refused");

    // «إجازة» is recorded like any other mark.
    const placement = {yearId: ac.years[0].id, classId: ac.classes[0].id, sectionId: secA.id};
    const ver = async () =>
      (await db.query('SELECT private.academic_snapshot($1) s', [wid])).rows[0].s.workspace.version;
    await db.query('SELECT private.student_mutate($1::jsonb)', [
      JSON.stringify({
        operationId: randomUUID(),
        workspaceId: wid,
        workspaceVersion: await ver(),
        action: 'student.create',
        ...placement,
        code: 'ST-1',
        name: 'Test One',
        phone: '',
        notes: '',
      }),
    ]);
    const day = (
      await db.query('SELECT private.attendance_mutate($1::jsonb) r', [
        JSON.stringify({
          operationId: randomUUID(),
          workspaceId: wid,
          workspaceVersion: await ver(),
          action: 'session.create',
          ...placement,
          subjectId: null,
          date: '2026-10-11',
          defaultPresent: false,
        }),
      ])
    ).rows[0].r;
    const att = (await db.query('SELECT private.attendance_snapshot($1) s', [wid])).rows[0].s;
    const rec = att.records.find(r => r.sessionId === day.sessionId);
    await db.query('SELECT private.attendance_mutate($1::jsonb)', [
      JSON.stringify({
        operationId: randomUUID(),
        workspaceId: wid,
        workspaceVersion: await ver(),
        action: 'attendance.save',
        sessionId: day.sessionId,
        records: [{enrollmentId: rec.enrollmentId, baseVersion: rec.version, status: 'leave', notes: ''}],
      }),
    ]);
    const after = (await db.query('SELECT private.attendance_snapshot($1) s', [wid])).rows[0].s;
    assert.equal(after.records.find(r => r.sessionId === day.sessionId).status, 'leave');
    pass('«إجازة» is saved as a mark of its own');

    // Everything works on FREE.
    await su();
    await db.query(
      "UPDATE subscriptions SET current_period_end=now()-interval '1 minute',starts_at=now()-interval '31 days' WHERE workspace_id=$1",
      [wid]
    );
    await as(a);
    await db.query('SELECT private.subscription_lapse_mine()');
    await mutate({action: 'slot.save', weekday: 3, period: 1, sectionId: secB.id});
    await mutate({action: 'holiday.create', name: 'عطلة', startsOn: '2027-03-21', endsOn: '2027-03-21'});
    pass('the calendar and timetable work on FREE');

    // Erasing the school removes its calendar.
    await su();
    await db.query("UPDATE workspaces SET name='مساحة محذوفة',school_name='محذوفة',status='archived' WHERE id=$1", [
      wid,
    ]);
    for (const t of ['timetable_slots', 'school_holidays', 'school_calendars'])
      assert.equal(
        Number((await db.query(`SELECT count(*) n FROM ${t} WHERE workspace_id=$1`, [wid])).rows[0].n),
        0,
        t
      );
    pass('erasing a school removes its calendar, holidays and timetable');

    await as(a);
    for (const t of ['timetable_slots', 'school_holidays', 'school_calendars'])
      await reject(`SELECT * FROM ${t}`, [], /permission denied/);
    pass('the app has no direct access to the calendar tables');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} calendar PostgreSQL checks passed.`);
}

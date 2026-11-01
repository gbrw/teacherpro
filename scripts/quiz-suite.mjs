import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Phase 4: online quizzes. Only a plan with exams can write a quiz; a student with no account opens the link, types a
// name, answers and submits once; answers are never sent before submission; objective questions are marked at once and
// essays by the teacher; the typed name is matched to the roster when unambiguous; another school sees nothing.
export async function quizSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = n => {
    count++;
    console.log(`PASS quiz: ${n}`);
  };
  const su = async () => {
    await db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  };
  const as = async id => {
    await db.exec('RESET ROLE');
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [id ?? '']);
  };
  const reject = async (sql, params, re) => {
    await db.exec('SAVEPOINT quiz_rejected');
    try {
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT quiz_rejected');
      await db.exec('RELEASE SAVEPOINT quiz_rejected');
    }
  };
  const a = randomUUID(),
    b = randomUUID();
  const input = () => ({
    operationId: randomUUID(),
    fullName: 'Quiz Teacher',
    schoolName: 'مدرسة الاختبار',
    workspaceName: 'School',
    yearName: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    passingScore: 50,
    subjects: ['Math'],
    classes: [{name: 'الأول', sections: ['أ']}],
  });
  let wid;
  const academic = async () => (await db.query('SELECT private.academic_snapshot($1) s', [wid])).rows[0].s;
  const command = async (action, extra = {}) => ({
    operationId: randomUUID(),
    workspaceId: wid,
    workspaceVersion: (await academic()).workspace.version,
    action,
    ...extra,
  });
  const mutate = (cmd, id = wid) =>
    db
      .query('SELECT private.quiz_mutate($1::jsonb) r', [
        JSON.stringify({workspaceId: id, operationId: randomUUID(), ...cmd}),
      ])
      .then(r => r.rows[0].r);
  const bad = (cmd, re, id = wid) =>
    reject(
      'SELECT private.quiz_mutate($1::jsonb)',
      [JSON.stringify({workspaceId: id, operationId: randomUUID(), ...cmd})],
      re
    );
  const one = (sql, params) => db.query(sql, params).then(r => r.rows[0].r);
  const questions = [
    {
      id: 'q1',
      type: 'mcq',
      text: 'ناتج 2+2؟',
      points: 2,
      choices: [
        {id: 'a', text: '3'},
        {id: 'b', text: '4'},
      ],
      answer: 'b',
    },
    {id: 'q2', type: 'tf', text: 'الأرض كروية', points: 1, answer: true},
    {id: 'q3', type: 'short', text: 'عاصمة العراق؟', points: 2, answer: ['بغداد']},
    {id: 'q4', type: 'essay', text: 'اشرح دورة الماء', points: 5},
  ];
  await db.exec('BEGIN');
  try {
    await db.query('SELECT private.configure_trial(30,1000,6,50)');
    await as(b);
    const foreign = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    await as(a);
    wid = (await db.query('SELECT private.onboard($1::jsonb) id', [JSON.stringify(input())])).rows[0].id;
    const ac = await academic();
    const sectionId = ac.sections[0].id;
    const placement = {yearId: ac.years[0].id, classId: ac.classes[0].id, sectionId};
    for (const [i, name] of ['علي حسن', 'زينب أحمد'].entries())
      await one('SELECT private.student_mutate($1::jsonb) r', [
        JSON.stringify(
          await command('student.create', {...placement, code: `ST-${i + 1}`, name, phone: '', notes: ''})
        ),
      ]);
    const base = {
      action: 'quiz.save',
      sectionId,
      title: 'اختبار قصير',
      instructions: '',
      questions,
      attemptsAllowed: 1,
      shuffle: true,
      showScore: true,
    };
    await bad(
      {...base, questions: [{id: 'x', type: 'mcq', text: 'بلا اختيارات', points: 1, choices: [], answer: 'a'}]},
      /INVALID_QUESTIONS/
    );
    await bad({...base, questions: [{...questions[0], answer: 'zzz'}]}, /INVALID_QUESTIONS/);
    await bad({...base, questions: [questions[0], questions[0]]}, /INVALID_QUESTIONS/);
    await bad({...base, sectionId: randomUUID()}, /INVALID_PLACEMENT/);
    const {id: qid} = await mutate(base);
    let snap = (await db.query('SELECT private.quiz_snapshot($1) s', [wid])).rows[0].s;
    const quiz = snap.quizzes[0];
    assert.equal(quiz.status, 'draft');
    assert.equal((await db.query('SELECT private.quiz_snapshot($1) s', [foreign])).rows[0].s, null);
    pass("a teacher saves a well-formed quiz for one of the school's sections; malformed questions are refused");

    // A draft is not public.
    await as(null);
    assert.equal(await one('SELECT private.quiz_public($1) r', [quiz.token]), null);
    await reject('SELECT private.quiz_start($1,$2)', [quiz.token, 'علي حسن'], /NOT_FOUND/);
    await as(a);
    await mutate({action: 'quiz.status', id: qid, baseVersion: quiz.version, status: 'open'});
    await as(null);
    const pub = await one('SELECT private.quiz_public($1) r', [quiz.token]);
    assert.equal(pub.open, true);
    assert.equal(pub.total, 10);
    assert.equal(pub.school, 'مدرسة الاختبار');
    assert.equal(JSON.stringify(pub).includes('answer'), false);
    pass('a draft cannot be opened by its link; an open quiz shows its title and size without answers');

    // A student with no account.
    const start = await one('SELECT private.quiz_start($1,$2) r', [quiz.token, '  علي   حسن ']);
    assert.ok(/^[0-9a-f]{48}$/.test(start.secret));
    assert.equal(start.questions.length, 4);
    assert.ok(start.questions.every(q => !('answer' in q)));
    await reject('SELECT private.quiz_save($1,$2,$3::jsonb)', [start.attemptId, 'f'.repeat(48), '{}'], /NOT_FOUND/);
    await one('SELECT private.quiz_save($1,$2,$3::jsonb) r', [
      start.attemptId,
      start.secret,
      JSON.stringify({q1: 'b'}),
    ]);
    const resumed = await one('SELECT private.quiz_resume($1,$2) r', [start.attemptId, start.secret]);
    assert.deepEqual(resumed.answers, {q1: 'b'});
    const result = await one('SELECT private.quiz_submit($1,$2,$3::jsonb) r', [
      start.attemptId,
      start.secret,
      JSON.stringify({q1: 'b', q2: false, q3: ' بغداد ', q4: 'تتبخر المياه ثم تتكثف'}),
    ]);
    assert.equal(result.status, 'submitted');
    assert.equal(result.score, null);
    const again = await one('SELECT private.quiz_submit($1,$2,$3::jsonb) r', [
      start.attemptId,
      start.secret,
      JSON.stringify({q2: true}),
    ]);
    assert.deepEqual(again, result);
    await reject(
      'SELECT private.quiz_save($1,$2,$3::jsonb)',
      [start.attemptId, start.secret, '{}'],
      /ALREADY_SUBMITTED/
    );
    await reject('SELECT private.quiz_start($1,$2)', [quiz.token, 'علي حسن'], /NO_ATTEMPTS_LEFT/);
    pass('a student needs only a name; answers stay hidden; the attempt resumes with its secret and is submitted once');

    // The teacher sees the attempt matched to the roster and marks the essay.
    await as(a);
    let res = await one('SELECT private.quiz_results($1,$2) r', [wid, qid]);
    const at = res.attempts[0];
    assert.equal(at.student, 'علي حسن');
    assert.deepEqual(at.marks, {q1: 2, q2: 0, q3: 2, q4: null});
    await reject(
      'SELECT private.quiz_mutate($1::jsonb)',
      [
        JSON.stringify({
          workspaceId: wid,
          operationId: randomUUID(),
          action: 'attempt.mark',
          attemptId: at.id,
          baseVersion: at.version,
          marks: {q4: 6},
        }),
      ],
      /INVALID_INPUT/
    );
    await mutate({action: 'attempt.mark', attemptId: at.id, baseVersion: at.version, marks: {q4: 4}});
    res = await one('SELECT private.quiz_results($1,$2) r', [wid, qid]);
    assert.equal(Number(res.attempts[0].score), 8);
    assert.equal(res.attempts[0].status, 'graded');
    await as(b);
    await reject('SELECT private.quiz_results($1,$2)', [wid, qid], /FORBIDDEN/);
    await bad({action: 'quiz.delete', id: qid}, /FORBIDDEN/);
    pass(
      'objective answers are marked at submission, the typed name is matched to the roster, essays are marked by the teacher; another school is refused'
    );

    // An unmatched name is kept as typed; questions cannot change once answered.
    await as(null);
    const stranger = await one('SELECT private.quiz_start($1,$2) r', [quiz.token, 'اسم غير موجود']);
    await one('SELECT private.quiz_submit($1,$2,$3::jsonb) r', [
      stranger.attemptId,
      stranger.secret,
      JSON.stringify({q1: 'a'}),
    ]);
    await as(a);
    res = await one('SELECT private.quiz_results($1,$2) r', [wid, qid]);
    const other = res.attempts.find(x => x.name === 'اسم غير موجود');
    assert.equal(other.student, null);
    snap = (await db.query('SELECT private.quiz_snapshot($1) s', [wid])).rows[0].s;
    await bad(
      {...base, id: qid, baseVersion: snap.quizzes[0].version, questions: questions.slice(0, 2)},
      /QUIZ_ANSWERED/
    );
    pass('a name not on the roster is kept as typed for the teacher; answered questions cannot be changed');

    // A time limit ends saving; closing ends starting.
    await su();
    await db.query('UPDATE quizzes SET time_limit_minutes=1,attempts_allowed=5 WHERE id=$1', [qid]);
    await as(null);
    const timed = await one('SELECT private.quiz_start($1,$2) r', [quiz.token, 'زينب أحمد']);
    await su();
    await db.query("UPDATE quiz_attempts SET deadline=now()-interval '5 minutes' WHERE id=$1", [timed.attemptId]);
    await as(null);
    await reject(
      'SELECT private.quiz_save($1,$2,$3::jsonb)',
      [timed.attemptId, timed.secret, JSON.stringify({q1: 'b'})],
      /TIME_UP/
    );
    const late = await one('SELECT private.quiz_submit($1,$2,$3::jsonb) r', [
      timed.attemptId,
      timed.secret,
      JSON.stringify({q1: 'b'}),
    ]);
    assert.equal(late.status, 'submitted');
    await as(a);
    res = await one('SELECT private.quiz_results($1,$2) r', [wid, qid]);
    assert.deepEqual(res.attempts.find(x => x.id === timed.attemptId).answers, {});
    snap = (await db.query('SELECT private.quiz_snapshot($1) s', [wid])).rows[0].s;
    await mutate({action: 'quiz.status', id: qid, baseVersion: snap.quizzes[0].version, status: 'closed'});
    await as(null);
    await reject('SELECT private.quiz_start($1,$2)', [quiz.token, 'طالب جديد'], /QUIZ_CLOSED/);
    pass('after the time limit nothing more is saved and late answers are not taken; a closed quiz cannot be started');

    // Without the exam feature (FREE) a teacher cannot write quizzes but can still mark what was sent.
    await su();
    await db.query(
      "UPDATE subscriptions SET current_period_end=now()-interval '1 minute',starts_at=now()-interval '31 days' WHERE workspace_id=$1",
      [wid]
    );
    await as(a);
    await db.query('SELECT private.subscription_lapse_mine()');
    await bad(base, /FEATURE_NOT_IN_PLAN/);
    res = await one('SELECT private.quiz_results($1,$2) r', [wid, qid]);
    assert.equal(res.attempts.length, 3);
    pass('on FREE quizzes cannot be written, but results stay readable');

    await reject('SELECT * FROM quiz_attempts', [], /permission denied/);
    await reject('SELECT * FROM quizzes', [], /permission denied/);
    pass('the app has no direct access to quizzes or attempts');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`${count} quiz PostgreSQL checks passed.`);
}

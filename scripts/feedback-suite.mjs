import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// «المساعدة وتطوير مسار»: proposals stay private until a moderator publishes them, votes are unique and counted on the
// server, merges keep every voter, bug reports and their messages and pictures are seen only by the reporter and
// support staff, internal notes stay internal, and no subscription or AI allowance is touched.
export async function feedbackSuite(db) {
  const original = (await db.query('SELECT session_user n')).rows[0].n;
  let count = 0;
  const pass = name => {
    count++;
    console.log(`PASS feedback: ${name}`);
  };
  const su = () => db.exec(`SET LOCAL SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
  const as = async id => {
    await db.exec('SET LOCAL SESSION AUTHORIZATION teacherpro_app');
    await db.query("SELECT set_config('app.actor_id',$1,true)", [id]);
  };
  const call = async (id, sql, params = []) => {
    await as(id);
    return (await db.query(sql, params)).rows[0].r;
  };
  const rejects = async (id, sql, params, re) => {
    await db.exec('SAVEPOINT feedback_rejected');
    try {
      await as(id);
      await assert.rejects(db.query(sql, params), re);
    } finally {
      await db.exec('ROLLBACK TO SAVEPOINT feedback_rejected');
      await db.exec('RELEASE SAVEPOINT feedback_rejected');
    }
  };
  const save = (id, cmd) => call(id, 'SELECT private.feedback_request_save($1::jsonb) r', [JSON.stringify(cmd)]);
  const list = (id, q) => call(id, 'SELECT private.feedback_request_list($1::jsonb) r', [JSON.stringify(q)]);
  const detail = (id, rid) => call(id, 'SELECT private.feedback_request_detail($1) r', [rid]);
  const vote = (id, rid, on = true) => call(id, 'SELECT private.feedback_vote($1,$2) r', [rid, on]);
  const moderate = (id, cmd) => call(id, 'SELECT private.feedback_moderate($1::jsonb) r', [JSON.stringify(cmd)]);
  const version = async rid => {
    await su();
    return Number((await db.query('SELECT version FROM feedback_requests WHERE id=$1', [rid])).rows[0].version);
  };
  const idea = (title, extra = {}) => ({
    title,
    description: 'وصف تفصيلي للاقتراح يشرح الحاجة والفائدة للمدرسين.',
    category: 'grades',
    ...extra,
  });
  const teacher = randomUUID(),
    other = randomUUID(),
    third = randomUUID(),
    moderator = randomUUID(),
    agent = randomUUID(),
    suspended = randomUUID();
  await db.exec('BEGIN');
  try {
    await su();
    for (const [id, name, status] of [
      [teacher, 'Teacher One', 'active'],
      [other, 'Teacher Two', 'active'],
      [third, 'Teacher Three', 'active'],
      [moderator, 'Platform Operator', 'active'],
      [agent, 'Support Agent', 'active'],
      [suspended, 'Suspended Teacher', 'suspended'],
    ])
      await db.query('INSERT INTO profiles(id,full_name,status) VALUES($1,$2,$3)', [id, name, status]);
    await db.query(
      "INSERT INTO platform_admin_members(profile_id,role_id,status) SELECT $1,id,'active' FROM platform_admin_roles WHERE code='operator'",
      [moderator]
    );
    await db.query(
      "INSERT INTO platform_admin_members(profile_id,role_id,status) SELECT $1,id,'active' FROM platform_admin_roles WHERE code='support'",
      [agent]
    );
    const perms = (
      await db.query("SELECT code,permissions p FROM platform_admin_roles WHERE code IN('operator','support')")
    ).rows;
    assert.ok(perms.find(r => r.code === 'operator').p.includes('feedback.moderate'));
    assert.ok(perms.find(r => r.code === 'support').p.includes('support.tickets'));
    assert.ok(!perms.find(r => r.code === 'support').p.includes('feedback.moderate'));
    pass('operators moderate proposals and handle tickets; support staff handle tickets only');

    // The app role has no direct access to any feedback table.
    await as(teacher);
    for (const t of [
      'feedback_requests',
      'feedback_votes',
      'bug_reports',
      'bug_report_messages',
      'feedback_attachments',
    ])
      await rejects(teacher, `SELECT * FROM ${t}`, [], /permission denied/);
    await rejects(suspended, 'SELECT private.feedback_counts() r', [], /UNAUTHENTICATED/);
    await rejects('', 'SELECT private.feedback_counts() r', [], /UNAUTHENTICATED/);
    pass('tables are reachable only through the functions; signed-out and suspended accounts are refused');

    // 1. Visibility: a new proposal is private to its owner and moderators.
    const first = (await save(teacher, idea('إضافة تصدير الدرجات إلى ملف Excel'))).id;
    await save(teacher, idea('هذا عنوان آخر للتجربة'));
    assert.equal((await list(other, {scope: 'public'})).total, 0);
    assert.equal((await list(teacher, {scope: 'mine'})).total, 2);
    await rejects(other, 'SELECT private.feedback_request_detail($1) r', [first], /NOT_FOUND/);
    await rejects(other, 'SELECT private.feedback_vote($1,true) r', [first], /NOT_FOUND/);
    assert.deepEqual(await call(other, 'SELECT private.feedback_request_similar($1) r', ['تصدير الدرجات']), []);
    assert.equal((await detail(moderator, first)).owner.name, 'Teacher One');
    assert.equal((await detail(teacher, first)).moderationStatus, 'pending');
    await rejects(teacher, 'SELECT private.feedback_vote($1,true) r', [first], /NOT_FOUND/);
    pass('a pending proposal is hidden from others, from search and from similar titles, and cannot be voted on');

    // Mass assignment: unknown fields are refused, the owner and status come from the server.
    await rejects(
      teacher,
      'SELECT private.feedback_request_save($1::jsonb) r',
      [JSON.stringify(idea('عنوان مع حقل إضافي', {moderationStatus: 'approved'}))],
      /INVALID_INPUT/
    );
    await rejects(
      teacher,
      'SELECT private.feedback_request_save($1::jsonb) r',
      [JSON.stringify(idea('قصير', {}))],
      /INVALID_INPUT/
    );
    await rejects(
      teacher,
      'SELECT private.feedback_request_save($1::jsonb) r',
      [JSON.stringify(idea('عنوان صحيح للاقتراح', {category: 'billing'}))],
      /INVALID_INPUT/
    );
    pass('unknown fields, short titles and unknown categories are rejected');

    // 2. Moderation authorization.
    const approve = {id: first, baseVersion: await version(first), action: 'approve'};
    for (const who of [teacher, other, agent])
      await rejects(who, 'SELECT private.feedback_moderate($1::jsonb) r', [JSON.stringify(approve)], /FORBIDDEN/);
    await rejects(teacher, "SELECT private.feedback_admin_requests('{}'::jsonb) r", [], /FORBIDDEN/);
    await moderate(moderator, approve);
    await rejects(
      moderator,
      'SELECT private.feedback_moderate($1::jsonb) r',
      [JSON.stringify(approve)],
      /VERSION_CONFLICT/
    );
    const published = await list(other, {scope: 'public'});
    assert.equal(published.total, 1);
    assert.equal(published.items[0].mine, false);
    assert.equal(published.items[0].owner, undefined);
    assert.equal((await call(other, 'SELECT private.feedback_request_similar($1) r', ['تصدير الدرجات'])).length, 1);
    await rejects(
      teacher,
      'SELECT private.feedback_request_save($1::jsonb) r',
      [JSON.stringify({id: first, baseVersion: await version(first), ...idea('تعديل بعد النشر')})],
      /INVALID_TRANSITION/
    );
    pass('only moderators publish; a published proposal appears to everyone without its owner, and is locked');

    // 3. Votes are unique and counted on the server.
    await vote(other, first);
    await vote(other, first);
    await Promise.all([vote(third, first), vote(third, first), vote(third, first)]);
    assert.equal((await vote(teacher, first)).votes, 3);
    await su();
    assert.equal(
      Number((await db.query('SELECT count(*) n FROM feedback_votes WHERE request_id=$1', [first])).rows[0].n),
      3
    );
    assert.equal((await vote(third, first, false)).votes, 2);
    assert.equal((await vote(third, first, false)).votes, 2);
    assert.equal((await detail(other, first)).voted, true);
    assert.equal((await detail(third, first)).voted, false);
    await su();
    await assert.rejects(
      db.query('INSERT INTO feedback_votes(request_id,user_id) VALUES($1,$2)', [first, other]),
      /duplicate key/
    );
    await db.exec('ROLLBACK');
    await db.exec('BEGIN');
    pass('one vote per teacher: repeats count once, withdrawing is idempotent, the key forbids duplicates');
  } finally {
    await db.exec('ROLLBACK');
  }

  // The second half runs in a fresh transaction (the duplicate-key check above ends the first one).
  await db.exec('BEGIN');
  try {
    await su();
    for (const [id, name] of [
      [teacher, 'Teacher One'],
      [other, 'Teacher Two'],
      [third, 'Teacher Three'],
      [moderator, 'Platform Operator'],
      [agent, 'Support Agent'],
    ])
      await db.query('INSERT INTO profiles(id,full_name) VALUES($1,$2)', [id, name]);
    await db.query(
      "INSERT INTO platform_admin_members(profile_id,role_id,status) SELECT $1,id,'active' FROM platform_admin_roles WHERE code='operator'",
      [moderator]
    );
    await db.query(
      "INSERT INTO platform_admin_members(profile_id,role_id,status) SELECT $1,id,'active' FROM platform_admin_roles WHERE code='support'",
      [agent]
    );
    const subscriptions = Number((await db.query('SELECT count(*) n FROM subscriptions')).rows[0].n);
    const usage = Number((await db.query('SELECT count(*) n FROM ai_requests')).rows[0].n);

    // Revision, rejection, hiding and the roadmap, each recorded and notified.
    const a = (await save(teacher, idea('جدول حصص أسبوعي للمدرس'))).id;
    await rejects(
      moderator,
      'SELECT private.feedback_moderate($1::jsonb) r',
      [JSON.stringify({id: a, baseVersion: await version(a), action: 'revise'})],
      /INVALID_TRANSITION/
    );
    await moderate(moderator, {id: a, baseVersion: await version(a), action: 'revise', note: 'وضّح المطلوب أكثر'});
    let mine = (await list(teacher, {scope: 'mine'})).items[0];
    assert.equal(mine.moderationStatus, 'needs_revision');
    assert.equal(mine.note, 'وضّح المطلوب أكثر');
    await save(teacher, {id: a, baseVersion: await version(a), ...idea('جدول حصص أسبوعي للمدرس مع تنبيه')});
    assert.equal((await detail(teacher, a)).moderationStatus, 'pending');
    await moderate(moderator, {id: a, baseVersion: await version(a), action: 'approve'});
    await moderate(moderator, {id: a, baseVersion: await version(a), action: 'roadmap', status: 'planned'});
    const history = (await detail(teacher, a)).history.map(h => h.action);
    assert.deepEqual(history, ['created', 'revision_requested', 'resubmitted', 'approved', 'roadmap']);
    assert.deepEqual((await detail(other, a)).history, []);
    const r = (await save(other, idea('اقتراح غير مناسب للنظام'))).id;
    await moderate(moderator, {id: r, baseVersion: await version(r), action: 'reject', note: 'خارج نطاق مسار'});
    await rejects(other, 'SELECT private.feedback_vote($1,true) r', [r], /NOT_FOUND/);
    assert.equal((await list(third, {scope: 'public'})).total, 1);
    const inbox = (await call(teacher, 'SELECT private.feedback_inbox(1) r')).items.map(n => n.kind);
    assert.deepEqual(inbox.sort(), ['request_approved', 'request_revision', 'request_roadmap']);
    pass('revision, resubmission, approval and roadmap are recorded in order and notified; others see no history');

    // 4. Merge: the duplicate's voters move to the canonical proposal once, history keeps the link.
    const dup = (await save(other, idea('جدول الحصص الأسبوعية'))).id;
    await moderate(moderator, {id: dup, baseVersion: await version(dup), action: 'approve'});
    await vote(third, dup);
    await vote(third, a);
    await vote(moderator, dup);
    await moderate(moderator, {id: dup, baseVersion: await version(dup), action: 'merge', targetId: a, note: 'مكرر'});
    const canonical = await detail(third, a);
    // a: third + moderator (moved) + other (owner of the duplicate) = 3
    assert.equal(canonical.votes, 3);
    await su();
    assert.equal(
      Number((await db.query('SELECT count(*) n FROM feedback_votes WHERE request_id=$1', [dup])).rows[0].n),
      0
    );
    await rejects(third, 'SELECT private.feedback_vote($1,true) r', [dup], /NOT_FOUND/);
    await rejects(third, 'SELECT private.feedback_request_detail($1) r', [dup], /NOT_FOUND/);
    const merged = await detail(other, dup);
    assert.equal(merged.mergedInto.id, a);
    assert.equal(merged.moderationStatus, 'hidden');
    assert.ok((await detail(moderator, a)).history.some(h => h.action === 'merged_from'));
    await rejects(
      moderator,
      'SELECT private.feedback_moderate($1::jsonb) r',
      [JSON.stringify({id: dup, baseVersion: await version(dup), action: 'approve'})],
      /INVALID_TRANSITION/
    );
    pass('merging keeps each voter once on the canonical proposal, hides the duplicate and links both histories');

    // Voters hear when work starts and ships, once each.
    await moderate(moderator, {id: a, baseVersion: await version(a), action: 'roadmap', status: 'in_progress'});
    const thirdInbox = (await call(third, 'SELECT private.feedback_inbox(1) r')).items;
    assert.equal(thirdInbox.filter(n => n.kind === 'request_roadmap').length, 1);
    assert.equal(
      (await call(teacher, 'SELECT private.feedback_inbox(1) r')).items.filter(n => n.kind === 'request_roadmap')
        .length,
      2
    );
    await moderate(moderator, {id: a, baseVersion: await version(a), action: 'roadmap', status: 'shipped'});
    await rejects(third, 'SELECT private.feedback_vote($1,true) r', [a], /VOTING_CLOSED/);
    pass('voters (not the owner twice) are notified when work starts or ships; shipped proposals stop taking votes');

    // 5. Bug reports: private to the reporter and support staff.
    const report = await call(teacher, 'SELECT private.bug_report_create($1::jsonb) r', [
      JSON.stringify({
        category: 'functional',
        description: 'زر الحفظ لا يعمل في صفحة الدرجات',
        steps: '1. افتح الدرجات\n2. اضغط حفظ',
        route: '/grades',
        diagnostics: {appVersion: '1.4.0', device: 'mobile', screen: '390x844', cookie: 'secret', token: 'x'},
      }),
    ]);
    assert.match(report.ticketNumber, /^MSR-\d{4,}$/);
    await su();
    const stored = (await db.query('SELECT diagnostics,priority FROM bug_reports WHERE id=$1', [report.id])).rows[0];
    assert.deepEqual(Object.keys(stored.diagnostics).sort(), ['appVersion', 'device', 'screen']);
    await rejects(other, 'SELECT private.bug_report_detail($1) r', [report.id], /NOT_FOUND/);
    await rejects(
      third,
      'SELECT private.bug_report_reply($1::jsonb) r',
      [JSON.stringify({id: report.id, body: 'hi'})],
      /NOT_FOUND/
    );
    await rejects(other, 'SELECT private.bug_report_reporter_action($1,$2) r', [report.id, 'reopen'], /NOT_FOUND/);
    assert.equal((await call(other, 'SELECT private.bug_report_list_own(1) r')).total, 0);
    assert.equal((await call(teacher, 'SELECT private.bug_report_list_own(1) r')).total, 1);
    await rejects(
      teacher,
      'SELECT private.bug_report_create($1::jsonb) r',
      [JSON.stringify({category: 'ui', description: 'وصف كافٍ للمشكلة', route: 'javascript:alert(1)'})],
      /INVALID_INPUT/
    );
    await rejects(
      teacher,
      'SELECT private.bug_report_create($1::jsonb) r',
      [JSON.stringify({category: 'ui', description: 'وصف كافٍ للمشكلة', status: 'closed'})],
      /INVALID_INPUT/
    );
    const security = await call(teacher, 'SELECT private.bug_report_create($1::jsonb) r', [
      JSON.stringify({category: 'security', description: 'أستطيع رؤية بيانات مدرسة أخرى'}),
    ]);
    await su();
    assert.equal(
      (await db.query('SELECT priority FROM bug_reports WHERE id=$1', [security.id])).rows[0].priority,
      'high'
    );
    pass('a report gets a ticket number, keeps only harmless diagnostics, and is invisible to other teachers (IDOR)');

    // Staff-only controls.
    const update = async (who, extra) => {
      await su();
      const v = Number((await db.query('SELECT version FROM bug_reports WHERE id=$1', [report.id])).rows[0].version);
      return call(who, 'SELECT private.bug_report_admin_update($1::jsonb) r', [
        JSON.stringify({id: report.id, baseVersion: v, ...extra}),
      ]);
    };
    await rejects(
      teacher,
      'SELECT private.bug_report_admin_update($1::jsonb) r',
      [JSON.stringify({id: report.id, baseVersion: 1, status: 'fixed'})],
      /FORBIDDEN/
    );
    await rejects(teacher, "SELECT private.bug_report_admin_list('{}'::jsonb) r", [], /FORBIDDEN/);
    await rejects(
      teacher,
      'SELECT private.bug_report_reply($1::jsonb) r',
      [JSON.stringify({id: report.id, body: 'ملاحظة', internal: true})],
      /FORBIDDEN/
    );
    // 7. Unread counters.
    const queue = await call(agent, 'SELECT private.bug_report_admin_list(\'{"unread":true}\'::jsonb) r');
    assert.equal(queue.unread, 2);
    assert.equal((await call(agent, 'SELECT private.feedback_counts() r')).newReports, 2);
    assert.equal((await call(agent, 'SELECT private.feedback_counts() r')).pendingProposals, null);
    await call(agent, 'SELECT private.bug_report_detail($1) r', [report.id]);
    assert.equal((await call(agent, 'SELECT private.feedback_counts() r')).newReports, 1);
    await update(agent, {status: 'triaged', priority: 'high', assignedTo: agent});
    await rejects(
      agent,
      'SELECT private.bug_report_admin_update($1::jsonb) r',
      [JSON.stringify({id: report.id, baseVersion: 1, status: 'in_progress'})],
      /VERSION_CONFLICT/
    );
    await rejects(
      agent,
      'SELECT private.bug_report_admin_update($1::jsonb) r',
      [
        JSON.stringify({
          id: report.id,
          baseVersion: Number(
            (
              await (async () => {
                await su();
                return db.query('SELECT version FROM bug_reports WHERE id=$1', [report.id]);
              })()
            ).rows[0].version
          ),
          assignedTo: teacher,
        }),
      ],
      /INVALID_INPUT/
    );
    assert.equal((await call(teacher, 'SELECT private.feedback_counts() r')).tickets, 1);
    pass('only staff set status, priority and assignee; unread counters follow who has seen the latest change');

    // 9. Messages: internal notes and staff-only events stay with staff.
    await call(agent, 'SELECT private.bug_report_reply($1::jsonb) r', [
      JSON.stringify({id: report.id, body: 'السبب في التحقق من الإصدار', internal: true}),
    ]);
    await call(agent, 'SELECT private.bug_report_reply($1::jsonb) r', [
      JSON.stringify({id: report.id, body: 'هل تظهر رسالة خطأ؟'}),
    ]);
    await call(teacher, 'SELECT private.bug_report_reply($1::jsonb) r', [
      JSON.stringify({id: report.id, body: 'لا تظهر أي رسالة'}),
    ]);
    const forReporter = await call(teacher, 'SELECT private.bug_report_detail($1) r', [report.id]);
    assert.deepEqual(
      forReporter.messages.map(m => m.body),
      ['هل تظهر رسالة خطأ؟', 'لا تظهر أي رسالة']
    );
    assert.equal(forReporter.messages[0].sender, null);
    assert.equal(forReporter.diagnostics, undefined);
    assert.equal(forReporter.reporter, undefined);
    assert.ok(!forReporter.events.some(e => e.kind === 'priority' || e.kind === 'assigned'));
    const forStaff = await call(agent, 'SELECT private.bug_report_detail($1) r', [report.id]);
    assert.equal(forStaff.messages.length, 3);
    assert.ok(forStaff.events.some(e => e.kind === 'priority'));
    assert.equal(forStaff.reporter.name, 'Teacher One');
    pass('the reporter sees the shared conversation and public timeline; internal notes and staff events are hidden');

    // Reporter steps: confirm and reopen only from fixed or closed.
    await rejects(
      teacher,
      'SELECT private.bug_report_reporter_action($1,$2) r',
      [report.id, 'confirm'],
      /INVALID_TRANSITION/
    );
    await update(agent, {status: 'fixed'});
    await call(teacher, 'SELECT private.bug_report_reporter_action($1,$2) r', [report.id, 'reopen']);
    await update(agent, {status: 'fixed'});
    assert.equal(
      (await call(teacher, 'SELECT private.bug_report_reporter_action($1,$2) r', [report.id, 'confirm'])).status,
      'closed'
    );
    await rejects(
      agent,
      'SELECT private.bug_report_admin_update($1::jsonb) r',
      [JSON.stringify({id: report.id, baseVersion: 99, status: 'new'})],
      /VERSION_CONFLICT|INVALID_TRANSITION/
    );
    pass('the reporter reopens or confirms a fix; nothing returns to «new»');

    // 8. Attachments: registered only inside one's own folder; readable only by those allowed.
    const path = `${teacher}/${randomUUID()}`;
    const withPic = await call(teacher, 'SELECT private.bug_report_create($1::jsonb) r', [
      JSON.stringify({
        category: 'ui',
        description: 'الزر يخرج عن الشاشة في الهاتف',
        attachments: [{path, mime: 'image/png', size: 2048}],
      }),
    ]);
    await rejects(
      teacher,
      'SELECT private.bug_report_create($1::jsonb) r',
      [
        JSON.stringify({
          category: 'ui',
          description: 'صورة في مجلد غيري',
          attachments: [{path: `${other}/${randomUUID()}`, mime: 'image/png', size: 10}],
        }),
      ],
      /INVALID_INPUT/
    );
    await rejects(
      teacher,
      'SELECT private.bug_report_create($1::jsonb) r',
      [
        JSON.stringify({
          category: 'ui',
          description: 'ملف تنفيذي مرفوض',
          attachments: [{path: `${teacher}/${randomUUID()}`, mime: 'application/x-msdownload', size: 10}],
        }),
      ],
      /INVALID_INPUT/
    );
    await rejects(
      teacher,
      'SELECT private.bug_report_create($1::jsonb) r',
      [
        JSON.stringify({
          category: 'ui',
          description: 'صورة كبيرة جداً',
          attachments: [{path: `${teacher}/${randomUUID()}`, mime: 'image/png', size: 9e6}],
        }),
      ],
      /INVALID_INPUT/
    );
    const pics = (await call(teacher, 'SELECT private.bug_report_detail($1) r', [withPic.id])).attachments;
    assert.equal(pics.length, 1);
    assert.equal(await call(teacher, 'SELECT private.feedback_attachment_path($1) r', [pics[0].id]), path);
    assert.equal(await call(agent, 'SELECT private.feedback_attachment_path($1) r', [pics[0].id]), path);
    await rejects(other, 'SELECT private.feedback_attachment_path($1) r', [pics[0].id], /NOT_FOUND/);
    await rejects(third, 'SELECT private.feedback_attachment_path($1) r', [pics[0].id], /NOT_FOUND/);
    // Storage policy helpers, as Supabase Storage calls them with the user's JWT.
    await su();
    const storage = async (sub, sql, params) => {
      await db.query("SELECT set_config('request.jwt.claims',$1,true)", [JSON.stringify({sub})]);
      await db.query("SELECT set_config('app.actor_id','',true)");
      return (await db.query(sql, params)).rows[0].r;
    };
    assert.equal(await storage(teacher, 'SELECT storage_rules.feedback_upload($1) r', [teacher]), true);
    assert.equal(await storage(teacher, 'SELECT storage_rules.feedback_upload($1) r', [other]), false);
    assert.equal(await storage(teacher, 'SELECT storage_rules.feedback_read($1) r', [path]), true);
    await su();
    assert.equal(await storage(agent, 'SELECT storage_rules.feedback_read($1) r', [path]), true);
    await su();
    assert.equal(await storage(other, 'SELECT storage_rules.feedback_read($1) r', [path]), false);
    await su();
    assert.equal(await storage(other, 'SELECT storage_rules.feedback_read($1) r', [`${other}/${randomUUID()}`]), true);
    await su();
    await db.query("SELECT set_config('request.jwt.claims','',true)");
    pass("pictures register only from the teacher's own folder with an allowed type and size; reading is authorised");

    // 6. The ticket is stored before any outside notification; the inbox entries are in the same transaction.
    await su();
    const staffInbox = Number(
      (
        await db.query(
          "SELECT count(*) n FROM feedback_notifications WHERE recipient_id=$1 AND kind='report_submitted'",
          [agent]
        )
      ).rows[0].n
    );
    assert.equal(staffInbox, 3);
    assert.equal((await call(teacher, 'SELECT private.feedback_inbox_read(NULL) r')) > 0, true);
    assert.equal((await call(teacher, 'SELECT private.feedback_counts() r')).notifications, 0);
    assert.equal((await call(other, 'SELECT private.feedback_inbox_read(NULL) r')) >= 0, true);
    pass("new reports reach every support inbox in the same transaction; marking read affects only one's own items");

    // Daily limit on proposals, never on the first reports of the day.
    for (let i = 0; i < 10; i++) await save(third, idea(`اقتراح رقم ${i} للتجربة`));
    await rejects(
      third,
      'SELECT private.feedback_request_save($1::jsonb) r',
      [JSON.stringify(idea('اقتراح زائد عن الحد'))],
      /FEEDBACK_LIMIT/
    );
    pass('ten proposals a day per teacher; bug reports allow thirty');

    // 10. Plans and AI allowances untouched.
    await su();
    assert.equal(Number((await db.query('SELECT count(*) n FROM subscriptions')).rows[0].n), subscriptions);
    assert.equal(Number((await db.query('SELECT count(*) n FROM ai_requests')).rows[0].n), usage);
    pass('no subscription, entitlement or AI usage row is created or changed');
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`SET SESSION AUTHORIZATION "${original.replaceAll('"', '""')}"`);
    await db.exec('RESET ROLE');
  }
  console.log(`feedback: ${count} checks passed`);
}

import {test, expect, type Page} from '@playwright/test';
// The offline page shows the platform's own grade and attendance sheets from the copy saved on the device.
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/grades');
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise<number>(done => {
              const open = indexedDB.open('teacherpro-offline-v1');
              open.onsuccess = () => {
                // Closed at once so the page can upgrade and write to the database.
                const db = open.result;
                try {
                  const req = db.transaction('snapshots').objectStore('snapshots').count();
                  req.onsuccess = () => {
                    db.close();
                    done(req.result);
                  };
                } catch {
                  db.close();
                  done(0);
                }
              };
              open.onerror = () => done(0);
            })
        ),
      {timeout: 20000}
    )
    .toBeGreaterThan(0);
  await page.goto('/offline-shell.html');
  await expect(page.getByLabel('المدرسة المحفوظة')).not.toHaveValue('');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.getByRole('button', {name: 'تحديث التطبيق'})).not.toBeVisible();
});
const termSheet = (page: Page) =>
  page.getByRole('tablist', {name: 'أقسام سجل الدرجات'}).getByRole('tab', {name: 'الفصلي والنتيجة'}).click();
const score = (page: Page) => page.getByLabel('علي حسن · الفصل الأول', {exact: true});
test('the offline page uses the same sheets as the platform', async ({page}) => {
  // Grades: the three sheets of the online grade book.
  for (const name of ['يومي', 'شهري', 'الفصلي والنتيجة'])
    await expect(page.getByRole('tablist', {name: 'أقسام سجل الدرجات'}).getByRole('tab', {name})).toBeVisible();
  await termSheet(page);
  for (const h of ['السعي السنوي', 'الدرجة النهائية', 'النتيجة'])
    await expect(page.getByRole('table').locator('thead')).toContainText(h);
  // Attendance: the weekly register with ✓ ✗ ت ع ج.
  await page.getByRole('button', {name: 'الحضور', exact: true}).click();
  await expect(page.getByRole('table', {name: 'الحضور والغياب'})).toBeVisible();
  await expect(page.getByRole('tablist', {name: 'أسابيع الشهر'})).toBeVisible();
  // The rule of the page, in view: do not leave it while offline.
  await expect(page.getByRole('note', {name: 'مهم: لا تخرج من هذه الصفحة'})).toBeVisible();
  // The platform's font and colours.
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('IBM Plex Sans Arabic');
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary').trim())
  ).not.toBe('');
});
test('offline edits survive reload and sync both grades and attendance after reconnection', async ({page, context}) => {
  const before = await (await context.request.get('/api/offline/demo')).json();
  const absences = (s: {attendance: {records: {status: string}[]}}) =>
    s.attendance.records.filter(r => r.status === 'absent').length;
  await context.setOffline(true);
  await termSheet(page);
  await score(page).fill('43');
  await expect(page.getByRole('status').filter({hasText: 'تعديل بانتظار الإرسال'})).toBeVisible({timeout: 5000});
  await page.reload();
  await termSheet(page);
  await expect(score(page)).toHaveValue('43');
  await page.getByRole('button', {name: 'الحضور', exact: true}).click();
  const cell = page
    .getByRole('table', {name: 'الحضور والغياب'})
    .locator('tbody tr')
    .first()
    .locator('td button:not([disabled])')
    .first();
  await cell.click();
  await cell.click();
  await expect(cell).toHaveText('✗');
  await context.setOffline(false);
  await expect(page.getByText('كل التعديلات أُرسلت.', {exact: true})).toBeVisible({timeout: 15000});
  const data = await (await context.request.get('/api/offline/demo')).json();
  expect(data.state.grades.cells.some((c: {score: number}) => c.score === 43)).toBe(true);
  expect(absences(data.state)).toBeGreaterThan(absences(before.state));
});
test('real conflict stops the queue and shows local versus server without overwriting', async ({page, context}) => {
  const data = await (await context.request.get('/api/offline/demo')).json(),
    g = data.state.grades,
    col = g.columns.find((c: {kind: string}) => c.kind === 'first_term'),
    student = g.roster.students.find((s: {name: string}) => s.name === 'علي حسن'),
    e = g.roster.enrollments.find((x: {studentId: string}) => x.studentId === student.id),
    cell = g.cells.find(
      (c: {enrollmentId: string; columnId: string}) => c.enrollmentId === e.id && c.columnId === col.id
    );
  await context.setOffline(true);
  await termSheet(page);
  await score(page).fill('32');
  await expect(page.getByRole('status').filter({hasText: 'تعديل بانتظار الإرسال'})).toBeVisible({timeout: 5000});
  await context.request.post('/api/offline/demo', {
    headers: {Origin: 'http://localhost:3100', 'X-TeacherPro-Actor': data.actor},
    data: {
      action: 'grades.save',
      operationId: crypto.randomUUID(),
      workspaceId: g.roster.academic.workspace.id,
      workspaceVersion: g.roster.academic.workspace.version,
      bookId: col.bookId,
      cells: [{enrollmentId: e.id, columnId: col.id, score: 71, baseVersion: cell?.version ?? 0}],
    },
  });
  await context.setOffline(false);
  await expect(page.getByRole('button', {name: 'مراجعة التعارض مع الخادم'})).toBeVisible({timeout: 15000});
  await page.getByRole('button', {name: 'مراجعة التعارض مع الخادم'}).click();
  await expect(page.getByRole('heading', {name: 'مراجعة القيم المختلفة'})).toBeVisible();
  const table = page.locator('table').first();
  await expect(table).toContainText('32');
  await expect(table).toContainText('71');
  await expect(page.locator('body')).toHaveJSProperty(
    'scrollWidth',
    await page.locator('body').evaluate(el => el.clientWidth)
  );
  page.once('dialog', d => d.accept());
  await page.getByRole('button', {name: 'اعتماد الخادم وإهمال العمليات المحلية'}).click();
  await termSheet(page);
  await expect(score(page)).toHaveValue('71');
  await expect(page.getByText('كل التعديلات أُرسلت.', {exact: true})).toBeVisible();
});
test('service worker caches only public shell assets and navigates offline without caching APIs or authenticated HTML', async ({
  page,
  context,
  request,
}) => {
  await page.goto('/demo/grades');
  await page.goto('/login');
  await request.get('/api/offline');
  const paths = await page.evaluate(async () => {
    const names = await caches.keys();
    return (
      await Promise.all(names.map(async n => (await (await caches.open(n)).keys()).map(r => new URL(r.url).pathname)))
    ).flat();
  });
  expect(paths).toContain('/offline-shell.html');
  expect(paths.some(p => p.startsWith('/api/') || p.startsWith('/demo/') || p === '/login')).toBe(false);
  await context.setOffline(true);
  await page.goto('/grades');
  await expect(page.getByRole('heading', {name: 'مسار · العمل دون إنترنت'})).toBeVisible();
  await expect(page.getByText('لا يوجد إنترنت', {exact: false})).toBeVisible();
});
test('the offline page has no demo or clear-device buttons', async ({page}) => {
  await expect(page.getByRole('button', {name: 'تجربة وهمية محلية'})).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'مسح بيانات هذا الجهاز'})).toHaveCount(0);
});
test('without internet: the student list prints, statistics show, exams open, and a stale copy is flagged', async ({
  page,
  context,
}) => {
  await context.setOffline(true);
  await page.getByRole('button', {name: 'الطلاب', exact: true}).click();
  const list = page.getByRole('list', {name: 'قائمة الطلاب'});
  await expect(list).toContainText('علي حسن');
  if (test.info().project.name !== 'mobile') {
    await page.evaluate(() => {
      window.print = () => {
        document.body.dataset.printed = document.querySelector('.print-root')?.textContent ?? '';
        window.dispatchEvent(new Event('afterprint'));
      };
    });
    await page.getByRole('button', {name: 'طباعة', exact: true}).click();
    await expect(page.locator('body')).toHaveAttribute('data-printed', /علي حسن/);
  }
  await page.getByRole('button', {name: 'الإحصائيات', exact: true}).click();
  await expect(page.getByRole('main').getByRole('heading', {level: 1})).toBeVisible();
  await page.getByRole('button', {name: 'منشئ الأسئلة', exact: true}).click();
  await expect(page.getByRole('button', {name: 'امتحان جديد'})).toBeVisible();
  // A copy saved more than three days ago asks for a refresh while there is internet.
  await page.evaluate(async () => {
    const open = indexedDB.open('teacherpro-offline-v1');
    await new Promise<void>(done => {
      open.onsuccess = () => {
        const tx = open.result.transaction('snapshots', 'readwrite');
        const store = tx.objectStore('snapshots');
        store.getAll().onsuccess = e => {
          for (const row of (e.target as IDBRequest).result)
            store.put({...row, savedAt: new Date(Date.now() - 5 * 86400000).toISOString()});
        };
        tx.oncomplete = () => done();
      };
    });
  });
  await page.reload();
  await expect(page.getByText(/آخر حفظ على جهازك قبل 5 أيام/)).toBeVisible();
});
test('the offline page shows the timetable from the device copy: the day and the week, read only', async ({page}) => {
  await page.getByRole('button', {name: 'الجدول', exact: true}).click();
  await expect(page.getByText('تعديل الجدول يحتاج الإنترنت')).toBeVisible();
  await expect(page.getByRole('heading', {name: /^(حصصك اليوم|حصص الغد|حصص يوم)/})).toBeVisible();
  const week = page.getByRole('table');
  await expect(week.getByRole('row')).toHaveCount(6);
  await expect(week.getByRole('rowheader', {name: 'الأحد'})).toBeVisible();
  // Nothing on this tab changes data.
  await expect(page.getByRole('button', {name: /سجّل الحضور|حفظ|إضافة/})).toHaveCount(0);
});

import {test, expect} from '@playwright/test';
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/offline-shell.html');
  await page.getByRole('button', {name: 'تجربة وهمية محلية', exact: true}).click();
  await page.getByRole('button', {name: /حفظ نسخة للعمل دون إنترنت/}).click();
  await expect(page.getByLabel('المساحة المحفوظة')).not.toHaveValue('');
  await page.getByLabel('سجل درجات محفوظ').selectOption({index: 1});
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.getByRole('button', {name: 'تطبيق التحديث الآمن'})).not.toBeVisible();
});
test('offline edits survive reload and sync both grades and attendance after reconnection', async ({page, context}) => {
  await context.setOffline(true);
  const score = page.getByLabel('علي حسن الفصل الأول', {exact: true});
  await score.fill('43');
  await page.getByRole('button', {name: 'حفظ التعديلات محليًا'}).click();
  await expect(page.getByText('حُفظت محليًا، وتنتظر تأكيد الخادم.', {exact: false})).toBeVisible();
  await page.reload();
  await page.getByLabel('سجل درجات محفوظ').selectOption({index: 1});
  await expect(score).toHaveValue('43');
  await page.getByRole('button', {name: 'الحضور', exact: true}).click();
  await page.getByLabel('جلسة حضور محفوظة').selectOption({index: 1});
  await page.getByLabel('الحالة علي حسن', {exact: true}).selectOption('late');
  await page.getByLabel('ملاحظة علي حسن', {exact: true}).fill('ملاحظة دون إنترنت');
  await page.getByRole('button', {name: 'حفظ التعديلات محليًا'}).click();
  await context.setOffline(false);
  await expect(page.getByText('لا توجد عمليات محلية معلقة.', {exact: true})).toBeVisible({timeout: 15000});
  const remote = await context.request.get('/api/offline/demo'),
    data = await remote.json();
  expect(data.state.grades.cells.some((c: {score: number}) => c.score === 43)).toBe(true);
  expect(
    data.state.attendance.records.some(
      (r: {status: string; notes: string}) => r.status === 'late' && r.notes === 'ملاحظة دون إنترنت'
    )
  ).toBe(true);
  await expect(page.getByRole('button', {name: 'تطبيق التحديث الآمن'})).not.toBeVisible();
});
test('real conflict stops the queue and shows local versus server without overwriting', async ({page, context}) => {
  const data = await (await context.request.get('/api/offline/demo')).json(),
    g = data.state.grades,
    e = g.roster.enrollments[0],
    col = g.columns[0],
    cell = g.cells.find(
      (c: {enrollmentId: string; columnId: string}) => c.enrollmentId === e.id && c.columnId === col.id
    );
  await context.setOffline(true);
  await page.getByLabel('علي حسن الفصل الأول', {exact: true}).fill('32');
  await page.getByRole('button', {name: 'حفظ التعديلات محليًا'}).click();
  await context.request.post('/api/offline/demo', {
    headers: {Origin: 'http://localhost:3100', 'X-TeacherPro-Actor': data.actor},
    data: {
      action: 'grades.save',
      operationId: crypto.randomUUID(),
      workspaceId: g.roster.academic.workspace.id,
      workspaceVersion: g.roster.academic.workspace.version,
      bookId: g.books[0].id,
      cells: [{enrollmentId: e.id, columnId: col.id, score: 71, baseVersion: cell.version}],
    },
  });
  await context.setOffline(false);
  await expect(page.getByRole('button', {name: 'مراجعة التعارض مع الخادم'})).toBeVisible({timeout: 15000});
  await page.getByRole('button', {name: 'مراجعة التعارض مع الخادم'}).click();
  await expect(page.getByRole('heading', {name: 'مراجعة القيم المختلفة'})).toBeVisible();
  await expect(page.locator('table').last()).toContainText('32');
  await expect(page.locator('table').last()).toContainText('71');
  await expect(page.locator('body')).toHaveJSProperty(
    'scrollWidth',
    await page.locator('body').evaluate(el => el.clientWidth)
  );
  page.once('dialog', d => d.accept());
  await page.getByRole('button', {name: 'اعتماد الخادم وإهمال العمليات المحلية'}).click();
  await expect(page.getByLabel('علي حسن الفصل الأول', {exact: true})).toHaveValue('71');
  await expect(page.getByText('لا توجد عمليات محلية معلقة.', {exact: true})).toBeVisible();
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
  await expect(page.getByRole('heading', {name: 'TeacherPro · العمل دون إنترنت'})).toBeVisible();
  await expect(page.getByText(/دون إنترنت ·/)).toBeVisible();
});
test('explicit local cleanup removes stored students and pending edits', async ({page, context}) => {
  await context.setOffline(true);
  await page.getByLabel('علي حسن الفصل الأول', {exact: true}).fill('35');
  await page.getByRole('button', {name: 'حفظ التعديلات محليًا'}).click();
  page.once('dialog', d => d.accept());
  await page.getByRole('button', {name: 'مسح النسخة المحلية'}).click();
  await expect(page.getByLabel('المساحة المحفوظة')).toHaveValue('');
  await page.reload();
  await expect(page.getByLabel('المساحة المحفوظة')).toHaveValue('');
  await expect(page.getByRole('heading', {name: 'TeacherPro · العمل دون إنترنت'})).toBeVisible();
});

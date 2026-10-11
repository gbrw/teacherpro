import {test, expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
test('owner downloads an explicit fictional academic export with historical records', async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/subscription');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', {name: 'تنزيل بيانات المساحة JSON', exact: true}).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('teacherpro-demo-academic-export.json');
  const path = await download.path();
  expect(path).toBeTruthy();
  const value = JSON.parse(await readFile(path!, 'utf8'));
  expect(value.demo).toBe(true);
  expect(value.data.students).toHaveLength(8);
  expect(value.data.academic_years.some((r: {status: string}) => r.status === 'closed')).toBe(true);
  for (const key of Object.keys(value.data)) expect(value.data[key]).toHaveLength(value.recordCounts[key]);
  await expect(page.getByRole('status')).toContainText('بيانات وهمية');
  page.on('dialog', d => d.accept(d.type() === 'prompt' ? 'اختبار إلغاء الاشتراك' : undefined));
  await page.getByRole('button', {name: 'إلغاء الاشتراك', exact: true}).click();
  await expect(page.getByRole('button', {name: 'تنزيل بيانات المساحة JSON', exact: true})).toBeEnabled();
});
test('unconfigured actual export fails closed', async ({request}) => {
  const response = await request.post('/api/workspace-export', {
    data: {workspaceId: '10000000-0000-4000-8000-000000000001', workspaceVersion: 1},
  });
  expect(response.status()).toBe(503);
  expect((await response.json()).error.code).toBe('SERVICE_NOT_CONFIGURED');
  expect(response.headers()['cache-control']).toContain('no-store');
});

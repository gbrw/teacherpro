import {test, expect, type Page} from '@playwright/test';
// What reaches the paper: one A4 page for a short report, no browser-only elements, and Masar's own footer.
test.beforeEach(async () => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  test.skip(test.info().project.name === 'mobile', 'iPhone prints from a PDF instead.');
});
const pages = async (page: Page) => {
  await page.emulateMedia({media: 'print'});
  const pdf = await page.pdf({preferCSSPageSize: true});
  return (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
};
test('a short report prints on one page without the skip link, with the platform footer and the date', async ({
  page,
}) => {
  await page.goto('/demo/reports');
  await page.waitForSelector('#report-print');
  await expect(page.locator('#report-print .report-date')).toContainText('التاريخ');
  expect(await pages(page)).toBe(1);
  await expect(page.locator('.skip-link')).toBeHidden();
  await expect(page.locator('#report-print .print-page-footer')).toContainText('منصة مسار');
});
test('a sheet printed from its page fits one page too', async ({page}) => {
  await page.goto('/demo/attendance');
  // The print dialog is replaced; the copy made for it stays in the page to be measured.
  await page.evaluate(() => {
    window.print = () => {};
  });
  await page.getByRole('button', {name: 'طباعة', exact: true}).click();
  await expect(page.locator('.print-root')).toHaveCount(1);
  await expect(page.locator('.print-root .print-page-footer')).toContainText('منصة مسار');
  // Making the PDF fires afterprint, which removes the copy; so it is measured last.
  expect(await pages(page)).toBe(1);
});

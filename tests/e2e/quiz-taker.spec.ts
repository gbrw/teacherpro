import {test, expect, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
// The student's quiz page (/q/<token>) is public and has no account: a typed name, answers saved as they go, one
// submission. Its server answers are replaced here, so the screen itself is what is checked.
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
  },
  {id: 'q2', type: 'tf', text: '5 أكبر من 3', points: 1},
  {id: 'q3', type: 'essay', text: 'اشرح الجمع.', points: 2},
];
async function serve(page: Page, calls: Record<string, unknown>[], failStart = false) {
  await page.route('**/api/q/demo-token', async route => {
    const body = route.request().postDataJSON();
    calls.push(body);
    const json = (data: unknown, status = 200) =>
      route.fulfill({status, contentType: 'application/json', body: JSON.stringify(data)});
    if (body.action === 'start')
      return failStart
        ? json({error: {code: 'QUIZ_CLOSED'}}, 409)
        : json({attemptId: 'att-1', secret: 's3cret', questions, deadline: null, attempt: 1, attemptsAllowed: 1});
    if (body.action === 'resume')
      return json({
        attemptId: 'att-1',
        status: 'in_progress',
        answers: {q2: true},
        deadline: null,
        questions,
        score: null,
        maxScore: null,
      });
    if (body.action === 'save') return json({});
    return json({status: 'submitted', score: null, maxScore: null, showScore: true});
  });
}
test.beforeEach(({}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
});
test('a name is required, answers are sent with the attempt secret, and the page is accessible', async ({page}) => {
  const calls: Record<string, unknown>[] = [];
  await serve(page, calls);
  await page.goto('/demo/quiz-taker');
  await expect(page.getByRole('heading', {name: 'اختبار الجمع', level: 1})).toBeVisible();
  await page.getByLabel('اسمك الكامل').fill('ع');
  await page.getByRole('button', {name: 'ابدأ الاختبار'}).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('اكتب اسمك');
  expect(calls).toHaveLength(0);
  await page.getByLabel('اسمك الكامل').fill('علي حسن');
  await page.getByRole('button', {name: 'ابدأ الاختبار'}).click();
  await expect(page.getByText('أجبت عن 0 من 3')).toBeVisible();
  expect(calls[0]).toMatchObject({action: 'start', name: 'علي حسن'});
  await page.getByLabel('4', {exact: true}).check();
  await page.getByLabel('صح', {exact: true}).check();
  await page.getByRole('textbox').fill('نجمع العددين.');
  await expect(page.getByText('أجبت عن 3 من 3')).toBeVisible();
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  await page.getByRole('button', {name: 'إرسال الإجابات'}).click();
  await expect(page.getByText('وصلت إجاباتك. شكرًا لك.')).toBeVisible();
  const submit = calls.find(c => c.action === 'submit');
  expect(submit).toMatchObject({
    attemptId: 'att-1',
    secret: 's3cret',
    answers: {q1: 'b', q2: true, q3: 'نجمع العددين.'},
  });
});
test('a quiz that closed meanwhile explains itself and keeps the name field', async ({page}) => {
  const calls: Record<string, unknown>[] = [];
  await serve(page, calls, true);
  await page.goto('/demo/quiz-taker');
  await page.getByLabel('اسمك الكامل').fill('علي حسن');
  await page.getByRole('button', {name: 'ابدأ الاختبار'}).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('هذا الاختبار مغلق الآن.');
  await expect(page.getByLabel('اسمك الكامل')).toBeVisible();
});
test('an attempt started on this device continues after a reload, with its saved answers', async ({page}) => {
  const calls: Record<string, unknown>[] = [];
  await serve(page, calls);
  await page.goto('/demo/quiz-taker');
  await page.evaluate(() =>
    localStorage.setItem('masar-quiz:demo-token', JSON.stringify({attemptId: 'att-1', secret: 's3cret'}))
  );
  await page.reload();
  await expect(page.getByText('أجبت عن 1 من 3')).toBeVisible();
  await expect(page.getByLabel('صح', {exact: true})).toBeChecked();
  expect(calls[0]).toMatchObject({action: 'resume', attemptId: 'att-1', secret: 's3cret'});
});
test('no horizontal scroll at phone width', async ({page}) => {
  await serve(page, []);
  await page.goto('/demo/quiz-taker');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

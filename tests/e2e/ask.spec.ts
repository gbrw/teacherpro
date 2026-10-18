import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
test.beforeEach(async ({page}) => {
  test.skip(process.env.ENABLE_LOCAL_DEMO === 'false', 'Local demo is opt-in.');
  await page.goto('/demo/dashboard');
});
test('the floating Masar button opens the assistant; ready questions answer from the school data', async ({page}) => {
  // Not a menu item: a floating button on every page.
  await expect(page.getByRole('navigation', {name: 'القائمة'}).getByRole('link', {name: 'اسأل مسار'})).toHaveCount(0);
  await page.getByRole('button', {name: 'اسأل مسار، المساعد الذكي'}).click();
  const panel = page.getByRole('dialog', {name: 'اسأل مسار'});
  await expect(panel).toBeVisible();
  // Typed questions: the common ones are read at once, also in the demo (no AI there).
  const box = panel.getByRole('textbox', {name: 'سؤالك'});
  await box.fill('كم طالب بالاول');
  await box.press('Enter');
  await expect(panel.locator('article').first().getByText('عدد الطلاب', {exact: true})).toBeVisible();
  await expect(panel.locator('article').first().getByText('فهمت سؤالك:')).toBeVisible();
  await box.fill('مرحبا');
  await box.press('Enter');
  await expect(panel.locator('article').nth(1)).toContainText('في التجربة أجيب عن الأسئلة الشائعة فقط');
  await panel.getByRole('button', {name: 'مسح المحادثة'}).click();
  await panel.getByRole('button', {name: 'مقارنة الشعب'}).click();
  const answer = panel.locator('article').first();
  await expect(answer.getByRole('heading', {name: 'مقارنة الشعب'})).toBeVisible();
  await expect(answer.getByRole('columnheader', {name: 'عدد الطلاب'})).toBeVisible();
  await panel.getByRole('button', {name: 'ترتيب الطلاب بحسب المعدل'}).click();
  await expect(panel.locator('article').nth(1).getByRole('heading', {name: 'ترتيب الطلاب بحسب المعدل'})).toBeVisible();
  await panel.getByRole('button', {name: 'متى ينتهي اشتراكي؟'}).click();
  await expect(panel.locator('article').nth(2).getByRole('heading', {name: 'اشتراكك'})).toBeVisible();
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  await panel.getByRole('button', {name: 'مسح المحادثة'}).click();
  await expect(panel.locator('article')).toHaveCount(0);
  await panel.getByRole('button', {name: 'إغلاق المساعد'}).click();
  await expect(panel).toBeHidden();
  await page.getByRole('button', {name: 'اسأل مسار، المساعد الذكي'}).click();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});
test('a list of students comes with a ready WhatsApp message for each parent', async ({page}) => {
  await page.getByRole('button', {name: 'اسأل مسار، المساعد الذكي'}).click();
  const panel = page.getByRole('dialog', {name: 'اسأل مسار'});
  await panel.getByRole('button', {name: 'الطلاب الراسبون'}).click();
  const answer = panel.locator('article').first();
  await expect(answer.getByRole('heading', {name: 'الطلاب الراسبون'})).toBeVisible();
  if (await answer.getByText('رسائل لأولياء الأمور').count())
    await expect(answer.getByRole('button', {name: /^نسخ رسالة ولي أمر/}).first()).toBeVisible();
  else await expect(answer.getByText('لا توجد نتائج لهذا السؤال.')).toBeVisible();
});
test('the button stays out of print', async ({page}) => {
  await page.emulateMedia({media: 'print'});
  await expect(page.getByRole('button', {name: 'اسأل مسار، المساعد الذكي'})).toBeHidden();
});
test('voice: a spoken question is sent when the teacher stops talking, and the answer is read aloud', async ({
  page,
}) => {
  // A fake microphone (it "hears" one question) and a fake Arabic voice that records what it says.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__spoken = [];
    class FakeRecognition {
      lang = '';
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        setTimeout(() => {
          const result = Object.assign([{transcript: 'كم طالب بالاول'}], {isFinal: true});
          this.onresult?.({results: [result], resultIndex: 0});
          this.onend?.();
        }, 300);
      }
      stop() {}
      abort() {}
    }
    w.webkitSpeechRecognition = FakeRecognition;
    w.SpeechRecognition = FakeRecognition;
    const voice = {lang: 'ar-SA', name: 'Arabic', default: true, localService: true, voiceURI: 'ar'};
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [voice],
        speak: (u: {text: string; onend?: () => void}) => {
          (w.__spoken as string[]).push(u.text);
          setTimeout(() => u.onend?.(), 50);
        },
        cancel: () => {},
        addEventListener: () => {},
      },
    });
  });
  await page.goto('/demo/dashboard');
  await page.getByRole('button', {name: 'اسأل مسار، المساعد الذكي'}).click();
  const panel = page.getByRole('dialog', {name: 'اسأل مسار'});
  await panel.getByRole('button', {name: 'تحدّث بسؤالك'}).click();
  await expect(panel.locator('article').first()).toContainText('كم طالب بالاول');
  await expect(panel.locator('article').first().getByText('عدد الطلاب', {exact: true})).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as {__spoken: string[]}).__spoken.join(' | ')))
    .toContain('عدد الطلاب');
  // Every answer can be heard again.
  await expect(panel.getByRole('button', {name: 'استمع للجواب'}).first()).toBeVisible();
});

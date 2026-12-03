// Keystroke latency in «منشئ الأسئلة» on a full paper (12 questions with branches, equations, a table, a verse and
// a picture), with the CPU slowed 4× like an ordinary phone. Not part of the normal test run:
//   npx playwright test --config tests/perf/playwright.perf.config.ts
import {test, expect} from '@playwright/test';

const pixel =
  'data:image/png;base64,' +
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
function node(text: string, extra: Record<string, unknown> = {}) {
  return {
    id: Math.random().toString(36).slice(2, 10),
    text,
    marks: 2,
    kind: 'text',
    lines: 2,
    options: [],
    pairs: [],
    image: '',
    imageWidth: 60,
    imageAlign: 'center',
    section: '',
    choose: 0,
    answer: 'lines',
    table: null,
    figure: null,
    quote: null,
    solution: 'الجواب النموذجي',
    newPage: false,
    ...extra,
  };
}
function heavyExam() {
  const questions = Array.from({length: 12}, (_, q) =>
    node(`<b>السؤال ${q + 1}</b> حل المعادلة $x^2 + ${q}x - 4 = 0$ ثم بيّن الخطوات`, {
      marks: null,
      ...(q === 2
        ? {
            table: {
              rows: [
                ['س', 'ص', 'ع'],
                ['1', '2', '3'],
                ['4', '5', '6'],
              ],
              header: true,
              caption: '',
            },
          }
        : {}),
      ...(q === 4
        ? {quote: {style: 'quran', text: 'قُلْ هُوَ اللَّهُ أَحَدٌ', source: 'سورة الإخلاص: 1', start: 1}}
        : {}),
      ...(q === 6 ? {image: pixel} : {}),
      children: Array.from({length: 3}, (_, b) =>
        node(`فرع ${b + 1}: احسب $\\frac{${b + 1}}{${q + 2}} + \\sqrt{${b + 9}}$`, {
          children: Array.from({length: 2}, (_, p) => node(`نقطة ${p + 1}`)),
        })
      ),
    })
  );
  return {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'امتحان كامل للقياس',
    version: 1,
    updatedAt: new Date().toISOString(),
    document: {
      header: {
        right: 'المدرسة: مدرسة المستقبل\nالمادة: الرياضيات\nالصف: الأول',
        center: 'امتحان نهاية الفصل الدراسي الأول',
        left: 'الوقت: ساعتان',
        note: 'ملاحظة: أجب عن جميع الأسئلة',
        noteAlign: 'right',
        closing: 'مع أطيب التمنيات',
        teacher: 'مدرس المادة',
        logo: '',
        logoPosition: 'left',
        basmala: false,
        studentLine: false,
      },
      style: {
        font: 'arial',
        fontSize: 13,
        lineHeight: 1.6,
        margins: 'normal',
        frame: 'simple',
        frameColor: '#1e3a8a',
        questionFrames: false,
        questionNumbering: 'words',
        branchNumbering: 'abjad',
        pointNumbering: 'numbers',
        language: 'ar',
        showMarks: true,
        showTotal: true,
        questionSuffix: ':',
        branchSuffix: '-',
        pointSuffix: '-',
        digits: 'auto',
        subject: 'auto',
        choose: 0,
        pageNumbers: true,
        fitOnePage: false,
      },
      questions,
    },
  };
}

test('typing in a full paper', async ({page}) => {
  test.setTimeout(180_000);
  await page.goto('/demo/exams');
  await page.evaluate(exam => localStorage.setItem('masar-demo-exams', JSON.stringify([exam])), heavyExam());
  await page.reload();
  await page.getByText('امتحان كامل للقياس').first().click();
  const box = page.getByRole('textbox', {name: /نص: السؤال الأول/}).first();
  await expect(box).toBeVisible();
  await expect(page.locator('.exam-page').first()).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', {rate: 4});
  await box.click();
  if (process.env.PROFILE) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.start');
  }
  const {out: times, shown} = await page.evaluate(async () => {
    const el = document.activeElement as HTMLElement;
    // Typing at the end of the question text (outside its equation).
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const out: number[] = [];
    for (let i = 0; i < 40; i++) {
      const t = performance.now();
      document.execCommand('insertText', false, 'ب');
      el.dispatchEvent(new Event('input', {bubbles: true}));
      await frames();
      out.push(performance.now() - t);
    }
    // Then the time until the paper preview shows the new letter.
    const shown: number[] = [];
    const page = () => document.querySelector('.exam-page')?.textContent ?? '';
    for (let i = 0; i < 10; i++) {
      const want = (page().match(/ث/g)?.length ?? 0) + 1;
      const t = performance.now();
      document.execCommand('insertText', false, 'ث');
      el.dispatchEvent(new Event('input', {bubbles: true}));
      while ((page().match(/ث/g)?.length ?? 0) < want && performance.now() - t < 5000)
        await new Promise(r => requestAnimationFrame(r));
      shown.push(performance.now() - t);
    }
    return {out, shown};
  });
  await cdp.send('Emulation.setCPUThrottlingRate', {rate: 1});
  if (process.env.PROFILE) {
    const {profile} = await cdp.send('Profiler.stop');
    // Self time per function, the heaviest first.
    const self = new Map<string, number>();
    const dt = profile.timeDeltas ?? [];
    const byId = new Map(profile.nodes.map(n => [n.id, n]));
    (profile.samples ?? []).forEach((id, i) => {
      const n = byId.get(id)!;
      const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}:${n.callFrame.columnNumber}`;
      self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0) / 1000);
    });
    const total = [...self.values()].reduce((a, b) => a + b, 0);
    console.log('total sampled ms', total.toFixed(0));
    for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(v.toFixed(0).padStart(6), k);
  }
  const warm = times.slice(5).sort((a, b) => a - b);
  const median = warm[Math.floor(warm.length / 2)],
    p90 = warm[Math.floor(warm.length * 0.9)];
  console.log(`keystroke to paint (4× CPU): median ${median.toFixed(1)} ms, p90 ${p90.toFixed(1)} ms`);
  const sh = shown.sort((a, b) => a - b);
  console.log(`keystroke to updated preview (4× CPU): median ${sh[5].toFixed(1)} ms`);
  console.log(`pages: ${await page.locator('.exam-page').count()}`);
});

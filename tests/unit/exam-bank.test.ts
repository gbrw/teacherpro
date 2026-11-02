import {describe, it, expect} from 'vitest';
import {bankText, examToBank, guessAnswer, headerLabels} from '@/domain/exam-bank';
import {defaultExamStyle, emptyBranch, emptyQuestion, type ExamQuestion} from '@/domain/exams';

const q = (patch: Partial<ExamQuestion>): ExamQuestion => ({...emptyQuestion(patch.kind ?? 'text'), ...patch});
const s = defaultExamStyle;

describe('saving a paper question to the question bank', () => {
  it('keeps the verse, its source and the branches in the question text', () => {
    const question = q({
      text: 'اقرأ الآيات ثم أجب:',
      quote: {
        style: 'quran',
        text: 'قُلْ هُوَ اللَّهُ أَحَدٌ\nاللَّهُ __الصَّمَدُ__',
        source: 'سورة الإخلاص: ١-٢',
        start: 1,
      },
      children: [{...emptyBranch(), text: 'ما معنى الصمد؟'}],
    });
    expect(bankText(question, s)).toBe(
      'اقرأ الآيات ثم أجب:\n﴿قُلْ هُوَ اللَّهُ أَحَدٌ اللَّهُ الصَّمَدُ﴾\nسورة الإخلاص: ١-٢\nأ- ما معنى الصمد؟'
    );
    const saved = examToBank({...question, marks: 20}, s);
    expect(saved).toMatchObject({type: 'essay', points: 20});
  });
  it('a choice question needs its right choice, from the model answer or picked by the teacher', () => {
    const mcq = q({kind: 'mcq', text: 'عدد أركان الإسلام', options: ['أربعة', 'خمسة', 'ستة', ''], marks: 2});
    expect(examToBank(mcq, s)).toBeNull();
    expect(guessAnswer({...mcq, solution: 'خمسة'})).toEqual({choice: 1});
    expect(guessAnswer({...mcq, solution: 'ب'})).toEqual({choice: 1});
    const saved = examToBank(mcq, s, {choice: 2});
    expect(saved).toMatchObject({type: 'mcq', points: 2, answer: 'c2'});
    expect(saved && 'choices' in saved && saved.choices.map(c => c.text)).toEqual(['أربعة', 'خمسة', 'ستة']);
  });
  it('true/false takes its answer; a short model answer makes a short-answer question', () => {
    const tf = q({kind: 'truefalse', text: 'الصدقة تطهر المال.', solution: 'صح'});
    expect(guessAnswer(tf)).toEqual({truth: true});
    expect(examToBank(tf, s)).toMatchObject({type: 'tf', answer: true, points: 1});
    expect(examToBank({...tf, solution: ''}, s)).toBeNull();
    expect(examToBank(q({text: 'ما حكم صلاة الجمعة؟', solution: 'فرض عين'}), s)).toMatchObject({
      type: 'short',
      answer: ['فرض عين'],
    });
    expect(examToBank(q({text: ''}), s)).toBeNull();
  });
  it('reads the subject and class from the paper header', () => {
    expect(
      headerLabels({right: 'المدرسة: س\nالمادة: التربية الإسلامية\nالصف: الخامس الإعدادي', center: '', left: ''})
    ).toEqual({subject: 'التربية الإسلامية', stage: 'الخامس الإعدادي'});
  });
});

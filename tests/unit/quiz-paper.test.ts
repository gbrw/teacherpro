import {describe, expect, it} from 'vitest';
import {keyOf, paperModel} from '@/components/quiz-paper';
import type {Question} from '@/domain/quiz';
const questions: Question[] = Array.from({length: 8}, (_, i) => ({
  id: `q${i}`,
  type: 'mcq',
  text: `س${i}`,
  points: 1,
  choices: [
    {id: 'a', text: 'أ'},
    {id: 'b', text: 'ب'},
    {id: 'c', text: 'ج'},
    {id: 'd', text: 'د'},
  ],
  answer: 'c',
}));
const quiz = {id: 'quiz-1', questions};
describe('paper models', () => {
  it('model أ keeps the written order; other models reorder and stay the same on every print', () => {
    expect(paperModel(quiz, 0)).toBe(questions);
    const b = paperModel(quiz, 1);
    expect(b.map(q => q.id)).not.toEqual(questions.map(q => q.id));
    expect(paperModel(quiz, 1)).toEqual(b);
    expect([...b.map(q => q.id)].sort()).toEqual(questions.map(q => q.id).sort());
  });
  it("the key follows each model's own choice order", () => {
    const b = paperModel(quiz, 1)[0];
    if (b.type !== 'mcq') throw new Error('mcq');
    const letter = ['أ', 'ب', 'ج', 'د'][b.choices.findIndex(c => c.id === 'c')];
    expect(keyOf(b)).toBe(letter);
    expect(keyOf({id: 't', type: 'tf', text: 'x', points: 1, answer: false})).toBe('خطأ');
    expect(keyOf({id: 's', type: 'short', text: 'x', points: 1, answer: ['بغداد', 'Baghdad']})).toBe('بغداد / Baghdad');
  });
});

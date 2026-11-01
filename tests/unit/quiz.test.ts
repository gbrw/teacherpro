import {describe, expect, it} from 'vitest';
import {questionSchema, quizCommandSchema, seededOrder, studentCallSchema} from '@/domain/quiz';
const ids = {workspaceId: '11111111-1111-4111-8111-111111111111', operationId: '22222222-2222-4222-8222-222222222222'};
const mcq = {
  id: 'q1',
  type: 'mcq',
  text: 'ناتج 2+2؟',
  points: 2,
  choices: [
    {id: 'a', text: '3'},
    {id: 'b', text: '4'},
  ],
  answer: 'b',
};
describe('online quizzes', () => {
  it('accepts well-formed questions and refuses broken ones', () => {
    expect(questionSchema.safeParse(mcq).success).toBe(true);
    expect(questionSchema.safeParse({...mcq, answer: 'z'}).success).toBe(false);
    expect(questionSchema.safeParse({...mcq, choices: [{id: 'a', text: '3'}]}).success).toBe(false);
    expect(questionSchema.safeParse({id: 'q2', type: 'tf', text: 'نص', points: 1, answer: 'yes'}).success).toBe(false);
    expect(questionSchema.safeParse({id: 'q3', type: 'short', text: 'نص', points: 1, answer: []}).success).toBe(false);
    expect(questionSchema.safeParse({id: 'q4', type: 'essay', text: 'نص', points: 0}).success).toBe(false);
  });
  it('refuses duplicate question ids and unknown fields', () => {
    const save = {
      ...ids,
      action: 'quiz.save',
      sectionId: ids.workspaceId,
      title: 'اختبار',
      instructions: '',
      attemptsAllowed: 1,
      shuffle: false,
      showScore: true,
    };
    expect(quizCommandSchema.safeParse({...save, questions: [mcq]}).success).toBe(true);
    expect(quizCommandSchema.safeParse({...save, questions: [mcq, mcq]}).success).toBe(false);
    expect(quizCommandSchema.safeParse({...save, questions: [mcq], token: 'x'}).success).toBe(false);
    expect(studentCallSchema.safeParse({action: 'start', name: 'ع'}).success).toBe(false);
    expect(
      studentCallSchema.safeParse({action: 'save', attemptId: ids.workspaceId, secret: 'short', answers: {}}).success
    ).toBe(false);
  });
  it('shuffles the same way for the same attempt, and keeps every item', () => {
    const items = Array.from({length: 20}, (_, i) => i);
    const a = seededOrder(items, 'attempt-1');
    expect(seededOrder(items, 'attempt-1')).toEqual(a);
    expect([...a].sort((x, y) => x - y)).toEqual(items);
    expect(seededOrder(items, 'attempt-2')).not.toEqual(a);
  });
});

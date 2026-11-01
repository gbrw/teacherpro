import {describe, expect, it} from 'vitest';
import {questionSchema, quizCommandSchema, seededOrder, studentCallSchema, transferCells} from '@/domain/quiz';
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
describe('quiz scores into the grade book', () => {
  const attempt = (enrollmentId: string | null, score: number | null) => ({
    id: Math.random().toString(),
    name: 'x',
    enrollmentId,
    student: null,
    answers: {},
    marks: {},
    score,
    maxScore: 10,
    status: 'graded' as const,
    startedAt: '',
    submittedAt: '',
    version: 1,
  });
  it("takes each student's best marked attempt, scaled to the column, and leaves unmatched and waiting ones out", () => {
    const r = transferCells(
      {attempts: [attempt('e1', 6), attempt('e1', 8), attempt('e2', 5), attempt(null, 9), attempt('e3', null)]},
      [],
      {id: 'c', maxScore: 20},
      false
    );
    expect(r.cells).toEqual([
      {enrollmentId: 'e1', columnId: 'c', score: 16, baseVersion: 0},
      {enrollmentId: 'e2', columnId: 'c', score: 10, baseVersion: 0},
    ]);
    expect(r.unmatched).toBe(1);
    expect(r.waiting).toBe(1);
  });
  it('keeps marks already in the column unless asked to replace them, using the cell version', () => {
    const cells = [{enrollmentId: 'e1', columnId: 'c', score: 12, version: 3}];
    expect(transferCells({attempts: [attempt('e1', 5)]}, cells, {id: 'c', maxScore: 20}, false)).toMatchObject({
      cells: [],
      kept: 1,
    });
    expect(transferCells({attempts: [attempt('e1', 5)]}, cells, {id: 'c', maxScore: 20}, true).cells).toEqual([
      {enrollmentId: 'e1', columnId: 'c', score: 10, baseVersion: 3},
    ]);
  });
});

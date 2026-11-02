import {describe, it, expect} from 'vitest';
import {bankToNode, emptyBranch, emptyQuestion} from '@/domain/exams';
import {bankCommandSchema, quizQuestion} from '@/domain/quiz';

const ws = '7f1c1f3e-1b0e-4a51-9a7c-2f1f8c1d2a10';
describe('paper questions in the question bank', () => {
  const paper = {
    ...emptyQuestion(),
    text: 'اقرأ ثم أجب',
    marks: 20,
    children: [{...emptyBranch(), text: 'ما معنى الصمد؟', solution: 'السيد المقصود'}],
  };
  it('comes back whole, with new ids', () => {
    const node = bankToNode({type: 'essay', text: 'x', points: 20, paper});
    expect(node.children[0]).toMatchObject({text: 'ما معنى الصمد؟', solution: 'السيد المقصود'});
    expect(node.id).not.toBe(paper.id);
    expect(node.children[0].id).not.toBe(paper.children[0].id);
  });
  it('an older bank question keeps its right answer as the model answer, with no answer lines', () => {
    expect(bankToNode({type: 'tf', text: 'الصدقة تطهر المال', points: 1, answer: true})).toMatchObject({
      kind: 'truefalse',
      solution: 'صح',
      lines: 0,
    });
    const mcq = bankToNode({
      type: 'mcq',
      text: 'أركان الإسلام',
      points: 1,
      choices: [
        {id: 'a', text: 'أربعة'},
        {id: 'b', text: 'خمسة'},
      ],
      answer: 'b',
    });
    expect(mcq).toMatchObject({solution: 'خمسة', lines: 0, options: ['أربعة', 'خمسة']});
    expect(bankToNode({type: 'essay', text: 'اشرح', points: 5}).lines).toBe(0);
  });
  it('the save command carries the paper copy, and a quiz never gets it', () => {
    const question = {id: 'q1', type: 'essay' as const, text: 'اقرأ ثم أجب', points: 20};
    const ok = bankCommandSchema.safeParse({
      workspaceId: ws,
      action: 'bank.save',
      items: [{question, stage: '', unit: '', difficulty: 'medium', paper}],
    });
    expect(ok.success).toBe(true);
    expect(quizQuestion({...question, paper})).toEqual(question);
  });
});

import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {QuizManager} from '@/components/quiz-manager';
import type {Quiz, QuizResults} from '@/domain/quiz';
export const dynamic = 'force-dynamic';
// The demo keeps quizzes in the page only; the results are a fixed example.
export default async function DemoQuizzes() {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoAcademic} = await import('@/demo/academic-fixtures');
  const academic = createDemoAcademic();
  const section = academic.sections.find(s => !s.archived)!;
  const quiz: Quiz = {
    id: '00000000-0000-4000-8000-000000000081',
    sectionId: section.id,
    subjectId: academic.subjects[0]?.id ?? null,
    title: 'اختبار قصير · الكسور',
    instructions: 'اقرأ كل سؤال جيدًا.',
    questions: [
      {
        id: 'q1',
        type: 'mcq',
        text: 'أيّ كسر يساوي النصف؟',
        points: 2,
        choices: [
          {id: 'a', text: '2/4'},
          {id: 'b', text: '1/3'},
        ],
        answer: 'a',
      },
      {id: 'q2', type: 'tf', text: '3/3 يساوي واحدًا صحيحًا', points: 1, answer: true},
      {id: 'q3', type: 'essay', text: 'اشرح كيف تجمع كسرين لهما مقام واحد.', points: 3},
    ],
    status: 'open',
    opensAt: null,
    closesAt: null,
    timeLimit: 15,
    attemptsAllowed: 1,
    shuffle: true,
    showScore: true,
    token: 'abcdef0123456789abcdef01',
    version: 2,
    createdAt: '2026-10-20T08:00:00Z',
    open: true,
    attempts: 2,
    toGrade: 1,
  };
  const results: QuizResults = {
    quiz,
    roster: [],
    attempts: [
      {
        id: '00000000-0000-4000-8000-000000000082',
        name: 'علي حسن',
        enrollmentId: null,
        student: 'علي حسن',
        answers: {q1: 'a', q2: true, q3: 'نجمع البسطين ونبقي المقام.'},
        marks: {q1: 2, q2: 1, q3: null},
        score: null,
        maxScore: 6,
        status: 'submitted',
        startedAt: '2026-10-21T08:00:00Z',
        submittedAt: '2026-10-21T08:09:00Z',
        version: 3,
      },
      {
        id: '00000000-0000-4000-8000-000000000083',
        name: 'زينب',
        enrollmentId: null,
        student: null,
        answers: {q1: 'b', q2: true},
        marks: {q1: 0, q2: 1, q3: 0},
        score: 1,
        maxScore: 6,
        status: 'graded',
        startedAt: '2026-10-21T08:01:00Z',
        submittedAt: '2026-10-21T08:12:00Z',
        version: 3,
      },
    ],
  };
  return (
    <WorkspaceShell demo name={academic.workspace.name} school={academic.workspace.schoolName}>
      <QuizManager
        workspaceId="demo"
        initial={{enabled: true, quizzes: [quiz]}}
        academic={academic}
        demo
        demoResults={results}
      />
    </WorkspaceShell>
  );
}

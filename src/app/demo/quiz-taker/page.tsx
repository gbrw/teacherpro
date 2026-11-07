import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {QuizTaker} from '@/components/quiz-taker';
export const dynamic = 'force-dynamic';
// The student's quiz screen with a sample quiz, for local checks. It talks to /api/q/demo-token, which the tests
// answer themselves; nothing here reaches a database.
export default async function DemoQuizTaker() {
  if (!(await localDemoEnabled())) notFound();
  return (
    <QuizTaker
      token="demo-token"
      quiz={{
        title: 'اختبار الجمع',
        instructions: 'اقرأ كل سؤال جيدًا.',
        open: true,
        closesAt: null,
        timeLimit: null,
        shuffle: false,
        count: 3,
        total: 5,
        school: 'مدرسة تجريبية',
        subject: 'الرياضيات',
        section: 'الأول · أ',
      }}
    />
  );
}

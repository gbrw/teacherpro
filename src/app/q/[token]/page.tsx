import {notFound} from 'next/navigation';
import type {Metadata} from 'next';
import {readiness} from '@/server/config';
import {publicQuiz} from '@/server/quiz';
import {quizToken} from '@/domain/quiz';
import {QuizTaker} from '@/components/quiz-taker';
export const dynamic = 'force-dynamic';
// A student's quiz page: public by its unguessable link, never indexed.
export const metadata: Metadata = {title: 'اختبار', robots: {index: false, follow: false}};
export default async function StudentQuiz({params}: {params: Promise<{token: string}>}) {
  const token = quizToken.safeParse((await params).token);
  if (!token.success || !readiness()) notFound();
  const quiz = await publicQuiz(token.data).catch(() => null);
  if (!quiz) notFound();
  return <QuizTaker token={token.data} quiz={quiz} />;
}

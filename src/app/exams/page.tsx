import {redirect, notFound} from 'next/navigation';
import {WorkspaceShell} from '@/components/workspace-shell';
import {ExamDesigner} from '@/components/exam-designer';
import {readiness} from '@/server/config';
import {requireActor} from '@/server/auth';
import {listWorkspaceRefs} from '@/server/workspaces';
import {getAcademic} from '@/server/academic';
import {getEntitlements} from '@/server/billing';
import {listExams} from '@/server/exams';
import {examDefaults} from '@/domain/exam-defaults';
export const dynamic = 'force-dynamic';
export default async function ExamsPage({searchParams}: {searchParams: Promise<{workspace?: string}>}) {
  if (!readiness()) redirect('/setup');
  const user = await requireActor();
  const spaces = await listWorkspaceRefs(user.id);
  if (!spaces.length) redirect('/onboarding');
  const requested = (await searchParams).workspace;
  const ws = requested ? spaces.find(s => s.id === requested) : spaces[0];
  if (!ws) notFound();
  const [academic, entitlements] = await Promise.all([getAcademic(user.id, ws.id), getEntitlements(user.id, ws.id)]);
  const enabled = entitlements.features.exam_designer === true;
  return (
    <WorkspaceShell name={ws.name} school={ws.school_name} workspaceId={ws.id}>
      <ExamDesigner
        key={ws.id}
        workspaceId={ws.id}
        enabled={enabled}
        initialExams={enabled ? await listExams(user.id, ws.id) : []}
        defaults={examDefaults(academic)}
      />
    </WorkspaceShell>
  );
}

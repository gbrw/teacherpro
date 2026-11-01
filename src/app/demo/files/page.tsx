import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {WorkspaceShell} from '@/components/workspace-shell';
import {FilesManager} from '@/components/files-manager';
import {LessonHelper} from '@/components/ai-tools';
export const dynamic = 'force-dynamic';
// The demo keeps uploads in the page only and shows a sample answer instead of calling the AI.
export default async function DemoFiles() {
  if (!(await localDemoEnabled())) notFound();
  const {createDemoAcademic} = await import('@/demo/academic-fixtures');
  const {workspace} = createDemoAcademic();
  const initial = {
    files: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        name: 'واجب الرياضيات - الأسبوع الثالث.pdf',
        mime: 'application/pdf' as const,
        size: 245_000,
        createdAt: '2026-10-05T08:00:00.000Z',
      },
    ],
    aiLeft: 20,
    aiConfigured: true,
  };
  return (
    <WorkspaceShell demo name={workspace.name} school={workspace.schoolName}>
      <FilesManager workspaceId="demo" initial={initial} demo />
      <div className="mt-6">
        <LessonHelper workspaceId="demo" subjects={['الرياضيات', 'العلوم']} demo />
      </div>
    </WorkspaceShell>
  );
}

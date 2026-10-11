import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {SettingsManager} from '@/components/settings-manager';
import {createDemoAcademic} from '@/demo/academic-fixtures';
export const dynamic = 'force-dynamic';
export default async function DemoSettingsPage() {
  if (!(await localDemoEnabled())) notFound();
  const a = createDemoAcademic();
  return (
    <SettingsManager
      demo
      members={{
        workspace: {id: a.workspace.id, name: a.workspace.name, schoolName: a.workspace.schoolName, version: 1},
        role: 'owner',
        members: [
          {profileId: '70000000-0000-4000-8000-000000000001', name: 'أحمد علي', role: 'owner', version: 1, self: true},
          {
            profileId: '70000000-0000-4000-8000-000000000002',
            name: 'سارة محمود',
            role: 'teacher',
            version: 1,
            self: false,
          },
        ],
        invitations: [],
      }}
      initial={{
        workspace: {
          id: a.workspace.id,
          name: a.workspace.name,
          schoolName: a.workspace.schoolName,
          passingScore: 50,
          secondRoundMaxSubjects: a.workspace.secondRoundMaxSubjects,
          timezone: 'Asia/Baghdad',
          version: 1,
          role: 'owner',
          editable: true,
        },
        profile: {fullName: 'أحمد علي', version: 1},
      }}
    />
  );
}

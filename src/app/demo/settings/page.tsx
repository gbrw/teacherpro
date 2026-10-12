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
      initial={{
        workspace: {
          id: a.workspace.id,
          name: a.workspace.name,
          schoolName: a.workspace.schoolName,
          passingScore: 50,
          secondRoundMaxSubjects: 0,
          principalName: '',
          exemptionEnabled: false,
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

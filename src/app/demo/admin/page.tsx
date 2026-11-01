import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {AdminManager} from '@/components/admin-manager';
import {createDemoAdmin, demoAdminSnapshot} from '@/demo/admin-fixtures';
export const dynamic = 'force-dynamic';
export default async function DemoAdmin({searchParams}: {searchParams: Promise<{tab?: string}>}) {
  if (!(await localDemoEnabled())) notFound();
  const data = createDemoAdmin();
  return (
    <AdminManager
      demoData={data}
      openFeedback={(await searchParams).tab === 'feedback'}
      initial={demoAdminSnapshot(data, 'overview')}
    />
  );
}

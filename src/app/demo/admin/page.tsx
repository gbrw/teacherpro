import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
import {AdminManager} from '@/components/admin-manager';
import {createDemoAdmin, demoAdminSnapshot} from '@/demo/admin-fixtures';
export const dynamic = 'force-dynamic';
export default async function DemoAdmin() {
  if (!(await localDemoEnabled())) notFound();
  const data = createDemoAdmin();
  return <AdminManager demoData={data} initial={demoAdminSnapshot(data, 'overview')} />;
}

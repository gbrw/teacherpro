import {notFound} from 'next/navigation';
import {localDemoEnabled} from '@/server/demo';
export const dynamic = 'force-dynamic';
export default async function DemoPage() {
  if (!(await localDemoEnabled())) notFound();
  const {DemoWorkspace} = await import('@/demo/demo-workspace');
  return <DemoWorkspace />;
}

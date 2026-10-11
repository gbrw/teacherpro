import 'server-only';
import {headers} from 'next/headers';
import {allowLocalDemo} from '@/domain/demo-access';
export async function localDemoEnabled() {
  return allowLocalDemo(
    process.env.ENABLE_LOCAL_DEMO,
    process.env.APP_URL,
    (await headers()).get('host') ?? '',
    !!process.env.VERCEL
  );
}

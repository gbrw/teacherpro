import 'server-only';
import {cookies} from 'next/headers';
import {digitsCookie, parseDigits} from '@/lib/digits';
export async function getDigits() {
  return parseDigits((await cookies()).get(digitsCookie)?.value);
}

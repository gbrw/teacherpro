'use client';
import {useEffect} from 'react';
import {usePathname} from 'next/navigation';
// The offline copy is checked against the signed-in account at most every 10 minutes (and when the connection comes
// back), not on every page: each check costs several database queries.
let lastCheck = 0;
const checkEvery = 10 * 60 * 1000;
export function LocalAccountGuard() {
  const path = usePathname();
  useEffect(() => {
    let active = true;
    async function verify(force = false) {
      if (!navigator.onLine) return;
      if (!force && Date.now() - lastCheck < checkEvery) return;
      lastCheck = Date.now();
      try {
        const {localStore, clearLocal, restrictSpaces} = await import('@/offline/store');
        const binding = await localStore.binding.get('active');
        if (!binding) return;
        const r = await fetch('/api/offline', {cache: 'no-store'});
        if (!active) return;
        if (r.status === 401 || r.status === 403) {
          await clearLocal();
          return;
        }
        if (r.ok) {
          const data = await r.json();
          if (binding.mode !== 'live' || data.actor !== binding.actor) await clearLocal();
          else
            await restrictSpaces(
              binding.actor,
              'live',
              data.spaces.map((s: {id: string}) => s.id)
            );
        }
      } catch {
        /* Offline data remains readable until identity can be verified again. */
      }
    }
    const online = () => void verify(true);
    const focus = () => void verify();
    void verify();
    window.addEventListener('online', online);
    window.addEventListener('focus', focus);
    return () => {
      active = false;
      window.removeEventListener('online', online);
      window.removeEventListener('focus', focus);
    };
  }, [path]);
  return null;
}

'use client';
import {useEffect} from 'react';
import {usePathname} from 'next/navigation';
export function LocalAccountGuard() {
  const path = usePathname();
  useEffect(() => {
    let active = true;
    async function verify() {
      if (!navigator.onLine) return;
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
    void verify();
    window.addEventListener('online', verify);
    window.addEventListener('focus', verify);
    return () => {
      active = false;
      window.removeEventListener('online', verify);
      window.removeEventListener('focus', verify);
    };
  }, [path]);
  return null;
}

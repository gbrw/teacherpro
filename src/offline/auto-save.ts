import type {ReportSnapshot} from '@/domain/reports';
import {bindActor, cacheSnapshot, clearLocal, localStore, partition, restrictSpaces} from './store';

export type OfflineInfo = {actor: string; spaces: {id: string; name: string}[]; state?: ReportSnapshot};
export class OfflineAccessError extends Error {}

async function fetchInfo(mode: 'live' | 'demo', workspace?: string): Promise<OfflineInfo> {
  const r = await fetch(
    mode === 'demo' ? '/api/offline/demo' : `/api/offline${workspace ? '?workspace=' + workspace : ''}`,
    {
      cache: 'no-store',
      credentials: 'same-origin',
    }
  );
  if ([401, 403].includes(r.status)) {
    // Signed out or access revoked: never keep student data on the device.
    await clearLocal();
    throw new OfflineAccessError('ACCESS');
  }
  if (!r.ok) throw new Error('CONNECTION');
  return r.json();
}

// Keeps a fresh copy of every workspace the account may use offline, with no button to press.
// A workspace with edits still waiting to be sent is left untouched so nothing is overwritten.
export async function refreshOfflineCopies(mode: 'live' | 'demo') {
  const info = await fetchInfo(mode);
  await bindActor(info.actor, mode);
  await restrictSpaces(
    info.actor,
    mode,
    info.spaces.map(w => w.id)
  );
  if (navigator.storage?.persist) await navigator.storage.persist().catch(() => false);
  let saved = 0;
  for (const workspace of info.spaces) {
    const key = partition(info.actor, mode, workspace.id);
    if (await localStore.queue.where('partition').equals(key).count()) continue;
    const value = await fetchInfo(mode, workspace.id);
    if (value.actor !== info.actor || !value.state) continue;
    await cacheSnapshot({
      id: key,
      actor: info.actor,
      workspaceId: workspace.id,
      mode,
      state: value.state,
      savedAt: new Date().toISOString(),
    });
    saved++;
  }
  return {info, saved};
}

const lastRunKey = 'teacherpro-offline-autosave';
// Called by the main app on every page; refreshes at most every 20 minutes and never blocks the page.
export async function backgroundOfflineSave(mode: 'live' | 'demo') {
  if (!navigator.onLine || typeof indexedDB === 'undefined') return;
  const outdated = await localStore.snapshots
    .toArray()
    .then(list => list.some(c => c.mode === 'live' && (!c.state.dated || !c.state.calendar)))
    .catch(() => false);
  try {
    const last = Number(localStorage.getItem(lastRunKey) ?? 0);
    if (!outdated && Date.now() - last < 20 * 60 * 1000) return;
  } catch {
    /* Without storage access the throttle is skipped. */
  }
  if ('serviceWorker' in navigator)
    await navigator.serviceWorker.register('/sw.js', {updateViaCache: 'none'}).catch(() => {});
  // The throttle starts only once a copy was saved, so a failed attempt (offline, busy server) is tried again on the
  // next page instead of waiting twenty minutes.
  const done = await refreshOfflineCopies(mode).then(
    () => true,
    () => false
  );
  if (done)
    try {
      localStorage.setItem(lastRunKey, String(Date.now()));
    } catch {
      /* Without storage access the throttle is skipped. */
    }
}

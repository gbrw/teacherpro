'use client';
import {useRef, useState} from 'react';
import dynamic from 'next/dynamic';
import {Loader2, Sparkles} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {LogoMark} from './logo';

const t = ar.ask;
// The chat panel (questions, voice, tables) downloads the first time the teacher opens it, not with every page.
const AskPanel = dynamic(() => import('./ask-panel').then(m => m.AskPanel), {
  loading: () => (
    <div className="grid h-full place-items-center">
      <Loader2 className="size-6 animate-spin text-primary" aria-label={t.title} />
    </div>
  ),
});
// «اسأل مسار»: a floating button in the shape of the Masar mark, on every page of the platform. It opens a chat panel:
// ask in your own words (or pick a ready question) and get a table computed from the school's data. In the demo only
// the ready questions work, run right here over the demo data.
export function AskLauncher({workspaceId, demo = false}: {workspaceId?: string; demo?: boolean}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  function show() {
    dialog.current?.showModal();
    setOpen(true);
  }
  return (
    <div className="ai-launcher">
      <button
        type="button"
        onClick={show}
        aria-label={t.open}
        title={t.title}
        aria-haspopup="dialog"
        className="ai-orb fixed end-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 grid size-14 place-items-center rounded-full bg-white shadow-xl transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-4 lg:end-6 lg:bottom-24 dark:bg-slate-900"
      >
        <LogoMark className="size-8" />
        <span className="absolute -top-1 -start-1 grid size-5 place-items-center rounded-full bg-gradient-to-br from-cyan-400 to-violet-600 text-white ring-2 ring-white dark:ring-slate-900">
          <Sparkles className="size-3" />
        </span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="ask-title"
        onClose={() => setOpen(false)}
        onClick={e => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
        className="ai-panel fixed inset-x-0 top-auto bottom-0 m-0 h-[88dvh] max-h-none w-full max-w-none overflow-hidden rounded-t-3xl border border-border bg-background p-0 text-foreground shadow-2xl lg:start-auto lg:end-6 lg:bottom-24 lg:h-[min(680px,calc(100vh-8rem))] lg:w-[440px] lg:rounded-3xl"
      >
        {open && <AskPanel workspaceId={workspaceId} demo={demo} onClose={() => dialog.current?.close()} />}
      </dialog>
    </div>
  );
}

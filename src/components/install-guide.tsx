'use client';
import {useEffect, useRef, useState} from 'react';
import {Download, Monitor, Smartphone, Tablet} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {guessPlatform, installNow, useInstallOffer, type Platform} from '@/lib/pwa';

const t = ar.installGuide;
const icons = {android: Smartphone, iphone: Tablet, windows: Monitor};
// How to put Masar on the home screen or the desktop as an app (Android, iPhone, Windows), with the browser's own
// install button when it offers one. After installing, opening it once with internet saves the copy for offline.
export function InstallGuide({variant = 'icon'}: {variant?: 'icon' | 'menu' | 'text'}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {variant === 'icon' ? (
        <button
          type="button"
          className="icon-button"
          aria-label={t.button}
          title={t.button}
          onClick={() => setOpen(true)}
        >
          <Download className="size-4" />
        </button>
      ) : variant === 'menu' ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm text-white/80 hover:bg-white/10 hover:text-white"
        >
          <Download className="size-4" />
          {t.button}
        </button>
      ) : (
        <button type="button" className="btn-secondary gap-2" onClick={() => setOpen(true)}>
          <Download className="size-4" />
          {t.button}
        </button>
      )}
      {open && <GuideDialog onClose={() => setOpen(false)} />}
    </>
  );
}
function GuideDialog({onClose}: {onClose: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [platform, setPlatform] = useState<Platform>(guessPlatform);
  const offer = useInstallOffer();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="install-title"
      className="m-auto w-[min(94vw,34rem)] rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/50"
      onCancel={onClose}
    >
      <div className="space-y-5 p-6">
        <h2 id="install-title" className="flex items-center gap-2 text-lg font-bold">
          <Download className="size-5 text-primary" />
          {t.title}
        </h2>
        <p className="text-sm leading-7 text-muted-foreground">{t.intro}</p>
        {offer && (
          <button type="button" className="btn-primary w-full gap-2" onClick={() => void installNow().then(onClose)}>
            <Download className="size-4" />
            {t.installNow}
          </button>
        )}
        <div className="flex gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label={t.device}>
          {(['android', 'iphone', 'windows'] as const).map(p => {
            const Icon = icons[p];
            return (
              <button
                key={p}
                type="button"
                role="tab"
                aria-selected={platform === p}
                onClick={() => setPlatform(p)}
                className={`flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-bold ${platform === p ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground'}`}
              >
                <Icon className="size-4" />
                {t.platforms[p]}
              </button>
            );
          })}
        </div>
        <div role="tabpanel" aria-label={t.platforms[platform]}>
          <p className="mb-3 text-sm font-semibold">{t.browser[platform]}</p>
          <ol className="space-y-3">
            {t.steps[platform].map((step, i) => (
              <li key={step} className="flex gap-3 text-sm leading-7">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  {i + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
        <p className="rounded-xl bg-sky-500/10 p-3 text-sm leading-7 text-sky-900 dark:text-sky-100">{t.after}</p>
        <button type="button" className="btn-secondary w-full" onClick={onClose}>
          {t.close}
        </button>
      </div>
    </dialog>
  );
}

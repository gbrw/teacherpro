import {ar} from '@/i18n/ar';

export const supportTelegram = 'https://t.me/MasarPlatform_bot';
// Telegram's paper plane, drawn inline (no brand asset files).
export function TelegramIcon({className = 'size-5'}: {className?: string}) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="currentColor">
      <path d="M21.9 4.3 18.7 19.4c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13.1l-4.8-1.5c-1-.3-1.1-1 .2-1.5L20.5 2.8c.9-.3 1.6.2 1.4 1.5z" />
    </svg>
  );
}
// Technical support on Telegram, always one tap away: a round button on phones and a labelled one on computers.
// Inside the platform, phones get it in the top bar instead (desktopOnly). Hidden when printing.
export function SupportButton({desktopOnly = false}: {desktopOnly?: boolean}) {
  return (
    <a
      href={supportTelegram}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={ar.support.label}
      title={ar.support.label}
      className={`fixed end-4 z-30 ${desktopOnly ? 'hidden lg:flex' : 'flex'} items-center gap-2 rounded-full bg-[#177aa9] p-3 text-white shadow-lg ring-4 ring-white/70 transition hover:scale-105 hover:bg-[#1c8cc2] focus-visible:outline-2 focus-visible:outline-offset-2 sm:px-4 print:hidden dark:ring-black/30 bottom-6 lg:end-6`}
    >
      <TelegramIcon />
      <span className="hidden text-sm font-bold sm:inline">{ar.support.short}</span>
    </a>
  );
}

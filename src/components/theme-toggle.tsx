'use client';
import {Moon, Sun} from 'lucide-react';
import {ar} from '@/i18n/ar';
export function ThemeToggle() {
  function toggle() {
    const dark = document.documentElement.classList.toggle('dark');
    try {
      localStorage.setItem('teacherpro-theme', dark ? 'dark' : 'light');
    } catch {
      /* Theme remains usable when browser storage is blocked. */
    }
  }
  return (
    <button onClick={toggle} className="icon-button" aria-label={ar.theme}>
      <Moon className="size-5 dark:hidden" />
      <Sun className="hidden size-5 dark:block" />
    </button>
  );
}

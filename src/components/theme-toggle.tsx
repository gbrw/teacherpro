'use client';
import {Moon, Sun} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {applyAppearance} from '@/lib/palette';
export function ThemeToggle() {
  function toggle() {
    applyAppearance(!document.documentElement.classList.contains('dark'));
  }
  return (
    <button onClick={toggle} className="icon-button" aria-label={ar.theme}>
      <Moon className="size-5 dark:hidden" />
      <Sun className="hidden size-5 dark:block" />
    </button>
  );
}

'use client';
import {useState} from 'react';
import {BookOpenText, Loader2, NotebookPen, X} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {MAX_VERSES, surahs, type QuranRange, type QuranVerse} from '@/domain/quran';

const t = ar.examTools.quranPicker;
const btn =
  'flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold hover:bg-muted disabled:opacity-40';

// Pick a surah and verses «من … إلى …»; the text comes from /api/quran. «اعرض الآيات» puts them on the paper;
// «سؤال حفظ» writes «اكتب من قوله تعالى … إلى قوله تعالى …» and keeps the verses as the model answer.
export function QuranPicker({
  label,
  onVerses,
  onMemorize,
  onClose,
}: {
  label: string;
  onVerses: (verses: QuranVerse[], range: QuranRange) => void;
  onMemorize: (verses: QuranVerse[], range: QuranRange) => void;
  onClose: () => void;
}) {
  const [surah, setSurah] = useState(112),
    [from, setFrom] = useState(1),
    [to, setTo] = useState(4),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const count = surahs[surah - 1][1];
  const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.trunc(n) || lo));
  const valid = from >= 1 && to >= from && to <= count && to - from < MAX_VERSES;
  async function load(then: typeof onVerses) {
    setBusy(true);
    setError('');
    try {
      const r = await fetch(`/api/quran?${new URLSearchParams({surah: `${surah}`, from: `${from}`, to: `${to}`})}`);
      if (!r.ok) throw new Error();
      const {verses} = (await r.json()) as {verses: QuranVerse[]};
      then(verses, {surah, from, to});
      onClose();
    } catch {
      setError(t.error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="rounded-xl border border-primary/25 bg-primary/5 p-2.5"
      role="group"
      aria-label={`${t.title}: ${label}`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <b className="text-xs text-primary">{t.title}</b>
        <button
          type="button"
          className="grid size-8 place-items-center rounded-lg border border-border bg-card hover:bg-muted"
          aria-label={`${ar.examTools.remove}: ${t.title}`}
          onClick={onClose}
        >
          <X className="size-3.5" />
        </button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="field min-w-40 flex-1">
          <span className="text-xs">{t.surah}</span>
          <select
            className="control !min-h-9 !py-1 text-sm"
            aria-label={`${t.surah}: ${label}`}
            value={surah}
            onChange={e => {
              const s = Number(e.target.value);
              setSurah(s);
              setFrom(1);
              setTo(Math.min(surahs[s - 1][1], 5));
            }}
          >
            {surahs.map(([name, verses], i) => (
              <option key={name} value={i + 1}>
                {i + 1}. {name} ({verses})
              </option>
            ))}
          </select>
        </label>
        <label className="field w-20">
          <span className="text-xs">{t.from}</span>
          <input
            type="number"
            min={1}
            max={count}
            className="control !min-h-9 !px-2 !py-1 text-sm"
            aria-label={`${t.from}: ${label}`}
            value={from}
            onChange={e => {
              const f = clamp(Number(e.target.value), 1, count);
              setFrom(f);
              if (to < f) setTo(f);
            }}
          />
        </label>
        <label className="field w-20">
          <span className="text-xs">{t.to}</span>
          <input
            type="number"
            min={from}
            max={count}
            className="control !min-h-9 !px-2 !py-1 text-sm"
            aria-label={`${t.to}: ${label}`}
            value={to}
            onChange={e => setTo(clamp(Number(e.target.value), 1, count))}
          />
        </label>
      </div>
      {!valid && <p className="mt-1 text-xs text-red-700 dark:text-red-300">{t.range(MAX_VERSES)}</p>}
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" className={btn} disabled={!valid || busy} onClick={() => void load(onVerses)}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <BookOpenText className="size-4" />}
          {t.show}
        </button>
        <button type="button" className={btn} disabled={!valid || busy} onClick={() => void load(onMemorize)}>
          <NotebookPen className="size-4" />
          {t.memorize}
        </button>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">{t.hint}</p>
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}

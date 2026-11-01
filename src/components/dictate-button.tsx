'use client';
import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {Mic, Square} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {canListen, listen} from '@/lib/voice';

const t = ar.dictate;
// A microphone beside a text field: the teacher speaks and the words are added to the field (Arabic, the browser's own
// speech recognition; nothing is recorded or sent by Masar). Hidden where the browser cannot listen.
export function DictateButton({label, onText}: {label: string; onText: (text: string) => void}) {
  // Known only in the browser; the server renders no button.
  const supported = useSyncExternalStore(
    () => () => {},
    canListen,
    () => false
  );
  const [listening, setListening] = useState(false),
    [heard, setHeard] = useState(''),
    [error, setError] = useState('');
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  if (!supported) return null;
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        className={`icon-button ${listening ? 'border-red-500! bg-red-500/10 text-red-600' : ''}`}
        aria-label={listening ? t.stop : `${t.speak}: ${label}`}
        aria-pressed={listening}
        title={listening ? t.stop : t.speak}
        onClick={() => {
          if (listening) {
            stop.current?.();
            return;
          }
          setError('');
          setHeard('');
          setListening(true);
          stop.current = listen({
            onText: setHeard,
            onDone: text => {
              setListening(false);
              setHeard('');
              if (text) onText(text);
              else setError(t.nothing);
            },
            onError: reason => {
              setListening(false);
              setHeard('');
              setError(reason === 'denied' ? t.denied : t.failed);
            },
          });
        }}
      >
        {listening ? <Square className="size-4" /> : <Mic className="size-4" />}
      </button>
      {(heard || error) && (
        <span
          role={error ? 'alert' : 'status'}
          className={`max-w-56 text-xs ${error ? 'text-red-600' : 'text-muted-foreground'}`}
        >
          {error || heard}
        </span>
      )}
    </span>
  );
}
// Adds dictated words to what is already written.
export const appendText = (current: string, spoken: string) =>
  current.trim() ? `${current.trimEnd()} ${spoken}` : spoken;

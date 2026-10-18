'use client';
// Speaking to «اسأل مسار» and hearing its answers, with what the browser offers (Web Speech API): Chrome, Edge and
// Safari on phones and computers. Nothing is recorded or sent anywhere by this file; recognition is the browser's own.
export type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult:
    | ((e: {results: ArrayLike<ArrayLike<{transcript: string}> & {isFinal: boolean}>; resultIndex: number}) => void)
    | null;
  onerror: ((e: {error: string}) => void) | null;
  onend: (() => void) | null;
};
export const speechInput = () =>
  typeof window === 'undefined'
    ? undefined
    : ((window as unknown as {SpeechRecognition?: new () => Recognition}).SpeechRecognition ??
      (window as unknown as {webkitSpeechRecognition?: new () => Recognition}).webkitSpeechRecognition);
export const canListen = () => !!speechInput();
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

// Listens to one question in Arabic (Iraqi first). `onText` gets the words as they come; `onDone` the final question
// (empty when nothing was heard), `onError` a reason: 'denied' (microphone not allowed) or 'failed'.
export function listen(handlers: {
  onText: (text: string) => void;
  onDone: (text: string) => void;
  onError: (reason: 'denied' | 'failed') => void;
}) {
  const Speech = speechInput();
  if (!Speech) {
    handlers.onError('failed');
    return () => {};
  }
  const r = new Speech();
  r.lang = 'ar-IQ';
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  let text = '';
  let failed = false;
  r.onresult = e => {
    let all = '';
    for (let k = 0; k < e.results.length; k++) all += e.results[k][0].transcript;
    text = all.trim();
    handlers.onText(text);
  };
  r.onerror = e => {
    failed = true;
    if (e.error === 'no-speech' || e.error === 'aborted') handlers.onDone('');
    else handlers.onError(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'denied' : 'failed');
  };
  r.onend = () => {
    if (!failed) handlers.onDone(text);
  };
  r.start();
  return () => r.stop();
}

// Reads a short answer aloud with an Arabic voice; does nothing when the device has none.
let arabic: SpeechSynthesisVoice | null | undefined;
function arabicVoice() {
  if (!canSpeak()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  arabic =
    voices.find(v => v.lang === 'ar-IQ') ??
    voices.find(v => v.lang.startsWith('ar') && /google|natural|online/i.test(v.name)) ??
    voices.find(v => v.lang.startsWith('ar')) ??
    null;
  return arabic;
}
if (canSpeak()) window.speechSynthesis.addEventListener?.('voiceschanged', () => arabicVoice());
export const hasArabicVoice = () => (arabic === undefined ? arabicVoice() : arabic) !== null;
export function speak(text: string, onEnd?: () => void) {
  stopSpeaking();
  const voice = arabic ?? arabicVoice();
  if (!voice || !text.trim()) {
    onEnd?.();
    return false;
  }
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = voice.lang;
    u.rate = 1;
    u.onend = () => onEnd?.();
    u.onerror = () => onEnd?.();
    try {
      u.voice = voice;
    } catch {
      /* The language alone still picks an Arabic voice. */
    }
    window.speechSynthesis.speak(u);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}
export function stopSpeaking() {
  if (canSpeak()) window.speechSynthesis.cancel();
}

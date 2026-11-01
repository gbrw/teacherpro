'use client';
import {MarkdownText} from './markdown-text';
import {plainMarkdown} from '@/lib/markdown';
import {useRef, useState} from 'react';
import {
  Copy,
  Eye,
  FileImage,
  FileText,
  FolderOpen,
  HelpCircle,
  ListChecks,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {FilePreview} from './file-preview';
import {fileTypes, maxFileSize, type AiKind, type FileMime, type TeacherFile} from '@/domain/files';

const t = ar.filesPage;
// aiAllowed: the plan includes AI (PRO, or a trial from before the 2026-11 plans); missing means allowed (demo).
type State = {files: TeacherFile[]; aiLeft: number; aiConfigured: boolean; aiAllowed?: boolean};
const size = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
// «ملفاتي»: the teacher's own teaching files, with an AI helper that summarizes a file, solves homework in it, or
// answers a question about it (twenty answers per school per day).
export function FilesManager({
  workspaceId,
  initial,
  demo = false,
}: {
  workspaceId: string;
  initial: State;
  demo?: boolean;
}) {
  const [state, setState] = useState(initial);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState<{file: string; kind: AiKind; text: string} | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const [viewing, setViewing] = useState<TeacherFile | null>(null);
  // The demo keeps uploaded files in the page so they can still be previewed.
  const demoFiles = useRef(new Map<string, Blob>());
  const shown = state.files.filter(f => f.name.toLowerCase().includes(query.trim().toLowerCase()));
  const message = (code: string) => (t.errors as Record<string, string>)[code] ?? t.errors.default;
  async function reload() {
    const r = await fetch(`/api/files?workspace=${workspaceId}`, {cache: 'no-store'});
    if (r.ok) setState(await r.json());
  }
  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setError('');
    for (const file of Array.from(list)) {
      if (!(file.type in fileTypes)) {
        setError(t.errors.TYPE);
        continue;
      }
      if (file.size > maxFileSize) {
        setError(t.errors.SIZE);
        continue;
      }
      setBusy(t.uploading(file.name));
      try {
        if (demo) {
          const id = crypto.randomUUID();
          demoFiles.current.set(id, file);
          setState(s => ({
            ...s,
            files: [
              {id, name: file.name, mime: file.type as FileMime, size: file.size, createdAt: new Date().toISOString()},
              ...s.files,
            ],
          }));
          continue;
        }
        const link = await fetch('/api/files', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({action: 'upload-url', workspaceId}),
        });
        if (!link.ok) throw new Error((await link.json().catch(() => ({}))).error?.code ?? 'UPLOAD');
        const {path, url} = (await link.json()) as {path: string; url: string};
        const put = await fetch(url, {
          method: 'PUT',
          headers: {'Content-Type': file.type, 'x-upsert': 'false'},
          body: file,
        });
        if (!put.ok) throw new Error('UPLOAD');
        const r = await fetch('/api/files', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            action: 'register',
            workspaceId,
            path,
            name: file.name,
            mime: file.type,
            size: file.size,
          }),
        });
        if (!r.ok) throw new Error((await r.json()).error?.code ?? 'default');
      } catch (e) {
        setError(message(e instanceof Error ? e.message : ''));
      }
    }
    setBusy('');
    if (input.current) input.current.value = '';
    if (!demo) await reload();
  }
  // The file's bytes for the in-app preview: from the page in the demo, otherwise through a short-lived private link.
  async function load(file: TeacherFile) {
    if (demo) {
      const blob = demoFiles.current.get(file.id);
      if (!blob) throw new Error('DEMO');
      return blob;
    }
    const r = await fetch(`/api/files?workspace=${workspaceId}&open=${file.id}`, {cache: 'no-store'});
    if (!r.ok) throw new Error('OPEN');
    const bytes = await fetch((await r.json()).url as string);
    if (!bytes.ok) throw new Error('OPEN');
    return bytes.blob();
  }
  async function remove(file: TeacherFile) {
    if (!window.confirm(t.removeConfirm(file.name))) return;
    setError('');
    if (demo) {
      setState(s => ({...s, files: s.files.filter(f => f.id !== file.id)}));
      return;
    }
    setBusy(t.removing);
    const r = await fetch('/api/files', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({action: 'delete', workspaceId, fileId: file.id}),
    });
    setBusy('');
    if (!r.ok) setError(message((await r.json()).error?.code ?? ''));
    else await reload();
  }
  async function ask(file: TeacherFile, kind: AiKind, text = '') {
    setError('');
    setAnswer(null);
    if (demo) {
      setAnswer({file: file.name, kind, text: t.demoAnswer});
      return;
    }
    setBusy(t.thinking);
    try {
      const r = await fetch('/api/files/ai', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({workspaceId, fileId: file.id, kind, question: text}),
      });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error?.code ?? 'default');
      setAnswer({file: file.name, kind, text: body.answer});
      setState(s => ({...s, aiLeft: body.aiLeft}));
      setAsking(null);
      setQuestion('');
    } catch (e) {
      setError(message(e instanceof Error ? e.message : ''));
    } finally {
      setBusy('');
    }
  }
  const aiPlan = demo || state.aiAllowed !== false;
  const aiReady = demo || (aiPlan && state.aiConfigured && state.aiLeft > 0);
  return (
    <div className="space-y-5">
      {demo && <p className="demo-banner">{ar.demoNotice}</p>}
      {viewing && (
        <FilePreview key={viewing.id} file={viewing} load={() => load(viewing)} onClose={() => setViewing(null)} />
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <FolderOpen className="size-7 text-primary" />
            {t.title}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{t.hint}</p>
        </div>
        <p className="flex items-center gap-1.5 rounded-full bg-violet-500/10 px-3 py-1.5 text-xs font-bold text-violet-700 dark:text-violet-300">
          <Sparkles className="size-4" />
          {!aiPlan ? t.aiPro : state.aiConfigured || demo ? t.aiLeft(state.aiLeft) : t.aiOff}
        </p>
      </div>
      <label
        className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border bg-card p-6 text-center hover:border-primary hover:bg-primary/5"
        onDragOver={e => e.preventDefault()}
        onDrop={e => {
          e.preventDefault();
          void upload(e.dataTransfer.files);
        }}
      >
        <Upload className="size-8 text-primary" />
        <b>{t.upload}</b>
        <span className="text-xs text-muted-foreground">{t.uploadHint}</span>
        <input
          ref={input}
          type="file"
          multiple
          className="sr-only"
          accept={Object.keys(fileTypes).join(',')}
          aria-label={t.upload}
          onChange={e => void upload(e.target.files)}
        />
      </label>
      {busy && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {busy}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      {answer && (
        <section className="rounded-2xl border border-violet-500/30 bg-violet-500/5 p-5" aria-labelledby="ai-answer">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="ai-answer" className="flex items-center gap-2 font-bold">
              <Sparkles className="size-5 text-violet-600 dark:text-violet-300" />
              {t.kinds[answer.kind]} · <span className="font-normal">{answer.file}</span>
            </h2>
            <button
              className="btn-secondary gap-1"
              onClick={() => void navigator.clipboard?.writeText(plainMarkdown(answer.text))}
            >
              <Copy className="size-4" />
              {t.copy}
            </button>
          </div>
          <MarkdownText text={answer.text} className="mt-3" />
          <p className="mt-3 text-xs text-muted-foreground">{t.aiNote}</p>
        </section>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          className="control pr-9"
          placeholder={t.search}
          aria-label={t.search}
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </div>
      {!shown.length ? (
        <p className="panel p-6 text-sm">{state.files.length ? t.noMatch : t.empty}</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {shown.map(f => {
            const Icon = f.mime.startsWith('image/') ? FileImage : FileText;
            return (
              <li key={f.id} className="panel space-y-3 p-4">
                <div className="flex items-start gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold" title={f.name}>
                      {f.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {fileTypes[f.mime]} · {size(f.size)} · {new Date(f.createdAt).toLocaleDateString('ar-IQ')}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button className="btn-secondary gap-1" onClick={() => setViewing(f)} disabled={!!busy}>
                    <Eye className="size-4" />
                    {t.open}
                  </button>
                  <button
                    className="btn-secondary gap-1"
                    disabled={!!busy || !aiReady}
                    onClick={() => void ask(f, 'summary')}
                  >
                    <ListChecks className="size-4" />
                    {t.kinds.summary}
                  </button>
                  <button
                    className="btn-secondary gap-1"
                    disabled={!!busy || !aiReady}
                    onClick={() => void ask(f, 'solve')}
                  >
                    <Sparkles className="size-4" />
                    {t.kinds.solve}
                  </button>
                  <button
                    className="btn-secondary gap-1"
                    disabled={!!busy || !aiReady}
                    onClick={() => setAsking(asking === f.id ? null : f.id)}
                  >
                    <HelpCircle className="size-4" />
                    {t.kinds.ask}
                  </button>
                  <button
                    className="btn-secondary gap-1 text-red-600 dark:text-red-300"
                    disabled={!!busy}
                    aria-label={t.remove(f.name)}
                    onClick={() => void remove(f)}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
                {asking === f.id && (
                  <form
                    className="flex gap-2"
                    onSubmit={e => {
                      e.preventDefault();
                      void ask(f, 'ask', question);
                    }}
                  >
                    <input
                      className="control flex-1"
                      placeholder={t.questionHint}
                      aria-label={t.question}
                      value={question}
                      minLength={3}
                      maxLength={1000}
                      required
                      onChange={e => setQuestion(e.target.value)}
                    />
                    <button className="btn-primary" disabled={!!busy}>
                      {t.send}
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

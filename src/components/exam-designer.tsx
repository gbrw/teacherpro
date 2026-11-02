'use client';
import {RichEditor} from './rich-editor';
import {appendPlain, plainText} from '@/lib/rich-text';
import {AlignCenter, AlignLeft, AlignRight, Library, Printer} from 'lucide-react';
import {useApple} from '@/lib/device';
import {printElement} from '@/lib/print';
import Link from 'next/link';
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  FileDown,
  ImageDown,
  ImagePlus,
  Lock,
  Mic,
  PenLine,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  branchLabel,
  examNumber,
  itemSuffixes,
  paperDigits,
  questionSuffixes,
  emptyBranch,
  emptyPoint,
  emptyQuestion,
  bankToNode,
  examDocumentSchema,
  examFonts,
  fontNames,
  kindNames,
  newExam,
  newId,
  pointLabel,
  questionKinds,
  questionLabel,
  totalMarks,
  examWarnings,
  paperSubject,
  detectSubject,
  subjectFigures,
  subjectSections,
  subjectKinds,
  subjectNames,
  subjectTools,
  subjectTables,
  subjectSymbols,
  examTypes,
  headerSubject,
  withHeaderSubject,
  type ExamDocument,
  type ExamNode,
  type ExamQuestion,
  type ExamRecord,
  type ExamStyle,
  type ExamSummary,
  type ExamTool,
  type FigureType,
  type QuestionKind,
  type SubjectKind,
} from '@/domain/exams';
import {suggestTestName} from '@/domain/test-name';
import {ExamPaper} from './exam-paper';
import {PaperRibbon, type PaperEditing} from './paper-edit';
import {EquationDialog, NodeTools, PrintCheck} from './exam-tools';
import {useDigits} from './digits-provider';
import {ar} from '@/i18n/ar';
import {teacherSubjectKinds} from '@/domain/exam-defaults';
import {draftsFor, dropDraft, findDraft, isOffline, keepDraft, uploadDrafts} from '@/lib/exam-drafts';
import dynamic from 'next/dynamic';
// The question bank opens from its fold, and saving to it from a question.
const QuestionBank = dynamic(() => import('./question-bank').then(m => m.QuestionBank));
const SaveExamQuestion = dynamic(() => import('./question-bank').then(m => m.SaveExamQuestion));

type Defaults = {
  school: string;
  year: string;
  classes: string[];
  subjects: string[];
  // Optional so saved demo defaults keep working.
  subjectRefs?: {id: string; name: string}[];
  classSubjects?: Record<string, string[]>;
};
type Props = {workspaceId: string; demo?: boolean; enabled: boolean; initialExams: ExamSummary[]; defaults: Defaults};
const demoKey = 'masar-demo-exams';
const day = (v: string) =>
  new Date(v).toLocaleString('ar-IQ', {timeZone: 'Asia/Baghdad', dateStyle: 'medium', timeStyle: 'short'});
const btn =
  'flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm hover:bg-muted disabled:opacity-40';
const iconBtn =
  'grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-card hover:bg-muted disabled:opacity-30';

// Demo pages keep exams in this browser only.
function readDemo(): ExamRecord[] {
  try {
    const raw = JSON.parse(localStorage.getItem(demoKey) ?? '[]') as ExamRecord[];
    return raw.flatMap(r => {
      const document = examDocumentSchema.safeParse(r.document);
      return document.success ? [{...r, document: document.data}] : [];
    });
  } catch {
    return [];
  }
}
function writeDemo(list: ExamRecord[]) {
  try {
    localStorage.setItem(demoKey, JSON.stringify(list));
  } catch {
    /* Storage may be blocked; the exam stays on screen. */
  }
}
async function api(body: unknown) {
  const r = await fetch('/api/exams', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error?.code ?? 'SERVICE_UNAVAILABLE');
  return data.result as {id: string; version: number; updatedAt: string};
}
const errorText = (code: string) =>
  ({
    FEATURE_NOT_ENABLED: ar.examFeatureLocked,
    SUBSCRIPTION_READ_ONLY: ar.readOnly,
    VERSION_CONFLICT: ar.examConflict,
    ENTITLEMENT_LIMIT: ar.examLimit,
  })[code] ?? ar.examSaveError;

export function ExamDesigner({workspaceId, demo = false, enabled, initialExams, defaults}: Props) {
  const [exams, setExams] = useState<ExamSummary[]>(initialExams);
  // Exams written without internet, kept on this device until they are uploaded.
  const [drafts, setDrafts] = useState<string[]>([]);
  useEffect(() => {
    if (demo) return;
    const refresh = async () => {
      if (navigator.onLine && draftsFor(workspaceId).length) {
        const uploaded = await uploadDrafts(workspaceId, api, ar.examDeviceCopy);
        if (uploaded) {
          const r = await fetch(`/api/exams?workspace=${workspaceId}`, {cache: 'no-store'}).catch(() => null);
          const list = r?.ok ? ((await r.json()).exams as ExamSummary[] | undefined) : undefined;
          if (list) setExams(list);
        }
      }
      const local = draftsFor(workspaceId);
      setDrafts(local.map(d => d.id));
      setExams(list => [
        ...local.map(d => ({id: d.id, title: d.title, version: d.version, updatedAt: d.updatedAt})),
        ...list.filter(e => !local.some(d => d.id === e.id)),
      ]);
    };
    void refresh();
    window.addEventListener('online', refresh);
    return () => window.removeEventListener('online', refresh);
  }, [demo, workspaceId]);
  const [open, setOpen] = useState<ExamRecord | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // The demo list lives in this browser; it is read once after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (demo) setExams(readDemo().map(r => ({id: r.id, title: r.title, version: r.version, updatedAt: r.updatedAt})));
  }, [demo]);
  if (!enabled)
    return (
      <div className="space-y-6">
        <Head />
        <div className="panel flex flex-col items-start gap-4 p-6 sm:p-8">
          <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
            <Lock className="size-5" />
          </span>
          <h2 className="text-lg font-bold">{ar.examLockedTitle}</h2>
          <p className="max-w-xl text-sm leading-7 text-muted-foreground">{ar.examFeatureLocked}</p>
          <Link href={`/subscription?workspace=${workspaceId}`} className="btn-primary">
            {ar.examUpgrade}
          </Link>
        </div>
      </div>
    );
  async function create(document: ExamDocument, title: string) {
    setBusy(true);
    setError('');
    try {
      if (demo) {
        const record: ExamRecord = {
          id: crypto.randomUUID(),
          title,
          document,
          version: 1,
          updatedAt: new Date().toISOString(),
        };
        writeDemo([record, ...readDemo()]);
        setOpen(record);
        return;
      }
      const r = await api({action: 'create', workspaceId, title, document});
      setOpen({id: r.id, title, document, version: r.version, updatedAt: r.updatedAt});
    } catch (e) {
      if (isOffline(e)) {
        // No internet: the new exam is written on this device and uploaded later.
        const record: ExamRecord = {
          id: crypto.randomUUID(),
          title,
          document,
          version: 1,
          updatedAt: new Date().toISOString(),
        };
        keepDraft({...record, workspaceId, baseVersion: null});
        setDrafts(list => [record.id, ...list]);
        setOpen(record);
        return;
      }
      setError(errorText(e instanceof Error ? e.message : ''));
    } finally {
      setBusy(false);
    }
  }
  async function load(id: string) {
    setBusy(true);
    setError('');
    try {
      if (demo) {
        const record = readDemo().find(r => r.id === id);
        if (!record) throw new Error('NOT_FOUND');
        setOpen(record);
        return;
      }
      const draft = findDraft(workspaceId, id);
      if (draft) {
        setOpen(draft);
        return;
      }
      const r = await fetch(`/api/exams?workspace=${workspaceId}&id=${id}`, {cache: 'no-store'});
      if (!r.ok) throw new Error();
      setOpen((await r.json()).exam);
    } catch {
      setError(ar.examLoadError);
    } finally {
      setBusy(false);
    }
  }
  async function duplicate(id: string) {
    const source = demo ? readDemo().find(r => r.id === id) : null;
    let record = source;
    if (!demo) {
      const r = await fetch(`/api/exams?workspace=${workspaceId}&id=${id}`, {cache: 'no-store'});
      if (r.ok) record = (await r.json()).exam;
    }
    if (record) await create(record.document, `${record.title} (${ar.examCopy})`.slice(0, 150));
  }
  async function remove(e: ExamSummary) {
    if (!confirm(ar.examDeleteConfirm.replace('{title}', e.title))) return;
    setError('');
    try {
      if (demo) writeDemo(readDemo().filter(r => r.id !== e.id));
      else if (findDraft(workspaceId, e.id)?.baseVersion === null) dropDraft(e.id);
      else {
        await api({action: 'delete', workspaceId, examId: e.id, version: e.version});
        dropDraft(e.id);
      }
      setExams(list => list.filter(x => x.id !== e.id));
    } catch (err) {
      setError(errorText(err instanceof Error ? err.message : ''));
    }
  }
  if (open)
    return (
      <ExamEditor
        key={open.id}
        record={open}
        workspaceId={workspaceId}
        demo={demo}
        defaults={defaults}
        onClose={summary => {
          setExams(list => [summary, ...list.filter(x => x.id !== summary.id)]);
          if (!demo) setDrafts(draftsFor(workspaceId).map(d => d.id));
          setOpen(null);
        }}
      />
    );
  return (
    <div className="space-y-6">
      <Head />
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="btn-primary"
          disabled={busy}
          onClick={() =>
            create(
              newExam({
                school: defaults.school,
                className: defaults.classes[0] ?? '',
                subject: defaults.subjects[0] ?? '',
                year: defaults.year,
              }),
              suggestTestName({subject: defaults.subjects[0], className: defaults.classes[0], kind: 'امتحان'})
            )
          }
        >
          <Plus className="size-4" />
          {ar.examNew}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {!exams.length ? (
        <p className="panel p-8 text-center text-sm text-muted-foreground">{ar.examEmpty}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {exams.map(e => (
            <li key={e.id} className="panel flex flex-col gap-3 p-5">
              <button type="button" className="text-start" onClick={() => load(e.id)} disabled={busy}>
                <h2 className="font-bold">{e.title}</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {ar.examUpdated} {day(e.updatedAt)}
                </p>
                {drafts.includes(e.id) && (
                  <p className="mt-2 inline-block rounded-full bg-warning/10 px-2 py-0.5 text-xs text-warning">
                    {ar.examOnDevice}
                  </p>
                )}
              </button>
              <div className="mt-auto flex flex-wrap gap-2">
                <button type="button" className={btn} onClick={() => load(e.id)} disabled={busy}>
                  {ar.examOpen}
                </button>
                <button type="button" className={btn} onClick={() => duplicate(e.id)} disabled={busy}>
                  <Copy className="size-4" />
                  {ar.examDuplicate}
                </button>
                <button
                  type="button"
                  className={btn}
                  aria-label={`${ar.examDelete}: ${e.title}`}
                  onClick={() => remove(e)}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
function Head() {
  return (
    <div>
      <h1 className="text-2xl font-bold">{ar.exams}</h1>
      <p className="mt-2 text-sm leading-7 text-muted-foreground">{ar.examsDescription}</p>
    </div>
  );
}

// ---------- Editor ----------
type Path = number[]; // [question] | [question, branch] | [question, branch, point]
function getNode(doc: ExamDocument, path: Path): ExamNode {
  let n: ExamNode = doc.questions[path[0]];
  for (const i of path.slice(1)) n = (n as {children: ExamNode[]}).children[i];
  return n;
}
// Returns a copy of the document with the list holding `path` changed by `fn`.
function editList(doc: ExamDocument, parent: Path, fn: (list: ExamNode[]) => ExamNode[]): ExamDocument {
  if (!parent.length) return {...doc, questions: fn(doc.questions) as ExamDocument['questions']};
  const copy = structuredClone(doc);
  const owner = getNode(copy, parent) as {children: ExamNode[]};
  owner.children = fn(owner.children);
  return copy;
}
const fresh = (n: ExamNode): ExamNode =>
  ({
    ...structuredClone(n),
    id: newId(),
    ...('children' in n ? {children: (n.children as ExamNode[]).map(fresh)} : {}),
  }) as ExamNode;

function ExamEditor({
  record,
  workspaceId,
  demo,
  defaults,
  onClose,
}: {
  record: ExamRecord;
  workspaceId: string;
  demo: boolean;
  defaults: Defaults;
  onClose: (summary: ExamSummary) => void;
}) {
  const [doc, setDoc] = useState(record.document);
  const [title, setTitle] = useState(record.title);
  const [version, setVersion] = useState(record.version);
  const [updatedAt, setUpdatedAt] = useState(record.updatedAt);
  const [past, setPast] = useState<ExamDocument[]>([]);
  const [future, setFuture] = useState<ExamDocument[]>([]);
  const [status, setStatus] = useState<'saved' | 'pending' | 'saving' | 'error'>('saved');
  const [onDevice, setOnDevice] = useState(() => !demo && !!findDraft(workspaceId, record.id));
  const [error, setError] = useState('');
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [exporting, setExporting] = useState(false);
  const lastPush = useRef(0);
  const saved = useRef({doc: record.document, title: record.title});
  // Every change is undoable; quick successive keystrokes count as one step.
  const change = useCallback((next: ExamDocument | ((d: ExamDocument) => ExamDocument)) => {
    setDoc(d => {
      const value = typeof next === 'function' ? next(d) : next;
      if (Date.now() - lastPush.current > 800) setPast(p => [...p.slice(-49), d]);
      lastPush.current = Date.now();
      setFuture([]);
      return value;
    });
    setStatus('pending');
  }, []);
  const undo = () => {
    if (!past.length) return;
    setFuture(f => [doc, ...f]);
    setDoc(past.at(-1)!);
    setPast(p => p.slice(0, -1));
    lastPush.current = 0;
    setStatus('pending');
  };
  const redo = () => {
    if (!future.length) return;
    setPast(p => [...p, doc]);
    setDoc(future[0]);
    setFuture(f => f.slice(1));
    lastPush.current = 0;
    setStatus('pending');
  };
  // Autosave a moment after the last change.
  useEffect(() => {
    if (status !== 'pending') return;
    const t = setTimeout(async () => {
      const name = title.trim() || ar.examNewTitle;
      setStatus('saving');
      try {
        if (demo) {
          const now = new Date().toISOString();
          writeDemo(
            readDemo().map(r =>
              r.id === record.id ? {...r, title: name, document: doc, version: r.version + 1, updatedAt: now} : r
            )
          );
          setUpdatedAt(now);
        } else {
          const draft = findDraft(workspaceId, record.id);
          const keep = () => {
            const now = new Date().toISOString();
            keepDraft({
              id: record.id,
              workspaceId,
              title: name,
              document: doc,
              version,
              updatedAt: now,
              baseVersion: draft ? draft.baseVersion : version,
            });
            setUpdatedAt(now);
            setOnDevice(true);
          };
          if (draft || !navigator.onLine) keep();
          else
            try {
              const r = await api({
                action: 'update',
                workspaceId,
                examId: record.id,
                version,
                title: name,
                document: doc,
              });
              setVersion(r.version);
              setUpdatedAt(r.updatedAt);
            } catch (e) {
              if (!isOffline(e)) throw e;
              keep();
            }
        }
        saved.current = {doc, title: name};
        setStatus('saved');
        setError('');
      } catch (e) {
        setStatus('error');
        setError(errorText(e instanceof Error ? e.message : ''));
      }
    }, 1500);
    return () => clearTimeout(t);
  }, [status, doc, title, demo, record.id, version, workspaceId]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (status !== 'saved') e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status]);
  const setStyle = useCallback(
    (patch: Partial<ExamStyle>) => change(d => ({...d, style: {...d.style, ...patch}})),
    [change]
  );
  const setHeader = useCallback(
    (patch: Partial<ExamDocument['header']>) => change(d => ({...d, header: {...d.header, ...patch}})),
    [change]
  );
  // Deleting asks nothing: a short notice offers to undo it instead.
  const [removed, setRemoved] = useState(0);
  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(0), 7000);
    return () => clearTimeout(timer);
  }, [removed]);
  // The paper header starts folded once it has text (a new paper is filled from the teacher's school and subjects);
  // the subject and the kind of paper stay above it.
  const [headerOpen] = useState(() => ![doc.header.right, doc.header.center, doc.header.left].some(z => z.trim()));
  // The same functions on every render, so a question card redraws only when its own question changed (memo below):
  // with every card redrawn, a keystroke on a full paper took about half a second on an ordinary phone.
  const ops: Ops = useMemo(() => {
    // Adding, deleting, moving and copying are each their own undo step (never merged with typing just before).
    const step: typeof change = next => {
      lastPush.current = 0;
      change(next);
    };
    return {
      update: (path, patch) =>
        change(d =>
          editList(d, path.slice(0, -1), list =>
            list.map((n, i) => (i === path.at(-1) ? ({...n, ...patch} as ExamNode) : n))
          )
        ),
      add: (parent, node) => step(d => editList(d, parent, list => [...list, node])),
      removeAt: path => {
        step(d => editList(d, path.slice(0, -1), list => list.filter((_, i) => i !== path.at(-1))));
        // A count, so a second delete shows the notice for its full time again.
        setRemoved(n => n + 1);
      },
      move: (path, by) =>
        step(d =>
          editList(d, path.slice(0, -1), list => {
            const i = path.at(-1)!,
              j = i + by;
            if (j < 0 || j >= list.length) return list;
            const copy = [...list];
            [copy[i], copy[j]] = [copy[j], copy[i]];
            return copy;
          })
        ),
      duplicate: path =>
        step(d =>
          editList(d, path.slice(0, -1), list => {
            const i = path.at(-1)!;
            return [...list.slice(0, i + 1), fresh(list[i]), ...list.slice(i + 1)];
          })
        ),
    };
  }, [change]);
  const {add} = ops;
  // The full-size copy for printing and files is drawn only while one is being made: kept on the page, it was laid
  // out again on every keystroke next to the preview. Resolves once it has its pages (fonts loaded, pages measured).
  const [copy, setCopy] = useState(false);
  async function exportCopy() {
    setCopy(true);
    const frame = () => new Promise(r => requestAnimationFrame(r));
    for (let i = 0; i < 120; i++) {
      await frame();
      const el = document.getElementById('exam-export');
      if (el?.querySelector('.exam-page')) {
        await document.fonts.ready;
        await frame();
        await frame();
        return el;
      }
    }
    return null;
  }
  // The paper alone on A4 without page margins (it draws its own), the closing line at the bottom of the last page.
  async function printPaper() {
    const el = await exportCopy();
    if (!el) return setCopy(false);
    try {
      // The paper is already laid out as A4 pages (see exam-paper.tsx).
      await printElement(el, {pageCss: '@page { size: A4; margin: 0; }', width: '210mm'});
    } catch {
      setError(ar.examExportError);
    } finally {
      setCopy(false);
    }
  }
  async function exportAs(kind: 'pdf' | 'png') {
    setExporting(true);
    try {
      const el = await exportCopy();
      if (!el) throw new Error('NO_COPY');
      await document.fonts.ready;
      const name = `${(title.trim() || 'exam').replace(/[\\/:*?"<>|]+/g, '-')}.${kind}`;
      let blob: Blob;
      if (kind === 'pdf') {
        const {pagesToPdf} = await import('@/lib/report-pdf');
        blob = await pagesToPdf([...el.querySelectorAll<HTMLElement>('.exam-page')]);
      } else {
        const {toBlob} = await import('html-to-image');
        blob = (await toBlob(el, {pixelRatio: 2, backgroundColor: '#ffffff'}))!;
      }
      const file = new File([blob], name, {type: blob.type});
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({files: [file]})) {
        try {
          await navigator.share({files: [file], title: name});
          return;
        } catch (e) {
          if (e instanceof DOMException && e.name === 'AbortError') return;
        }
      }
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setError(ar.examExportError);
    } finally {
      setExporting(false);
      setCopy(false);
    }
  }
  const platformDigits = useDigits();
  const apple = useApple();
  const subject = paperSubject(doc);
  const warnings = examWarnings(doc);
  const [check, setCheck] = useState<(() => void) | null>(null);
  // Shows, prints and saves the teacher's copy with the model answers.
  const [answers, setAnswers] = useState(false);
  const [bankOpen, setBankOpen] = useState(false);
  // «تحرير على الورقة»: the preview becomes the editor.
  const [onPaper, setOnPaper] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const paperEdit: PaperEditing = useMemo(
    () => ({
      node: (id, patch) =>
        change(d => {
          const walk = <T extends ExamNode>(list: T[]): T[] =>
            list.map(n =>
              n.id === id
                ? ({...n, ...patch} as T)
                : 'children' in n
                  ? ({...n, children: walk(n.children as ExamNode[])} as T)
                  : n
            );
          return {...d, questions: walk(d.questions)};
        }),
      header: (key, value) => setHeader({[key]: value}),
      selected: picked,
      select: setPicked,
    }),
    [change, setHeader, picked]
  );
  // The preview follows the editor in the background: typing shows at once and the paper (laid out and measured
  // page by page) catches up when the browser is free. Editing on the paper itself uses the paper as typed.
  const deferredDoc = useDeferredValue(doc);
  const previewDoc = onPaper ? doc : deferredDoc;
  // Folded questions and branches (by id): only their first line shows, so a long paper stays easy to move around.
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const fold = useMemo(
    () => ({
      is: (id: string) => folded.has(id),
      toggle: (id: string) =>
        setFolded(f => {
          const next = new Set(f);
          if (!next.delete(id)) next.add(id);
          return next;
        }),
    }),
    [folded]
  );
  const allIds = doc.questions.flatMap(q => [q.id, ...q.children.map(b => b.id)]);
  // Printing and files first show what would make a wrong or empty paper; the teacher may go on anyway.
  const guard = (action: () => void) => (warnings.length ? setCheck(() => action) : action());
  // Labels and totals use the paper's digit system (its own choice or the platform setting).
  const s = useMemo(
    () => ({...doc.style, digits: paperDigits(doc.style, platformDigits)}),
    [doc.style, platformDigits]
  );
  const bank = useMemo(
    () => ({workspaceId, demo, subjects: defaults.subjectRefs ?? [], header: doc.header}),
    [workspaceId, demo, defaults.subjectRefs, doc.header]
  );
  return (
    <div className="space-y-4">
      <div className="panel sticky top-2 z-20 flex flex-wrap items-center gap-2 p-3">
        <button
          type="button"
          className={btn}
          onClick={() => onClose({id: record.id, title: title.trim() || ar.examNewTitle, version, updatedAt})}
          disabled={status === 'saving' || status === 'pending'}
        >
          <ArrowRight className="size-4" />
          {ar.examBack}
        </button>
        <input
          className="control !min-h-10 min-w-0 flex-1 font-semibold"
          aria-label={ar.examTitle}
          maxLength={150}
          value={title}
          onChange={e => {
            setTitle(e.target.value);
            setStatus('pending');
          }}
        />
        <span
          role="status"
          className={`rounded-full px-3 py-1 text-xs ${status === 'error' ? 'bg-red-100 text-danger dark:bg-red-950 dark:text-red-100' : status === 'saved' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100' : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100'}`}
        >
          {status === 'saved'
            ? onDevice
              ? ar.examSavedOnDevice
              : ar.examSaved
            : status === 'error'
              ? ar.examNotSaved
              : ar.examSaving}
        </span>
        <button
          type="button"
          aria-pressed={onPaper}
          className={`flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold ${onPaper ? 'border-primary bg-primary text-white' : 'border-border bg-card'}`}
          onClick={() => {
            setOnPaper(v => !v);
            setPicked(null);
            // On a phone the paper is its own tab.
            setView('preview');
          }}
        >
          <PenLine className="size-4" />
          {ar.paperEdit.toggle}
        </button>
        <label className="flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-600/40 px-2.5 text-xs font-semibold text-success">
          <input type="checkbox" checked={answers} onChange={e => setAnswers(e.target.checked)} />
          {ar.examTools.answerCopy}
        </label>
        <button type="button" className={iconBtn} aria-label={ar.examUndo} disabled={!past.length} onClick={undo}>
          <Undo2 className="size-4" />
        </button>
        <button type="button" className={iconBtn} aria-label={ar.examRedo} disabled={!future.length} onClick={redo}>
          <Redo2 className="size-4" />
        </button>
        {/* Computers and Android print the paper directly; iPhone and iPad print from the PDF's share sheet. */}
        {!apple && (
          <button type="button" className={btn} disabled={exporting} onClick={() => guard(() => void printPaper())}>
            <Printer className="size-4" />
            {ar.quickExport.print}
          </button>
        )}
        <button type="button" className={btn} disabled={exporting} onClick={() => guard(() => void exportAs('pdf'))}>
          <FileDown className="size-4" />
          {apple ? ar.quickExport.pdf : 'PDF'}
        </button>
        <button type="button" className={btn} disabled={exporting} onClick={() => guard(() => void exportAs('png'))}>
          <ImageDown className="size-4" />
          PNG
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {check && <PrintCheck warnings={warnings} onContinue={check} onClose={() => setCheck(null)} />}
      <div className="flex gap-2 lg:hidden" role="tablist" aria-label={ar.examViews}>
        {(['edit', 'preview'] as const).map(v => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            className={`min-h-10 flex-1 rounded-xl border text-sm font-semibold ${view === v ? 'border-primary bg-primary text-white' : 'border-border bg-card'}`}
            onClick={() => setView(v)}
          >
            {v === 'edit' ? ar.examEdit : ar.examPreview}
          </button>
        ))}
      </div>
      <div
        className={`grid items-start gap-4 ${onPaper ? 'lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]' : 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'}`}
      >
        <div className={`min-w-0 space-y-4 ${view === 'edit' ? '' : 'hidden lg:block'}`}>
          <SubjectStrip doc={doc} subjects={defaults.subjects} subject={subject} setHeader={setHeader} />
          <details className="panel group" open={headerOpen}>
            <FoldSummary className="px-5 py-4 font-bold">{ar.examHeader}</FoldSummary>
            <HeaderPanel doc={doc} defaults={defaults} setHeader={setHeader} />
          </details>
          <details className="panel group">
            <FoldSummary className="px-5 py-4 font-bold">{ar.examFormat}</FoldSummary>
            <StylePanel
              kinds={teacherSubjectKinds(defaults.subjects)}
              style={doc.style}
              setStyle={setStyle}
              detected={detectSubject([doc.header.right, doc.header.center, doc.header.left].join('\n'))}
            />
          </details>
          <section className="space-y-3" aria-label={ar.examQuestions}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold">
                {ar.examQuestions} ({doc.questions.length})
              </h2>
              <span className="ms-auto text-sm text-muted-foreground">
                {ar.examTotal}: <b>{examNumber(totalMarks(doc), s)}</b>
              </span>
              <button type="button" className={btn} onClick={() => setFolded(new Set(allIds))}>
                <ChevronsDownUp className="size-4" />
                {ar.examFoldAll}
              </button>
              <button type="button" className={btn} disabled={!folded.size} onClick={() => setFolded(new Set())}>
                <ChevronsUpDown className="size-4" />
                {ar.examOpenAll}
              </button>
            </div>
            {warnings.length > 0 && (
              <details className="group rounded-xl border border-amber-400/50 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
                <FoldSummary className="font-semibold">{ar.examTools.warnings(warnings.length)}</FoldSummary>
                <ul className="mt-2 list-disc space-y-1 ps-5">
                  {warnings.map(w => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </details>
            )}
            {doc.questions.map((q, qi) => (
              <NodeCard
                key={q.id}
                node={q}
                path={[qi]}
                label={questionLabel(qi, s)}
                count={doc.questions.length}
                ops={ops}
                fold={fold}
                style={s}
                subject={subject}
                tools={subjectTools[subject]}
                figures={subjectFigures[subject]}
                bank={bank}
              />
            ))}
            <AddButtons
              onAdd={kind => add([], emptyQuestion(kind))}
              label={ar.examAddQuestion}
              disabled={doc.questions.length >= 40}
            />
            <details className="panel group p-4" onToggle={e => setBankOpen(e.currentTarget.open)}>
              <FoldSummary className="font-semibold">{ar.questionBank.fromBank}</FoldSummary>
              <div className="mt-3">
                {bankOpen && (
                  <QuestionBank
                    workspaceId={workspaceId}
                    subjects={defaults.subjectRefs ?? []}
                    demo={demo}
                    onPick={picked =>
                      change(d => editList(d, [], list => [...list, ...picked.map(bankToNode)].slice(0, 40)))
                    }
                  />
                )}
              </div>
            </details>
          </section>
        </div>
        <div className={`min-w-0 lg:sticky lg:top-24 ${view === 'preview' ? '' : 'hidden lg:block'}`}>
          <Preview doc={previewDoc} answers={answers} edit={onPaper ? paperEdit : undefined} setStyle={setStyle} />
        </div>
      </div>
      {removed > 0 && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-sm items-center gap-3 rounded-xl bg-foreground px-4 py-3 text-sm text-background shadow-lg"
        >
          <span className="flex-1">{ar.examTools.deleted}</span>
          <button
            type="button"
            className="min-h-9 rounded-lg px-3 font-semibold underline underline-offset-4"
            onClick={() => {
              undo();
              setRemoved(0);
            }}
          >
            {ar.examTools.undoDelete}
          </button>
        </div>
      )}
      {/* Full-size copy used for PDF and PNG, outside the visible scaled preview. */}
      {copy && (
        <div aria-hidden="true" style={{position: 'fixed', left: -10000, top: 0, pointerEvents: 'none'}}>
          <ExamPaper doc={doc} id="exam-export" digits={platformDigits} answers={answers} />
        </div>
      )}
    </div>
  );
}

const Preview = memo(PreviewView);
function PreviewView({
  doc,
  answers,
  edit,
  setStyle,
}: {
  doc: ExamDocument;
  answers: boolean;
  edit?: PaperEditing;
  setStyle: (p: Partial<ExamStyle>) => void;
}) {
  const digits = useDigits();
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0.5);
  const [zoom, setZoom] = useState(1);
  const [height, setHeight] = useState(1123);
  const paper = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const measure = () => {
      // Rounded down to a whole percent so a sub-pixel change cannot start a resize loop.
      if (box.current) setFit(Math.min(1, Math.floor((box.current.clientWidth / 794) * 100) / 100));
      if (paper.current) setHeight(paper.current.scrollHeight);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    if (paper.current) ro.observe(paper.current);
    return () => ro.disconnect();
  }, []);
  const scale = fit * zoom;
  return (
    <div className="panel p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">{ar.examPreview}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className={iconBtn}
            aria-label={ar.examZoomOut}
            onClick={() => setZoom(z => Math.max(0.5, z - 0.1))}
          >
            <ZoomOut className="size-4" />
          </button>
          <button type="button" className="min-w-14 text-sm" onClick={() => setZoom(1)}>
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            className={iconBtn}
            aria-label={ar.examZoomIn}
            onClick={() => setZoom(z => Math.min(2.5, z + 0.1))}
          >
            <ZoomIn className="size-4" />
          </button>
        </div>
      </div>
      {edit && <PaperRibbon doc={doc} setStyle={setStyle} />}
      {/* Laid out left to right so the scaled sheet starts at the edge; the paper keeps its own direction. */}
      <div
        ref={box}
        dir="ltr"
        // The scrollbar space is always reserved: otherwise it appears and disappears with the paper height, the
        // width changes, the scale follows and the preview flickers (62% ↔ 64%).
        style={{scrollbarGutter: 'stable'}}
        className="max-h-[78vh] overflow-auto rounded-xl bg-muted p-0"
        role="region"
        aria-label={ar.examPreview}
        tabIndex={0}
      >
        <div style={{width: 794 * scale, height: height * scale, margin: '0 auto'}}>
          <div
            ref={paper}
            style={{transform: `scale(${scale})`, transformOrigin: 'top left', width: 794}}
            className="shadow-lg"
          >
            <ExamPaper doc={doc} digits={digits} gap={16} answers={answers} edit={edit} />
          </div>
        </div>
      </div>
    </div>
  );
}

function AddButtons({
  onAdd,
  label,
  disabled,
}: {
  onAdd: (kind: QuestionKind) => void;
  label: string;
  disabled?: boolean;
}) {
  const [kind, setKind] = useState<QuestionKind>('text');
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={btn} disabled={disabled} onClick={() => onAdd(kind)}>
        <Plus className="size-4" />
        {label}
      </button>
      <select
        className="control !min-h-10 !w-auto"
        aria-label={`${ar.examKind}: ${label}`}
        value={kind}
        onChange={e => setKind(e.target.value as QuestionKind)}
      >
        {questionKinds.map(k => (
          <option key={k} value={k}>
            {kindNames[k]}
          </option>
        ))}
      </select>
    </div>
  );
}

// The arrow of a foldable part: it points down when the part is open and left when it is folded.
function FoldArrow({open}: {open: boolean}) {
  return (
    <ChevronLeft
      aria-hidden="true"
      className={`size-5 shrink-0 text-primary transition-transform ${open ? '-rotate-90' : ''}`}
    />
  );
}
function FoldSummary({children, className = ''}: {children: React.ReactNode; className?: string}) {
  return (
    <summary
      className={`flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden ${className}`}
    >
      <ChevronLeft
        aria-hidden="true"
        className="size-5 shrink-0 text-primary transition-transform group-open:-rotate-90"
      />
      {children}
    </summary>
  );
}
type Ops = {
  update: (path: Path, patch: Partial<ExamNode>) => void;
  add: (parent: Path, node: ExamNode) => void;
  removeAt: (path: Path) => void;
  move: (path: Path, step: number) => void;
  duplicate: (path: Path) => void;
};
// A card is drawn again only when something it shows changed. Its path is a new array on every render, so it is
// compared by value.
type CardProps = Parameters<typeof NodeCardView>[0];
const sameCard = (a: CardProps, b: CardProps) =>
  Object.keys(a).length === Object.keys(b).length &&
  (Object.keys(a) as (keyof CardProps)[]).every(k =>
    k === 'path' ? a.path.length === b.path.length && a.path.every((n, i) => n === b.path[i]) : a[k] === b[k]
  );
const NodeCard = memo(NodeCardView, sameCard);
function NodeCardView({
  node,
  path,
  label,
  count,
  ops,
  style,
  subject,
  tools,
  figures,
  bank,
  fold,
}: {
  fold?: {is: (id: string) => boolean; toggle: (id: string) => void};
  node: ExamNode;
  path: Path;
  label: string;
  count: number;
  ops: Ops;
  style: ExamStyle;
  subject: SubjectKind;
  tools: ExamTool[];
  figures: FigureType[];
  // Questions (not branches or points) can be saved to the question bank.
  bank?: {
    workspaceId: string;
    demo: boolean;
    subjects: {id: string; name: string}[];
    header: {right: string; center: string; left: string};
  };
}) {
  const level = path.length; // 1 question, 2 branch, 3 point
  const insert = useRef<((text: string) => void) | null>(null);
  const [equation, setEquation] = useState<'math' | 'chem' | null>(null);
  const [saving, setSaving] = useState(false);
  const i = path.at(-1)!;
  const children = 'children' in node ? (node.children as ExamNode[]) : [];
  const name = `${label} ${plainText(node.text).slice(0, 30)}`.trim();
  const folded = level < 3 && !!fold?.is(node.id);
  return (
    <article
      data-digits="keep"
      className={`rounded-2xl border border-border bg-card p-3 sm:p-4 ${level === 1 ? 'shadow-sm' : 'bg-muted/40'}`}
      aria-label={label}
    >
      <div className={`flex flex-wrap items-center gap-2 ${folded ? '' : 'mb-2'}`}>
        {fold && level < 3 ? (
          <button
            type="button"
            className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 text-start"
            aria-expanded={!folded}
            aria-label={`${folded ? ar.examUnfold : ar.examFold}: ${name}`}
            onClick={() => fold.toggle(node.id)}
          >
            <FoldArrow open={!folded} />
            <b className="shrink-0 text-sm text-primary">{label}</b>
            {folded && (
              <span className="truncate text-sm text-muted-foreground">
                {plainText(node.text).slice(0, 80) || ar.examEmptyText}
                {children.length > 0 && ` · ${ar.examBranches(children.length)}`}
              </span>
            )}
          </button>
        ) : (
          <b className="me-auto text-sm text-primary">{label}</b>
        )}
        <select
          className="control control-sm !w-auto !py-1 text-xs"
          aria-label={`${ar.examKind}: ${label}`}
          value={node.kind}
          onChange={e => {
            const kind = e.target.value as QuestionKind;
            ops.update(path, {
              kind,
              options:
                (kind === 'mcq' || kind === 'choice') && !node.options.length
                  ? kind === 'mcq'
                    ? ['', '', '', '']
                    : ['', '', '']
                  : node.options,
              pairs:
                kind === 'match' && !node.pairs.length
                  ? [
                      {a: '', b: ''},
                      {a: '', b: ''},
                      {a: '', b: ''},
                    ]
                  : node.pairs,
            });
          }}
        >
          {questionKinds.map(k => (
            <option key={k} value={k}>
              {kindNames[k]}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-xs">
          {ar.examMarks}
          <input
            type="number"
            min={0}
            max={1000}
            step={0.5}
            className="control control-sm !w-16 !px-2 !py-1 text-xs"
            aria-label={`${ar.examMarks}: ${label}`}
            value={node.marks ?? ''}
            onChange={e =>
              ops.update(path, {
                marks: e.target.value === '' ? null : Math.max(0, Math.min(1000, Number(e.target.value))),
              })
            }
          />
        </label>
        <label className="flex items-center gap-1 text-xs">
          {ar.examLines}
          <input
            type="number"
            min={0}
            max={30}
            className="control control-sm !w-14 !px-2 !py-1 text-xs"
            aria-label={`${ar.examLines}: ${label}`}
            value={node.lines}
            onChange={e =>
              ops.update(path, {lines: Math.max(0, Math.min(30, Math.trunc(Number(e.target.value) || 0)))})
            }
          />
        </label>
        <button
          type="button"
          className={iconBtn}
          aria-label={`${ar.examMoveUp}: ${name}`}
          disabled={i === 0}
          onClick={() => ops.move(path, -1)}
        >
          <ArrowUp className="size-4" />
        </button>
        <button
          type="button"
          className={iconBtn}
          aria-label={`${ar.examMoveDown}: ${name}`}
          disabled={i === count - 1}
          onClick={() => ops.move(path, 1)}
        >
          <ArrowDown className="size-4" />
        </button>
        {bank && (
          <button
            type="button"
            className={iconBtn}
            aria-label={`${ar.questionBank.saveOne}: ${name}`}
            aria-expanded={saving}
            onClick={() => setSaving(v => !v)}
          >
            <Library className="size-4" />
          </button>
        )}
        <button
          type="button"
          className={iconBtn}
          aria-label={`${ar.examDuplicate}: ${name}`}
          onClick={() => ops.duplicate(path)}
        >
          <Copy className="size-4" />
        </button>
        <button
          type="button"
          className={iconBtn}
          aria-label={`${ar.examDelete}: ${name}`}
          onClick={() => ops.removeAt(path)}
        >
          <Trash2 className="size-4" />
        </button>
      </div>
      <div hidden={folded}>
        {bank && saving && (
          <SaveExamQuestion
            {...bank}
            question={node as ExamQuestion}
            style={style}
            label={label}
            onClose={() => setSaving(false)}
          />
        )}
        <DictatedText
          label={`${ar.examText}: ${label}`}
          value={node.text}
          placeholder={node.kind === 'blank' ? ar.examBlankHint : ar.examTextPlaceholder}
          onChange={text => ops.update(path, {text})}
          onImage={image => ops.update(path, {image})}
          dir={style.language === 'en' ? 'ltr' : 'rtl'}
          insertRef={insert}
        />
        <PictureField node={node} label={label} onChange={patch => ops.update(path, patch)} />
        <NodeTools
          node={node}
          level={level}
          tools={tools}
          figures={figures}
          label={label}
          update={patch => ops.update(path, patch)}
          onEquation={setEquation}
          onInsert={text => (insert.current ? insert.current(text) : ops.update(path, {text: node.text + text}))}
          sections={subjectSections[subject]}
          tables={subjectTables[subject]}
          symbols={subjectSymbols[subject]}
        />
        {equation && (
          <EquationDialog
            mode={equation}
            subject={subject}
            onInsert={text => (insert.current ? insert.current(text) : ops.update(path, {text: node.text + text}))}
            onClose={() => setEquation(null)}
          />
        )}
        {(node.kind === 'mcq' || node.kind === 'choice') && (
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {node.options.map((o, k) => (
              <div key={k} className="flex items-center gap-1">
                <input
                  className="control control-sm text-sm"
                  aria-label={`${ar.examOption} ${k + 1}: ${label}`}
                  value={o}
                  maxLength={300}
                  onChange={e =>
                    ops.update(path, {options: node.options.map((x, j) => (j === k ? e.target.value : x))})
                  }
                />
                <button
                  type="button"
                  className={iconBtn}
                  aria-label={`${ar.remove} ${ar.examOption} ${k + 1}`}
                  onClick={() => ops.update(path, {options: node.options.filter((_, j) => j !== k)})}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
            <button
              type="button"
              className={btn}
              disabled={node.options.length >= 8}
              onClick={() => ops.update(path, {options: [...node.options, '']})}
            >
              <Plus className="size-4" />
              {ar.examAddOption}
            </button>
          </div>
        )}
        {node.kind === 'match' && (
          <div className="mt-2 space-y-2">
            {node.pairs.map((p, k) => (
              <div key={k} className="flex items-center gap-1">
                <input
                  className="control control-sm text-sm"
                  aria-label={`${ar.examPairA} ${k + 1}: ${label}`}
                  value={p.a}
                  maxLength={300}
                  onChange={e =>
                    ops.update(path, {pairs: node.pairs.map((x, j) => (j === k ? {...x, a: e.target.value} : x))})
                  }
                />
                <input
                  className="control control-sm text-sm"
                  aria-label={`${ar.examPairB} ${k + 1}: ${label}`}
                  value={p.b}
                  maxLength={300}
                  onChange={e =>
                    ops.update(path, {pairs: node.pairs.map((x, j) => (j === k ? {...x, b: e.target.value} : x))})
                  }
                />
                <button
                  type="button"
                  className={iconBtn}
                  aria-label={`${ar.remove} ${k + 1}`}
                  onClick={() => ops.update(path, {pairs: node.pairs.filter((_, j) => j !== k)})}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
            <button
              type="button"
              className={btn}
              disabled={node.pairs.length >= 12}
              onClick={() => ops.update(path, {pairs: [...node.pairs, {a: '', b: ''}]})}
            >
              <Plus className="size-4" />
              {ar.examAddPair}
            </button>
          </div>
        )}
        {level < 3 && (
          <div className="mt-3 space-y-2 border-s-2 border-primary/20 ps-3">
            {children.map((c, k) => (
              <NodeCard
                key={c.id}
                node={c}
                path={[...path, k]}
                label={
                  level === 1
                    ? `${branchLabel(k, style)}${style.branchSuffix}`
                    : `${pointLabel(k, style)}${style.pointSuffix}`
                }
                count={children.length}
                ops={ops}
                fold={fold}
                style={style}
                subject={subject}
                tools={tools}
                figures={figures}
              />
            ))}
            <AddButtons
              label={level === 1 ? ar.examAddBranch : ar.examAddPoint}
              disabled={children.length >= 20}
              onAdd={kind => ops.add(path, level === 1 ? emptyBranch(kind) : emptyPoint(kind))}
            />
          </div>
        )}
      </div>
    </article>
  );
}

// A text box with optional voice typing (Web Speech API, Arabic) where the browser supports it.
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: {results: ArrayLike<ArrayLike<{transcript: string}>>; resultIndex: number}) => void) | null;
  onend: (() => void) | null;
};
const noSubscribe = () => () => {};
const speechApi = () =>
  typeof window === 'undefined'
    ? undefined
    : ((window as unknown as {SpeechRecognition?: new () => Recognition}).SpeechRecognition ??
      (window as unknown as {webkitSpeechRecognition?: new () => Recognition}).webkitSpeechRecognition);
function DictatedText({
  label,
  value,
  placeholder,
  onChange,
  onImage,
  dir,
  insertRef,
}: {
  insertRef?: React.RefObject<((text: string) => void) | null>;
  onImage?: (dataUrl: string) => void;
  label: string;
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
  dir: 'rtl' | 'ltr';
}) {
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);
  // Known only in the browser, so it is read after hydration.
  const supported = useSyncExternalStore(
    noSubscribe,
    () => !!speechApi(),
    () => false
  );
  function toggle() {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const Speech = speechApi();
    if (!Speech) return;
    const r = new Speech();
    r.lang = dir === 'ltr' ? 'en-US' : 'ar-IQ';
    r.interimResults = false;
    r.continuous = true;
    r.onresult = e => {
      let text = '';
      for (let k = e.resultIndex; k < e.results.length; k++) text += e.results[k][0].transcript;
      onChange(appendPlain(valueRef.current, text.trim()));
    };
    r.onend = () => setListening(false);
    rec.current = r;
    r.start();
    setListening(true);
  }
  return (
    <div className="relative">
      <RichEditor
        contextual
        label={label}
        placeholder={placeholder}
        insertRef={insertRef}
        dir={dir}
        value={value}
        onChange={onChange}
        // A picture pasted into the text box is attached to the question.
        onImage={async file => {
          if (!onImage) return;
          try {
            onImage(await shrinkPicture(file));
          } catch {
            /* An unusable picture is ignored; the text stays. */
          }
        }}
      />
      {supported && (
        <button
          type="button"
          className={`absolute end-2 bottom-2 grid size-8 place-items-center rounded-lg ${listening ? 'bg-red-600 text-white' : 'border border-border bg-card'}`}
          aria-label={listening ? ar.examDictationStop : ar.examDictation}
          aria-pressed={listening}
          onClick={toggle}
        >
          <Mic className="size-4" />
        </button>
      )}
    </div>
  );
}

// Always above the folded header: the subject (it picks the tools offered on every question) and the kind of paper.
function SubjectStrip({
  doc,
  subjects,
  subject,
  setHeader,
}: {
  doc: ExamDocument;
  subjects: string[];
  subject: SubjectKind;
  setHeader: (p: Partial<ExamDocument['header']>) => void;
}) {
  const h = doc.header;
  const written = headerSubject(h);
  const names = written && !subjects.includes(written) ? [written, ...subjects] : subjects;
  const [first = '', ...rest] = h.center.split('\n');
  const type = examTypes.includes(first.trim()) ? first.trim() : '';
  return (
    <div className="panel flex flex-wrap items-end gap-3 p-3">
      {names.length > 0 && (
        <label className="field min-w-40 flex-1">
          <span className="text-xs">{ar.examTools.subjectBar}</span>
          <select
            className="control !min-h-10"
            value={written}
            onChange={e => {
              const next = withHeaderSubject(h, e.target.value);
              setHeader({right: next.right, center: next.center, left: next.left});
            }}
          >
            {!written && <option value="">—</option>}
            {names.map(n => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      )}
      <label className="field min-w-48 flex-1">
        <span className="text-xs">{ar.examTools.examType}</span>
        <select
          className="control !min-h-10"
          value={type}
          onChange={e => setHeader({center: [e.target.value, ...rest].join('\n')})}
        >
          {!type && <option value="">{ar.examTools.examTypePick}</option>}
          {examTypes.map(n => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <p className="w-full text-xs text-muted-foreground">
        {ar.examTools.title}: <b className="text-foreground">{subjectNames[subject]}</b>
      </p>
    </div>
  );
}
function HeaderPanel({
  doc,
  defaults,
  setHeader,
}: {
  doc: ExamDocument;
  defaults: Defaults;
  setHeader: (p: Partial<ExamDocument['header']>) => void;
}) {
  const h = doc.header;
  const [cls, setCls] = useState(defaults.classes[0] ?? '');
  const [subject, setSubject] = useState(
    defaults.classSubjects?.[defaults.classes[0] ?? '']?.[0] ?? defaults.subjects[0] ?? ''
  );
  const zone = (key: 'right' | 'center' | 'left', label: string) => (
    <label className="field">
      <span className="text-xs">{label}</span>
      <textarea
        className="control min-h-24 py-2 text-sm leading-6"
        aria-label={`${ar.examHeader} · ${label}`}
        maxLength={400}
        value={h[key]}
        onChange={e => setHeader({[key]: e.target.value})}
      />
    </label>
  );
  return (
    <div className="space-y-4 border-t border-border p-4 sm:p-5">
      <div className="flex flex-wrap items-end gap-2 rounded-xl bg-muted p-3">
        <label className="field">
          <span className="text-xs">{ar.classes}</span>
          <select
            className="control !min-h-10"
            value={cls}
            onChange={e => {
              setCls(e.target.value);
              // Only the chosen class's own subjects are offered.
              const own = defaults.classSubjects?.[e.target.value];
              if (own?.length && !own.includes(subject)) setSubject(own[0]);
            }}
          >
            {defaults.classes.map(c => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="text-xs">{ar.subjects}</span>
          <select className="control !min-h-10" value={subject} onChange={e => setSubject(e.target.value)}>
            {(defaults.classSubjects?.[cls] ?? defaults.subjects).map(c => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={btn}
          onClick={() => setHeader({right: `المدرسة: ${defaults.school}\nالمادة: ${subject}\nالصف: ${cls}`})}
        >
          {ar.examFillHeader}
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {zone('right', ar.reportZoneRight)}
        {zone('center', ar.reportZoneCenter)}
        {zone('left', ar.reportZoneLeft)}
      </div>
      <label className="field">
        <span className="text-xs">{ar.examNote}</span>
        <RichEditor
          contextual
          label={ar.examNote}
          className="min-h-14"
          value={h.note}
          onChange={note => setHeader({note})}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={ar.richText.noteAlign}>
        <span className="text-xs">{ar.richText.noteAlign}</span>
        {(
          [
            ['right', ar.richText.alignRight, AlignRight],
            ['center', ar.richText.alignCenter, AlignCenter],
            ['left', ar.richText.alignLeft, AlignLeft],
          ] as const
        ).map(([value, name, Icon]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={(h.noteAlign ?? 'right') === value}
            className={`flex min-h-9 items-center gap-1 rounded-lg border px-3 text-sm ${(h.noteAlign ?? 'right') === value ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card'}`}
            onClick={() => setHeader({noteAlign: value})}
          >
            <Icon className="size-4" />
            {name}
          </button>
        ))}
      </div>
      <label className="field">
        <span className="text-xs">{ar.examClosing}</span>
        <input
          className="control"
          maxLength={300}
          value={h.closing}
          onChange={e => setHeader({closing: e.target.value})}
        />
      </label>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={h.basmala ?? false} onChange={e => setHeader({basmala: e.target.checked})} />
          {ar.examTools.basmala}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={h.studentLine ?? false}
            onChange={e => setHeader({studentLine: e.target.checked})}
          />
          {ar.examTools.studentLine}
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={ar.examTools.teacherTitle}>
        <span className="text-xs">{ar.examTools.teacherTitle}</span>
        {ar.examTools.teacherTitles.map(title => {
          const [first, ...rest] = h.teacher.split('\n');
          return (
            <button
              key={title}
              type="button"
              aria-pressed={first.trim() === title}
              className={`min-h-8 rounded-full border px-3 text-xs ${first.trim() === title ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card'}`}
              // Replaces the first line (the title) and keeps the name under it.
              onClick={() =>
                setHeader({
                  teacher: [title, ...(ar.examTools.teacherTitles.includes(first.trim()) ? rest : [first, ...rest])]
                    .join('\n')
                    .slice(0, 200),
                })
              }
            >
              {title}
            </button>
          );
        })}
      </div>
      <label className="field">
        <span className="text-xs">{ar.examTools.teacher}</span>
        <textarea
          className="control min-h-16 py-2 text-sm leading-6"
          maxLength={200}
          placeholder={'مدرس المادة\nأ. '}
          value={h.teacher}
          onChange={e => setHeader({teacher: e.target.value})}
        />
      </label>
      <LogoPicker logo={h.logo} position={h.logoPosition} onChange={setHeader} />
    </div>
  );
}

function LogoPicker({
  logo,
  position,
  onChange,
}: {
  logo: string;
  position: ExamDocument['header']['logoPosition'];
  onChange: (p: Partial<ExamDocument['header']>) => void;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3">
      {logo ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logo} alt={ar.reportLogo} className="size-12 rounded-lg border border-border object-contain" />
          <button type="button" className={btn} onClick={() => onChange({logo: ''})}>
            <Trash2 className="size-4" />
            {ar.reportLogoRemove}
          </button>
        </>
      ) : (
        <label className={`${btn} cursor-pointer`}>
          <ImageDown className="size-4" />
          {ar.reportLogoUpload}
          <input
            type="file"
            accept="image/png,image/jpeg"
            className="sr-only"
            onChange={async e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                const {shrinkLogo} = await import('./report-sheet-settings');
                onChange({logo: await shrinkLogo(file)});
                setFailed(false);
              } catch {
                setFailed(true);
              }
            }}
          />
        </label>
      )}
      <label className="flex items-center gap-2 text-sm">
        {ar.reportLogoPosition}
        <select
          className="control !min-h-10 !w-auto"
          value={position}
          onChange={e => onChange({logoPosition: e.target.value as typeof position})}
        >
          <option value="right">{ar.reportZoneRight}</option>
          <option value="center">{ar.reportZoneCenter}</option>
          <option value="left">{ar.reportZoneLeft}</option>
        </select>
      </label>
      {failed && (
        <p role="alert" className="text-sm text-danger">
          {ar.reportLogoTooBig}
        </p>
      )}
    </div>
  );
}

function StylePanel({
  kinds,
  style: s,
  setStyle,
  detected,
}: {
  // The subject kinds the teacher teaches (the list is not every subject in the country).
  kinds: SubjectKind[];
  style: ExamStyle;
  setStyle: (p: Partial<ExamStyle>) => void;
  detected: SubjectKind;
}) {
  const select = <K extends keyof ExamStyle>(key: K, label: string, options: [ExamStyle[K], string][]) => (
    <label className="field">
      <span className="text-xs">{label}</span>
      <select
        className="control !min-h-10"
        value={String(s[key])}
        onChange={e => setStyle({[key]: options.find(([v]) => String(v) === e.target.value)![0]} as Partial<ExamStyle>)}
      >
        {options.map(([v, l]) => (
          <option key={String(v)} value={String(v)}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
  const toggle = (key: 'questionFrames' | 'showMarks' | 'showTotal' | 'pageNumbers' | 'fitOnePage', label: string) => (
    <label className="flex min-h-10 items-center gap-2 text-sm">
      <input type="checkbox" checked={s[key]} onChange={e => setStyle({[key]: e.target.checked})} />
      {label}
    </label>
  );
  return (
    <div className="grid gap-4 border-t border-border p-4 sm:grid-cols-2 sm:p-5">
      {select('subject', ar.examTools.subject, [
        ['auto', ar.examTools.auto(subjectNames[detected])],
        ...subjectKinds
          .filter(k => kinds.includes(k) || k === s.subject)
          .map(k => [k, subjectNames[k]] as [ExamStyle['subject'], string]),
      ])}
      <label className="field">
        <span className="text-xs">
          {ar.examTools.paperChoose} ({ar.examTools.paperChooseHint})
        </span>
        <input
          type="number"
          min={0}
          max={40}
          className="control !min-h-10"
          value={s.choose}
          onChange={e => setStyle({choose: Math.max(0, Math.min(40, Math.trunc(Number(e.target.value) || 0)))})}
        />
      </label>
      {select(
        'font',
        ar.examFont,
        examFonts.map(f => [f, fontNames[f]])
      )}
      <label className="field">
        <span className="text-xs">
          {ar.examFontSize}: <b>{s.fontSize}px</b>
        </span>
        <input
          type="range"
          min={9}
          max={22}
          value={s.fontSize}
          onChange={e => setStyle({fontSize: Number(e.target.value)})}
        />
      </label>
      <label className="field">
        <span className="text-xs">
          {ar.examLineHeight}: <b>{s.lineHeight.toFixed(1)}</b>
        </span>
        <input
          type="range"
          min={1}
          max={2.6}
          step={0.1}
          value={s.lineHeight}
          onChange={e => setStyle({lineHeight: Number(e.target.value)})}
        />
      </label>
      {select('margins', ar.examMargins, [
        ['narrow', ar.examNarrow],
        ['normal', ar.examNormal],
        ['wide', ar.examWide],
      ])}
      {select('frame', ar.examFrame, [
        ['none', ar.examNoFrame],
        ['simple', ar.examSimpleFrame],
        ['double', ar.examDoubleFrame],
      ])}
      <label className="field">
        <span className="text-xs">{ar.examFrameColor}</span>
        <input
          type="color"
          className="h-10 w-full cursor-pointer rounded-xl border border-border"
          value={s.frameColor}
          onChange={e => setStyle({frameColor: e.target.value})}
        />
      </label>
      {select('questionNumbering', ar.examQuestionNumbering, [
        ['words', 'السؤال الأول'],
        ['short', 'س١'],
      ])}
      {select(
        'questionSuffix',
        ar.examQuestionSuffix,
        questionSuffixes.map(x => [x, `${s.questionNumbering === 'words' ? 'السؤال الأول' : 'س١'}${x}`])
      )}
      {select('branchNumbering', ar.examBranchNumbering, [
        ['abjad', 'أ ب ج'],
        ['latin', 'a b c'],
        ['numbers', ar.examNumbers],
      ])}
      {select(
        'branchSuffix',
        ar.examBranchSuffix,
        itemSuffixes.map(x => [x, `أ${x}`])
      )}
      {select('pointNumbering', ar.examPointNumbering, [
        ['numbers', ar.examNumbers],
        ['abjad', 'أ ب ج'],
      ])}
      {select(
        'pointSuffix',
        ar.examPointSuffix,
        itemSuffixes.map(x => [x, `1${x}`])
      )}
      {select('digits', ar.digitsTitle, [
        ['auto', ar.examDigitsAuto],
        ['arab', ar.digitsArab],
        ['latn', ar.digitsLatn],
      ])}
      {select('language', ar.examLanguage, [
        ['ar', 'العربية'],
        ['en', 'English'],
      ])}
      <div className="space-y-1">
        {toggle('showMarks', ar.examShowMarks)}
        {toggle('showTotal', ar.examShowTotal)}
        {toggle('questionFrames', ar.examQuestionFrames)}
        {toggle('pageNumbers', ar.examTools.pages)}
        {toggle('fitOnePage', ar.examTools.fitOne)}
      </div>
    </div>
  );
}

// Pictures are resized in the browser so an exam with several of them stays small enough to save.
async function shrinkPicture(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || file.size > 15_000_000)
    throw new Error('PICTURE_TYPE');
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('PICTURE_READ'));
    reader.readAsDataURL(file);
  });
  const img = new Image();
  img.src = url;
  await img.decode();
  for (let max = 1100; max >= 300; max = Math.round(max * 0.75)) {
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/jpeg', 0.82);
    if (data.length <= 380000) return data;
  }
  throw new Error('PICTURE_TOO_BIG');
}
function PictureField({
  node,
  label,
  onChange,
}: {
  node: ExamNode;
  label: string;
  onChange: (p: Partial<ExamNode>) => void;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {node.image ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={node.image}
            alt={`${ar.examPicture}: ${label}`}
            className="h-14 max-w-24 rounded-lg border border-border object-contain"
          />
          <label className="flex items-center gap-2 text-xs">
            {ar.examPictureWidth}: <b>{node.imageWidth}%</b>
            <input
              type="range"
              min={15}
              max={100}
              step={5}
              aria-label={`${ar.examPictureWidth}: ${label}`}
              value={node.imageWidth}
              onChange={e => onChange({imageWidth: Number(e.target.value)})}
            />
          </label>
          <button type="button" className={btn} onClick={() => onChange({image: ''})}>
            <Trash2 className="size-4" />
            {ar.examPictureRemove}
          </button>
        </>
      ) : (
        <label className={`${btn} cursor-pointer`}>
          <ImagePlus className="size-4" />
          {ar.examPictureAdd}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            aria-label={`${ar.examPictureAdd}: ${label}`}
            onChange={async e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                onChange({image: await shrinkPicture(file)});
                setFailed(false);
              } catch {
                setFailed(true);
              }
            }}
          />
        </label>
      )}
      {failed && (
        <p role="alert" className="text-xs text-danger">
          {ar.examPictureFailed}
        </p>
      )}
    </div>
  );
}

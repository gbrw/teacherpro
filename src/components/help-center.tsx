'use client';
import Link from 'next/link';
import {useEffect, useMemo, useRef, useState} from 'react';
import {usePathname, useRouter} from 'next/navigation';
import {
  ArrowRight,
  Bell,
  Bug,
  CheckCircle2,
  ImagePlus,
  Inbox,
  Lightbulb,
  ListChecks,
  Loader2,
  MessageSquare,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ThumbsUp,
  X,
} from 'lucide-react';
import {feedbackAr as f} from '@/i18n/feedback-ar';
import {
  bugCategories,
  bugPriorities,
  bugStatuses,
  collectDiagnostics,
  implementationStatuses,
  maxPictureSize,
  maxPictures,
  moderationStatuses,
  pictureTypes,
  requestCategories,
  type Attachment,
  type BugCategory,
  type Notice,
  type Page,
  type Proposal,
  type RequestCategory,
  type Ticket,
  type TicketDetail,
  type UploadedPicture,
  helpTabs,
  type HelpTab,
} from '@/domain/feedback';
import {errorCode, type FeedbackApi} from '@/lib/feedback-client';

const icons = {ideas: Lightbulb, new: ListChecks, mine: Inbox, report: Bug, tickets: MessageSquare, inbox: Bell};
const message = (e: unknown) => f.errors[errorCode(e)] ?? f.errors.default;
const date = (iso: string) =>
  new Date(iso).toLocaleDateString('ar-IQ', {year: 'numeric', month: 'short', day: 'numeric'});
const appVersion = process.env.NEXT_PUBLIC_APP_VERSION ?? '1.0.0';

function Status({tone, children}: {tone: 'muted' | 'primary' | 'warn' | 'ok' | 'bad'; children: React.ReactNode}) {
  const c = {
    muted: 'bg-muted text-muted-foreground',
    primary: 'bg-primary/10 text-primary',
    warn: 'bg-amber-500/15 text-amber-900 dark:text-amber-200',
    ok: 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-200',
    bad: 'bg-red-500/10 text-red-700 dark:text-red-300',
  }[tone];
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${c}`}>{children}</span>
  );
}
const moderationTone = {
  pending: 'warn',
  needs_revision: 'warn',
  approved: 'ok',
  rejected: 'bad',
  hidden: 'muted',
} as const;
const bugTone = {
  new: 'primary',
  triaged: 'primary',
  in_progress: 'primary',
  waiting_for_reporter: 'warn',
  fixed: 'ok',
  closed: 'muted',
  reopened: 'warn',
} as const;
export function Alert({children, kind = 'error'}: {children: React.ReactNode; kind?: 'error' | 'ok'}) {
  return (
    <p
      role={kind === 'error' ? 'alert' : 'status'}
      className={`rounded-xl border p-3 text-sm leading-7 ${kind === 'error' ? 'border-red-500/30 bg-red-500/8 text-red-700 dark:text-red-300' : 'border-emerald-500/30 bg-emerald-500/8 text-emerald-800 dark:text-emerald-200'}`}
    >
      {children}
    </p>
  );
}
export function Loading() {
  return (
    <p role="status" className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" />
      {f.loading}
    </p>
  );
}
function Empty({icon: Icon, children}: {icon: typeof Bell; children: React.ReactNode}) {
  return (
    <div className="panel grid place-items-center gap-3 p-10 text-center text-sm text-muted-foreground">
      <Icon className="size-8 opacity-60" />
      <p className="max-w-sm leading-7">{children}</p>
    </div>
  );
}
// Loads something and keeps loading / error / data apart, with a retry. `deps` are the plain values the load depends
// on (the api object is stable); the previous data stays on screen while the next load runs.
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [tick, setTick] = useState(0);
  const key = `${JSON.stringify(deps.map(d => (typeof d === 'object' && d !== null ? null : d)))}#${tick}`;
  const [state, setState] = useState<{key: string; data?: T; error?: string}>({key: ''});
  useEffect(() => {
    let alive = true;
    load().then(
      data => alive && setState({key, data}),
      e => alive && setState(s => ({key, data: s.data, error: message(e)}))
    );
    return () => {
      alive = false;
    };
    // The key stands for the dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return {
    data: state.data,
    error: state.key === key ? state.error : undefined,
    loading: state.key !== key,
    reload: () => setTick(n => n + 1),
    set: (data: T) => setState({key, data}),
  };
}
function Failed({error, retry}: {error: string; retry: () => void}) {
  return (
    <div className="space-y-3">
      <Alert>{error}</Alert>
      <button className="btn-secondary gap-2" onClick={retry}>
        <RotateCcw className="size-4" />
        {f.retry}
      </button>
    </div>
  );
}

// Pictures: picked, checked here for type and size, uploaded one by one, removable before sending.
export function PicturePicker({
  api,
  value,
  onChange,
  label,
}: {
  api: FeedbackApi;
  value: UploadedPicture[];
  onChange: (v: UploadedPicture[]) => void;
  label: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [previews, setPreviews] = useState<Record<string, string>>({});
  async function pick(list: FileList | null) {
    setError('');
    const files = Array.from(list ?? []).slice(0, maxPictures - value.length);
    let next = value;
    for (const file of files) {
      if (!(pictureTypes as readonly string[]).includes(file.type) || file.size > maxPictureSize) {
        setError(f.pictureHint);
        continue;
      }
      setBusy(true);
      try {
        const pic = await api.upload(file);
        next = [...next, pic];
        setPreviews(p => ({...p, [pic.path]: URL.createObjectURL(file)}));
        onChange(next);
      } catch (e) {
        setError(message(e));
      } finally {
        setBusy(false);
      }
    }
    if (input.current) input.current.value = '';
  }
  return (
    <div className="space-y-2">
      <span className="text-[13px] font-semibold">{label}</span>
      <div className="flex flex-wrap gap-2">
        {value.map(p => (
          <div key={p.path} className="relative size-20 overflow-hidden rounded-xl border border-border bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local preview */}
            {previews[p.path] && <img src={previews[p.path]} alt="" className="size-full object-cover" />}
            <button
              type="button"
              className="absolute end-1 top-1 grid size-7 place-items-center rounded-full bg-black/60 text-white"
              aria-label={f.removePicture}
              onClick={() => onChange(value.filter(x => x.path !== p.path))}
            >
              <X className="size-4" />
            </button>
          </div>
        ))}
        {value.length < maxPictures && (
          <button
            type="button"
            className="grid size-20 place-items-center rounded-xl border border-dashed border-border text-muted-foreground hover:bg-muted"
            onClick={() => input.current?.click()}
            disabled={busy}
            aria-label={label}
          >
            {busy ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-6" />}
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept={pictureTypes.join(',')}
        multiple
        hidden
        onChange={e => pick(e.target.files)}
      />
      <p className="text-xs text-muted-foreground">{busy ? f.uploading : f.pictureHint}</p>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}
// A stored picture, shown through a short-lived link asked for only when it is displayed.
export function Picture({api, pic, admin = false}: {api: FeedbackApi; pic: Attachment; admin?: boolean}) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let alive = true;
    api.get<{url: string}>('picture', {id: pic.id}).then(
      r => alive && setUrl(r.url),
      () => {}
    );
    return () => {
      alive = false;
    };
  }, [api, pic.id, admin]);
  return url ? (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="block size-24 overflow-hidden rounded-xl border border-border"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived private link */}
      <img src={url} alt="" className="size-full object-cover" />
    </a>
  ) : (
    <span className="grid size-24 place-items-center rounded-xl border border-border bg-muted">
      <Loader2 className="size-4 animate-spin" />
    </span>
  );
}

function VoteButton({api, p, onChange}: {api: FeedbackApi; p: Proposal; onChange: (p: Proposal) => void}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const closed = ['shipped', 'deferred'].includes(p.implementationStatus) && !p.voted;
  return (
    <div className="flex flex-col items-center gap-1">
      <button
        className={`flex min-h-14 min-w-16 flex-col items-center justify-center rounded-xl border px-2 text-xs font-bold transition ${p.voted ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:border-primary'}`}
        aria-pressed={p.voted}
        aria-label={`${p.voted ? f.voted : f.vote}: ${p.title} (${f.votes(p.votes)})`}
        disabled={busy || closed}
        title={closed ? f.votingClosed : undefined}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            const r = await api.post<{voted: boolean; votes: number}>({action: 'request.vote', id: p.id, on: !p.voted});
            onChange({...p, voted: r.voted, votes: r.votes});
          } catch (e) {
            setError(message(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <ThumbsUp className="size-4" />}
        <span className="mt-0.5 tabular-nums">{p.votes}</span>
      </button>
      {error && (
        <span role="alert" className="max-w-24 text-center text-[11px] text-red-600">
          {error}
        </span>
      )}
    </div>
  );
}
function ProposalCard({
  api,
  p,
  onChange,
  open,
}: {
  api: FeedbackApi;
  p: Proposal;
  onChange: (p: Proposal) => void;
  open: (id: string) => void;
}) {
  return (
    <li className="panel flex gap-4 p-4">
      {p.moderationStatus === 'approved' && !p.mergedInto && <VoteButton api={api} p={p} onChange={onChange} />}
      <div className="min-w-0 flex-1 space-y-2">
        <button className="text-start text-base font-bold leading-7 hover:text-primary" onClick={() => open(p.id)}>
          {p.title}
        </button>
        <p className="line-clamp-2 whitespace-pre-line text-sm leading-7 text-muted-foreground">{p.description}</p>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Status tone="muted">{requestCategories[p.category]}</Status>
          {p.moderationStatus === 'approved' ? (
            <Status tone="primary">{implementationStatuses[p.implementationStatus]}</Status>
          ) : (
            <Status tone={moderationTone[p.moderationStatus]}>{moderationStatuses[p.moderationStatus]}</Status>
          )}
          {p.mergedInto && (
            <Status tone="muted">
              {f.mergedInto} #{p.mergedInto.number}
            </Status>
          )}
          <span className="text-muted-foreground">{date(p.publishedAt ?? p.createdAt)}</span>
        </div>
        {p.mine && p.note && (
          <p className="rounded-lg bg-amber-500/10 p-2 text-sm leading-7">
            <b>{f.adminNote}: </b>
            {p.note}
          </p>
        )}
      </div>
    </li>
  );
}
function Proposals({api, scope, open}: {api: FeedbackApi; scope: 'public' | 'mine'; open: (id: string) => void}) {
  const [search, setSearch] = useState(''),
    [applied, setApplied] = useState(''),
    [category, setCategory] = useState(''),
    [sort, setSort] = useState<'newest' | 'votes'>('newest'),
    [page, setPage] = useState(1),
    // Pages already shown above the one being loaded («عرض المزيد»).
    [earlier, setEarlier] = useState<Proposal[]>([]);
  const list = useLoad(
    () => api.get<Page<Proposal>>('proposals', {scope, search: applied, category, sort, page}),
    [api, scope, applied, category, sort, page]
  );
  const items = useMemo(() => {
    const all = list.loading && page > 1 ? earlier : [...earlier, ...(list.data?.items ?? [])];
    return [...new Map(all.map(p => [p.id, p])).values()];
  }, [earlier, list.data, list.loading, page]);
  const restart = () => {
    setEarlier([]);
    setPage(1);
  };
  const update = (p: Proposal) => {
    setEarlier(all => all.map(x => (x.id === p.id ? p : x)));
    if (list.data) list.set({...list.data, items: list.data.items.map(x => (x.id === p.id ? p : x))});
  };
  return (
    <div className="space-y-4">
      {scope === 'public' && (
        <form
          role="search"
          className="panel filter-bar"
          onSubmit={e => {
            e.preventDefault();
            restart();
            setApplied(search.trim());
          }}
        >
          <label className="filter-wide">
            {f.search}
            <span className="flex gap-2">
              <input
                className="control"
                type="search"
                maxLength={80}
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
              <button className="btn-primary px-3" aria-label={f.searchButton}>
                <Search className="size-4" />
              </button>
            </span>
          </label>
          <label>
            {f.category}
            <select className="control" value={category} onChange={e => (restart(), setCategory(e.target.value))}>
              <option value="">{f.allCategories}</option>
              {Object.entries(requestCategories).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            {f.sortNewest} / {f.sortVotes}
            <select
              className="control"
              value={sort}
              onChange={e => (restart(), setSort(e.target.value as 'newest' | 'votes'))}
            >
              <option value="newest">{f.sortNewest}</option>
              <option value="votes">{f.sortVotes}</option>
            </select>
          </label>
        </form>
      )}
      {list.error && <Failed error={list.error} retry={list.reload} />}
      {list.loading && page === 1 && <Loading />}
      {!list.loading && !list.error && !items.length && (
        <Empty icon={Lightbulb}>{scope === 'mine' ? f.noMine : applied || category ? f.noResults : f.noIdeas}</Empty>
      )}
      {!!items.length && (
        <ul className="space-y-3" aria-busy={list.loading}>
          {items.map(p => (
            <ProposalCard key={p.id} api={api} p={p} onChange={update} open={open} />
          ))}
        </ul>
      )}
      {list.data && items.length < list.data.total && (
        <button
          className="btn-secondary w-full"
          disabled={list.loading}
          onClick={() => (setEarlier(items), setPage(n => n + 1))}
        >
          {list.loading ? <Loader2 className="size-4 animate-spin" /> : f.more}
        </button>
      )}
    </div>
  );
}
function IdeaForm({api, edit, done}: {api: FeedbackApi; edit?: Proposal; done: (id: string) => void}) {
  const [title, setTitle] = useState(edit?.title ?? ''),
    [description, setDescription] = useState(edit?.description ?? ''),
    [category, setCategory] = useState<RequestCategory>(edit?.category ?? 'grades'),
    [pics, setPics] = useState<UploadedPicture[]>([]),
    [similar, setSimilar] = useState<{id: string; number: number; title: string; votes: number}[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  // Published look-alikes while typing the title (never anyone's unpublished proposal).
  useEffect(() => {
    if (edit || title.trim().length < 4) return;
    const t = setTimeout(() => {
      api.get<typeof similar>('similar', {title: title.trim()}).then(setSimilar, () => setSimilar([]));
    }, 400);
    return () => clearTimeout(t);
  }, [api, title, edit]);
  const valid = title.trim().length >= 5 && description.trim().length >= 20;
  return (
    <form
      className="panel space-y-4 p-5"
      onSubmit={async e => {
        e.preventDefault();
        if (!valid) return setError(f.errors.INVALID_INPUT);
        setBusy(true);
        setError('');
        try {
          const r = edit
            ? await api.post<{id: string}>({
                action: 'request.edit',
                id: edit.id,
                baseVersion: edit.version,
                title,
                description,
                category,
              })
            : await api.post<{id: string}>({action: 'request.create', title, description, category, attachments: pics});
          done(r.id);
        } catch (err) {
          setError(message(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="field">
        <span>{f.title}</span>
        <input
          className="control"
          aria-required="true"
          maxLength={120}
          value={title}
          onChange={e => setTitle(e.target.value)}
          aria-describedby="idea-title-hint"
        />
        <small id="idea-title-hint" className="text-xs text-muted-foreground">
          {f.titleHint}
        </small>
      </label>
      {!edit && title.trim().length >= 4 && !!similar.length && (
        <div className="rounded-xl bg-primary/6 p-3 text-sm" aria-live="polite">
          <p className="mb-2 font-semibold">{f.similar}</p>
          <ul className="space-y-1">
            {similar.map(s => (
              <li key={s.id}>
                <Link className="text-primary underline-offset-4 hover:underline" href={`?idea=${s.id}`}>
                  #{s.number} {s.title}
                </Link>{' '}
                <span className="text-muted-foreground">({f.votes(s.votes)})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <label className="field">
        <span>{f.description}</span>
        <textarea
          className="control min-h-36 leading-7"
          aria-required="true"
          maxLength={4000}
          value={description}
          onChange={e => setDescription(e.target.value)}
          aria-describedby="idea-desc-hint"
        />
        <small id="idea-desc-hint" className="text-xs text-muted-foreground">
          {f.descriptionHint}
        </small>
      </label>
      <label className="field">
        <span>{f.category}</span>
        <select className="control" value={category} onChange={e => setCategory(e.target.value as RequestCategory)}>
          {Object.entries(requestCategories).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {!edit && <PicturePicker api={api} value={pics} onChange={setPics} label={f.picture} />}
      {error && <Alert>{error}</Alert>}
      <button className="btn-primary gap-2" disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        {edit ? f.saveEdit : f.submitIdea}
      </button>
    </form>
  );
}
function IdeaDetail({api, id, back}: {api: FeedbackApi; id: string; back: () => void}) {
  const item = useLoad(() => api.get<Proposal>('proposal', {id}), [api, id]);
  const [editing, setEditing] = useState(false),
    [notice, setNotice] = useState('');
  const p = item.data;
  return (
    <div className="space-y-4">
      <button className="btn-secondary gap-2" onClick={back}>
        <ArrowRight className="size-4" />
        {f.back}
      </button>
      {item.loading && !p && <Loading />}
      {item.error && <Failed error={item.error} retry={item.reload} />}
      {notice && <Alert kind="ok">{notice}</Alert>}
      {p && !editing && (
        <article className="panel space-y-4 p-5">
          <div className="flex gap-4">
            {p.moderationStatus === 'approved' && !p.mergedInto && <VoteButton api={api} p={p} onChange={item.set} />}
            <div className="min-w-0 flex-1 space-y-2">
              <h2 className="text-lg font-bold leading-8">
                <span className="text-muted-foreground">#{p.number}</span> {p.title}
              </h2>
              <div className="flex flex-wrap gap-2">
                <Status tone="muted">{requestCategories[p.category]}</Status>
                {p.moderationStatus === 'approved' ? (
                  <Status tone="primary">{implementationStatuses[p.implementationStatus]}</Status>
                ) : (
                  <Status tone={moderationTone[p.moderationStatus]}>{moderationStatuses[p.moderationStatus]}</Status>
                )}
              </div>
            </div>
          </div>
          <p className="whitespace-pre-line text-sm leading-8">{p.description}</p>
          {!!p.attachments.length && (
            <div className="flex flex-wrap gap-2">
              {p.attachments.map(a => (
                <Picture key={a.id} api={api} pic={a} />
              ))}
            </div>
          )}
          {p.mergedInto && (
            <p className="text-sm">
              {f.mergedInto}{' '}
              <Link className="text-primary underline" href={`?idea=${p.mergedInto.id}`}>
                #{p.mergedInto.number} {p.mergedInto.title}
              </Link>
            </p>
          )}
          {p.mine && p.note && (
            <p className="rounded-lg bg-amber-500/10 p-3 text-sm leading-7">
              <b>{f.adminNote}: </b>
              {p.note}
            </p>
          )}
          {p.mine && ['pending', 'needs_revision'].includes(p.moderationStatus) && (
            <button className="btn-secondary" onClick={() => setEditing(true)}>
              {f.edit}
            </button>
          )}
          {!!p.history?.length && (
            <section>
              <h3 className="mb-2 text-sm font-bold">{f.history}</h3>
              <ol className="space-y-2 border-s-2 border-border ps-4 text-sm">
                {p.history.map((h, i) => (
                  <li key={i}>
                    <span className="font-semibold">{f.historyActions[h.action] ?? h.action}</span>{' '}
                    <span className="text-xs text-muted-foreground">{date(h.at)}</span>
                    {h.note && <p className="text-muted-foreground">{h.note}</p>}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </article>
      )}
      {p && editing && (
        <IdeaForm
          api={api}
          edit={p}
          done={() => {
            setEditing(false);
            setNotice(f.ideaSent);
            item.reload();
          }}
        />
      )}
    </div>
  );
}
function ReportForm({api, from, done}: {api: FeedbackApi; from: string; done: (id: string, n: string) => void}) {
  const [category, setCategory] = useState<BugCategory>('functional'),
    [description, setDescription] = useState(''),
    [steps, setSteps] = useState(''),
    [expected, setExpected] = useState(''),
    [actual, setActual] = useState(''),
    [route, setRoute] = useState(from),
    [pics, setPics] = useState<UploadedPicture[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <form
      className="panel space-y-4 p-5"
      onSubmit={async e => {
        e.preventDefault();
        if (description.trim().length < 10) return setError(f.errors.INVALID_INPUT);
        setBusy(true);
        setError('');
        try {
          const r = await api.post<{id: string; ticketNumber: string}>({
            action: 'report.create',
            category,
            description,
            steps,
            expected,
            actual,
            route,
            diagnostics: collectDiagnostics(appVersion),
            attachments: pics,
          });
          done(r.id, r.ticketNumber);
        } catch (err) {
          setError(message(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-sm leading-7 text-muted-foreground">{f.reportIntro}</p>
      <fieldset className="space-y-2">
        <legend className="text-[13px] font-semibold">{f.problemType}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(bugCategories) as BugCategory[]).map(k => (
            <label
              key={k}
              className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm ${category === k ? 'border-primary bg-primary/6' : 'border-border'}`}
            >
              <input
                type="radio"
                name="bug-category"
                value={k}
                checked={category === k}
                onChange={() => setCategory(k)}
              />
              {k === 'security' && <ShieldAlert className="size-4 text-red-600" />}
              {bugCategories[k]}
            </label>
          ))}
        </div>
        {category === 'security' && (
          <p className="text-xs leading-6 text-red-700 dark:text-red-300">{f.securityHint}</p>
        )}
      </fieldset>
      <label className="field">
        <span>{f.whatHappened}</span>
        <textarea
          className="control min-h-28 leading-7"
          aria-required="true"
          maxLength={4000}
          value={description}
          onChange={e => setDescription(e.target.value)}
        />
      </label>
      <label className="field">
        <span>{f.steps}</span>
        <textarea
          className="control min-h-20 leading-7"
          maxLength={3000}
          value={steps}
          onChange={e => setSteps(e.target.value)}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="field">
          <span>{f.expected}</span>
          <textarea
            className="control min-h-20 leading-7"
            maxLength={2000}
            value={expected}
            onChange={e => setExpected(e.target.value)}
          />
        </label>
        <label className="field">
          <span>{f.actual}</span>
          <textarea
            className="control min-h-20 leading-7"
            maxLength={2000}
            value={actual}
            onChange={e => setActual(e.target.value)}
          />
        </label>
      </div>
      <label className="field">
        <span>{f.page}</span>
        <input
          className="control"
          dir="ltr"
          maxLength={300}
          value={route}
          onChange={e => setRoute(e.target.value.replace(/[^A-Za-z0-9/_-]/g, ''))}
        />
      </label>
      <PicturePicker api={api} value={pics} onChange={setPics} label={f.pictures} />
      <p className="rounded-xl bg-amber-500/10 p-3 text-xs leading-6">
        {f.sensitive} {f.diagnosticsNote}
      </p>
      {error && <Alert>{error}</Alert>}
      <button className="btn-primary gap-2" disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        {f.sendReport}
      </button>
    </form>
  );
}
function Tickets({api, open}: {api: FeedbackApi; open: (id: string) => void}) {
  const list = useLoad(() => api.get<Page<Ticket>>('tickets', {page: 1}), [api]);
  if (list.loading && !list.data) return <Loading />;
  if (list.error) return <Failed error={list.error} retry={list.reload} />;
  if (!list.data?.items.length) return <Empty icon={MessageSquare}>{f.noTickets}</Empty>;
  return (
    <ul className="space-y-3">
      {list.data.items.map(t => (
        <li key={t.id}>
          <button
            className="panel flex w-full flex-wrap items-center gap-3 p-4 text-start hover:border-primary"
            onClick={() => open(t.id)}
          >
            <bdi dir="ltr" className="font-mono text-sm font-bold">
              {t.ticketNumber}
            </bdi>
            <Status tone={bugTone[t.status]}>{bugStatuses[t.status]}</Status>
            {t.unread && <Status tone="primary">{f.newBadge}</Status>}
            <span className="min-w-0 flex-1 truncate text-sm">{t.description}</span>
            <span className="text-xs text-muted-foreground">{date(t.updatedAt)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
export function Conversation({api, t, staff = false}: {api: FeedbackApi; t: TicketDetail; staff?: boolean}) {
  return (
    <ol className="space-y-3" aria-label={f.conversation}>
      {t.messages.map(m => (
        <li
          key={m.id}
          className={`max-w-[90%] rounded-2xl p-3 text-sm leading-7 ${m.internal ? 'border border-dashed border-amber-500/60 bg-amber-500/8' : m.fromStaff ? 'bg-muted' : 'ms-auto bg-primary/10'}`}
        >
          <p className="mb-1 text-xs font-semibold text-muted-foreground">
            {m.fromStaff ? (staff ? (m.sender ?? f.support) : f.support) : staff ? (m.sender ?? '') : f.you}
            {m.internal && ` · ${f.admin.internalBadge}`} · {date(m.at)}
          </p>
          <p className="whitespace-pre-line">{m.body}</p>
          {!!m.attachments.length && (
            <div className="mt-2 flex flex-wrap gap-2">
              {m.attachments.map(a => (
                <Picture key={a.id} api={api} pic={a} />
              ))}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
export function Timeline({t}: {t: TicketDetail}) {
  return (
    <ol className="space-y-2 border-s-2 border-border ps-4 text-sm">
      {t.events.map((e, i) => (
        <li key={i}>
          <span className="font-semibold">{f.eventKinds[e.kind] ?? e.kind}</span>
          {e.kind === 'status' || e.kind === 'reopened' || e.kind === 'confirmed' ? (
            <span className="text-muted-foreground">
              {' '}
              — {bugStatuses[e.after as keyof typeof bugStatuses] ?? e.after}
            </span>
          ) : e.kind === 'priority' ? (
            <span className="text-muted-foreground">
              {' '}
              — {bugPriorities[e.after as keyof typeof bugPriorities] ?? e.after}
            </span>
          ) : null}{' '}
          <span className="text-xs text-muted-foreground">{date(e.at)}</span>
        </li>
      ))}
    </ol>
  );
}
function TicketView({api, id, back}: {api: FeedbackApi; id: string; back: () => void}) {
  const item = useLoad(() => api.get<TicketDetail>('ticket', {id}), [api, id]);
  const [body, setBody] = useState(''),
    [pics, setPics] = useState<UploadedPicture[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const t = item.data;
  async function act(cmd: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      await api.post(cmd);
      setBody('');
      setPics([]);
      item.reload();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <button className="btn-secondary gap-2" onClick={back}>
        <ArrowRight className="size-4" />
        {f.back}
      </button>
      {item.loading && !t && <Loading />}
      {item.error && <Failed error={item.error} retry={item.reload} />}
      {t && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <section className="panel space-y-4 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold">
                {f.ticket} <bdi dir="ltr">{t.ticketNumber}</bdi>
              </h2>
              <Status tone={bugTone[t.status]}>{bugStatuses[t.status]}</Status>
              <Status tone="muted">{bugCategories[t.category]}</Status>
            </div>
            <p className="whitespace-pre-line text-sm leading-8">{t.description}</p>
            {[
              [f.steps, t.steps],
              [f.expected, t.expected],
              [f.actual, t.actual],
            ]
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k}>
                  <p className="text-xs font-semibold text-muted-foreground">{k}</p>
                  <p className="whitespace-pre-line text-sm leading-7">{v}</p>
                </div>
              ))}
            {!!t.attachments.length && (
              <div className="flex flex-wrap gap-2">
                {t.attachments.map(a => (
                  <Picture key={a.id} api={api} pic={a} />
                ))}
              </div>
            )}
            <h3 className="pt-2 text-sm font-bold">{f.conversation}</h3>
            <Conversation api={api} t={t} />
            {t.status !== 'closed' && (
              <form
                className="space-y-3"
                onSubmit={e => {
                  e.preventDefault();
                  if (body.trim()) void act({action: 'report.reply', id: t.id, body, attachments: pics});
                }}
              >
                <label className="field">
                  <span>{f.reply}</span>
                  <textarea
                    className="control min-h-24 leading-7"
                    maxLength={4000}
                    value={body}
                    onChange={e => setBody(e.target.value)}
                  />
                </label>
                <PicturePicker api={api} value={pics} onChange={setPics} label={f.pictures} />
                <button className="btn-primary gap-2" disabled={busy || !body.trim()}>
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                  {f.sendReply}
                </button>
              </form>
            )}
            {error && <Alert>{error}</Alert>}
          </section>
          <aside className="panel h-fit space-y-4 p-5">
            <h3 className="text-sm font-bold">{f.timeline}</h3>
            <Timeline t={t} />
            {t.status === 'fixed' && (
              <button
                className="btn-primary w-full gap-2"
                disabled={busy}
                onClick={() => act({action: 'report.reporter', id: t.id, step: 'confirm'})}
              >
                <CheckCircle2 className="size-4" />
                {f.confirmFix}
              </button>
            )}
            {(t.status === 'fixed' || t.status === 'closed') && (
              <button
                className="btn-secondary w-full gap-2"
                disabled={busy}
                onClick={() => act({action: 'report.reporter', id: t.id, step: 'reopen'})}
              >
                <RotateCcw className="size-4" />
                {f.reopen}
              </button>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
function Notices({api, base, onRead}: {api: FeedbackApi; base: string; onRead: () => void}) {
  const list = useLoad(() => api.get<{items: Notice[]}>('inbox', {page: 1}), [api]);
  if (list.loading && !list.data) return <Loading />;
  if (list.error) return <Failed error={list.error} retry={list.reload} />;
  const items = list.data?.items ?? [];
  if (!items.length) return <Empty icon={Bell}>{f.noInbox}</Empty>;
  const href = (link: string) => (base ? `${base}${link}` : link);
  return (
    <div className="space-y-3">
      {items.some(n => !n.read) && (
        <button
          className="btn-secondary"
          onClick={async () => {
            await api.post({action: 'inbox.read', ids: null}).catch(() => {});
            list.reload();
            onRead();
          }}
        >
          {f.markAllRead}
        </button>
      )}
      <ul className="space-y-2">
        {items.map(n => (
          <li key={n.id}>
            <Link
              href={href(n.link)}
              onClick={() => void api.post({action: 'inbox.read', ids: [n.id]}).then(onRead, () => {})}
              className={`panel flex items-center gap-3 p-4 text-sm hover:border-primary ${n.read ? 'opacity-70' : ''}`}
            >
              {!n.read && <span className="size-2 shrink-0 rounded-full bg-primary" aria-label={f.newBadge} />}
              <span className="min-w-0 flex-1">{n.title}</span>
              <span className="text-xs text-muted-foreground">{date(n.at)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// «المساعدة وتطوير مسار»: one page with six sections; ?tab=, ?idea= and ?ticket= open a section or an item directly.
export function HelpCenter({
  api,
  tab: initialTab = 'ideas',
  idea: initialIdea,
  ticket: initialTicket,
  from = '',
  demo = false,
}: {
  api: FeedbackApi;
  tab?: HelpTab;
  idea?: string;
  ticket?: string;
  from?: string;
  demo?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [tab, setTab] = useState<HelpTab>(initialTicket ? 'tickets' : initialIdea ? 'ideas' : initialTab),
    [idea, setIdea] = useState(initialIdea),
    [ticket, setTicket] = useState(initialTicket),
    [notice, setNotice] = useState(''),
    [mineKey, setMineKey] = useState(0);
  const counts = useLoad(() => api.get<{notifications: number; tickets: number}>('counts'), [api]);
  // Links inside the page (similar proposals, notifications) change the query; follow them.
  const [seen, setSeen] = useState({initialTab, initialIdea, initialTicket});
  if (seen.initialTab !== initialTab || seen.initialIdea !== initialIdea || seen.initialTicket !== initialTicket) {
    setSeen({initialTab, initialIdea, initialTicket});
    setIdea(initialIdea);
    setTicket(initialTicket);
    setTab(initialTicket ? 'tickets' : initialIdea ? 'ideas' : initialTab);
  }
  const go = (next: HelpTab, extra: Record<string, string> = {}) => {
    setTab(next);
    setIdea(extra.idea);
    setTicket(extra.ticket);
    router.replace(`${pathname}?${new URLSearchParams({tab: next, ...extra})}`, {scroll: false});
  };
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const badge = useMemo(
    () =>
      ({tickets: counts.data?.tickets ?? 0, inbox: counts.data?.notifications ?? 0}) as Partial<
        Record<HelpTab, number>
      >,
    [counts.data]
  );
  return (
    <div className="space-y-5">
      <div className="page-head">
        <div>
          <h1>{f.nav}</h1>
          <p className="max-w-2xl">{f.intro}</p>
        </div>
      </div>
      <div
        role="tablist"
        aria-label={f.nav}
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
        onKeyDown={e => {
          const i = helpTabs.indexOf(tab);
          // Right-to-left: the left arrow moves to the next section.
          const step = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const next = helpTabs[(i + step + helpTabs.length) % helpTabs.length];
          go(next);
          tabRefs.current[helpTabs.indexOf(next)]?.focus();
        }}
      >
        {helpTabs.map((t, i) => {
          const Icon = icons[t];
          const n = badge[t] ?? 0;
          return (
            <button
              key={t}
              ref={el => {
                tabRefs.current[i] = el;
              }}
              role="tab"
              id={`help-tab-${t}`}
              aria-selected={tab === t}
              aria-controls="help-panel"
              tabIndex={tab === t ? 0 : -1}
              onClick={() => go(t)}
              className={`flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-semibold ${tab === t ? 'bg-primary text-primary-foreground' : 'border border-border bg-card hover:bg-muted'}`}
            >
              <Icon className="size-4" />
              {f.tabs[t]}
              {n > 0 && (
                <span
                  className={`min-w-5 rounded-full px-1.5 text-xs ${tab === t ? 'bg-white/25' : 'bg-primary text-primary-foreground'}`}
                  aria-label={`${n} ${f.newBadge}`}
                >
                  {n}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <section
        id="help-panel"
        role="tabpanel"
        aria-labelledby={`help-tab-${tab}`}
        tabIndex={-1}
        className="outline-none"
      >
        {notice && (
          <div className="mb-4">
            <Alert kind="ok">{notice}</Alert>
          </div>
        )}
        {tab === 'ideas' &&
          (idea ? (
            <IdeaDetail api={api} id={idea} back={() => go('ideas')} />
          ) : (
            <Proposals api={api} scope="public" open={id => go('ideas', {idea: id})} />
          ))}
        {tab === 'mine' &&
          (idea ? (
            <IdeaDetail api={api} id={idea} back={() => go('mine')} />
          ) : (
            <Proposals key={mineKey} api={api} scope="mine" open={id => go('mine', {idea: id})} />
          ))}
        {tab === 'new' && (
          <IdeaForm
            api={api}
            done={() => {
              setNotice(f.ideaSent);
              setMineKey(k => k + 1);
              go('mine');
            }}
          />
        )}
        {tab === 'report' && (
          <ReportForm
            api={api}
            from={from}
            done={(id, n) => {
              setNotice(f.reportSent(n));
              go('tickets', {ticket: id});
            }}
          />
        )}
        {tab === 'tickets' &&
          (ticket ? (
            <TicketView
              api={api}
              id={ticket}
              back={() => {
                counts.reload();
                go('tickets');
              }}
            />
          ) : (
            <Tickets api={api} open={id => go('tickets', {ticket: id})} />
          ))}
        {tab === 'inbox' && <Notices api={api} base={demo ? '/demo' : ''} onRead={counts.reload} />}
      </section>
    </div>
  );
}

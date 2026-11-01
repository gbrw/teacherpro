'use client';
import {useState} from 'react';
import {ArrowRight, Loader2, MessageSquare, Search, Send} from 'lucide-react';
import {feedbackAr as f} from '@/i18n/feedback-ar';
import {
  bugCategories,
  bugPriorities,
  bugStatuses,
  implementationStatuses,
  moderationStatuses,
  requestCategories,
  staffBugStatuses,
  type BugPriority,
  type ImplementationStatus,
  type Page,
  type Proposal,
  type Ticket,
  type TicketDetail,
} from '@/domain/feedback';
import {errorCode, type FeedbackApi} from '@/lib/feedback-client';
import {Alert, Conversation, Loading, Picture, Timeline, useLoad} from './help-center';

const a = f.admin;
const message = (e: unknown) => f.errors[errorCode(e)] ?? f.errors.default;
const date = (iso: string) => new Date(iso).toLocaleString('ar-IQ', {dateStyle: 'medium', timeStyle: 'short'});
type Step = 'approve' | 'reject' | 'revise' | 'hide' | 'roadmap' | 'merge';

function ProposalModeration({api, p, done}: {api: FeedbackApi; p: Proposal; done: () => void}) {
  const [step, setStep] = useState<Step>(p.moderationStatus === 'approved' ? 'roadmap' : 'approve'),
    [note, setNote] = useState(''),
    [status, setStatus] = useState<ImplementationStatus>(p.implementationStatus),
    [target, setTarget] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const targets = useLoad(
    () =>
      step === 'merge'
        ? api.adminGet<Page<Proposal>>('proposals', {status: 'approved', sort: 'votes'})
        : Promise.resolve(null),
    [api, step]
  );
  const steps: Step[] =
    p.moderationStatus === 'approved'
      ? ['roadmap', 'merge', 'hide']
      : p.moderationStatus === 'hidden' || p.moderationStatus === 'rejected'
        ? ['approve']
        : ['approve', 'revise', 'reject', 'merge', 'hide'];
  const needsNote = step === 'reject' || step === 'revise';
  if (p.mergedInto) return null;
  return (
    <form
      className="space-y-3 rounded-xl bg-muted/60 p-4"
      onSubmit={async e => {
        e.preventDefault();
        if (needsNote && !note.trim()) return setError(a.noteRequired);
        setBusy(true);
        setError('');
        try {
          await api.adminPost({
            action: 'moderate',
            id: p.id,
            baseVersion: p.version,
            step,
            note,
            ...(step === 'roadmap' ? {status} : {}),
            ...(step === 'merge' ? {targetId: target} : {}),
          });
          done();
        } catch (err) {
          setError(message(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={a.apply}>
        {steps.map(s => (
          <label
            key={s}
            className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm ${step === s ? 'border-primary bg-primary/8' : 'border-border bg-card'}`}
          >
            <input type="radio" name={`step-${p.id}`} checked={step === s} onChange={() => setStep(s)} />
            {a[s]}
          </label>
        ))}
      </div>
      {step === 'roadmap' && (
        <label className="field">
          <span>{a.roadmap}</span>
          <select className="control" value={status} onChange={e => setStatus(e.target.value as ImplementationStatus)}>
            {Object.entries(implementationStatuses).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      )}
      {step === 'merge' && (
        <label className="field">
          <span>{a.mergeTarget}</span>
          <select className="control" value={target} onChange={e => setTarget(e.target.value)}>
            <option value="" />
            {targets.data?.items
              .filter(t => t.id !== p.id && !t.mergedInto)
              .map(t => (
                <option key={t.id} value={t.id}>
                  #{t.number} {t.title} ({f.votes(t.votes)})
                </option>
              ))}
          </select>
        </label>
      )}
      <label className="field">
        <span>{a.note}</span>
        <textarea
          className="control min-h-16"
          maxLength={1000}
          aria-required={needsNote}
          value={note}
          onChange={e => setNote(e.target.value)}
        />
      </label>
      {error && <Alert>{error}</Alert>}
      <button className="btn-primary gap-2" disabled={busy || (step === 'merge' && !target)}>
        {busy && <Loader2 className="size-4 animate-spin" />}
        {a.apply}
      </button>
    </form>
  );
}
function ProposalsPanel({api}: {api: FeedbackApi}) {
  const [status, setStatus] = useState('pending'),
    [search, setSearch] = useState(''),
    [applied, setApplied] = useState(''),
    [sort, setSort] = useState('newest'),
    [page, setPage] = useState(1),
    [open, setOpen] = useState<string | null>(null),
    [notice, setNotice] = useState('');
  const list = useLoad(
    () =>
      api.adminGet<Page<Proposal> & {pending: number}>('proposals', {
        status: status || 'all',
        search: applied,
        sort,
        page,
      }),
    [api, status, applied, sort, page]
  );
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  return (
    <div className="space-y-4">
      <form
        role="search"
        className="panel filter-bar"
        onSubmit={e => {
          e.preventDefault();
          setPage(1);
          setApplied(search.trim());
        }}
      >
        <label>
          {f.status}
          <select className="control" value={status} onChange={e => (setPage(1), setStatus(e.target.value))}>
            <option value="">{a.allStatuses}</option>
            {Object.entries(moderationStatuses).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          {a.sortUpdated}
          <select className="control" value={sort} onChange={e => (setPage(1), setSort(e.target.value))}>
            <option value="newest">{f.sortNewest}</option>
            <option value="votes">{f.sortVotes}</option>
          </select>
        </label>
        <label className="filter-wide">
          {a.searchProposals}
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
      </form>
      {list.data && <p className="text-sm text-muted-foreground">{a.pending(list.data.pending)}</p>}
      {notice && <Alert kind="ok">{notice}</Alert>}
      {list.error && <Alert>{list.error}</Alert>}
      {list.loading && !list.data && <Loading />}
      {list.data && !list.data.items.length && <p className="panel p-6 text-sm text-muted-foreground">{a.empty}</p>}
      <ul className="space-y-3" aria-busy={list.loading}>
        {list.data?.items.map(p => (
          <li key={p.id} className="panel space-y-3 p-4">
            <button
              className="flex w-full flex-wrap items-center gap-2 text-start"
              aria-expanded={open === p.id}
              onClick={() => setOpen(open === p.id ? null : p.id)}
            >
              <span className="text-xs text-muted-foreground">#{p.number}</span>
              <span className="min-w-0 flex-1 font-bold">{p.title}</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                {moderationStatuses[p.moderationStatus]}
              </span>
              {p.moderationStatus === 'approved' && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
                  {implementationStatuses[p.implementationStatus]}
                </span>
              )}
              <span className="text-xs tabular-nums">{f.votes(p.votes)}</span>
            </button>
            {open === p.id && (
              <div className="space-y-3 text-sm">
                <p className="whitespace-pre-line leading-7">{p.description}</p>
                <p className="text-xs text-muted-foreground">
                  {requestCategories[p.category]} · {a.owner}: {p.owner?.name}{' '}
                  {p.owner?.email && <bdi dir="ltr">{p.owner.email}</bdi>} · {date(p.createdAt)}
                </p>
                {!!p.attachments.length && (
                  <div className="flex flex-wrap gap-2">
                    {p.attachments.map(x => (
                      <Picture key={x.id} api={api} pic={x} />
                    ))}
                  </div>
                )}
                {p.note && <p className="rounded-lg bg-amber-500/10 p-2">{p.note}</p>}
                {p.mergedInto && (
                  <p>
                    {f.mergedInto} #{p.mergedInto.number} {p.mergedInto.title}
                  </p>
                )}
                <ProposalModeration
                  api={api}
                  p={p}
                  done={() => {
                    setNotice(a.done);
                    setOpen(null);
                    list.reload();
                  }}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <nav className="flex items-center justify-center gap-2" aria-label="pagination">
          <button className="btn-secondary" disabled={page <= 1} onClick={() => setPage(n => n - 1)}>
            ‹
          </button>
          <span className="text-sm tabular-nums">
            {page} / {pages}
          </span>
          <button className="btn-secondary" disabled={page >= pages} onClick={() => setPage(n => n + 1)}>
            ›
          </button>
        </nav>
      )}
    </div>
  );
}
function TicketPanel({
  api,
  id,
  staff,
  back,
}: {
  api: FeedbackApi;
  id: string;
  staff: {id: string; name: string}[];
  back: () => void;
}) {
  const item = useLoad(() => api.adminGet<TicketDetail>('ticket', {id}), [api, id]);
  const [body, setBody] = useState(''),
    [internal, setInternal] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const t = item.data;
  async function run(cmd: Record<string, unknown>, after = () => {}) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.adminPost(cmd);
      after();
      setNotice(a.done);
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
      {item.error && <Alert>{item.error}</Alert>}
      {notice && <Alert kind="ok">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}
      {t && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <section className="panel space-y-4 p-5">
            <h2 className="text-lg font-bold">
              {f.ticket} <bdi dir="ltr">{t.ticketNumber}</bdi> · {bugCategories[t.category]}
            </h2>
            <p className="text-xs text-muted-foreground">
              {a.reporter}: {t.reporter?.name} {t.reporter?.email && <bdi dir="ltr">{t.reporter.email}</bdi>} ·{' '}
              {date(t.createdAt)}
              {t.route && (
                <>
                  {' '}
                  · {f.page}: <bdi dir="ltr">{t.route}</bdi>
                </>
              )}
            </p>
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
                {t.attachments.map(x => (
                  <Picture key={x.id} api={api} pic={x} admin />
                ))}
              </div>
            )}
            <h3 className="text-sm font-bold">{f.conversation}</h3>
            <Conversation api={api} t={t} staff />
            <form
              className="space-y-3"
              onSubmit={e => {
                e.preventDefault();
                if (body.trim()) void run({action: 'reply', id: t.id, body, internal}, () => setBody(''));
              }}
            >
              <label className="field">
                <span>{f.reply}</span>
                <textarea
                  className={`control min-h-24 leading-7 ${internal ? 'border-amber-500' : ''}`}
                  maxLength={4000}
                  value={body}
                  onChange={e => setBody(e.target.value)}
                />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={internal} onChange={e => setInternal(e.target.checked)} />
                {a.internal}
              </label>
              <button className="btn-primary gap-2" disabled={busy || !body.trim()}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                {f.sendReply}
              </button>
            </form>
          </section>
          <aside className="panel h-fit space-y-4 p-5">
            <TicketControls
              key={t.version}
              t={t}
              staff={staff}
              busy={busy}
              save={c => run({action: 'ticket', id: t.id, baseVersion: t.version, ...c})}
            />
            {t.diagnostics && Object.keys(t.diagnostics).length > 0 && (
              <div>
                <h3 className="mb-1 text-sm font-bold">{a.diagnostics}</h3>
                <dl className="space-y-1 text-xs">
                  {Object.entries(t.diagnostics).map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd>
                        <bdi dir="ltr">{v}</bdi>
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
            <h3 className="text-sm font-bold">{f.timeline}</h3>
            <Timeline t={t} />
          </aside>
        </div>
      )}
    </div>
  );
}
function TicketControls({
  t,
  staff,
  busy,
  save,
}: {
  t: TicketDetail;
  staff: {id: string; name: string}[];
  busy: boolean;
  save: (c: Record<string, unknown>) => void;
}) {
  const [status, setStatus] = useState<string>(t.status),
    [priority, setPriority] = useState<BugPriority>(t.priority),
    [assignee, setAssignee] = useState(t.assignedTo?.id ?? '');
  return (
    <form
      className="space-y-3"
      onSubmit={e => {
        e.preventDefault();
        save({
          ...(status !== t.status ? {status} : {}),
          ...(priority !== t.priority ? {priority} : {}),
          ...(assignee !== (t.assignedTo?.id ?? '') ? {assignedTo: assignee || null} : {}),
        });
      }}
    >
      <label className="field">
        <span>{f.status}</span>
        <select className="control" value={status} onChange={e => setStatus(e.target.value)}>
          <option value={t.status}>{bugStatuses[t.status]}</option>
          {staffBugStatuses
            .filter(s => s !== t.status && (s !== 'reopened' || ['fixed', 'closed'].includes(t.status)))
            .map(s => (
              <option key={s} value={s}>
                {bugStatuses[s]}
              </option>
            ))}
        </select>
      </label>
      <label className="field">
        <span>{f.priority}</span>
        <select className="control" value={priority} onChange={e => setPriority(e.target.value as BugPriority)}>
          {Object.entries(bugPriorities).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{a.assignee}</span>
        <select className="control" value={assignee} onChange={e => setAssignee(e.target.value)}>
          <option value="">{a.unassigned}</option>
          {staff.map(s => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <button className="btn-primary w-full" disabled={busy}>
        {a.save}
      </button>
    </form>
  );
}
function TicketsPanel({api}: {api: FeedbackApi}) {
  const [filters, setFilters] = useState({status: '', priority: '', category: '', unread: false, sort: 'updated'}),
    [search, setSearch] = useState(''),
    [applied, setApplied] = useState(''),
    [page, setPage] = useState(1),
    [open, setOpen] = useState<string | null>(null);
  const list = useLoad(
    () =>
      api.adminGet<Page<Ticket> & {unread: number; staff: {id: string; name: string}[]}>('tickets', {
        ...filters,
        unread: filters.unread || undefined,
        search: applied,
        page,
      }),
    [api, filters, applied, page]
  );
  const set = (k: keyof typeof filters, v: string | boolean) => {
    setPage(1);
    setFilters(x => ({...x, [k]: v}));
  };
  if (open)
    return (
      <TicketPanel
        api={api}
        id={open}
        staff={list.data?.staff ?? []}
        back={() => {
          setOpen(null);
          list.reload();
        }}
      />
    );
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  return (
    <div className="space-y-4">
      <form
        role="search"
        className="panel filter-bar"
        onSubmit={e => {
          e.preventDefault();
          setPage(1);
          setApplied(search.trim());
        }}
      >
        <label>
          {f.status}
          <select className="control" value={filters.status} onChange={e => set('status', e.target.value)}>
            <option value="">{a.allStatuses}</option>
            {Object.entries(bugStatuses).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          {f.priority}
          <select className="control" value={filters.priority} onChange={e => set('priority', e.target.value)}>
            <option value="">{a.allPriorities}</option>
            {Object.entries(bugPriorities).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          {f.problemType}
          <select className="control" value={filters.category} onChange={e => set('category', e.target.value)}>
            <option value="">{f.allCategories}</option>
            {Object.entries(bugCategories).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          {a.sortUpdated}
          <select className="control" value={filters.sort} onChange={e => set('sort', e.target.value)}>
            <option value="updated">{a.sortUpdated}</option>
            <option value="priority">{a.sortPriority}</option>
          </select>
        </label>
        <label className="filter-wide">
          {a.searchTickets}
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
        <label className="flex-row! items-center">
          <span className="flex items-center gap-2">
            <input type="checkbox" checked={filters.unread} onChange={e => set('unread', e.target.checked)} />
            {a.unreadOnly}
          </span>
        </label>
      </form>
      {list.data && <p className="text-sm text-muted-foreground">{a.unread(list.data.unread)}</p>}
      {list.error && <Alert>{list.error}</Alert>}
      {list.loading && !list.data && <Loading />}
      {list.data && !list.data.items.length && <p className="panel p-6 text-sm text-muted-foreground">{a.empty}</p>}
      <ul className="space-y-2" aria-busy={list.loading}>
        {list.data?.items.map(t => (
          <li key={t.id}>
            <button
              className={`panel flex w-full flex-wrap items-center gap-3 p-4 text-start hover:border-primary ${t.unread ? 'border-primary/60' : ''}`}
              onClick={() => setOpen(t.id)}
            >
              {t.unread && <span className="size-2 rounded-full bg-primary" aria-label={f.newBadge} />}
              <bdi dir="ltr" className="font-mono text-sm font-bold">
                {t.ticketNumber}
              </bdi>
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${t.category === 'security' ? 'bg-red-500/10 text-red-700 dark:text-red-300' : 'bg-muted'}`}
              >
                {bugCategories[t.category]}
              </span>
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
                {bugStatuses[t.status]}
              </span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{bugPriorities[t.priority]}</span>
              <span className="min-w-0 flex-1 truncate text-sm">{t.description}</span>
              <span className="text-xs text-muted-foreground">{date(t.updatedAt)}</span>
            </button>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <nav className="flex items-center justify-center gap-2" aria-label="pagination">
          <button className="btn-secondary" disabled={page <= 1} onClick={() => setPage(n => n - 1)}>
            ‹
          </button>
          <span className="text-sm tabular-nums">
            {page} / {pages}
          </span>
          <button className="btn-secondary" disabled={page >= pages} onClick={() => setPage(n => n + 1)}>
            ›
          </button>
        </nav>
      )}
    </div>
  );
}
// «مركز الملاحظات والبلاغات»: proposals for moderators (feedback.moderate), reports for support (support.tickets).
export function FeedbackAdmin({api, moderate, tickets}: {api: FeedbackApi; moderate: boolean; tickets: boolean}) {
  const [view, setView] = useState<'proposals' | 'tickets'>(moderate ? 'proposals' : 'tickets');
  if (!moderate && !tickets) return <Alert>{a.noAccess}</Alert>;
  return (
    <div className="space-y-4">
      {moderate && tickets && (
        <div role="tablist" className="flex gap-2">
          {(['proposals', 'tickets'] as const).map(v => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold ${view === v ? 'bg-primary text-primary-foreground' : 'border border-border bg-card'}`}
            >
              {v === 'tickets' && <MessageSquare className="size-4" />}
              {a[v]}
            </button>
          ))}
        </div>
      )}
      {view === 'proposals' && moderate ? <ProposalsPanel api={api} /> : <TicketsPanel api={api} />}
    </div>
  );
}

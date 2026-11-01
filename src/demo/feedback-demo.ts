import {
  FeedbackError,
  type Attachment,
  type FeedbackCounts,
  type Notice,
  type PictureType,
  type Proposal,
  type Ticket,
  type TicketDetail,
  type TicketEvent,
  type TicketMessage,
} from '@/domain/feedback';
import type {FeedbackApi} from '@/lib/feedback-client';
// The demo keeps everything in this page and follows the same visibility rules as the database: unpublished proposals
// and every report are private to their owner and the (demo) staff.
const me = 'demo-teacher';
type P = Proposal & {ownerId: string; voters: Set<string>; mergedId: string | null};
type T = Ticket & {
  reporterId: string;
  staffUnread: boolean;
  reporterUnread: boolean;
  messages: (TicketMessage & {senderId: string})[];
  events: (TicketEvent & {staffOnly: boolean})[];
  pics: Attachment[];
};
const day = (n: number) => new Date(Date.UTC(2026, 9, n, 8)).toISOString();
let seq = 1;
const id = () => `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;
const pictures = new Map<string, string>();
function seed() {
  const p = (title: string, description: string, extra: Partial<P>, voters: string[]): P => ({
    id: id(),
    number: seq,
    title,
    description,
    category: 'grades',
    moderationStatus: 'approved',
    implementationStatus: 'collecting_votes',
    votes: voters.length,
    voted: false,
    mine: false,
    publishedAt: day(10),
    createdAt: day(9),
    updatedAt: day(10),
    version: 2,
    mergedInto: null,
    note: '',
    attachments: [],
    ownerId: 'other-1',
    voters: new Set(voters),
    mergedId: null,
    history: [],
    ...extra,
  });
  return [
    p(
      'تصدير كشف الدرجات إلى Excel بتنسيق الوزارة',
      'أحتاج تصدير كشف الدرجات بنفس ترتيب أعمدة كشف الوزارة حتى لا أعيد الكتابة يدويًا.',
      {category: 'reports', implementationStatus: 'planned'},
      ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    ),
    p(
      'تنبيه لولي الأمر عند تكرار الغياب',
      'رسالة جاهزة تُقترح تلقائيًا عندما يغيب الطالب ثلاثة أيام متتالية.',
      {category: 'attendance', publishedAt: day(14)},
      ['a', 'b', 'c']
    ),
    p(
      'بنك أسئلة لكل مادة',
      'حفظ الأسئلة التي أكتبها في منشئ الأسئلة لأعيد استخدامها في امتحانات لاحقة.',
      {category: 'exams', implementationStatus: 'in_progress', publishedAt: day(12)},
      ['a', 'b', 'c', 'd', 'e']
    ),
    p(
      'عرض جدول الحصص الأسبوعي',
      'مكان أضع فيه حصصي لكل يوم ويظهر لي في الصفحة الرئيسية.',
      {
        category: 'design',
        moderationStatus: 'pending',
        publishedAt: null,
        ownerId: me,
        mine: true,
        version: 1,
        history: [{action: 'created', note: '', after: {}, at: day(20)}],
      },
      []
    ),
  ];
}
function seedTickets(): T[] {
  const t: T = {
    id: id(),
    ticketNumber: 'MSR-1001',
    category: 'ui',
    description: 'زر الحفظ في صفحة الدرجات يختفي خلف الشريط السفلي على الهاتف.',
    steps: '1. افتح الدرجات من الهاتف\n2. انزل إلى آخر الجدول',
    expected: 'يظهر زر الحفظ كاملاً',
    actual: 'نصف الزر مخفي',
    route: '/grades',
    status: 'waiting_for_reporter',
    priority: 'medium',
    createdAt: day(18),
    updatedAt: day(19),
    version: 3,
    unread: true,
    reporterId: me,
    staffUnread: false,
    reporterUnread: true,
    diagnostics: {appVersion: '1.0.0', device: 'mobile', screen: '390x844'},
    pics: [],
    messages: [
      {
        id: id(),
        body: 'شكرًا لك. ما نوع الهاتف الذي تستخدمه؟',
        internal: false,
        at: day(19),
        mine: false,
        fromStaff: true,
        sender: null,
        attachments: [],
        senderId: 'staff',
      },
      {
        id: id(),
        body: 'يبدو مرتبطًا بارتفاع الشريط السفلي في iOS.',
        internal: true,
        at: day(19),
        mine: false,
        fromStaff: true,
        sender: 'فريق الدعم',
        attachments: [],
        senderId: 'staff',
      },
    ],
    events: [
      {kind: 'created', before: '', after: 'new', at: day(18), staffOnly: false},
      {kind: 'status', before: 'new', after: 'waiting_for_reporter', at: day(19), staffOnly: false},
      {kind: 'priority', before: 'medium', after: 'medium', at: day(19), staffOnly: true},
    ],
  };
  return [t];
}
export function createFeedbackDemo(): FeedbackApi {
  const proposals = seed();
  const tickets = seedTickets();
  const notices: Notice[] = [
    {
      id: id(),
      kind: 'report_reply',
      title: 'ردّ الدعم على بلاغك MSR-1001',
      link: `/help?ticket=${tickets[0].id}`,
      read: false,
      at: day(19),
    },
  ];
  let ticketNo = 1002;
  const notify = (kind: string, title: string, link: string) =>
    notices.unshift({id: id(), kind, title, link, read: false, at: new Date().toISOString()});
  const view = (p: P, full = false): Proposal => {
    const target = p.mergedId ? proposals.find(x => x.id === p.mergedId) : null;
    return {
      ...p,
      votes: p.voters.size,
      voted: p.voters.has(me),
      mine: p.ownerId === me,
      mergedInto: target ? {id: target.id, number: target.number, title: target.title} : null,
      owner: full
        ? {id: p.ownerId, name: p.ownerId === me ? 'أنت (حساب تجريبي)' : 'مدرّس آخر', email: null}
        : undefined,
      history: full || p.ownerId === me ? p.history : [],
      ...({ownerId: undefined, voters: undefined, mergedId: undefined} as object),
    } as Proposal;
  };
  const isPublic = (p: P) => p.moderationStatus === 'approved' && !p.mergedId;
  const find = (pid: unknown) => {
    const p = proposals.find(x => x.id === pid);
    if (!p) throw new FeedbackError('NOT_FOUND');
    return p;
  };
  const findTicket = (tid: unknown) => {
    const t = tickets.find(x => x.id === tid);
    if (!t) throw new FeedbackError('NOT_FOUND');
    return t;
  };
  const ticketRow = (t: T, staff: boolean): Ticket => ({
    id: t.id,
    ticketNumber: t.ticketNumber,
    category: t.category,
    description: t.description,
    steps: t.steps,
    expected: t.expected,
    actual: t.actual,
    route: t.route,
    status: t.status,
    priority: t.priority,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    version: t.version,
    unread: staff ? t.staffUnread : t.reporterUnread,
    ...(staff
      ? {
          diagnostics: t.diagnostics,
          reporter: {id: t.reporterId, name: 'أنت (حساب تجريبي)', email: null},
          assignedTo: t.assignedTo ?? null,
        }
      : {}),
  });
  const ticketDetail = (t: T, staff: boolean): TicketDetail => ({
    ...ticketRow(t, staff),
    attachments: t.pics,
    messages: t.messages
      .filter(m => staff || !m.internal)
      .map(({senderId, ...m}) => ({
        ...m,
        mine: senderId === me && !staff,
        sender: staff || senderId === me ? m.sender : null,
      })),
    events: t.events.filter(e => staff || !e.staffOnly).map(({staffOnly: _s, ...e}) => (void _s, e)),
  });
  const page = <X>(items: X[], n = 1) => ({
    items: items.slice((n - 1) * 20, n * 20),
    total: items.length,
    page: n,
    pageSize: 20,
  });
  const match = (p: P, s: string) =>
    !s || p.title.toLowerCase().includes(s.toLowerCase()) || p.description.toLowerCase().includes(s.toLowerCase());
  const sorted = (list: P[], sort?: unknown) =>
    [...list].sort(
      (a, b) =>
        (sort === 'votes' ? b.voters.size - a.voters.size : 0) ||
        (b.publishedAt ?? b.createdAt).localeCompare(a.publishedAt ?? a.createdAt)
    );
  const pics = (files: unknown): Attachment[] =>
    ((files as {path: string; mime: PictureType; size: number}[]) ?? []).map(f => ({
      id: f.path.split('/')[1],
      mime: f.mime,
      size: f.size,
    }));
  const wait = <X>(x: X) => new Promise<X>(r => setTimeout(() => r(x), 120));
  return {
    async get<R>(v: string, q: Record<string, unknown> = {}): Promise<R> {
      let out: unknown;
      if (v === 'proposals') {
        const list = proposals.filter(
          p =>
            (q.scope === 'mine' ? p.ownerId === me : isPublic(p)) &&
            match(p, String(q.search ?? '')) &&
            (!q.category || p.category === q.category)
        );
        out = page(
          sorted(list, q.sort).map(p => view(p)),
          Number(q.page ?? 1)
        );
      } else if (v === 'proposal') {
        const p = find(q.id);
        if (!isPublic(p) && p.ownerId !== me) throw new FeedbackError('NOT_FOUND');
        out = view(p);
      } else if (v === 'similar') {
        const words = String(q.title ?? '')
          .toLowerCase()
          .split(/\s+/)
          .filter(w => w.length >= 3);
        out = proposals
          .filter(p => isPublic(p) && words.some(w => p.title.toLowerCase().includes(w)))
          .slice(0, 5)
          .map(p => ({id: p.id, number: p.number, title: p.title, votes: p.voters.size}));
      } else if (v === 'tickets') out = page(tickets.filter(t => t.reporterId === me).map(t => ticketRow(t, false)));
      else if (v === 'ticket') {
        const t = findTicket(q.id);
        t.reporterUnread = false;
        out = ticketDetail(t, false);
      } else if (v === 'inbox') out = {items: notices, page: 1};
      else if (v === 'counts')
        out = {
          notifications: notices.filter(n => !n.read).length,
          tickets: tickets.filter(t => t.reporterUnread).length,
          pendingProposals: proposals.filter(p => p.moderationStatus === 'pending').length,
          newReports: tickets.filter(t => t.staffUnread).length,
        } satisfies FeedbackCounts;
      else if (v === 'picture') out = {url: pictures.get(String(q.id)) ?? ''};
      else throw new FeedbackError('INVALID_INPUT');
      return wait(out as R);
    },
    async post<R>(c: Record<string, unknown>): Promise<R> {
      let out: unknown = {ok: true};
      const now = new Date().toISOString();
      if (c.action === 'request.create') {
        const p: P = {
          id: id(),
          number: seq,
          title: String(c.title),
          description: String(c.description),
          category: c.category as P['category'],
          moderationStatus: 'pending',
          implementationStatus: 'collecting_votes',
          votes: 0,
          voted: false,
          mine: true,
          publishedAt: null,
          createdAt: now,
          updatedAt: now,
          version: 1,
          mergedInto: null,
          note: '',
          attachments: pics(c.attachments),
          ownerId: me,
          voters: new Set(),
          mergedId: null,
          history: [{action: 'created', note: '', after: {}, at: now}],
        };
        proposals.push(p);
        out = {id: p.id};
      } else if (c.action === 'request.edit') {
        const p = find(c.id);
        if (p.ownerId !== me) throw new FeedbackError('NOT_FOUND');
        if (!['pending', 'needs_revision'].includes(p.moderationStatus)) throw new FeedbackError('INVALID_TRANSITION');
        if (p.version !== c.baseVersion) throw new FeedbackError('VERSION_CONFLICT');
        p.history!.push({
          action: p.moderationStatus === 'needs_revision' ? 'resubmitted' : 'edited',
          note: '',
          after: {},
          at: now,
        });
        Object.assign(p, {
          title: c.title,
          description: c.description,
          category: c.category,
          moderationStatus: 'pending',
          version: p.version + 1,
          updatedAt: now,
        });
        out = {id: p.id};
      } else if (c.action === 'request.vote') {
        const p = find(c.id);
        if (!isPublic(p)) throw new FeedbackError('NOT_FOUND');
        if (c.on && ['shipped', 'deferred'].includes(p.implementationStatus)) throw new FeedbackError('VOTING_CLOSED');
        if (c.on) p.voters.add(me);
        else p.voters.delete(me);
        out = {voted: c.on, votes: p.voters.size};
      } else if (c.action === 'report.create') {
        const t: T = {
          id: id(),
          ticketNumber: `MSR-${ticketNo++}`,
          category: c.category as T['category'],
          description: String(c.description),
          steps: String(c.steps ?? ''),
          expected: String(c.expected ?? ''),
          actual: String(c.actual ?? ''),
          route: String(c.route ?? ''),
          status: 'new',
          priority: c.category === 'security' ? 'high' : 'medium',
          createdAt: now,
          updatedAt: now,
          version: 1,
          unread: false,
          reporterId: me,
          staffUnread: true,
          reporterUnread: false,
          diagnostics: c.diagnostics as Record<string, string>,
          pics: pics(c.attachments),
          messages: [],
          events: [{kind: 'created', before: '', after: 'new', at: now, staffOnly: false}],
        };
        tickets.unshift(t);
        out = {id: t.id, ticketNumber: t.ticketNumber};
      } else if (c.action === 'report.reply') {
        const t = findTicket(c.id);
        t.messages.push({
          id: id(),
          body: String(c.body),
          internal: false,
          at: now,
          mine: true,
          fromStaff: false,
          sender: 'أنت',
          attachments: pics(c.attachments),
          senderId: me,
        });
        if (t.status === 'waiting_for_reporter') t.status = 'triaged';
        Object.assign(t, {staffUnread: true, updatedAt: now, version: t.version + 1});
      } else if (c.action === 'report.reporter') {
        const t = findTicket(c.id);
        const next =
          c.step === 'confirm' && t.status === 'fixed'
            ? 'closed'
            : c.step === 'reopen' && ['fixed', 'closed'].includes(t.status)
              ? 'reopened'
              : null;
        if (!next) throw new FeedbackError('INVALID_TRANSITION');
        t.events.push({
          kind: c.step === 'confirm' ? 'confirmed' : 'reopened',
          before: t.status,
          after: next,
          at: now,
          staffOnly: false,
        });
        Object.assign(t, {status: next, staffUnread: true, updatedAt: now, version: t.version + 1});
        out = {status: next};
      } else if (c.action === 'inbox.read') {
        notices.forEach(n => {
          if (!c.ids || (c.ids as string[]).includes(n.id)) n.read = true;
        });
      } else throw new FeedbackError('INVALID_INPUT');
      return wait(out as R);
    },
    async upload(file: File) {
      const path = `00000000-0000-4000-8000-000000000000/${crypto.randomUUID()}`;
      pictures.set(path.split('/')[1], URL.createObjectURL(file));
      return wait({path, mime: (file.type || 'image/png') as PictureType, size: file.size, token: '0'.repeat(64)});
    },
    async adminGet<R>(v: string, q: Record<string, unknown> = {}): Promise<R> {
      if (v === 'proposals') {
        const st = q.status === undefined ? 'pending' : q.status === 'all' ? '' : String(q.status);
        const list = proposals.filter(p => (!st || p.moderationStatus === st) && match(p, String(q.search ?? '')));
        return wait({
          ...page(
            sorted(list, q.sort).map(p => view(p, true)),
            Number(q.page ?? 1)
          ),
          pending: proposals.filter(p => p.moderationStatus === 'pending').length,
        } as R);
      }
      if (v === 'tickets') {
        const list = tickets.filter(
          t =>
            (!q.status || t.status === q.status) &&
            (!q.priority || t.priority === q.priority) &&
            (!q.unread || t.staffUnread) &&
            (!q.search || t.ticketNumber === String(q.search).toUpperCase() || t.description.includes(String(q.search)))
        );
        return wait({
          ...page(list.map(t => ticketRow(t, true))),
          unread: tickets.filter(t => t.staffUnread).length,
          staff: [{id: 'staff', name: 'فريق الدعم'}],
        } as R);
      }
      if (v === 'ticket') {
        const t = findTicket(q.id);
        t.staffUnread = false;
        return wait(ticketDetail(t, true) as R);
      }
      throw new FeedbackError('INVALID_INPUT');
    },
    async adminPost<R>(c: Record<string, unknown>): Promise<R> {
      const now = new Date().toISOString();
      if (c.action === 'moderate') {
        const p = find(c.id);
        if (p.version !== c.baseVersion) throw new FeedbackError('VERSION_CONFLICT');
        if (p.mergedId) throw new FeedbackError('INVALID_TRANSITION');
        const note = String(c.note ?? '');
        const step = c.step;
        if (step === 'approve') {
          if (p.moderationStatus === 'approved') throw new FeedbackError('INVALID_TRANSITION');
          Object.assign(p, {moderationStatus: 'approved', publishedAt: p.publishedAt ?? now, note});
          if (p.ownerId === me) notify('request_approved', `نُشر اقتراحك: ${p.title}`, `/help?idea=${p.id}`);
        } else if (step === 'reject' || step === 'revise') {
          if (!['pending', 'needs_revision'].includes(p.moderationStatus) || !note)
            throw new FeedbackError('INVALID_TRANSITION');
          Object.assign(p, {moderationStatus: step === 'reject' ? 'rejected' : 'needs_revision', note});
          if (p.ownerId === me)
            notify(
              step === 'reject' ? 'request_rejected' : 'request_revision',
              `${step === 'reject' ? 'لم يُقبل اقتراحك: ' : 'مطلوب تعديل اقتراحك: '}${p.title}`,
              '/help?tab=mine'
            );
        } else if (step === 'hide') Object.assign(p, {moderationStatus: 'hidden', note});
        else if (step === 'roadmap') {
          if (p.moderationStatus !== 'approved' || c.status === p.implementationStatus)
            throw new FeedbackError('INVALID_TRANSITION');
          p.implementationStatus = c.status as P['implementationStatus'];
          if (p.voters.has(me) || p.ownerId === me)
            notify('request_roadmap', `تحديث على اقتراح: ${p.title}`, `/help?idea=${p.id}`);
        } else if (step === 'merge') {
          const t = proposals.find(x => x.id === c.targetId || String(x.number) === String(c.targetId));
          if (!t || t.id === p.id || !isPublic(t)) throw new FeedbackError('INVALID_TRANSITION');
          p.voters.forEach(v => t.voters.add(v));
          t.voters.add(p.ownerId);
          p.voters.clear();
          Object.assign(p, {moderationStatus: 'hidden', mergedId: t.id, note});
          t.history!.push({action: 'merged_from', note, after: {number: p.number}, at: now});
        } else throw new FeedbackError('INVALID_INPUT');
        p.history!.push({
          action:
            step === 'approve'
              ? 'approved'
              : step === 'reject'
                ? 'rejected'
                : step === 'revise'
                  ? 'revision_requested'
                  : step === 'merge'
                    ? 'merged_into'
                    : String(step),
          note,
          after: {},
          at: now,
        });
        Object.assign(p, {version: p.version + 1, updatedAt: now});
        return wait({id: p.id} as R);
      }
      const t = findTicket(c.id);
      if (c.action === 'ticket') {
        if (t.version !== c.baseVersion) throw new FeedbackError('VERSION_CONFLICT');
        if (c.status && c.status !== t.status) {
          if (c.status === 'reopened' && !['fixed', 'closed'].includes(t.status))
            throw new FeedbackError('INVALID_TRANSITION');
          t.events.push({kind: 'status', before: t.status, after: String(c.status), at: now, staffOnly: false});
          t.status = c.status as T['status'];
          t.reporterUnread = true;
          notify('report_status', `تغيّرت حالة بلاغك ${t.ticketNumber}`, `/help?ticket=${t.id}`);
        }
        if (c.priority && c.priority !== t.priority) {
          t.events.push({kind: 'priority', before: t.priority, after: String(c.priority), at: now, staffOnly: true});
          t.priority = c.priority as T['priority'];
        }
        if ('assignedTo' in c) t.assignedTo = c.assignedTo ? {id: String(c.assignedTo), name: 'فريق الدعم'} : null;
      } else {
        t.messages.push({
          id: id(),
          body: String(c.body),
          internal: Boolean(c.internal),
          at: now,
          mine: false,
          fromStaff: true,
          sender: 'فريق الدعم',
          attachments: [],
          senderId: 'staff',
        });
        if (!c.internal) {
          t.reporterUnread = true;
          notify('report_reply', `ردّ الدعم على بلاغك ${t.ticketNumber}`, `/help?ticket=${t.id}`);
        }
      }
      Object.assign(t, {version: t.version + 1, updatedAt: now});
      return wait({id: t.id} as R);
    },
  };
}

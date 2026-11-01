import {z} from 'zod';
// «المساعدة وتطوير مسار»: proposals with votes, and private problem reports. The database (migration 0044) is the
// authority for every rule; these schemas only refuse malformed requests early and type the answers.
export const feedbackBucket = 'feedback-files';
export const requestCategories = {
  grades: 'الدرجات',
  attendance: 'الحضور',
  reports: 'التقارير',
  exams: 'منشئ الأسئلة',
  students: 'الطلاب',
  offline: 'العمل بدون إنترنت',
  design: 'الشكل والاستخدام',
  other: 'أخرى',
} as const;
export type RequestCategory = keyof typeof requestCategories;
export const moderationStatuses = {
  pending: 'بانتظار المراجعة',
  needs_revision: 'مطلوب تعديل',
  approved: 'منشور',
  rejected: 'غير مقبول',
  hidden: 'مخفي',
} as const;
export type ModerationStatus = keyof typeof moderationStatuses;
export const implementationStatuses = {
  collecting_votes: 'يجمع الأصوات',
  under_review: 'قيد الدراسة',
  planned: 'ضمن الخطة',
  in_progress: 'قيد التنفيذ',
  shipped: 'أُضيف',
  deferred: 'مؤجل',
} as const;
export type ImplementationStatus = keyof typeof implementationStatuses;
export const bugCategories = {
  functional: 'شيء لا يعمل',
  ui: 'مشكلة في الشكل أو العرض',
  data: 'بيانات غير صحيحة أو ناقصة',
  performance: 'بطء أو تعليق',
  security: 'مشكلة أمنية أو خصوصية',
  other: 'أخرى',
} as const;
export type BugCategory = keyof typeof bugCategories;
export const bugStatuses = {
  new: 'جديد',
  triaged: 'قيد المراجعة',
  in_progress: 'قيد الإصلاح',
  waiting_for_reporter: 'بانتظار ردّك',
  fixed: 'تم الإصلاح',
  closed: 'مغلق',
  reopened: 'أُعيد فتحه',
} as const;
export type BugStatus = keyof typeof bugStatuses;
export const bugPriorities = {critical: 'حرجة', high: 'عالية', medium: 'متوسطة', low: 'منخفضة'} as const;
export type BugPriority = keyof typeof bugPriorities;
// Statuses staff can move a report to (never back to «new»; «reopened» only from fixed or closed, checked in the DB).
export const staffBugStatuses = [
  'triaged',
  'in_progress',
  'waiting_for_reporter',
  'fixed',
  'closed',
  'reopened',
] as const;

export const pictureTypes = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type PictureType = (typeof pictureTypes)[number];
export const maxPictureSize = 3 * 1024 * 1024;
export const maxPictures = 3;
// What a picture really is, from its first bytes (the browser's declared type is not trusted).
export function sniffPicture(head: Uint8Array): PictureType | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => head[i + k] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return null;
}

const uuid = z.uuid();
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
// An uploaded picture, as returned by the upload route: the token proves the server checked it.
export const pictureSchema = z
  .object({
    path: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/),
    mime: z.enum(pictureTypes),
    size: z.int().min(1).max(maxPictureSize),
    token: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();
export type UploadedPicture = z.infer<typeof pictureSchema>;
const pictures = z.array(pictureSchema).max(maxPictures).default([]);
// Only the page path is kept (no query, no ids beyond the path itself).
export const routeSchema = z
  .string()
  .max(300)
  .transform(r => r.split(/[?#]/)[0])
  .pipe(z.string().regex(/^(\/[A-Za-z0-9/_-]*)?$/))
  .default('');
// The only facts sent with a report: never page content, cookies, tokens or student data.
export const diagnosticsSchema = z
  .object({
    appVersion: z.string().max(40).optional(),
    device: z.enum(['mobile', 'tablet', 'desktop']).optional(),
    screen: z
      .string()
      .regex(/^\d{2,5}x\d{2,5}$/)
      .optional(),
    language: z.string().max(20).optional(),
  })
  .strip()
  .default({});
export function collectDiagnostics(appVersion: string) {
  if (typeof window === 'undefined') return {appVersion};
  const w = window.innerWidth;
  return {
    appVersion,
    device: w < 640 ? 'mobile' : w < 1024 ? 'tablet' : 'desktop',
    screen: `${w}x${window.innerHeight}`,
    language: navigator.language.slice(0, 20),
  } as const;
}

export const requestInput = z
  .object({
    title: text(5, 120),
    description: text(20, 4000),
    category: z.enum(Object.keys(requestCategories) as [RequestCategory, ...RequestCategory[]]),
  })
  .strict();
export const bugInput = z
  .object({
    category: z.enum(Object.keys(bugCategories) as [BugCategory, ...BugCategory[]]),
    description: text(10, 4000),
    steps: z.string().trim().max(3000).default(''),
    expected: z.string().trim().max(2000).default(''),
    actual: z.string().trim().max(2000).default(''),
    route: routeSchema,
    diagnostics: diagnosticsSchema,
    attachments: pictures,
  })
  .strict();
export const feedbackCommand = z.discriminatedUnion('action', [
  requestInput.extend({action: z.literal('request.create'), attachments: pictures}).strict(),
  requestInput.extend({action: z.literal('request.edit'), id: uuid, baseVersion: z.int().min(1)}).strict(),
  z.object({action: z.literal('request.vote'), id: uuid, on: z.boolean()}).strict(),
  bugInput.extend({action: z.literal('report.create')}).strict(),
  z.object({action: z.literal('report.reply'), id: uuid, body: text(1, 4000), attachments: pictures}).strict(),
  z.object({action: z.literal('report.reporter'), id: uuid, step: z.enum(['confirm', 'reopen'])}).strict(),
  z.object({action: z.literal('inbox.read'), ids: z.array(uuid).max(100).nullable()}).strict(),
]);
export type FeedbackCommand = z.infer<typeof feedbackCommand>;
export const listQuery = z
  .object({
    scope: z.enum(['public', 'mine']).default('public'),
    search: z.string().trim().max(80).default(''),
    category: z
      .union([z.enum(Object.keys(requestCategories) as [RequestCategory, ...RequestCategory[]]), z.literal('')])
      .default(''),
    sort: z.enum(['newest', 'votes']).default('newest'),
    page: z.coerce.number().int().min(1).max(1000).default(1),
  })
  .strict();
export type ListQuery = z.infer<typeof listQuery>;

export const adminFeedbackCommand = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('moderate'),
      id: uuid,
      baseVersion: z.int().min(1),
      step: z.enum(['approve', 'reject', 'revise', 'hide', 'roadmap', 'merge']),
      note: z.string().trim().max(1000).default(''),
      status: z
        .enum(Object.keys(implementationStatuses) as [ImplementationStatus, ...ImplementationStatus[]])
        .optional(),
      targetId: uuid.optional(),
    })
    .strict()
    .refine(c => !['reject', 'revise'].includes(c.step) || c.note.length > 0, {path: ['note']})
    .refine(c => c.step !== 'roadmap' || c.status, {path: ['status']})
    .refine(c => c.step !== 'merge' || c.targetId, {path: ['targetId']}),
  z
    .object({
      action: z.literal('ticket'),
      id: uuid,
      baseVersion: z.int().min(1),
      status: z.enum(staffBugStatuses).optional(),
      priority: z.enum(Object.keys(bugPriorities) as [BugPriority, ...BugPriority[]]).optional(),
      assignedTo: uuid.nullable().optional(),
    })
    .strict(),
  z.object({action: z.literal('reply'), id: uuid, body: text(1, 4000), internal: z.boolean().default(false)}).strict(),
]);
export type AdminFeedbackCommand = z.infer<typeof adminFeedbackCommand>;

export type Attachment = {id: string; mime: PictureType; size: number};
export type Proposal = {
  id: string;
  number: number;
  title: string;
  description: string;
  category: RequestCategory;
  moderationStatus: ModerationStatus;
  implementationStatus: ImplementationStatus;
  votes: number;
  voted: boolean;
  mine: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  mergedInto: {id: string; number: number; title: string} | null;
  note: string;
  attachments: Attachment[];
  owner?: {id: string; name: string; email: string | null};
  history?: {action: string; note: string; after: Record<string, unknown>; at: string}[];
};
export type Page<T> = {items: T[]; total: number; page: number; pageSize: number};
export type Ticket = {
  id: string;
  ticketNumber: string;
  category: BugCategory;
  description: string;
  steps: string;
  expected: string;
  actual: string;
  route: string;
  status: BugStatus;
  priority: BugPriority;
  createdAt: string;
  updatedAt: string;
  version: number;
  unread: boolean;
  diagnostics?: Record<string, string>;
  reporter?: {id: string; name: string; email: string | null};
  assignedTo?: {id: string; name: string} | null;
};
export type TicketMessage = {
  id: string;
  body: string;
  internal: boolean;
  at: string;
  mine: boolean;
  fromStaff: boolean;
  sender: string | null;
  attachments: Attachment[];
};
export type TicketEvent = {kind: string; before: string; after: string; at: string};
export type TicketDetail = Ticket & {attachments: Attachment[]; messages: TicketMessage[]; events: TicketEvent[]};
export type Notice = {id: string; kind: string; title: string; link: string; read: boolean; at: string};
export type FeedbackCounts = {
  notifications: number;
  tickets: number;
  pendingProposals: number | null;
  newReports: number | null;
};
export class FeedbackError extends Error {
  constructor(public code: string) {
    super(code);
  }
}
export const feedbackErrorStatus: Record<string, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 400,
  INVALID_TRANSITION: 409,
  VERSION_CONFLICT: 409,
  VOTING_CLOSED: 409,
  FEEDBACK_LIMIT: 429,
  RATE_LIMITED: 429,
};
export const helpTabs = ['ideas', 'new', 'mine', 'report', 'tickets', 'inbox'] as const;
export type HelpTab = (typeof helpTabs)[number];

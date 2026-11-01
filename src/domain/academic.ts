import {z} from 'zod';
import {canConfigureWorkspace, type WorkspaceRole} from './validation';

const base = {operationId: z.uuid(), workspaceId: z.uuid(), workspaceVersion: z.int().positive()};
const target = {targetId: z.uuid(), baseVersion: z.int().positive()};
const name = z.string().trim().min(2).max(100);
const year = {name, startsOn: z.iso.date(), endsOn: z.iso.date()};
const operation = <T extends z.ZodRawShape>(shape: T) => z.object({...base, ...shape}).strict();
export const academicCommandSchema = z
  .discriminatedUnion('action', [
    operation({action: z.literal('year.create'), ...year}),
    operation({action: z.literal('year.update'), ...target, ...year}),
    operation({action: z.literal('year.current'), ...target}),
    operation({action: z.literal('year.close'), ...target}),
    operation({action: z.literal('year.reopen'), ...target, reason: z.string().trim().min(5).max(500)}),
    operation({action: z.literal('year.archive'), ...target, reason: z.string().trim().min(5).max(500)}),
    operation({action: z.literal('subject.create'), name}),
    operation({action: z.literal('subject.update'), ...target, name}),
    operation({action: z.literal('subject.archive'), ...target}),
    operation({action: z.literal('subject.restore'), ...target}),
    operation({action: z.literal('class.create'), yearId: z.uuid(), name}),
    operation({action: z.literal('class.update'), ...target, name}),
    operation({action: z.literal('class.archive'), ...target}),
    operation({action: z.literal('class.restore'), ...target}),
    operation({action: z.literal('class.move'), ...target, direction: z.enum(['up', 'down'])}),
    operation({action: z.literal('class.subjects'), ...target, subjectIds: z.array(z.uuid()).max(100)}),
    operation({action: z.literal('section.create'), classId: z.uuid(), name: z.string().trim().min(1).max(100)}),
    operation({action: z.literal('section.update'), ...target, name: z.string().trim().min(1).max(100)}),
    operation({action: z.literal('section.archive'), ...target}),
    operation({action: z.literal('section.restore'), ...target}),
    operation({action: z.literal('section.move'), ...target, direction: z.enum(['up', 'down'])}),
  ])
  .superRefine((value, ctx) => {
    if ((value.action === 'year.create' || value.action === 'year.update') && value.endsOn < value.startsOn)
      ctx.addIssue({code: 'custom', path: ['endsOn'], message: 'INVALID_DATES'});
    if (value.action === 'class.subjects' && new Set(value.subjectIds).size !== value.subjectIds.length)
      ctx.addIssue({code: 'custom', path: ['subjectIds'], message: 'DUPLICATE'});
  });
export type AcademicCommand = z.infer<typeof academicCommandSchema>;
export type YearStatus = 'open' | 'closed' | 'archived';
export type AcademicYear = {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  status: YearStatus;
  isCurrent: boolean;
  version: number;
};
export type Subject = {id: string; name: string; archived: boolean; version: number};
export type AcademicClass = {
  id: string;
  yearId: string;
  name: string;
  sortOrder: number;
  archived: boolean;
  version: number;
  subjectIds: string[];
};
export type Section = {
  id: string;
  yearId: string;
  classId: string;
  name: string;
  sortOrder: number;
  archived: boolean;
  version: number;
};
export type AcademicSnapshot = {
  workspace: {
    id: string;
    name: string;
    schoolName: string;
    version: number;
    role: WorkspaceRole;
    subscriptionStatus: string;
    subscriptionEndsAt: string;
    secondRoundMaxSubjects: number;
    exemptionEnabled?: boolean;
    limits: {maxClasses: number | null; maxYears: number | null};
  };
  years: AcademicYear[];
  subjects: Subject[];
  classes: AcademicClass[];
  sections: Section[];
};
export class AcademicError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}
export function requireAcademicAction(state: AcademicSnapshot, command: AcademicCommand, now = Date.now()) {
  const fail = (code: string): never => {
    throw new AcademicError(code);
  };
  if (state.workspace.id !== command.workspaceId || !canConfigureWorkspace(state.workspace.role)) fail('FORBIDDEN');
  if (
    !['active', 'trialing'].includes(state.workspace.subscriptionStatus) ||
    Date.parse(state.workspace.subscriptionEndsAt) <= now
  )
    fail('SUBSCRIPTION_READ_ONLY');
  if (state.workspace.version !== command.workspaceVersion) fail('VERSION_CONFLICT');
  const kind = command.action.split('.')[0];
  const rows =
    kind === 'year'
      ? state.years
      : kind === 'subject'
        ? state.subjects
        : kind === 'class'
          ? state.classes
          : state.sections;
  const entity = 'targetId' in command ? rows.find(row => row.id === command.targetId) : undefined;
  if ('targetId' in command && (!entity || entity.version !== command.baseVersion))
    fail(entity ? 'VERSION_CONFLICT' : 'NOT_FOUND');
  const countClass = (yearId: string) => state.classes.filter(c => c.yearId === yearId && !c.archived).length;
  const checkClassLimit = (yearId: string) => {
    if (state.workspace.limits.maxClasses === null || countClass(yearId) >= state.workspace.limits.maxClasses)
      fail('ENTITLEMENT_LIMIT');
  };
  if (
    command.action === 'year.create' &&
    (state.workspace.limits.maxYears === null || state.years.length >= state.workspace.limits.maxYears)
  )
    fail('ENTITLEMENT_LIMIT');
  if (kind === 'year' && entity) {
    const y = entity as AcademicYear;
    if (command.action === 'year.update' && y.status !== 'open') fail('YEAR_CLOSED');
    if (command.action === 'year.close' && y.status !== 'open') fail('INVALID_TRANSITION');
    if (command.action === 'year.reopen' && y.status !== 'closed') fail('INVALID_TRANSITION');
    if (command.action === 'year.archive' && (y.status !== 'closed' || y.isCurrent)) fail('ARCHIVE_CURRENT_YEAR');
    if (command.action === 'year.current' && y.status === 'archived') fail('INVALID_TRANSITION');
  }
  if (kind === 'class' || kind === 'section') {
    const cls =
      command.action === 'class.create'
        ? null
        : command.action === 'section.create'
          ? state.classes.find(c => c.id === command.classId)
          : kind === 'section'
            ? state.classes.find(c => c.id === (entity as Section)?.classId)
            : (entity as AcademicClass);
    const yearId = command.action === 'class.create' ? command.yearId : cls?.yearId;
    const y = state.years.find(y => y.id === yearId);
    if (!y || (!cls && command.action !== 'class.create')) fail('NOT_FOUND');
    if (y?.status !== 'open') fail('YEAR_CLOSED');
    if (cls?.archived && command.action !== 'class.restore') fail('ENTITY_ARCHIVED');
    if (command.action === 'class.create' || command.action === 'class.restore') checkClassLimit(yearId!);
    if (
      command.action === 'class.subjects' &&
      command.subjectIds.some(id => !state.subjects.some(s => s.id === id && !s.archived))
    )
      fail('INVALID_SUBJECT');
    if (
      command.action === 'class.restore' &&
      cls?.subjectIds.some(id => !state.subjects.some(s => s.id === id && !s.archived))
    )
      fail('INVALID_SUBJECT');
    if (kind === 'section' && entity && (entity as Section).archived && command.action !== 'section.restore')
      fail('ENTITY_ARCHIVED');
  }
  if (kind === 'subject' && entity && (entity as Subject).archived && command.action !== 'subject.restore')
    fail('ENTITY_ARCHIVED');
  if (
    command.action === 'subject.archive' &&
    state.classes.some(
      c =>
        !c.archived &&
        c.subjectIds.includes(command.targetId) &&
        state.years.some(y => y.id === c.yearId && y.status === 'open')
    )
  )
    fail('SUBJECT_IN_USE');
  if (command.action === 'class.archive' && (entity as AcademicClass).archived) fail('ENTITY_ARCHIVED');
  if (command.action === 'class.restore' && !(entity as AcademicClass).archived) fail('INVALID_TRANSITION');
  if (command.action === 'subject.restore' && !(entity as Subject).archived) fail('INVALID_TRANSITION');
  if (command.action === 'section.restore' && !(entity as Section).archived) fail('INVALID_TRANSITION');
  if ('name' in command) {
    const scope =
      kind === 'class'
        ? command.action === 'class.create'
          ? command.yearId
          : (entity as AcademicClass).yearId
        : kind === 'section'
          ? command.action === 'section.create'
            ? command.classId
            : (entity as Section).classId
          : undefined;
    if (
      rows.some(
        r =>
          r.name === command.name &&
          r.id !== entity?.id &&
          (kind === 'class'
            ? (r as AcademicClass).yearId === scope
            : kind === 'section'
              ? (r as Section).classId === scope
              : true)
      )
    )
      fail('DUPLICATE_NAME');
  }
}

// Sections matter to the teacher only when a class has more than one; with one (or none) the word is never shown.
export function classSections(a: Pick<AcademicSnapshot, 'sections'>, yearId: string, classId: string) {
  return a.sections.filter(r => r.yearId === yearId && r.classId === classId && !r.archived);
}
export function usesSections(
  a: Pick<AcademicSnapshot, 'sections' | 'classes'>,
  yearId: string,
  classId?: string | null
) {
  const classes = classId ? [classId] : a.classes.filter(c => c.yearId === yearId && !c.archived).map(c => c.id);
  return classes.some(id => classSections(a, yearId, id).length > 1);
}

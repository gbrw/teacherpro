import {z} from 'zod';
import {studentOverall, type GradeSnapshot} from './grades';
import {catalog, vocationalClasses} from './school-stages';

// Starting a new school year with one button: the current year closes as a read-only archive, the new year gets the
// same classes, sections, subjects and grade-book structure, and students move on automatically. Passing students
// (and those without a complete result) go to the next class the teacher has; failing students stay in their class;
// the rest leave (they graduated or moved to a class the teacher does not teach).
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const rolloverCommandSchema = z
  .object({
    workspaceId: z.uuid(),
    workspaceVersion: z.int().positive(),
    operationId: z.uuid(),
    sourceYearId: z.uuid(),
    name: z.string().trim().min(2).max(100),
    startsOn: isoDate,
    endsOn: isoDate,
    confirmed: z.literal(true),
    students: z
      .array(
        z
          .object({
            enrollmentId: z.uuid(),
            decision: z.enum(['promote', 'repeat', 'leave']),
            targetClassId: z.uuid().nullable(),
          })
          .strict()
      )
      .max(20000),
  })
  .strict()
  .refine(c => c.endsOn >= c.startsOn);
export type RolloverCommand = z.infer<typeof rolloverCommandSchema>;
export type RolloverResult = {yearId: string; promoted: number; repeated: number; left: number};

const normalize = (name: string) =>
  name.normalize('NFC').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
const ordinalsList = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس'];
// The class names that follow a class in the Iraqi ladder (two after the third intermediate: scientific or literary).
export function nextGradeNames(name: string): string[] {
  const n = normalize(name);
  const vocational = /^(\S+) المهني · (.+)$/.exec(name.trim());
  if (vocational) {
    const grade = ordinalsList.indexOf(vocational[1]);
    return grade >= 0 && grade < 2 ? [vocationalClasses(vocational[2])[grade + 1].name] : [];
  }
  const c = catalog.find(x => normalize(x.name) === n);
  if (!c) {
    // Any other name that starts with an ordinal («الأول», «الثاني أ»…) moves to the same name with the next ordinal.
    const i = ordinalsList.findIndex(o => name.trim().startsWith(o));
    return i >= 0 && i < 5 ? [ordinalsList[i + 1] + name.trim().slice(ordinalsList[i].length)] : [];
  }
  const at = (stage: string, grade: number, branch: string | null = null) =>
    catalog.filter(x => x.stage === stage && x.grade === grade && (!branch || x.branch === branch)).map(x => x.name);
  if (c.stage === 'primary') return c.grade < 6 ? at('primary', c.grade + 1) : at('intermediate', 1);
  if (c.stage === 'intermediate') return c.grade < 3 ? at('intermediate', c.grade + 1) : at('preparatory', 4);
  if (c.stage === 'preparatory') return c.grade < 6 ? at('preparatory', c.grade + 1, c.branch) : [];
  if (c.stage === 'islamic') return c.grade < 6 ? at('islamic', c.grade + 1) : [];
  return [];
}

export type ClassPlan = {
  classId: string;
  name: string;
  passing: string[];
  failing: string[];
  // Where passing students go by default (a class of the closing year), or null when they leave.
  target: string | null;
  options: {id: string; name: string}[];
};
export type RolloverPlan = {
  year: {id: string; name: string; startsOn: string; endsOn: string};
  next: {name: string; startsOn: string; endsOn: string};
  classes: ClassPlan[];
};
const shiftYear = (iso: string) => `${Number(iso.slice(0, 4)) + 1}${iso.slice(4)}`;
// «2026–2027» becomes «2027–2028»; any other name gets the new dates' years.
export function nextYearName(name: string, startsOn: string, endsOn: string) {
  const bumped = name.replace(/\d{4}/g, y => String(Number(y) + 1));
  return bumped !== name ? bumped : `${shiftYear(startsOn).slice(0, 4)}–${shiftYear(endsOn).slice(0, 4)}`;
}
export function rolloverPlan(s: GradeSnapshot): RolloverPlan | null {
  const ac = s.roster.academic;
  const year = ac.years.find(y => y.isCurrent && y.status === 'open');
  if (!year) return null;
  const classes = ac.classes.filter(c => c.yearId === year.id && !c.archived).sort((a, b) => a.sortOrder - b.sortOrder);
  const options = classes.map(c => ({id: c.id, name: c.name}));
  const archived = new Set(s.roster.students.filter(st => st.archived).map(st => st.id));
  return {
    year: {id: year.id, name: year.name, startsOn: year.startsOn, endsOn: year.endsOn},
    next: {
      name: nextYearName(year.name, year.startsOn, year.endsOn),
      startsOn: shiftYear(year.startsOn),
      endsOn: shiftYear(year.endsOn),
    },
    classes: classes.map(c => {
      const enrolled = s.roster.enrollments.filter(
        e => e.yearId === year.id && e.classId === c.id && e.status === 'active' && !archived.has(e.studentId)
      );
      const failing = enrolled.filter(e => {
        const status = studentOverall(s, e).status;
        return status === 'failed' || status === 'second_round';
      });
      const names = nextGradeNames(c.name).map(normalize);
      return {
        classId: c.id,
        name: c.name,
        failing: failing.map(e => e.id),
        passing: enrolled.filter(e => !failing.includes(e)).map(e => e.id),
        target: classes.find(x => names.includes(normalize(x.name)))?.id ?? null,
        options,
      };
    }),
  };
}
export function rolloverStudents(plan: RolloverPlan, targets: Record<string, string | null>) {
  return plan.classes.flatMap(c => {
    const target = c.classId in targets ? targets[c.classId] : c.target;
    return [
      ...c.passing.map(enrollmentId => ({
        enrollmentId,
        decision: target ? ('promote' as const) : ('leave' as const),
        targetClassId: target,
      })),
      ...c.failing.map(enrollmentId => ({enrollmentId, decision: 'repeat' as const, targetClassId: null})),
    ];
  });
}

// The same rollover applied to local demo data (no server).
export function applyDemoRollover(
  s: GradeSnapshot,
  cmd: RolloverCommand
): {state: GradeSnapshot; result: RolloverResult} {
  const next = structuredClone(s);
  const ac = next.roster.academic;
  const source = ac.years.find(y => y.id === cmd.sourceYearId);
  if (!source || !source.isCurrent || source.status !== 'open') throw new Error('INVALID_TRANSITION');
  if (ac.years.some(y => y.name === cmd.name)) throw new Error('DUPLICATE_NAME');
  const yearId = crypto.randomUUID();
  source.isCurrent = false;
  source.status = 'closed';
  ac.years.unshift({
    id: yearId,
    name: cmd.name,
    startsOn: cmd.startsOn,
    endsOn: cmd.endsOn,
    status: 'open',
    isCurrent: true,
    version: 1,
  });
  const classMap = new Map<string, string>(),
    sectionMap = new Map<string, string>();
  for (const c of ac.classes.filter(x => x.yearId === source.id && !x.archived)) {
    const id = crypto.randomUUID();
    classMap.set(c.id, id);
    ac.classes.push({...c, id, yearId, version: 1});
    for (const sec of ac.sections.filter(x => x.classId === c.id && !x.archived)) {
      const sid = crypto.randomUUID();
      sectionMap.set(sec.id, sid);
      ac.sections.push({...sec, id: sid, yearId, classId: id, version: 1});
    }
    for (const b of next.books.filter(x => x.yearId === source.id && x.classId === c.id)) {
      const bid = crypto.randomUUID(),
        columnMap = new Map<string, string>();
      for (const col of next.columns.filter(x => x.bookId === b.id && x.kind !== 'second_round')) {
        const cid = crypto.randomUUID();
        columnMap.set(col.id, cid);
        next.columns.push({...col, id: cid, bookId: bid, version: 1});
      }
      next.books.push({
        ...b,
        id: bid,
        yearId,
        classId: id,
        version: 1,
        policy: {
          ...b.policy,
          annualIds: b.policy.annualIds.map(x => columnMap.get(x) ?? x),
          examId: columnMap.get(b.policy.examId) ?? b.policy.examId,
        },
      });
    }
  }
  let promoted = 0,
    repeated = 0,
    left = 0;
  for (const st of cmd.students) {
    const e = next.roster.enrollments.find(x => x.id === st.enrollmentId);
    if (!e) throw new Error('INVALID_INPUT');
    if (st.decision === 'leave') {
      left++;
      continue;
    }
    const classId = classMap.get(st.decision === 'repeat' ? e.classId : st.targetClassId!);
    if (!classId) throw new Error('INVALID_INPUT');
    const sectionName = ac.sections.find(x => x.id === e.sectionId)?.name;
    const sections = ac.sections.filter(x => x.classId === classId).sort((a, b) => a.sortOrder - b.sortOrder);
    const sectionId =
      (st.decision === 'repeat' ? sectionMap.get(e.sectionId) : sections.find(x => x.name === sectionName)?.id) ??
      sections[0]?.id;
    if (!sectionId) throw new Error('INVALID_INPUT');
    next.roster.enrollments.push({
      id: crypto.randomUUID(),
      studentId: e.studentId,
      yearId,
      classId,
      sectionId,
      status: 'active',
      version: 1,
    });
    if (st.decision === 'repeat') repeated++;
    else promoted++;
  }
  ac.workspace.version++;
  return {state: next, result: {yearId, promoted, repeated, left}};
}

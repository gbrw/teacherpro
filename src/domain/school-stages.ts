// Iraqi school structure, in three kinds of education:
// - Academic: primary (1–6), intermediate (1–3) and preparatory (4–6, scientific or literary branch).
//   A secondary school (ثانوية) holds the intermediate and preparatory stages together.
// - Vocational: three grades (1–3), each in a department (computer assembly and maintenance, electricity…).
// - Islamic: six grades (1–6).
// Default subject lists follow the usual Iraqi curriculum; teachers edit them freely (they vary by year and school).

export const stages = ['primary', 'intermediate', 'preparatory', 'vocational', 'islamic'] as const;
export type Stage = (typeof stages)[number];
export const stageNames: Record<Stage, string> = {
  primary: 'المرحلة الابتدائية',
  intermediate: 'المرحلة المتوسطة',
  preparatory: 'المرحلة الإعدادية',
  vocational: 'التعليم المهني',
  islamic: 'التعليم الإسلامي',
};

export const educationTypes = ['academic', 'vocational', 'islamic'] as const;
export type EducationType = (typeof educationTypes)[number];
export const educationTypeNames: Record<EducationType, string> = {
  academic: 'أكاديمي',
  vocational: 'مهني',
  islamic: 'إسلامي',
};

export const schoolTypes = ['primary', 'intermediate', 'preparatory', 'secondary', 'vocational', 'islamic'] as const;
export type SchoolType = (typeof schoolTypes)[number];
export const academicSchoolTypes: SchoolType[] = ['primary', 'intermediate', 'preparatory', 'secondary'];
export const schoolTypeNames: Record<SchoolType, string> = {
  primary: 'ابتدائية',
  intermediate: 'متوسطة',
  preparatory: 'إعدادية',
  secondary: 'ثانوية (متوسطة وإعدادية)',
  vocational: 'مهنية',
  islamic: 'إسلامية',
};
export const schoolTypeStages: Record<SchoolType, Stage[]> = {
  primary: ['primary'],
  intermediate: ['intermediate'],
  preparatory: ['preparatory'],
  secondary: ['intermediate', 'preparatory'],
  vocational: ['vocational'],
  islamic: ['islamic'],
};
export const educationOf = (type: SchoolType): EducationType =>
  type === 'vocational' ? 'vocational' : type === 'islamic' ? 'islamic' : 'academic';

export const branches = ['scientific', 'literary'] as const;
export type Branch = (typeof branches)[number];
export const branchNames: Record<Branch, string> = {scientific: 'العلمي', literary: 'الأدبي'};

export const vocationalFields = ['computing', 'industrial', 'commercial', 'arts', 'agricultural', 'sports'] as const;
export type VocationalField = (typeof vocationalFields)[number];
export const vocationalFieldNames: Record<VocationalField, string> = {
  computing: 'فرع الحاسوب وتقنية المعلومات',
  industrial: 'الفرع الصناعي',
  commercial: 'الفرع التجاري',
  arts: 'فرع الفنون التطبيقية',
  agricultural: 'الفرع الزراعي',
  sports: 'فرع العلوم الرياضية',
};
export const vocationalDepartments: {name: string; field: VocationalField}[] = [
  {name: 'الأمن السيبراني', field: 'computing'},
  {name: 'تجميع وصيانة الحاسوب', field: 'computing'},
  {name: 'شبكات الحاسوب', field: 'computing'},
  {name: 'الأجهزة الطبية', field: 'industrial'},
  {name: 'الإلكترونيك والسيطرة', field: 'industrial'},
  {name: 'الكهرباء', field: 'industrial'},
  {name: 'تكييف الهواء والتثليج', field: 'industrial'},
  {name: 'الميكانيك', field: 'industrial'},
  {name: 'الاتصالات', field: 'industrial'},
  {name: 'تكنولوجيا الإعلام', field: 'industrial'},
  {name: 'تكرير النفط ومعالجة الغاز والصناعات البتروكيماوية', field: 'industrial'},
  {name: 'المحاسبة', field: 'commercial'},
  {name: 'الإدارة', field: 'commercial'},
  {name: 'العلوم المالية والمصرفية', field: 'commercial'},
  {name: 'فن التربية الأسرية', field: 'arts'},
  {name: 'فن الديكور', field: 'arts'},
  {name: 'الزراعة', field: 'agricultural'},
  {name: 'العلوم الرياضية', field: 'sports'},
];

const ordinals = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس'];

const primaryLower = [
  'التربية الإسلامية',
  'اللغة العربية',
  'الرياضيات',
  'العلوم',
  'اللغة الإنكليزية',
  'التربية الفنية',
  'التربية الرياضية',
];
const primaryUpper = [...primaryLower.slice(0, 5), 'الاجتماعيات', ...primaryLower.slice(5)];
const intermediate = [
  'التربية الإسلامية',
  'اللغة العربية',
  'اللغة الإنكليزية',
  'الرياضيات',
  'الفيزياء',
  'الكيمياء',
  'الأحياء',
  'الاجتماعيات',
  'الحاسوب',
  'التربية الفنية',
  'التربية الرياضية',
];
const core = ['التربية الإسلامية', 'اللغة العربية', 'اللغة الإنكليزية'];
const branchSubjects: Record<Branch, string[]> = {
  scientific: [...core, 'الرياضيات', 'الفيزياء', 'الكيمياء', 'الأحياء', 'الحاسوب'],
  literary: [...core, 'الرياضيات', 'التاريخ', 'الجغرافية', 'الاقتصاد', 'علم الاجتماع', 'الفلسفة وعلم النفس'],
};
// The basic subjects shared by every class; a vocational class offers only these, and the teacher types the
// department's specialty subjects.
export const coreSubjects = ['التربية الإسلامية', 'اللغة العربية', 'اللغة الإنكليزية', 'الرياضيات'];
const islamicLower = [
  'القرآن الكريم',
  'التجويد',
  'الحديث الشريف',
  'الفقه',
  'العقيدة',
  'اللغة العربية',
  'اللغة الإنكليزية',
  'الرياضيات',
  'العلوم',
  'الاجتماعيات',
];
const islamicUpper = [
  'القرآن الكريم',
  'التفسير',
  'الحديث الشريف',
  'الفقه',
  'أصول الفقه',
  'العقيدة',
  'اللغة العربية',
  'اللغة الإنكليزية',
  'الرياضيات',
  'التاريخ',
];

export type CatalogClass = {
  name: string;
  stage: Stage;
  grade: number;
  branch: Branch | null;
  department: string | null;
  subjects: string[];
  order: number;
};

// Classes that do not depend on the teacher's choices (vocational classes come from the chosen departments).
export const catalog: CatalogClass[] = [
  ...ordinals.map((o, i) => ({
    name: `${o} الابتدائي`,
    stage: 'primary' as const,
    grade: i + 1,
    branch: null,
    department: null,
    subjects: i < 3 ? primaryLower : primaryUpper,
    order: 100 + i * 10,
  })),
  ...ordinals.slice(0, 3).map((o, i) => ({
    name: `${o} المتوسط`,
    stage: 'intermediate' as const,
    grade: i + 1,
    branch: null,
    department: null,
    subjects: intermediate,
    order: 200 + i * 10,
  })),
  ...ordinals.slice(3).flatMap((o, i) =>
    branches.map((b, j) => ({
      name: `${o} ${branchNames[b]}`,
      stage: 'preparatory' as const,
      grade: i + 4,
      branch: b,
      department: null,
      subjects: branchSubjects[b],
      order: 300 + i * 10 + j,
    }))
  ),
  ...ordinals.map((o, i) => ({
    name: `${o} الإسلامي`,
    stage: 'islamic' as const,
    grade: i + 1,
    branch: null,
    department: null,
    subjects: i < 3 ? islamicLower : islamicUpper,
    order: 500 + i * 10,
  })),
];

// The three grades of one vocational department, e.g. «الأول المهني · الكهرباء».
export function vocationalClasses(department: string, index = 0): CatalogClass[] {
  return ordinals.slice(0, 3).map((o, i) => ({
    name: `${o} المهني · ${department}`,
    stage: 'vocational' as const,
    grade: i + 1,
    branch: null,
    department,
    subjects: coreSubjects,
    order: 400 + index + i * 0.01,
  }));
}

export function catalogFor(type: SchoolType, chosen: Branch[], departments: string[] = []) {
  if (type === 'vocational') return departments.flatMap((d, i) => vocationalClasses(d, i));
  const allowed = schoolTypeStages[type];
  return catalog.filter(c => allowed.includes(c.stage) && (!c.branch || chosen.includes(c.branch)));
}

// Every catalogue class name, including the standard vocational departments (used for suggestions).
export const standardClassNames = [
  ...catalog.map(c => c.name),
  ...vocationalDepartments.flatMap(d => vocationalClasses(d.name).map(c => c.name)),
];

// Recognizes classes created from the catalogue and the usual ways teachers write them
// (e.g. «الرابع الاعدادي العلمي», «اول متوسط», «الثاني مهني كهرباء»). Anything else is «other».
const normalize = (name: string) =>
  name.normalize('NFC').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
export function stageOf(name: string): Stage | null {
  const n = normalize(name);
  if (/مهني/.test(n)) return 'vocational';
  if (/اسلامي/.test(n)) return 'islamic';
  if (/ابتدا/.test(n)) return 'primary';
  if (/متوسط/.test(n)) return 'intermediate';
  if (/اعداد|علمي|ادبي/.test(n)) return 'preparatory';
  return null;
}
export const stageLabel = (stage: Stage | null) => (stage ? stageNames[stage] : 'صفوف أخرى');

// Groups items by stage in ladder order (primary, intermediate, preparatory, vocational, Islamic, then others),
// keeping each group's order.
export function groupByStage<T>(items: T[], nameOf: (item: T) => string) {
  const keys: (Stage | null)[] = [...stages, null];
  return keys
    .map(stage => ({stage, label: stageLabel(stage), items: items.filter(i => stageOf(nameOf(i)) === stage)}))
    .filter(g => g.items.length);
}

// Classes to offer when a school adds a class later: only its own stages, branches and vocational departments
// (worked out from the classes it already has), or everything when it has none yet or asks for all.
export function suggestedClasses(existing: string[], all = false): CatalogClass[] {
  const taken = new Set(existing);
  const stagesPresent = new Set(existing.map(stageOf).filter((s): s is Stage => s !== null));
  const departments = [...new Set(existing.map(n => /المهني · (.+)$/.exec(n)?.[1]).filter((d): d is string => !!d))];
  const branchesPresent = new Set(
    existing.flatMap(n => {
      const b = normalize(n);
      return [...(/علمي/.test(b) ? ['scientific'] : []), ...(/ادبي/.test(b) ? ['literary'] : [])];
    })
  );
  const everything = [...catalog, ...vocationalDepartments.flatMap((d, i) => vocationalClasses(d.name, i))];
  const offered =
    all || !stagesPresent.size
      ? everything
      : everything.filter(c => {
          if (!stagesPresent.has(c.stage)) return false;
          if (c.stage === 'vocational') return !departments.length || departments.includes(c.department!);
          if (c.stage === 'preparatory') return !branchesPresent.size || branchesPresent.has(c.branch!);
          return true;
        });
  // Typed vocational departments outside the standard list still get their missing grades.
  const extra = all
    ? []
    : departments
        .filter(d => !vocationalDepartments.some(v => v.name === d))
        .flatMap((d, i) => vocationalClasses(d, 100 + i));
  return [...offered, ...extra].filter(c => !taken.has(c.name));
}

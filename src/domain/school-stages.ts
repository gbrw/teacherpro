// The Iraqi school ladder: primary (1–6), intermediate (1–3) and preparatory (4–6, split into branches).
// A secondary school (ثانوية) holds the intermediate and preparatory stages together.
// Default subject lists follow the usual Iraqi curriculum; teachers edit them freely (they vary by year and school).

export const stages = ['primary', 'intermediate', 'preparatory'] as const;
export type Stage = (typeof stages)[number];
export const stageNames: Record<Stage, string> = {
  primary: 'المرحلة الابتدائية',
  intermediate: 'المرحلة المتوسطة',
  preparatory: 'المرحلة الإعدادية',
};

export const schoolTypes = ['primary', 'intermediate', 'preparatory', 'secondary'] as const;
export type SchoolType = (typeof schoolTypes)[number];
export const schoolTypeNames: Record<SchoolType, string> = {
  primary: 'ابتدائية',
  intermediate: 'متوسطة',
  preparatory: 'إعدادية',
  secondary: 'ثانوية (متوسطة وإعدادية)',
};
export const schoolTypeStages: Record<SchoolType, Stage[]> = {
  primary: ['primary'],
  intermediate: ['intermediate'],
  preparatory: ['preparatory'],
  secondary: ['intermediate', 'preparatory'],
};

export const branches = ['scientific', 'literary', 'vocational', 'islamic'] as const;
export type Branch = (typeof branches)[number];
export const branchNames: Record<Branch, string> = {
  scientific: 'العلمي',
  literary: 'الأدبي',
  vocational: 'المهني',
  islamic: 'الإسلامي',
};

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
  vocational: [...core, 'الرياضيات', 'الفيزياء', 'الكيمياء', 'الرسم الصناعي', 'العلوم المهنية', 'التدريب العملي'],
  islamic: [
    'القرآن الكريم',
    'التفسير',
    'الحديث الشريف',
    'الفقه',
    'العقيدة',
    'اللغة العربية',
    'اللغة الإنكليزية',
    'الرياضيات',
    'التاريخ',
  ],
};

export type CatalogClass = {
  name: string;
  stage: Stage;
  grade: number; // 1–6 inside the school ladder (intermediate 1–3, preparatory 4–6)
  branch: Branch | null;
  subjects: string[];
  order: number;
};

export const catalog: CatalogClass[] = [
  ...ordinals.map((o, i) => ({
    name: `${o} الابتدائي`,
    stage: 'primary' as const,
    grade: i + 1,
    branch: null,
    subjects: i < 3 ? primaryLower : primaryUpper,
    order: 100 + i * 10,
  })),
  ...ordinals.slice(0, 3).map((o, i) => ({
    name: `${o} المتوسط`,
    stage: 'intermediate' as const,
    grade: i + 1,
    branch: null,
    subjects: intermediate,
    order: 200 + i * 10,
  })),
  ...ordinals.slice(3).flatMap((o, i) =>
    branches.map((b, j) => ({
      name: `${o} ${branchNames[b]}`,
      stage: 'preparatory' as const,
      grade: i + 4,
      branch: b,
      subjects: branchSubjects[b],
      order: 300 + i * 10 + j,
    }))
  ),
];

export function catalogFor(type: SchoolType, chosen: Branch[]) {
  const allowed = schoolTypeStages[type];
  return catalog.filter(c => allowed.includes(c.stage) && (!c.branch || chosen.includes(c.branch)));
}

// Recognizes classes created from the catalogue and the usual ways teachers write them
// (e.g. «الرابع الاعدادي العلمي», «اول متوسط», «الصف الثالث الابتدائي»). Anything else is «other».
const normalize = (name: string) =>
  name.normalize('NFC').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
export function stageOf(name: string): Stage | null {
  const n = normalize(name);
  if (/ابتدا/.test(n)) return 'primary';
  if (/متوسط/.test(n)) return 'intermediate';
  if (/اعداد|علمي|ادبي|مهني|اسلامي/.test(n)) return 'preparatory';
  return null;
}
export const stageLabel = (stage: Stage | null) => (stage ? stageNames[stage] : 'صفوف أخرى');

// Groups items by stage in ladder order (primary, intermediate, preparatory, then others), keeping each group's order.
export function groupByStage<T>(items: T[], nameOf: (item: T) => string) {
  const keys: (Stage | null)[] = [...stages, null];
  return keys
    .map(stage => ({stage, label: stageLabel(stage), items: items.filter(i => stageOf(nameOf(i)) === stage)}))
    .filter(g => g.items.length);
}

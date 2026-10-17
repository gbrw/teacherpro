import {z} from 'zod';

// An exam paper: a header like the official sheet, questions with branches (أ، ب، ج) and points (1، 2، 3), and
// page styling. Every node may be free text or a ready type (choice, true/false, fill-in, matching) and may leave
// blank lines for the answer. The whole document is stored as one JSON value per exam.
export const questionKinds = ['text', 'mcq', 'truefalse', 'blank', 'match'] as const;
export type QuestionKind = (typeof questionKinds)[number];
export const kindNames: Record<QuestionKind, string> = {
  text: 'نص حر',
  mcq: 'اختيار من متعدد',
  truefalse: 'صح أو خطأ',
  blank: 'املأ الفراغ',
  match: 'مزاوجة',
};

const id = z.string().regex(/^[a-z0-9]{4,24}$/);
const node = {
  id,
  // Plain text, or formatted text cleaned by lib/rich-text (bold, italic, underline, colour, size).
  text: z.string().max(12000),
  marks: z.number().min(0).max(1000).nullable(),
  kind: z.enum(questionKinds),
  lines: z.int().min(0).max(30),
  options: z.array(z.string().max(300)).max(8),
  pairs: z.array(z.object({a: z.string().max(300), b: z.string().max(300)}).strict()).max(12),
  // An attached picture (resized in the browser) and its width as a share of the line.
  image: z
    .string()
    .max(400000)
    .regex(/^(data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+)?$/)
    .default(''),
  imageWidth: z.int().min(15).max(100).default(60),
};
const pointSchema = z.object({...node}).strict();
const branchSchema = z.object({...node, children: z.array(pointSchema).max(20)}).strict();
const questionSchema = z.object({...node, children: z.array(branchSchema).max(20)}).strict();
export type ExamPoint = z.infer<typeof pointSchema>;
export type ExamBranch = z.infer<typeof branchSchema>;
export type ExamQuestion = z.infer<typeof questionSchema>;
export type ExamNode = ExamPoint | ExamBranch | ExamQuestion;

export const examFonts = ['plex', 'naskh', 'tahoma'] as const;
export const fontFamilies: Record<(typeof examFonts)[number], string> = {
  plex: "'IBM Plex Sans Arabic', Tahoma, sans-serif",
  naskh: "'Traditional Arabic', 'Times New Roman', serif",
  tahoma: 'Tahoma, Arial, sans-serif',
};
export const fontNames: Record<(typeof examFonts)[number], string> = {
  plex: 'IBM Plex (افتراضي)',
  naskh: 'نسخ تقليدي',
  tahoma: 'Tahoma',
};
export const questionSuffixes = [':', ':-', '/', '-', ')', '.', ''] as const;
export const itemSuffixes = ['-', ')', '/', '.', ':', ''] as const;
export const examStyleSchema = z
  .object({
    font: z.enum(examFonts),
    fontSize: z.int().min(9).max(22),
    lineHeight: z.number().min(1).max(2.6),
    margins: z.enum(['narrow', 'normal', 'wide']),
    frame: z.enum(['none', 'simple', 'double']),
    frameColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    questionFrames: z.boolean(),
    questionNumbering: z.enum(['words', 'short']),
    branchNumbering: z.enum(['abjad', 'latin', 'numbers']),
    pointNumbering: z.enum(['numbers', 'arabic', 'abjad']),
    language: z.enum(['ar', 'en']),
    showMarks: z.boolean(),
    showTotal: z.boolean(),
    // What follows a number: «س١/», «السؤال الأول:-», «أ-», «1)»…
    questionSuffix: z.enum(questionSuffixes).default(':'),
    branchSuffix: z.enum(itemSuffixes).default('-'),
    pointSuffix: z.enum(itemSuffixes).default('-'),
    // Digits on the paper: the platform setting, Hindi (١٢٣) or Latin (123).
    digits: z.enum(['auto', 'arab', 'latn']).default('auto'),
  })
  .strict();
export type ExamStyle = z.infer<typeof examStyleSchema>;
export const examHeaderSchema = z
  .object({
    right: z.string().max(400),
    center: z.string().max(400),
    left: z.string().max(400),
    note: z.string().max(3000),
    noteAlign: z.enum(['right', 'center', 'left']).default('right'),
    closing: z.string().max(300),
    logo: z
      .string()
      .max(60000)
      .regex(/^(data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+)?$/),
    logoPosition: z.enum(['right', 'center', 'left']),
  })
  .strict();
export type ExamHeader = z.infer<typeof examHeaderSchema>;
export const examDocumentSchema = z
  .object({header: examHeaderSchema, style: examStyleSchema, questions: z.array(questionSchema).max(40)})
  .strict();
export type ExamDocument = z.infer<typeof examDocumentSchema>;
export const examTitleSchema = z.string().trim().min(1).max(150);
export type ExamRecord = {id: string; title: string; document: ExamDocument; version: number; updatedAt: string};
export type ExamSummary = Omit<ExamRecord, 'document'>;

export const examCommandSchema = z.discriminatedUnion('action', [
  z
    .object({action: z.literal('create'), workspaceId: z.uuid(), title: examTitleSchema, document: examDocumentSchema})
    .strict(),
  z
    .object({
      action: z.literal('update'),
      workspaceId: z.uuid(),
      examId: z.uuid(),
      version: z.int().positive(),
      title: examTitleSchema,
      document: examDocumentSchema,
    })
    .strict(),
  z
    .object({action: z.literal('delete'), workspaceId: z.uuid(), examId: z.uuid(), version: z.int().positive()})
    .strict(),
]);
export type ExamCommand = z.infer<typeof examCommandSchema>;

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const emptyNode = (kind: QuestionKind = 'text') => ({
  id: newId(),
  text: '',
  marks: null,
  kind,
  lines: 0,
  options: kind === 'mcq' ? ['', '', '', ''] : [],
  pairs:
    kind === 'match'
      ? [
          {a: '', b: ''},
          {a: '', b: ''},
          {a: '', b: ''},
        ]
      : [],
  image: '',
  imageWidth: 60,
});
export const emptyQuestion = (kind: QuestionKind = 'text'): ExamQuestion => ({...emptyNode(kind), children: []});
export const emptyBranch = (kind: QuestionKind = 'text'): ExamBranch => ({...emptyNode(kind), children: []});
export const emptyPoint = (kind: QuestionKind = 'text'): ExamPoint => emptyNode(kind);

export const defaultExamStyle: ExamStyle = {
  font: 'plex',
  fontSize: 13,
  lineHeight: 1.6,
  margins: 'normal',
  frame: 'simple',
  frameColor: '#1e3a8a',
  questionFrames: false,
  questionNumbering: 'words',
  branchNumbering: 'abjad',
  pointNumbering: 'numbers',
  language: 'ar',
  showMarks: true,
  showTotal: true,
  questionSuffix: ':',
  branchSuffix: '-',
  pointSuffix: '-',
  digits: 'auto',
};
// The paper's digits: its own choice, or the platform setting (English papers default to Latin digits).
export const paperDigits = (style: ExamStyle, platform: 'arab' | 'latn'): 'arab' | 'latn' =>
  style.digits !== 'auto' ? style.digits : style.language === 'en' ? 'latn' : platform;
// A new paper, its header filled from the workspace (school, class, subject and year).
export function newExam(info: {school: string; className: string; subject: string; year: string}): ExamDocument {
  return {
    header: {
      right: `المدرسة: ${info.school}\nالمادة: ${info.subject}\nالصف: ${info.className}`,
      center: `امتحان نهاية الفصل الدراسي الأول\nللسنة الدراسية ${info.year}`,
      left: 'الوقت: ساعتان\nالتاريخ:     /     /',
      note: 'ملاحظة: أجب عن جميع الأسئلة',
      noteAlign: 'right',
      closing: 'مع أطيب التمنيات بالتوفيق والنجاح',
      logo: '',
      logoPosition: 'left',
    },
    style: defaultExamStyle,
    questions: [emptyQuestion()],
  };
}

const arabicOrdinals = [
  'الأول',
  'الثاني',
  'الثالث',
  'الرابع',
  'الخامس',
  'السادس',
  'السابع',
  'الثامن',
  'التاسع',
  'العاشر',
  'الحادي عشر',
  'الثاني عشر',
  'الثالث عشر',
  'الرابع عشر',
  'الخامس عشر',
  'السادس عشر',
  'السابع عشر',
  'الثامن عشر',
  'التاسع عشر',
  'العشرون',
];
const abjad = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح', 'ط', 'ي', 'ك', 'ل', 'م', 'ن', 'س', 'ع', 'ف', 'ص', 'ق', 'ر'];
const latin = 'abcdefghijklmnopqrst'.split('');
const numberIn = (n: number, style: ExamStyle) =>
  (style.digits === 'latn' || (style.digits === 'auto' && style.language === 'en')
    ? n
    : n.toLocaleString('ar-IQ')
  ).toString();
const pick = (list: string[], i: number) => list[i] ?? String(i + 1);

export function questionLabel(i: number, style: ExamStyle) {
  if (style.language === 'en') return style.questionNumbering === 'words' ? `Question ${i + 1}` : `Q${i + 1}`;
  return style.questionNumbering === 'words' ? `السؤال ${pick(arabicOrdinals, i)}` : `س${numberIn(i + 1, style)}`;
}
export function branchLabel(i: number, style: ExamStyle) {
  if (style.branchNumbering === 'numbers') return numberIn(i + 1, style);
  return style.branchNumbering === 'latin' || style.language === 'en' ? pick(latin, i) : pick(abjad, i);
}
export function pointLabel(i: number, style: ExamStyle) {
  if (style.pointNumbering === 'abjad') return style.language === 'en' ? pick(latin, i) : pick(abjad, i);
  return numberIn(i + 1, style);
}
export const optionLabel = (i: number, style: ExamStyle) => (style.language === 'en' ? pick(latin, i) : pick(abjad, i));

// Marks of a node: its own when set, otherwise the sum of its parts.
export function nodeMarks(n: ExamNode): number | null {
  if (n.marks !== null) return n.marks;
  const parts = 'children' in n ? (n.children as ExamNode[]).map(nodeMarks).filter((m): m is number => m !== null) : [];
  return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
}
export const totalMarks = (doc: ExamDocument) => doc.questions.map(nodeMarks).reduce<number>((a, m) => a + (m ?? 0), 0);
// Arabic counting: درجة واحدة، درجتان، 3–10 درجات، 11 فأكثر درجة.
const marksWord = (m: number) =>
  m === 1 ? 'درجة' : m === 2 ? 'درجتان' : Number.isInteger(m) && m >= 3 && m <= 10 ? 'درجات' : 'درجة';
export const marksText = (m: number, style: ExamStyle) =>
  style.language === 'en'
    ? `(${m} ${m === 1 ? 'mark' : 'marks'})`
    : m === 2
      ? '(درجتان)'
      : `(${numberIn(m, style)} ${marksWord(m)})`;

// Turns «...» or «___» in fill-in text into a long blank line.
export const blankParts = (text: string) => text.split(/(?:\.{3,}|…+|_{3,})/);
export const blankMarks = /(?:\.{3,}|…+|_{3,})/g;

export const examNumber = numberIn;

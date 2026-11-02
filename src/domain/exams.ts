import {z} from 'zod';

// An exam paper: a header like the official sheet, questions with branches (أ، ب، ج) and points (1، 2، 3), and
// page styling. Every node may be free text or a ready type (choice, true/false, fill-in, matching) and may leave
// blank lines for the answer. The whole document is stored as one JSON value per exam.
export const questionKinds = ['text', 'mcq', 'truefalse', 'blank', 'match', 'choice'] as const;
export type QuestionKind = (typeof questionKinds)[number];
export const kindNames: Record<QuestionKind, string> = {
  text: 'نص حر',
  mcq: 'اختيار من متعدد',
  truefalse: 'صح أو خطأ',
  blank: 'املأ الفراغ',
  match: 'مزاوجة',
  choice: 'اختر من بين الأقواس',
};

// Each subject sees only the tools it needs: equations for mathematics and the sciences, chemical formulas for
// chemistry, Quran and hadith for Islamic education, poetry and framed passages for Arabic… The kind is read from the
// subject written in the header, and the teacher may set it by hand.
export const subjectKinds = [
  'general',
  'math',
  'physics',
  'chemistry',
  'biology',
  'arabic',
  'islamic',
  'english',
  'social',
  // Vocational education: computer and IT, commerce and accounting, and the industrial and agricultural branches.
  'computer',
  'commercial',
  'vocational',
] as const;
export type SubjectKind = (typeof subjectKinds)[number];
export const subjectNames: Record<SubjectKind, string> = {
  general: 'عامة',
  math: 'الرياضيات',
  physics: 'الفيزياء',
  chemistry: 'الكيمياء',
  biology: 'الأحياء والعلوم',
  arabic: 'اللغة العربية',
  islamic: 'التربية الإسلامية',
  english: 'اللغة الإنكليزية',
  social: 'الاجتماعيات',
  computer: 'الحاسوب والبرمجة',
  commercial: 'التجاري والمحاسبة',
  vocational: 'المهني (الصناعي والزراعي)',
};
export const examTools = [
  'equation',
  'chemistry',
  'table',
  'figure',
  'quran',
  'hadith',
  'poem',
  'box',
  'space',
  'grid',
  // A code block (kept exactly, left to right, in a fixed-width font).
  'code',
] as const;
export type ExamTool = (typeof examTools)[number];
export const figureTypes = [
  'angle',
  'rightTriangle',
  'circle',
  'numberLine',
  'coordinates',
  'incline',
  'pointsLine',
  'vectors',
  'benzene',
] as const;
export type FigureType = (typeof figureTypes)[number];
export const subjectTools: Record<SubjectKind, ExamTool[]> = {
  general: ['table', 'box', 'space'],
  math: ['equation', 'table', 'figure', 'space', 'grid'],
  physics: ['equation', 'table', 'figure', 'space', 'grid'],
  chemistry: ['equation', 'chemistry', 'table', 'figure', 'space'],
  biology: ['chemistry', 'table', 'box', 'space'],
  arabic: ['poem', 'box', 'space'],
  islamic: ['quran', 'hadith', 'box', 'space'],
  english: ['box', 'table', 'space'],
  social: ['table', 'box', 'space'],
  computer: ['code', 'table', 'box', 'space'],
  commercial: ['table', 'box', 'space', 'grid'],
  vocational: ['table', 'figure', 'box', 'space', 'grid'],
};
export const subjectFigures: Record<SubjectKind, FigureType[]> = {
  general: [],
  math: ['angle', 'rightTriangle', 'circle', 'numberLine', 'coordinates'],
  physics: ['incline', 'pointsLine', 'vectors', 'coordinates', 'numberLine'],
  chemistry: ['benzene'],
  biology: [],
  arabic: [],
  islamic: [],
  english: [],
  social: [],
  computer: [],
  commercial: [],
  vocational: ['pointsLine', 'coordinates'],
};
// Ready section headings offered under «عنوان قسم» for each subject.
export const subjectSections: Record<SubjectKind, string[]> = {
  general: [],
  math: [],
  physics: [],
  chemistry: [],
  biology: [],
  arabic: ['القواعد', 'الأدب', 'النصوص', 'المطالعة', 'الإملاء', 'التعبير'],
  islamic: ['التلاوة والأحكام', 'التفسير', 'الحديث الشريف', 'العقيدة', 'الفقه', 'السيرة', 'التهذيب', 'الحفظ'],
  english: ['Reading Comprehension', 'Grammar', 'Vocabulary', 'Writing'],
  social: [],
  computer: ['النظري', 'العملي', 'البرمجة'],
  commercial: ['النظري', 'التمارين'],
  vocational: ['النظري', 'العملي'],
};
// Ready tables for a subject, offered next to the empty table (their first row is the heading).
export type TablePreset = {name: string; rows: string[][]};
const blank = (n: number) => Array.from({length: n}, () => '');
export const subjectTables: Record<SubjectKind, TablePreset[]> = {
  general: [],
  math: [
    {
      name: 'جدول قيم',
      rows: [
        ['س', ...blank(4)],
        ['ص', ...blank(4)],
      ],
    },
  ],
  physics: [{name: 'جدول قياسات', rows: [['الكمية', 'الرمز', 'القيمة', 'الوحدة'], blank(4), blank(4), blank(4)]}],
  chemistry: [{name: 'جدول نتائج تجربة', rows: [['المادة', 'الملاحظة', 'الاستنتاج'], blank(3), blank(3)]}],
  biology: [
    {
      name: 'مربع بانيت',
      rows: [
        ['', 'A', 'a'],
        ['A', '', ''],
        ['a', '', ''],
      ],
    },
    {name: 'جدول تصنيف', rows: [['الكائن', 'المملكة', 'الصفة المميزة'], blank(3), blank(3)]},
  ],
  arabic: [{name: 'جدول إعراب', rows: [['الكلمة', 'إعرابها'], blank(2), blank(2), blank(2)]}],
  islamic: [{name: 'جدول الأحكام', rows: [['الكلمة', 'الحكم التجويدي', 'السبب'], blank(3), blank(3)]}],
  english: [{name: 'Vocabulary table', rows: [['Word', 'Meaning', 'Sentence'], blank(3), blank(3)]}],
  social: [
    {name: 'خط زمني', rows: [['السنة', 'الحدث'], blank(2), blank(2), blank(2)]},
    {name: 'جدول مقارنة', rows: [['وجه المقارنة', '', ''], blank(3), blank(3)]},
  ],
  computer: [
    {
      name: 'جدول الحقيقة',
      rows: [
        ['A', 'B', 'الناتج'],
        ['0', '0', ''],
        ['0', '1', ''],
        ['1', '0', ''],
        ['1', '1', ''],
      ],
    },
    {name: 'تتبع البرنامج', rows: [['الخطوة', 'المتغير', 'القيمة', 'الإخراج'], blank(4), blank(4)]},
  ],
  commercial: [
    {name: 'قيد يومية', rows: [['التاريخ', 'البيان', 'مدين', 'دائن'], blank(4), blank(4), blank(4)]},
    {name: 'ميزان مراجعة', rows: [['اسم الحساب', 'مدين', 'دائن'], blank(3), blank(3), ['المجموع', '', '']]},
    {name: 'فاتورة', rows: [['المادة', 'الكمية', 'سعر الوحدة', 'المبلغ'], blank(4), blank(4), ['', '', 'المجموع', '']]},
  ],
  vocational: [
    {name: 'جدول مواصفات', rows: [['القطعة', 'المادة', 'القياس', 'ملاحظات'], blank(4), blank(4)]},
    {name: 'جدول قياسات', rows: [['القياس', 'القيمة', 'الوحدة'], blank(3), blank(3)]},
  ],
};
// Characters a phone keyboard makes hard to type, put at the cursor with one tap. Diacritics show on a dotted circle.
export type SymbolGroup = {name: string; items: string[]};
const marks = (list: string) => [...list].map(c => '◌' + c);
export const symbolText = (label: string) => label.replace(/◌/g, '');
export const subjectSymbols: Record<SubjectKind, SymbolGroup[]> = {
  general: [],
  math: [],
  physics: [],
  chemistry: [],
  biology: [{name: 'رموز', items: ['♂', '♀', '×', '→', 'µm', '°C']}],
  arabic: [
    {name: 'الحركات', items: marks('\u064E\u064B\u064F\u064C\u0650\u064D\u0652\u0651')},
    {name: 'الهمزات', items: ['أ', 'إ', 'آ', 'ؤ', 'ئ', 'ء', 'ى', 'ة']},
  ],
  islamic: [{name: 'الحركات', items: marks('\u064E\u064B\u064F\u064C\u0650\u064D\u0652\u0651\u0670')}],
  english: [
    {
      name: 'IPA',
      items: [
        'ə',
        'æ',
        'ɑː',
        'ɒ',
        'ʌ',
        'ɪ',
        'iː',
        'ʊ',
        'uː',
        'e',
        'ɜː',
        'ʃ',
        'ʒ',
        'θ',
        'ð',
        'ŋ',
        'tʃ',
        'dʒ',
        'ˈ',
        'ˌ',
        'ː',
      ],
    },
  ],
  social: [],
  computer: [{name: 'رموز', items: ['≤', '≥', '≠', '←', '→', '∧', '∨', '¬', '⊕']}],
  commercial: [{name: 'رموز', items: ['د.ع', '٪', '$', '×', '÷', '=']}],
  vocational: [{name: 'رموز', items: ['Ω', 'µ', '°', '±', '⌀', 'mm', 'kW', '→']}],
};
// Ready kinds of paper, written as the first line of the header's middle part.
export const examTypes = [
  'امتحان الشهر الأول',
  'امتحان الشهر الثاني',
  'امتحان نصف السنة',
  'امتحان نهاية الفصل الدراسي الأول',
  'امتحان نهاية الفصل الدراسي الثاني',
  'امتحان نهاية السنة',
  'اختبار يومي',
  'امتحان تجريبي',
  'واجب بيتي',
  'ورقة مراجعة',
  'ورقة عمل',
];
// The subject written after «المادة:» in the header, and the header with another subject written there.
export const headerSubject = (header: {right: string; center: string; left: string}) =>
  [header.right, header.center, header.left]
    .join('\n')
    .match(/(?:المادة|Subject)\s*[:：]\s*([^\n]+)/i)?.[1]
    ?.trim() ?? '';
export function withHeaderSubject<T extends {right: string; center: string; left: string}>(header: T, name: string): T {
  for (const key of ['right', 'center', 'left'] as const)
    if (/(?:المادة|Subject)\s*[:：]/i.test(header[key]))
      return {...header, [key]: header[key].replace(/((?:المادة|Subject)\s*[:：]\s*)[^\n]*/i, `$1${name}`)};
  return {...header, right: [header.right.trim(), `المادة: ${name}`].filter(Boolean).join('\n').slice(0, 400)};
}
// Phrases inserted with one tap into the text of an Islamic education question.
export const islamicPhrases = ['ﷺ', '(رضي الله عنه)', '(رضي الله عنها)', '(عليه السلام)', '(سبحانه وتعالى)'];
// The source line under a verse or a hadith, written the usual way: [سورة الإخلاص: ١-٤] and (متفق عليه).
export function quoteSource(style: 'quran' | 'hadith' | 'poem' | 'box' | 'code', source: string) {
  const t = source.trim();
  if (!t || /^[[(«﴿]/.test(t)) return t;
  return style === 'quran' ? `[${t}]` : style === 'hadith' ? `(${t})` : t;
}
// A verse or passage split into plain and underlined runs: the teacher marks a word with __كلمة__.
export const underlineRuns = (text: string) =>
  text.split(/__(.+?)__/g).map((part, i) => ({text: part, underline: i % 2 === 1}));
const subjectWords: [SubjectKind, RegExp][] = [
  // Before the sciences: «علوم الحاسوب» is computing, not biology.
  ['computer', /حاسوب|الحاسب|برمجة|البرمجة|معلوماتية|تقنية المعلومات|computer|programming|\bIT\b/i],
  ['math', /رياضيات|رياضة|الجبر|الهندسة|math/i],
  ['physics', /فيزياء|physics/i],
  ['commercial', /محاسبة|المحاسبة|تجاري|التجارة|تجارة|مسك الدفاتر|accounting|commerce/i],
  ['vocational', /صناعي|الصناعي|زراعي|الزراعي|زراعة|ميكانيك|كهرباء|الكترونيك|إلكترونيك|ورشة|رسم صناعي|فنون تطبيقية/i],
  ['chemistry', /كيمياء|chemistry/i],
  ['biology', /أحياء|احياء|الأحياء|علوم|biology|science/i],
  ['islamic', /إسلامية|اسلامية|القرآن|القران|التربية الدينية|تجويد|تفسير|حديث|فقه|عقيدة|عقائد|السيرة|islamic/i],
  ['arabic', /اللغة العربية|العربية|عربي|القواعد|الأدب|arabic/i],
  ['english', /إنكليزية|انكليزية|إنجليزية|انجليزية|english/i],
  ['social', /اجتماعيات|التاريخ|الجغرافية|الجغرافيا|الوطنية|social|history|geography/i],
];
// The subject named after «المادة» (or «Subject») in the header; otherwise any subject word in it.
export function detectSubject(header: string): SubjectKind {
  const named = header.match(/(?:المادة|Subject)\s*[:：]\s*([^\n]+)/i)?.[1] ?? header;
  return subjectWords.find(([, re]) => re.test(named))?.[0] ?? 'general';
}
export const paperSubject = (doc: {
  header: {right: string; center: string; left: string};
  style: {subject: SubjectKind | 'auto'};
}) =>
  doc.style.subject !== 'auto'
    ? doc.style.subject
    : detectSubject([doc.header.right, doc.header.center, doc.header.left].join('\n'));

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
  imageAlign: z.enum(['right', 'center', 'left']).default('center'),
  // A heading printed above a question («القواعد:», «Reading Comprehension»).
  section: z.string().max(80).default(''),
  // «أجب عن N فقط» among this node's parts (0: all of them).
  choose: z.int().min(0).max(20).default(0),
  // The answer room under the text: ruled lines, blank space, or a squared grid (its height in lines).
  answer: z.enum(['lines', 'space', 'grid']).default('lines'),
  table: z
    .object({
      rows: z
        .array(z.array(z.string().max(200)).min(1).max(8))
        .min(1)
        .max(12),
      header: z.boolean(),
      caption: z.string().max(120),
    })
    .strict()
    .nullable()
    .default(null),
  figure: z
    .object({type: z.enum(figureTypes), values: z.record(z.string().max(16), z.string().max(40))})
    .strict()
    .nullable()
    .default(null),
  // A verse, a hadith, lines of poetry or a framed passage, under the question text.
  quote: z
    .object({
      style: z.enum(['quran', 'hadith', 'poem', 'box', 'code']),
      text: z.string().max(4000),
      source: z.string().max(150),
      // The number of the first verse quoted (verses 5–8 start at 5).
      start: z.int().min(1).max(286).default(1),
    })
    .strict()
    .nullable()
    .default(null),
  // The answer model: kept with the question for the teacher, printed only on the answer copy.
  solution: z.string().max(3000).default(''),
  // Start a new page at this question.
  newPage: z.boolean().default(false),
};
const pointSchema = z.object({...node}).strict();
const branchSchema = z.object({...node, children: z.array(pointSchema).max(20)}).strict();
const questionSchema = z.object({...node, children: z.array(branchSchema).max(20)}).strict();
// A whole paper question (with branches, points and model answers), as kept in the question bank.
export const examQuestionSchema = questionSchema;
export type ExamPoint = z.infer<typeof pointSchema>;
export type ExamBranch = z.infer<typeof branchSchema>;
export type ExamQuestion = z.infer<typeof questionSchema>;
export type ExamNode = ExamPoint | ExamBranch | ExamQuestion;

export const examFonts = ['arial', 'plex', 'amiri', 'naskh', 'tahoma'] as const;
export const fontFamilies: Record<(typeof examFonts)[number], string> = {
  arial: "Arial, 'Helvetica Neue', 'Noto Sans Arabic', Tahoma, sans-serif",
  plex: "'IBM Plex Sans Arabic', Tahoma, sans-serif",
  amiri: "'Amiri', 'Traditional Arabic', serif",
  naskh: "'Traditional Arabic', 'Times New Roman', serif",
  tahoma: 'Tahoma, Arial, sans-serif',
};
export const fontNames: Record<(typeof examFonts)[number], string> = {
  arial: 'Arial (افتراضي)',
  plex: 'IBM Plex',
  amiri: 'أميري (نسخ مع التشكيل)',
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
    subject: z.enum(['auto', ...subjectKinds]).default('auto'),
    // «أجب عن N أسئلة فقط» for the whole paper (0: all of them).
    choose: z.int().min(0).max(40).default(0),
    // «الصفحة ١ من ٢» and «يتبع ←» when the paper runs over one page.
    pageNumbers: z.boolean().default(true),
    // Make the paper fit on one page by reducing the type size a little.
    fitOnePage: z.boolean().default(false),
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
    // «مدرس المادة» and the teacher's name, at the end of the paper.
    teacher: z.string().max(200).default(''),
    logo: z
      .string()
      .max(60000)
      .regex(/^(data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+)?$/),
    logoPosition: z.enum(['right', 'center', 'left']),
    // «بسم الله الرحمن الرحيم» above the header.
    basmala: z.boolean().default(false),
    // «اسم الطالب: …… الشعبة: ……» under the header.
    studentLine: z.boolean().default(false),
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
  options: kind === 'mcq' ? ['', '', '', ''] : kind === 'choice' ? ['', '', ''] : [],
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
  imageAlign: 'center' as const,
  section: '',
  choose: 0,
  answer: 'lines' as const,
  table: null,
  figure: null,
  quote: null,
  solution: '',
  newPage: false,
});
export const emptyQuestion = (kind: QuestionKind = 'text'): ExamQuestion => ({...emptyNode(kind), children: []});
export const emptyBranch = (kind: QuestionKind = 'text'): ExamBranch => ({...emptyNode(kind), children: []});
export const emptyPoint = (kind: QuestionKind = 'text'): ExamPoint => emptyNode(kind);

export const defaultExamStyle: ExamStyle = {
  font: 'arial',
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
  subject: 'auto',
  choose: 0,
  pageNumbers: true,
  fitOnePage: false,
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
      teacher: 'مدرس المادة',
      logo: '',
      logoPosition: 'left',
      basmala: detectSubject(info.subject) === 'islamic',
      studentLine: false,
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
// One formatter for the whole paper (toLocaleString builds a new one on every call).
let arabicNumbers: Intl.NumberFormat | undefined;
export const arabicNumber = (n: number) => (arabicNumbers ??= new Intl.NumberFormat('ar-IQ')).format(n);
const numberIn = (n: number, style: ExamStyle) =>
  (style.digits === 'latn' || (style.digits === 'auto' && style.language === 'en') ? n : arabicNumber(n)).toString();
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

// The marks counted when only `choose` of several parts are answered: the highest ones (all equal on a real paper).
const best = (marks: number[], choose: number) =>
  (choose > 0 && choose < marks.length ? [...marks].sort((a, b) => b - a).slice(0, choose) : marks).reduce(
    (a, b) => a + b,
    0
  );
// Marks of a node: its own when set, otherwise the sum of its parts (only the parts to answer when it says «أجب عن N»).
export function nodeMarks(n: ExamNode): number | null {
  if (n.marks !== null) return n.marks;
  const parts = 'children' in n ? (n.children as ExamNode[]).map(nodeMarks).filter((m): m is number => m !== null) : [];
  return parts.length ? best(parts, n.choose ?? 0) : null;
}
export const totalMarks = (doc: ExamDocument) =>
  best(
    doc.questions.map(q => nodeMarks(q) ?? 0),
    doc.style.choose ?? 0
  );
// The marks of the questions under a section heading, up to the next heading.
export function sectionMarks(doc: ExamDocument, index: number) {
  let sum = 0;
  for (let i = index; i < doc.questions.length; i++) {
    if (i > index && doc.questions[i].section) break;
    sum += nodeMarks(doc.questions[i]) ?? 0;
  }
  return sum;
}
// «أجب عن أربعة أسئلة فقط»: counted things take the opposite gender in Arabic (ثلاثة أسئلة، ثلاثة فروع).
const countWords = ['', 'واحد', 'اثنين', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة'];
const englishWords = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export function chooseText(count: number, style: ExamStyle, of: 'questions' | 'parts') {
  if (style.language === 'en')
    return of === 'questions'
      ? `Answer ${englishWords[count] ?? count} questions only`
      : `(Choose ${englishWords[count] ?? count} only)`;
  if (of === 'parts') return `(أجب عن ${countWords[count] ?? numberIn(count, style)} فقط)`;
  if (count === 1) return 'أجب عن سؤال واحد فقط';
  if (count === 2) return 'أجب عن سؤالين فقط';
  return `أجب عن ${countWords[count] ?? numberIn(count, style)} ${count <= 10 ? 'أسئلة' : 'سؤالًا'} فقط`;
}
// The paper-wide instruction: how many questions, and the marks of each when they are all equal.
export function paperInstruction(doc: ExamDocument, style: ExamStyle) {
  const n = doc.style.choose ?? 0;
  if (!n || n >= doc.questions.length) return '';
  const marks = doc.questions.map(q => nodeMarks(q));
  const same = marks.every(m => m !== null && m === marks[0]) ? marks[0] : null;
  if (style.language === 'en')
    return `Note: ${chooseText(n, style, 'questions')}${same !== null ? `, ${same} marks each` : ''}.`;
  return `ملاحظة: ${chooseText(n, style, 'questions')}${same !== null ? `، لكل سؤال ${numberIn(same, style)} ${marksWord(same)}` : ''}`;
}

// Checked before printing: what would make a wrong or empty paper.
const declared = (text: string) => {
  const m = text.match(/(?:الدرجة الكلية|الدرجة|Marks|Total)\s*[:：]?\s*([0-9٠-٩]+)/i);
  return m ? Number(m[1].replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))) : null;
};
const filled = (n: ExamNode): boolean =>
  !!(
    n.text.replace(/<[^>]+>|&nbsp;|\s/g, '') ||
    n.image ||
    n.table ||
    n.figure ||
    n.quote?.text.trim() ||
    n.options.some(Boolean) ||
    n.pairs.some(p => p.a || p.b) ||
    ('children' in n && (n.children as ExamNode[]).some(filled))
  );
export function examWarnings(doc: ExamDocument): string[] {
  const out: string[] = [];
  const style = {...doc.style, digits: 'latn' as const};
  if (!doc.questions.some(filled)) out.push('الورقة فارغة: لا يوجد سؤال مكتوب.');
  doc.questions.forEach((q, i) => {
    const name = questionLabel(i, style);
    if (!filled(q)) out.push(`${name} فارغ.`);
    else if (doc.style.showMarks && nodeMarks(q) === null) out.push(`${name} بلا درجة.`);
    if (q.choose && q.choose >= q.children.length) out.push(`${name}: «أجب عن ${q.choose}» أكبر من عدد فروعه.`);
    // Parts worth more than the whole they belong to (less is fine: the question's own text may carry the rest).
    // Shown, never changed.
    const parts: [ExamNode, string][] = [
      [q, name],
      ...q.children.map((b, k): [ExamNode, string] => [b, `${name} (${branchLabel(k, style)})`]),
    ];
    for (const [n, title] of parts) {
      const kids = 'children' in n ? (n.children as ExamNode[]).map(nodeMarks) : [];
      if (n.marks === null || !kids.length || kids.some(m => m === null)) continue;
      const sum = best(kids as number[], n.choose ?? 0);
      if (sum > n.marks) out.push(`${title}: مجموع فروعه (${sum}) أكبر من درجته (${n.marks}).`);
    }
    const dollars = [q, ...q.children, ...q.children.flatMap(b => b.children)].some(
      n => (n.text.replace(/\\\$/g, '').match(/\$/g)?.length ?? 0) % 2 === 1
    );
    if (dollars) out.push(`${name}: معادلة غير مكتملة (علامة $ ناقصة).`);
  });
  if (doc.style.choose && doc.style.choose >= doc.questions.length)
    out.push('عدد الأسئلة المطلوب الإجابة عنها أكبر من عدد الأسئلة أو يساويه.');
  const h = doc.header;
  if (![h.right, h.center, h.left].some(z => z.trim())) out.push('رأس الورقة فارغ (المدرسة والمادة والصف).');
  const want = declared([h.right, h.center, h.left].join('\n'));
  const total = totalMarks(doc);
  if (want !== null && total > 0 && want !== total)
    out.push(`مجموع الدرجات (${total}) لا يساوي الدرجة الكلية المكتوبة في الرأس (${want}).`);
  return out;
}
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

// The same question with new ids (a copy added to a paper twice must not share ids).
export function withNewIds(q: ExamQuestion): ExamQuestion {
  return {
    ...q,
    id: newId(),
    children: q.children.map(b => ({...b, id: newId(), children: b.children.map(p => ({...p, id: newId()}))})),
  };
}
// A question from the bank as a question of the paper: the paper question saved with it when there is one (its
// branches, model answers and verses, exactly as saved); otherwise built from the online-quiz shape, with its right
// answer as the model answer. No answer lines are added: the teacher sets them.
export function bankToNode(q: {
  type: 'mcq' | 'tf' | 'short' | 'essay';
  text: string;
  points: number;
  choices?: {id: string; text: string}[];
  answer?: unknown;
  paper?: unknown;
}): ExamQuestion {
  const saved = questionSchema.safeParse(q.paper);
  if (saved.success) return withNewIds(saved.data);
  const kind: QuestionKind = q.type === 'mcq' ? 'mcq' : q.type === 'tf' ? 'truefalse' : 'text';
  const node = emptyQuestion(kind);
  const solution =
    q.type === 'tf' && typeof q.answer === 'boolean'
      ? q.answer
        ? 'صح'
        : 'خطأ'
      : q.type === 'mcq'
        ? (q.choices?.find(c => c.id === q.answer)?.text ?? '')
        : q.type === 'short' && Array.isArray(q.answer)
          ? q.answer.filter(x => typeof x === 'string').join(' / ')
          : '';
  return {
    ...node,
    text: q.text,
    marks: q.points,
    options: q.type === 'mcq' ? (q.choices ?? []).map(c => c.text).slice(0, 8) : node.options,
    solution: solution.slice(0, 3000),
  };
}

import {z} from 'zod';

// The Quran for exam papers: the teacher picks a surah and a range of verses, and the text comes from
// api.alquran.cloud (the «quran-simple» edition: the common script with full diacritics), fetched by /api/quran.
// Each surah: its name and number of verses, in mushaf order.
export const surahs: [name: string, verses: number][] = [
  ['الفاتحة', 7],
  ['البقرة', 286],
  ['آل عمران', 200],
  ['النساء', 176],
  ['المائدة', 120],
  ['الأنعام', 165],
  ['الأعراف', 206],
  ['الأنفال', 75],
  ['التوبة', 129],
  ['يونس', 109],
  ['هود', 123],
  ['يوسف', 111],
  ['الرعد', 43],
  ['إبراهيم', 52],
  ['الحجر', 99],
  ['النحل', 128],
  ['الإسراء', 111],
  ['الكهف', 110],
  ['مريم', 98],
  ['طه', 135],
  ['الأنبياء', 112],
  ['الحج', 78],
  ['المؤمنون', 118],
  ['النور', 64],
  ['الفرقان', 77],
  ['الشعراء', 227],
  ['النمل', 93],
  ['القصص', 88],
  ['العنكبوت', 69],
  ['الروم', 60],
  ['لقمان', 34],
  ['السجدة', 30],
  ['الأحزاب', 73],
  ['سبأ', 54],
  ['فاطر', 45],
  ['يس', 83],
  ['الصافات', 182],
  ['ص', 88],
  ['الزمر', 75],
  ['غافر', 85],
  ['فصلت', 54],
  ['الشورى', 53],
  ['الزخرف', 89],
  ['الدخان', 59],
  ['الجاثية', 37],
  ['الأحقاف', 35],
  ['محمد', 38],
  ['الفتح', 29],
  ['الحجرات', 18],
  ['ق', 45],
  ['الذاريات', 60],
  ['الطور', 49],
  ['النجم', 62],
  ['القمر', 55],
  ['الرحمن', 78],
  ['الواقعة', 96],
  ['الحديد', 29],
  ['المجادلة', 22],
  ['الحشر', 24],
  ['الممتحنة', 13],
  ['الصف', 14],
  ['الجمعة', 11],
  ['المنافقون', 11],
  ['التغابن', 18],
  ['الطلاق', 12],
  ['التحريم', 12],
  ['الملك', 30],
  ['القلم', 52],
  ['الحاقة', 52],
  ['المعارج', 44],
  ['نوح', 28],
  ['الجن', 28],
  ['المزمل', 20],
  ['المدثر', 56],
  ['القيامة', 40],
  ['الإنسان', 31],
  ['المرسلات', 50],
  ['النبأ', 40],
  ['النازعات', 46],
  ['عبس', 42],
  ['التكوير', 29],
  ['الانفطار', 19],
  ['المطففين', 36],
  ['الانشقاق', 25],
  ['البروج', 22],
  ['الطارق', 17],
  ['الأعلى', 19],
  ['الغاشية', 26],
  ['الفجر', 30],
  ['البلد', 20],
  ['الشمس', 15],
  ['الليل', 21],
  ['الضحى', 11],
  ['الشرح', 8],
  ['التين', 8],
  ['العلق', 19],
  ['القدر', 5],
  ['البينة', 8],
  ['الزلزلة', 8],
  ['العاديات', 11],
  ['القارعة', 11],
  ['التكاثر', 8],
  ['العصر', 3],
  ['الهمزة', 9],
  ['الفيل', 5],
  ['قريش', 4],
  ['الماعون', 7],
  ['الكوثر', 3],
  ['الكافرون', 6],
  ['النصر', 3],
  ['المسد', 5],
  ['الإخلاص', 4],
  ['الفلق', 5],
  ['الناس', 6],
];
export const MAX_VERSES = 50;
export const quranRangeSchema = z
  .object({
    surah: z.coerce.number().int().min(1).max(114),
    from: z.coerce.number().int().min(1),
    to: z.coerce.number().int().min(1),
  })
  .refine(r => r.to >= r.from && r.to <= (surahs[r.surah - 1]?.[1] ?? 0) && r.to - r.from < MAX_VERSES);
export type QuranRange = z.infer<typeof quranRangeSchema>;
export type QuranVerse = {n: number; text: string};

// The source gives the first verse of every surah except al-Fatiha and at-Tawba with the basmala in front of it.
export function stripBasmala(surah: number, n: number, text: string) {
  if (n !== 1 || surah === 1 || surah === 9) return text.trim();
  return text.replace(/^\s*بِسْمِ\s+\S+\s+\S+\s+\S+\s*/, '').trim();
}
const digits = (n: number) => n.toLocaleString('ar-IQ');
export const surahSource = (r: QuranRange) =>
  `سورة ${surahs[r.surah - 1][0]}: ${r.from === r.to ? digits(r.from) : `${digits(r.from)}-${digits(r.to)}`}`;
const words = (text: string) => text.split(/\s+/).filter(Boolean);
// «اكتب من قوله تعالى: ﴿قُلْ هُوَ اللَّهُ …﴾ إلى قوله تعالى: ﴿… وَلَمْ يُولَدْ﴾»: the opening words of the first verse
// and the closing words of the last one; the verses themselves go to the answer model.
export function memorizeText(verses: QuranVerse[]) {
  const first = words(verses[0]?.text ?? ''),
    last = words(verses.at(-1)?.text ?? '');
  const head = first.slice(0, 3).join(' ') + (first.length > 3 ? ' …' : '');
  const tail = (last.length > 2 ? '… ' : '') + last.slice(-2).join(' ');
  return verses.length > 1 ? `اكتب من قوله تعالى: ﴿${head}﴾ إلى قوله تعالى: ﴿${tail}﴾` : `اكتب قوله تعالى: ﴿${head}﴾`;
}

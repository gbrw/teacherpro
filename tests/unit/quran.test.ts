import {describe, it, expect} from 'vitest';
import {memorizeText, quranRangeSchema, stripBasmala, surahSource, surahs} from '@/domain/quran';

describe('Quran verses for exam papers', () => {
  it('lists the 114 surahs with their 6236 verses', () => {
    expect(surahs).toHaveLength(114);
    expect(surahs.reduce((a, [, n]) => a + n, 0)).toBe(6236);
    expect(surahs[111]).toEqual(['الإخلاص', 4]);
  });
  it('accepts a range inside one surah, up to 50 verses', () => {
    expect(quranRangeSchema.safeParse({surah: '112', from: '1', to: '4'}).success).toBe(true);
    expect(quranRangeSchema.safeParse({surah: 112, from: 1, to: 5}).success).toBe(false);
    expect(quranRangeSchema.safeParse({surah: 112, from: 3, to: 2}).success).toBe(false);
    expect(quranRangeSchema.safeParse({surah: 115, from: 1, to: 1}).success).toBe(false);
    expect(quranRangeSchema.safeParse({surah: 2, from: 1, to: 50}).success).toBe(true);
    expect(quranRangeSchema.safeParse({surah: 2, from: 1, to: 51}).success).toBe(false);
  });
  it('removes the basmala the source puts before a first verse, except in al-Fatiha', () => {
    expect(stripBasmala(112, 1, 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ قُلْ هُوَ اللَّهُ أَحَدٌ')).toBe(
      'قُلْ هُوَ اللَّهُ أَحَدٌ'
    );
    expect(stripBasmala(1, 1, 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ')).toBe('بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ');
    expect(stripBasmala(112, 2, 'اللَّهُ الصَّمَدُ')).toBe('اللَّهُ الصَّمَدُ');
  });
  it('writes the source and the memorization question', () => {
    expect(surahSource({surah: 112, from: 1, to: 3})).toBe('سورة الإخلاص: ١-٣');
    expect(surahSource({surah: 112, from: 2, to: 2})).toBe('سورة الإخلاص: ٢');
    const verses = [
      {n: 1, text: 'قُلْ هُوَ اللَّهُ أَحَدٌ'},
      {n: 2, text: 'اللَّهُ الصَّمَدُ'},
      {n: 3, text: 'لَمْ يَلِدْ وَلَمْ يُولَدْ'},
    ];
    expect(memorizeText(verses)).toBe('اكتب من قوله تعالى: ﴿قُلْ هُوَ اللَّهُ …﴾ إلى قوله تعالى: ﴿… وَلَمْ يُولَدْ﴾');
    expect(memorizeText([{n: 2, text: 'اللَّهُ الصَّمَدُ'}])).toBe('اكتب قوله تعالى: ﴿اللَّهُ الصَّمَدُ﴾');
  });
});

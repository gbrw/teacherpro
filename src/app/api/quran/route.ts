import {NextResponse} from 'next/server';
import {quranRangeSchema, stripBasmala, type QuranVerse} from '@/domain/quran';
import {apiError} from '@/server/http';
export const runtime = 'nodejs';

// GET ?surah=112&from=1&to=4 returns those verses: [{n, text}]. The text is public and never changes, so the answer
// is cached for a long time here and at the edge; the request range is bounded (one surah, up to 50 verses).
const SOURCE = 'https://api.alquran.cloud/v1/surah';
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const range = quranRangeSchema.safeParse({
    surah: params.get('surah'),
    from: params.get('from'),
    to: params.get('to'),
  });
  if (!range.success) return apiError('INVALID_INPUT', 400);
  const {surah, from, to} = range.data;
  try {
    const r = await fetch(`${SOURCE}/${surah}/quran-simple?offset=${from - 1}&limit=${to - from + 1}`, {
      next: {revalidate: 60 * 60 * 24 * 30},
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return apiError('SERVICE_UNAVAILABLE', 503);
    const body = (await r.json()) as {data?: {ayahs?: {numberInSurah: number; text: string}[]}};
    const verses: QuranVerse[] = (body.data?.ayahs ?? [])
      .filter(a => a.numberInSurah >= from && a.numberInSurah <= to && typeof a.text === 'string')
      .map(a => ({n: a.numberInSurah, text: stripBasmala(surah, a.numberInSurah, a.text)}));
    if (verses.length !== to - from + 1) return apiError('SERVICE_UNAVAILABLE', 503);
    return NextResponse.json(
      {verses},
      {headers: {'Cache-Control': 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=604800'}}
    );
  } catch {
    return apiError('SERVICE_UNAVAILABLE', 503);
  }
}

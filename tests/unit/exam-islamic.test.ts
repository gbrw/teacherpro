import {describe, it, expect} from 'vitest';
import {examDocumentSchema, newExam, quoteSource, subjectSections, underlineRuns} from '@/domain/exams';
import {paginate} from '@/components/exam-paper';

// The Islamic education model paper (2026-11): verse numbering from any verse, underlined words for tajweed
// questions, sources written the usual way, basmala, the student line, the answer copy and page breaks.
describe('exam paper: Islamic education model', () => {
  it('writes the source of a verse in brackets and of a hadith in parentheses, once', () => {
    expect(quoteSource('quran', 'سورة الإخلاص: ١-٤')).toBe('[سورة الإخلاص: ١-٤]');
    expect(quoteSource('quran', '[سورة الإخلاص: ١-٤]')).toBe('[سورة الإخلاص: ١-٤]');
    expect(quoteSource('hadith', 'متفق عليه')).toBe('(متفق عليه)');
    expect(quoteSource('hadith', '(رواه البخاري)')).toBe('(رواه البخاري)');
    expect(quoteSource('poem', 'المتنبي')).toBe('المتنبي');
    expect(quoteSource('quran', '  ')).toBe('');
  });
  it('splits marked words into underlined runs', () => {
    expect(underlineRuns('وَلَمْ __يَكُن__ لَّهُ')).toEqual([
      {text: 'وَلَمْ ', underline: false},
      {text: 'يَكُن', underline: true},
      {text: ' لَّهُ', underline: false},
    ]);
    expect(underlineRuns('بلا تسطير')).toEqual([{text: 'بلا تسطير', underline: false}]);
  });
  it('reads papers saved before these options with safe defaults', () => {
    const old = newExam({school: 'م', className: 'ص', subject: 'الرياضيات', year: '2026'});
    const raw = JSON.parse(JSON.stringify(old));
    delete raw.header.basmala;
    delete raw.header.studentLine;
    delete raw.questions[0].solution;
    delete raw.questions[0].newPage;
    raw.questions[0].quote = {style: 'quran', text: 'آية', source: ''};
    const doc = examDocumentSchema.parse(raw);
    expect(doc.header.basmala).toBe(false);
    expect(doc.header.studentLine).toBe(false);
    expect(doc.questions[0].solution).toBe('');
    expect(doc.questions[0].newPage).toBe(false);
    expect(doc.questions[0].quote?.start).toBe(1);
  });
  it('turns the basmala on for a new Islamic education paper only', () => {
    expect(newExam({school: 'م', className: 'ص', subject: 'التربية الإسلامية', year: '2026'}).header.basmala).toBe(
      true
    );
    expect(newExam({school: 'م', className: 'ص', subject: 'الفيزياء', year: '2026'}).header.basmala).toBe(false);
    expect(subjectSections.islamic).toContain('التلاوة والأحكام');
  });
  it('starts a new page at a block marked «صفحة جديدة» even when room is left', () => {
    const pages = paginate([{height: 100}, {height: 100, breakBefore: true}, {height: 100}], 1000).pages;
    expect(pages).toEqual([[0], [1, 2]]);
    // On an empty page the mark adds no blank page.
    expect(paginate([{height: 100, breakBefore: true}], 1000).pages).toEqual([[0]]);
  });
});

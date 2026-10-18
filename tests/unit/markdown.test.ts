import {describe, expect, it} from 'vitest';
import {inline, parseMarkdown, plainMarkdown} from '@/lib/markdown';

const answer = `### ملخص مخطط أقسام الكلام

* **الاسم:** يدل على معنى دون ارتباط بزمن.
* **الفعل:** يدل على حدث، وينقسم إلى ثلاثة أقسام:
  * **الماضي:** علامته قبول تاء التأنيث.
  * **المضارع:** يبدأ بأحد حروف (أنيت).

---

**أهم ما يجب أن يفهمه الطالب:**
أن يفرّق بين أقسام الكلمة.`;
describe('AI answers in Markdown', () => {
  it('reads headings, bold, nested lists and rules', () => {
    const b = parseMarkdown(answer);
    expect(b[0]).toEqual({kind: 'heading', level: 3, parts: [{text: 'ملخص مخطط أقسام الكلام'}]});
    expect(b[2]).toMatchObject({
      kind: 'item',
      depth: 0,
      parts: [{text: 'الاسم:', bold: true}, {text: ' يدل على معنى دون ارتباط بزمن.'}],
    });
    expect(b[4]).toMatchObject({kind: 'item', depth: 1});
    expect((b[4] as {parts: {text: string}[]}).parts[0]).toEqual({text: 'الماضي:', bold: true});
    expect(b.some(x => x.kind === 'rule')).toBe(true);
    expect(b.at(-2)).toEqual({kind: 'paragraph', parts: [{text: 'أهم ما يجب أن يفهمه الطالب:', bold: true}]});
  });
  it('no Markdown symbol is left in the text', () => {
    const text = parseMarkdown(answer)
      .flatMap(b => ('parts' in b ? b.parts.map(p => p.text) : []))
      .join(' ');
    expect(text).not.toMatch(/[#*]/);
  });
  it('numbered items, italic and code; a lone star stays out', () => {
    expect(parseMarkdown('1. أولًا\n2) ثانيًا').map(b => b.kind === 'item' && b.number)).toEqual([1, 2]);
    expect(inline('هذا *مهم* و `x+1` و **غير مغلق')).toEqual([
      {text: 'هذا '},
      {text: 'مهم', italic: true},
      {text: ' و '},
      {text: 'x+1', code: true},
      {text: ' و غير مغلق'},
    ]);
    expect(inline('5 * 3 = 15')).toEqual([{text: '5 * 3 = 15'}]);
  });
  it('copies as clean plain text', () => {
    expect(plainMarkdown(answer)).toContain('• الاسم: يدل على معنى');
    expect(plainMarkdown(answer)).toContain('  • الماضي:');
    expect(plainMarkdown(answer)).not.toMatch(/[#*]/);
  });
});

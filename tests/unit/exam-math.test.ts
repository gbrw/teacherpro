import {describe, expect, it} from 'vitest';
import {isolate, textWithMath, withMath} from '@/lib/exam-math';

describe('equations in exam text', () => {
  it('draws inline and display equations, left to right inside the Arabic line', () => {
    const html = withMath('جد ناتج: $\\frac{3}{4}+\\frac{5}{6}$ ثم حل $$x^2-5x+6=0$$');
    expect(html).toContain('class="exam-math" dir="ltr"');
    expect(html).toContain('class="exam-math-block" dir="ltr"');
    expect(html).toContain('class="mfrac"');
    expect(html).toContain('جد ناتج:');
    expect(html).not.toContain('$');
    expect(html).not.toContain('katex-error');
  });
  it('reads chemistry with \\ce, and HTML entities from the cleaned text', () => {
    const html = withMath('$\\ce{H2SO4 + 2H2O &lt;=&gt; 2H3O+ + SO4^2-}$');
    expect(html).not.toContain('katex-error');
    // mhchem draws the reaction arrows itself; an unknown \ce would print the letters c and e.
    expect(html).not.toContain('<mi>c</mi><mi>e</mi>');
    expect(html).not.toContain('&amp;lt;');
  });
  it('a lone or escaped dollar stays text, and nothing runs as HTML', () => {
    expect(withMath('السعر 5\\$ فقط')).toBe('السعر 5$ فقط');
    expect(withMath('بلا معادلة')).toBe('بلا معادلة');
    const evil = textWithMath('$\\href{javascript:alert(1)}{x}$ <img src=x onerror=alert(1)>');
    expect(evil).not.toContain('javascript:');
    expect(evil).not.toContain('<img');
  });
  it('a broken equation shows as red text, not an error', () => {
    expect(() => withMath('$\\frac{1}{$')).not.toThrow();
  });
});
describe('mixed languages keep their order', () => {
  it('Latin runs with units or signs inside Arabic text are kept left to right; brackets stay outside', () => {
    expect(isolate('عند درجة حرارة (25 °C):', 'ar')).toBe('عند درجة حرارة (<bdi dir="ltr">25 °C</bdi>):');
    expect(isolate('الكتل الذرية: (Ba = 137 , O = 16 , H = 1)', 'ar')).toBe(
      'الكتل الذرية: (<bdi dir="ltr">Ba = 137 , O = 16 , H = 1</bdi>)'
    );
    expect(textWithMath('+4')).toBe('<bdi dir="ltr">+4</bdi>');
    // Plain numbers need no help.
    expect(isolate('صفحة 12 من 20', 'ar')).toBe('صفحة 12 من 20');
  });
  it('never touches tags, entities or equations', () => {
    expect(isolate('<span style="color:#c00">kg</span> &amp; $x^2 + y$', 'ar')).toBe(
      '<span style="color:#c00"><bdi dir="ltr">kg</bdi></span> &amp; $x^2 + y$'
    );
  });
  it('an Arabic phrase in an English paper keeps its brackets with it', () => {
    expect(isolate('about your hobby. (اكتب فقرة عن هوايتك)', 'en')).toBe(
      'about your hobby. <bdi dir="rtl">(اكتب فقرة عن هوايتك)</bdi>'
    );
  });
});

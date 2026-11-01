import {describe, it, expect} from 'vitest';
import {isRich, plainText, richHtml, sanitizeRich} from '@/lib/rich-text';
describe('formatted exam text', () => {
  it('keeps bold, italic, underline, colour and size, and turns editor blocks into line breaks', () => {
    expect(sanitizeRich('<b>عريض</b> <i>مائل</i> <u>تحته خط</u>')).toBe('<b>عريض</b> <i>مائل</i> <u>تحته خط</u>');
    expect(sanitizeRich('<span style="color: #c00; font-size: 1.2em">أحمر</span>')).toBe(
      '<span style="color:#c00;font-size:1.2em">أحمر</span>'
    );
    expect(sanitizeRich('سطر<div>ثانٍ</div><div><br></div>')).toBe('سطر<br>ثانٍ');
    expect(sanitizeRich('<strong>ق</strong><em>م</em>')).toBe('<b>ق</b><i>م</i>');
    // A colour on an already bold word arrives on the tag itself; it is kept.
    expect(sanitizeRich('<b style="color: rgb(29, 78, 216);">جميع</b> نص')).toBe(
      '<b><span style="color:rgb(29, 78, 216)">جميع</span></b> نص'
    );
    expect(sanitizeRich('<font color="#0000ff">أزرق</font>')).toBe('<span style="color:#0000ff">أزرق</span>');
    // Bold, italic and underline written as styles (Safari) become the plain tags.
    expect(sanitizeRich('<span style="font-weight: bold; color: #c00">ب</span>')).toBe(
      '<span style="color:#c00"><b>ب</b></span>'
    );
    expect(sanitizeRich('<span style="font-style: italic; text-decoration: underline">م</span>')).toBe(
      '<span><i><u>م</u></i></span>'
    );
  });
  it('drops scripts, events, links, images and unknown styles', () => {
    const bad = sanitizeRich(
      '<img src=x onerror="alert(1)"><script>alert(2)</script><a href="javascript:x">رابط</a><b onclick="x" style="color:red">ب</b><span style="background:url(x);color:expression(x)">س</span><!-- c -->'
    );
    expect(bad).not.toMatch(/<img|<script|<a |onerror|onclick|javascript|url\(|expression/i);
    expect(bad).toContain('<b>ب</b>');
    expect(bad).toContain('رابط');
  });
  it('closes what is left open and escapes stray characters', () => {
    expect(sanitizeRich('<b>بلا إغلاق')).toBe('<b>بلا إغلاق</b>');
    expect(sanitizeRich('3 < 5 & 6 > 2')).toBe('3 &lt; 5 &amp; 6 &gt; 2');
    expect(sanitizeRich('</u>نص')).toBe('نص');
  });
  it('shows old plain text exactly as before, and gives the words alone for labels', () => {
    expect(isRich('س = 3 < 5')).toBe(false);
    expect(richHtml('سطر\nآخر <x>')).toBe('سطر<br>آخر &lt;x&gt;');
    expect(plainText('<b>ما</b> معنى <span style="color:#c00">الصمد</span>؟')).toBe('ما معنى الصمد؟');
  });
});

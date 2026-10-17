'use client';
import {useEffect} from 'react';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
// The browser's own form messages ("Please fill out this field") are in English. Every form gets Arabic ones instead,
// and the field is marked invalid for screen readers until it is corrected.
export function arabicMessage(el: Field) {
  const v = el.validity;
  const input = el as HTMLInputElement;
  if (v.valueMissing) return el instanceof HTMLSelectElement ? 'اختر من القائمة.' : 'هذا الحقل مطلوب.';
  if (v.typeMismatch) return input.type === 'email' ? 'أدخل بريدًا إلكترونيًا صحيحًا.' : 'الصيغة غير صحيحة.';
  if (v.tooShort) return `أدخل ${input.minLength} أحرف على الأقل (الآن ${input.value.length}).`;
  if (v.tooLong) return `أدخل ${input.maxLength} حرفًا على الأكثر.`;
  if (v.rangeUnderflow) return `أدخل قيمة لا تقل عن ${input.min}.`;
  if (v.rangeOverflow) return `أدخل قيمة لا تزيد على ${input.max}.`;
  if (v.stepMismatch) return 'أدخل قيمة صحيحة.';
  if (v.badInput) return input.type === 'number' ? 'أدخل رقمًا صحيحًا.' : 'القيمة غير صحيحة.';
  if (v.patternMismatch) return 'الصيغة غير صحيحة.';
  return '';
}
export function ArabicValidity() {
  useEffect(() => {
    const isField = (t: EventTarget | null): t is Field =>
      t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
    const invalid = (e: Event) => {
      if (!isField(e.target)) return;
      const el = e.target;
      // Keep a message a component set on purpose; replace only the browser's own.
      if (el.validity.customError && !el.dataset.arabicValidity) return;
      el.setCustomValidity('');
      const message = arabicMessage(el);
      if (message) {
        el.setCustomValidity(message);
        el.dataset.arabicValidity = '1';
      }
      el.setAttribute('aria-invalid', 'true');
    };
    const changed = (e: Event) => {
      if (!isField(e.target) || !e.target.dataset.arabicValidity) return;
      e.target.setCustomValidity('');
      delete e.target.dataset.arabicValidity;
      if (e.target.checkValidity()) e.target.removeAttribute('aria-invalid');
    };
    document.addEventListener('invalid', invalid, true);
    document.addEventListener('input', changed, true);
    document.addEventListener('change', changed, true);
    return () => {
      document.removeEventListener('invalid', invalid, true);
      document.removeEventListener('input', changed, true);
      document.removeEventListener('change', changed, true);
    };
  }, []);
  return null;
}

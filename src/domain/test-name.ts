// A clear default name for an exam paper or online quiz, so lists never fill with «امتحان جديد»:
// «أحياء — الأول المتوسط — اختبار تشرين الثاني». The teacher can change it before saving.
export function suggestTestName(
  parts: {subject?: string | null; className?: string | null; kind: 'اختبار' | 'امتحان'},
  now = new Date()
) {
  const month = new Intl.DateTimeFormat('ar-IQ', {month: 'long'}).format(now);
  return [parts.subject?.trim(), parts.className?.trim(), `${parts.kind} ${month}`].filter(Boolean).join(' — ');
}

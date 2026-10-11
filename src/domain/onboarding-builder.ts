// Helpers for the onboarding form: items are added one by one (or pasted as a list) with immediate, specific feedback.
export const normalizeName = (value: string) => value.normalize('NFC').replace(/\s+/g, ' ').trim();
const nameKey = (value: string) => normalizeName(value).toLocaleLowerCase('ar');

export type ListRules = {label: string; min: number; max: number; limit: number};
export const subjectRules: ListRules = {label: 'المادة', min: 2, max: 100, limit: 30};
export const classRules: ListRules = {label: 'الصف', min: 2, max: 100, limit: 30};
export const sectionRules: ListRules = {label: 'الشعبة', min: 1, max: 100, limit: 15};
export const departmentRules: ListRules = {label: 'القسم', min: 2, max: 60, limit: 40};

// Accepts one name or several separated by commas (Arabic or English) or new lines.
export function addNames(list: string[], input: string, rules: ListRules): {list: string[]; error: string} {
  const names = input
    .split(/[,،\n]/)
    .map(normalizeName)
    .filter(Boolean);
  if (!names.length) return {list, error: `اكتب اسم ${rules.label} أولًا.`};
  const next = [...list];
  for (const name of names) {
    if (name.length < rules.min)
      return {
        list,
        error: `اسم ${rules.label} «${name}» قصير؛ يجب أن يكون ${rules.min === 1 ? 'حرفًا' : 'حرفين'} على الأقل.`,
      };
    if (name.length > rules.max) return {list, error: `اسم ${rules.label} أطول من ${rules.max} حرف.`};
    if (next.some(existing => nameKey(existing) === nameKey(name))) return {list, error: `«${name}» مضاف بالفعل.`};
    if (next.length >= rules.limit) return {list, error: `الحد الأقصى ${rules.limit}.`};
    next.push(name);
  }
  return {list: next, error: ''};
}

export type ClassDraft = {name: string; sections: string[]; subjects: string[]};

// Workspace subjects: every class's subjects once, in first-seen order.
export const allSubjects = (classes: ClassDraft[]) => [...new Set(classes.flatMap(c => c.subjects))];

// Iraqi school year: starts in September. Before August, the current school year began last September.
export function defaultSchoolYear(today = new Date()) {
  const start = today.getMonth() >= 7 ? today.getFullYear() : today.getFullYear() - 1;
  return {yearName: `${start}–${start + 1}`, startsOn: `${start}-09-01`, endsOn: `${start + 1}-06-30`};
}

export type AcademicDraft = {
  yearName: string;
  startsOn: string;
  endsOn: string;
  passingScore: string;
  subjects: string[];
  classes: ClassDraft[];
};
export type AcademicErrors = Partial<
  Record<'yearName' | 'startsOn' | 'endsOn' | 'passingScore' | 'subjects' | 'classes', string>
>;
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

export function academicErrors(d: AcademicDraft): AcademicErrors {
  const errors: AcademicErrors = {};
  const year = normalizeName(d.yearName);
  if (year.length < 2 || year.length > 100) errors.yearName = 'اكتب اسم السنة، مثل: 2026–2027.';
  if (!isDate(d.startsOn)) errors.startsOn = 'اختر تاريخ بداية السنة.';
  if (!isDate(d.endsOn)) errors.endsOn = 'اختر تاريخ نهاية السنة.';
  else if (isDate(d.startsOn) && d.endsOn <= d.startsOn) errors.endsOn = 'تاريخ النهاية يجب أن يكون بعد تاريخ البداية.';
  const score = Number(d.passingScore);
  if (d.passingScore.trim() === '' || !Number.isFinite(score) || score < 0 || score > 100)
    errors.passingScore = 'درجة النجاح رقم من 0 إلى 100.';
  if (!d.subjects.length) errors.subjects = 'أضف مادة واحدة على الأقل لأحد الصفوف.';
  else if (d.subjects.length > 60) errors.subjects = 'مجموع المواد أكثر من 60؛ احذف ما لا تدرّسه.';
  if (!d.classes.length) errors.classes = 'أضف صفًا واحدًا على الأقل.';
  else if (d.classes.some(c => !c.sections.length))
    errors.classes = `أضف شعبة واحدة على الأقل للصف «${d.classes.find(c => !c.sections.length)!.name}».`;
  else if (d.classes.some(c => !c.subjects.length))
    errors.subjects = `اختر مادة واحدة على الأقل تدرّسها في «${d.classes.find(c => !c.subjects.length)!.name}».`;
  return errors;
}

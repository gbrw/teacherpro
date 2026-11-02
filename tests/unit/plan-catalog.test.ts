import {it, expect} from 'vitest';
import {stackingWarnings, tierSaveSchema, type CatalogTier} from '@/domain/plan-catalog';
import {featureKeys, featureNames} from '@/domain/billing';

const all = Object.fromEntries(featureKeys.map(k => [k, true]));
const card = (
  tier: CatalogTier['tier'],
  name: string,
  sections: number,
  price: number | null,
  features = all
): CatalogTier => ({
  tier,
  name,
  tagline: '',
  highlight: false,
  version: 1,
  maxSections: sections,
  periods: price ? {'1': {price, published: true}} : {},
  features,
  limits: {},
  schools: 0,
});
it('warns when a higher plan has less than the one below it, and is quiet when the plans stack', () => {
  const ok = [
    card('free', 'المجانية', 10, null, {grades: false}),
    card('grades', 'الدرجات', 15, 5000),
    card('exams', 'الامتحانات', 20, 7000),
    card('pro', 'الشاملة', 30, 12000),
  ];
  expect(stackingWarnings(ok, featureNames)).toEqual([]);
  const bad = [card('grades', 'الدرجات', 15, 5000), card('exams', 'الامتحانات', 12, 4000, {...all, grades: false})];
  const w = stackingWarnings(bad, featureNames);
  expect(w).toHaveLength(3);
  expect(w[0]).toContain('الدرجات والمعدلات والكشوف');
});
it('the save command needs prices for paid plans only, a reason, and no « · شهري» in the name', () => {
  const base = {
    operationId: crypto.randomUUID(),
    baseVersion: 3,
    tagline: '',
    highlight: false,
    maxSections: 10,
    features: Object.fromEntries(featureKeys.map(k => [k, false])),
    limits: {max_students: 100, max_classes: 10, max_academic_years: 5},
    reason: 'سبب التعديل',
  };
  expect(tierSaveSchema.safeParse({...base, tier: 'free', name: 'المجانية', periods: {}}).success).toBe(true);
  expect(tierSaveSchema.safeParse({...base, tier: 'grades', name: 'الدرجات', periods: {}}).success).toBe(false);
  expect(
    tierSaveSchema.safeParse({
      ...base,
      tier: 'grades',
      name: 'الدرجات',
      periods: {'1': {price: 5000, published: true}, '12': {price: 45000, published: false}},
    }).success
  ).toBe(true);
  expect(tierSaveSchema.safeParse({...base, tier: 'free', name: 'المجانية · شهري', periods: {}}).success).toBe(false);
  expect(tierSaveSchema.safeParse({...base, tier: 'free', name: 'المجانية', periods: {}, reason: 'قصير'}).success).toBe(
    false
  );
});

import {describe, it, expect} from 'vitest';
import {academicCommandSchema, requireAcademicAction, type AcademicCommand} from '@/domain/academic';
import {createDemoAcademic} from '@/demo/academic-fixtures';
import {applyDemoAcademic} from '@/demo/academic-reducer';
function command(state: ReturnType<typeof createDemoAcademic>, extra: Record<string, unknown>) {
  return academicCommandSchema.parse({
    operationId: crypto.randomUUID(),
    workspaceId: state.workspace.id,
    workspaceVersion: state.workspace.version,
    ...extra,
  });
}
describe('academic rules and local demo', () => {
  it('rejects invalid dates, unknown fields and short reasons', () => {
    const s = createDemoAcademic();
    expect(() =>
      command(s, {action: 'year.create', name: 'Bad dates', startsOn: '2027-09-01', endsOn: '2026-06-30'})
    ).toThrow();
    expect(() => command(s, {action: 'subject.create', name: 'Science', actorId: 'spoof'})).toThrow();
    expect(() => command(s, {action: 'year.reopen', targetId: s.years[1].id, baseVersion: 1, reason: 'x'})).toThrow();
  });
  it('teacher and expired subscription cannot configure', () => {
    const s = createDemoAcademic();
    const c = command(s, {action: 'subject.create', name: 'Science'});
    s.workspace.role = 'teacher';
    expect(() => requireAcademicAction(s, c)).toThrow('FORBIDDEN');
    s.workspace.role = 'owner';
    s.workspace.subscriptionStatus = 'expired';
    expect(() => requireAcademicAction(s, c)).toThrow('SUBSCRIPTION_READ_ONLY');
  });
  it('rejects stale workspace and entity versions', () => {
    const s = createDemoAcademic();
    expect(() =>
      requireAcademicAction(s, {...command(s, {action: 'subject.create', name: 'Science'}), workspaceVersion: 99})
    ).toThrow('VERSION_CONFLICT');
    expect(() =>
      requireAcademicAction(s, command(s, {action: 'year.close', targetId: s.years[0].id, baseVersion: 99}))
    ).toThrow('VERSION_CONFLICT');
  });
  it('closed years reject class and section changes', () => {
    const s = createDemoAcademic();
    const c = s.classes.find(c => c.yearId === s.years[1].id)!;
    expect(() =>
      requireAcademicAction(
        s,
        command(s, {action: 'class.update', targetId: c.id, baseVersion: c.version, name: 'New name'})
      )
    ).toThrow('YEAR_CLOSED');
    expect(() => requireAcademicAction(s, command(s, {action: 'section.create', classId: c.id, name: 'ج'}))).toThrow(
      'YEAR_CLOSED'
    );
  });
  it('switches current year without changing historical classes', () => {
    let s = createDemoAcademic();
    const old = structuredClone(s);
    s = applyDemoAcademic(s, command(s, {action: 'year.current', targetId: s.years[1].id, baseVersion: 1}));
    expect(s.years.filter(y => y.isCurrent)).toHaveLength(1);
    expect(s.classes).toEqual(old.classes);
    expect(s.sections).toEqual(old.sections);
    expect(old.workspace.version).toBe(1);
  });
  it('retains archived years in the quota and cannot archive current year', () => {
    const s = createDemoAcademic();
    s.workspace.limits.maxYears = 2;
    s.years[1].status = 'archived';
    expect(() =>
      requireAcademicAction(
        s,
        command(s, {action: 'year.create', name: '2028', startsOn: '2028-09-01', endsOn: '2029-06-30'})
      )
    ).toThrow('ENTITLEMENT_LIMIT');
    s.years[0].status = 'closed';
    expect(() =>
      requireAcademicAction(
        s,
        command(s, {action: 'year.archive', targetId: s.years[0].id, baseVersion: 1, reason: 'Archive reason'})
      )
    ).toThrow('ARCHIVE_CURRENT_YEAR');
  });
  it('requires valid subjects and removes assignments before subject archive', () => {
    let s = createDemoAcademic();
    const c = s.classes[0];
    const subject = s.subjects[0];
    expect(() =>
      requireAcademicAction(s, command(s, {action: 'subject.archive', targetId: subject.id, baseVersion: 1}))
    ).toThrow('SUBJECT_IN_USE');
    expect(() =>
      requireAcademicAction(
        s,
        command(s, {action: 'class.subjects', targetId: c.id, baseVersion: 1, subjectIds: [crypto.randomUUID()]})
      )
    ).toThrow('INVALID_SUBJECT');
    s = applyDemoAcademic(s, command(s, {action: 'class.subjects', targetId: c.id, baseVersion: 1, subjectIds: []}));
    s = applyDemoAcademic(s, command(s, {action: 'subject.archive', targetId: subject.id, baseVersion: 1}));
    expect(s.subjects[0].archived).toBe(true);
  });
  it('restores archived classes within quota and retains sections', () => {
    let s = createDemoAcademic();
    const c = s.classes[0];
    const sections = structuredClone(s.sections);
    s = applyDemoAcademic(s, command(s, {action: 'class.archive', targetId: c.id, baseVersion: 1}));
    s.workspace.limits.maxClasses = 1;
    expect(() =>
      requireAcademicAction(s, command(s, {action: 'class.restore', targetId: c.id, baseVersion: 2}))
    ).toThrow('ENTITLEMENT_LIMIT');
    s.workspace.limits.maxClasses = 10;
    s = applyDemoAcademic(s, command(s, {action: 'class.restore', targetId: c.id, baseVersion: 2}));
    expect(s.sections).toEqual(sections);
    expect(s.classes[0].archived).toBe(false);
  });
  it('reorder updates both versions and preserves other years', () => {
    let s = createDemoAcademic();
    const historic = structuredClone(s.classes[2]);
    s = applyDemoAcademic(
      s,
      command(s, {action: 'class.move', targetId: s.classes[1].id, baseVersion: 1, direction: 'up'})
    );
    expect(s.classes[0].version).toBe(2);
    expect(s.classes[1].version).toBe(2);
    expect(s.classes[2]).toEqual(historic);
  });
  it('reopening increments version and makes closed classes editable', () => {
    let s = createDemoAcademic();
    s = applyDemoAcademic(
      s,
      command(s, {action: 'year.reopen', targetId: s.years[1].id, baseVersion: 1, reason: 'Correct setup'})
    );
    const c = s.classes[2];
    expect(() =>
      requireAcademicAction(s, command(s, {action: 'class.update', targetId: c.id, baseVersion: 1, name: 'Updated'}))
    ).not.toThrow();
  });
  it('rejects forged workspace scope', () => {
    const s = createDemoAcademic();
    const c = {
      ...command(s, {action: 'subject.create', name: 'Science'}),
      workspaceId: crypto.randomUUID(),
    } as AcademicCommand;
    expect(() => requireAcademicAction(s, c)).toThrow('FORBIDDEN');
  });
});

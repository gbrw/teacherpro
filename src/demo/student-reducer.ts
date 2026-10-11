import {requireStudentAction, type StudentSnapshot, type StudentCommand, type StudentFields} from '@/domain/students';
export function applyDemoStudents(initial: StudentSnapshot, c: StudentCommand): StudentSnapshot {
  requireStudentAction(initial, c);
  const s = structuredClone(initial);
  const add = (row: StudentFields, yearId: string, classId: string, sectionId: string) => {
    const id = crypto.randomUUID();
    s.students.push({...row, id, archived: false, version: 1});
    s.enrollments.push({
      id: crypto.randomUUID(),
      studentId: id,
      yearId,
      classId,
      sectionId,
      status: 'active',
      version: 1,
    });
  };
  if (c.action === 'student.create')
    add({code: c.code, name: c.name, phone: c.phone, notes: c.notes}, c.yearId, c.classId, c.sectionId);
  if (c.action === 'students.import')
    for (const row of c.rows) {
      if (!s.students.some(r => r.code.toLocaleLowerCase() === row.code.toLocaleLowerCase()))
        add(row, c.yearId, c.classId, c.sectionId);
    }
  if (c.action === 'enrollment.create')
    s.enrollments.push({
      id: crypto.randomUUID(),
      studentId: c.studentId,
      yearId: c.yearId,
      classId: c.classId,
      sectionId: c.sectionId,
      status: 'active',
      version: 1,
    });
  if ('targetId' in c) {
    if (c.action === 'enrollment.update') {
      const row = s.enrollments.find(r => r.id === c.targetId)!;
      Object.assign(row, {classId: c.classId, sectionId: c.sectionId, status: c.status, version: row.version + 1});
    } else {
      const row = s.students.find(r => r.id === c.targetId)!;
      if (c.action === 'student.update')
        Object.assign(row, {name: c.name, code: c.code, phone: c.phone, notes: c.notes});
      else row.archived = c.action === 'student.archive';
      row.version++;
    }
  }
  s.academic.workspace.version++;
  return s;
}

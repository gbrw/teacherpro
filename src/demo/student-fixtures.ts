import {createDemoAcademic} from './academic-fixtures';
import type {StudentSnapshot} from '@/domain/students';
export function createDemoStudents(): StudentSnapshot {
  const academic = createDemoAcademic();
  const names = ['علي حسن', 'زينب أحمد', 'محمد كريم', 'نور حسين', 'حيدر عباس', 'مريم فاضل', 'يوسف سعد', 'فاطمة سالم'];
  const students = names.map((name, i) => ({
    id: `20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    code: `ST-${String(i + 1).padStart(3, '0')}`,
    name,
    phone: '',
    notes: 'بيانات وهمية للتجربة',
    archived: false,
    version: 1,
  }));
  const enrollments = students.map((r, i) => ({
    id: `30000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    studentId: r.id,
    yearId: academic.years[0].id,
    classId: academic.classes[i < 4 ? 0 : 1].id,
    sectionId: academic.sections[i < 4 ? i % 2 : 0].id,
    status: 'active' as const,
    version: 1,
  }));
  const secondSection = {
    ...academic.sections[0],
    id: '40000000-0000-4000-8000-000000000001',
    classId: academic.classes[1].id,
  };
  academic.sections.push(secondSection);
  enrollments.forEach((e, i) => {
    if (i >= 4) e.sectionId = secondSection.id;
  });
  enrollments.push({
    id: '30000000-0000-4000-8000-000000000099',
    studentId: students[0].id,
    yearId: academic.years[1].id,
    classId: academic.classes[2].id,
    sectionId: academic.sections[2].id,
    status: 'active',
    version: 1,
  });
  return {academic, students, enrollments, maxStudents: 100};
}

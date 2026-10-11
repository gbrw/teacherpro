import {createDemoGrades} from './grade-fixtures';
import {createDemoAttendance} from './attendance-fixtures';
import type {ReportSnapshot} from '@/domain/reports';
export function createDemoReports(): ReportSnapshot {
  const grades = createDemoGrades(),
    attendance = createDemoAttendance();
  attendance.roster = grades.roster;
  return {grades, attendance};
}

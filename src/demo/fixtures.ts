export type DemoStudent = {
  id: string;
  name: string;
  score: number | null;
  attendance: 'present' | 'absent' | 'late' | 'excused' | 'leave';
};
export const demoStudents: DemoStudent[] = [
  {id: 'demo-1', name: 'محمد حسن', score: 87, attendance: 'present'},
  {id: 'demo-2', name: 'زينب أحمد', score: 95, attendance: 'present'},
  {id: 'demo-3', name: 'علي عمر', score: 72, attendance: 'late'},
  {id: 'demo-4', name: 'مريم خالد', score: 90, attendance: 'present'},
  {id: 'demo-5', name: 'حسين محمود', score: 48, attendance: 'absent'},
  {id: 'demo-6', name: 'نور إبراهيم', score: 82, attendance: 'present'},
  {id: 'demo-7', name: 'سارة يوسف', score: null, attendance: 'excused'},
  {id: 'demo-8', name: 'مصطفى سالم', score: 65, attendance: 'present'},
];

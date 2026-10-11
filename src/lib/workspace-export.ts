export const exportTables = [
  'academic_years',
  'subjects',
  'classes',
  'sections',
  'class_subjects',
  'students',
  'student_enrollments',
  'grade_books',
  'grade_columns',
  'grades',
  'attendance_sessions',
  'attendance_records',
  'promotion_batches',
  'promotion_records',
] as const;
export type WorkspaceExport = {
  format: 'teacherpro-academic-export';
  schemaVersion: 1;
  createdAt: string;
  workspaceId: string;
  workspaceVersion: number;
  workspace: Record<string, unknown>;
  demo: boolean;
  recordCounts: Record<string, number>;
  data: Record<string, Record<string, unknown>[]>;
};
export function serializeWorkspaceExport(value: WorkspaceExport): string {
  let count = 0;
  if (
    value.format !== 'teacherpro-academic-export' ||
    value.schemaVersion !== 1 ||
    value.workspace.id !== value.workspaceId ||
    Object.keys(value.data).length !== exportTables.length
  )
    throw new Error('INVALID_EXPORT');
  for (const key of exportTables) {
    const rows = value.data[key];
    if (!Array.isArray(rows) || rows.length !== value.recordCounts[key]) throw new Error('INVALID_EXPORT');
    count += rows.length;
    if (count > 100000) throw new Error('EXPORT_LIMIT');
    if (rows.some(r => r.workspace_id !== value.workspaceId)) throw new Error('INVALID_EXPORT');
  }
  const json = JSON.stringify(value, null, 2);
  if (new TextEncoder().encode(json).byteLength > 26214400) throw new Error('EXPORT_LIMIT');
  return json;
}

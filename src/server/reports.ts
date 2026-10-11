import 'server-only';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import type {ReportSnapshot} from '@/domain/reports';
// One statement gives both snapshots the same PostgreSQL MVCC view. Existing functions enforce membership and RLS.
export const getReports = (actor: string, id: string) =>
  transaction(actor, async c => {
    const {rows} = await c.query<{state: ReportSnapshot}>(
      "SELECT jsonb_build_object('grades',private.grade_snapshot($1),'attendance',private.attendance_snapshot($1)) state",
      [id]
    );
    const state = rows[0]?.state;
    if (!state?.grades || !state?.attendance) throw new AcademicError('NOT_FOUND');
    return state;
  });

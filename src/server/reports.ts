import 'server-only';
import {transaction} from './db';
import {AcademicError} from '@/domain/academic';
import type {ReportSnapshot} from '@/domain/reports';
import type {SchoolProfile} from '@/domain/school-authority';
// One statement gives both snapshots the same PostgreSQL MVCC view. Existing functions enforce membership and RLS.
export const getReports = (actor: string, id: string) =>
  transaction(actor, async c => {
    const {rows} = await c.query<{state: ReportSnapshot}>(
      "SELECT jsonb_build_object('grades',private.grade_snapshot($1),'attendance',private.attendance_snapshot($1)) state",
      [id]
    );
    const state = rows[0]?.state;
    if (!state?.grades || !state?.attendance) throw new AcademicError('NOT_FOUND');
    // The school's authority sets the official header; reports keep the ministry header if it cannot be read.
    await c.query('SAVEPOINT school_profile');
    try {
      state.school = (await c.query<{r: SchoolProfile}>('SELECT private.school_profile($1) r', [id])).rows[0].r;
      await c.query('RELEASE SAVEPOINT school_profile');
    } catch {
      await c.query('ROLLBACK TO SAVEPOINT school_profile');
    }
    return state;
  });

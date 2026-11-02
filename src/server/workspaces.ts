import 'server-only';
import {transaction} from './db';
export type WorkspaceSummary = {
  id: string;
  name: string;
  school_name: string;
  teacher_name: string;
  role: 'owner' | 'admin' | 'teacher';
  year_name: string;
  year_status: string;
  subscription_status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired';
  current_period_end: Date;
  subject_count: number;
  student_count: number;
  class_count: number;
  section_count: number;
  subjects: {id: string; name: string}[];
  // rate: present or late out of the marks taken this month (Baghdad time), null before any.
  classes: {id: string; name: string; sections: string[]; students: number; rate: number | null}[];
  // Today's daily attendance per section (Baghdad time): marks taken and absences.
  today_attendance: {section: string; total: number; absent: number}[];
  // Students with five absences or more this year, the most first (five at most).
  absence_alerts: {name: string; class_name: string; section_name: string; absent: number}[];
  // This school week (Sunday to today, Baghdad time), the current year's grades entered, and saved exams.
  week_attendance: {total: number; present: number; absent: number};
  grades_entered: number;
  exam_count: number;
};
// What every page needs to pick and title the workspace. The counts above are for the dashboard only.
export type WorkspaceRef = Pick<
  WorkspaceSummary,
  'id' | 'name' | 'school_name' | 'teacher_name' | 'role' | 'year_name' | 'subscription_status' | 'current_period_end'
>;
export async function listWorkspaceRefs(actorId: string) {
  return transaction(actorId, async client => {
    const profile = await client.query<{status: string}>('SELECT status FROM profiles WHERE id=$1', [actorId]);
    if (profile.rows[0] && profile.rows[0].status !== 'active') throw new Error('ACCOUNT_UNAVAILABLE');
    const {rows} = await client.query<WorkspaceRef>(
      `SELECT w.id,w.name,w.school_name,p.full_name AS teacher_name,m.role,y.name AS year_name,
   CASE WHEN s.current_period_end<=now() AND s.status IN ('trialing','active') THEN 'expired' ELSE s.status END AS subscription_status,s.current_period_end
   FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id AND m.profile_id=$1 AND m.status='active'
   JOIN profiles p ON p.id=m.profile_id
   LEFT JOIN academic_years y ON y.workspace_id=w.id AND y.is_current
   JOIN subscriptions s ON s.workspace_id=w.id ORDER BY w.created_at`,
      [actorId]
    );
    if (!rows.length && profile.rows.length) throw new Error('WORKSPACE_UNAVAILABLE');
    return rows;
  });
}
export async function listWorkspaces(actorId: string) {
  return transaction(actorId, async client => {
    const profile = await client.query<{status: string}>('SELECT status FROM profiles WHERE id=$1', [actorId]);
    if (profile.rows[0] && profile.rows[0].status !== 'active') throw new Error('ACCOUNT_UNAVAILABLE');
    const {rows} = await client.query<WorkspaceSummary>(
      `SELECT w.id,w.name,w.school_name,p.full_name AS teacher_name,m.role,y.name AS year_name,y.status AS year_status,
   CASE WHEN s.current_period_end<=now() AND s.status IN ('trialing','active') THEN 'expired' ELSE s.status END AS subscription_status,s.current_period_end,
   (SELECT count(*)::integer FROM subjects WHERE workspace_id=w.id AND archived_at IS NULL) AS subject_count,
   (SELECT count(*)::integer FROM student_enrollments e JOIN students st ON st.id=e.student_id AND st.workspace_id=e.workspace_id WHERE e.workspace_id=w.id AND e.academic_year_id=y.id AND e.status='active' AND st.archived_at IS NULL) AS student_count,
   (SELECT count(*)::integer FROM classes WHERE workspace_id=w.id AND academic_year_id=y.id AND archived_at IS NULL) AS class_count,
   (SELECT count(*)::integer FROM sections se JOIN classes c ON c.id=se.class_id AND c.workspace_id=se.workspace_id WHERE se.workspace_id=w.id AND se.academic_year_id=y.id AND se.archived_at IS NULL AND c.archived_at IS NULL) AS section_count,
   COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name) FROM subjects WHERE workspace_id=w.id AND archived_at IS NULL),'[]') AS subjects,
   COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'sections',(SELECT COALESCE(jsonb_agg(se.name ORDER BY se.sort_order),'[]') FROM sections se WHERE se.class_id=c.id AND se.workspace_id=w.id AND se.academic_year_id=y.id AND se.archived_at IS NULL),
     'students',(SELECT count(*) FROM student_enrollments e JOIN students st ON st.id=e.student_id AND st.workspace_id=e.workspace_id WHERE e.workspace_id=w.id AND e.class_id=c.id AND e.status='active' AND st.archived_at IS NULL),
     'rate',(SELECT round(100.0*count(*) FILTER (WHERE r.status IN ('present','late'))/NULLIF(count(r.status),0))::integer
       FROM attendance_records r JOIN attendance_sessions se ON se.id=r.session_id AND se.workspace_id=r.workspace_id
       WHERE r.workspace_id=w.id AND r.academic_year_id=y.id AND r.class_id=c.id AND se.archived_at IS NULL
        AND se.session_date>=date_trunc('month',(now() AT TIME ZONE 'Asia/Baghdad'))::date)) ORDER BY c.sort_order) FROM classes c WHERE c.workspace_id=w.id AND c.academic_year_id=y.id AND c.archived_at IS NULL),'[]') AS classes,
   COALESCE((SELECT jsonb_agg(jsonb_build_object('section',se.section_id,'total',t.total,'absent',t.absent))
     FROM attendance_sessions se CROSS JOIN LATERAL (SELECT count(r.status)::integer AS total,count(*) FILTER (WHERE r.status='absent')::integer AS absent FROM attendance_records r WHERE r.session_id=se.id AND r.workspace_id=se.workspace_id) t
     WHERE se.workspace_id=w.id AND se.academic_year_id=y.id AND se.archived_at IS NULL AND se.subject_id IS NULL
      AND se.session_date=(now() AT TIME ZONE 'Asia/Baghdad')::date),'[]') AS today_attendance,
   COALESCE((SELECT jsonb_agg(jsonb_build_object('name',a.name,'class_name',a.class_name,'section_name',a.section_name,'absent',a.absent) ORDER BY a.absent DESC,a.name)
     FROM (SELECT st.name,c.name AS class_name,sec.name AS section_name,count(*)::integer AS absent
       FROM attendance_records r JOIN attendance_sessions se ON se.id=r.session_id AND se.workspace_id=r.workspace_id
       JOIN student_enrollments e ON e.id=r.enrollment_id AND e.workspace_id=r.workspace_id
       JOIN students st ON st.id=e.student_id AND st.workspace_id=e.workspace_id
       JOIN classes c ON c.id=e.class_id AND c.workspace_id=e.workspace_id
       JOIN sections sec ON sec.id=e.section_id AND sec.workspace_id=e.workspace_id
       WHERE r.workspace_id=w.id AND r.academic_year_id=y.id AND r.status='absent' AND se.archived_at IS NULL
        AND e.status='active' AND st.archived_at IS NULL
       GROUP BY e.id,st.name,c.name,sec.name HAVING count(*)>=5 ORDER BY count(*) DESC,st.name LIMIT 5) a),'[]') AS absence_alerts,
   (SELECT jsonb_build_object('total',count(r.status),'present',count(*) FILTER (WHERE r.status IN ('present','late')),'absent',count(*) FILTER (WHERE r.status='absent'))
     FROM attendance_records r JOIN attendance_sessions se ON se.id=r.session_id AND se.workspace_id=r.workspace_id
     WHERE r.workspace_id=w.id AND r.academic_year_id=y.id AND se.archived_at IS NULL
      AND se.session_date BETWEEN (now() AT TIME ZONE 'Asia/Baghdad')::date-extract(dow FROM (now() AT TIME ZONE 'Asia/Baghdad')::date)::integer AND (now() AT TIME ZONE 'Asia/Baghdad')::date) AS week_attendance,
   (SELECT count(*)::integer FROM grades g WHERE g.workspace_id=w.id AND g.academic_year_id=y.id AND g.score IS NOT NULL) AS grades_entered,
   (SELECT count(*)::integer FROM exams x WHERE x.workspace_id=w.id) AS exam_count
   FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id AND m.profile_id=$1 AND m.status='active'
   JOIN profiles p ON p.id=m.profile_id
   LEFT JOIN academic_years y ON y.workspace_id=w.id AND y.is_current
   JOIN subscriptions s ON s.workspace_id=w.id ORDER BY w.created_at`,
      [actorId]
    );
    if (!rows.length && profile.rows.length) throw new Error('WORKSPACE_UNAVAILABLE');
    return rows;
  });
}

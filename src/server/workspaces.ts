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
  classes: {id: string; name: string; sections: string[]}[];
};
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
   COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'sections',(SELECT COALESCE(jsonb_agg(se.name ORDER BY se.sort_order),'[]') FROM sections se WHERE se.class_id=c.id AND se.workspace_id=w.id AND se.academic_year_id=y.id AND se.archived_at IS NULL)) ORDER BY c.sort_order) FROM classes c WHERE c.workspace_id=w.id AND c.academic_year_id=y.id AND c.archived_at IS NULL),'[]') AS classes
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

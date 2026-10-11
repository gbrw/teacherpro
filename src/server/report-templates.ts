import 'server-only';
import {transaction} from './db';
import {reportKinds, type ReportOptions} from '@/domain/reports';
import {reportTemplateSchema, type ReportTemplate, type ReportTemplates} from '@/domain/report-layout';
// RLS limits rows to workspaces the actor belongs to. A stored template that no longer matches the schema is ignored.
export const getReportTemplates = (actor: string, id: string) =>
  transaction(actor, async c => {
    const {rows} = await c.query<{kind: ReportOptions['kind']; config: unknown}>(
      'SELECT kind,config FROM report_templates WHERE workspace_id=$1',
      [id]
    );
    const templates: ReportTemplates = {};
    for (const row of rows) {
      const parsed = reportTemplateSchema.safeParse(row.config);
      if (parsed.success && reportKinds.includes(row.kind)) templates[row.kind] = parsed.data;
    }
    return templates;
  });
export const saveReportTemplate = (
  actor: string,
  workspaceId: string,
  kind: ReportOptions['kind'],
  template: ReportTemplate | null
) =>
  transaction(actor, async c => {
    await c.query('SELECT private.report_template_save($1::jsonb)', [JSON.stringify({workspaceId, kind, template})]);
  });

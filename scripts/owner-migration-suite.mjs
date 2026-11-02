import {PGlite} from '@electric-sql/pglite';
import {readFile, readdir} from 'node:fs/promises';
// Hosted owners (Neon) are not superusers: every ownership change, grant and RLS write must work through explicit role membership.
export async function ownerMigrationSuite() {
  const db = new PGlite();
  let count = 0;
  try {
    await db.exec(
      'CREATE ROLE migrator LOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS;ALTER DATABASE postgres OWNER TO migrator;SET SESSION AUTHORIZATION migrator;'
    );
    for (const name of (await readdir(new URL('../db/migrations/', import.meta.url)))
      .filter(f => f.endsWith('.sql'))
      .sort()) {
      await db.exec('BEGIN');
      try {
        await db.exec(await readFile(new URL(`../db/migrations/${name}`, import.meta.url), 'utf8'));
        await db.exec('COMMIT');
      } catch (error) {
        await db.exec('ROLLBACK');
        throw new Error(`${name}: ${error.message}`);
      }
      count++;
    }
    const {rows} = await db.query(
      "SELECT count(*)::int n FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid JOIN pg_roles u ON u.oid=m.member WHERE u.rolname='migrator' AND r.rolname LIKE 'teacherpro_%' AND (m.inherit_option OR m.set_option)"
    );
    if (rows[0].n !== 0) throw new Error('MIGRATOR_KEEPS_HELPER_ROLE_MEMBERSHIP');
    const plans = await db.query(
      "SELECT count(*)::int n FROM subscription_plans p WHERE NOT EXISTS(SELECT 1 FROM plan_features f WHERE f.plan_id=p.id AND f.feature_key='backup_export' AND f.enabled)"
    );
    if (plans.rows[0].n !== 0) throw new Error('BACKUP_EXPORT_NOT_ENABLED_FOR_ALL_PLANS');
    // Row-level security is forced on the admin roles, so the permission updates must really have reached the rows.
    await db.exec('BEGIN;GRANT teacherpro_bootstrap TO CURRENT_USER;');
    const roles = await db.query(
      "SELECT code,permissions p FROM platform_admin_roles WHERE code IN('operator','support')"
    );
    // Plan values too (0054 then 0055): EXAMS includes grades and each plan has its own section limit.
    const tiers = (
      await db.query(
        "SELECT p.code,p.max_sections m,(SELECT f.enabled FROM plan_features f WHERE f.plan_id=p.id AND f.feature_key='grades') g FROM subscription_plans p WHERE p.code IN('free','grades_1m','exams_1m','pro_12m')"
      )
    ).rows;
    const tier = Object.fromEntries(tiers.map(r => [r.code, r]));
    if (tier.free?.m !== 10 || tier.grades_1m?.m !== 15 || tier.exams_1m?.m !== 20 || tier.pro_12m?.m !== 30)
      throw new Error('PLAN_SECTION_LIMITS_NOT_SET');
    if (tier.exams_1m?.g !== true) throw new Error('EXAMS_WITHOUT_GRADES');
    const tagline = (await db.query("SELECT tagline FROM subscription_plans WHERE code='grades_1m'")).rows[0]?.tagline;
    if (!tagline) throw new Error('PLAN_TAGLINES_NOT_SET');
    await db.exec('REVOKE teacherpro_bootstrap FROM CURRENT_USER;COMMIT;');
    const perms = Object.fromEntries(roles.rows.map(r => [r.code, r.p]));
    if (!perms.operator?.includes('feedback.moderate') || !perms.operator?.includes('support.tickets'))
      throw new Error('OPERATOR_MISSING_FEEDBACK_PERMISSIONS');
    if (!perms.support?.includes('support.tickets') || perms.support?.includes('feedback.moderate'))
      throw new Error('SUPPORT_FEEDBACK_PERMISSIONS_WRONG');
  } finally {
    await db.close();
  }
  console.log(
    `${count} migrations applied by a non-superuser owner without lingering helper memberships; backup export enabled for every plan; plans stack with their own section limits.`
  );
}

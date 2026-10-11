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
  } finally {
    await db.close();
  }
  console.log(
    `${count} migrations applied by a non-superuser owner without lingering helper memberships; backup export enabled for every plan.`
  );
}

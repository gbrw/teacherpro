import pg from 'pg';
import {securitySuite} from './security-suite.mjs';
import {academicSuite} from './academic-suite.mjs';
import {studentSuite} from './student-suite.mjs';
import {gradeSuite} from './grade-suite.mjs';
import {attendanceSuite} from './attendance-suite.mjs';
import {promotionSuite} from './promotion-suite.mjs';
import {reportSuite} from './report-suite.mjs';
import {billingSuite} from './billing-suite.mjs';
import {adminSuite} from './admin-suite.mjs';
import {subscriptionPolicySuite} from './subscription-policy-suite.mjs';
import {exportSuite} from './export-suite.mjs';
import {settingsSuite} from './settings-suite.mjs';
const url = process.env.TEST_DATABASE_URL;
if (!url || url === process.env.DATABASE_URL || url === process.env.MIGRATION_DATABASE_URL)
  throw new Error('A NEW DEDICATED test database owner URL is required; never use staging/production URLs.');
const target = new URL(url);
if (!target.pathname.endsWith('_test')) throw new Error('The isolated test database name must end with _test.');
for (const other of [process.env.DATABASE_URL, process.env.MIGRATION_DATABASE_URL].filter(Boolean)) {
  const protectedTarget = new URL(other);
  if (target.hostname === protectedTarget.hostname && target.pathname === protectedTarget.pathname)
    throw new Error('Test target matches a protected database.');
}
const client = new pg.Client({connectionString: url});
await client.connect();
try {
  const {rows} = await client.query(
    "SELECT EXISTS(SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p')) OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname LIKE 'teacherpro_%') AS populated"
  );
  if (rows[0].populated)
    throw new Error('Use an empty isolated PostgreSQL instance/Neon branch without TeacherPro tables or roles.');
  await securitySuite({exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params)});
  await academicSuite({exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params)});
  await studentSuite({exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params)});
  await gradeSuite({exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params)});
  await attendanceSuite({exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params)});
  await promotionSuite({exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params)});
  await reportSuite({exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params)});
  await billingSuite({exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params)});
  await adminSuite({exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params)});
  await subscriptionPolicySuite({exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params)});
  await exportSuite({exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params)});
  await settingsSuite({exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params)});
} finally {
  await client.end();
}

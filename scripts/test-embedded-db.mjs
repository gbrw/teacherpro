import {PGlite} from '@electric-sql/pglite';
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
import {membersSuite} from './members-suite.mjs';
import {erasureSuite} from './erasure-suite.mjs';
import {stageSuite} from './stage-suite.mjs';
import {examSuite} from './exam-suite.mjs';
import {deleteSuite} from './delete-suite.mjs';
import {rolloverSuite} from './rollover-suite.mjs';
import {filesSuite} from './files-suite.mjs';
import {ownerMigrationSuite} from './owner-migration-suite.mjs';
const db = new PGlite();
try {
  await securitySuite(db);
  await academicSuite(db);
  await studentSuite(db);
  await gradeSuite(db);
  await attendanceSuite(db);
  await promotionSuite(db);
  await reportSuite(db);
  await billingSuite(db);
  await adminSuite(db);
  await subscriptionPolicySuite(db);
  await exportSuite(db);
  await settingsSuite(db);
  await membersSuite(db);
  await erasureSuite(db);
  await stageSuite(db);
  await examSuite(db);
  await deleteSuite(db);
  await rolloverSuite(db);
  await filesSuite(db);
  await ownerMigrationSuite();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.close();
}

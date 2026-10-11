import {loadEnvFile} from 'node:process';
import {existsSync} from 'node:fs';
import {deploymentChecks} from '../src/lib/deployment-checks.ts';
if (existsSync('.env.local')) loadEnvFile('.env.local');
const args = process.argv.slice(2);
if (args.some(a => !['--production'].includes(a))) throw new Error('Usage: check-setup [--production]');
const result = deploymentChecks(process.env, args.includes('--production') ? 'production' : 'local');
for (const c of result.checks) console.log(`${c.ok ? 'PASS' : 'MISSING_OR_INVALID'} ${c.key}`);
console.log(
  result.ready
    ? 'Environment configuration checks pass. Hosted connectivity/auth/deployment are not verified.'
    : 'Service setup is incomplete. Configure missing values locally; no secret values were printed.'
);
if (!result.ready) process.exitCode = 1;

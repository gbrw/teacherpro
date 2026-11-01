import {it, expect} from 'vitest';
import {adminCommandSchema, adminQuerySchema, requireAdminPermission, actionPermission} from '@/domain/admin';
import {createDemoAdmin, demoAdminSnapshot, mutateDemoAdmin} from '@/demo/admin-fixtures';
const now = '2026-10-09T10:00:00Z';
function stop() {
  const data = createDemoAdmin();
  return {
    data,
    cmd: {
      action: 'user.status' as const,
      operationId: crypto.randomUUID(),
      targetId: data.users[1].id,
      baseVersion: 1,
      status: 'suspended' as const,
      reason: 'بلاغ دعم موثّق',
      confirmed: true as const,
    },
  };
}
it('strict admin commands require confirmation, reason and versions without actor/role claims', () => {
  const {cmd} = stop();
  expect(adminCommandSchema.safeParse(cmd).success).toBe(true);
  for (const patch of [
    {confirmed: false},
    {reason: 'x'},
    {baseVersion: 0},
    {actorId: crypto.randomUUID()},
    {permissions: ['plans.write']},
    {status: 'deleted'},
  ])
    expect(adminCommandSchema.safeParse({...cmd, ...patch}).success).toBe(false);
});
it('administrative queries are bounded and whitelist tabs and filters', () => {
  expect(adminQuerySchema.parse({})).toEqual({tab: 'overview', page: 1, q: '', filter: ''});
  for (const input of [{tab: 'grades'}, {page: 0}, {page: 10001}, {q: 'x'.repeat(81)}, {actorId: crypto.randomUUID()}])
    expect(adminQuerySchema.safeParse(input).success).toBe(false);
});
it('read permissions never imply write permissions', () => {
  expect(() => requireAdminPermission(['users.read'], 'users.suspend')).toThrow('FORBIDDEN');
  expect(actionPermission['trial.extend']).toBe('trials.extend');
  const {data, cmd} = stop();
  data.identity.permissions = ['users.read'];
  expect(() => mutateDemoAdmin(data, cmd, now)).toThrow('FORBIDDEN');
});
it('local suspension preserves workspace usage and idempotent audit receipts', () => {
  const {data, cmd} = stop();
  const next = mutateDemoAdmin(data, cmd, now);
  expect(next.users[1].status).toBe('suspended');
  expect(next.workspaces).toEqual(data.workspaces);
  expect(next.audit).toHaveLength(1);
  expect(next.audit[0].metadata.before).toMatchObject({status: 'active'});
  expect(mutateDemoAdmin(next, cmd, now)).toBe(next);
  expect(() => mutateDemoAdmin(next, {...cmd, reason: 'سبب جديد مختلف'}, now)).toThrow('OPERATION_CONFLICT');
  expect(data.users[1].status).toBe('active');
});
it('stale versions and central self-suspension are denied', () => {
  const {data, cmd} = stop();
  expect(() => mutateDemoAdmin(data, {...cmd, baseVersion: 99}, now)).toThrow('VERSION_CONFLICT');
  expect(() => mutateDemoAdmin(data, {...cmd, targetId: data.identity.actorId}, now)).toThrow('PROTECTED_ADMIN');
});
it('trial plan changes retain current subscription dates and explicit trial extension is bounded', () => {
  const data = createDemoAdmin(),
    plan = data.plans[0],
    base = {operationId: crypto.randomUUID(), confirmed: true as const, reason: 'مراجعة مدة التجربة'};
  const configured = mutateDemoAdmin(
    data,
    {
      ...base,
      action: 'trial.configure',
      targetId: plan.id,
      baseVersion: plan.version,
      name: plan.name,
      trialDays: 30,
      limits: plan.limits,
      features: {...plan.features, offline_mode: false},
    },
    now
  );
  expect(configured.subscriptions).toEqual(data.subscriptions);
  const sub = configured.subscriptions[0],
    extended = mutateDemoAdmin(
      configured,
      {
        ...base,
        operationId: crypto.randomUUID(),
        action: 'trial.extend',
        targetId: sub.id,
        baseVersion: sub.version,
        days: 7,
      },
      now
    );
  expect(Date.parse(extended.subscriptions[0].endsAt) - Date.parse(sub.endsAt)).toBe(7 * 86400000);
  expect(() =>
    mutateDemoAdmin(
      data,
      {...base, action: 'trial.extend', targetId: data.subscriptions[1].id, baseVersion: 1, days: 7},
      now
    )
  ).toThrow('NOT_TRIAL');
  expect(
    adminCommandSchema.safeParse({...base, action: 'trial.extend', targetId: sub.id, baseVersion: 1, days: 91}).success
  ).toBe(false);
});
it('plan edits and operational flags preserve payment receipts and require their own versions', () => {
  const data = createDemoAdmin(),
    flag = data.flags[0],
    cmd = {
      operationId: crypto.randomUUID(),
      confirmed: true as const,
      reason: 'إيقاف التسجيل مؤقتًا',
      action: 'flag.update' as const,
      targetId: flag.id,
      baseVersion: flag.version,
      enabled: false,
    };
  const next = mutateDemoAdmin(data, cmd, now);
  expect(next.flags[0].enabled).toBe(false);
  expect(next.payments).toEqual(data.payments);
  expect(next.subscriptions).toEqual(data.subscriptions);
  expect(() => mutateDemoAdmin(next, {...cmd, operationId: crypto.randomUUID()}, now)).toThrow('VERSION_CONFLICT');
});
it('local snapshots support search, empty states and metadata without student records', () => {
  const data = createDemoAdmin();
  expect(demoAdminSnapshot(data, 'users', 1, 'مريم').rows).toHaveLength(1);
  expect(demoAdminSnapshot(data, 'workspaces', 1, 'no-match').total).toBe(0);
  expect(demoAdminSnapshot(data, 'users', 2).rows).toHaveLength(0);
  expect(demoAdminSnapshot(data, 'overview', 1, '', Date.parse(now)).overview?.trialSubscriptions).toBe(1);
  expect(JSON.stringify(demoAdminSnapshot(data, 'workspaces'))).not.toContain('grades');
});
it('subscriptions and trials are found by teacher name or email and filtered by status', () => {
  const data = createDemoAdmin(),
    at = Date.parse(now);
  expect(demoAdminSnapshot(data, 'subscriptions', 1, 'AHMED@example').rows).toHaveLength(1);
  expect(demoAdminSnapshot(data, 'subscriptions', 1, 'مريم علي').rows).toHaveLength(1);
  expect(demoAdminSnapshot(data, 'subscriptions', 1, '', at, 'trialing').rows.map(r => r.id)).toEqual([
    data.subscriptions[0].id,
  ]);
  expect(demoAdminSnapshot(data, 'subscriptions', 1, '', at, 'expired').rows.map(r => r.id)).toEqual([
    data.subscriptions[1].id,
  ]);
  expect(demoAdminSnapshot(data, 'subscriptions', 1, '', at, 'active').rows).toHaveLength(0);
  const overview = demoAdminSnapshot(data, 'overview', 1, '', at).overview!;
  expect(overview.recentWorkspaces?.[0].ownerEmail).toBe('maryam@example.com');
  expect(overview.endingSoon?.every(s => Date.parse(s.endsAt) <= at + 7 * 86400000)).toBe(true);
});

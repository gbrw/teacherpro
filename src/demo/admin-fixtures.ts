import {AcademicError} from '@/domain/academic';
import {
  adminPermissions,
  operationalFlags,
  actionPermission,
  requireAdminPermission,
  type AdminCommand,
  type AdminIdentity,
  type AdminSnapshot,
  type AdminTab,
  type AdminUser,
  type AdminWorkspace,
  type AdminPlan,
  type AdminSubscription,
  type AdminPayment,
  type AdminAudit,
  type AdminFlag,
} from '@/domain/admin';
import {createDemoBilling} from './billing-fixtures';
import {addCalendarMonths} from '@/domain/subscription-policy';
export type AdminDemoData = {
  identity: AdminIdentity;
  users: AdminUser[];
  workspaces: AdminWorkspace[];
  plans: AdminPlan[];
  subscriptions: AdminSubscription[];
  payments: AdminPayment[];
  audit: AdminAudit[];
  flags: AdminFlag[];
  receipts: {operationId: string; payload: string}[];
};
const id = (n: number) => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export function createDemoAdmin(): AdminDemoData {
  const billing = createDemoBilling();
  return {
    identity: {actorId: id(1), roleName: 'مدير المنصة التجريبي', permissions: [...adminPermissions]},
    users: [
      {
        id: id(1),
        version: 1,
        name: 'مشرف تجريبي',
        status: 'active',
        createdAt: '2026-09-01T08:00:00Z',
        workspaceCount: 0,
      },
      {id: id(2), version: 1, name: 'أحمد حسن', status: 'active', createdAt: '2026-09-05T08:00:00Z', workspaceCount: 1},
      {
        id: id(3),
        version: 1,
        name: 'مريم علي',
        status: 'suspended',
        createdAt: '2026-09-10T08:00:00Z',
        workspaceCount: 1,
      },
    ],
    workspaces: [
      {
        id: id(10),
        version: 1,
        name: 'مساحة أحمد',
        schoolName: 'مدرسة المستقبل',
        ownerName: 'أحمد حسن',
        status: 'active',
        students: 42,
        classes: 3,
        years: 2,
        createdAt: '2026-09-05T08:00:00Z',
      },
      {
        id: id(11),
        version: 1,
        name: 'مساحة مريم',
        schoolName: 'مدرسة الأمل',
        ownerName: 'مريم علي',
        status: 'suspended',
        students: 18,
        classes: 2,
        years: 1,
        createdAt: '2026-09-10T08:00:00Z',
      },
    ],
    plans: [
      {
        id: id(20),
        version: 1,
        code: 'trial',
        name: 'تجربة مجانية · 3 أشهر',
        priceIqd: null,
        periodMonths: null,
        trialDays: 90,
        published: false,
        active: true,
        features: billing.subscription.entitlements.features,
        limits: {max_students: 100, max_classes: 5, max_academic_years: 4},
      },
      ...billing.plans.map((p, i) => ({
        ...p,
        id: id(21 + i),
        version: 1,
        active: true,
        published: true,
        trialDays: 1,
        limits: p.limits as AdminPlan['limits'],
      })),
    ],
    subscriptions: [
      {
        id: id(30),
        version: 1,
        workspaceId: id(10),
        workspaceName: 'مساحة أحمد',
        planCode: 'trial',
        planName: 'تجربة مجانية · 3 أشهر',
        status: 'trialing',
        endsAt: '2026-10-20T08:00:00Z',
      },
      {
        id: id(31),
        version: 1,
        workspaceId: id(11),
        workspaceName: 'مساحة مريم',
        planCode: 'demo_basic',
        planName: 'أساسية تجريبية',
        status: 'expired',
        endsAt: '2026-10-01T08:00:00Z',
      },
    ],
    payments: [
      {
        id: id(40),
        version: 1,
        workspaceName: 'مساحة مريم',
        planName: 'أساسية تجريبية',
        amountIqd: 10000,
        status: 'verified',
        environment: 'test',
        createdAt: '2026-09-20T08:00:00Z',
        verifiedAt: '2026-09-20T08:01:00Z',
      },
    ],
    audit: [],
    flags: operationalFlags.map((key, i) => ({id: id(50 + i), version: 1, key, enabled: true})),
    receipts: [],
  };
}
export function demoAdminSnapshot(
  data: AdminDemoData,
  tab: AdminTab,
  page = 1,
  q = '',
  now = Date.now()
): AdminSnapshot {
  const rows = tab === 'overview' || tab === 'support' ? [] : data[tab];
  const filtered = rows.filter(r =>
    Object.entries(r)
      .filter(([key]) => ['name', 'schoolName', 'workspaceName', 'code', 'key', 'action', 'reason'].includes(key))
      .some(([, v]) => String(v).toLocaleLowerCase().includes(q.toLocaleLowerCase()))
  );
  return {
    identity: data.identity,
    tab,
    page,
    total: filtered.length,
    rows: filtered.slice((page - 1) * 25, page * 25),
    overview:
      tab === 'overview'
        ? {
            users: data.users.length,
            workspaces: data.workspaces.length,
            suspendedUsers: data.users.filter(u => u.status === 'suspended').length,
            suspendedWorkspaces: data.workspaces.filter(w => w.status === 'suspended').length,
            activeSubscriptions: data.subscriptions.filter(s => s.status === 'active' && Date.parse(s.endsAt) > now)
              .length,
            trialSubscriptions: data.subscriptions.filter(s => s.status === 'trialing' && Date.parse(s.endsAt) > now)
              .length,
            expiredSubscriptions: data.subscriptions.filter(s => s.status === 'expired' || Date.parse(s.endsAt) <= now)
              .length,
            testCheckouts: data.payments.length,
          }
        : null,
    support:
      tab === 'support' ? {runtimeRole: 'teacherpro_app', livePaymentsEnabled: false, servicesConfigured: false} : null,
  };
}
export function mutateDemoAdmin(data: AdminDemoData, cmd: AdminCommand, now: string): AdminDemoData {
  requireAdminPermission(data.identity.permissions, actionPermission[cmd.action]);
  const payload = JSON.stringify(cmd),
    receipt = data.receipts.find(r => r.operationId === cmd.operationId);
  if (receipt) {
    if (receipt.payload !== payload) throw new AcademicError('OPERATION_CONFLICT');
    return data;
  }
  const next = structuredClone(data);
  let before: unknown = null,
    after: unknown = null,
    targetId = '',
    targetType = '';
  function target<T extends {id: string; version: number}>(rows: T[]): T {
    if (!('targetId' in cmd)) throw new AcademicError('INVALID_INPUT');
    const r = rows.find(r => r.id === cmd.targetId);
    if (!r) throw new AcademicError('NOT_FOUND');
    if (r.version !== cmd.baseVersion) throw new AcademicError('VERSION_CONFLICT');
    targetId = r.id;
    before = structuredClone(r);
    return r;
  }
  if (cmd.action === 'user.status') {
    const r = target(next.users);
    if (r.id === next.identity.actorId) throw new AcademicError('PROTECTED_ADMIN');
    if (!['active', 'suspended'].includes(r.status)) throw new AcademicError('INVALID_TRANSITION');
    if (r.status === cmd.status) throw new AcademicError('NO_CHANGE');
    r.status = cmd.status;
    r.version++;
    after = r;
    targetType = 'profile';
  } else if (cmd.action === 'workspace.status') {
    const r = target(next.workspaces);
    if (!['active', 'suspended'].includes(r.status)) throw new AcademicError('INVALID_TRANSITION');
    if (r.status === cmd.status) throw new AcademicError('NO_CHANGE');
    r.status = cmd.status;
    r.version++;
    after = r;
    targetType = 'workspace';
  } else if (cmd.action === 'plan.create') {
    if (next.plans.some(p => p.code === cmd.config.code)) throw new AcademicError('DUPLICATE_CODE');
    const r = {...cmd.config, id: crypto.randomUUID(), version: 1, active: true, trialDays: 1};
    next.plans.push(r);
    targetId = r.id;
    after = r;
    targetType = 'plan';
  } else if (cmd.action === 'plan.update') {
    const r = target(next.plans);
    if (r.code === 'trial' || r.code !== cmd.config.code) throw new AcademicError('INVALID_INPUT');
    Object.assign(r, cmd.config, {version: r.version + 1});
    after = r;
    targetType = 'plan';
  } else if (cmd.action === 'trial.configure') {
    const r = target(next.plans);
    if (r.code !== 'trial' || Object.values(cmd.limits).some(v => v < 1)) throw new AcademicError('INVALID_INPUT');
    Object.assign(r, {
      name: cmd.name,
      trialDays: cmd.trialDays,
      features: cmd.features,
      limits: cmd.limits,
      version: r.version + 1,
    });
    after = r;
    targetType = 'plan';
  } else if (cmd.action === 'trial.extend') {
    const r = target(next.subscriptions),
      workspace = next.workspaces.find(w => w.id === r.workspaceId);
    if (r.planCode !== 'trial' || !['trialing', 'expired'].includes(r.status)) throw new AcademicError('NOT_TRIAL');
    if (workspace?.status !== 'active') throw new AcademicError('INVALID_TRANSITION');
    const ends = Math.max(Date.parse(r.endsAt), Date.parse(now)) + cmd.days * 86400000;
    if (ends > Date.parse(now) + 365 * 86400000) throw new AcademicError('TRIAL_EXTENSION_LIMIT');
    r.endsAt = new Date(ends).toISOString();
    r.status = 'trialing';
    r.version++;
    workspace.version++;
    after = r;
    targetType = 'subscription';
  } else if (cmd.action === 'workspace.erase') {
    const r = target(next.workspaces);
    if (r.status !== 'suspended') throw new AcademicError('INVALID_TRANSITION');
    if (cmd.confirmName !== r.name) throw new AcademicError('INVALID_INPUT');
    Object.assign(r, {
      name: 'مساحة محذوفة',
      schoolName: 'محذوفة',
      ownerName: 'مستخدم محذوف',
      status: 'archived',
      version: r.version + 1,
    });
    after = {status: 'archived'};
    targetType = 'workspace';
  } else if (cmd.action === 'subscription.activate') {
    const r = target(next.subscriptions),
      workspace = next.workspaces.find(w => w.id === r.workspaceId),
      plan = next.plans.find(
        p => p.id === cmd.planId && p.active && p.code !== 'trial' && p.priceIqd !== null && p.periodMonths !== null
      );
    if (!plan) throw new AcademicError('PLAN_UNAVAILABLE');
    if (workspace?.status !== 'active') throw new AcademicError('INVALID_TRANSITION');
    const start = ['active', 'trialing'].includes(r.status) && Date.parse(r.endsAt) > Date.parse(now) ? r.endsAt : now;
    Object.assign(r, {
      status: 'active',
      planCode: plan.code,
      planName: plan.name,
      endsAt: addCalendarMonths(new Date(start), plan.periodMonths!).toISOString(),
      version: r.version + 1,
    });
    workspace.version++;
    after = {...r, amountIqd: plan.priceIqd, paymentMethod: cmd.paymentMethod, paymentReference: cmd.paymentReference};
    targetType = 'subscription';
  } else {
    const r = target(next.flags);
    if (r.enabled === cmd.enabled) throw new AcademicError('NO_CHANGE');
    r.enabled = cmd.enabled;
    r.version++;
    after = r;
    targetType = 'flag';
  }
  next.audit.unshift({
    id: crypto.randomUUID(),
    version: 1,
    actorName: 'مشرف تجريبي',
    action: cmd.action,
    targetType,
    targetId,
    operationId: cmd.operationId,
    reason: cmd.reason,
    createdAt: now,
    metadata: {before, after},
  });
  next.receipts.push({operationId: cmd.operationId, payload});
  return next;
}

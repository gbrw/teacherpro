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
  type AdminFilter,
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
        email: 'admin@example.com',
        status: 'active',
        createdAt: '2026-09-01T08:00:00Z',
        workspaceCount: 0,
      },
      {
        id: id(2),
        version: 1,
        name: 'أحمد حسن',
        email: 'ahmed@example.com',
        status: 'active',
        createdAt: '2026-09-05T08:00:00Z',
        workspaceCount: 1,
      },
      {
        id: id(3),
        version: 1,
        name: 'مريم علي',
        email: 'maryam@example.com',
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
        ownerEmail: 'ahmed@example.com',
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
        ownerEmail: 'maryam@example.com',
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
        name: 'تجربة مجانية · 30 يومًا',
        priceIqd: null,
        periodMonths: null,
        trialDays: 30,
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
        schoolName: 'مدرسة المستقبل',
        ownerName: 'أحمد حسن',
        ownerEmail: 'ahmed@example.com',
        planCode: 'trial',
        planName: 'تجربة مجانية · 30 يومًا',
        status: 'trialing',
        endsAt: new Date(Date.now() + 20 * 86400000).toISOString(),
      },
      {
        id: id(31),
        version: 1,
        workspaceId: id(11),
        workspaceName: 'مساحة مريم',
        schoolName: 'مدرسة الأمل',
        ownerName: 'مريم علي',
        ownerEmail: 'maryam@example.com',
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
        schoolName: 'مدرسة الأمل',
        ownerName: 'مريم علي',
        ownerEmail: 'maryam@example.com',
        planName: 'أساسية تجريبية',
        amountIqd: 10000,
        paymentMethod: 'zain_cash',
        paymentReference: 'ZC-2026-0920',
        recordedBy: 'مشرف تجريبي',
        status: 'verified',
        environment: 'manual',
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
  now = Date.now(),
  filter: AdminFilter = ''
): AdminSnapshot {
  const week = 7 * 86400000,
    live = (s: AdminSubscription) => ['active', 'trialing'].includes(s.status) && Date.parse(s.endsAt) > now,
    ending = (s: AdminSubscription) => live(s) && Date.parse(s.endsAt) <= now + week;
  const rows = tab === 'overview' || tab === 'support' ? [] : data[tab];
  const searchable = [
    'name',
    'email',
    'schoolName',
    'workspaceName',
    'ownerName',
    'ownerEmail',
    'code',
    'key',
    'action',
    'reason',
    'paymentReference',
  ];
  const filtered = rows
    .filter(r =>
      Object.entries(r)
        .filter(([key]) => searchable.includes(key))
        .some(([, v]) => String(v).toLocaleLowerCase().includes(q.toLocaleLowerCase()))
    )
    .filter(r => {
      if (tab !== 'subscriptions' || !filter) return true;
      const sub = r as AdminSubscription;
      if (filter === 'ending') return ending(sub);
      if (filter === 'expired') return !live(sub);
      return sub.status === filter && live(sub);
    });
  const plan = (workspaceId: string) => data.subscriptions.find(s => s.workspaceId === workspaceId)?.planName ?? null;
  return {
    identity: data.identity,
    tab,
    page,
    q,
    filter,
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
            newThisWeek: data.workspaces.filter(w => Date.parse(w.createdAt) > now - week).length,
            endingSoon: data.subscriptions
              .filter(ending)
              .sort((x, y) => Date.parse(x.endsAt) - Date.parse(y.endsAt))
              .map(s => ({
                id: s.id,
                version: s.version,
                workspaceName: s.workspaceName,
                schoolName: s.schoolName ?? '',
                ownerName: s.ownerName ?? '',
                ownerEmail: s.ownerEmail ?? null,
                planName: s.planName,
                status: s.status,
                endsAt: s.endsAt,
              })),
            recentWorkspaces: [...data.workspaces]
              .sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt))
              .slice(0, 6)
              .map(w => ({
                id: w.id,
                name: w.name,
                schoolName: w.schoolName,
                ownerName: w.ownerName,
                ownerEmail: w.ownerEmail ?? null,
                createdAt: w.createdAt,
                planName: plan(w.id),
                students: w.students,
              })),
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
      ownerEmail: null,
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
    next.payments.unshift({
      id: crypto.randomUUID(),
      version: 1,
      workspaceName: r.workspaceName,
      schoolName: r.schoolName,
      ownerName: r.ownerName,
      ownerEmail: r.ownerEmail,
      planName: plan.name,
      amountIqd: plan.priceIqd!,
      paymentMethod: cmd.paymentMethod,
      paymentReference: cmd.paymentReference,
      recordedBy: next.identity.roleName,
      environment: 'manual',
      status: 'verified',
      createdAt: now,
      verifiedAt: now,
    });
  } else if (cmd.action === 'subscription.cancel') {
    const r = target(next.subscriptions);
    if (!['active', 'trialing'].includes(r.status) || Date.parse(r.endsAt) <= Date.parse(now))
      throw new AcademicError('INVALID_TRANSITION');
    r.status = 'expired';
    r.version++;
    next.workspaces.find(w => w.id === r.workspaceId)!.version++;
    after = r;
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

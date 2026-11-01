import {z} from 'zod';
import {planConfigSchema} from './billing';
import {AcademicError} from './academic';
import {trialDaysCompatibility} from './subscription-policy';

export const adminPermissions = [
  'overview.read',
  'users.read',
  'users.suspend',
  'workspaces.read',
  'workspaces.suspend',
  'workspaces.erase',
  'plans.read',
  'plans.write',
  'subscriptions.read',
  'trials.extend',
  'subscriptions.activate',
  'payments.read',
  'audit.read',
  'flags.read',
  'flags.write',
  'support.read',
  'feedback.moderate',
  'support.tickets',
] as const;
export type AdminPermission = (typeof adminPermissions)[number];
export const adminTabs = [
  'overview',
  'users',
  'workspaces',
  'plans',
  'subscriptions',
  'payments',
  'audit',
  'flags',
  'support',
] as const;
export type AdminTab = (typeof adminTabs)[number];
export const tabPermission: Record<AdminTab, AdminPermission> = {
  overview: 'overview.read',
  users: 'users.read',
  workspaces: 'workspaces.read',
  plans: 'plans.read',
  subscriptions: 'subscriptions.read',
  payments: 'payments.read',
  audit: 'audit.read',
  flags: 'flags.read',
  support: 'support.read',
};
export const operationalFlags = [
  'allow_trial_onboarding',
  'allow_checkout',
  'allow_offline_download',
  'allow_report_export',
  'allow_promotion',
] as const;
export type OperationalFlag = (typeof operationalFlags)[number];
// Subscription status filter; "ending" means an active or trial period that ends within 7 days.
export const adminFilters = ['', 'trialing', 'active', 'expired', 'ending'] as const;
export type AdminFilter = (typeof adminFilters)[number];
export const adminQuerySchema = z
  .object({
    tab: z.enum(adminTabs).default('overview'),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    q: z.string().trim().max(80).default(''),
    filter: z.enum(adminFilters).default(''),
  })
  .strict();
// Payments are confirmed outside the platform (WhatsApp request), then recorded with a reference on activation.
export const paymentMethods = ['cash', 'zain_cash', 'bank_transfer', 'other'] as const;
export type PaymentMethod = (typeof paymentMethods)[number];
const sensitive = {operationId: z.uuid(), reason: z.string().trim().min(5).max(500), confirmed: z.literal(true)};
const target = {targetId: z.uuid(), baseVersion: z.int().positive()};
export const adminCommandSchema = z.discriminatedUnion('action', [
  z
    .object({...sensitive, ...target, action: z.literal('user.status'), status: z.enum(['active', 'suspended'])})
    .strict(),
  z
    .object({...sensitive, ...target, action: z.literal('workspace.status'), status: z.enum(['active', 'suspended'])})
    .strict(),
  z.object({...sensitive, action: z.literal('plan.create'), config: planConfigSchema}).strict(),
  z.object({...sensitive, ...target, action: z.literal('plan.update'), config: planConfigSchema}).strict(),
  z
    .object({
      ...sensitive,
      ...target,
      action: z.literal('trial.configure'),
      name: z.string().trim().min(2).max(100),
      trialDays: z.literal(trialDaysCompatibility),
      features: planConfigSchema.shape.features,
      limits: planConfigSchema.shape.limits,
    })
    .strict(),
  z.object({...sensitive, ...target, action: z.literal('trial.extend'), days: z.int().min(1).max(90)}).strict(),
  z.object({...sensitive, ...target, action: z.literal('flag.update'), enabled: z.boolean()}).strict(),
  z
    .object({...sensitive, ...target, action: z.literal('workspace.erase'), confirmName: z.string().min(2).max(100)})
    .strict(),
  z.object({...sensitive, ...target, action: z.literal('subscription.cancel')}).strict(),
  z
    .object({
      ...sensitive,
      ...target,
      action: z.literal('subscription.activate'),
      planId: z.uuid(),
      paymentMethod: z.enum(paymentMethods),
      paymentReference: z.string().trim().min(2).max(100),
    })
    .strict(),
]);
export type AdminCommand = z.infer<typeof adminCommandSchema>;
export const actionPermission: Record<AdminCommand['action'], AdminPermission> = {
  'user.status': 'users.suspend',
  'workspace.status': 'workspaces.suspend',
  'plan.create': 'plans.write',
  'plan.update': 'plans.write',
  'trial.configure': 'plans.write',
  'trial.extend': 'trials.extend',
  'flag.update': 'flags.write',
  'subscription.activate': 'subscriptions.activate',
  'subscription.cancel': 'subscriptions.activate',
  'workspace.erase': 'workspaces.erase',
};
export function requireAdminPermission(permissions: AdminPermission[], permission: AdminPermission) {
  if (!permissions.includes(permission)) throw new AcademicError('FORBIDDEN');
}
export type AdminIdentity = {actorId: string; roleName: string; permissions: AdminPermission[]};
export type AdminUser = {
  id: string;
  version: number;
  name: string;
  email?: string | null;
  status: string;
  createdAt: string;
  workspaceCount: number;
  centralAdmin?: boolean;
};
export type AdminWorkspace = {
  id: string;
  version: number;
  name: string;
  schoolName: string;
  status: string;
  ownerName: string;
  ownerEmail?: string | null;
  students: number;
  classes: number;
  years: number;
  createdAt: string;
};
export type AdminPlan = Omit<z.infer<typeof planConfigSchema>, 'priceIqd' | 'periodMonths'> & {
  id: string;
  version: number;
  active: boolean;
  trialDays: number;
  priceIqd: number | null;
  periodMonths: number | null;
};
export type AdminSubscription = {
  id: string;
  version: number;
  workspaceId: string;
  workspaceName: string;
  schoolName?: string;
  ownerName?: string;
  ownerEmail?: string | null;
  planName: string;
  planCode: string;
  status: string;
  endsAt: string;
};
export type AdminEnding = {
  id: string;
  version: number;
  workspaceName: string;
  schoolName: string;
  ownerName: string;
  ownerEmail: string | null;
  planName: string;
  status: string;
  endsAt: string;
};
export type AdminRecentWorkspace = {
  id: string;
  name: string;
  schoolName: string;
  ownerName: string;
  ownerEmail: string | null;
  createdAt: string;
  planName: string | null;
  students: number;
};
export type AdminPayment = {
  id: string;
  version: number;
  workspaceName: string;
  schoolName?: string;
  ownerName?: string;
  ownerEmail?: string | null;
  paymentMethod?: PaymentMethod | null;
  paymentReference?: string | null;
  recordedBy?: string;
  planName: string;
  amountIqd: number;
  environment: 'test' | 'manual';
  status: string;
  createdAt: string;
  verifiedAt: string | null;
};
export type AdminAudit = {
  id: string;
  version: number;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  createdAt: string;
  operationId: string;
  metadata: Record<string, unknown>;
};
export type AdminFlag = {id: string; version: number; key: OperationalFlag; enabled: boolean};
export type AdminRow =
  | AdminUser
  | AdminWorkspace
  | AdminPlan
  | AdminSubscription
  | AdminPayment
  | AdminAudit
  | AdminFlag;
export type AdminOverview = {
  users: number;
  workspaces: number;
  suspendedUsers: number;
  suspendedWorkspaces: number;
  activeSubscriptions: number;
  trialSubscriptions: number;
  expiredSubscriptions: number;
  testCheckouts: number;
  newThisWeek?: number;
  endingSoon?: AdminEnding[];
  recentWorkspaces?: AdminRecentWorkspace[];
};
export type AdminSnapshot = {
  identity: AdminIdentity;
  tab: AdminTab;
  page: number;
  q?: string;
  filter?: AdminFilter;
  total: number;
  rows: AdminRow[];
  overview: AdminOverview | null;
  support: {runtimeRole: string; livePaymentsEnabled: false; servicesConfigured: boolean} | null;
};

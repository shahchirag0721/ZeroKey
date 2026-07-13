import {
  Activity,
  AlertTriangle,
  Building2,
  CreditCard,
  Layers3,
  LifeBuoy,
  PlugZap,
  ShieldCheck,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { OrganizationSummary } from '@/lib/organizationApi';

export type AdminTabId =
  | 'dashboard'
  | 'members-admin'
  | 'groups-admin'
  | 'policies'
  | 'approvals-exceptions'
  | 'identity-integrations'
  | 'audit-logs'
  | 'recovery-continuity'
  | 'billing'
  | 'integrations';

export const ADMIN_TAB_IDS: AdminTabId[] = [
  'dashboard',
  'members-admin',
  'groups-admin',
  'policies',
  'approvals-exceptions',
  'identity-integrations',
  'audit-logs',
  'recovery-continuity',
  'billing',
  'integrations',
];

export type AdminRoleScope = 'manager' | 'admin' | 'owner';

export type AdminTabConfig = {
  id: AdminTabId;
  label: string;
  icon: LucideIcon;
  minRole: AdminRoleScope;
  description: string;
};

const ADMIN_SCOPE_RANK: Record<AdminRoleScope, number> = {
  manager: 1,
  admin: 2,
  owner: 3,
};

export const ADMIN_TABS: AdminTabConfig[] = [
  { id: 'dashboard', label: 'Control Plane', icon: Building2, minRole: 'manager', description: 'Executive operational snapshot' },
  { id: 'members-admin', label: 'Delegated Roles', icon: Users, minRole: 'manager', description: 'Delegated authority and role governance' },
  { id: 'groups-admin', label: 'Role Groups', icon: Layers3, minRole: 'manager', description: 'Department/team access mapping' },
  { id: 'policies', label: 'Policy Engine', icon: ShieldCheck, minRole: 'manager', description: 'Auth, session, sharing, and lifecycle controls' },
  { id: 'approvals-exceptions', label: 'Approvals & Exceptions', icon: AlertTriangle, minRole: 'manager', description: 'High-risk request approvals and exception governance' },
  { id: 'identity-integrations', label: 'Identity Integrations', icon: UserCog, minRole: 'manager', description: 'SSO, SCIM, directory sync, and lifecycle state' },
  { id: 'audit-logs', label: 'Audit & Reports', icon: Activity, minRole: 'manager', description: 'Action traceability and evidence surfaces' },
  { id: 'recovery-continuity', label: 'Recovery / Continuity', icon: LifeBuoy, minRole: 'manager', description: 'Break-glass and continuity posture' },
  { id: 'billing', label: 'Billing', icon: CreditCard, minRole: 'owner', description: 'Seats, plan, and invoice governance' },
  { id: 'integrations', label: 'Monitoring & SIEM', icon: PlugZap, minRole: 'manager', description: 'SIEM feed, export path, and monitoring readiness' },
];

export function getAdminRoleScope(role: OrganizationSummary['role'] | ''): AdminRoleScope | null {
  if (role === 'owner') return 'owner';
  if (role === 'admin') return 'admin';
  if (role === 'manager') return 'manager';
  return null;
}

export function canAccessAdminTab(roleScope: AdminRoleScope | null, tab: AdminTabConfig) {
  if (!roleScope) return false;
  return ADMIN_SCOPE_RANK[roleScope] >= ADMIN_SCOPE_RANK[tab.minRole];
}

export function normalizeAdminTab(input: string | null): AdminTabId {
  if (!input) return 'dashboard';
  return ADMIN_TAB_IDS.includes(input as AdminTabId) ? (input as AdminTabId) : 'dashboard';
}

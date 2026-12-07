export type OrganizationWorkspaceRole = 'owner' | 'admin' | 'manager' | 'member' | 'guest' | 'auditor';

export const ORGANIZATION_SECTION_ROLES: Record<OrganizationTabGroup, OrganizationWorkspaceRole[]> = {
  overview: ['owner', 'admin', 'manager', 'member', 'guest', 'auditor'],
  access: ['owner', 'admin', 'manager'],
  vaults: ['owner', 'admin', 'manager', 'member', 'guest'],
  security: ['owner', 'admin', 'manager', 'auditor'],
  identityLifecycle: ['owner', 'admin', 'manager', 'auditor'],
  settings: ['owner', 'admin'],
};

export type OrganizationTabGroup = 'overview' | 'access' | 'vaults' | 'security' | 'identityLifecycle' | 'settings';

export function canOpenOrganizationSection(section: OrganizationTabGroup, role: OrganizationWorkspaceRole) {
  return ORGANIZATION_SECTION_ROLES[section].includes(role);
}

export type OrganizationWorkspaceContext = {
  organizationId: string;
  role: OrganizationWorkspaceRole;
  memberStatus: string;
  name: string;
  updatedAt: string;
};

export const ORGANIZATION_WORKSPACE_CONTEXT_STORAGE_KEY = 'zerokey_org_workspace_context_v2';
export const ORGANIZATION_WORKSPACE_CONTEXT_EVENT = 'zerokey:org-workspace-context-updated';

const DEFAULT_CONTEXT: OrganizationWorkspaceContext = {
  organizationId: '',
  role: 'member',
  memberStatus: '',
  name: '',
  updatedAt: '',
};

function normalizeRole(value: string): OrganizationWorkspaceRole {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized === 'owner') return 'owner';
  if (normalized === 'admin') return 'admin';
  if (normalized === 'manager') return 'manager';
  if (normalized === 'auditor') return 'auditor';
  if (normalized === 'guest') return 'guest';
  return 'member';
}

export function readOrganizationWorkspaceContext(): OrganizationWorkspaceContext {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_CONTEXT };
  }
  try {
    const raw = window.localStorage.getItem(ORGANIZATION_WORKSPACE_CONTEXT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONTEXT };
    const parsed = JSON.parse(raw) as Partial<OrganizationWorkspaceContext>;
    return {
      organizationId: String(parsed.organizationId || ''),
      role: normalizeRole(String(parsed.role || 'member')),
      memberStatus: String(parsed.memberStatus || ''),
      name: String(parsed.name || ''),
      updatedAt: String(parsed.updatedAt || ''),
    };
  } catch {
    return { ...DEFAULT_CONTEXT };
  }
}

export function writeOrganizationWorkspaceContext(next: Partial<OrganizationWorkspaceContext>) {
  if (typeof window === 'undefined') return;
  const current = readOrganizationWorkspaceContext();
  const merged: OrganizationWorkspaceContext = {
    organizationId: String(next.organizationId ?? current.organizationId ?? ''),
    role: normalizeRole(String(next.role ?? current.role ?? 'member')),
    memberStatus: String(next.memberStatus ?? current.memberStatus ?? ''),
    name: String(next.name ?? current.name ?? ''),
    updatedAt: String(next.updatedAt ?? current.updatedAt ?? ''),
  };
  window.localStorage.setItem(ORGANIZATION_WORKSPACE_CONTEXT_STORAGE_KEY, JSON.stringify(merged));
  window.dispatchEvent(new CustomEvent(ORGANIZATION_WORKSPACE_CONTEXT_EVENT, { detail: merged }));
}

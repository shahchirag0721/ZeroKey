import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Layers3,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { AdminAccessSourceMap, AdminDelegatedPersona, AdminDelegatedPersonaTemplate } from '@/lib/adminApi';
import type { OrganizationMemberStats, OrganizationMemberSummary, OrganizationSummary } from '@/lib/organizationApi';

type DelegatedRoleSummary = {
  roleCounts: Record<OrganizationSummary['role'], number>;
  totalActiveGrants: number;
  membersWithoutGroups: number;
  membersWithoutGrants: number;
  staleMembers30d: number;
};

interface AdminConsoleMembersAdminPanelProps {
  privilegedMembers: number;
  delegatedRoleSummary: DelegatedRoleSummary;
  memberStats: OrganizationMemberStats;
  members: OrganizationMemberSummary[];
  roleLabels: Record<OrganizationSummary['role'], string>;
  delegatedPersonaAssignments: Record<string, AdminDelegatedPersona[]>;
  delegatedAdminCapabilitiesByMember: Record<string, string[]>;
  delegatedAdminCapabilitySourcesByMember: Record<string, AdminAccessSourceMap>;
  delegatedPersonaTemplates: AdminDelegatedPersonaTemplate[];
  isDelegatedPersonaSavingMemberId: string;
  isDelegatedPersonaTemplateSaving: boolean;
  isDelegatedPersonaTemplateDeletingId: string;
  delegatedPersonaTemplateApplyKey: string;
  canManageDelegatedPersonas: boolean;
  onToggleDelegatedPersona: (memberId: string, persona: AdminDelegatedPersona) => void;
  onSaveDelegatedPersonaTemplate: (
    templateId: string,
    payload: { name: string; description: string; personas: AdminDelegatedPersona[] }
  ) => Promise<boolean>;
  onDeleteDelegatedPersonaTemplate: (templateId: string) => Promise<boolean>;
  onApplyDelegatedPersonaTemplate: (memberId: string, templateId: string) => Promise<boolean>;
  adminPersonaOptions: AdminDelegatedPersona[];
  adminPersonaLabels: Record<AdminDelegatedPersona, string>;
  adminCapabilityLabels: Record<string, string>;
  formatDateTime: (value: string) => string;
}

export function AdminConsoleMembersAdminPanel({
  privilegedMembers,
  delegatedRoleSummary,
  memberStats,
  members,
  roleLabels,
  delegatedPersonaAssignments,
  delegatedAdminCapabilitiesByMember,
  delegatedAdminCapabilitySourcesByMember,
  delegatedPersonaTemplates,
  isDelegatedPersonaSavingMemberId,
  isDelegatedPersonaTemplateSaving,
  isDelegatedPersonaTemplateDeletingId,
  delegatedPersonaTemplateApplyKey,
  canManageDelegatedPersonas,
  onToggleDelegatedPersona,
  onSaveDelegatedPersonaTemplate,
  onDeleteDelegatedPersonaTemplate,
  onApplyDelegatedPersonaTemplate,
  adminPersonaOptions,
  adminPersonaLabels,
  adminCapabilityLabels,
  formatDateTime,
}: AdminConsoleMembersAdminPanelProps) {
  const [templateDraftId, setTemplateDraftId] = useState('');
  const [templateDraftName, setTemplateDraftName] = useState('');
  const [templateDraftDescription, setTemplateDraftDescription] = useState('');
  const [templateDraftPersonas, setTemplateDraftPersonas] = useState<AdminDelegatedPersona[]>([]);
  const [templateApplyMemberId, setTemplateApplyMemberId] = useState('');
  const [templateApplyId, setTemplateApplyId] = useState('');

  const templateDraftResolvedId = useMemo(() => (
    String(templateDraftId || templateDraftName)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64)
  ), [templateDraftId, templateDraftName]);

  const resetTemplateDraft = () => {
    setTemplateDraftId('');
    setTemplateDraftName('');
    setTemplateDraftDescription('');
    setTemplateDraftPersonas([]);
  };

  const handleToggleTemplatePersona = (persona: AdminDelegatedPersona) => {
    setTemplateDraftPersonas((prev) => (
      prev.includes(persona)
        ? prev.filter((entry) => entry !== persona)
        : [...prev, persona]
    ));
  };

  const handleEditTemplate = (template: AdminDelegatedPersonaTemplate) => {
    setTemplateDraftId(template.id);
    setTemplateDraftName(template.name);
    setTemplateDraftDescription(template.description || '');
    setTemplateDraftPersonas(template.personas);
  };

  const handleSaveTemplate = async () => {
    const didSave = await onSaveDelegatedPersonaTemplate(templateDraftResolvedId, {
      name: templateDraftName,
      description: templateDraftDescription,
      personas: templateDraftPersonas,
    });
    if (didSave) {
      resetTemplateDraft();
    }
  };

  const handleApplyTemplate = async () => {
    const didApply = await onApplyDelegatedPersonaTemplate(templateApplyMemberId, templateApplyId);
    if (didApply) {
      setTemplateApplyId('');
    }
  };

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-violet-500/20 bg-gradient-to-br from-violet-500/10 via-cyan-500/10 to-card p-5 shadow-glass">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-violet-700">
              <Users className="h-3.5 w-3.5" />
              Delegated Roles
            </div>
            <p className="mt-3 text-2xl font-bold text-foreground">Access Governance Directory</p>
            <p className="mt-1 text-sm text-foreground">
              Role hierarchy, assignment depth, and dormant-risk posture ek hi view me visible hai.
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-violet-700" />
                Owner + Admin + Manager:
              </span>{' '}
              <span className="font-semibold text-foreground">{privilegedMembers}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <Activity className="h-3.5 w-3.5 text-cyan-700" />
                Total Grants:
              </span>{' '}
              <span className="font-semibold text-foreground">{delegatedRoleSummary.totalActiveGrants}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <Layers3 className="h-3.5 w-3.5 text-emerald-700" />
                Unmapped Members:
              </span>{' '}
              <span className="font-semibold text-foreground">{delegatedRoleSummary.membersWithoutGroups}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
                Inactive 30d:
              </span>{' '}
              <span className="font-semibold text-foreground">{delegatedRoleSummary.staleMembers30d}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-700">Total Members</p>
            <Users className="h-4 w-4 text-cyan-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{memberStats.total}</p>
          <p className="text-xs text-cyan-700">Directory count</p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-700">Active Members</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{memberStats.active}</p>
          <p className="text-xs text-emerald-700">Operationally active</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-amber-700">Pending Invites</p>
            <AlertTriangle className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{memberStats.pending}</p>
          <p className="text-xs text-amber-700">Awaiting activation</p>
        </div>
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-violet-700">Privileged</p>
            <ShieldCheck className="h-4 w-4 text-violet-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{privilegedMembers}</p>
          <p className="text-xs text-violet-700">Owner + admin scope</p>
        </div>
        <div className="rounded-xl border border-sky-500/25 bg-sky-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-sky-700">Grant Depth</p>
            <Activity className="h-4 w-4 text-sky-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{delegatedRoleSummary.totalActiveGrants}</p>
          <p className="text-xs text-sky-700">Total active assignments</p>
        </div>
      </div>

      <div className="space-y-4">
        <div className="rounded-2xl border border-cyan-500/25 bg-cyan-500/10 p-4 shadow-glass">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-foreground">Persona Template Library</p>
              <p className="mt-1 text-xs text-cyan-700">
                Reusable delegated persona bundles create karo aur members par one-click apply karo.
              </p>
            </div>
            <div className="rounded-lg border border-cyan-300/30 bg-black/20 px-3 py-1.5 text-[11px] text-cyan-700">
              Templates: <span className="font-semibold text-foreground">{delegatedPersonaTemplates.length}</span>
            </div>
          </div>

          <div className="mt-3 grid gap-3 xl:grid-cols-2">
            <div className="space-y-3 rounded-xl border border-border bg-black/20 p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-muted-foreground">
                  <span>Template Id</span>
                  <input
                    value={templateDraftId}
                    onChange={(event) => setTemplateDraftId(event.target.value)}
                    placeholder="identity-ops-l1"
                    className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs text-foreground"
                    disabled={!canManageDelegatedPersonas || isDelegatedPersonaTemplateSaving}
                  />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  <span>Template Name</span>
                  <input
                    value={templateDraftName}
                    onChange={(event) => setTemplateDraftName(event.target.value)}
                    placeholder="Identity Ops Level 1"
                    className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs text-foreground"
                    disabled={!canManageDelegatedPersonas || isDelegatedPersonaTemplateSaving}
                  />
                </label>
              </div>
              <label className="space-y-1 text-xs text-muted-foreground">
                <span>Description</span>
                <input
                  value={templateDraftDescription}
                  onChange={(event) => setTemplateDraftDescription(event.target.value)}
                  placeholder="Helpdesk + identity read/write with audit context."
                  className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs text-foreground"
                  disabled={!canManageDelegatedPersonas || isDelegatedPersonaTemplateSaving}
                />
              </label>
              <div className="flex flex-wrap gap-1.5">
                {adminPersonaOptions.map((persona) => {
                  const isActive = templateDraftPersonas.includes(persona);
                  return (
                    <button
                      key={`template-draft-${persona}`}
                      type="button"
                      onClick={() => handleToggleTemplatePersona(persona)}
                      disabled={!canManageDelegatedPersonas || isDelegatedPersonaTemplateSaving}
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] transition ${
                        isActive
                          ? 'border-cyan-400/45 bg-cyan-500/20 text-cyan-700'
                          : 'border-border bg-card text-muted-foreground'
                      } disabled:cursor-not-allowed disabled:opacity-55`}
                    >
                      {adminPersonaLabels[persona]}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveTemplate()}
                  disabled={!canManageDelegatedPersonas || isDelegatedPersonaTemplateSaving}
                  className="inline-flex h-8 items-center rounded-md bg-cyan-500 px-3 text-xs font-semibold text-black transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {isDelegatedPersonaTemplateSaving ? 'Saving...' : 'Save Template'}
                </button>
                <button
                  type="button"
                  onClick={resetTemplateDraft}
                  disabled={isDelegatedPersonaTemplateSaving}
                  className="inline-flex h-8 items-center rounded-md border border-border bg-black/20 px-3 text-xs text-foreground transition hover:bg-black/35 disabled:cursor-not-allowed disabled:opacity-55"
                >
                  Reset
                </button>
                <span className="text-[11px] text-muted-foreground">
                  Resolved Id: {templateDraftResolvedId || 'n/a'}
                </span>
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-border bg-black/20 p-3">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Apply Template</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-muted-foreground">
                  <span>Member</span>
                  <select
                    value={templateApplyMemberId}
                    onChange={(event) => setTemplateApplyMemberId(event.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs text-foreground"
                    disabled={!canManageDelegatedPersonas}
                  >
                    <option value="">Select member</option>
                    {members.map((member) => (
                      <option key={`template-member-${member.id}`} value={member.id}>
                        {member.email}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  <span>Template</span>
                  <select
                    value={templateApplyId}
                    onChange={(event) => setTemplateApplyId(event.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs text-foreground"
                    disabled={!canManageDelegatedPersonas}
                  >
                    <option value="">Select template</option>
                    {delegatedPersonaTemplates.map((template) => (
                      <option key={`template-choice-${template.id}`} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                type="button"
                onClick={() => void handleApplyTemplate()}
                disabled={!canManageDelegatedPersonas || !templateApplyMemberId || !templateApplyId || delegatedPersonaTemplateApplyKey.length > 0}
                className="inline-flex h-8 items-center rounded-md border border-emerald-400/35 bg-emerald-500/20 px-3 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-55"
              >
                {delegatedPersonaTemplateApplyKey.length > 0 ? 'Applying...' : 'Apply Template'}
              </button>
              <div className="space-y-2">
                {delegatedPersonaTemplates.length < 1 ? (
                  <p className="text-xs text-muted-foreground">No templates created yet.</p>
                ) : delegatedPersonaTemplates.map((template) => (
                  <div key={`template-row-${template.id}`} className="rounded-lg border border-border bg-black/20 p-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-foreground">{template.name}</p>
                        <p className="text-[11px] text-muted-foreground">{template.description || 'No description'}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleEditTemplate(template)}
                          disabled={!canManageDelegatedPersonas || isDelegatedPersonaTemplateSaving}
                          className="inline-flex h-7 items-center rounded-md border border-border bg-black/20 px-2 text-[11px] text-foreground transition hover:bg-black/35 disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteDelegatedPersonaTemplate(template.id)}
                          disabled={!canManageDelegatedPersonas || isDelegatedPersonaTemplateDeletingId === template.id}
                          className="inline-flex h-7 items-center rounded-md border border-rose-400/35 bg-rose-500/20 px-2 text-[11px] text-rose-700 transition hover:bg-rose-500/30 disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          {isDelegatedPersonaTemplateDeletingId === template.id ? 'Deleting...' : 'Delete'}
                        </button>
                      </div>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {template.personas.map((persona) => (
                        <span
                          key={`template-persona-${template.id}-${persona}`}
                          className="inline-flex items-center rounded-full border border-cyan-400/35 bg-cyan-500/15 px-2 py-0.5 text-[10px] text-cyan-700"
                        >
                          {adminPersonaLabels[persona]}
                        </span>
                      ))}
                      {template.adminCapabilities.slice(0, 3).map((capability) => (
                        <span
                          key={`template-capability-${template.id}-${capability}`}
                          className="inline-flex items-center rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-700"
                        >
                          {adminCapabilityLabels[capability] || capability.replace(/_/g, ' ')}
                        </span>
                      ))}
                      {template.adminCapabilities.length > 3 ? (
                        <span className="inline-flex items-center rounded-full border border-border bg-black/20 px-2 py-0.5 text-[10px] text-muted-foreground">
                          +{template.adminCapabilities.length - 3} caps
                        </span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-background/40 p-4 shadow-glass">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">Delegated Access Directory</p>
            <Users className="h-4 w-4 text-muted-foreground" />
          </div>

          {members.length === 0 ? (
            <div className="mt-4 rounded-xl border border-border bg-black/20 px-4 py-6 text-sm text-muted-foreground">
              No members found for selected organization.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-xl border border-border">
              <div className="min-w-[1340px]">
                <div className="grid grid-cols-[minmax(0,2.2fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1.1fr)] border-b border-border bg-black/20 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  <span>Member</span>
                  <span>Role</span>
                  <span>Status</span>
                  <span>Groups</span>
                  <span>Grants</span>
                  <span>Delegated Personas</span>
                  <span>Last Active</span>
                  <span>Joined</span>
                </div>
                <div className="divide-y divide-white/10">
                  {members.map((member) => {
                    const memberCapabilities = delegatedAdminCapabilitiesByMember[member.id] || [];
                    const memberCapabilitySources = delegatedAdminCapabilitySourcesByMember[member.id] || {};
                    const visibleCapabilities = memberCapabilities.slice(0, 4);
                    const overflowCapabilities = Math.max(0, memberCapabilities.length - visibleCapabilities.length);
                    return (
                      <div key={member.id} className="grid grid-cols-[minmax(0,2.2fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1.1fr)] items-center gap-2 px-4 py-3 text-sm text-foreground">
                      <span className="truncate pr-3">{member.email}</span>
                      <span>
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs ${member.role === 'owner' || member.role === 'admin' || member.role === 'manager' ? 'border-violet-500/35 bg-violet-500/10 text-violet-700' : 'border-cyan-500/35 bg-cyan-500/10 text-cyan-700'}`}>
                          {roleLabels[member.role]}
                        </span>
                      </span>
                      <span>
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs ${member.status === 'active' ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700' : member.status === 'pending' ? 'border-amber-500/35 bg-amber-500/10 text-amber-700' : 'border-slate-500/35 bg-slate-500/10 text-muted-foreground'}`}>
                          {member.status}
                        </span>
                      </span>
                      <span>{member.groupCount}</span>
                      <span>{member.activeGrantCount}</span>
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap gap-1.5">
                          {adminPersonaOptions.map((persona) => {
                            const isActive = (delegatedPersonaAssignments[member.id] || []).includes(persona);
                            const isSaving = isDelegatedPersonaSavingMemberId === member.id;
                            return (
                              <button
                                key={`${member.id}-${persona}`}
                                type="button"
                                onClick={() => onToggleDelegatedPersona(member.id, persona)}
                                disabled={!canManageDelegatedPersonas || isSaving}
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] transition ${
                                  isActive
                                    ? 'border-cyan-400/45 bg-cyan-500/20 text-cyan-700'
                                    : 'border-border bg-card text-muted-foreground'
                                } disabled:cursor-not-allowed disabled:opacity-55`}
                              >
                                {adminPersonaLabels[persona]}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {visibleCapabilities.map((capability) => (
                            <span
                              key={`${member.id}-cap-${capability}`}
                              className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-700"
                              title={
                                (memberCapabilitySources[capability] || []).length > 0
                                  ? `Source: ${(memberCapabilitySources[capability] || []).join(', ')}`
                                  : 'Source: n/a'
                              }
                            >
                              {adminCapabilityLabels[capability] || capability.replace(/_/g, ' ')}
                            </span>
                          ))}
                          {overflowCapabilities > 0 ? (
                            <span className="inline-flex items-center rounded-full border border-border bg-black/20 px-2 py-0.5 text-[10px] text-muted-foreground">
                              +{overflowCapabilities} more
                            </span>
                          ) : null}
                          {memberCapabilities.length < 1 ? (
                            <span className="text-[10px] text-muted-foreground">No delegated capabilities</span>
                          ) : null}
                        </div>
                      </div>
                      <span className="text-xs text-muted-foreground">{formatDateTime(member.lastActiveAt)}</span>
                      <span className="text-xs text-muted-foreground">{formatDateTime(member.joinedAt)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="grid gap-3 xl:grid-cols-2">
          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-foreground">Role Distribution</p>
              <ShieldCheck className="h-4 w-4 text-muted-foreground" />
            </div>
            <div className="mt-3 space-y-2">
              <div className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-xs text-foreground">
                <span>Owners</span>
                <span className="font-semibold text-foreground">{delegatedRoleSummary.roleCounts.owner}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-xs text-foreground">
                <span>Admins</span>
                <span className="font-semibold text-foreground">{delegatedRoleSummary.roleCounts.admin}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-xs text-foreground">
                <span>Managers</span>
                <span className="font-semibold text-foreground">{delegatedRoleSummary.roleCounts.manager}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-xs text-foreground">
                <span>Members</span>
                <span className="font-semibold text-foreground">{delegatedRoleSummary.roleCounts.member}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-xs text-foreground">
                <span>Guests</span>
                <span className="font-semibold text-foreground">{delegatedRoleSummary.roleCounts.guest}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-xs text-foreground">
                <span>Auditors</span>
                <span className="font-semibold text-foreground">{delegatedRoleSummary.roleCounts.auditor}</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-foreground">Governance Flags</p>
              <AlertTriangle className="h-4 w-4 text-amber-700" />
            </div>
            <div className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-foreground">
                <span>Members without group mapping</span>
                <span className={`font-semibold ${delegatedRoleSummary.membersWithoutGroups > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                  {delegatedRoleSummary.membersWithoutGroups}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-foreground">
                <span>Members without active grants</span>
                <span className={`font-semibold ${delegatedRoleSummary.membersWithoutGrants > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                  {delegatedRoleSummary.membersWithoutGrants}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-foreground">
                <span>Inactive for over 30 days</span>
                <span className={`font-semibold ${delegatedRoleSummary.staleMembers30d > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                  {delegatedRoleSummary.staleMembers30d}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-foreground">
                <span>Pending onboarding</span>
                <span className={`font-semibold ${memberStats.pending > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                  {memberStats.pending}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

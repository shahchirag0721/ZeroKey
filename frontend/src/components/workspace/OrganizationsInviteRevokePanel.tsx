import { type Dispatch, type SetStateAction } from 'react';
import { ArrowRight, Copy, Plus, Send } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import type { DashboardResourceState } from '@/lib/organizationDashboardInsights';
import type { OrganizationGroupSummary, OrganizationIncomingInviteSummary, OrganizationPendingGrantQueueEntry, OrganizationPendingInviteSummary, OrganizationRole, OrganizationVaultSummary } from '@/lib/organizationApi';
import { AccessArtwork } from './AccessArtwork';
import { AccessEmpty, AccessFlow, AccessHeading, AccessPermissions, AccessRefresh, AccessState } from './OrganizationAccessUI';
type InviteDraftStats = {
  roleOptions: number;
  groupMappings: number;
  vaultScopes: number;
  queueEntries: number;
};

type InviteVaultPermissionDraft = {
  canRead: boolean;
  canWrite: boolean;
  canManage: boolean;
  canExport: boolean;
};

type InviteVaultAssignment = {
  vaultId: string;
  canRead: boolean;
  canWrite: boolean;
  canManage: boolean;
  canExport: boolean;
};

interface OrganizationsInviteRevokePanelProps {
  resourceStates: Record<'incoming' | 'sent' | 'grants', DashboardResourceState>;
  inviteDraftStats: InviteDraftStats;
  isPendingGrantQueueLoading: boolean;
  selectedOrganizationId: string;
  onRefreshPendingGrantQueue: () => void;
  onOpenApprovals: () => void;
  incomingInvitesPollIntervalMs: number;
  onRefreshIncomingInvites: () => void;
  isIncomingInvitesLoading: boolean;
  isInviteLinkAccepting: boolean;
  incomingInvites: OrganizationIncomingInviteSummary[];
  incomingInviteActionBusyKey: string;
  onAcceptIncomingInvite: (invite: OrganizationIncomingInviteSummary) => void;
  onRejectIncomingInvite: (invite: OrganizationIncomingInviteSummary) => void;
  formatDateTime: (value: string | null) => string;
  pendingInvites: OrganizationPendingInviteSummary[];
  onRefreshPendingInvites: () => void;
  isPendingInvitesLoading: boolean;
  selectedOrganizationRole: OrganizationRole | null;
  selectedOrganizationMemberId: string | null;
  pendingInviteActionBusyId: string;
  onCancelPendingInvite: (invite: OrganizationPendingInviteSummary) => void;
  showManualTokenFallback: boolean;
  onToggleManualTokenFallback: () => void;
  inviteAcceptToken: string;
  onInviteAcceptTokenChange: (value: string) => void;
  onAcceptInviteToken: () => void;
  isAcceptingInvite: boolean;
  inviteEmail: string;
  onInviteEmailChange: (value: string) => void;
  inviteRole: OrganizationRole;
  onInviteRoleChange: (value: OrganizationRole) => void;
  inviteAssignableRoles: OrganizationRole[];
  roleLabels: Record<OrganizationRole, string>;
  groups: OrganizationGroupSummary[];
  inviteGroupIds: string[];
  onToggleInviteGroupId: (groupId: string) => void;
  inviteVaultId: string;
  onInviteVaultIdChange: (value: string) => void;
  vaults: OrganizationVaultSummary[];
  onAddInviteVaultAssignment: () => void;
  inviteVaultPermissionDraft: InviteVaultPermissionDraft;
  onInviteVaultPermissionDraftChange: Dispatch<SetStateAction<InviteVaultPermissionDraft>>;
  inviteVaultAssignments: InviteVaultAssignment[];
  onRemoveInviteVaultAssignment: (vaultId: string) => void;
  onInviteMember: () => void;
  isInviting: boolean;
  lastInviteExpiresAt: string;
  lastInviteAcceptUrl: string;
  onCopyInviteAcceptUrl: () => void;
  lastInviteToken: string;
  onCopyInviteToken: () => void;
  onIssueAllPendingGrants: () => void;
  isIssuingAllPendingGrants: boolean;
  pendingGrantQueueAccessBlocked: boolean;
  pendingGrantQueue: OrganizationPendingGrantQueueEntry[];
  issuingGrantQueueKey: string;
  onIssueGrantFromQueue: (entry: OrganizationPendingGrantQueueEntry) => void;
}


export function OrganizationsInviteRevokePanel(p: OrganizationsInviteRevokePanelProps) {
  const permissions = [['canRead','Read'],['canWrite','Write'],['canManage','Manage'],['canExport','Export']] as const;
  const canInvite = p.inviteAssignableRoles.length > 0;
  return <div className="zk-access" data-access-panel="invite-revoke">
    <AccessHeading art="invites" eyebrow="INVITATIONS & GRANTS" title="Invitations & access grants" description="Choose the person, role and shared spaces before sending an invitation." actions={<button className="zk-access-button" type="button" onClick={p.onOpenApprovals}>Review approvals <ArrowRight size={16} /></button>} />
    {p.isInviteLinkAccepting && <p className="zk-access-note" role="status">Accepting your invitation…</p>}
    <div className="zk-access-invite-layout">
      <section className="zk-access-card" id="access-invite-compose" tabIndex={-1}><header><div><h3>Invite a member</h3><p>Start with the access they need for their work.</p></div></header><div className="zk-access-body zk-access-form">
        <AccessFlow steps={['Person', 'Access scope', 'Send invite']} />
        <div className="zk-access-fields"><label className="zk-access-field">Email address<input type="email" value={p.inviteEmail} onChange={e => p.onInviteEmailChange(e.target.value)} placeholder="member@company.com" disabled={!canInvite} /></label><label className="zk-access-field">Organization role<select value={p.inviteRole} onChange={e => p.onInviteRoleChange(e.target.value as OrganizationRole)} disabled={!canInvite}>{p.inviteAssignableRoles.map(role => <option key={role} value={role}>{p.roleLabels[role]}</option>)}</select></label></div>
        <section><h4>Groups <small>optional</small></h4>{p.groups.length ? <div className="zk-access-checks">{p.groups.map(group => <label key={group.id}><input type="checkbox" checked={p.inviteGroupIds.includes(group.id)} onChange={() => p.onToggleInviteGroupId(group.id)} disabled={!canInvite} />{group.name}</label>)}</div> : <p style={{ marginTop: 10 }}>No groups available for this invitation.</p>}</section>
        <section className="zk-access-vault-scope"><h4>Shared vault permissions <small>optional</small></h4><p>Select a vault and add the permissions this invitation should include.</p><div className="zk-access-form"><label className="zk-access-field">Shared vault<select disabled={!canInvite} value={p.inviteVaultId} onChange={e => p.onInviteVaultIdChange(e.target.value)}><option value="">Select vault</option>{p.vaults.filter(vault => vault.status === 'active').map(vault => <option key={vault.id} value={vault.id}>{vault.name}</option>)}</select></label><div className="zk-access-fields">{permissions.map(([key,label]) => <label key={key} className="zk-access-switch">{label}<Switch disabled={!canInvite} checked={p.inviteVaultPermissionDraft[key]} onCheckedChange={checked => p.onInviteVaultPermissionDraftChange(current => ({ ...current, [key]: checked }))} /></label>)}</div><button type="button" className="zk-access-button" onClick={p.onAddInviteVaultAssignment} disabled={!p.inviteVaultId || !canInvite}><Plus size={16} />Add or replace vault scope</button></div></section>
        {p.inviteVaultAssignments.length > 0 && <ul className="zk-access-lines">{p.inviteVaultAssignments.map(assignment => <li key={assignment.vaultId}><div><strong>{p.vaults.find(vault => vault.id === assignment.vaultId)?.name || assignment.vaultId}</strong><AccessPermissions permissions={assignment} /></div><button type="button" className="zk-access-button" data-danger onClick={() => p.onRemoveInviteVaultAssignment(assignment.vaultId)}>Remove</button></li>)}</ul>}
        {!canInvite && <p className="zk-access-note" data-tone="amber">Your role cannot send invitations.</p>}
        <div className="zk-access-actions"><button type="button" className="zk-access-button" data-primary onClick={p.onInviteMember} disabled={p.isInviting || !p.selectedOrganizationId || !p.inviteEmail.trim() || !canInvite}><Send size={16} />{p.isInviting ? 'Sending…' : 'Invite member'}</button><small>Access follows the selected role and scopes.</small></div>
      </div></section>
      <aside className="zk-access-receipt"><AccessArtwork kind="invites" /><p className="zk-access-eyebrow">INVITATION PREVIEW</p><h3>{p.inviteEmail || 'Your next teammate'}</h3><p>Review what this invitation includes.</p><dl className="zk-access-dl"><div><dt>Role</dt><dd>{p.roleLabels[p.inviteRole]}</dd></div><div><dt>Groups selected</dt><dd>{p.inviteGroupIds.length}</dd></div><div><dt>Vault scopes added</dt><dd>{p.inviteVaultAssignments.length}</dd></div></dl><p style={{ marginTop: 20 }}>Sensitive vault access may require approval before a grant can be issued.</p></aside>
    </div>
    {p.lastInviteExpiresAt && <section className="zk-access-card"><header><div><h3>Invitation created</h3><p>Expires {p.formatDateTime(p.lastInviteExpiresAt)}</p></div><AccessArtwork kind="granted" className="zk-access-result-art" /></header><div className="zk-access-body zk-access-form"><p>Share the acceptance link with the intended recipient.</p>{p.lastInviteAcceptUrl && <div className="zk-access-actions"><button type="button" className="zk-access-button" onClick={p.onCopyInviteAcceptUrl}><Copy size={16} />Copy invitation link</button></div>}{p.lastInviteToken && <details><summary>Manual invitation token</summary><p style={{ overflowWrap: 'anywhere', margin: '12px 0' }}>{p.lastInviteToken}</p><button type="button" className="zk-access-button" onClick={p.onCopyInviteToken}><Copy size={16} />Copy token</button></details>}</div></section>}
    <div className="zk-access-inboxes" aria-label="Invitation activity">
      <section className="zk-access-card" id="access-sent-invites" tabIndex={-1} aria-label="Sent invitations">
        <header><div><h3>Sent invitations</h3><p>Track or cancel invitations you’ve sent.</p></div><AccessRefresh busy={p.isPendingInvitesLoading} onClick={p.onRefreshPendingInvites} label="Refresh sent" /></header>
        <AccessState state={p.resourceStates.sent} title="Sent invitations" retry={p.onRefreshPendingInvites}>
          {p.pendingInvites.length ? <ul className="zk-access-lines zk-access-body">{p.pendingInvites.map(invite => {
            const cancel = p.selectedOrganizationRole === 'owner' || p.selectedOrganizationRole === 'admin' || invite.createdByMemberId === p.selectedOrganizationMemberId;
            return <li key={invite.inviteId}>
              <div><strong>{invite.email}</strong><small>{p.roleLabels[invite.role]} · {invite.groupCount} groups · {invite.vaultScopeCount} vault scopes</small><small>Expires {p.formatDateTime(invite.expiresAt)}</small><small>Invited by {invite.createdByEmail || 'organization'}</small>{!cancel && <small>Only the sender or an administrator can cancel this invitation.</small>}</div>
              <button className="zk-access-button" data-danger type="button" onClick={() => p.onCancelPendingInvite(invite)} disabled={!!p.pendingInviteActionBusyId || !cancel}>{p.pendingInviteActionBusyId === invite.inviteId ? 'Cancelling…' : 'Cancel invite'}</button>
            </li>;
          })}</ul> : <AccessEmpty art="invites" title="No pending sent invitations" description="New invitations will appear here until they are accepted or expire." />}
        </AccessState>
      </section>
      <section className="zk-access-card" id="access-incoming-invites" tabIndex={-1} aria-label="Incoming invitations">
        <header><div><h3>Incoming invitations</h3><p>Accept or decline an invitation to another organization.</p></div><AccessRefresh busy={p.isIncomingInvitesLoading} onClick={p.onRefreshIncomingInvites} label="Refresh incoming" /></header>
        <AccessState state={p.resourceStates.incoming} title="Incoming invitations" retry={p.onRefreshIncomingInvites}>
          {p.incomingInvites.length ? <ul className="zk-access-lines zk-access-body">{p.incomingInvites.map(invite => <li key={invite.inviteId}>
            <div><strong>{invite.organizationName || invite.organizationId}</strong><small>{invite.role} · Invited by {invite.invitedByEmail || 'organization'}</small><small>{invite.groupCount} groups · {invite.vaultScopeCount} scopes</small><small>Expires {p.formatDateTime(invite.expiresAt)}</small></div>
            <div className="zk-access-actions"><button type="button" className="zk-access-button" data-primary onClick={() => p.onAcceptIncomingInvite(invite)} disabled={!!p.incomingInviteActionBusyKey}>Accept</button><button type="button" className="zk-access-button" data-danger onClick={() => p.onRejectIncomingInvite(invite)} disabled={!!p.incomingInviteActionBusyKey}>Reject</button></div>
          </li>)}</ul> : <AccessEmpty art="invites" title="You’re all caught up" description="Invitations sent to your account will appear here." />}
        </AccessState>
      </section>
      <section className="zk-access-card zk-access-grant-section" id="access-grant-queue" tabIndex={-1} aria-label="Grant queue">
        <header><div><h3>Grant queue</h3><p>Deliver encrypted access after invitation and approval requirements are met.</p></div><div className="zk-access-actions"><AccessRefresh busy={p.isPendingGrantQueueLoading} onClick={p.onRefreshPendingGrantQueue} label="Refresh grants" /><button className="zk-access-button" type="button" onClick={p.onIssueAllPendingGrants} disabled={p.pendingGrantQueueAccessBlocked || p.isIssuingAllPendingGrants || !!p.issuingGrantQueueKey || !p.pendingGrantQueue.length || p.resourceStates.grants !== 'ready'}>{p.isIssuingAllPendingGrants ? 'Issuing…' : 'Issue all eligible grants'}</button></div></header>
        <AccessState state={p.pendingGrantQueueAccessBlocked ? 'restricted' : p.resourceStates.grants} title="Grant queue details" retry={p.onRefreshPendingGrantQueue}>
          {p.pendingGrantQueue.length ? <ul className="zk-access-lines zk-access-body">{p.pendingGrantQueue.map(entry => <li key={entry.memberId + ':' + entry.vaultId}>
            <div><strong>{entry.memberEmail || entry.memberId}</strong><small>{entry.vaultName || entry.vaultId} · {entry.memberRole}</small><AccessPermissions permissions={entry.permissions} /><small>{entry.reason}</small></div>
            <button className="zk-access-button" type="button" onClick={() => p.onIssueGrantFromQueue(entry)} disabled={!!p.issuingGrantQueueKey || p.isIssuingAllPendingGrants}>Issue grant <ArrowRight size={16} /></button>
          </li>)}</ul> : <AccessEmpty art="granted" title="No grants waiting" description="Eligible grants will appear after the invitation and approval requirements are met." />}
        </AccessState>
      </section>
    </div>
    <section className="zk-access-disclosure" id="access-invite-token" tabIndex={-1}><div className="zk-access-toolbar"><div><h4>Have an invitation token?</h4><p>Use a token when a direct invitation link is unavailable.</p></div><button type="button" className="zk-access-button" aria-expanded={p.showManualTokenFallback} onClick={p.onToggleManualTokenFallback}>{p.showManualTokenFallback ? 'Hide token entry' : 'Enter token'}</button></div>{p.showManualTokenFallback && <div className="zk-access-body zk-access-form"><label className="zk-access-field">Invitation token<input type="password" autoComplete="off" value={p.inviteAcceptToken} onChange={e => p.onInviteAcceptTokenChange(e.target.value)} placeholder="Paste invitation token" /></label><button type="button" className="zk-access-button" onClick={p.onAcceptInviteToken} disabled={p.isAcceptingInvite || !p.inviteAcceptToken.trim()}>{p.isAcceptingInvite ? 'Accepting…' : 'Accept invitation'}</button></div>}</section>
  </div>;
}

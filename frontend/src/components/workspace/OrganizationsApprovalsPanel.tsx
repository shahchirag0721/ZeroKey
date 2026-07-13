import type { Dispatch, SetStateAction } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type {
  OrganizationApprovalConfig,
  OrganizationApprovalConfigMatrixEntry,
  OrganizationApprovalQueueEntry,
  OrganizationPendingGrantQueueEntry,
  OrganizationRole,
} from '@/lib/organizationApi';

type ApprovalQueueStats = {
  pending: number;
  pendingOwner: number;
  escalated: number;
  ready: number;
  denied: number;
};

interface OrganizationsApprovalsPanelProps {
  activeFocus: string;
  onClearFocus: () => void;
  selectedOrganizationId: string;
  onRefreshApprovalQueue: () => void;
  isApprovalQueueLoading: boolean;
  onOpenOffboarding: () => void;
  approvalQueueStats: ApprovalQueueStats;
  onRefreshApprovalConfig: () => void;
  onSaveApprovalConfig: () => void;
  isApprovalConfigSaving: boolean;
  approvalMatrixDraft: OrganizationApprovalConfigMatrixEntry[];
  onApprovalMatrixDraftChange: Dispatch<SetStateAction<OrganizationApprovalConfigMatrixEntry[]>>;
  approvalConfig: OrganizationApprovalConfig;
  onApprovalConfigChange: Dispatch<SetStateAction<OrganizationApprovalConfig>>;
  formatDateTime: (value: string | null) => string;
  approvalQueue: OrganizationApprovalQueueEntry[];
  pendingGrantQueueByKey: Map<string, OrganizationPendingGrantQueueEntry>;
  issuingGrantQueueKey: string;
  onApprovalDecision: (entry: OrganizationApprovalQueueEntry, decision: 'approve' | 'deny') => void;
  onIssueGrantFromQueue: (entry: OrganizationPendingGrantQueueEntry) => void;
  onOpenInviteFlow: () => void;
}

export function OrganizationsApprovalsPanel({
  activeFocus,
  onClearFocus,
  selectedOrganizationId,
  onRefreshApprovalQueue,
  isApprovalQueueLoading,
  onOpenOffboarding,
  approvalQueueStats,
  onRefreshApprovalConfig,
  onSaveApprovalConfig,
  isApprovalConfigSaving,
  approvalMatrixDraft,
  onApprovalMatrixDraftChange,
  approvalConfig,
  onApprovalConfigChange,
  formatDateTime,
  approvalQueue,
  pendingGrantQueueByKey,
  issuingGrantQueueKey,
  onApprovalDecision,
  onIssueGrantFromQueue,
  onOpenInviteFlow,
}: OrganizationsApprovalsPanelProps) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/35 p-3">
        <div>
          <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Approval Queue</p>
          <p className="mt-1 text-sm font-semibold text-white">Review high-risk grant and policy requests before access is issued.</p>
          <p className="mt-1 text-xs text-slate-400">Queue -&gt; decision -&gt; issuance -&gt; audit evidence.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
            onClick={onRefreshApprovalQueue}
            disabled={!selectedOrganizationId || isApprovalQueueLoading}
          >
            {isApprovalQueueLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
            Refresh Queue
          </Button>
          <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={onOpenOffboarding}>
            Open Offboarding
          </Button>
        </div>
      </div>
      {activeFocus ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          Filter: {activeFocus}
          <button type="button" className="underline underline-offset-2" onClick={onClearFocus}>
            Clear
          </button>
        </div>
      ) : null}
      <div className="grid gap-3 md:grid-cols-4">
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-3 text-xs text-amber-100">Pending: {approvalQueueStats.pending + approvalQueueStats.pendingOwner + approvalQueueStats.escalated}</div>
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-3 text-xs text-emerald-100">
          Ready: {approvalQueueStats.ready}
        </div>
        <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-3 text-xs text-rose-100">
          Denied: {approvalQueueStats.denied}
        </div>
        <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-3 py-3 text-xs text-indigo-100">Escalated: {approvalQueueStats.escalated}</div>
      </div>

      <div className="rounded-xl border border-white/10 bg-slate-950/40 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Risk Matrix</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={onRefreshApprovalConfig}
              disabled={!selectedOrganizationId || isApprovalQueueLoading}
            >
              Refresh Matrix
            </Button>
            <Button
              type="button"
              size="sm"
              className="bg-cyan-500 text-black hover:bg-cyan-400"
              onClick={onSaveApprovalConfig}
              disabled={!selectedOrganizationId || isApprovalConfigSaving || approvalMatrixDraft.length === 0}
            >
              {isApprovalConfigSaving ? <RefreshCw className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
              Save Matrix
            </Button>
          </div>
        </div>
        <div className="mt-2 grid gap-2">
          {approvalMatrixDraft.length === 0 ? (
            <p className="text-xs text-slate-400">No matrix rows loaded yet.</p>
          ) : approvalMatrixDraft.map((row) => (
            <div key={row.id || row.riskLevel} className="grid gap-2 rounded-lg border border-white/10 bg-black/20 p-2 md:grid-cols-6">
              <div className="md:col-span-1">
                <p className="text-[10px] uppercase tracking-[0.12em] text-slate-400">Risk</p>
                <p className="mt-1 text-xs font-semibold text-white">{row.riskLevel}</p>
              </div>
              <label className="md:col-span-1">
                <p className="text-[10px] uppercase tracking-[0.12em] text-slate-400">Required</p>
                <Input
                  value={String(row.requiredApprovals)}
                  onChange={(event) => {
                    const next = Math.max(1, Math.min(5, Number.parseInt(event.target.value || '1', 10) || 1));
                    onApprovalMatrixDraftChange((current) => current.map((entry) => (
                      entry.id === row.id ? { ...entry, requiredApprovals: next } : entry
                    )));
                  }}
                  className="mt-1 h-8 border-white/10 bg-slate-950/70 text-xs"
                />
              </label>
              <label className="md:col-span-2">
                <p className="text-[10px] uppercase tracking-[0.12em] text-slate-400">Allowed Roles (comma)</p>
                <Input
                  value={row.allowedRoles.join(', ')}
                  onChange={(event) => {
                    const allowed = event.target.value
                      .split(',')
                      .map((entry) => entry.trim().toLowerCase())
                      .filter((entry): entry is OrganizationRole => (
                        entry === 'owner' || entry === 'admin' || entry === 'manager' || entry === 'member' || entry === 'guest'
                      ));
                    onApprovalMatrixDraftChange((current) => current.map((entry) => (
                      entry.id === row.id ? { ...entry, allowedRoles: Array.from(new Set(allowed)) } : entry
                    )));
                  }}
                  className="mt-1 h-8 border-white/10 bg-slate-950/70 text-xs"
                />
              </label>
              <label className="md:col-span-1">
                <p className="text-[10px] uppercase tracking-[0.12em] text-slate-400">Escalate (min)</p>
                <Input
                  value={String(row.escalateAfterMinutes)}
                  onChange={(event) => {
                    const next = Math.max(5, Math.min(43200, Number.parseInt(event.target.value || '240', 10) || 240));
                    onApprovalMatrixDraftChange((current) => current.map((entry) => (
                      entry.id === row.id ? { ...entry, escalateAfterMinutes: next } : entry
                    )));
                  }}
                  className="mt-1 h-8 border-white/10 bg-slate-950/70 text-xs"
                />
              </label>
              <label className="inline-flex items-center justify-between rounded-md border border-white/10 bg-slate-950/70 px-2 py-1 text-xs text-slate-200 md:col-span-1">
                Require owner
                <Switch
                  checked={row.requireOwner}
                  onCheckedChange={(checked) => {
                    onApprovalMatrixDraftChange((current) => current.map((entry) => (
                      entry.id === row.id ? { ...entry, requireOwner: checked } : entry
                    )));
                  }}
                />
              </label>
            </div>
          ))}
        </div>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          <label className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.12em] text-slate-400">Auto Deny After Minutes</p>
            <Input
              value={String(approvalConfig.autoDenyAfterMinutes || 1440)}
              onChange={(event) => {
                const next = Math.max(10, Math.min(43200, Number.parseInt(event.target.value || '1440', 10) || 1440));
                onApprovalConfigChange((current) => ({ ...current, autoDenyAfterMinutes: next }));
              }}
              className="mt-1 h-8 border-white/10 bg-slate-950/70 text-xs"
            />
          </label>
          <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-300">
            <p>Updated: {formatDateTime(approvalConfig.updatedAt || null)}</p>
            <p className="mt-1">Rows: {approvalMatrixDraft.length}</p>
          </div>
        </div>
      </div>

      {isApprovalQueueLoading ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-slate-950/35 p-5">
          <p className="text-sm text-slate-300">Loading approval queue...</p>
        </div>
      ) : approvalQueue.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-slate-950/35 p-5">
          <p className="text-sm font-semibold text-white">No pending approval requests right now.</p>
          <p className="mt-1 text-xs text-slate-400">Grant queue is clear. New sensitive requests will appear here.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={onOpenInviteFlow}>
              Open Invite Flow
            </Button>
            <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={onRefreshApprovalQueue} disabled={isApprovalQueueLoading}>
              {isApprovalQueueLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
              Refresh Queue
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {approvalQueue.map((entry) => {
            const queueEntry = pendingGrantQueueByKey.get(`${entry.memberId}:${entry.vaultId}`);
            return (
              <div key={`${entry.memberId}:${entry.vaultId}:approval`} className="rounded-lg border border-white/10 bg-slate-950/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-white">{entry.memberEmail || entry.memberId} {'->'} {entry.vaultName || entry.vaultId}</p>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] ${
                    entry.status === 'ready'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : entry.status === 'denied'
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                        : entry.status === 'escalated'
                          ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-200'
                          : entry.status === 'pending_owner'
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                            : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
                  }`}>
                    {entry.status.replace('_', ' ')}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Risk: {entry.riskLevel} | approvals: {entry.approvedCount}/{entry.requiredApprovals} | denied: {entry.deniedCount}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Governance: {entry.vaultGovernance.sensitivity} sensitivity | {entry.vaultGovernance.accessApprovalMode.replace(/_/g, ' ')} | floor {entry.vaultGovernance.effectiveApprovalRisk}
                </p>
                <p className="mt-1 text-xs text-slate-500">Escalate at: {formatDateTime(entry.escalateAt || null)} | role: {entry.memberRole}</p>
                <p className="mt-1 text-xs text-slate-500">Reason: {entry.reason}</p>
                {entry.approvals.length > 0 ? (
                  <div className="mt-2 rounded-md border border-white/10 bg-black/20 px-2 py-1 text-[11px] text-slate-300">
                    Latest decision: {entry.approvals[entry.approvals.length - 1].decision} by {entry.approvals[entry.approvals.length - 1].actorRole}
                  </div>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="bg-cyan-500 text-black hover:bg-cyan-400"
                    onClick={() => onApprovalDecision(entry, 'approve')}
                    disabled={!entry.canActorDecide || issuingGrantQueueKey === `approve:${entry.memberId}:${entry.vaultId}` || entry.status === 'denied'}
                  >
                    {issuingGrantQueueKey === `approve:${entry.memberId}:${entry.vaultId}` ? <RefreshCw className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                    Approve
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                    onClick={() => onApprovalDecision(entry, 'deny')}
                    disabled={!entry.canActorDecide || issuingGrantQueueKey === `deny:${entry.memberId}:${entry.vaultId}` || entry.status === 'denied'}
                  >
                    {issuingGrantQueueKey === `deny:${entry.memberId}:${entry.vaultId}` ? <RefreshCw className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                    Deny
                  </Button>
                  {entry.readyForIssuance && queueEntry ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
                      onClick={() => onIssueGrantFromQueue(queueEntry)}
                      disabled={issuingGrantQueueKey === `${entry.memberId}:${entry.vaultId}`}
                    >
                      {issuingGrantQueueKey === `${entry.memberId}:${entry.vaultId}` ? <RefreshCw className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                      Issue Grant
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

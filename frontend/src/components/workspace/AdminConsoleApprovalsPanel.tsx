import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { AlertTriangle, CheckCircle2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type {
  OrganizationApprovalConfig,
  OrganizationApprovalConfigMatrixEntry,
  OrganizationApprovalQueueEntry,
  OrganizationRole,
} from '@/lib/organizationApi';

type ApprovalQueueStats = {
  pending: number;
  pendingOwner: number;
  escalated: number;
  ready: number;
  denied: number;
};

interface AdminConsoleApprovalsPanelProps {
  canDecideApprovals: boolean;
  canEditApprovalMatrix: boolean;
  selectedOrganizationId: string;
  isApprovalQueueLoading: boolean;
  isApprovalConfigSaving: boolean;
  approvalConfig: OrganizationApprovalConfig;
  onApprovalConfigChange: Dispatch<SetStateAction<OrganizationApprovalConfig>>;
  approvalMatrixDraft: OrganizationApprovalConfigMatrixEntry[];
  onApprovalMatrixDraftChange: Dispatch<SetStateAction<OrganizationApprovalConfigMatrixEntry[]>>;
  approvalQueue: OrganizationApprovalQueueEntry[];
  approvalQueueStats: ApprovalQueueStats;
  onRefreshApprovalQueue: () => void;
  onRefreshApprovalConfig: () => void;
  onSaveApprovalConfig: () => void;
  approvalDecisionKey: string;
  onApprovalDecision: (entry: OrganizationApprovalQueueEntry, decision: 'approve' | 'deny', reason?: string) => void;
  formatDateTime: (value: string) => string;
}

export function AdminConsoleApprovalsPanel({
  canDecideApprovals,
  canEditApprovalMatrix,
  selectedOrganizationId,
  isApprovalQueueLoading,
  isApprovalConfigSaving,
  approvalConfig,
  onApprovalConfigChange,
  approvalMatrixDraft,
  onApprovalMatrixDraftChange,
  approvalQueue,
  approvalQueueStats,
  onRefreshApprovalQueue,
  onRefreshApprovalConfig,
  onSaveApprovalConfig,
  approvalDecisionKey,
  onApprovalDecision,
  formatDateTime,
}: AdminConsoleApprovalsPanelProps) {
  const [decisionReasonByRequestKey, setDecisionReasonByRequestKey] = useState<Record<string, string>>({});

  const pendingReviewCount = useMemo(
    () => approvalQueueStats.pending + approvalQueueStats.pendingOwner + approvalQueueStats.escalated,
    [approvalQueueStats.escalated, approvalQueueStats.pending, approvalQueueStats.pendingOwner],
  );

  const decisionModeText = canDecideApprovals
    ? 'Decision mode active. Aap queue se approve/deny directly kar sakte ho.'
    : 'Read-only mode. Approve/Deny decision ke liye manager/admin/owner scope chahiye.';
  const matrixModeText = canEditApprovalMatrix
    ? 'Matrix edit enabled. Save karne par approval policy runtime update ho jayegi.'
    : 'Matrix read-only hai. Save owner/admin ya approval-write scope ke liye restricted hai.';

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-indigo-500/25 bg-gradient-to-br from-indigo-500/10 via-cyan-500/10 to-card p-5 shadow-glass">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              Approvals & Exceptions
            </div>
            <p className="mt-3 text-2xl font-bold text-foreground">High-Risk Access Decision Pipeline</p>
            <p className="mt-1 text-sm text-foreground">
              Queue - decision - exception handling - audit trail. Admin control-plane se risk approvals manage karo.
            </p>
            <p className="mt-3 inline-flex items-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-700">
              {decisionModeText}
            </p>
          </div>
          <div className="w-full max-w-sm rounded-xl border border-border bg-black/25 p-3">
            <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Queue Controls</p>
            <p className="mt-1 text-sm text-foreground">{matrixModeText}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className="border-border bg-card text-foreground hover:bg-card"
                onClick={onRefreshApprovalQueue}
                disabled={!selectedOrganizationId || isApprovalQueueLoading}
              >
                {isApprovalQueueLoading ? <ZeroKeyMark  className="mr-1 h-3.5 w-3.5" /> : null}
                Refresh Queue
              </Button>
              <Button
                type="button"
                variant="outline"
                className="border-border bg-card text-foreground hover:bg-card"
                onClick={onRefreshApprovalConfig}
                disabled={!selectedOrganizationId || isApprovalQueueLoading}
              >
                Refresh Matrix
              </Button>
              <Button
                type="button"
                className="bg-cyan-500 text-black hover:bg-cyan-400"
                onClick={onSaveApprovalConfig}
                disabled={!selectedOrganizationId || isApprovalConfigSaving || approvalMatrixDraft.length === 0 || !canEditApprovalMatrix}
              >
                {isApprovalConfigSaving ? <ZeroKeyMark  className="mr-1 h-3.5 w-3.5" /> : null}
                Save Matrix
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-amber-700">Pending Review</p>
            <AlertTriangle className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{pendingReviewCount}</p>
          <p className="text-xs text-amber-700">Pending + escalated + owner-gated</p>
        </div>
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-700">Pending</p>
            <AlertTriangle className="h-4 w-4 text-cyan-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{approvalQueueStats.pending}</p>
          <p className="text-xs text-cyan-700">Standard pending decisions</p>
        </div>
        <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-indigo-700">Escalated</p>
            <AlertTriangle className="h-4 w-4 text-indigo-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{approvalQueueStats.escalated}</p>
          <p className="text-xs text-indigo-700">SLA breach or delayed approvals</p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-700">Ready</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{approvalQueueStats.ready}</p>
          <p className="text-xs text-emerald-700">Threshold reached</p>
        </div>
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-rose-700">Denied</p>
            <AlertTriangle className="h-4 w-4 text-rose-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{approvalQueueStats.denied}</p>
          <p className="text-xs text-rose-700">Rejected exception requests</p>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-3">
        <p className="text-xs uppercase tracking-[0.14em] text-muted-foreground">Risk Matrix</p>
        <div className="mt-2 grid gap-2">
          {approvalMatrixDraft.length === 0 ? (
            <p className="text-xs text-muted-foreground">No matrix rows loaded yet.</p>
          ) : approvalMatrixDraft.map((row) => (
            <div key={row.id || row.riskLevel} className="grid gap-2 rounded-lg border border-border bg-black/20 p-2 md:grid-cols-6">
              <div className="md:col-span-1">
                <p className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Risk</p>
                <p className="mt-1 text-xs font-semibold text-foreground">{row.riskLevel}</p>
              </div>
              <label className="md:col-span-1">
                <p className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Required</p>
                <Input
                  value={String(row.requiredApprovals)}
                  onChange={(event) => {
                    const next = Math.max(1, Math.min(5, Number.parseInt(event.target.value || '1', 10) || 1));
                    onApprovalMatrixDraftChange((current) => current.map((entry) => (
                      entry.id === row.id ? { ...entry, requiredApprovals: next } : entry
                    )));
                  }}
                  className="mt-1 h-8 border-border bg-card text-xs"
                  disabled={!canEditApprovalMatrix}
                />
              </label>
              <label className="md:col-span-2">
                <p className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Allowed Roles (comma)</p>
                <Input
                  value={row.allowedRoles.join(', ')}
                  onChange={(event) => {
                    const allowed = event.target.value
                      .split(',')
                      .map((entry) => entry.trim().toLowerCase())
                      .filter((entry): entry is OrganizationRole => (
                        entry === 'owner' || entry === 'admin' || entry === 'manager' || entry === 'member' || entry === 'guest' || entry === 'auditor'
                      ));
                    onApprovalMatrixDraftChange((current) => current.map((entry) => (
                      entry.id === row.id ? { ...entry, allowedRoles: Array.from(new Set(allowed)) } : entry
                    )));
                  }}
                  className="mt-1 h-8 border-border bg-card text-xs"
                  disabled={!canEditApprovalMatrix}
                />
              </label>
              <label className="md:col-span-1">
                <p className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Escalate (min)</p>
                <Input
                  value={String(row.escalateAfterMinutes)}
                  onChange={(event) => {
                    const next = Math.max(5, Math.min(43200, Number.parseInt(event.target.value || '240', 10) || 240));
                    onApprovalMatrixDraftChange((current) => current.map((entry) => (
                      entry.id === row.id ? { ...entry, escalateAfterMinutes: next } : entry
                    )));
                  }}
                  className="mt-1 h-8 border-border bg-card text-xs"
                  disabled={!canEditApprovalMatrix}
                />
              </label>
              <label className="inline-flex items-center justify-between rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground md:col-span-1">
                Require owner
                <Switch
                  checked={row.requireOwner}
                  onCheckedChange={(checked) => {
                    onApprovalMatrixDraftChange((current) => current.map((entry) => (
                      entry.id === row.id ? { ...entry, requireOwner: checked } : entry
                    )));
                  }}
                  disabled={!canEditApprovalMatrix}
                />
              </label>
            </div>
          ))}
        </div>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          <label className="rounded-lg border border-border bg-black/20 px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Auto Deny After Minutes</p>
            <Input
              value={String(approvalConfig.autoDenyAfterMinutes || 1440)}
              onChange={(event) => {
                const next = Math.max(10, Math.min(43200, Number.parseInt(event.target.value || '1440', 10) || 1440));
                onApprovalConfigChange((current) => ({ ...current, autoDenyAfterMinutes: next }));
              }}
              className="mt-1 h-8 border-border bg-card text-xs"
              disabled={!canEditApprovalMatrix}
            />
          </label>
          <div className="rounded-lg border border-border bg-black/20 px-3 py-2 text-xs text-muted-foreground">
            <p>Updated: {formatDateTime(approvalConfig.updatedAt || '')}</p>
            <p className="mt-1">Rows: {approvalMatrixDraft.length}</p>
          </div>
        </div>
      </div>

      {isApprovalQueueLoading ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-5">
          <p className="text-sm text-muted-foreground">Loading approval queue...</p>
        </div>
      ) : approvalQueue.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-5">
          <p className="text-sm font-semibold text-foreground">No pending approval requests right now.</p>
          <p className="mt-1 text-xs text-muted-foreground">High-risk exception queue clear hai.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {approvalQueue.map((entry) => {
            const queueKey = `${entry.memberId}:${entry.vaultId}`;
            const decisionReason = decisionReasonByRequestKey[entry.requestKey] || '';
            const isApproveBusy = approvalDecisionKey === `approve:${queueKey}`;
            const isDenyBusy = approvalDecisionKey === `deny:${queueKey}`;
            return (
              <div key={entry.requestKey || queueKey} className="rounded-lg border border-border bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground">{entry.memberEmail || entry.memberId} {'->'} {entry.vaultName || entry.vaultId}</p>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] ${
                    entry.status === 'ready'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700'
                      : entry.status === 'denied'
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-700'
                        : entry.status === 'escalated'
                          ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-700'
                          : entry.status === 'pending_owner'
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-700'
                            : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-700'
                  }`}>
                    {entry.status.replace('_', ' ')}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Risk: {entry.riskLevel} | approvals: {entry.approvedCount}/{entry.requiredApprovals} | denied: {entry.deniedCount}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Governance: {entry.vaultGovernance.sensitivity} sensitivity | {entry.vaultGovernance.accessApprovalMode.replace(/_/g, ' ')} | floor {entry.vaultGovernance.effectiveApprovalRisk}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Escalate at: {formatDateTime(entry.escalateAt || '')} | allowed roles: {entry.allowedRoles.join(', ') || 'n/a'}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Reason: {entry.reason || 'n/a'}</p>
                {entry.approvals.length > 0 ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Latest decision: {entry.approvals[entry.approvals.length - 1].decision} by {entry.approvals[entry.approvals.length - 1].actorRole}
                  </p>
                ) : null}
                <label className="mt-2 block">
                  <p className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Decision Reason (optional)</p>
                  <Input
                    value={decisionReason}
                    onChange={(event) => {
                      const nextValue = event.target.value;
                      setDecisionReasonByRequestKey((current) => ({
                        ...current,
                        [entry.requestKey]: nextValue,
                      }));
                    }}
                    placeholder="manual review reason"
                    className="mt-1 h-8 border-border bg-card text-xs"
                    disabled={!canDecideApprovals}
                  />
                </label>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="bg-cyan-500 text-black hover:bg-cyan-400"
                    onClick={() => onApprovalDecision(entry, 'approve', decisionReason)}
                    disabled={!canDecideApprovals || !entry.canActorDecide || isApproveBusy || entry.status === 'denied'}
                  >
                    {isApproveBusy ? <ZeroKeyMark  className="mr-1 h-3.5 w-3.5" /> : null}
                    Approve
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="border-border bg-card text-foreground hover:bg-card"
                    onClick={() => onApprovalDecision(entry, 'deny', decisionReason)}
                    disabled={!canDecideApprovals || !entry.canActorDecide || isDenyBusy || entry.status === 'denied'}
                  >
                    {isDenyBusy ? <ZeroKeyMark  className="mr-1 h-3.5 w-3.5" /> : null}
                    Deny
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

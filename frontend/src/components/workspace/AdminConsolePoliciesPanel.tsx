import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import type { Dispatch, SetStateAction } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Settings2, ShieldCheck } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type { OrganizationPolicyState } from '@/lib/organizationApi';

interface AdminConsolePoliciesPanelProps {
  canEditAdminPolicies: boolean;
  isPolicySaving: boolean;
  selectedOrganizationId: string;
  onSavePolicyControls: () => void;
  lastPolicyUpdatedAt: string;
  formatDateTime: (value: string) => string;
  enabledPolicyCount: number;
  disabledPolicyCount: number;
  policyBinaryCount: number;
  sessionTimeoutMinutes: number;
  policyHardeningState: string;
  policyDraft: OrganizationPolicyState;
  setPolicyDraft: Dispatch<SetStateAction<OrganizationPolicyState>>;
}

export function AdminConsolePoliciesPanel({
  canEditAdminPolicies,
  isPolicySaving,
  selectedOrganizationId,
  onSavePolicyControls,
  lastPolicyUpdatedAt,
  formatDateTime,
  enabledPolicyCount,
  disabledPolicyCount,
  policyBinaryCount,
  sessionTimeoutMinutes,
  policyHardeningState,
  policyDraft,
  setPolicyDraft,
}: AdminConsolePoliciesPanelProps) {
  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-amber-500/20 bg-gradient-to-br from-amber-500/10 via-orange-500/10 to-card p-5 shadow-glass">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-700">
              <Settings2 className="h-3.5 w-3.5" />
              Policy Engine
            </div>
            <p className="mt-3 text-2xl font-bold text-foreground">Policy Enforcement Snapshot</p>
            <p className="mt-1 text-sm text-foreground">
              Authentication, session, sharing/reveal, admin, and lifecycle policy posture ka current state.
            </p>
            <p className="mt-3 inline-flex items-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-700">
              {canEditAdminPolicies
                ? 'Owner/Admin edit mode active. Policy changes can be saved directly from Admin Console.'
                : 'Read-only mode for manager. Policy edit owner/admin scope me locked hai.'}
            </p>
          </div>
          <div className="w-full max-w-sm rounded-xl border border-border bg-black/25 p-3">
            <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Edit Controls</p>
            <p className="mt-1 text-sm text-foreground">
              {canEditAdminPolicies
                ? 'Policy controls yahin se update ho sakte hain. Save ke baad organization runtime enforcement apply hoga.'
                : 'Manager mode me controls visible hain, but save owner/admin ke liye restricted hai.'}
            </p>
            <button
              type="button"
              onClick={onSavePolicyControls}
              disabled={!canEditAdminPolicies || isPolicySaving || !selectedOrganizationId}
              className="mt-3 inline-flex items-center gap-2 rounded-lg border border-border bg-cyan-500/80 px-3 py-2 text-xs font-semibold text-black hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isPolicySaving ? <ZeroKeyMark  className="h-3.5 w-3.5" /> : null}
              Save Policy Controls
            </button>
            {lastPolicyUpdatedAt ? (
              <p className="mt-2 text-xs text-muted-foreground">Last saved: {formatDateTime(lastPolicyUpdatedAt)}</p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-700">Enabled Rules</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{enabledPolicyCount}</p>
          <p className="text-xs text-emerald-700">Out of {policyBinaryCount} binary controls</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-amber-700">Disabled Rules</p>
            <AlertTriangle className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{disabledPolicyCount}</p>
          <p className="text-xs text-amber-700">Potential hardening opportunities</p>
        </div>
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-700">Session Timeout</p>
            <Activity className="h-4 w-4 text-cyan-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{sessionTimeoutMinutes} min</p>
          <p className="text-xs text-cyan-700">Auto-session closure window</p>
        </div>
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-violet-700">Hardening Mode</p>
            <ShieldCheck className="h-4 w-4 text-violet-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{policyHardeningState}</p>
          <p className="text-xs text-violet-700">Derived from enabled rules + timeout</p>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
          <p className="text-sm font-semibold text-foreground">Authentication & Privileged Access</p>
          <div className="mt-3 space-y-2 text-sm">
            <label className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-foreground">
              <span>Require MFA</span>
              <Switch
                checked={policyDraft.requireMfa}
                onCheckedChange={(checked) => setPolicyDraft((prev) => ({ ...prev, requireMfa: checked }))}
                disabled={!canEditAdminPolicies}
              />
            </label>
            <label className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-foreground">
              <span>Require Admin Passkey</span>
              <Switch
                checked={policyDraft.requireAdminPasskey}
                onCheckedChange={(checked) => setPolicyDraft((prev) => ({ ...prev, requireAdminPasskey: checked }))}
                disabled={!canEditAdminPolicies}
              />
            </label>
            <label className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-foreground">
              <span>Require Device Approval</span>
              <Switch
                checked={policyDraft.requireDeviceApproval}
                onCheckedChange={(checked) => setPolicyDraft((prev) => ({ ...prev, requireDeviceApproval: checked }))}
                disabled={!canEditAdminPolicies}
              />
            </label>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
          <p className="text-sm font-semibold text-foreground">Session & Data Protection</p>
          <div className="mt-3 space-y-2 text-sm">
            <label className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-foreground">
              <span>Step-up for Export</span>
              <Switch
                checked={policyDraft.requireStepUpForExport}
                onCheckedChange={(checked) => setPolicyDraft((prev) => ({ ...prev, requireStepUpForExport: checked }))}
                disabled={!canEditAdminPolicies}
              />
            </label>
            <label className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-foreground">
              <span>Restrict External Sharing</span>
              <Switch
                checked={policyDraft.restrictExternalSharing}
                onCheckedChange={(checked) => setPolicyDraft((prev) => ({ ...prev, restrictExternalSharing: checked }))}
                disabled={!canEditAdminPolicies}
              />
            </label>
            <label className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-foreground">
              <span>Restrict Quick Unlock</span>
              <Switch
                checked={policyDraft.restrictQuickUnlock}
                onCheckedChange={(checked) => setPolicyDraft((prev) => ({ ...prev, restrictQuickUnlock: checked }))}
                disabled={!canEditAdminPolicies}
              />
            </label>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-black/20 px-3 py-2 text-foreground">
              <span>Session Timeout</span>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={5}
                  max={43200}
                  value={String(policyDraft.sessionTimeoutMinutes)}
                  onChange={(event) => setPolicyDraft((prev) => ({
                    ...prev,
                    sessionTimeoutMinutes: Number.parseInt(event.target.value || '30', 10) || 30,
                  }))}
                  disabled={!canEditAdminPolicies}
                  className="h-8 w-24 bg-card border-border px-2 text-xs"
                />
                <span className="text-xs text-cyan-700">min</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

import type { Dispatch, SetStateAction } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type { OrganizationPolicyState } from '@/lib/organizationApi';

interface OrganizationsPoliciesPanelProps {
  activeFocus: string;
  onNavigateToTab: (tab: 'policies', focus?: string) => void;
  onRefreshPolicies: (organizationId: string) => void;
  selectedOrganizationId: string;
  isPoliciesLoading: boolean;
  policyDraft: OrganizationPolicyState;
  setPolicyDraft: Dispatch<SetStateAction<OrganizationPolicyState>>;
  canManagePolicies: boolean;
  onSavePolicies: () => void;
  isSavingPolicies: boolean;
  lastPolicyUpdatedAt: string | null;
  formatDateTime: (value: string | null) => string;
}

export function OrganizationsPoliciesPanel({
  activeFocus,
  onNavigateToTab,
  onRefreshPolicies,
  selectedOrganizationId,
  isPoliciesLoading,
  policyDraft,
  setPolicyDraft,
  canManagePolicies,
  onSavePolicies,
  isSavingPolicies,
  lastPolicyUpdatedAt,
  formatDateTime,
}: OrganizationsPoliciesPanelProps) {
  return (
    <div className="space-y-3">
      {activeFocus ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
          Filter: {activeFocus}
          <button type="button" className="underline underline-offset-2" onClick={() => onNavigateToTab('policies')}>
            Clear
          </button>
        </div>
      ) : null}
      <Button
        type="button"
        variant="outline"
        className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
        onClick={() => onRefreshPolicies(selectedOrganizationId)}
        disabled={isPoliciesLoading}
      >
        {isPoliciesLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
        Refresh Policy
      </Button>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2 text-sm text-slate-200">
          Require MFA
          <Switch
            checked={policyDraft.requireMfa}
            onCheckedChange={(checked) => setPolicyDraft((prev) => ({ ...prev, requireMfa: checked }))}
            disabled={!canManagePolicies}
          />
        </label>
        <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2 text-sm text-slate-200">
          Admin passkey
          <Switch
            checked={policyDraft.requireAdminPasskey}
            onCheckedChange={(checked) => setPolicyDraft((prev) => ({ ...prev, requireAdminPasskey: checked }))}
            disabled={!canManagePolicies}
          />
        </label>
        <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2 text-sm text-slate-200">
          Step-up for export
          <Switch
            checked={policyDraft.requireStepUpForExport}
            onCheckedChange={(checked) => setPolicyDraft((prev) => ({ ...prev, requireStepUpForExport: checked }))}
            disabled={!canManagePolicies}
          />
        </label>
        <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2 text-sm text-slate-200">
          Restrict external sharing
          <Switch
            checked={policyDraft.restrictExternalSharing}
            onCheckedChange={(checked) => setPolicyDraft((prev) => ({ ...prev, restrictExternalSharing: checked }))}
            disabled={!canManagePolicies}
          />
        </label>
        <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2 text-sm text-slate-200">
          Restrict quick unlock
          <Switch
            checked={policyDraft.restrictQuickUnlock}
            onCheckedChange={(checked) => setPolicyDraft((prev) => ({ ...prev, restrictQuickUnlock: checked }))}
            disabled={!canManagePolicies}
          />
        </label>
        <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2 text-sm text-slate-200">
          Require device approval
          <Switch
            checked={policyDraft.requireDeviceApproval}
            onCheckedChange={(checked) => setPolicyDraft((prev) => ({ ...prev, requireDeviceApproval: checked }))}
            disabled={!canManagePolicies}
          />
        </label>
      </div>
      <Input
        type="number"
        min={5}
        max={43200}
        value={String(policyDraft.sessionTimeoutMinutes)}
        onChange={(event) => setPolicyDraft((prev) => ({ ...prev, sessionTimeoutMinutes: Number.parseInt(event.target.value || '30', 10) || 30 }))}
        className="max-w-xs bg-slate-950/50 border-white/10"
        disabled={!canManagePolicies}
      />
      <Button
        type="button"
        className="bg-cyan-500 text-black hover:bg-cyan-400"
        onClick={onSavePolicies}
        disabled={isSavingPolicies || !selectedOrganizationId || !canManagePolicies}
      >
        {isSavingPolicies ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
        Save Policies
      </Button>
      {!canManagePolicies ? <p className="text-xs text-amber-300">Current role is read-only for policy changes.</p> : null}
      {lastPolicyUpdatedAt ? <p className="text-xs text-slate-400">Last updated: {formatDateTime(lastPolicyUpdatedAt)}</p> : null}
    </div>
  );
}

import type { Dispatch, SetStateAction } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type {
  OrganizationPolicyEngineActionType,
  OrganizationPolicyEngineConditionField,
  OrganizationPolicyEngineOperator,
  OrganizationPolicyEngineRule,
  OrganizationPolicyEngineScopeType,
} from '@/lib/organizationApi';

type PolicyEngineRuleDraft = {
  name: string;
  description: string;
  enabled: boolean;
  priority: number;
  scopeType: OrganizationPolicyEngineScopeType;
  scopeId: string;
  conditionField: OrganizationPolicyEngineConditionField;
  conditionOperator: OrganizationPolicyEngineOperator;
  conditionValue: string;
  actionType: OrganizationPolicyEngineActionType;
  actionValue: string;
};

interface OrganizationsPolicyEnginePanelProps {
  activeFocus: string;
  onNavigateToTab: (tab: 'policy-engine' | 'security-center' | 'policies' | 'audit-logs' | 'reports', focus?: string) => void;
  onCopyCurrentViewLink: () => void;
  selectedOrganizationId: string;
  isPolicyEngineLoading: boolean;
  onRefreshPolicyEngineRules: () => void;
  policyEngineRules: OrganizationPolicyEngineRule[];
  lastPolicyEngineUpdatedAt: string;
  formatDateTime: (value: string | null) => string;
  canManagePolicyEngineRules: boolean;
  onTogglePolicyEngineRule: (ruleId: string, enabled: boolean) => void;
  onDeletePolicyEngineRule: (ruleId: string) => void;
  policyRuleDraft: PolicyEngineRuleDraft;
  setPolicyRuleDraft: Dispatch<SetStateAction<PolicyEngineRuleDraft>>;
  policyEngineScopeOptions: OrganizationPolicyEngineScopeType[];
  policyEngineConditionFieldOptions: OrganizationPolicyEngineConditionField[];
  policyEngineOperatorOptions: OrganizationPolicyEngineOperator[];
  policyEngineActionTypeOptions: OrganizationPolicyEngineActionType[];
  onAddPolicyEngineRule: () => void;
  onSavePolicyEngineRules: () => void;
  isPolicyEngineSaving: boolean;
}

export function OrganizationsPolicyEnginePanel({
  activeFocus,
  onNavigateToTab,
  onCopyCurrentViewLink,
  selectedOrganizationId,
  isPolicyEngineLoading,
  onRefreshPolicyEngineRules,
  policyEngineRules,
  lastPolicyEngineUpdatedAt,
  formatDateTime,
  canManagePolicyEngineRules,
  onTogglePolicyEngineRule,
  onDeletePolicyEngineRule,
  policyRuleDraft,
  setPolicyRuleDraft,
  policyEngineScopeOptions,
  policyEngineConditionFieldOptions,
  policyEngineOperatorOptions,
  policyEngineActionTypeOptions,
  onAddPolicyEngineRule,
  onSavePolicyEngineRules,
  isPolicyEngineSaving,
}: OrganizationsPolicyEnginePanelProps) {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-white/10 bg-slate-950/35 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs uppercase tracking-[0.12em] text-slate-300">Open Panels</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-8 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
              onClick={onCopyCurrentViewLink}
            >
              Copy view link
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-8 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
              onClick={onRefreshPolicyEngineRules}
              disabled={isPolicyEngineLoading}
            >
              {isPolicyEngineLoading ? <RefreshCw className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
              Refresh Rules
            </Button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigateToTab('security-center')}
            className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
          >
            Open Security Center
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('policies')}
            className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
          >
            Open Policy Baseline
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('audit-logs', 'recent')}
            className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
          >
            Open Recent Audit
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('reports', 'policy_compliance')}
            className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
          >
            Open Policy Compliance
          </button>
        </div>
      </div>
      {activeFocus ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-100">
          Filter: {activeFocus}
          <button type="button" className="underline underline-offset-2" onClick={() => onNavigateToTab('policy-engine')}>
            Clear
          </button>
        </div>
      ) : null}
      <div className="grid gap-3 md:grid-cols-4">
        <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-3 text-xs text-cyan-100">
          Total rules: <span className="font-semibold text-white">{policyEngineRules.length}</span>
        </div>
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-3 text-xs text-emerald-100">
          Enabled: <span className="font-semibold text-white">{policyEngineRules.filter((rule) => rule.enabled).length}</span>
        </div>
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-3 text-xs text-amber-100">
          High priority: <span className="font-semibold text-white">{policyEngineRules.filter((rule) => rule.priority <= 10).length}</span>
        </div>
        <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-3 py-3 text-xs text-indigo-100">
          Last updated: <span className="font-semibold text-white">{lastPolicyEngineUpdatedAt ? formatDateTime(lastPolicyEngineUpdatedAt) : 'n/a'}</span>
        </div>
      </div>

      <div className="rounded-xl border border-white/10 bg-slate-950/40 p-3">
        {policyEngineRules.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 bg-black/20 p-4">
            <p className="text-sm font-semibold text-white">No advanced policy rules yet.</p>
            <p className="mt-1 text-xs text-slate-400">Create condition-based governance rules for role/group/vault scoped controls.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {policyEngineRules.map((rule) => (
              <div key={rule.id} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-white">{rule.name}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-slate-300">
                      p{rule.priority}
                    </span>
                    <span className="rounded-full border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-cyan-200">
                      {rule.scope.scopeType}{rule.scope.scopeId ? `:${rule.scope.scopeId}` : ''}
                    </span>
                    <Switch
                      checked={rule.enabled}
                      onCheckedChange={(checked) => onTogglePolicyEngineRule(rule.id, checked)}
                      disabled={!canManagePolicyEngineRules}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="border-rose-500/35 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20"
                      onClick={() => onDeletePolicyEngineRule(rule.id)}
                      disabled={!canManagePolicyEngineRules}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
                {rule.description ? <p className="mt-1 text-xs text-slate-400">{rule.description}</p> : null}
                <p className="mt-2 text-[11px] text-slate-300">
                  IF {rule.conditions.map((condition) => `${condition.field} ${condition.operator} ${condition.value}`).join(' AND ')}
                </p>
                <p className="mt-1 text-[11px] text-slate-300">
                  THEN {rule.actions.map((action) => `${action.type}${action.value ? `(${action.value})` : ''}`).join(', ')}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-white/10 bg-slate-950/35 p-4 space-y-3">
        <p className="text-sm font-semibold text-white">Create Rule</p>
        <div className="grid gap-3 md:grid-cols-2">
          <Input
            value={policyRuleDraft.name}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, name: event.target.value }))}
            placeholder="Rule name"
            className="bg-slate-950/70 border-white/10"
            disabled={!canManagePolicyEngineRules}
          />
          <Input
            value={policyRuleDraft.description}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, description: event.target.value }))}
            placeholder="Rule description"
            className="bg-slate-950/70 border-white/10"
            disabled={!canManagePolicyEngineRules}
          />
          <Input
            type="number"
            min={1}
            max={1000}
            value={String(policyRuleDraft.priority)}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, priority: Number.parseInt(event.target.value || '100', 10) || 100 }))}
            className="bg-slate-950/70 border-white/10"
            disabled={!canManagePolicyEngineRules}
          />
          <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-slate-200">
            Enabled
            <Switch checked={policyRuleDraft.enabled} onCheckedChange={(checked) => setPolicyRuleDraft((prev) => ({ ...prev, enabled: checked }))} disabled={!canManagePolicyEngineRules} />
          </label>
          <select
            value={policyRuleDraft.scopeType}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, scopeType: event.target.value as OrganizationPolicyEngineScopeType }))}
            className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
            disabled={!canManagePolicyEngineRules}
          >
            {policyEngineScopeOptions.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
          <Input
            value={policyRuleDraft.scopeId}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, scopeId: event.target.value }))}
            placeholder="Scope id (role/group/vault)"
            className="bg-slate-950/70 border-white/10"
            disabled={!canManagePolicyEngineRules}
          />
          <select
            value={policyRuleDraft.conditionField}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, conditionField: event.target.value as OrganizationPolicyEngineConditionField }))}
            className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
            disabled={!canManagePolicyEngineRules}
          >
            {policyEngineConditionFieldOptions.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
          <select
            value={policyRuleDraft.conditionOperator}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, conditionOperator: event.target.value as OrganizationPolicyEngineOperator }))}
            className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
            disabled={!canManagePolicyEngineRules}
          >
            {policyEngineOperatorOptions.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
          <Input
            value={policyRuleDraft.conditionValue}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, conditionValue: event.target.value }))}
            placeholder="Condition value"
            className="bg-slate-950/70 border-white/10"
            disabled={!canManagePolicyEngineRules}
          />
          <select
            value={policyRuleDraft.actionType}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, actionType: event.target.value as OrganizationPolicyEngineActionType }))}
            className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
            disabled={!canManagePolicyEngineRules}
          >
            {policyEngineActionTypeOptions.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
          <Input
            value={policyRuleDraft.actionValue}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, actionValue: event.target.value }))}
            placeholder="Action value (optional)"
            className="bg-slate-950/70 border-white/10"
            disabled={!canManagePolicyEngineRules}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={onAddPolicyEngineRule} disabled={!canManagePolicyEngineRules}>
            Add Rule
          </Button>
          <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={onSavePolicyEngineRules} disabled={isPolicyEngineSaving || !selectedOrganizationId || !canManagePolicyEngineRules}>
            {isPolicyEngineSaving ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
            Save Rule Set
          </Button>
        </div>
        {!canManagePolicyEngineRules ? <p className="text-xs text-amber-300">Current role is read-only for policy engine changes.</p> : null}
      </div>
    </div>
  );
}

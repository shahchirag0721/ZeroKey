import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import type { Dispatch, SetStateAction } from 'react';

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
      <div className="rounded-xl border border-border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Open Panels</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-8 border-border bg-card px-3 text-xs text-foreground hover:bg-card"
              onClick={onCopyCurrentViewLink}
            >
              Copy view link
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-8 border-border bg-card px-3 text-xs text-foreground hover:bg-card"
              onClick={onRefreshPolicyEngineRules}
              disabled={isPolicyEngineLoading}
            >
              {isPolicyEngineLoading ? <ZeroKeyMark  className="h-3.5 w-3.5 mr-1" /> : null}
              Refresh Rules
            </Button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigateToTab('security-center')}
            className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground transition hover:border-border hover:bg-card"
          >
            Open Security Center
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('policies')}
            className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground transition hover:border-border hover:bg-card"
          >
            Open Policy Baseline
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('audit-logs', 'recent')}
            className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground transition hover:border-border hover:bg-card"
          >
            Open Recent Audit
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('reports', 'policy_compliance')}
            className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground transition hover:border-border hover:bg-card"
          >
            Open Policy Compliance
          </button>
        </div>
      </div>
      {activeFocus ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-700">
          Filter: {activeFocus}
          <button type="button" className="underline underline-offset-2" onClick={() => onNavigateToTab('policy-engine')}>
            Clear
          </button>
        </div>
      ) : null}
      <div className="grid gap-3 md:grid-cols-4">
        <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-3 text-xs text-cyan-700">
          Total rules: <span className="font-semibold text-foreground">{policyEngineRules.length}</span>
        </div>
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-3 text-xs text-emerald-700">
          Enabled: <span className="font-semibold text-foreground">{policyEngineRules.filter((rule) => rule.enabled).length}</span>
        </div>
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-3 text-xs text-amber-700">
          High priority: <span className="font-semibold text-foreground">{policyEngineRules.filter((rule) => rule.priority <= 10).length}</span>
        </div>
        <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-3 py-3 text-xs text-indigo-700">
          Last updated: <span className="font-semibold text-foreground">{lastPolicyEngineUpdatedAt ? formatDateTime(lastPolicyEngineUpdatedAt) : 'n/a'}</span>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-3">
        {policyEngineRules.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border zk-org-inset p-4">
            <p className="text-sm font-semibold text-foreground">No advanced policy rules yet.</p>
            <p className="mt-1 text-xs text-muted-foreground">Create condition-based governance rules for role/group/vault scoped controls.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {policyEngineRules.map((rule) => (
              <div key={rule.id} className="rounded-lg border border-border zk-org-inset px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground">{rule.name}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                      p{rule.priority}
                    </span>
                    <span className="rounded-full border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-cyan-700">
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
                      className="border-rose-500/35 bg-rose-500/10 text-rose-700 hover:bg-rose-500/20"
                      onClick={() => onDeletePolicyEngineRule(rule.id)}
                      disabled={!canManagePolicyEngineRules}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
                {rule.description ? <p className="mt-1 text-xs text-muted-foreground">{rule.description}</p> : null}
                <p className="mt-2 text-[11px] text-muted-foreground">
                  IF {rule.conditions.map((condition) => `${condition.field} ${condition.operator} ${condition.value}`).join(' AND ')}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  THEN {rule.actions.map((action) => `${action.type}${action.value ? `(${action.value})` : ''}`).join(', ')}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <p className="text-sm font-semibold text-foreground">Create Rule</p>
        <div className="grid gap-3 md:grid-cols-2">
          <Input
            value={policyRuleDraft.name}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, name: event.target.value }))}
            placeholder="Rule name"
            className="bg-card border-border"
            disabled={!canManagePolicyEngineRules}
          />
          <Input
            value={policyRuleDraft.description}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, description: event.target.value }))}
            placeholder="Rule description"
            className="bg-card border-border"
            disabled={!canManagePolicyEngineRules}
          />
          <Input
            type="number"
            min={1}
            max={1000}
            value={String(policyRuleDraft.priority)}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, priority: Number.parseInt(event.target.value || '100', 10) || 100 }))}
            className="bg-card border-border"
            disabled={!canManagePolicyEngineRules}
          />
          <label className="inline-flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground">
            Enabled
            <Switch checked={policyRuleDraft.enabled} onCheckedChange={(checked) => setPolicyRuleDraft((prev) => ({ ...prev, enabled: checked }))} disabled={!canManagePolicyEngineRules} />
          </label>
          <select
            value={policyRuleDraft.scopeType}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, scopeType: event.target.value as OrganizationPolicyEngineScopeType }))}
            className="h-10 rounded-md border border-border bg-card px-3 text-sm text-foreground"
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
            className="bg-card border-border"
            disabled={!canManagePolicyEngineRules}
          />
          <select
            value={policyRuleDraft.conditionField}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, conditionField: event.target.value as OrganizationPolicyEngineConditionField }))}
            className="h-10 rounded-md border border-border bg-card px-3 text-sm text-foreground"
            disabled={!canManagePolicyEngineRules}
          >
            {policyEngineConditionFieldOptions.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
          <select
            value={policyRuleDraft.conditionOperator}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, conditionOperator: event.target.value as OrganizationPolicyEngineOperator }))}
            className="h-10 rounded-md border border-border bg-card px-3 text-sm text-foreground"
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
            className="bg-card border-border"
            disabled={!canManagePolicyEngineRules}
          />
          <select
            value={policyRuleDraft.actionType}
            onChange={(event) => setPolicyRuleDraft((prev) => ({ ...prev, actionType: event.target.value as OrganizationPolicyEngineActionType }))}
            className="h-10 rounded-md border border-border bg-card px-3 text-sm text-foreground"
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
            className="bg-card border-border"
            disabled={!canManagePolicyEngineRules}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="border-border bg-card text-foreground hover:bg-card" onClick={onAddPolicyEngineRule} disabled={!canManagePolicyEngineRules}>
            Add Rule
          </Button>
          <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={onSavePolicyEngineRules} disabled={isPolicyEngineSaving || !selectedOrganizationId || !canManagePolicyEngineRules}>
            {isPolicyEngineSaving ? <ZeroKeyMark  className="h-4 w-4 mr-2" /> : null}
            Save Rule Set
          </Button>
        </div>
        {!canManagePolicyEngineRules ? <p className="text-xs text-amber-700">Current role is read-only for policy engine changes.</p> : null}
      </div>
    </div>
  );
}

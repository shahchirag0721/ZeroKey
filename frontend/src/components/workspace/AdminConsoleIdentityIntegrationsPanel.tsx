import type { Dispatch, SetStateAction } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  UserCog,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type {
  OrganizationIdentityConnectivityTestResult,
  OrganizationIdentitySettings,
  OrganizationScimSyncResult,
} from '@/lib/organizationApi';

type LifecycleStateSummary = {
  invited: number;
  provisioned: number;
  active: number;
  suspended: number;
  offboarded: number;
};

interface AdminConsoleIdentityIntegrationsPanelProps {
  canEditAdminIdentity: boolean;
  selectedOrganizationId: string;
  isIdentitySaving: boolean;
  lastIdentityUpdatedAt: string;
  formatDateTime: (value: string) => string;
  identity: OrganizationIdentitySettings;
  identityReadinessLabel: string;
  identityControlScore: number;
  identityDraft: OrganizationIdentitySettings;
  setIdentityDraft: Dispatch<SetStateAction<OrganizationIdentitySettings>>;
  identityProviderTestEndpoint: string;
  setIdentityProviderTestEndpoint: (value: string) => void;
  scimSyncRuntimeAuthHeader: string;
  setScimSyncRuntimeAuthHeader: (value: string) => void;
  onSaveIdentity: () => void;
  onScimSyncNow: () => void;
  isScimSyncing: boolean;
  onIdentityProviderConnectivityTest: () => void;
  isIdentityProviderTesting: boolean;
  lastScimSyncResult: OrganizationScimSyncResult | null;
  identityProviderTestResult: OrganizationIdentityConnectivityTestResult | null;
  lifecycleStateSummary: LifecycleStateSummary;
  identityDomainDraft: string;
  setIdentityDomainDraft: (value: string) => void;
  onAddIdentityDomain: () => void;
  onRemoveIdentityDomain: (domain: string) => void;
  identityBreakGlassDraft: string;
  setIdentityBreakGlassDraft: (value: string) => void;
  onAddBreakGlassAccount: () => void;
  onRemoveBreakGlassAccount: (account: string) => void;
}

export function AdminConsoleIdentityIntegrationsPanel({
  canEditAdminIdentity,
  selectedOrganizationId,
  isIdentitySaving,
  lastIdentityUpdatedAt,
  formatDateTime,
  identity,
  identityReadinessLabel,
  identityControlScore,
  identityDraft,
  setIdentityDraft,
  identityProviderTestEndpoint,
  setIdentityProviderTestEndpoint,
  scimSyncRuntimeAuthHeader,
  setScimSyncRuntimeAuthHeader,
  onSaveIdentity,
  onScimSyncNow,
  isScimSyncing,
  onIdentityProviderConnectivityTest,
  isIdentityProviderTesting,
  lastScimSyncResult,
  identityProviderTestResult,
  lifecycleStateSummary,
  identityDomainDraft,
  setIdentityDomainDraft,
  onAddIdentityDomain,
  onRemoveIdentityDomain,
  identityBreakGlassDraft,
  setIdentityBreakGlassDraft,
  onAddBreakGlassAccount,
  onRemoveBreakGlassAccount,
}: AdminConsoleIdentityIntegrationsPanelProps) {
  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-cyan-500/20 bg-gradient-to-br from-cyan-500/10 via-indigo-500/10 to-slate-950/60 p-5 shadow-glass">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-cyan-100">
              <UserCog className="h-3.5 w-3.5" />
              Identity Integrations
            </div>
            <p className="mt-3 text-2xl font-bold text-white">Identity Governance Snapshot</p>
            <p className="mt-1 text-sm text-slate-200">
              SSO, SCIM, domain trust, and lifecycle readiness ka consolidated status.
            </p>
            <p className="mt-3 inline-flex items-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-100">
              {canEditAdminIdentity
                ? 'Owner/Admin edit mode active. Identity and SCIM controls can be managed from this console.'
                : 'Manager mode me identity controls read-only hain. Edit owner/admin scope me hai.'}
            </p>
          </div>
          <div className="w-full max-w-sm rounded-xl border border-white/15 bg-black/25 p-3">
            <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Edit Controls</p>
            <p className="mt-1 text-sm text-slate-200">
              {canEditAdminIdentity
                ? 'Save identity config, run SCIM sync, and test provider connectivity directly from Admin Console.'
                : 'Identity setup visible hai, but save/test actions owner/admin scope tak limited hain.'}
            </p>
            <button
              type="button"
              onClick={onSaveIdentity}
              disabled={!canEditAdminIdentity || isIdentitySaving || !selectedOrganizationId}
              className="mt-3 inline-flex items-center gap-2 rounded-lg border border-white/15 bg-cyan-500/80 px-3 py-2 text-xs font-semibold text-black hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isIdentitySaving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : null}
              Save Identity Controls
            </button>
            {lastIdentityUpdatedAt ? (
              <p className="mt-2 text-xs text-slate-400">Last saved: {formatDateTime(lastIdentityUpdatedAt)}</p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-100">SSO</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-100" />
          </div>
          <p className="mt-2 text-xl font-bold text-white">{identity.ssoEnabled ? 'Enabled' : 'Disabled'}</p>
          <p className="text-xs text-emerald-100/90">Protocol: {identity.ssoProtocol.toUpperCase()}</p>
        </div>
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-100">SCIM</p>
            <PlugZap className="h-4 w-4 text-cyan-100" />
          </div>
          <p className="mt-2 text-xl font-bold text-white">{identity.scimEnabled ? 'Enabled' : 'Disabled'}</p>
          <p className="text-xs text-cyan-100/90">Sync path visibility active</p>
        </div>
        <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-indigo-100">Verified Domains</p>
            <ShieldCheck className="h-4 w-4 text-indigo-100" />
          </div>
          <p className="mt-2 text-xl font-bold text-white">{identity.verifiedDomains.length}</p>
          <p className="text-xs text-indigo-100/90">Trust boundary domains</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-amber-100">Provisioning Failures</p>
            <AlertTriangle className="h-4 w-4 text-amber-100" />
          </div>
          <p className="mt-2 text-xl font-bold text-white">{identity.provisioningFailures}</p>
          <p className="text-xs text-amber-100/90">SCIM lifecycle exceptions</p>
        </div>
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-violet-100">Readiness</p>
            <UserCog className="h-4 w-4 text-violet-100" />
          </div>
          <p className="mt-2 text-xl font-bold text-white">{identityReadinessLabel}</p>
          <p className="text-xs text-violet-100/90">Score {identityControlScore}/5</p>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-background/40 p-4 shadow-glass">
          <p className="text-sm font-semibold text-white">Identity Control Inputs</p>
          <div className="mt-3 space-y-2 text-xs text-slate-300">
            <label className="flex items-center justify-between rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2">
              <span>Enable SSO</span>
              <Switch
                checked={identityDraft.ssoEnabled}
                onCheckedChange={(checked) => setIdentityDraft((prev) => ({ ...prev, ssoEnabled: checked }))}
                disabled={!canEditAdminIdentity}
              />
            </label>
            <label className="flex items-center justify-between rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2">
              <span>Enable SCIM</span>
              <Switch
                checked={identityDraft.scimEnabled}
                onCheckedChange={(checked) => setIdentityDraft((prev) => ({ ...prev, scimEnabled: checked }))}
                disabled={!canEditAdminIdentity}
              />
            </label>
            <select
              value={identityDraft.ssoProtocol}
              onChange={(event) => setIdentityDraft((prev) => ({ ...prev, ssoProtocol: event.target.value as OrganizationIdentitySettings['ssoProtocol'] }))}
              disabled={!canEditAdminIdentity}
              className="h-9 w-full rounded-lg border border-white/10 bg-slate-950/60 px-3 text-xs text-slate-200"
            >
              <option value="none">No protocol</option>
              <option value="saml">SAML</option>
              <option value="oidc">OIDC</option>
            </select>
            <Input
              value={identityDraft.idpEntityId}
              onChange={(event) => setIdentityDraft((prev) => ({ ...prev, idpEntityId: event.target.value }))}
              placeholder="IdP entity ID / issuer"
              disabled={!canEditAdminIdentity}
              className="h-9 bg-slate-950/60 border-white/10 text-xs"
            />
            <Input
              value={identityDraft.scimBaseUrl}
              onChange={(event) => {
                const value = event.target.value;
                setIdentityDraft((prev) => ({ ...prev, scimBaseUrl: value }));
                setIdentityProviderTestEndpoint(value);
              }}
              placeholder="SCIM base URL"
              disabled={!canEditAdminIdentity}
              className="h-9 bg-slate-950/60 border-white/10 text-xs"
            />
            <Input
              value={scimSyncRuntimeAuthHeader}
              onChange={(event) => setScimSyncRuntimeAuthHeader(event.target.value)}
              placeholder="Runtime SCIM Authorization header (optional)"
              disabled={!canEditAdminIdentity}
              className="h-9 bg-slate-950/60 border-white/10 text-xs"
            />
            <div className="grid gap-2 sm:grid-cols-3">
              <Button
                type="button"
                size="sm"
                className="bg-cyan-500 text-black hover:bg-cyan-400"
                onClick={onSaveIdentity}
                disabled={!canEditAdminIdentity || isIdentitySaving || !selectedOrganizationId}
              >
                {isIdentitySaving ? <RefreshCw className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                Save
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                onClick={onScimSyncNow}
                disabled={!canEditAdminIdentity || isScimSyncing || !selectedOrganizationId}
              >
                {isScimSyncing ? <RefreshCw className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                SCIM Sync
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                onClick={onIdentityProviderConnectivityTest}
                disabled={!canEditAdminIdentity || isIdentityProviderTesting || !selectedOrganizationId}
              >
                {isIdentityProviderTesting ? <RefreshCw className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                Test Provider
              </Button>
            </div>
            <Input
              value={identityProviderTestEndpoint}
              onChange={(event) => setIdentityProviderTestEndpoint(event.target.value)}
              placeholder="Provider endpoint for connectivity test"
              disabled={!canEditAdminIdentity}
              className="h-9 bg-slate-950/60 border-white/10 text-xs"
            />
            {lastScimSyncResult ? (
              <p className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-[11px] text-slate-300">
                Last SCIM sync: {lastScimSyncResult.status} | members:{lastScimSyncResult.syncedMembers} | groups:{lastScimSyncResult.syncedGroups} | failed:{lastScimSyncResult.failedMembers}
              </p>
            ) : null}
            {identityProviderTestResult ? (
              <p className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-[11px] text-slate-300">
                Provider test: {identityProviderTestResult.status} | http:{identityProviderTestResult.httpStatus || 'n/a'} | latency:{identityProviderTestResult.latencyMs}ms
              </p>
            ) : null}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-background/40 p-4 shadow-glass">
          <p className="text-sm font-semibold text-white">Lifecycle State Model</p>
          <div className="mt-3 grid gap-2 text-xs text-slate-300 sm:grid-cols-2">
            <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">Invited: {lifecycleStateSummary.invited}</div>
            <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">Provisioned: {lifecycleStateSummary.provisioned}</div>
            <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">Active: {lifecycleStateSummary.active}</div>
            <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">Suspended: {lifecycleStateSummary.suspended}</div>
            <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 sm:col-span-2">Offboarded: {lifecycleStateSummary.offboarded}</div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-background/40 p-4 shadow-glass">
          <p className="text-sm font-semibold text-white">Verified Domain List</p>
          <div className="mt-3 flex gap-2">
            <Input
              value={identityDomainDraft}
              onChange={(event) => setIdentityDomainDraft(event.target.value)}
              placeholder="example.com"
              disabled={!canEditAdminIdentity}
              className="h-9 bg-slate-950/60 border-white/10 text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
              onClick={onAddIdentityDomain}
              disabled={!canEditAdminIdentity}
            >
              Add
            </Button>
          </div>
          <div className="mt-3 space-y-2 text-xs text-slate-300">
            {identityDraft.verifiedDomains.length === 0 ? (
              <p className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-slate-400">No verified domains configured.</p>
            ) : (
              identityDraft.verifiedDomains.map((domain) => (
                <div key={domain} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  <span>{domain}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 border-rose-500/35 bg-rose-500/10 px-2 text-[11px] text-rose-200 hover:bg-rose-500/20"
                    onClick={() => onRemoveIdentityDomain(domain)}
                    disabled={!canEditAdminIdentity}
                  >
                    Remove
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-background/40 p-4 shadow-glass">
          <p className="text-sm font-semibold text-white">Break-glass Account List</p>
          <div className="mt-3 flex gap-2">
            <Input
              value={identityBreakGlassDraft}
              onChange={(event) => setIdentityBreakGlassDraft(event.target.value)}
              placeholder="security-admin@example.com"
              disabled={!canEditAdminIdentity}
              className="h-9 bg-slate-950/60 border-white/10 text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
              onClick={onAddBreakGlassAccount}
              disabled={!canEditAdminIdentity}
            >
              Add
            </Button>
          </div>
          <div className="mt-3 space-y-2 text-xs text-slate-300">
            {identityDraft.breakGlassAccounts.length === 0 ? (
              <p className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-slate-400">No break-glass accounts configured.</p>
            ) : (
              identityDraft.breakGlassAccounts.map((account) => (
                <div key={account} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  <span>{account}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 border-rose-500/35 bg-rose-500/10 px-2 text-[11px] text-rose-200 hover:bg-rose-500/20"
                    onClick={() => onRemoveBreakGlassAccount(account)}
                    disabled={!canEditAdminIdentity}
                  >
                    Remove
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

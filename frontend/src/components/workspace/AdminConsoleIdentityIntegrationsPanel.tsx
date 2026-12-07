import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import type { Dispatch, SetStateAction } from 'react';
import { AlertTriangle, CheckCircle2, PlugZap, ShieldCheck, UserCog } from 'lucide-react';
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
      <div className="rounded-2xl border border-cyan-500/20 bg-gradient-to-br from-cyan-500/10 via-indigo-500/10 to-card p-5 shadow-glass">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-cyan-700">
              <UserCog className="h-3.5 w-3.5" />
              Identity Integrations
            </div>
            <p className="mt-3 text-2xl font-bold text-foreground">Identity Governance Snapshot</p>
            <p className="mt-1 text-sm text-foreground">
              SSO, SCIM, domain trust, and lifecycle readiness ka consolidated status.
            </p>
            <p className="mt-3 inline-flex items-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-700">
              {canEditAdminIdentity
                ? 'Owner/Admin edit mode active. Identity and SCIM controls can be managed from this console.'
                : 'Manager mode me identity controls read-only hain. Edit owner/admin scope me hai.'}
            </p>
          </div>
          <div className="w-full max-w-sm rounded-xl border border-border bg-black/25 p-3">
            <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Edit Controls</p>
            <p className="mt-1 text-sm text-foreground">
              {canEditAdminIdentity
                ? 'Save identity config, run SCIM sync, and test provider connectivity directly from Admin Console.'
                : 'Identity setup visible hai, but save/test actions owner/admin scope tak limited hain.'}
            </p>
            <button
              type="button"
              onClick={onSaveIdentity}
              disabled={!canEditAdminIdentity || isIdentitySaving || !selectedOrganizationId}
              className="mt-3 inline-flex items-center gap-2 rounded-lg border border-border bg-cyan-500/80 px-3 py-2 text-xs font-semibold text-black hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isIdentitySaving ? <ZeroKeyMark  className="h-3.5 w-3.5" /> : null}
              Save Identity Controls
            </button>
            {lastIdentityUpdatedAt ? (
              <p className="mt-2 text-xs text-muted-foreground">Last saved: {formatDateTime(lastIdentityUpdatedAt)}</p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-700">SSO</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 text-xl font-bold text-foreground">{identity.ssoEnabled ? 'Enabled' : 'Disabled'}</p>
          <p className="text-xs text-emerald-700">Protocol: {identity.ssoProtocol.toUpperCase()}</p>
        </div>
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-700">SCIM</p>
            <PlugZap className="h-4 w-4 text-cyan-700" />
          </div>
          <p className="mt-2 text-xl font-bold text-foreground">{identity.scimEnabled ? 'Enabled' : 'Disabled'}</p>
          <p className="text-xs text-cyan-700">Sync path visibility active</p>
        </div>
        <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-indigo-700">Verified Domains</p>
            <ShieldCheck className="h-4 w-4 text-indigo-700" />
          </div>
          <p className="mt-2 text-xl font-bold text-foreground">{identity.verifiedDomains.length}</p>
          <p className="text-xs text-indigo-700">Trust boundary domains</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-amber-700">Provisioning Failures</p>
            <AlertTriangle className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-2 text-xl font-bold text-foreground">{identity.provisioningFailures}</p>
          <p className="text-xs text-amber-700">SCIM lifecycle exceptions</p>
        </div>
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-violet-700">Readiness</p>
            <UserCog className="h-4 w-4 text-violet-700" />
          </div>
          <p className="mt-2 text-xl font-bold text-foreground">{identityReadinessLabel}</p>
          <p className="text-xs text-violet-700">Score {identityControlScore}/5</p>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
          <p className="text-sm font-semibold text-foreground">Identity Control Inputs</p>
          <div className="mt-3 space-y-2 text-xs text-muted-foreground">
            <label className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2">
              <span>Enable SSO</span>
              <Switch
                checked={identityDraft.ssoEnabled}
                onCheckedChange={(checked) => setIdentityDraft((prev) => ({ ...prev, ssoEnabled: checked }))}
                disabled={!canEditAdminIdentity}
              />
            </label>
            <label className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2">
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
              className="h-9 w-full rounded-lg border border-border bg-card px-3 text-xs text-foreground"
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
              className="h-9 bg-card border-border text-xs"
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
              className="h-9 bg-card border-border text-xs"
            />
            <Input
              value={scimSyncRuntimeAuthHeader}
              onChange={(event) => setScimSyncRuntimeAuthHeader(event.target.value)}
              placeholder="Runtime SCIM Authorization header (optional)"
              disabled={!canEditAdminIdentity}
              className="h-9 bg-card border-border text-xs"
            />
            <div className="grid gap-2 sm:grid-cols-3">
              <Button
                type="button"
                size="sm"
                className="bg-cyan-500 text-black hover:bg-cyan-400"
                onClick={onSaveIdentity}
                disabled={!canEditAdminIdentity || isIdentitySaving || !selectedOrganizationId}
              >
                {isIdentitySaving ? <ZeroKeyMark  className="h-3.5 w-3.5 mr-1" /> : null}
                Save
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-border bg-card text-foreground hover:bg-card"
                onClick={onScimSyncNow}
                disabled={!canEditAdminIdentity || isScimSyncing || !selectedOrganizationId}
              >
                {isScimSyncing ? <ZeroKeyMark  className="h-3.5 w-3.5 mr-1" /> : null}
                SCIM Sync
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-border bg-card text-foreground hover:bg-card"
                onClick={onIdentityProviderConnectivityTest}
                disabled={!canEditAdminIdentity || isIdentityProviderTesting || !selectedOrganizationId}
              >
                {isIdentityProviderTesting ? <ZeroKeyMark  className="h-3.5 w-3.5 mr-1" /> : null}
                Test Provider
              </Button>
            </div>
            <Input
              value={identityProviderTestEndpoint}
              onChange={(event) => setIdentityProviderTestEndpoint(event.target.value)}
              placeholder="Provider endpoint for connectivity test"
              disabled={!canEditAdminIdentity}
              className="h-9 bg-card border-border text-xs"
            />
            {lastScimSyncResult ? (
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2 text-[11px] text-muted-foreground">
                Last SCIM sync: {lastScimSyncResult.status} | members:{lastScimSyncResult.syncedMembers} | groups:{lastScimSyncResult.syncedGroups} | failed:{lastScimSyncResult.failedMembers}
              </p>
            ) : null}
            {identityProviderTestResult ? (
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2 text-[11px] text-muted-foreground">
                Provider test: {identityProviderTestResult.status} | http:{identityProviderTestResult.httpStatus || 'n/a'} | latency:{identityProviderTestResult.latencyMs}ms
              </p>
            ) : null}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
          <p className="text-sm font-semibold text-foreground">Lifecycle State Model</p>
          <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-black/20 px-3 py-2">Invited: {lifecycleStateSummary.invited}</div>
            <div className="rounded-lg border border-border bg-black/20 px-3 py-2">Provisioned: {lifecycleStateSummary.provisioned}</div>
            <div className="rounded-lg border border-border bg-black/20 px-3 py-2">Active: {lifecycleStateSummary.active}</div>
            <div className="rounded-lg border border-border bg-black/20 px-3 py-2">Suspended: {lifecycleStateSummary.suspended}</div>
            <div className="rounded-lg border border-border bg-black/20 px-3 py-2 sm:col-span-2">Offboarded: {lifecycleStateSummary.offboarded}</div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
          <p className="text-sm font-semibold text-foreground">Verified Domain List</p>
          <div className="mt-3 flex gap-2">
            <Input
              value={identityDomainDraft}
              onChange={(event) => setIdentityDomainDraft(event.target.value)}
              placeholder="example.com"
              disabled={!canEditAdminIdentity}
              className="h-9 bg-card border-border text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-cyan-500/40 bg-cyan-500/10 text-cyan-700 hover:bg-cyan-500/20"
              onClick={onAddIdentityDomain}
              disabled={!canEditAdminIdentity}
            >
              Add
            </Button>
          </div>
          <div className="mt-3 space-y-2 text-xs text-muted-foreground">
            {identityDraft.verifiedDomains.length === 0 ? (
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2 text-muted-foreground">No verified domains configured.</p>
            ) : (
              identityDraft.verifiedDomains.map((domain) => (
                <div key={domain} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-black/20 px-3 py-2">
                  <span>{domain}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 border-rose-500/35 bg-rose-500/10 px-2 text-[11px] text-rose-700 hover:bg-rose-500/20"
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

        <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
          <p className="text-sm font-semibold text-foreground">Break-glass Account List</p>
          <div className="mt-3 flex gap-2">
            <Input
              value={identityBreakGlassDraft}
              onChange={(event) => setIdentityBreakGlassDraft(event.target.value)}
              placeholder="security-admin@example.com"
              disabled={!canEditAdminIdentity}
              className="h-9 bg-card border-border text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-cyan-500/40 bg-cyan-500/10 text-cyan-700 hover:bg-cyan-500/20"
              onClick={onAddBreakGlassAccount}
              disabled={!canEditAdminIdentity}
            >
              Add
            </Button>
          </div>
          <div className="mt-3 space-y-2 text-xs text-muted-foreground">
            {identityDraft.breakGlassAccounts.length === 0 ? (
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2 text-muted-foreground">No break-glass accounts configured.</p>
            ) : (
              identityDraft.breakGlassAccounts.map((account) => (
                <div key={account} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-black/20 px-3 py-2">
                  <span>{account}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 border-rose-500/35 bg-rose-500/10 px-2 text-[11px] text-rose-700 hover:bg-rose-500/20"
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

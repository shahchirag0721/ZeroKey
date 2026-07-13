import type { Dispatch, SetStateAction } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type {
  OrganizationScimAttributeMapping,
  OrganizationIdentityConnectivityTestResult,
  OrganizationIdentityProtocol,
  OrganizationIdentitySettings,
  OrganizationProvisioningEvent,
  OrganizationProvisioningEventProvider,
  OrganizationProvisioningEventStatus,
  OrganizationScimProviderPreset,
  OrganizationScimSyncResult,
} from '@/lib/organizationApi';
import {
  DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING,
  ORGANIZATION_SCIM_PROVIDER_PRESET_OPTIONS,
} from '@/lib/organizationApi';

interface OrganizationsIdentityPanelProps {
  isIdentityLoading: boolean;
  isIdentitySaving: boolean;
  selectedOrganizationId: string;
  canManageIdentitySettings: boolean;
  identitySettings: OrganizationIdentitySettings;
  setIdentitySettings: Dispatch<SetStateAction<OrganizationIdentitySettings>>;
  onCopyCurrentViewLink: () => void;
  onSaveIdentitySettings: () => void;
  onScimSyncNow: () => void;
  lastIdentityUpdatedAt: string;
  formatDateTime: (value: string | null) => string;
  scimSyncRuntimeAuthHeader: string;
  onScimSyncRuntimeAuthHeaderChange: (value: string) => void;
  lastScimSyncResult: OrganizationScimSyncResult | null;
  identityProviderTestEndpoint: string;
  onIdentityProviderTestEndpointChange: (value: string) => void;
  onIdentityProviderConnectivityTest: () => void;
  isIdentityProviderTesting: boolean;
  identityProviderTestResult: OrganizationIdentityConnectivityTestResult | null;
  identityDomainDraft: string;
  onIdentityDomainDraftChange: (value: string) => void;
  onAddIdentityDomain: () => void;
  onRemoveIdentityDomain: (domain: string) => void;
  identityBreakGlassDraft: string;
  onIdentityBreakGlassDraftChange: (value: string) => void;
  onAddBreakGlassAccount: () => void;
  onRemoveBreakGlassAccount: (email: string) => void;
  groupsCount: number;
  isProvisioningEventsLoading: boolean;
  provisioningProviderFilter: 'all' | OrganizationProvisioningEventProvider;
  onProvisioningProviderFilterChange: (value: 'all' | OrganizationProvisioningEventProvider) => void;
  provisioningStatusFilter: 'all' | OrganizationProvisioningEventStatus;
  onProvisioningStatusFilterChange: (value: 'all' | OrganizationProvisioningEventStatus) => void;
  provisioningSearch: string;
  onProvisioningSearchChange: (value: string) => void;
  provisioningProviderOptions: Array<'all' | OrganizationProvisioningEventProvider>;
  provisioningStatusOptions: Array<'all' | OrganizationProvisioningEventStatus>;
  identityProvisioningSignals: OrganizationProvisioningEvent[];
  onRefreshProvisioningLogs: () => void;
}

const SCIM_ATTRIBUTE_FIELD_ORDER: Array<{
  key: keyof OrganizationScimAttributeMapping;
  label: string;
  placeholder: string;
}> = [
  { key: 'userName', label: 'User Name', placeholder: 'userName' },
  { key: 'externalId', label: 'External ID', placeholder: 'externalId' },
  { key: 'givenName', label: 'Given Name', placeholder: 'name.givenName' },
  { key: 'familyName', label: 'Family Name', placeholder: 'name.familyName' },
  { key: 'displayName', label: 'Display Name', placeholder: 'displayName' },
  { key: 'active', label: 'Active Flag', placeholder: 'active' },
  { key: 'department', label: 'Department', placeholder: 'enterprise extension department' },
  { key: 'title', label: 'Title', placeholder: 'title' },
  { key: 'emailsWork', label: 'Work Email', placeholder: 'emails[type eq "work"].value' },
  { key: 'groupDisplayName', label: 'Group Name', placeholder: 'displayName' },
  { key: 'groupExternalId', label: 'Group External ID', placeholder: 'externalId' },
];

export function OrganizationsIdentityPanel({
  isIdentityLoading,
  isIdentitySaving,
  selectedOrganizationId,
  canManageIdentitySettings,
  identitySettings,
  setIdentitySettings,
  onCopyCurrentViewLink,
  onSaveIdentitySettings,
  onScimSyncNow,
  lastIdentityUpdatedAt,
  formatDateTime,
  scimSyncRuntimeAuthHeader,
  onScimSyncRuntimeAuthHeaderChange,
  lastScimSyncResult,
  identityProviderTestEndpoint,
  onIdentityProviderTestEndpointChange,
  onIdentityProviderConnectivityTest,
  isIdentityProviderTesting,
  identityProviderTestResult,
  identityDomainDraft,
  onIdentityDomainDraftChange,
  onAddIdentityDomain,
  onRemoveIdentityDomain,
  identityBreakGlassDraft,
  onIdentityBreakGlassDraftChange,
  onAddBreakGlassAccount,
  onRemoveBreakGlassAccount,
  groupsCount,
  isProvisioningEventsLoading,
  provisioningProviderFilter,
  onProvisioningProviderFilterChange,
  provisioningStatusFilter,
  onProvisioningStatusFilterChange,
  provisioningSearch,
  onProvisioningSearchChange,
  provisioningProviderOptions,
  provisioningStatusOptions,
  identityProvisioningSignals,
  onRefreshProvisioningLogs,
}: OrganizationsIdentityPanelProps) {
  const selectedScimPreset = ORGANIZATION_SCIM_PROVIDER_PRESET_OPTIONS.find(
    (preset) => preset.id === identitySettings.scimProviderPreset,
  ) || ORGANIZATION_SCIM_PROVIDER_PRESET_OPTIONS[0];

  return (
    <div className="space-y-4">
      {isIdentityLoading ? (
        <p className="text-xs text-slate-400">Loading identity settings...</p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/35 p-3">
        <div>
          <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Identity Governance</p>
          <p className="mt-1 text-sm font-semibold text-white">Manage SSO/SCIM trust, verified domains, and break-glass fallback coverage.</p>
          <p className="mt-1 text-xs text-slate-400">Use this section for enterprise identity lifecycle, not vault-secret operations.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-8 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
            onClick={onCopyCurrentViewLink}
          >
            Copy view link
          </Button>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
          <p className="text-xs uppercase tracking-[0.14em] text-emerald-200">SSO Status</p>
          <p className="mt-2 text-lg font-semibold text-white">
            {identitySettings.ssoEnabled ? `Enabled (${identitySettings.ssoProtocol.toUpperCase()})` : 'Not Configured'}
          </p>
        </div>
        <div className="rounded-xl border border-blue-500/25 bg-blue-500/10 p-4">
          <p className="text-xs uppercase tracking-[0.14em] text-blue-200">SCIM Status</p>
          <p className="mt-2 text-lg font-semibold text-white">
            {identitySettings.scimEnabled ? 'Enabled' : 'Not Configured'}
          </p>
        </div>
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-4">
          <p className="text-xs uppercase tracking-[0.14em] text-violet-200">Verified Domains</p>
          <p className="mt-2 text-lg font-semibold text-white">{identitySettings.verifiedDomains.length}</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <p className="text-xs uppercase tracking-[0.14em] text-amber-200">Break-glass Accounts</p>
          <p className="mt-2 text-lg font-semibold text-white">{identitySettings.breakGlassAccounts.length}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/75 to-slate-900/45 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)] space-y-4">
        <p className="text-sm font-semibold text-white">SSO / SCIM Configuration</p>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-slate-200">
            Enable SSO
            <Switch
              checked={identitySettings.ssoEnabled}
              onCheckedChange={(checked) => setIdentitySettings((prev) => ({ ...prev, ssoEnabled: checked }))}
              disabled={!canManageIdentitySettings}
            />
          </label>
          <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-slate-200">
            Enable SCIM
            <Switch
              checked={identitySettings.scimEnabled}
              onCheckedChange={(checked) => setIdentitySettings((prev) => ({ ...prev, scimEnabled: checked }))}
              disabled={!canManageIdentitySettings}
            />
          </label>
          <select
            value={identitySettings.ssoProtocol}
            onChange={(event) => setIdentitySettings((prev) => ({ ...prev, ssoProtocol: event.target.value as OrganizationIdentityProtocol }))}
            className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
            disabled={!canManageIdentitySettings}
          >
            <option value="none">No protocol</option>
            <option value="saml">SAML</option>
            <option value="oidc">OIDC</option>
          </select>
          <Input
            value={identitySettings.idpEntityId}
            onChange={(event) => setIdentitySettings((prev) => ({ ...prev, idpEntityId: event.target.value }))}
            placeholder="IdP entity ID / issuer"
            className="bg-slate-950/70 border-white/10"
            disabled={!canManageIdentitySettings}
          />
          <Input
            value={identitySettings.scimBaseUrl}
            onChange={(event) => setIdentitySettings((prev) => ({ ...prev, scimBaseUrl: event.target.value }))}
            placeholder="SCIM base URL"
            className="bg-slate-950/70 border-white/10 md:col-span-2"
            disabled={!canManageIdentitySettings}
          />
          <select
            value={identitySettings.scimProviderPreset}
            onChange={(event) => setIdentitySettings((prev) => ({
              ...prev,
              scimProviderPreset: event.target.value as OrganizationScimProviderPreset,
            }))}
            className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
            disabled={!canManageIdentitySettings}
          >
            {ORGANIZATION_SCIM_PROVIDER_PRESET_OPTIONS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
          <div className="flex items-center rounded-md border border-cyan-500/20 bg-cyan-500/10 px-3 text-xs text-cyan-200">
            Recommended endpoint suffix: {selectedScimPreset.endpointHint}
          </div>
        </div>
        <div className="space-y-2 rounded-xl border border-white/10 bg-black/20 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-[0.12em] text-slate-300">SCIM Attribute Mapper</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 border-white/10 bg-slate-900/60 px-2 text-[11px] text-slate-200 hover:bg-slate-900"
              onClick={() => setIdentitySettings((prev) => ({
                ...prev,
                scimAttributeMapping: { ...DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING },
              }))}
              disabled={!canManageIdentitySettings}
            >
              Reset Defaults
            </Button>
          </div>
          <p className="text-[11px] text-slate-400">Tune user/group attributes per IdP preset. These mappings are saved per organization.</p>
          <div className="grid gap-2 md:grid-cols-2">
            {SCIM_ATTRIBUTE_FIELD_ORDER.map((field) => (
              <div key={field.key} className="space-y-1">
                <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">{field.label}</p>
                <Input
                  value={identitySettings.scimAttributeMapping?.[field.key] || ''}
                  onChange={(event) => setIdentitySettings((prev) => ({
                    ...prev,
                    scimAttributeMapping: {
                      ...prev.scimAttributeMapping,
                      [field.key]: event.target.value,
                    },
                  }))}
                  placeholder={field.placeholder}
                  className="h-9 bg-slate-950/70 border-white/10 text-xs"
                  disabled={!canManageIdentitySettings}
                />
              </div>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={onSaveIdentitySettings} disabled={isIdentitySaving || isIdentityLoading || !selectedOrganizationId || !canManageIdentitySettings}>
            {isIdentitySaving ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
            Save Identity Settings
          </Button>
          <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={onScimSyncNow} disabled={isIdentitySaving || isIdentityLoading || !selectedOrganizationId || !canManageIdentitySettings}>
            SCIM Sync Now
          </Button>
          {lastIdentityUpdatedAt ? (
            <p className="self-center text-xs text-slate-400">Last saved: {formatDateTime(lastIdentityUpdatedAt)}</p>
          ) : null}
        </div>
        {!canManageIdentitySettings ? <p className="text-xs text-amber-300">Current role is read-only for identity configuration changes.</p> : null}
        <div className="space-y-2">
          <Input
            value={scimSyncRuntimeAuthHeader}
            onChange={(event) => onScimSyncRuntimeAuthHeaderChange(event.target.value)}
            placeholder="Optional runtime SCIM Authorization header (not saved). Example: Bearer eyJ..."
            className="bg-slate-950/70 border-white/10"
            disabled={!canManageIdentitySettings}
          />
          <p className="text-[11px] text-slate-400">
            Used only for the next sync call. It is not stored in organization settings.
          </p>
        </div>
        {lastScimSyncResult ? (
          <div className={`rounded-lg border px-3 py-2 text-xs ${
            lastScimSyncResult.status === 'success'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
              : lastScimSyncResult.status === 'warning'
                ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                : 'border-rose-500/35 bg-rose-500/10 text-rose-200'
          }`}>
            <p>
              Last SCIM sync | status: <span className="font-semibold text-white">{lastScimSyncResult.status}</span>
              {' '}| mode: {lastScimSyncResult.mode || 'n/a'}
              {' '}| members: {lastScimSyncResult.syncedMembers}
              {' '}| groups: {lastScimSyncResult.syncedGroups}
              {' '}| failed: {lastScimSyncResult.failedMembers}
              {' '}| latency: {lastScimSyncResult.latencyMs || 0} ms
            </p>
            {Array.isArray(lastScimSyncResult.warnings) && lastScimSyncResult.warnings.length > 0 ? (
              <p className="mt-1 break-words">
                Warnings: {lastScimSyncResult.warnings.join(' | ')}
              </p>
            ) : null}
            {lastScimSyncResult.error?.message ? (
              <p className="mt-1 break-words">Error: {lastScimSyncResult.error.message}</p>
            ) : null}
            <p className="mt-1 text-[11px] text-slate-300">Timestamp: {formatDateTime(lastScimSyncResult.timestamp || null)}</p>
          </div>
        ) : null}
        <div className="grid gap-2 md:grid-cols-3">
          <Input
            value={identityProviderTestEndpoint}
            onChange={(event) => onIdentityProviderTestEndpointChange(event.target.value)}
            placeholder="https://idp.example.com/.well-known/openid-configuration"
            className="bg-slate-950/70 border-white/10 md:col-span-2"
            disabled={!canManageIdentitySettings}
          />
          <Button
            type="button"
            variant="outline"
            className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
            onClick={onIdentityProviderConnectivityTest}
            disabled={isIdentityProviderTesting || !selectedOrganizationId || !canManageIdentitySettings}
          >
            {isIdentityProviderTesting ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
            Test Provider Connectivity
          </Button>
        </div>
        {identityProviderTestResult ? (
          <div className={`rounded-lg border px-3 py-2 text-xs ${
            identityProviderTestResult.status === 'success'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
              : identityProviderTestResult.status === 'warning'
                ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                : 'border-rose-500/35 bg-rose-500/10 text-rose-200'
          }`}>
            <p>
              {identityProviderTestResult.provider.toUpperCase()} check | status:{' '}
              <span className="font-semibold text-white">{identityProviderTestResult.status}</span>
              {' '}| http: {identityProviderTestResult.httpStatus || 'n/a'} | latency: {identityProviderTestResult.latencyMs} ms
            </p>
            <p className="mt-1 break-all">Endpoint: {identityProviderTestResult.endpoint}</p>
            {identityProviderTestResult.error ? <p className="mt-1">{identityProviderTestResult.error}</p> : null}
          </div>
        ) : null}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/75 to-slate-900/45 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
          <p className="text-sm font-semibold text-white">Verified Domains</p>
          <div className="mt-3 flex gap-2">
            <Input value={identityDomainDraft} onChange={(event) => onIdentityDomainDraftChange(event.target.value)} placeholder="example.com" className="bg-slate-950/70 border-white/10" disabled={!canManageIdentitySettings} />
            <Button type="button" variant="outline" className="border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20" onClick={onAddIdentityDomain} disabled={!canManageIdentitySettings}>
              Add
            </Button>
          </div>
          <div className="mt-3 space-y-2">
            {identitySettings.verifiedDomains.length === 0 ? (
              <p className="text-xs text-slate-400">No verified domain configured yet.</p>
            ) : identitySettings.verifiedDomains.map((domain) => (
              <div key={domain} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                <span className="text-xs text-white">{domain}</span>
                <Button type="button" size="sm" variant="outline" className="border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20" onClick={() => onRemoveIdentityDomain(domain)} disabled={!canManageIdentitySettings}>
                  Remove
                </Button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/75 to-slate-900/45 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
          <p className="text-sm font-semibold text-white">Break-glass Accounts</p>
          <div className="mt-3 flex gap-2">
            <Input value={identityBreakGlassDraft} onChange={(event) => onIdentityBreakGlassDraftChange(event.target.value)} placeholder="security-admin@example.com" className="bg-slate-950/70 border-white/10" disabled={!canManageIdentitySettings} />
            <Button type="button" variant="outline" className="border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20" onClick={onAddBreakGlassAccount} disabled={!canManageIdentitySettings}>
              Add
            </Button>
          </div>
          <div className="mt-3 space-y-2">
            {identitySettings.breakGlassAccounts.length === 0 ? (
              <p className="text-xs text-slate-400">No break-glass account added.</p>
            ) : identitySettings.breakGlassAccounts.map((email) => (
              <div key={email} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                <span className="text-xs text-white">{email}</span>
                <Button type="button" size="sm" variant="outline" className="border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20" onClick={() => onRemoveBreakGlassAccount(email)} disabled={!canManageIdentitySettings}>
                  Remove
                </Button>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/75 to-slate-900/45 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
        <p className="text-sm font-semibold text-white">Identity Health</p>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">Directory sync last success: {formatDateTime(identitySettings.scimLastSyncAt || null)}</div>
          <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">Failed provisioning events: {identitySettings.provisioningFailures}</div>
          <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">Break-glass accounts: {identitySettings.breakGlassAccounts.length}</div>
          <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">Unsynced groups: {groupsCount}</div>
        </div>
        <div className="mt-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Provisioning Logs</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={onRefreshProvisioningLogs}
              disabled={isProvisioningEventsLoading || !selectedOrganizationId}
            >
              {isProvisioningEventsLoading ? <RefreshCw className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
              Refresh Logs
            </Button>
          </div>
          <div className="grid gap-2 md:grid-cols-3">
            <select
              value={provisioningProviderFilter}
              onChange={(event) => onProvisioningProviderFilterChange(event.target.value as 'all' | OrganizationProvisioningEventProvider)}
              className="h-9 rounded-md border border-white/10 bg-slate-950/70 px-3 text-xs text-slate-200"
            >
              {provisioningProviderOptions.map((option) => (
                <option key={option} value={option}>
                  {option === 'all' ? 'All providers' : option}
                </option>
              ))}
            </select>
            <select
              value={provisioningStatusFilter}
              onChange={(event) => onProvisioningStatusFilterChange(event.target.value as 'all' | OrganizationProvisioningEventStatus)}
              className="h-9 rounded-md border border-white/10 bg-slate-950/70 px-3 text-xs text-slate-200"
            >
              {provisioningStatusOptions.map((option) => (
                <option key={option} value={option}>
                  {option === 'all' ? 'All status' : option}
                </option>
              ))}
            </select>
            <Input
              value={provisioningSearch}
              onChange={(event) => onProvisioningSearchChange(event.target.value)}
              placeholder="Search provisioning logs..."
              className="h-9 bg-slate-950/70 border-white/10 text-xs"
            />
          </div>
          {identityProvisioningSignals.length === 0 ? (
            <p className="text-xs text-slate-400">No provisioning-related events captured yet.</p>
          ) : (
            identityProvisioningSignals.map((event) => (
              <div key={`identity-log-${event.id}`} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-white">{event.summary || event.actionType}</p>
                  <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-cyan-200">
                    {event.provider}
                  </span>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] ${
                    event.status === 'failed'
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                      : event.status === 'warning'
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                        : event.status === 'info'
                          ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-200'
                          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                  }`}>
                    {event.status}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{formatDateTime(event.createdAt)} | {event.actor?.email || 'system'}</p>
                {event.details ? (
                  <p className="mt-1 text-[11px] text-slate-500">{event.details}</p>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

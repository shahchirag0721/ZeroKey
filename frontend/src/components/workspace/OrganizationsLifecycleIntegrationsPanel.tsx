import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type { OrganizationIntegrationSigningMode } from '@/lib/organizationApi';
import type { OrganizationsLifecyclePanelsProps } from '@/pages/dashboard/OrganizationsLifecyclePanels';

export type OrganizationsLifecycleIntegrationsPanelProps = {
  panelsProps: OrganizationsLifecyclePanelsProps;
};

function buildCorrelationSampleValue(field: string) {
  switch (field) {
    case 'actorId':
      return 'org:example-organization-id';
    case 'actorType':
      return 'organization';
    case 'resourceId':
      return 'delivery_queue_entry_01';
    case 'resourceType':
      return 'integration_delivery_retry';
    case 'workflowId':
      return 'retry_workflow_01';
    case 'traceId':
      return 'trace_example_org_provider_delivery';
    default:
      return `sample_${field}`;
  }
}

export function OrganizationsLifecycleIntegrationsPanel({ panelsProps }: OrganizationsLifecycleIntegrationsPanelProps) {
  const {
    activeTab,
    activeFocus,
    canManageIntegrationSettings,
    enabledIntegrationCount,
    focusedIntegrationProviderCards,
    formatDateTime,
    formatIntegrationStatus,
    handleApplyIntegrationProviderPreset,
    handleCloseIntegrationOnboardingContract,
    handleConfigureIntegration,
    handleCopyCurrentViewLink,
    handleIntegrationCorrelationFieldsChange,
    handleIntegrationEndpointChange,
    handleIntegrationRetryPolicyChange,
    handleIntegrationSigningPolicyChange,
    handleOpenIntegrationOnboardingContract,
    handleProcessIntegrationDeliveryQueue,
    handleRefreshIntegrationOnboardingContract,
    handleReplayIntegrationDelivery,
    handleSaveIntegrationSettings,
    handleToggleIntegrationProvider,
    integrationDeliveryLogEntries,
    integrationDueQueueCount,
    integrationOnboardingContracts,
    integrationOnboardingFocusProvider,
    integrationOnboardingLoadingKey,
    integrationQueueDepth,
    integrationReplayDeliveryId,
    integrationSecretHintDraft,
    integrationSettings,
    integrationTestProviderKey,
    integrationWebhookDraft,
    isIntegrationLoading,
    isIntegrationQueueProcessing,
    isIntegrationSaving,
    lastIntegrationUpdatedAt,
    navigateToTab,
    selectedOrganizationId,
    setIntegrationSecretHintDraft,
    setIntegrationWebhookDraft,
  } = panelsProps;

  const focusedIntegrationOnboardingContract = integrationOnboardingFocusProvider
    ? integrationOnboardingContracts[integrationOnboardingFocusProvider]
    : null;
  const focusedPayloadSchema = focusedIntegrationOnboardingContract?.payloadSchema || null;
  const focusedCorrelationFields = Array.isArray(focusedPayloadSchema?.correlationFields)
    ? focusedPayloadSchema.correlationFields
    : [];
  const focusedRecommendedCorrelationFields = Array.isArray(focusedPayloadSchema?.recommendedCorrelationFields)
    ? focusedPayloadSchema.recommendedCorrelationFields
    : [];
  const focusedPayloadSample = focusedPayloadSchema ? JSON.stringify({
    eventType: focusedPayloadSchema.eventType || 'organization_integration_retry_delivery',
    contractVersion: focusedPayloadSchema.contractVersion || 'zerokey-hmac-v1',
    organizationId: 'example-organization-id',
    provider: focusedIntegrationOnboardingContract?.provider || integrationOnboardingFocusProvider || 'customWebhook',
    sourceDeliveryId: 'delivery_source_01',
    deliveryId: 'delivery_retry_01',
    generatedAt: '2026-05-17T10:30:00.000Z',
    correlation: focusedCorrelationFields.reduce<Record<string, string>>((acc, field) => {
      acc[field] = buildCorrelationSampleValue(field);
      return acc;
    }, {}),
  }, null, 2) : '';

  return (
              <div className="space-y-4">
                {isIntegrationLoading ? (
                  <p className="text-xs text-slate-400">Loading integration settings...</p>
                ) : null}
                <div className="rounded-xl border border-white/10 bg-slate-950/35 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs uppercase tracking-[0.12em] text-slate-300">Filter Shortcuts (This Page)</p>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-8 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
                      onClick={() => {
                        void handleCopyCurrentViewLink();
                      }}
                    >
                      Copy view link
                    </Button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => navigateToTab('integrations', 'enabled')}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        activeTab === 'integrations' && activeFocus === 'enabled'
                          ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                          : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
                      }`}
                    >
                      Enabled
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateToTab('integrations', 'disabled')}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        activeTab === 'integrations' && activeFocus === 'disabled'
                          ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                          : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
                      }`}
                    >
                      Disabled
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateToTab('integrations')}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        activeTab === 'integrations' && !activeFocus
                          ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                          : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
                      }`}
                    >
                      All Providers
                    </button>
                  </div>
                </div>
                {activeFocus ? (
                  <div className="inline-flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-100">
                    Filter: {activeFocus} ({focusedIntegrationProviderCards.length})
                    <button type="button" className="underline underline-offset-2" onClick={() => navigateToTab('integrations')}>
                      Clear
                    </button>
                  </div>
                ) : null}
                {focusedIntegrationProviderCards.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/15 bg-slate-950/35 p-5">
                    <p className="text-sm font-semibold text-white">No integrations match current filter.</p>
                    <p className="mt-1 text-xs text-slate-400">Enable providers or clear filter to configure SIEM/webhook connectivity.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => navigateToTab('integrations')}>
                        Clear Filter
                      </Button>
                      <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => navigateToTab('identity')}>
                        Identity Setup
                      </Button>
                    </div>
                  </div>
                ) : null}
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {focusedIntegrationProviderCards.map((integration) => (
                    <div key={integration.key} className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/50 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-white">{integration.label}</p>
                          <p className="mt-1 text-xs text-slate-400">{formatIntegrationStatus(integration.state.status)}</p>
                        </div>
                        <Switch
                          checked={integration.state.enabled}
                          onCheckedChange={(checked) => handleToggleIntegrationProvider(integration.key, checked)}
                          disabled={!canManageIntegrationSettings}
                        />
                      </div>
                      <select
                        value={integration.state.presetId || ''}
                        onChange={(event) => handleApplyIntegrationProviderPreset(integration.key, event.target.value)}
                        className="mt-3 h-9 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-xs text-slate-200"
                        disabled={!canManageIntegrationSettings}
                      >
                        {integration.presets.length === 0 ? (
                          <option value="">No preset available</option>
                        ) : integration.presets.map((preset) => (
                          <option key={`${integration.key}-${preset.id}`} value={preset.id}>{preset.label}</option>
                        ))}
                      </select>
                      <Input
                        value={integration.state.endpoint}
                        onChange={(event) => handleIntegrationEndpointChange(integration.key, event.target.value)}
                        placeholder="Endpoint URL (optional)"
                        className="mt-3 bg-slate-950/70 border-white/10"
                        disabled={!canManageIntegrationSettings}
                      />
                      <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] text-slate-400">
                        <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1">
                          transport: <span className="text-slate-200">{integration.state.transport}</span>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1">
                          auth: <span className="text-slate-200">{integration.state.authType}</span>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1">
                          timeout: <span className="text-slate-200">{integration.state.timeoutMs}ms</span>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1">
                          batch: <span className="text-slate-200">{integration.state.batchSize}</span>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1">
                          queue: <span className="text-slate-200">{integration.observability.queueDepth}</span>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1">
                          fail streak: <span className="text-slate-200">{integration.observability.consecutiveFailures}</span>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1">
                          signing: <span className="text-slate-200">{integration.state.signingMode}</span>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1">
                          signing key: <span className="text-slate-200">{integration.state.signingKeyId || 'n/a'}</span>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1">
                          signing secret: <span className="text-slate-200">{integration.state.signingConfigured ? 'configured' : 'not configured'}</span>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1">
                          auth secret: <span className="text-slate-200">{integration.state.authConfigured ? 'configured' : 'not configured'}</span>
                        </div>
                      </div>
                      <p className="mt-2 text-[11px] text-slate-500">
                        last status: {integration.observability.lastStatus || 'n/a'} | http {integration.observability.lastHttpStatus || 'n/a'} | at {formatDateTime(integration.observability.lastAttemptAt || null)}
                      </p>
                      <div className="mt-3 space-y-2 rounded-lg border border-white/10 bg-slate-950/40 p-2">
                        <p className="text-[11px] uppercase tracking-[0.1em] text-slate-400">Signing Rotation Policy</p>
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={integration.state.signingMode}
                            onChange={(event) => handleIntegrationSigningPolicyChange(integration.key, 'signingMode', event.target.value as OrganizationIntegrationSigningMode)}
                            className="h-8 rounded-md border border-white/10 bg-slate-950/70 px-2 text-[11px] text-slate-200"
                            disabled={!canManageIntegrationSettings}
                          >
                            <option value="none">none</option>
                            <option value="hmac_sha256">hmac_sha256</option>
                          </select>
                          <label className="inline-flex items-center justify-between rounded-md border border-white/10 bg-black/20 px-2 py-1 text-[11px] text-slate-300">
                            auto-rotate
                            <Switch
                              checked={Boolean(integration.state.signingAutoRotateEnabled)}
                              onCheckedChange={(checked) => handleIntegrationSigningPolicyChange(integration.key, 'signingAutoRotateEnabled', checked)}
                              disabled={!canManageIntegrationSettings || integration.state.signingMode !== 'hmac_sha256'}
                            />
                          </label>
                          <Input
                            type="number"
                            min={1}
                            max={3650}
                            value={integration.state.signingRotateEveryDays}
                            onChange={(event) => handleIntegrationSigningPolicyChange(integration.key, 'signingRotateEveryDays', Number(event.target.value))}
                            placeholder="Rotate every days"
                            className="h-8 bg-slate-950/70 border-white/10 text-[11px]"
                            disabled={!canManageIntegrationSettings || integration.state.signingMode !== 'hmac_sha256' || !integration.state.signingAutoRotateEnabled}
                          />
                          <div className="rounded-md border border-white/10 bg-black/20 px-2 py-1 text-[11px] text-slate-400">
                            last rotated: <span className="text-slate-200">{formatDateTime(integration.state.signingLastRotatedAt || null)}</span>
                          </div>
                        </div>
                        {integration.state.signingSecretHint ? (
                          <p className="text-[10px] text-slate-500">signing hint: {integration.state.signingSecretHint}</p>
                        ) : null}
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                          onClick={() => {
                            void handleOpenIntegrationOnboardingContract(integration.key);
                          }}
                          disabled={isIntegrationSaving || isIntegrationLoading}
                        >
                          {integrationOnboardingLoadingKey === integration.key ? <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
                          Onboarding Contract
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                          onClick={() => {
                            void handleConfigureIntegration(integration.key);
                          }}
                          disabled={isIntegrationSaving || isIntegrationLoading || !canManageIntegrationSettings || integrationTestProviderKey === integration.key}
                        >
                          {integrationTestProviderKey === integration.key ? <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
                          {integration.state.status === 'connected' ? 'Run Test' : 'Configure + Test'}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
                {integrationOnboardingFocusProvider ? (
                  <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs uppercase tracking-[0.12em] text-cyan-200">Provider Onboarding Contract</p>
                        <p className="text-sm font-semibold text-white">
                          {focusedIntegrationOnboardingContract?.providerLabel || integrationOnboardingFocusProvider}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                          onClick={() => {
                            void handleRefreshIntegrationOnboardingContract(integrationOnboardingFocusProvider);
                          }}
                          disabled={integrationOnboardingLoadingKey === integrationOnboardingFocusProvider || isIntegrationLoading}
                        >
                          {integrationOnboardingLoadingKey === integrationOnboardingFocusProvider ? <RefreshCw className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                          Refresh
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                          onClick={handleCloseIntegrationOnboardingContract}
                        >
                          Close
                        </Button>
                      </div>
                    </div>
                    {integrationOnboardingLoadingKey === integrationOnboardingFocusProvider ? (
                      <p className="text-xs text-slate-300">Loading contract...</p>
                    ) : null}
                    {!focusedIntegrationOnboardingContract && integrationOnboardingLoadingKey !== integrationOnboardingFocusProvider ? (
                      <p className="text-xs text-slate-400">No contract snapshot loaded yet for this provider.</p>
                    ) : null}
                    {focusedIntegrationOnboardingContract ? (
                      <div className="space-y-3">
                        <div className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] uppercase tracking-[0.12em] ${
                          focusedIntegrationOnboardingContract.readiness === 'ready'
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-100'
                            : focusedIntegrationOnboardingContract.readiness === 'warning'
                              ? 'border-amber-500/40 bg-amber-500/15 text-amber-100'
                              : 'border-rose-500/40 bg-rose-500/15 text-rose-100'
                        }`}>
                          {focusedIntegrationOnboardingContract.readiness}
                        </div>
                        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                          <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1 text-[11px] text-slate-300">
                            preset: <span className="text-slate-100">{focusedIntegrationOnboardingContract.preset.label || 'n/a'}</span>
                          </div>
                          <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1 text-[11px] text-slate-300">
                            endpoint: <span className="text-slate-100">{focusedIntegrationOnboardingContract.endpoint.validation.valid ? 'valid' : 'invalid'}</span>
                          </div>
                          <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1 text-[11px] text-slate-300">
                            auth: <span className="text-slate-100">{focusedIntegrationOnboardingContract.auth.configured ? 'configured' : 'missing'}</span>
                          </div>
                          <div className="rounded-lg border border-white/10 bg-black/20 px-2 py-1 text-[11px] text-slate-300">
                            signing: <span className="text-slate-100">{focusedIntegrationOnboardingContract.signing.configured ? 'configured' : 'missing'}</span>
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-400 break-all">
                          endpoint: {focusedIntegrationOnboardingContract.endpoint.resolvedEndpointMasked || 'not configured'}
                        </p>
                        {focusedIntegrationOnboardingContract.blockers.length > 0 ? (
                          <div className="space-y-1">
                            {focusedIntegrationOnboardingContract.blockers.slice(0, 4).map((message) => (
                              <p key={`blocker-${message}`} className="text-xs text-rose-200">
                                blocker: {message}
                              </p>
                            ))}
                          </div>
                        ) : null}
                        {focusedIntegrationOnboardingContract.warnings.length > 0 ? (
                          <div className="space-y-1">
                            {focusedIntegrationOnboardingContract.warnings.slice(0, 4).map((message) => (
                              <p key={`warning-${message}`} className="text-xs text-amber-200">
                                warning: {message}
                              </p>
                            ))}
                          </div>
                        ) : null}
                        <div className="grid gap-2 md:grid-cols-2">
                          <div className="rounded-lg border border-white/10 bg-slate-950/50 p-2">
                            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Required Headers</p>
                            <div className="mt-1 space-y-1">
                              {focusedIntegrationOnboardingContract.requiredHeaders.length === 0 ? (
                                <p className="text-xs text-slate-500">No required headers.</p>
                              ) : focusedIntegrationOnboardingContract.requiredHeaders.slice(0, 8).map((header) => (
                                <p key={header.name} className="text-xs text-slate-200">
                                  {header.name} <span className="text-slate-500">({header.source})</span>
                                </p>
                              ))}
                            </div>
                          </div>
                          <div className="rounded-lg border border-white/10 bg-slate-950/50 p-2">
                            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Checklist</p>
                            <div className="mt-1 space-y-1">
                              {focusedIntegrationOnboardingContract.checklist.slice(0, 6).map((item) => (
                                <p key={item.id} className={`text-xs ${item.pass ? 'text-emerald-200' : 'text-rose-200'}`}>
                                  {item.pass ? 'pass' : 'fail'}: {item.label}{item.required ? '' : ' (optional)'}
                                </p>
                              ))}
                            </div>
                          </div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-slate-950/50 p-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Payload Schema</p>
                            {focusedRecommendedCorrelationFields.length > 0 ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 border-cyan-500/30 bg-cyan-500/10 px-2 text-[11px] text-cyan-100 hover:bg-cyan-500/20"
                                onClick={() => handleIntegrationCorrelationFieldsChange(focusedRecommendedCorrelationFields)}
                                disabled={!canManageIntegrationSettings}
                              >
                                Use Recommended Correlation
                              </Button>
                            ) : null}
                          </div>
                          <div className="mt-2 grid gap-2 xl:grid-cols-2">
                            <div className="rounded-lg border border-white/10 bg-black/20 p-2">
                              <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Required Fields</p>
                              <p className="mt-1 text-xs text-slate-300">
                                {(focusedPayloadSchema?.requiredFields || []).slice(0, 12).join(', ') || 'No schema fields'}
                              </p>
                              <p className="mt-2 text-[11px] uppercase tracking-[0.12em] text-slate-500">Configured Correlation</p>
                              <p className="mt-1 text-xs text-slate-300">
                                {focusedCorrelationFields.join(', ') || 'None'}
                              </p>
                              <p className="mt-2 text-[11px] uppercase tracking-[0.12em] text-slate-500">Recommended Correlation</p>
                              <p className="mt-1 text-xs text-cyan-100">
                                {focusedRecommendedCorrelationFields.join(', ') || 'None'}
                              </p>
                            </div>
                            <div className="rounded-lg border border-white/10 bg-black/20 p-2">
                              <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Sample Payload</p>
                              <pre className="mt-1 max-h-[220px] overflow-auto whitespace-pre-wrap break-all text-[11px] leading-relaxed text-emerald-100">
                                {focusedPayloadSample}
                              </pre>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div className="grid gap-3 md:grid-cols-2">
                  <Input
                    value={integrationWebhookDraft}
                    onChange={(event) => setIntegrationWebhookDraft(event.target.value)}
                    placeholder="Global webhook URL"
                    className="bg-slate-950/70 border-white/10"
                    disabled={!canManageIntegrationSettings}
                  />
                  <Input
                    value={integrationSecretHintDraft}
                    onChange={(event) => setIntegrationSecretHintDraft(event.target.value)}
                    placeholder="Webhook secret hint"
                    className="bg-slate-950/70 border-white/10"
                    disabled={!canManageIntegrationSettings}
                  />
                </div>
                <div className="grid gap-3 md:grid-cols-5">
                  <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-3 text-xs text-cyan-100">
                    Active integrations: <span className="font-semibold text-white">{enabledIntegrationCount}</span>
                  </div>
                  <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-3 text-xs text-rose-100">
                    Failed deliveries: <span className="font-semibold text-white">{integrationSettings.failedDeliveries}</span>
                  </div>
                  <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-3 text-xs text-amber-100">
                    Service-account key status: <span className="font-semibold text-white">{integrationSettings.serviceAccountKeyStatus.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="rounded-lg border border-violet-500/25 bg-violet-500/10 px-3 py-3 text-xs text-violet-100">
                    Retry queue depth: <span className="font-semibold text-white">{integrationQueueDepth}</span>
                  </div>
                  <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-3 py-3 text-xs text-indigo-100">
                    Due now: <span className="font-semibold text-white">{integrationDueQueueCount}</span>
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Retry Policy</p>
                  <div className="mt-2 grid gap-3 md:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-center">
                    <div className="inline-flex items-center gap-2 text-xs text-slate-300">
                      <Switch
                        checked={Boolean(integrationSettings.retryEnabled)}
                        onCheckedChange={(checked) => handleIntegrationRetryPolicyChange('retryEnabled', Boolean(checked))}
                        disabled={!canManageIntegrationSettings}
                      />
                      Retry Enabled
                    </div>
                    <Input
                      type="number"
                      min={1}
                      max={15}
                      value={integrationSettings.retryMaxAttempts}
                      onChange={(event) => handleIntegrationRetryPolicyChange('retryMaxAttempts', Number(event.target.value))}
                      placeholder="Max attempts"
                      className="bg-slate-950/70 border-white/10"
                      disabled={!canManageIntegrationSettings}
                    />
                    <Input
                      type="number"
                      min={5}
                      max={1800}
                      value={integrationSettings.retryBaseDelaySeconds}
                      onChange={(event) => handleIntegrationRetryPolicyChange('retryBaseDelaySeconds', Number(event.target.value))}
                      placeholder="Base delay seconds"
                      className="bg-slate-950/70 border-white/10"
                      disabled={!canManageIntegrationSettings}
                    />
                    <Input
                      type="number"
                      min={30}
                      max={7200}
                      value={integrationSettings.retryMaxDelaySeconds}
                      onChange={(event) => handleIntegrationRetryPolicyChange('retryMaxDelaySeconds', Number(event.target.value))}
                      placeholder="Max delay seconds"
                      className="bg-slate-950/70 border-white/10"
                      disabled={!canManageIntegrationSettings}
                    />
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Correlation Fields</p>
                  <Input
                    value={(Array.isArray(integrationSettings.correlationFields) ? integrationSettings.correlationFields : []).join(', ')}
                    onChange={(event) => {
                      const fields = event.target.value
                        .split(',')
                        .map((entry) => entry.trim())
                        .filter(Boolean)
                        .slice(0, 12);
                      handleIntegrationCorrelationFieldsChange(fields);
                    }}
                    placeholder="actorId, resourceId, resourceType, workflowId, traceId"
                    className="mt-2 bg-slate-950/70 border-white/10"
                    disabled={!canManageIntegrationSettings}
                  />
                  <p className="mt-2 text-[11px] text-slate-500">
                    Comma-separated `correlation.*` fields expected by downstream SIEM parsers.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    className="bg-cyan-500 text-black hover:bg-cyan-400"
                    onClick={() => void handleSaveIntegrationSettings()}
                    disabled={isIntegrationSaving || isIntegrationLoading || !selectedOrganizationId || !canManageIntegrationSettings}
                  >
                    {isIntegrationSaving ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                    Save Integration Settings
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="border-indigo-500/35 bg-indigo-500/10 text-indigo-100 hover:bg-indigo-500/20"
                    onClick={() => void handleProcessIntegrationDeliveryQueue()}
                    disabled={isIntegrationSaving || isIntegrationLoading || isIntegrationQueueProcessing || !selectedOrganizationId || !canManageIntegrationSettings}
                  >
                    {isIntegrationQueueProcessing ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                    Process Retry Queue
                  </Button>
                  {lastIntegrationUpdatedAt ? (
                    <p className="self-center text-xs text-slate-400">
                      Last saved: {formatDateTime(lastIntegrationUpdatedAt)}
                    </p>
                  ) : null}
                  <p className="self-center text-xs text-slate-500">
                    Last successful export: {formatDateTime(integrationSettings.lastSuccessfulExportAt || null)}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Delivery History</p>
                    <span className="text-xs text-slate-500">{integrationDeliveryLogEntries.length} entries</span>
                  </div>
                  {integrationDeliveryLogEntries.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-400">No delivery events yet. Run provider test to create first event.</p>
                  ) : (
                    <div className="mt-2 space-y-2 max-h-[260px] overflow-auto pr-1">
                      {integrationDeliveryLogEntries.slice(0, 12).map((entry) => (
                        <div key={entry.id} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-white">{entry.provider}</p>
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] ${
                              entry.status === 'failed'
                                ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                                : entry.status === 'replayed'
                                  ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
                                  : entry.status === 'delivered'
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                                    : 'border-indigo-500/40 bg-indigo-500/10 text-indigo-200'
                            }`}>
                              {entry.status}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-400">
                            Attempt {entry.attempt} | HTTP {entry.httpStatus || 'n/a'} | latency {entry.latencyMs}ms
                          </p>
                          <p className="mt-1 truncate text-slate-500">Endpoint: {entry.endpoint || 'not configured'}</p>
                          <p className="mt-1 text-slate-500">At: {formatDateTime(entry.createdAt || null)}</p>
                          {entry.error ? (
                            <p className="mt-1 text-rose-200">Error: {entry.error}</p>
                          ) : null}
                          {entry.status === 'failed' && canManageIntegrationSettings ? (
                            <div className="mt-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 border-cyan-500/35 bg-cyan-500/10 text-cyan-100 hover:bg-cyan-500/20"
                                onClick={() => {
                                  void handleReplayIntegrationDelivery(entry.id);
                                }}
                                disabled={isIntegrationSaving || isIntegrationLoading || integrationReplayDeliveryId === entry.id}
                              >
                                {integrationReplayDeliveryId === entry.id ? <RefreshCw className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                                Replay Delivery
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {!canManageIntegrationSettings ? (
                  <p className="text-xs text-amber-300">Current role is read-only for integration configuration changes.</p>
                ) : null}
              </div>
  );
}
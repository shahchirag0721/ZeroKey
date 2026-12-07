import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';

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
                  <p className="text-xs text-muted-foreground">Loading integration settings...</p>
                ) : null}
                <div className="rounded-xl border border-border bg-card p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Filter Shortcuts (This Page)</p>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-8 border-border bg-card px-3 text-xs text-foreground hover:bg-card"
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
                          ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-700'
                          : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
                      }`}
                    >
                      Enabled
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateToTab('integrations', 'disabled')}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        activeTab === 'integrations' && activeFocus === 'disabled'
                          ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-700'
                          : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
                      }`}
                    >
                      Disabled
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateToTab('integrations')}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        activeTab === 'integrations' && !activeFocus
                          ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-700'
                          : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
                      }`}
                    >
                      All Providers
                    </button>
                  </div>
                </div>
                {activeFocus ? (
                  <div className="inline-flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-700">
                    Filter: {activeFocus} ({focusedIntegrationProviderCards.length})
                    <button type="button" className="underline underline-offset-2" onClick={() => navigateToTab('integrations')}>
                      Clear
                    </button>
                  </div>
                ) : null}
                {focusedIntegrationProviderCards.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border bg-card p-5">
                    <p className="text-sm font-semibold text-foreground">No integrations match current filter.</p>
                    <p className="mt-1 text-xs text-muted-foreground">Enable providers or clear filter to configure SIEM/webhook connectivity.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button type="button" variant="outline" className="border-border bg-card text-foreground hover:bg-card" onClick={() => navigateToTab('integrations')}>
                        Clear Filter
                      </Button>
                      <Button type="button" variant="outline" className="border-border bg-card text-foreground hover:bg-card" onClick={() => navigateToTab('identity')}>
                        Identity Setup
                      </Button>
                    </div>
                  </div>
                ) : null}
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {focusedIntegrationProviderCards.map((integration) => (
                    <div key={integration.key} className="rounded-2xl border border-border bg-card p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-foreground">{integration.label}</p>
                          <p className="mt-1 text-xs text-muted-foreground">{formatIntegrationStatus(integration.state.status)}</p>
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
                        className="mt-3 h-9 w-full rounded-md border border-border bg-card px-3 text-xs text-foreground"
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
                        className="mt-3 bg-card border-border"
                        disabled={!canManageIntegrationSettings}
                      />
                      <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] text-muted-foreground">
                        <div className="rounded-lg border border-border zk-org-inset px-2 py-1">
                          transport: <span className="text-foreground">{integration.state.transport}</span>
                        </div>
                        <div className="rounded-lg border border-border zk-org-inset px-2 py-1">
                          auth: <span className="text-foreground">{integration.state.authType}</span>
                        </div>
                        <div className="rounded-lg border border-border zk-org-inset px-2 py-1">
                          timeout: <span className="text-foreground">{integration.state.timeoutMs}ms</span>
                        </div>
                        <div className="rounded-lg border border-border zk-org-inset px-2 py-1">
                          batch: <span className="text-foreground">{integration.state.batchSize}</span>
                        </div>
                        <div className="rounded-lg border border-border zk-org-inset px-2 py-1">
                          queue: <span className="text-foreground">{integration.observability.queueDepth}</span>
                        </div>
                        <div className="rounded-lg border border-border zk-org-inset px-2 py-1">
                          fail streak: <span className="text-foreground">{integration.observability.consecutiveFailures}</span>
                        </div>
                        <div className="rounded-lg border border-border zk-org-inset px-2 py-1">
                          signing: <span className="text-foreground">{integration.state.signingMode}</span>
                        </div>
                        <div className="rounded-lg border border-border zk-org-inset px-2 py-1">
                          signing key: <span className="text-foreground">{integration.state.signingKeyId || 'n/a'}</span>
                        </div>
                        <div className="rounded-lg border border-border zk-org-inset px-2 py-1">
                          signing secret: <span className="text-foreground">{integration.state.signingConfigured ? 'configured' : 'not configured'}</span>
                        </div>
                        <div className="rounded-lg border border-border zk-org-inset px-2 py-1">
                          auth secret: <span className="text-foreground">{integration.state.authConfigured ? 'configured' : 'not configured'}</span>
                        </div>
                      </div>
                      <p className="mt-2 text-[11px] text-muted-foreground">
                        last status: {integration.observability.lastStatus || 'n/a'} | http {integration.observability.lastHttpStatus || 'n/a'} | at {formatDateTime(integration.observability.lastAttemptAt || null)}
                      </p>
                      <div className="mt-3 space-y-2 rounded-lg border border-border bg-card p-2">
                        <p className="text-[11px] uppercase tracking-[0.1em] text-muted-foreground">Signing Rotation Policy</p>
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={integration.state.signingMode}
                            onChange={(event) => handleIntegrationSigningPolicyChange(integration.key, 'signingMode', event.target.value as OrganizationIntegrationSigningMode)}
                            className="h-8 rounded-md border border-border bg-card px-2 text-[11px] text-foreground"
                            disabled={!canManageIntegrationSettings}
                          >
                            <option value="none">none</option>
                            <option value="hmac_sha256">hmac_sha256</option>
                          </select>
                          <label className="inline-flex items-center justify-between rounded-md border border-border zk-org-inset px-2 py-1 text-[11px] text-muted-foreground">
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
                            className="h-8 bg-card border-border text-[11px]"
                            disabled={!canManageIntegrationSettings || integration.state.signingMode !== 'hmac_sha256' || !integration.state.signingAutoRotateEnabled}
                          />
                          <div className="rounded-md border border-border zk-org-inset px-2 py-1 text-[11px] text-muted-foreground">
                            last rotated: <span className="text-foreground">{formatDateTime(integration.state.signingLastRotatedAt || null)}</span>
                          </div>
                        </div>
                        {integration.state.signingSecretHint ? (
                          <p className="text-[10px] text-muted-foreground">signing hint: {integration.state.signingSecretHint}</p>
                        ) : null}
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="border-border bg-card text-foreground hover:bg-card"
                          onClick={() => {
                            void handleOpenIntegrationOnboardingContract(integration.key);
                          }}
                          disabled={isIntegrationSaving || isIntegrationLoading}
                        >
                          {integrationOnboardingLoadingKey === integration.key ? <ZeroKeyMark  className="h-3.5 w-3.5 mr-1.5" /> : null}
                          Onboarding Contract
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="border-border bg-card text-foreground hover:bg-card"
                          onClick={() => {
                            void handleConfigureIntegration(integration.key);
                          }}
                          disabled={isIntegrationSaving || isIntegrationLoading || !canManageIntegrationSettings || integrationTestProviderKey === integration.key}
                        >
                          {integrationTestProviderKey === integration.key ? <ZeroKeyMark  className="h-3.5 w-3.5 mr-1.5" /> : null}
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
                        <p className="text-xs uppercase tracking-[0.12em] text-cyan-700">Provider Onboarding Contract</p>
                        <p className="text-sm font-semibold text-foreground">
                          {focusedIntegrationOnboardingContract?.providerLabel || integrationOnboardingFocusProvider}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 border-border bg-card text-foreground hover:bg-card"
                          onClick={() => {
                            void handleRefreshIntegrationOnboardingContract(integrationOnboardingFocusProvider);
                          }}
                          disabled={integrationOnboardingLoadingKey === integrationOnboardingFocusProvider || isIntegrationLoading}
                        >
                          {integrationOnboardingLoadingKey === integrationOnboardingFocusProvider ? <ZeroKeyMark  className="h-3.5 w-3.5 mr-1" /> : null}
                          Refresh
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 border-border bg-card text-foreground hover:bg-card"
                          onClick={handleCloseIntegrationOnboardingContract}
                        >
                          Close
                        </Button>
                      </div>
                    </div>
                    {integrationOnboardingLoadingKey === integrationOnboardingFocusProvider ? (
                      <p className="text-xs text-muted-foreground">Loading contract...</p>
                    ) : null}
                    {!focusedIntegrationOnboardingContract && integrationOnboardingLoadingKey !== integrationOnboardingFocusProvider ? (
                      <p className="text-xs text-muted-foreground">No contract snapshot loaded yet for this provider.</p>
                    ) : null}
                    {focusedIntegrationOnboardingContract ? (
                      <div className="space-y-3">
                        <div className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] uppercase tracking-[0.12em] ${
                          focusedIntegrationOnboardingContract.readiness === 'ready'
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700'
                            : focusedIntegrationOnboardingContract.readiness === 'warning'
                              ? 'border-amber-500/40 bg-amber-500/15 text-amber-700'
                              : 'border-rose-500/40 bg-rose-500/15 text-rose-700'
                        }`}>
                          {focusedIntegrationOnboardingContract.readiness}
                        </div>
                        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                          <div className="rounded-lg border border-border zk-org-inset px-2 py-1 text-[11px] text-muted-foreground">
                            preset: <span className="text-foreground">{focusedIntegrationOnboardingContract.preset.label || 'n/a'}</span>
                          </div>
                          <div className="rounded-lg border border-border zk-org-inset px-2 py-1 text-[11px] text-muted-foreground">
                            endpoint: <span className="text-foreground">{focusedIntegrationOnboardingContract.endpoint.validation.valid ? 'valid' : 'invalid'}</span>
                          </div>
                          <div className="rounded-lg border border-border zk-org-inset px-2 py-1 text-[11px] text-muted-foreground">
                            auth: <span className="text-foreground">{focusedIntegrationOnboardingContract.auth.configured ? 'configured' : 'missing'}</span>
                          </div>
                          <div className="rounded-lg border border-border zk-org-inset px-2 py-1 text-[11px] text-muted-foreground">
                            signing: <span className="text-foreground">{focusedIntegrationOnboardingContract.signing.configured ? 'configured' : 'missing'}</span>
                          </div>
                        </div>
                        <p className="text-[11px] text-muted-foreground break-all">
                          endpoint: {focusedIntegrationOnboardingContract.endpoint.resolvedEndpointMasked || 'not configured'}
                        </p>
                        {focusedIntegrationOnboardingContract.blockers.length > 0 ? (
                          <div className="space-y-1">
                            {focusedIntegrationOnboardingContract.blockers.slice(0, 4).map((message) => (
                              <p key={`blocker-${message}`} className="text-xs text-rose-700">
                                blocker: {message}
                              </p>
                            ))}
                          </div>
                        ) : null}
                        {focusedIntegrationOnboardingContract.warnings.length > 0 ? (
                          <div className="space-y-1">
                            {focusedIntegrationOnboardingContract.warnings.slice(0, 4).map((message) => (
                              <p key={`warning-${message}`} className="text-xs text-amber-700">
                                warning: {message}
                              </p>
                            ))}
                          </div>
                        ) : null}
                        <div className="grid gap-2 md:grid-cols-2">
                          <div className="rounded-lg border border-border bg-card p-2">
                            <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Required Headers</p>
                            <div className="mt-1 space-y-1">
                              {focusedIntegrationOnboardingContract.requiredHeaders.length === 0 ? (
                                <p className="text-xs text-muted-foreground">No required headers.</p>
                              ) : focusedIntegrationOnboardingContract.requiredHeaders.slice(0, 8).map((header) => (
                                <p key={header.name} className="text-xs text-foreground">
                                  {header.name} <span className="text-muted-foreground">({header.source})</span>
                                </p>
                              ))}
                            </div>
                          </div>
                          <div className="rounded-lg border border-border bg-card p-2">
                            <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Checklist</p>
                            <div className="mt-1 space-y-1">
                              {focusedIntegrationOnboardingContract.checklist.slice(0, 6).map((item) => (
                                <p key={item.id} className={`text-xs ${item.pass ? 'text-emerald-700' : 'text-rose-700'}`}>
                                  {item.pass ? 'pass' : 'fail'}: {item.label}{item.required ? '' : ' (optional)'}
                                </p>
                              ))}
                            </div>
                          </div>
                        </div>
                        <div className="rounded-lg border border-border bg-card p-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Payload Schema</p>
                            {focusedRecommendedCorrelationFields.length > 0 ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 border-cyan-500/30 bg-cyan-500/10 px-2 text-[11px] text-cyan-700 hover:bg-cyan-500/20"
                                onClick={() => handleIntegrationCorrelationFieldsChange(focusedRecommendedCorrelationFields)}
                                disabled={!canManageIntegrationSettings}
                              >
                                Use Recommended Correlation
                              </Button>
                            ) : null}
                          </div>
                          <div className="mt-2 grid gap-2 xl:grid-cols-2">
                            <div className="rounded-lg border border-border zk-org-inset p-2">
                              <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Required Fields</p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {(focusedPayloadSchema?.requiredFields || []).slice(0, 12).join(', ') || 'No schema fields'}
                              </p>
                              <p className="mt-2 text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Configured Correlation</p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {focusedCorrelationFields.join(', ') || 'None'}
                              </p>
                              <p className="mt-2 text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Recommended Correlation</p>
                              <p className="mt-1 text-xs text-cyan-700">
                                {focusedRecommendedCorrelationFields.join(', ') || 'None'}
                              </p>
                            </div>
                            <div className="rounded-lg border border-border zk-org-inset p-2">
                              <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Sample Payload</p>
                              <pre className="mt-1 max-h-[220px] overflow-auto whitespace-pre-wrap break-all text-[11px] leading-relaxed text-emerald-700">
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
                    className="bg-card border-border"
                    disabled={!canManageIntegrationSettings}
                  />
                  <Input
                    value={integrationSecretHintDraft}
                    onChange={(event) => setIntegrationSecretHintDraft(event.target.value)}
                    placeholder="Webhook secret hint"
                    className="bg-card border-border"
                    disabled={!canManageIntegrationSettings}
                  />
                </div>
                <div className="grid gap-3 md:grid-cols-5">
                  <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-3 text-xs text-cyan-700">
                    Active integrations: <span className="font-semibold text-foreground">{enabledIntegrationCount}</span>
                  </div>
                  <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-3 text-xs text-rose-700">
                    Failed deliveries: <span className="font-semibold text-foreground">{integrationSettings.failedDeliveries}</span>
                  </div>
                  <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-3 text-xs text-amber-700">
                    Service-account key status: <span className="font-semibold text-foreground">{integrationSettings.serviceAccountKeyStatus.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="rounded-lg border border-violet-500/25 bg-violet-500/10 px-3 py-3 text-xs text-violet-700">
                    Retry queue depth: <span className="font-semibold text-foreground">{integrationQueueDepth}</span>
                  </div>
                  <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-3 py-3 text-xs text-indigo-700">
                    Due now: <span className="font-semibold text-foreground">{integrationDueQueueCount}</span>
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-card p-3">
                  <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Retry Policy</p>
                  <div className="mt-2 grid gap-3 md:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-center">
                    <div className="inline-flex items-center gap-2 text-xs text-muted-foreground">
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
                      className="bg-card border-border"
                      disabled={!canManageIntegrationSettings}
                    />
                    <Input
                      type="number"
                      min={5}
                      max={1800}
                      value={integrationSettings.retryBaseDelaySeconds}
                      onChange={(event) => handleIntegrationRetryPolicyChange('retryBaseDelaySeconds', Number(event.target.value))}
                      placeholder="Base delay seconds"
                      className="bg-card border-border"
                      disabled={!canManageIntegrationSettings}
                    />
                    <Input
                      type="number"
                      min={30}
                      max={7200}
                      value={integrationSettings.retryMaxDelaySeconds}
                      onChange={(event) => handleIntegrationRetryPolicyChange('retryMaxDelaySeconds', Number(event.target.value))}
                      placeholder="Max delay seconds"
                      className="bg-card border-border"
                      disabled={!canManageIntegrationSettings}
                    />
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-card p-3">
                  <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Correlation Fields</p>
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
                    className="mt-2 bg-card border-border"
                    disabled={!canManageIntegrationSettings}
                  />
                  <p className="mt-2 text-[11px] text-muted-foreground">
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
                    {isIntegrationSaving ? <ZeroKeyMark  className="h-4 w-4 mr-2" /> : null}
                    Save Integration Settings
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="border-indigo-500/35 bg-indigo-500/10 text-indigo-700 hover:bg-indigo-500/20"
                    onClick={() => void handleProcessIntegrationDeliveryQueue()}
                    disabled={isIntegrationSaving || isIntegrationLoading || isIntegrationQueueProcessing || !selectedOrganizationId || !canManageIntegrationSettings}
                  >
                    {isIntegrationQueueProcessing ? <ZeroKeyMark  className="h-4 w-4 mr-2" /> : null}
                    Process Retry Queue
                  </Button>
                  {lastIntegrationUpdatedAt ? (
                    <p className="self-center text-xs text-muted-foreground">
                      Last saved: {formatDateTime(lastIntegrationUpdatedAt)}
                    </p>
                  ) : null}
                  <p className="self-center text-xs text-muted-foreground">
                    Last successful export: {formatDateTime(integrationSettings.lastSuccessfulExportAt || null)}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Delivery History</p>
                    <span className="text-xs text-muted-foreground">{integrationDeliveryLogEntries.length} entries</span>
                  </div>
                  {integrationDeliveryLogEntries.length === 0 ? (
                    <p className="mt-2 text-xs text-muted-foreground">No delivery events yet. Run provider test to create first event.</p>
                  ) : (
                    <div className="mt-2 space-y-2 max-h-[260px] overflow-auto pr-1">
                      {integrationDeliveryLogEntries.slice(0, 12).map((entry) => (
                        <div key={entry.id} className="rounded-lg border border-border zk-org-inset px-3 py-2 text-xs text-foreground">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-foreground">{entry.provider}</p>
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] ${
                              entry.status === 'failed'
                                ? 'border-rose-500/40 bg-rose-500/10 text-rose-700'
                                : entry.status === 'replayed'
                                  ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-700'
                                  : entry.status === 'delivered'
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700'
                                    : 'border-indigo-500/40 bg-indigo-500/10 text-indigo-700'
                            }`}>
                              {entry.status}
                            </span>
                          </div>
                          <p className="mt-1 text-muted-foreground">
                            Attempt {entry.attempt} | HTTP {entry.httpStatus || 'n/a'} | latency {entry.latencyMs}ms
                          </p>
                          <p className="mt-1 truncate text-muted-foreground">Endpoint: {entry.endpoint || 'not configured'}</p>
                          <p className="mt-1 text-muted-foreground">At: {formatDateTime(entry.createdAt || null)}</p>
                          {entry.error ? (
                            <p className="mt-1 text-rose-700">Error: {entry.error}</p>
                          ) : null}
                          {entry.status === 'failed' && canManageIntegrationSettings ? (
                            <div className="mt-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 border-cyan-500/35 bg-cyan-500/10 text-cyan-700 hover:bg-cyan-500/20"
                                onClick={() => {
                                  void handleReplayIntegrationDelivery(entry.id);
                                }}
                                disabled={isIntegrationSaving || isIntegrationLoading || integrationReplayDeliveryId === entry.id}
                              >
                                {integrationReplayDeliveryId === entry.id ? <ZeroKeyMark  className="h-3.5 w-3.5 mr-1" /> : null}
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
                  <p className="text-xs text-amber-700">Current role is read-only for integration configuration changes.</p>
                ) : null}
              </div>
  );
}
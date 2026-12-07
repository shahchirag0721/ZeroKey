import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import type { Dispatch, SetStateAction } from 'react';
import { Activity, AlertTriangle, Building2, CheckCircle2, FileBarChart2, PlugZap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type {
  OrganizationIntegrationDeliveryEvent,
  OrganizationIntegrationProviderKey,
  OrganizationIntegrationProviderState,
  OrganizationIntegrationSettings,
} from '@/lib/organizationApi';

type IntegrationInsights = {
  total: number;
  enabled: number;
  connected: number;
  degraded: number;
  notConnected: number;
};

interface AdminConsoleIntegrationsPanelProps {
  canEditAdminIntegrations: boolean;
  monitoringReadinessLabel: string;
  onSaveIntegrations: () => void;
  isIntegrationSaving: boolean;
  selectedOrganizationId: string;
  lastIntegrationUpdatedAt: string;
  formatDateTime: (value: string) => string;
  integrationInsights: IntegrationInsights;
  integrationDraft: OrganizationIntegrationSettings;
  setIntegrationDraft: Dispatch<SetStateAction<OrganizationIntegrationSettings>>;
  integrationEntries: Array<[OrganizationIntegrationProviderKey, OrganizationIntegrationProviderState]>;
  integrationProviderLabels: Record<OrganizationIntegrationProviderKey, string>;
  onRunIntegrationDeliveryTest: (providerKey: OrganizationIntegrationProviderKey) => void;
  integrationTestProviderKey: OrganizationIntegrationProviderKey | '';
  onIntegrationEndpointChange: (providerKey: OrganizationIntegrationProviderKey, endpoint: string) => void;
  onIntegrationProviderToggle: (providerKey: OrganizationIntegrationProviderKey, enabled: boolean) => void;
  onIntegrationRetryFieldChange: (
    field: 'retryEnabled' | 'retryBaseDelaySeconds' | 'retryMaxDelaySeconds' | 'retryMaxAttempts',
    value: boolean | number,
  ) => void;
  onIntegrationRetentionFieldChange: (
    field: 'deliveryLogDays' | 'deadLetterDays' | 'queueMaxAgeDays',
    value: number,
  ) => void;
  onProcessIntegrationQueue: () => void;
  isIntegrationQueueProcessing: boolean;
  failedIntegrationDeliveries: OrganizationIntegrationDeliveryEvent[];
  onReplayIntegrationDelivery: (deliveryId: string) => void;
  integrationReplayDeliveryId: string;
}

export function AdminConsoleIntegrationsPanel({
  canEditAdminIntegrations,
  monitoringReadinessLabel,
  onSaveIntegrations,
  isIntegrationSaving,
  selectedOrganizationId,
  lastIntegrationUpdatedAt,
  formatDateTime,
  integrationInsights,
  integrationDraft,
  setIntegrationDraft,
  integrationEntries,
  integrationProviderLabels,
  onRunIntegrationDeliveryTest,
  integrationTestProviderKey,
  onIntegrationEndpointChange,
  onIntegrationProviderToggle,
  onIntegrationRetryFieldChange,
  onIntegrationRetentionFieldChange,
  onProcessIntegrationQueue,
  isIntegrationQueueProcessing,
  failedIntegrationDeliveries,
  onReplayIntegrationDelivery,
  integrationReplayDeliveryId,
}: AdminConsoleIntegrationsPanelProps) {
  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-cyan-500/20 bg-gradient-to-br from-cyan-500/10 via-blue-500/10 to-card p-5 shadow-glass">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-cyan-700">
              <PlugZap className="h-3.5 w-3.5" />
              Monitoring & SIEM
            </div>
            <p className="mt-3 text-2xl font-bold text-foreground">Connector Reliability Console</p>
            <p className="mt-1 text-sm text-foreground">
              Structured event export, connector health, delivery stability, and downstream readiness snapshot.
            </p>
          </div>
          <div className="w-full max-w-sm rounded-xl border border-border bg-black/25 p-3">
            <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Edit Controls</p>
            <p className="mt-1 text-sm text-foreground">
              {canEditAdminIntegrations
                ? 'Owner/Admin edit mode active. Provider endpoints and retry policy can be saved from this console.'
                : 'Manager mode me integration settings read-only hain. Edit owner/admin scope me hai.'}
            </p>
            <p className="mt-2 rounded-lg border border-border bg-black/20 px-2.5 py-1.5 text-xs text-muted-foreground">
              Readiness: <span className="font-semibold text-foreground">{monitoringReadinessLabel}</span>
            </p>
            <Button
              type="button"
              size="sm"
              className="mt-3 bg-cyan-500 text-black hover:bg-cyan-400"
              onClick={onSaveIntegrations}
              disabled={!canEditAdminIntegrations || isIntegrationSaving || !selectedOrganizationId}
            >
              {isIntegrationSaving ? <ZeroKeyMark  className="h-3.5 w-3.5 mr-1" /> : null}
              Save Integrations
            </Button>
            {lastIntegrationUpdatedAt ? (
              <p className="mt-2 text-xs text-muted-foreground">Last saved: {formatDateTime(lastIntegrationUpdatedAt)}</p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-700">Total Providers</p>
            <Building2 className="h-4 w-4 text-cyan-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{integrationInsights.total}</p>
          <p className="text-xs text-cyan-700">Configured connector slots</p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-700">Connected</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{integrationInsights.connected}</p>
          <p className="text-xs text-emerald-700">Healthy export targets</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-amber-700">Degraded</p>
            <AlertTriangle className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{integrationInsights.degraded}</p>
          <p className="text-xs text-amber-700">Needs troubleshooting</p>
        </div>
        <div className="rounded-xl border border-slate-500/25 bg-slate-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-foreground">Not Connected</p>
            <FileBarChart2 className="h-4 w-4 text-foreground" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{integrationInsights.notConnected}</p>
          <p className="text-xs text-foreground">Inactive connector paths</p>
        </div>
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-violet-700">Delivery Queue</p>
            <Activity className="h-4 w-4 text-violet-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{integrationDraft.failedDeliveries}</p>
          <p className="text-xs text-violet-700">Failed delivery backlog</p>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="rounded-2xl border border-border bg-background/40 p-4 shadow-glass">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">Connector Registry</p>
            <PlugZap className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="mt-4 grid gap-3">
            {integrationEntries.map(([key, provider]) => (
              <div key={key} className="rounded-xl border border-border bg-black/20 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground">{integrationProviderLabels[key]}</p>
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs ${
                      provider.status === 'connected'
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700'
                        : provider.status === 'degraded'
                          ? 'border-amber-500/35 bg-amber-500/10 text-amber-700'
                          : 'border-slate-500/35 bg-slate-500/10 text-muted-foreground'
                    }`}>
                      {provider.status}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 border-border bg-card px-2 text-[11px] text-foreground hover:bg-card"
                      onClick={() => onRunIntegrationDeliveryTest(key)}
                      disabled={!canEditAdminIntegrations || integrationTestProviderKey === key || !selectedOrganizationId}
                    >
                      {integrationTestProviderKey === key ? <ZeroKeyMark  className="h-3 w-3 mr-1" /> : null}
                      Send Test
                    </Button>
                  </div>
                </div>
                <div className="mt-2 grid gap-2 md:grid-cols-[minmax(0,1fr)_auto]">
                  <Input
                    value={provider.endpoint}
                    onChange={(event) => onIntegrationEndpointChange(key, event.target.value)}
                    placeholder="Connector endpoint"
                    disabled={!canEditAdminIntegrations}
                    className="h-8 bg-card border-border text-xs"
                  />
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-1.5 text-xs text-foreground">
                    <span>Enabled</span>
                    <Switch
                      checked={provider.enabled}
                      onCheckedChange={(checked) => onIntegrationProviderToggle(key, checked)}
                      disabled={!canEditAdminIntegrations}
                    />
                  </label>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  <Input
                    type="number"
                    min={1000}
                    max={20000}
                    value={String(provider.timeoutMs)}
                    onChange={(event) => {
                      const nextValue = Number.parseInt(event.target.value || '5000', 10) || 5000;
                      setIntegrationDraft((prev) => ({
                        ...prev,
                        providers: {
                          ...prev.providers,
                          [key]: {
                            ...prev.providers[key],
                            timeoutMs: nextValue,
                          },
                        },
                      }));
                    }}
                    disabled={!canEditAdminIntegrations}
                    className="h-8 bg-card border-border text-xs"
                  />
                  <Input
                    type="number"
                    min={1}
                    max={2000}
                    value={String(provider.batchSize)}
                    onChange={(event) => {
                      const nextValue = Number.parseInt(event.target.value || '100', 10) || 100;
                      setIntegrationDraft((prev) => ({
                        ...prev,
                        providers: {
                          ...prev.providers,
                          [key]: {
                            ...prev.providers[key],
                            batchSize: nextValue,
                          },
                        },
                      }));
                    }}
                    disabled={!canEditAdminIntegrations}
                    className="h-8 bg-card border-border text-xs"
                  />
                  <Input
                    type="number"
                    min={64}
                    max={8192}
                    value={String(provider.payloadLimitKb)}
                    onChange={(event) => {
                      const nextValue = Number.parseInt(event.target.value || '512', 10) || 512;
                      setIntegrationDraft((prev) => ({
                        ...prev,
                        providers: {
                          ...prev.providers,
                          [key]: {
                            ...prev.providers[key],
                            payloadLimitKb: nextValue,
                          },
                        },
                      }));
                    }}
                    disabled={!canEditAdminIntegrations}
                    className="h-8 bg-card border-border text-xs"
                  />
                </div>
                <div className="mt-2 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
                  <p>Last success: <span className="font-semibold text-foreground">{formatDateTime(provider.lastSuccessAt)}</span></p>
                  <p>Last failure: <span className="font-semibold text-foreground">{formatDateTime(provider.lastFailureAt)}</span></p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <p className="text-sm font-semibold text-foreground">Global Delivery Controls</p>
            <div className="mt-3 space-y-2 text-xs text-muted-foreground">
              <Input
                value={integrationDraft.webhookUrl}
                onChange={(event) => setIntegrationDraft((prev) => ({ ...prev, webhookUrl: event.target.value }))}
                placeholder="Global webhook URL (optional)"
                disabled={!canEditAdminIntegrations}
                className="h-9 bg-card border-border text-xs"
              />
              <Input
                value={integrationDraft.webhookSecretHint}
                onChange={(event) => setIntegrationDraft((prev) => ({ ...prev, webhookSecretHint: event.target.value }))}
                placeholder="Webhook secret hint"
                disabled={!canEditAdminIntegrations}
                className="h-9 bg-card border-border text-xs"
              />
              <label className="flex items-center justify-between rounded-lg border border-border bg-black/20 px-3 py-2 text-foreground">
                <span>Retry Enabled</span>
                <Switch
                  checked={integrationDraft.retryEnabled}
                  onCheckedChange={(checked) => onIntegrationRetryFieldChange('retryEnabled', checked)}
                  disabled={!canEditAdminIntegrations}
                />
              </label>
              <div className="grid gap-2 sm:grid-cols-3">
                <Input
                  type="number"
                  min={5}
                  max={1800}
                  value={String(integrationDraft.retryBaseDelaySeconds)}
                  onChange={(event) => onIntegrationRetryFieldChange('retryBaseDelaySeconds', Number.parseInt(event.target.value || '30', 10))}
                  disabled={!canEditAdminIntegrations}
                  className="h-8 bg-card border-border text-xs"
                />
                <Input
                  type="number"
                  min={30}
                  max={7200}
                  value={String(integrationDraft.retryMaxDelaySeconds)}
                  onChange={(event) => onIntegrationRetryFieldChange('retryMaxDelaySeconds', Number.parseInt(event.target.value || '900', 10))}
                  disabled={!canEditAdminIntegrations}
                  className="h-8 bg-card border-border text-xs"
                />
                <Input
                  type="number"
                  min={1}
                  max={15}
                  value={String(integrationDraft.retryMaxAttempts)}
                  onChange={(event) => onIntegrationRetryFieldChange('retryMaxAttempts', Number.parseInt(event.target.value || '5', 10))}
                  disabled={!canEditAdminIntegrations}
                  className="h-8 bg-card border-border text-xs"
                />
              </div>
              <div className="rounded-lg border border-border bg-black/20 p-2.5">
                <p className="mb-2 text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Retention Policy (Days)</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Input
                    type="number"
                    min={1}
                    max={3650}
                    value={String(integrationDraft.retentionPolicy.deliveryLogDays)}
                    onChange={(event) => onIntegrationRetentionFieldChange('deliveryLogDays', Number.parseInt(event.target.value || '30', 10))}
                    disabled={!canEditAdminIntegrations}
                    className="h-8 bg-card border-border text-xs"
                  />
                  <Input
                    type="number"
                    min={1}
                    max={3650}
                    value={String(integrationDraft.retentionPolicy.deadLetterDays)}
                    onChange={(event) => onIntegrationRetentionFieldChange('deadLetterDays', Number.parseInt(event.target.value || '90', 10))}
                    disabled={!canEditAdminIntegrations}
                    className="h-8 bg-card border-border text-xs"
                  />
                  <Input
                    type="number"
                    min={1}
                    max={3650}
                    value={String(integrationDraft.retentionPolicy.queueMaxAgeDays)}
                    onChange={(event) => onIntegrationRetentionFieldChange('queueMaxAgeDays', Number.parseInt(event.target.value || '30', 10))}
                    disabled={!canEditAdminIntegrations}
                    className="h-8 bg-card border-border text-xs"
                  />
                </div>
              </div>
              <div className="rounded-lg border border-border bg-black/20 p-2.5">
                <p className="mb-2 text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Correlation Fields (SIEM)</p>
                <Input
                  value={(Array.isArray(integrationDraft.correlationFields) ? integrationDraft.correlationFields : []).join(', ')}
                  onChange={(event) => {
                    const nextFields = event.target.value
                      .split(',')
                      .map((entry) => entry.trim())
                      .filter(Boolean)
                      .slice(0, 12);
                    setIntegrationDraft((prev) => ({
                      ...prev,
                      correlationFields: nextFields,
                    }));
                  }}
                  placeholder="actorId, resourceId, resourceType, workflowId, traceId"
                  disabled={!canEditAdminIntegrations}
                  className="h-8 bg-card border-border text-xs"
                />
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Comma-separated fields used in outbound `correlation.*` payload keys.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full border-border bg-card text-foreground hover:bg-card"
                onClick={onProcessIntegrationQueue}
                disabled={!canEditAdminIntegrations || isIntegrationQueueProcessing || !selectedOrganizationId}
              >
                {isIntegrationQueueProcessing ? <ZeroKeyMark  className="h-3.5 w-3.5 mr-1" /> : null}
                Process Queue Now
              </Button>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <p className="text-sm font-semibold text-foreground">Monitoring Checklist</p>
            <div className="mt-3 space-y-2 text-xs text-muted-foreground">
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">1. Failed deliveries ko near-zero maintain karo.</p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">2. Degraded connectors ka root-cause fix and retest karo.</p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">3. Service-account key health ko expiry schedule ke saath monitor karo.</p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">4. Critical SIEM exports ke liye at least one backup path rakho.</p>
            </div>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <p className="text-sm font-semibold text-foreground">Failed Delivery Backlog</p>
            <div className="mt-3 space-y-2 text-xs text-muted-foreground">
              {failedIntegrationDeliveries.length === 0 ? (
                <p className="rounded-lg border border-border bg-black/20 px-3 py-2 text-muted-foreground">No failed deliveries in current snapshot.</p>
              ) : (
                failedIntegrationDeliveries.map((entry) => (
                  <div key={entry.id} className="rounded-lg border border-border bg-black/20 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-foreground">{integrationProviderLabels[entry.provider]}</p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 border-amber-500/30 bg-amber-500/10 px-2 text-[11px] text-amber-700 hover:bg-amber-500/20"
                        onClick={() => onReplayIntegrationDelivery(entry.id)}
                        disabled={!canEditAdminIntegrations || integrationReplayDeliveryId === entry.id}
                      >
                        {integrationReplayDeliveryId === entry.id ? <ZeroKeyMark  className="h-3 w-3 mr-1" /> : null}
                        Replay
                      </Button>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {formatDateTime(entry.createdAt)} | HTTP {entry.httpStatus || 'n/a'} | attempt {entry.attempt}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <p className="text-sm font-semibold text-foreground">Export Integrity</p>
            <div className="mt-3 space-y-2 text-xs text-muted-foreground">
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                Last successful export: <span className="font-semibold text-foreground">{formatDateTime(integrationDraft.lastSuccessfulExportAt)}</span>
              </p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                Failed deliveries backlog: <span className="font-semibold text-foreground">{integrationDraft.failedDeliveries}</span>
              </p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                Service account key: <span className="font-semibold text-foreground">{integrationDraft.serviceAccountKeyStatus}</span>
              </p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                Queue depth: <span className="font-semibold text-foreground">{integrationDraft.deliveryQueue.length}</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

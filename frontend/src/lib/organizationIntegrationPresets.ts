import type {
  OrganizationIntegrationAuthType,
  OrganizationIntegrationProviderKey,
  OrganizationIntegrationSigningMode,
  OrganizationIntegrationTransport,
} from '@/lib/organizationApi';

export type OrganizationIntegrationPresetDefinition = {
  id: string;
  label: string;
  endpointTemplate: string;
  transport: OrganizationIntegrationTransport;
  authType: OrganizationIntegrationAuthType;
  timeoutMs: number;
  batchSize: number;
  payloadLimitKb: number;
  signingMode?: OrganizationIntegrationSigningMode;
  signatureVersion?: number;
  guidance: string;
};

const INTEGRATION_PRESET_MAP: Record<OrganizationIntegrationProviderKey, OrganizationIntegrationPresetDefinition[]> = {
  splunk: [
    {
      id: 'splunk_hec_cloud',
      label: 'Splunk HEC (Cloud)',
      endpointTemplate: 'https://http-inputs.<tenant>.splunkcloud.com/services/collector',
      transport: 'https_json',
      authType: 'splunk_hec',
      timeoutMs: 5000,
      batchSize: 100,
      payloadLimitKb: 512,
      guidance: 'Use HEC token auth and rotate token quarterly.',
    },
    {
      id: 'splunk_hec_enterprise',
      label: 'Splunk HEC (Enterprise)',
      endpointTemplate: 'https://<splunk-host>:8088/services/collector',
      transport: 'https_json',
      authType: 'splunk_hec',
      timeoutMs: 5000,
      batchSize: 100,
      payloadLimitKb: 512,
      guidance: 'Pin TLS certs on private Splunk endpoints.',
    },
  ],
  microsoftSentinel: [
    {
      id: 'sentinel_log_analytics_dcr',
      label: 'Log Analytics DCR',
      endpointTemplate: 'https://<workspace-id>.<region>.ingest.monitor.azure.com/dataCollectionRules/<dcr-id>/streams/<stream>?api-version=2023-01-01',
      transport: 'siem_ingest',
      authType: 'bearer',
      timeoutMs: 7000,
      batchSize: 250,
      payloadLimitKb: 1024,
      guidance: 'Recommended for modern Sentinel ingestion and schema controls.',
    },
    {
      id: 'sentinel_http_data_collector',
      label: 'HTTP Data Collector',
      endpointTemplate: 'https://<workspace-id>.ods.opinsights.azure.com/api/logs?api-version=2016-04-01',
      transport: 'https_json',
      authType: 'api_key',
      timeoutMs: 7000,
      batchSize: 200,
      payloadLimitKb: 1024,
      guidance: 'Fallback adapter when DCR is not available in tenant.',
    },
  ],
  elastic: [
    {
      id: 'elastic_bulk',
      label: 'Elastic Bulk API',
      endpointTemplate: 'https://<elastic-host>:9200/_bulk',
      transport: 'https_ndjson',
      authType: 'api_key',
      timeoutMs: 5000,
      batchSize: 200,
      payloadLimitKb: 1024,
      guidance: 'Use ILM-managed index alias for high-volume audit feeds.',
    },
    {
      id: 'elastic_ingest_pipeline',
      label: 'Elastic Ingest Pipeline',
      endpointTemplate: 'https://<elastic-host>:9200/<index>/_doc?pipeline=<pipeline-id>',
      transport: 'https_json',
      authType: 'api_key',
      timeoutMs: 5000,
      batchSize: 100,
      payloadLimitKb: 512,
      guidance: 'Best when enrichment pipelines are mandatory.',
    },
  ],
  datadog: [
    {
      id: 'datadog_events',
      label: 'Datadog Events API',
      endpointTemplate: 'https://api.datadoghq.com/api/v1/events',
      transport: 'https_json',
      authType: 'api_key',
      timeoutMs: 5000,
      batchSize: 100,
      payloadLimitKb: 512,
      guidance: 'Good for low-volume governance + compliance events.',
    },
    {
      id: 'datadog_logs',
      label: 'Datadog Logs Intake',
      endpointTemplate: 'https://http-intake.logs.datadoghq.com/api/v2/logs',
      transport: 'https_json',
      authType: 'api_key',
      timeoutMs: 5000,
      batchSize: 200,
      payloadLimitKb: 1024,
      guidance: 'Recommended for sustained high-volume export streams.',
    },
  ],
  customWebhook: [
    {
      id: 'custom_webhook_json',
      label: 'Custom Webhook (JSON)',
      endpointTemplate: 'https://hooks.example.com/zerokey',
      transport: 'custom',
      authType: 'custom',
      timeoutMs: 5000,
      batchSize: 50,
      payloadLimitKb: 256,
      guidance: 'Use mTLS or signed webhook verification on receiver.',
    },
  ],
  auditExportApi: [
    {
      id: 'audit_export_api_v1',
      label: 'Audit Export API v1',
      endpointTemplate: 'https://api.example.com/zerokey/audit/events',
      transport: 'https_json',
      authType: 'bearer',
      timeoutMs: 5000,
      batchSize: 200,
      payloadLimitKb: 1024,
      guidance: 'For controlled internal compliance pipelines.',
    },
  ],
};

export function getIntegrationPresetMap() {
  return INTEGRATION_PRESET_MAP;
}

export function resolveIntegrationPreset(
  providerKey: OrganizationIntegrationProviderKey,
  presetId: string,
) {
  const presets = INTEGRATION_PRESET_MAP[providerKey] || [];
  if (presets.length === 0) return null;
  const safePresetId = String(presetId || '').trim();
  const matched = presets.find((preset) => preset.id === safePresetId);
  return matched || presets[0];
}

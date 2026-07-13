import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type {
  OrganizationReportSchedule,
  OrganizationReportTemplate,
  OrganizationReportTypeExtended,
  OrganizationRole,
} from '@/lib/organizationApi';

interface OrganizationsReportsPanelProps {
  activeFocus: string;
  onNavigateToTab: (tab: 'reports' | 'security-center' | 'audit-logs' | 'policies', focus?: string) => void;
  onCopyCurrentViewLink: () => void;
  reportType: OrganizationReportTypeExtended;
  reportTypeOptions: Array<{ value: OrganizationReportTypeExtended; label: string }>;
  onReportTypeChange: (value: OrganizationReportTypeExtended) => void;
  reportRangeDays: '7' | '30' | '90';
  onReportRangeDaysChange: (value: '7' | '30' | '90') => void;
  reportRoleFilter: 'all' | OrganizationRole;
  roleOptions: OrganizationRole[];
  roleLabels: Record<OrganizationRole, string>;
  onReportRoleFilterChange: (value: 'all' | OrganizationRole) => void;
  reportActionFilter: string;
  onReportActionFilterChange: (value: string) => void;
  reportTargetTypeFilter: string;
  onReportTargetTypeFilterChange: (value: string) => void;
  selectedReportTemplateId: string;
  onSelectedReportTemplateIdChange: (value: string) => void;
  reportTemplates: OrganizationReportTemplate[];
  reportSchedules: OrganizationReportSchedule[];
  selectedReportTemplate: OrganizationReportTemplate | null;
  runningReportScheduleId: string;
  selectedOrganizationId: string;
  isGeneratingServerReport: boolean;
  isReportTemplateBusy: boolean;
  isReportScheduleBusy: boolean;
  isReportTemplatesLoading: boolean;
  isReportSchedulesLoading: boolean;
  canManageReportTemplates: boolean;
  canCreateReportSchedules: boolean;
  canRunReportSchedules: boolean;
  reportRows: Array<Record<string, string | number | boolean>>;
  reportColumns: string[];
  reportRangeLimitDays: number;
  hasServerGeneratedReport: boolean;
  formatDateTime: (value: string | null) => string;
  onRefreshData: () => void;
  onGenerateReport: () => void;
  onSaveTemplate: () => void;
  onCreateWeeklySchedule: () => void;
  onExportCsv: () => void;
  onApplySelectedTemplate: () => void;
  onRunScheduleNow: (scheduleId: string) => void;
}

export function OrganizationsReportsPanel({
  activeFocus,
  onNavigateToTab,
  onCopyCurrentViewLink,
  reportType,
  reportTypeOptions,
  onReportTypeChange,
  reportRangeDays,
  onReportRangeDaysChange,
  reportRoleFilter,
  roleOptions,
  roleLabels,
  onReportRoleFilterChange,
  reportActionFilter,
  onReportActionFilterChange,
  reportTargetTypeFilter,
  onReportTargetTypeFilterChange,
  selectedReportTemplateId,
  onSelectedReportTemplateIdChange,
  reportTemplates,
  reportSchedules,
  selectedReportTemplate,
  runningReportScheduleId,
  selectedOrganizationId,
  isGeneratingServerReport,
  isReportTemplateBusy,
  isReportScheduleBusy,
  isReportTemplatesLoading,
  isReportSchedulesLoading,
  canManageReportTemplates,
  canCreateReportSchedules,
  canRunReportSchedules,
  reportRows,
  reportColumns,
  reportRangeLimitDays,
  hasServerGeneratedReport,
  formatDateTime,
  onRefreshData,
  onGenerateReport,
  onSaveTemplate,
  onCreateWeeklySchedule,
  onExportCsv,
  onApplySelectedTemplate,
  onRunScheduleNow,
}: OrganizationsReportsPanelProps) {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-white/10 bg-slate-950/35 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs uppercase tracking-[0.12em] text-slate-300">Filter Shortcuts (This Page)</p>
          <Button
            type="button"
            variant="outline"
            className="h-8 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
            onClick={onCopyCurrentViewLink}
          >
            Copy view link
          </Button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigateToTab('reports', 'admin_activity')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'admin_activity'
                ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
            }`}
          >
            Admin Activity
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('reports', 'member_access')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'member_access'
                ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
            }`}
          >
            Member Access
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('reports', 'mfa_compliance')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'mfa_compliance'
                ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
            }`}
          >
            MFA Compliance
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('reports', 'audit_events')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'audit_events'
                ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
            }`}
          >
            Audit Events
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Open Panels</p>
          <button
            type="button"
            onClick={() => onNavigateToTab('security-center')}
            className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
          >
            Open Security Center
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('audit-logs', 'recent')}
            className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
          >
            Open Audit Logs
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('policies')}
            className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
          >
            Open Policies
          </button>
        </div>
      </div>
      {activeFocus ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-100">
          Filter: {activeFocus}
          <button type="button" className="underline underline-offset-2" onClick={() => onNavigateToTab('reports')}>
            Clear
          </button>
        </div>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <select
          value={reportType}
          onChange={(event) => onReportTypeChange(event.target.value as OrganizationReportTypeExtended)}
          className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
        >
          {reportTypeOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        <select
          value={reportRangeDays}
          onChange={(event) => onReportRangeDaysChange(event.target.value as '7' | '30' | '90')}
          className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
        >
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
        </select>
        <select
          value={reportRoleFilter}
          onChange={(event) => onReportRoleFilterChange(event.target.value as 'all' | OrganizationRole)}
          className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
        >
          <option value="all">All roles</option>
          {roleOptions.map((role) => (
            <option key={role} value={role}>{roleLabels[role]}</option>
          ))}
        </select>
        <Input
          value={reportActionFilter}
          onChange={(event) => onReportActionFilterChange(event.target.value)}
          placeholder="Filter action/member/vault..."
          className="bg-slate-950/70 border-white/10"
        />
        <Input
          value={reportTargetTypeFilter}
          onChange={(event) => onReportTargetTypeFilterChange(event.target.value)}
          placeholder="Target type filter (vault/member/policy...)"
          className="bg-slate-950/70 border-white/10"
        />
        <select
          value={selectedReportTemplateId}
          onChange={(event) => onSelectedReportTemplateIdChange(event.target.value)}
          className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
        >
          <option value="">Select template</option>
          {reportTemplates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.name}
            </option>
          ))}
        </select>
        <div className="flex gap-2 md:col-span-2 xl:col-span-2">
          <Button
            type="button"
            variant="outline"
            className="flex-1 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
            onClick={onRefreshData}
          >
            Refresh
          </Button>
          <Button
            type="button"
            className="flex-1 bg-cyan-500 text-black hover:bg-cyan-400"
            onClick={onGenerateReport}
            disabled={isGeneratingServerReport || !selectedOrganizationId}
          >
            {isGeneratingServerReport ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : null}
            Generate
          </Button>
          <Button
            type="button"
            variant="outline"
            className="flex-1 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
            onClick={onSaveTemplate}
            disabled={isReportTemplateBusy || !selectedOrganizationId || !canManageReportTemplates}
          >
            {isReportTemplateBusy ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : null}
            Save Template
          </Button>
          <Button
            type="button"
            variant="outline"
            className="flex-1 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
            onClick={onCreateWeeklySchedule}
            disabled={isReportScheduleBusy || !selectedOrganizationId || !canCreateReportSchedules}
          >
            {isReportScheduleBusy ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : null}
            Weekly Schedule
          </Button>
          <Button type="button" className="flex-1 bg-cyan-500 text-black hover:bg-cyan-400" onClick={onExportCsv}>
            Export CSV
          </Button>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-slate-950/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Saved Templates</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={onApplySelectedTemplate}
              disabled={!selectedReportTemplate}
            >
              Apply Template
            </Button>
          </div>
          {isReportTemplatesLoading ? (
            <p className="mt-2 text-xs text-slate-400">Loading templates...</p>
          ) : reportTemplates.length === 0 ? (
            <p className="mt-2 text-xs text-slate-400">No saved templates yet.</p>
          ) : (
            <div className="mt-2 space-y-2">
              {reportTemplates.slice(0, 4).map((template) => (
                <div key={template.id} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  <p className="text-xs font-semibold text-white">{template.name}</p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {template.type.replace(/_/g, ' ')} | {template.rangeDays}d | role:{template.roleFilter}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-950/40 p-3">
          <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Schedules</p>
          {isReportSchedulesLoading ? (
            <p className="mt-2 text-xs text-slate-400">Loading schedules...</p>
          ) : reportSchedules.length === 0 ? (
            <p className="mt-2 text-xs text-slate-400">No report schedules yet.</p>
          ) : (
            <div className="mt-2 space-y-2">
              {reportSchedules.slice(0, 4).map((schedule) => (
                <div key={schedule.id} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-white">{schedule.name}</p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {schedule.frequency} | {schedule.timeOfDayUtc} UTC | last: {formatDateTime(schedule.lastRunAt || null)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                      onClick={() => onRunScheduleNow(schedule.id)}
                      disabled={runningReportScheduleId === schedule.id || !selectedOrganizationId || !canRunReportSchedules}
                    >
                      {runningReportScheduleId === schedule.id ? <RefreshCw className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                      Run now
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-3 text-xs text-cyan-100">
          Rows: <span className="font-semibold text-white">{reportRows.length}</span>
        </div>
        <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-3 py-3 text-xs text-indigo-100">
          Columns: <span className="font-semibold text-white">{reportColumns.length}</span>
        </div>
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-3 text-xs text-emerald-100">
          Range: <span className="font-semibold text-white">Last {reportRangeLimitDays} day(s)</span>
        </div>
        <div className="rounded-lg border border-violet-500/25 bg-violet-500/10 px-3 py-3 text-xs text-violet-100">
          Source: <span className="font-semibold text-white">{hasServerGeneratedReport ? 'server snapshot' : 'local fallback'}</span>
        </div>
      </div>

      <div className="rounded-xl border border-white/10 bg-slate-950/40 p-3">
        {reportRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 bg-black/20 p-4">
            <p className="text-sm font-semibold text-white">No report rows for selected filters.</p>
            <p className="mt-1 text-xs text-slate-400">Try broader date range, clear action filter, or switch report type.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => onReportRangeDaysChange('30')}>
                Use Last 30 Days
              </Button>
              <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => onReportActionFilterChange('')}>
                Clear Action Filter
              </Button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left">
              <thead>
                <tr>
                  {reportColumns.map((column) => (
                    <th key={column} className="border-b border-white/10 px-3 py-2 text-[11px] uppercase tracking-[0.14em] text-slate-400">
                      {column.replace(/_/g, ' ')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {reportRows.slice(0, 20).map((row, index) => (
                  <tr key={`report-row-${index}`} className="border-b border-white/5">
                    {reportColumns.map((column) => (
                      <td key={`${index}:${column}`} className="px-3 py-2 text-xs text-slate-200">
                        {String(row[column] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {reportRows.length > 20 ? (
              <p className="mt-3 text-xs text-slate-500">Showing first 20 rows. Export CSV for full dataset.</p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

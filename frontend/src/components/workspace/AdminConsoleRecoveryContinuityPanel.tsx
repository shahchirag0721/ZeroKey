import type { Dispatch, SetStateAction } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FileBarChart2,
  RefreshCw,
  ShieldCheck,
  Users,
  Workflow,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type {
  OrganizationContinuityPackageStatus,
  OrganizationContinuityPackageSummary,
} from '@/lib/organizationApi';

type ContinuityInsights = {
  total: number;
  active: number;
  archived: number;
  pending: number;
  highRisk: number;
};

interface AdminConsoleRecoveryContinuityPanelProps {
  continuityReadinessLabel: string;
  breakGlassAccounts: string[];
  continuityInsights: ContinuityInsights;
  continuityPolicyTypeDraft: string;
  setContinuityPolicyTypeDraft: (value: string) => void;
  continuityCreateStatusDraft: OrganizationContinuityPackageStatus;
  setContinuityCreateStatusDraft: Dispatch<SetStateAction<OrganizationContinuityPackageStatus>>;
  continuityPolicyTypeOptions: readonly string[];
  continuityStatusOptions: readonly OrganizationContinuityPackageStatus[];
  canEditAdminContinuity: boolean;
  isContinuityPackageCreating: boolean;
  onCreateContinuityPackage: () => void;
  continuityPackages: OrganizationContinuityPackageSummary[];
  formatDateTime: (value: string) => string;
  continuityStatusDraftByPackageId: Record<string, OrganizationContinuityPackageStatus>;
  setContinuityStatusDraftByPackageId: Dispatch<SetStateAction<Record<string, OrganizationContinuityPackageStatus>>>;
  continuityStatusUpdatingPackageId: string;
  onUpdateContinuityPackageStatus: (packageId: string) => void;
}

export function AdminConsoleRecoveryContinuityPanel({
  continuityReadinessLabel,
  breakGlassAccounts,
  continuityInsights,
  continuityPolicyTypeDraft,
  setContinuityPolicyTypeDraft,
  continuityCreateStatusDraft,
  setContinuityCreateStatusDraft,
  continuityPolicyTypeOptions,
  continuityStatusOptions,
  canEditAdminContinuity,
  isContinuityPackageCreating,
  onCreateContinuityPackage,
  continuityPackages,
  formatDateTime,
  continuityStatusDraftByPackageId,
  setContinuityStatusDraftByPackageId,
  continuityStatusUpdatingPackageId,
  onUpdateContinuityPackageStatus,
}: AdminConsoleRecoveryContinuityPanelProps) {
  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-500/10 via-cyan-500/10 to-slate-950/60 p-5 shadow-glass">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-100">
              <Workflow className="h-3.5 w-3.5" />
              Recovery & Continuity
            </div>
            <p className="mt-3 text-2xl font-bold text-white">Resilience Posture Console</p>
            <p className="mt-1 text-sm text-slate-200">
              Break-glass coverage, continuity package lifecycle, and recovery-readiness governance view.
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-white/15 bg-black/25 px-3 py-2 text-xs text-slate-200">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-200" />
                Readiness:
              </span>{' '}
              <span className="font-semibold text-white">{continuityReadinessLabel}</span>
            </div>
            <div className="rounded-lg border border-white/15 bg-black/25 px-3 py-2 text-xs text-slate-200">
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5 text-cyan-200" />
                Break-glass Accounts:
              </span>{' '}
              <span className="font-semibold text-white">{breakGlassAccounts.length}</span>
            </div>
            <div className="rounded-lg border border-white/15 bg-black/25 px-3 py-2 text-xs text-slate-200">
              <span className="inline-flex items-center gap-1">
                <Activity className="h-3.5 w-3.5 text-cyan-200" />
                Active Packages:
              </span>{' '}
              <span className="font-semibold text-white">{continuityInsights.active}</span>
            </div>
            <div className="rounded-lg border border-white/15 bg-black/25 px-3 py-2 text-xs text-slate-200">
              <span className="inline-flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-200" />
                Risk Packages:
              </span>{' '}
              <span className="font-semibold text-white">{continuityInsights.highRisk}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-100">Total Packages</p>
            <Workflow className="h-4 w-4 text-cyan-100" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white">{continuityInsights.total}</p>
          <p className="text-xs text-cyan-100/90">Continuity policy entries</p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-100">Active</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-100" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white">{continuityInsights.active}</p>
          <p className="text-xs text-emerald-100/90">Ready for execution</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-amber-100">Pending / Draft</p>
            <AlertTriangle className="h-4 w-4 text-amber-100" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white">{continuityInsights.pending}</p>
          <p className="text-xs text-amber-100/90">Not yet fully activated</p>
        </div>
        <div className="rounded-xl border border-slate-500/25 bg-slate-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-200">Archived</p>
            <FileBarChart2 className="h-4 w-4 text-slate-200" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white">{continuityInsights.archived}</p>
          <p className="text-xs text-slate-200/90">Historical continuity references</p>
        </div>
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-violet-100">Break-glass</p>
            <Users className="h-4 w-4 text-violet-100" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white">{breakGlassAccounts.length}</p>
          <p className="text-xs text-violet-100/90">Emergency owner fallback</p>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="rounded-2xl border border-white/10 bg-background/40 p-4 shadow-glass">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-white">Continuity Package Registry</p>
            <Workflow className="h-4 w-4 text-slate-300" />
          </div>
          <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Create Package</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <select
                value={continuityPolicyTypeDraft}
                onChange={(event) => setContinuityPolicyTypeDraft(event.target.value)}
                disabled={!canEditAdminContinuity || isContinuityPackageCreating}
                className="h-8 rounded-md border border-white/10 bg-slate-950/60 px-2 text-[11px] text-slate-200"
              >
                {continuityPolicyTypeOptions.map((entry) => (
                  <option key={entry} value={entry}>{entry}</option>
                ))}
              </select>
              <select
                value={continuityCreateStatusDraft}
                onChange={(event) => setContinuityCreateStatusDraft(event.target.value as OrganizationContinuityPackageStatus)}
                disabled={!canEditAdminContinuity || isContinuityPackageCreating}
                className="h-8 rounded-md border border-white/10 bg-slate-950/60 px-2 text-[11px] text-slate-200"
              >
                {continuityStatusOptions.map((entry) => (
                  <option key={entry} value={entry}>{entry}</option>
                ))}
              </select>
              <Button
                type="button"
                size="sm"
                className="h-8 bg-cyan-500 px-3 text-[11px] text-black hover:bg-cyan-400"
                onClick={onCreateContinuityPackage}
                disabled={!canEditAdminContinuity || isContinuityPackageCreating}
              >
                {isContinuityPackageCreating ? <RefreshCw className="mr-1 h-3 w-3 animate-spin" /> : null}
                Create
              </Button>
            </div>
            {!canEditAdminContinuity ? (
              <p className="mt-2 text-[11px] text-slate-400">
                Read-only mode: continuity mutations require owner/admin or continuity-admin delegated scope.
              </p>
            ) : null}
          </div>
          {continuityPackages.length === 0 ? (
            <div className="mt-4 rounded-xl border border-white/10 bg-black/20 px-4 py-6 text-sm text-slate-400">
              No continuity packages configured.
            </div>
          ) : (
            <div className="mt-4 grid gap-2">
              {continuityPackages.map((pkg) => (
                <div key={pkg.id} className="rounded-xl border border-white/10 bg-black/20 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-white">{pkg.policyType || 'continuity'}</p>
                    <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs ${
                      String(pkg.status || '').toLowerCase() === 'active'
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
                        : String(pkg.status || '').toLowerCase() === 'archived'
                          ? 'border-slate-500/35 bg-slate-500/10 text-slate-300'
                          : String(pkg.status || '').toLowerCase() === 'failed' || String(pkg.status || '').toLowerCase() === 'degraded'
                            ? 'border-amber-500/35 bg-amber-500/10 text-amber-100'
                            : 'border-cyan-500/35 bg-cyan-500/10 text-cyan-100'
                    }`}>
                      {pkg.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">Updated: {formatDateTime(pkg.updatedAt)}</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <select
                      value={continuityStatusDraftByPackageId[pkg.id] || pkg.status}
                      onChange={(event) => setContinuityStatusDraftByPackageId((prev) => ({
                        ...prev,
                        [pkg.id]: event.target.value as OrganizationContinuityPackageStatus,
                      }))}
                      disabled={!canEditAdminContinuity || continuityStatusUpdatingPackageId === pkg.id}
                      className="h-8 rounded-md border border-white/10 bg-slate-950/60 px-2 text-[11px] text-slate-200"
                    >
                      {continuityStatusOptions.map((entry) => (
                        <option key={`${pkg.id}-${entry}`} value={entry}>{entry}</option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 border-white/10 bg-slate-900/60 px-3 text-[11px] text-slate-200 hover:bg-slate-900"
                      onClick={() => onUpdateContinuityPackageStatus(pkg.id)}
                      disabled={!canEditAdminContinuity || continuityStatusUpdatingPackageId === pkg.id}
                    >
                      {continuityStatusUpdatingPackageId === pkg.id ? <RefreshCw className="mr-1 h-3 w-3 animate-spin" /> : null}
                      Update
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div className="rounded-xl border border-white/10 bg-background/40 p-4 shadow-glass">
            <p className="text-sm font-semibold text-white">Recovery Checklist</p>
            <div className="mt-3 space-y-2 text-xs text-slate-300">
              <p className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">1. Minimum one active continuity package maintain karo.</p>
              <p className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">2. Break-glass account ownership periodic review karo.</p>
              <p className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">3. Draft/pending packages ko activation path pe lao.</p>
              <p className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">4. Failed/degraded packages ka incident review mandatory rakho.</p>
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-background/40 p-4 shadow-glass">
            <p className="text-sm font-semibold text-white">Break-glass Accounts</p>
            <div className="mt-3 space-y-2 text-xs text-slate-300">
              {breakGlassAccounts.length === 0 ? (
                <p className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-slate-400">
                  No break-glass accounts configured.
                </p>
              ) : (
                breakGlassAccounts.map((account) => (
                  <p key={account} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                    {account}
                  </p>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

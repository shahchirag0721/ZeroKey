import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import type { Dispatch, SetStateAction } from 'react';
import { Activity, AlertTriangle, CheckCircle2, FileBarChart2, ShieldCheck, Users, Workflow } from 'lucide-react';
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
      <div className="rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-500/10 via-cyan-500/10 to-card p-5 shadow-glass">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-700">
              <Workflow className="h-3.5 w-3.5" />
              Recovery & Continuity
            </div>
            <p className="mt-3 text-2xl font-bold text-foreground">Resilience Posture Console</p>
            <p className="mt-1 text-sm text-foreground">
              Break-glass coverage, continuity package lifecycle, and recovery-readiness governance view.
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                Readiness:
              </span>{' '}
              <span className="font-semibold text-foreground">{continuityReadinessLabel}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5 text-cyan-700" />
                Break-glass Accounts:
              </span>{' '}
              <span className="font-semibold text-foreground">{breakGlassAccounts.length}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <Activity className="h-3.5 w-3.5 text-cyan-700" />
                Active Packages:
              </span>{' '}
              <span className="font-semibold text-foreground">{continuityInsights.active}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
                Risk Packages:
              </span>{' '}
              <span className="font-semibold text-foreground">{continuityInsights.highRisk}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-700">Total Packages</p>
            <Workflow className="h-4 w-4 text-cyan-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{continuityInsights.total}</p>
          <p className="text-xs text-cyan-700">Continuity policy entries</p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-700">Active</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{continuityInsights.active}</p>
          <p className="text-xs text-emerald-700">Ready for execution</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-amber-700">Pending / Draft</p>
            <AlertTriangle className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{continuityInsights.pending}</p>
          <p className="text-xs text-amber-700">Not yet fully activated</p>
        </div>
        <div className="rounded-xl border border-slate-500/25 bg-slate-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-foreground">Archived</p>
            <FileBarChart2 className="h-4 w-4 text-foreground" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{continuityInsights.archived}</p>
          <p className="text-xs text-foreground">Historical continuity references</p>
        </div>
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-violet-700">Break-glass</p>
            <Users className="h-4 w-4 text-violet-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{breakGlassAccounts.length}</p>
          <p className="text-xs text-violet-700">Emergency owner fallback</p>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="rounded-2xl border border-border bg-background/40 p-4 shadow-glass">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">Continuity Package Registry</p>
            <Workflow className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="mt-3 rounded-xl border border-border bg-black/20 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Create Package</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <select
                value={continuityPolicyTypeDraft}
                onChange={(event) => setContinuityPolicyTypeDraft(event.target.value)}
                disabled={!canEditAdminContinuity || isContinuityPackageCreating}
                className="h-8 rounded-md border border-border bg-card px-2 text-[11px] text-foreground"
              >
                {continuityPolicyTypeOptions.map((entry) => (
                  <option key={entry} value={entry}>{entry}</option>
                ))}
              </select>
              <select
                value={continuityCreateStatusDraft}
                onChange={(event) => setContinuityCreateStatusDraft(event.target.value as OrganizationContinuityPackageStatus)}
                disabled={!canEditAdminContinuity || isContinuityPackageCreating}
                className="h-8 rounded-md border border-border bg-card px-2 text-[11px] text-foreground"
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
                {isContinuityPackageCreating ? <ZeroKeyMark  className="mr-1 h-3 w-3" /> : null}
                Create
              </Button>
            </div>
            {!canEditAdminContinuity ? (
              <p className="mt-2 text-[11px] text-muted-foreground">
                Read-only mode: continuity mutations require owner/admin or continuity-admin delegated scope.
              </p>
            ) : null}
          </div>
          {continuityPackages.length === 0 ? (
            <div className="mt-4 rounded-xl border border-border bg-black/20 px-4 py-6 text-sm text-muted-foreground">
              No continuity packages configured.
            </div>
          ) : (
            <div className="mt-4 grid gap-2">
              {continuityPackages.map((pkg) => (
                <div key={pkg.id} className="rounded-xl border border-border bg-black/20 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground">{pkg.policyType || 'continuity'}</p>
                    <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs ${
                      String(pkg.status || '').toLowerCase() === 'active'
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700'
                        : String(pkg.status || '').toLowerCase() === 'archived'
                          ? 'border-slate-500/35 bg-slate-500/10 text-muted-foreground'
                          : String(pkg.status || '').toLowerCase() === 'failed' || String(pkg.status || '').toLowerCase() === 'degraded'
                            ? 'border-amber-500/35 bg-amber-500/10 text-amber-700'
                            : 'border-cyan-500/35 bg-cyan-500/10 text-cyan-700'
                    }`}>
                      {pkg.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">Updated: {formatDateTime(pkg.updatedAt)}</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <select
                      value={continuityStatusDraftByPackageId[pkg.id] || pkg.status}
                      onChange={(event) => setContinuityStatusDraftByPackageId((prev) => ({
                        ...prev,
                        [pkg.id]: event.target.value as OrganizationContinuityPackageStatus,
                      }))}
                      disabled={!canEditAdminContinuity || continuityStatusUpdatingPackageId === pkg.id}
                      className="h-8 rounded-md border border-border bg-card px-2 text-[11px] text-foreground"
                    >
                      {continuityStatusOptions.map((entry) => (
                        <option key={`${pkg.id}-${entry}`} value={entry}>{entry}</option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 border-border bg-card px-3 text-[11px] text-foreground hover:bg-card"
                      onClick={() => onUpdateContinuityPackageStatus(pkg.id)}
                      disabled={!canEditAdminContinuity || continuityStatusUpdatingPackageId === pkg.id}
                    >
                      {continuityStatusUpdatingPackageId === pkg.id ? <ZeroKeyMark  className="mr-1 h-3 w-3" /> : null}
                      Update
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <p className="text-sm font-semibold text-foreground">Recovery Checklist</p>
            <div className="mt-3 space-y-2 text-xs text-muted-foreground">
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">1. Minimum one active continuity package maintain karo.</p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">2. Break-glass account ownership periodic review karo.</p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">3. Draft/pending packages ko activation path pe lao.</p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">4. Failed/degraded packages ka incident review mandatory rakho.</p>
            </div>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <p className="text-sm font-semibold text-foreground">Break-glass Accounts</p>
            <div className="mt-3 space-y-2 text-xs text-muted-foreground">
              {breakGlassAccounts.length === 0 ? (
                <p className="rounded-lg border border-border bg-black/20 px-3 py-2 text-muted-foreground">
                  No break-glass accounts configured.
                </p>
              ) : (
                breakGlassAccounts.map((account) => (
                  <p key={account} className="rounded-lg border border-border bg-black/20 px-3 py-2">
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

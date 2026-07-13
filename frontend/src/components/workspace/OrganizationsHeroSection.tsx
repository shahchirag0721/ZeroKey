import { Building2, ShieldCheck, Users, AlertTriangle } from 'lucide-react';
import { MetricCard } from '@/components/ui/MetricCard';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface OrganizationsHeroSectionProps {
  selectedOrganizationName: string;
  securityScore: number;
  readinessProgress: number;
  memberStats: { total: number; active: number };
  vaultStats: { total: number; active: number };
  pendingApprovals: number;
  unresolvedRisks: number;
  onBootstrapWorkspace?: () => void;
  onQuickInvite?: () => void;
  onCreateVault?: () => void;
  organizationNeedsBootstrap: boolean;
  isBootstrapping: boolean;
}

export function OrganizationsHeroSection({
  selectedOrganizationName,
  securityScore,
  readinessProgress,
  memberStats,
  vaultStats,
  pendingApprovals,
  unresolvedRisks,
  onBootstrapWorkspace,
  onQuickInvite,
  onCreateVault,
  organizationNeedsBootstrap,
  isBootstrapping,
}: OrganizationsHeroSectionProps) {
  const securityTone = securityScore >= 85 ? 'healthy' : securityScore >= 70 ? 'warning' : 'danger';
  const readinessTone = readinessProgress >= 80 ? 'healthy' : readinessProgress >= 50 ? 'warning' : 'danger';

  return (
    <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-slate-950/90 via-slate-900/70 to-slate-950/90 backdrop-blur-xl shadow-2xl shadow-slate-900/50 before:absolute before:inset-0 before:bg-[radial-gradient(ellipse_80%_50%_at_50%_-5%,rgba(125,195,254,0.15),transparent)]">
      {/* Animated background elements */}
      <div className="absolute -top-40 -right-40 w-80 h-80 bg-cyan-500/5 rounded-full blur-3xl animate-pulse" />
      <div className="absolute -bottom-20 -left-20 w-64 h-64 bg-emerald-500/5 rounded-full blur-3xl animate-pulse delay-1000" />
      
      <div className="relative z-10 p-5 lg:p-6">
        {/* Hero Header */}
        <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex flex-col items-start gap-3 lg:flex-row lg:items-center lg:gap-5">
            <div className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/30 bg-gradient-to-r from-cyan-500/20 to-blue-500/20 px-3 py-1.5 backdrop-blur-sm">
              <Building2 className="h-4 w-4 text-cyan-300" />
              <span className="text-xs font-bold uppercase tracking-[0.14em] text-white">Organization Workspace</span>
            </div>
            <div>
              <h1 className="bg-gradient-to-r from-white to-slate-200 bg-clip-text text-2xl font-black tracking-tight text-transparent lg:text-3xl">
                {selectedOrganizationName || 'Select Organization'}
              </h1>
              <p className="mt-1 text-base font-medium text-slate-300">
                Secure shared vault operations + governance center
              </p>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap gap-2 lg:max-w-[220px] lg:justify-end">
            {organizationNeedsBootstrap ? (
              <Button
                onClick={onBootstrapWorkspace}
                disabled={isBootstrapping}
                className="h-10 bg-gradient-to-r from-emerald-500 to-teal-600 px-5 text-sm font-bold transition-all duration-300 hover:shadow-xl hover:shadow-emerald-500/25"
              >
                {isBootstrapping ? (
                  <>
                    <div className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    Bootstrapping...
                  </>
                ) : (
                  'Populate Selected Org'
                )}
              </Button>
            ) : (
              <>
                <Button 
                  variant="outline" 
                  onClick={onQuickInvite}
                  disabled={!onQuickInvite}
                  className="h-10 border-white/20 bg-white/5 px-4 font-semibold backdrop-blur-sm hover:border-white/30 hover:bg-white/10"
                >
                  Quick Invite
                </Button>
                <Button 
                  variant="outline" 
                  onClick={onCreateVault}
                  disabled={!onCreateVault}
                  className="h-10 border-white/20 bg-white/5 px-4 font-semibold backdrop-blur-sm hover:border-white/30 hover:bg-white/10"
                >
                  New Vault
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Dual Progress Bars */}
        <div className="mb-6 grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className={`w-3 h-3 rounded-full ${securityTone === 'healthy' ? 'bg-emerald-400' : securityTone === 'warning' ? 'bg-amber-400' : 'bg-rose-400'}`} />
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">Security Score</span>
            </div>
            <div className="relative">
              <div className="h-3 bg-slate-800/50 rounded-2xl overflow-hidden">
                <div 
                  className={cn(
                    'h-full rounded-2xl transition-all duration-1000 ease-out',
                    securityTone === 'healthy' ? 'bg-gradient-to-r from-emerald-500 to-teal-600 shadow-emerald-500/50' :
                    securityTone === 'warning' ? 'bg-gradient-to-r from-amber-500 to-orange-600 shadow-amber-500/50' :
                    'bg-gradient-to-r from-rose-500 to-red-600 shadow-rose-500/50'
                  )}
                  style={{ width: `${securityScore}%` }}
                />
              </div>
              <div className="absolute inset-0 flex items-center px-3">
                <span className="text-xs font-bold text-white">{securityScore}%</span>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className={`w-3 h-3 rounded-full ${readinessTone === 'healthy' ? 'bg-emerald-400' : readinessTone === 'warning' ? 'bg-amber-400' : 'bg-rose-400'}`} />
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">Setup Readiness</span>
            </div>
            <div className="relative">
              <div className="h-3 bg-slate-800/50 rounded-2xl overflow-hidden">
                <div 
                  className={cn(
                    'h-full rounded-2xl transition-all duration-1000 ease-out',
                    readinessTone === 'healthy' ? 'bg-gradient-to-r from-emerald-500 to-teal-600 shadow-emerald-500/50' :
                    readinessTone === 'warning' ? 'bg-gradient-to-r from-amber-500 to-orange-600 shadow-amber-500/50' :
                    'bg-gradient-to-r from-rose-500 to-red-600 shadow-rose-500/50'
                  )}
                  style={{ width: `${readinessProgress}%` }}
                />
              </div>
              <div className="absolute inset-0 flex items-center px-3">
                <span className="text-xs font-bold text-white">{readinessProgress}%</span>
              </div>
            </div>
          </div>
        </div>

        {/* Primary Metrics Grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            title="Total Members"
            value={`${memberStats.total}`}
            description={`${memberStats.active} active`}
            icon={Users}
            tone="info"
            density="compact"
          />
          <MetricCard
            title="Shared Vaults" 
            value={`${vaultStats.total}`}
            description="Encrypted containers"
            icon={ShieldCheck}
            tone="healthy"
            density="compact"
          />
          <MetricCard
            title="Pending Approvals"
            value={pendingApprovals}
            description="High-risk requests"
            icon={AlertTriangle}
            tone={pendingApprovals > 0 ? 'warning' : 'healthy'}
            trend={pendingApprovals > 3 ? 'up' : 'down'}
            density="compact"
          />
          <MetricCard
            title="Open Risks"
            value={unresolvedRisks}
            description="Security signals"
            icon={AlertTriangle}
            tone={unresolvedRisks > 0 ? 'danger' : 'healthy'}
            trend={unresolvedRisks > 2 ? 'up' : 'stable'}
            density="compact"
          />
        </div>
      </div>
    </div>
  );
}


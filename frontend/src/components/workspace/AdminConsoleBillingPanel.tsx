import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import type { Dispatch, SetStateAction } from 'react';
import { Activity, AlertTriangle, CheckCircle2, CreditCard, FileBarChart2, ShieldCheck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type {
  AdminBillingLifecycleDraft,
  AdminBillingLifecycleQuote,
  AdminBillingPlanId,
  AdminBillingProviderAction,
  AdminBillingState,
} from '@/lib/adminApi';
import type { OrganizationSummary } from '@/lib/organizationApi';

type BillingInsights = {
  totalSeats: number;
  activeSeats: number;
  pendingSeats: number;
  suspendedSeats: number;
  occupiedSeats: number;
  utilizationPercent: number;
  pendingPercent: number;
};

const BILLING_LIFECYCLE_ACTION_OPTIONS: Array<{
  value: AdminBillingLifecycleDraft['actionType'];
  label: string;
}> = [
  { value: 'seat_change', label: 'Seat change' },
  { value: 'plan_change', label: 'Plan change' },
  { value: 'cancel_at_period_end', label: 'Cancel at period end' },
  { value: 'cancel_immediate', label: 'Cancel immediate' },
  { value: 'reactivate', label: 'Reactivate' },
  { value: 'refund_invoice', label: 'Refund invoice' },
  { value: 'tax_quote', label: 'Tax quote' },
];

interface AdminConsoleBillingPanelProps {
  selectedOrganizationRole: OrganizationSummary['role'];
  billingHealthLabel: string;
  billingInsights: BillingInsights;
  billingState: AdminBillingState;
  billingSubscriptionDraft: AdminBillingState['subscription'];
  setBillingSubscriptionDraft: Dispatch<SetStateAction<AdminBillingState['subscription']>>;
  billingPlanOptions: AdminBillingPlanId[];
  formatDateTime: (value: string) => string;
  formatCurrencyCents: (amountCents: number, currencyCode: string) => string;
  onSaveBillingSubscription: () => void;
  isBillingSubscriptionSaving: boolean;
  onCreateBillingInvoice: () => void;
  isBillingInvoiceCreating: boolean;
  onUpdateBillingInvoiceStatus: (invoiceId: string, status: 'paid' | 'void') => void;
  billingInvoiceStatusUpdatingId: string;
  billingReconciliationStatusTone: string;
  billingReconAutoSyncSeatLimit: boolean;
  onBillingReconAutoSyncSeatLimitChange: (value: boolean) => void;
  billingReconAutoMarkOverdue: boolean;
  onBillingReconAutoMarkOverdueChange: (value: boolean) => void;
  onPreviewBillingReconciliation: () => void;
  isBillingReconciliationPreviewRefreshing: boolean;
  onRunBillingReconciliation: () => void;
  isBillingReconciliationRunning: boolean;
  billingLifecycleDraft: AdminBillingLifecycleDraft;
  setBillingLifecycleDraft: Dispatch<SetStateAction<AdminBillingLifecycleDraft>>;
  billingLifecycleQuote: AdminBillingLifecycleQuote | null;
  onPreviewBillingLifecycle: () => void;
  isBillingLifecyclePreviewing: boolean;
  onApplyBillingLifecycle: () => void;
  isBillingLifecycleApplying: boolean;
  billingProviderActions: AdminBillingProviderAction[];
  billingProviderActionUpdatingKey: string;
  onUpdateBillingProviderActionStatus: (action: AdminBillingProviderAction, status: 'completed' | 'failed') => void;
}

export function AdminConsoleBillingPanel({
  selectedOrganizationRole,
  billingHealthLabel,
  billingInsights,
  billingState,
  billingSubscriptionDraft,
  setBillingSubscriptionDraft,
  billingPlanOptions,
  formatDateTime,
  formatCurrencyCents,
  onSaveBillingSubscription,
  isBillingSubscriptionSaving,
  onCreateBillingInvoice,
  isBillingInvoiceCreating,
  onUpdateBillingInvoiceStatus,
  billingInvoiceStatusUpdatingId,
  billingReconciliationStatusTone,
  billingReconAutoSyncSeatLimit,
  onBillingReconAutoSyncSeatLimitChange,
  billingReconAutoMarkOverdue,
  onBillingReconAutoMarkOverdueChange,
  onPreviewBillingReconciliation,
  isBillingReconciliationPreviewRefreshing,
  onRunBillingReconciliation,
  isBillingReconciliationRunning,
  billingLifecycleDraft,
  setBillingLifecycleDraft,
  billingLifecycleQuote,
  onPreviewBillingLifecycle,
  isBillingLifecyclePreviewing,
  onApplyBillingLifecycle,
  isBillingLifecycleApplying,
  billingProviderActions,
  billingProviderActionUpdatingKey,
  onUpdateBillingProviderActionStatus,
}: AdminConsoleBillingPanelProps) {
  const isOwner = selectedOrganizationRole === 'owner';
  const lifecycleAction = billingLifecycleDraft.actionType;
  const lifecycleRequiresPlan = lifecycleAction === 'plan_change';
  const lifecycleRequiresSeats = lifecycleAction === 'seat_change' || lifecycleAction === 'plan_change';
  const lifecycleRequiresTax = lifecycleRequiresSeats || lifecycleAction === 'tax_quote';
  const lifecycleRequiresRefund = lifecycleAction === 'refund_invoice';

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-sky-500/20 bg-gradient-to-br from-sky-500/10 via-indigo-500/10 to-card p-5 shadow-glass">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-400/30 bg-sky-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-700">
              <CreditCard className="h-3.5 w-3.5" />
              Billing
            </div>
            <p className="mt-3 text-2xl font-bold text-foreground">Plan & Seat Economics</p>
            <p className="mt-1 text-sm text-foreground">
              Subscription lifecycle, seat occupancy, and invoice operations ek jagah se control karo.
            </p>
            {!isOwner ? (
              <p className="mt-2 text-xs text-cyan-700">
                Delegated billing scope active. Billing data visible hai, lekin write actions owner-only rahenge.
              </p>
            ) : null}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                Billing Health:
              </span>{' '}
              <span className="font-semibold text-foreground">{billingHealthLabel}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5 text-cyan-700" />
                Seat Utilization:
              </span>{' '}
              <span className="font-semibold text-foreground">{billingInsights.utilizationPercent}%</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <Activity className="h-3.5 w-3.5 text-cyan-700" />
                Occupied Seats:
              </span>{' '}
              <span className="font-semibold text-foreground">{billingInsights.occupiedSeats}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/25 px-3 py-2 text-xs text-foreground">
              <span className="inline-flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
                Pending Ratio:
              </span>{' '}
              <span className="font-semibold text-foreground">{billingInsights.pendingPercent}%</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-indigo-700">Plan</p>
            <CreditCard className="h-4 w-4 text-indigo-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{billingState.subscription.planId.toUpperCase()}</p>
          <p className="text-xs text-indigo-700">
            {billingState.subscription.status} | {billingState.subscription.billingCycle}
          </p>
        </div>
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-700">Total Seats</p>
            <Users className="h-4 w-4 text-cyan-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{billingInsights.totalSeats}</p>
          <p className="text-xs text-cyan-700">Allocated billing envelope</p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-700">Active Seats</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{billingInsights.activeSeats}</p>
          <p className="text-xs text-emerald-700">Billing-active workforce</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-amber-700">Pending Seats</p>
            <AlertTriangle className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{billingInsights.pendingSeats}</p>
          <p className="text-xs text-amber-700">Onboarding in progress</p>
        </div>
        <div className="rounded-xl border border-slate-500/25 bg-slate-500/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] uppercase tracking-[0.12em] text-foreground">Suspended</p>
            <FileBarChart2 className="h-4 w-4 text-foreground" />
          </div>
          <p className="mt-2 text-2xl font-bold text-foreground">{billingInsights.suspendedSeats}</p>
          <p className="text-xs text-foreground">Temporarily inactive seats</p>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <div className="rounded-2xl border border-border bg-background/40 p-4 shadow-glass">
          <p className="text-sm font-semibold text-foreground">Seat Utilization Overview</p>
          <div className="mt-3 space-y-2 text-sm text-foreground">
            <div className="rounded-lg border border-border bg-black/20 px-3 py-2">
              Occupied seats (active + pending): <span className="font-semibold text-foreground">{billingInsights.occupiedSeats}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/20 px-3 py-2">
              Current utilization: <span className="font-semibold text-foreground">{billingInsights.utilizationPercent}%</span>
            </div>
            <div className="rounded-lg border border-border bg-black/20 px-3 py-2">
              Pending onboarding pressure: <span className="font-semibold text-foreground">{billingInsights.pendingPercent}%</span>
            </div>
            <div className="rounded-lg border border-border bg-black/20 px-3 py-2">
              Billing health state: <span className="font-semibold text-foreground">{billingHealthLabel}</span>
            </div>
            <div className="rounded-lg border border-border bg-black/20 px-3 py-2">
              Invoice load: <span className="font-semibold text-foreground">{billingState.invoiceSummary.open} open</span>,{' '}
              <span className="font-semibold text-amber-700">{billingState.invoiceSummary.overdue} overdue</span>
            </div>
            <div className="rounded-lg border border-border bg-black/20 px-3 py-2">
              Unit seat cost: <span className="font-semibold text-foreground">{formatCurrencyCents(billingState.subscription.unitAmountCents, billingState.subscription.currencyCode)}</span>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <p className="text-sm font-semibold text-foreground">Billing Governance Checklist</p>
            <div className="mt-3 space-y-2 text-xs text-muted-foreground">
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">1. Pending invites ko quickly convert karke seat leakage avoid karo.</p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">2. Suspended users ka monthly cleanup run karo.</p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">3. Utilization 85% ke paas ho to proactive seat planning karo.</p>
              <p className="rounded-lg border border-border bg-black/20 px-3 py-2">4. Owner scope se invoice and plan controls periodically validate karo.</p>
            </div>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-4 shadow-glass">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-foreground">Subscription Controls</p>
              {billingState.updatedAt ? (
                <span className="text-[11px] text-muted-foreground">Updated {formatDateTime(billingState.updatedAt)}</span>
              ) : null}
            </div>
            <div className="mt-3 grid gap-2">
              <select
                value={billingSubscriptionDraft.planId}
                onChange={(event) => setBillingSubscriptionDraft((prev) => ({ ...prev, planId: event.target.value as AdminBillingPlanId }))}
                disabled={!isOwner}
                className="h-9 rounded-md border border-border bg-card px-3 text-xs text-foreground"
              >
                {billingPlanOptions.map((planId) => (
                  <option key={planId} value={planId}>{planId.toUpperCase()}</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="number"
                  min={1}
                  max={100000}
                  value={String(billingSubscriptionDraft.seatLimit)}
                  onChange={(event) => setBillingSubscriptionDraft((prev) => ({
                    ...prev,
                    seatLimit: Math.max(1, Number.parseInt(event.target.value || '1', 10) || 1),
                  }))}
                  disabled={!isOwner}
                  className="h-9 bg-card border-border text-xs"
                />
                <select
                  value={billingSubscriptionDraft.billingCycle}
                  onChange={(event) => setBillingSubscriptionDraft((prev) => ({
                    ...prev,
                    billingCycle: event.target.value === 'yearly' ? 'yearly' : 'monthly',
                  }))}
                  disabled={!isOwner}
                  className="h-9 rounded-md border border-border bg-card px-3 text-xs text-foreground"
                >
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </div>
              <Button
                type="button"
                size="sm"
                className="bg-cyan-500 text-black hover:bg-cyan-400"
                onClick={onSaveBillingSubscription}
                disabled={!isOwner || isBillingSubscriptionSaving}
              >
                {isBillingSubscriptionSaving ? <ZeroKeyMark  className="mr-1.5 h-3.5 w-3.5" /> : null}
                Save Subscription
              </Button>
            </div>
            <div className="mt-4 border-t border-border pt-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Invoices</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 border-border bg-card px-2 text-[11px] text-foreground hover:bg-card"
                  onClick={onCreateBillingInvoice}
                  disabled={!isOwner || isBillingInvoiceCreating}
                >
                  {isBillingInvoiceCreating ? <ZeroKeyMark  className="mr-1 h-3 w-3" /> : null}
                  Generate
                </Button>
              </div>
              <div className="mt-2 space-y-2 text-xs text-muted-foreground">
                {billingState.invoices.slice(0, 5).map((invoice) => (
                  <div key={invoice.id} className="rounded-lg border border-border bg-black/20 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium text-foreground">{invoice.number}</p>
                      <span className="rounded-full border border-border px-2 py-0.5 text-[11px] uppercase text-foreground">
                        {invoice.status}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Due {formatDateTime(invoice.dueAt)} | {formatCurrencyCents(invoice.amountDueCents, invoice.currencyCode)}
                    </p>
                    {invoice.status === 'open' ? (
                      <div className="mt-2 flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 border-emerald-500/30 bg-emerald-500/10 px-2 text-[11px] text-emerald-700 hover:bg-emerald-500/20"
                          onClick={() => onUpdateBillingInvoiceStatus(invoice.id, 'paid')}
                          disabled={billingInvoiceStatusUpdatingId === invoice.id || !isOwner}
                        >
                          {billingInvoiceStatusUpdatingId === invoice.id ? <ZeroKeyMark  className="mr-1 h-3 w-3" /> : null}
                          Mark Paid
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 border-rose-500/30 bg-rose-500/10 px-2 text-[11px] text-rose-700 hover:bg-rose-500/20"
                          onClick={() => onUpdateBillingInvoiceStatus(invoice.id, 'void')}
                          disabled={billingInvoiceStatusUpdatingId === invoice.id || !isOwner}
                        >
                          Void
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
                {billingState.invoices.length === 0 ? (
                  <p className="rounded-lg border border-border bg-black/20 px-3 py-2 text-muted-foreground">
                    No invoices yet. Generate first billing invoice from owner scope.
                  </p>
                ) : null}
              </div>
            </div>
            <div className="mt-4 border-t border-border pt-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Lifecycle Quote / Apply</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Preview proration, tax/GST, cancel/reactivate, and refund provider-action records before applying.
                  </p>
                </div>
                {billingLifecycleQuote ? (
                  <span className="rounded-full border border-cyan-400/25 bg-cyan-500/10 px-2 py-0.5 text-[11px] uppercase text-cyan-700">
                    {billingLifecycleQuote.actionType.replace(/_/g, ' ')}
                  </span>
                ) : null}
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <select
                  value={billingLifecycleDraft.actionType}
                  onChange={(event) => setBillingLifecycleDraft((prev) => ({
                    ...prev,
                    actionType: event.target.value as AdminBillingLifecycleDraft['actionType'],
                  }))}
                  disabled={!isOwner || isBillingLifecycleApplying}
                  className="h-9 rounded-md border border-border bg-card px-3 text-xs text-foreground"
                >
                  {BILLING_LIFECYCLE_ACTION_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <Input
                  value={billingLifecycleDraft.reason}
                  onChange={(event) => setBillingLifecycleDraft((prev) => ({ ...prev, reason: event.target.value }))}
                  disabled={!isOwner || isBillingLifecycleApplying}
                  placeholder="Reason for audit trail"
                  className="h-9 bg-card border-border text-xs"
                />
              </div>
              {lifecycleRequiresPlan || lifecycleRequiresSeats ? (
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  {lifecycleRequiresPlan ? (
                    <select
                      value={billingLifecycleDraft.planId}
                      onChange={(event) => setBillingLifecycleDraft((prev) => ({
                        ...prev,
                        planId: event.target.value as AdminBillingPlanId,
                      }))}
                      disabled={!isOwner || isBillingLifecycleApplying}
                      className="h-9 rounded-md border border-border bg-card px-3 text-xs text-foreground"
                    >
                      {billingPlanOptions.map((planId) => (
                        <option key={planId} value={planId}>{planId.toUpperCase()}</option>
                      ))}
                    </select>
                  ) : null}
                  <Input
                    type="number"
                    min={1}
                    max={100000}
                    value={String(billingLifecycleDraft.seatLimit)}
                    onChange={(event) => setBillingLifecycleDraft((prev) => ({
                      ...prev,
                      seatLimit: Math.max(1, Number.parseInt(event.target.value || '1', 10) || 1),
                    }))}
                    disabled={!isOwner || isBillingLifecycleApplying}
                    placeholder="Seat limit"
                    className="h-9 bg-card border-border text-xs"
                  />
                  <Input
                    type="number"
                    min={100}
                    max={100000000}
                    value={String(billingLifecycleDraft.unitAmountCents)}
                    onChange={(event) => setBillingLifecycleDraft((prev) => ({
                      ...prev,
                      unitAmountCents: Math.max(100, Number.parseInt(event.target.value || '100', 10) || 100),
                    }))}
                    disabled={!isOwner || isBillingLifecycleApplying}
                    placeholder="Unit cents"
                    className="h-9 bg-card border-border text-xs"
                  />
                  {lifecycleRequiresPlan ? (
                    <select
                      value={billingLifecycleDraft.billingCycle}
                      onChange={(event) => setBillingLifecycleDraft((prev) => ({
                        ...prev,
                        billingCycle: event.target.value === 'yearly' ? 'yearly' : 'monthly',
                      }))}
                      disabled={!isOwner || isBillingLifecycleApplying}
                      className="h-9 rounded-md border border-border bg-card px-3 text-xs text-foreground"
                    >
                      <option value="monthly">Monthly</option>
                      <option value="yearly">Yearly</option>
                    </select>
                  ) : null}
                </div>
              ) : null}
              {lifecycleRequiresTax || lifecycleRequiresRefund ? (
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  {lifecycleRequiresTax ? (
                    <>
                      <Input
                        value={billingLifecycleDraft.taxRegion}
                        onChange={(event) => setBillingLifecycleDraft((prev) => ({ ...prev, taxRegion: event.target.value.toUpperCase().slice(0, 8) }))}
                        disabled={!isOwner || isBillingLifecycleApplying}
                        placeholder="Tax region (IN/US/EU)"
                        className="h-9 bg-card border-border text-xs"
                      />
                      <Input
                        type="number"
                        min={0}
                        max={10000}
                        value={String(billingLifecycleDraft.taxRateBps)}
                        onChange={(event) => setBillingLifecycleDraft((prev) => ({
                          ...prev,
                          taxRateBps: Math.max(0, Number.parseInt(event.target.value || '0', 10) || 0),
                        }))}
                        disabled={!isOwner || isBillingLifecycleApplying}
                        placeholder="Tax bps"
                        className="h-9 bg-card border-border text-xs"
                      />
                    </>
                  ) : null}
                  {lifecycleAction === 'tax_quote' || lifecycleRequiresRefund ? (
                    <Input
                      type="number"
                      min={lifecycleRequiresRefund ? 1 : 0}
                      max={100000000}
                      value={String(billingLifecycleDraft.amountCents)}
                      onChange={(event) => setBillingLifecycleDraft((prev) => ({
                        ...prev,
                        amountCents: Math.max(lifecycleRequiresRefund ? 1 : 0, Number.parseInt(event.target.value || '0', 10) || 0),
                      }))}
                      disabled={!isOwner || isBillingLifecycleApplying}
                      placeholder={lifecycleRequiresRefund ? 'Refund cents' : 'Tax quote cents'}
                      className="h-9 bg-card border-border text-xs"
                    />
                  ) : null}
                  {lifecycleRequiresRefund ? (
                    <select
                      value={billingLifecycleDraft.invoiceId}
                      onChange={(event) => setBillingLifecycleDraft((prev) => ({ ...prev, invoiceId: event.target.value }))}
                      disabled={!isOwner || isBillingLifecycleApplying}
                      className="h-9 rounded-md border border-border bg-card px-3 text-xs text-foreground"
                    >
                      <option value="">Select paid invoice</option>
                      {billingState.invoices
                        .filter((invoice) => invoice.status === 'paid')
                        .map((invoice) => (
                          <option key={invoice.id} value={invoice.id}>
                            {invoice.number} | {formatCurrencyCents(invoice.amountPaidCents || invoice.amountDueCents, invoice.currencyCode)}
                          </option>
                        ))}
                    </select>
                  ) : null}
                </div>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 border-border bg-card px-2 text-[11px] text-foreground hover:bg-card"
                  onClick={onPreviewBillingLifecycle}
                  disabled={!isOwner || isBillingLifecyclePreviewing || isBillingLifecycleApplying}
                >
                  {isBillingLifecyclePreviewing ? <ZeroKeyMark  className="mr-1 h-3 w-3" /> : null}
                  Preview lifecycle
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 bg-emerald-500 px-2 text-[11px] text-black hover:bg-emerald-400"
                  onClick={onApplyBillingLifecycle}
                  disabled={!isOwner || isBillingLifecycleApplying || !billingLifecycleQuote}
                >
                  {isBillingLifecycleApplying ? <ZeroKeyMark  className="mr-1 h-3 w-3" /> : null}
                  Apply lifecycle
                </Button>
              </div>
              {billingLifecycleQuote ? (
                <div className="mt-3 grid gap-2 text-[11px] text-muted-foreground sm:grid-cols-2">
                  <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                    Target: <span className="font-semibold text-foreground">{billingLifecycleQuote.targetSubscription.planId.toUpperCase()}</span>{' '}
                    / <span className="font-semibold text-foreground">{billingLifecycleQuote.targetSubscription.seatLimit} seats</span>
                  </p>
                  <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                    Amount due: <span className="font-semibold text-foreground">{formatCurrencyCents(billingLifecycleQuote.totals.amountDueCents, billingLifecycleQuote.currencyCode)}</span>
                  </p>
                  <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                    Credit: <span className="font-semibold text-foreground">{formatCurrencyCents(billingLifecycleQuote.totals.creditCents, billingLifecycleQuote.currencyCode)}</span>
                  </p>
                  <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                    Tax {billingLifecycleQuote.tax.region}: <span className="font-semibold text-foreground">{formatCurrencyCents(billingLifecycleQuote.totals.taxCents, billingLifecycleQuote.currencyCode)}</span>
                  </p>
                  {billingLifecycleQuote.totals.refundCents > 0 ? (
                    <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-700">
                      Refund record: <span className="font-semibold text-foreground">{formatCurrencyCents(billingLifecycleQuote.totals.refundCents, billingLifecycleQuote.currencyCode)}</span>
                    </p>
                  ) : null}
                  {billingLifecycleQuote.providerActionRequired ? (
                    <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-700">
                      Provider action required. Backend records governance state only; payment provider settlement remains external.
                    </p>
                  ) : null}
                  {billingLifecycleQuote.warnings.map((warning) => (
                    <p key={warning} className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-700">
                      {warning}
                    </p>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="mt-4 border-t border-border pt-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Provider Action Queue</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Refunds and external payment-provider tasks stay explicit, auditable, and never fake-settled by ZeroKey.
                  </p>
                </div>
                <span className="rounded-full border border-amber-400/25 bg-amber-500/10 px-2 py-0.5 text-[11px] uppercase text-amber-700">
                  {billingProviderActions.filter((action) => action.status === 'pending').length} pending
                </span>
              </div>
              <div className="mt-3 space-y-2 text-[11px] text-muted-foreground">
                {billingProviderActions.slice(0, 6).map((action) => {
                  const statusTone = action.status === 'completed'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700'
                    : action.status === 'failed'
                      ? 'border-rose-500/30 bg-rose-500/10 text-rose-700'
                      : 'border-amber-500/30 bg-amber-500/10 text-amber-700';
                  const completeKey = `${action.eventId}:completed`;
                  const failedKey = `${action.eventId}:failed`;
                  return (
                    <div key={action.eventId} className="rounded-lg border border-border bg-black/20 px-3 py-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-foreground">{action.actionType.replace(/_/g, ' ') || 'provider action'}</p>
                          <p className="mt-1 text-muted-foreground">
                            {action.provider || 'provider'} | {action.invoiceId || 'no invoice'} | {formatDateTime(action.requestedAt)}
                          </p>
                          {action.payloadDigest ? (
                            <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                              digest {action.payloadDigest.slice(0, 16)}
                            </p>
                          ) : null}
                        </div>
                        <span className={`rounded-full border px-2 py-0.5 uppercase ${statusTone}`}>
                          {action.status}
                        </span>
                      </div>
                      {action.canResolve ? (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 border-emerald-500/30 bg-emerald-500/10 px-2 text-[11px] text-emerald-700 hover:bg-emerald-500/20"
                            onClick={() => onUpdateBillingProviderActionStatus(action, 'completed')}
                            disabled={!isOwner || Boolean(billingProviderActionUpdatingKey)}
                          >
                            {billingProviderActionUpdatingKey === completeKey ? <ZeroKeyMark  className="mr-1 h-3 w-3" /> : null}
                            Mark completed
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 border-rose-500/30 bg-rose-500/10 px-2 text-[11px] text-rose-700 hover:bg-rose-500/20"
                            onClick={() => onUpdateBillingProviderActionStatus(action, 'failed')}
                            disabled={!isOwner || Boolean(billingProviderActionUpdatingKey)}
                          >
                            {billingProviderActionUpdatingKey === failedKey ? <ZeroKeyMark  className="mr-1 h-3 w-3" /> : null}
                            Mark failed
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
                {billingProviderActions.length === 0 ? (
                  <p className="rounded-lg border border-border bg-black/20 px-3 py-2 text-muted-foreground">
                    No provider-action records yet. Refund lifecycle actions will appear here until provider settlement is recorded.
                  </p>
                ) : null}
              </div>
            </div>
            <div className="mt-4 border-t border-border pt-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Reconciliation</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Provider sync + billing drift check with optional auto-actions.
                  </p>
                </div>
                <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] uppercase ${billingReconciliationStatusTone}`}>
                  {billingState.reconciliation.status}
                </span>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-black/20 px-3 py-2 text-xs text-foreground">
                  <span>Auto sync seat limit</span>
                  <Switch
                    checked={billingReconAutoSyncSeatLimit}
                    onCheckedChange={onBillingReconAutoSyncSeatLimitChange}
                    disabled={!isOwner || isBillingReconciliationRunning}
                  />
                </label>
                <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-black/20 px-3 py-2 text-xs text-foreground">
                  <span>Auto mark overdue uncollectible</span>
                  <Switch
                    checked={billingReconAutoMarkOverdue}
                    onCheckedChange={onBillingReconAutoMarkOverdueChange}
                    disabled={!isOwner || isBillingReconciliationRunning}
                  />
                </label>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 border-border bg-card px-2 text-[11px] text-foreground hover:bg-card"
                  onClick={onPreviewBillingReconciliation}
                  disabled={!isOwner || isBillingReconciliationPreviewRefreshing || isBillingReconciliationRunning}
                >
                  {isBillingReconciliationPreviewRefreshing ? <ZeroKeyMark  className="mr-1 h-3 w-3" /> : null}
                  Preview
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 bg-cyan-500 px-2 text-[11px] text-black hover:bg-cyan-400"
                  onClick={onRunBillingReconciliation}
                  disabled={!isOwner || isBillingReconciliationRunning}
                >
                  {isBillingReconciliationRunning ? <ZeroKeyMark  className="mr-1 h-3 w-3" /> : null}
                  Run
                </Button>
              </div>
              <div className="mt-3 grid gap-2 text-[11px] text-muted-foreground sm:grid-cols-2">
                <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                  Seat overage: <span className="font-semibold text-foreground">{billingState.reconciliation.seatOverage}</span>
                </p>
                <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                  Overdue invoices: <span className="font-semibold text-foreground">{billingState.reconciliation.overdueInvoicesCount}</span>
                </p>
                <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                  Webhook stale: <span className="font-semibold text-foreground">{billingState.reconciliation.staleWebhook ? 'Yes' : 'No'}</span>
                </p>
                <p className="rounded-lg border border-border bg-black/20 px-3 py-2">
                  Last webhook: <span className="font-semibold text-foreground">{formatDateTime(billingState.reconciliation.lastWebhookAt)}</span>
                </p>
              </div>
              <div className="mt-3 space-y-2 text-[11px] text-muted-foreground">
                <p className="font-semibold uppercase tracking-[0.12em] text-muted-foreground">Findings</p>
                {billingState.reconciliation.findings.length === 0 ? (
                  <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-emerald-700">
                    No active findings.
                  </p>
                ) : (
                  billingState.reconciliation.findings.map((finding) => (
                    <p
                      key={finding.id}
                      className={`rounded-lg border px-3 py-2 ${
                        finding.severity === 'critical'
                          ? 'border-rose-500/35 bg-rose-500/10 text-rose-700'
                          : finding.severity === 'warning'
                            ? 'border-amber-500/35 bg-amber-500/10 text-amber-700'
                            : 'border-cyan-500/35 bg-cyan-500/10 text-cyan-700'
                      }`}
                    >
                      {finding.message}
                    </p>
                  ))
                )}
              </div>
              <div className="mt-3 space-y-2 text-[11px] text-muted-foreground">
                <p className="font-semibold uppercase tracking-[0.12em] text-muted-foreground">Recent Runs</p>
                {billingState.reconciliationHistory.slice(0, 3).map((entry) => (
                  <p key={entry.runId} className="rounded-lg border border-border bg-black/20 px-3 py-2">
                    {entry.mode.toUpperCase()} | {entry.status.toUpperCase()} | {formatDateTime(entry.generatedAt)}
                  </p>
                ))}
                {billingState.reconciliationHistory.length === 0 ? (
                  <p className="rounded-lg border border-border bg-black/20 px-3 py-2 text-muted-foreground">
                    No reconciliation runs yet.
                  </p>
                ) : null}
              </div>
              <div className="mt-3 space-y-2 text-[11px] text-muted-foreground">
                <p className="font-semibold uppercase tracking-[0.12em] text-muted-foreground">Recent Webhook Events</p>
                {billingState.webhookEvents.slice(0, 3).map((event) => (
                  <p key={event.eventId} className="rounded-lg border border-border bg-black/20 px-3 py-2">
                    {event.eventType || 'event'} | {event.result || 'applied'} | {formatDateTime(event.processedAt)}
                  </p>
                ))}
                {billingState.webhookEvents.length === 0 ? (
                  <p className="rounded-lg border border-border bg-black/20 px-3 py-2 text-muted-foreground">
                    No webhook events recorded.
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

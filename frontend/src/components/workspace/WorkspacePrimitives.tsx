import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

type WorkspaceTone = 'organization' | 'admin' | 'neutral';

const toneMap: Record<WorkspaceTone, string> = {
  organization: 'border-cyan-400/15 bg-[radial-gradient(circle_at_top_left,rgba(34,211,238,0.16),transparent_30%),linear-gradient(145deg,rgba(2,6,23,0.92),rgba(15,23,42,0.78))]',
  admin: 'border-sky-400/15 bg-[radial-gradient(circle_at_top_left,rgba(56,189,248,0.16),transparent_30%),linear-gradient(145deg,rgba(2,6,23,0.94),rgba(10,16,31,0.82))]',
  neutral: 'border-white/10 bg-[linear-gradient(160deg,rgba(2,6,23,0.88),rgba(15,23,42,0.72))]',
};

const metricToneMap = {
  cyan: 'border-cyan-400/20 bg-cyan-500/10 text-cyan-100',
  sky: 'border-sky-400/20 bg-sky-500/10 text-sky-100',
  emerald: 'border-emerald-400/20 bg-emerald-500/10 text-emerald-100',
  amber: 'border-amber-400/20 bg-amber-500/10 text-amber-100',
  violet: 'border-violet-400/20 bg-violet-500/10 text-violet-100',
  slate: 'border-white/10 bg-white/5 text-slate-100',
} as const;

export function WorkspaceHero({
  tone = 'neutral',
  eyebrow,
  title,
  description,
  actions,
  aside,
  children,
  className,
}: {
  tone?: WorkspaceTone;
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'relative overflow-hidden rounded-[2rem] border p-6 shadow-[0_30px_80px_-45px_rgba(6,182,212,0.55)] backdrop-blur-2xl lg:p-8',
        toneMap[tone],
        className,
      )}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent" />
      <div className="pointer-events-none absolute -left-20 top-12 h-44 w-44 rounded-full bg-white/10 blur-3xl" />
      <div className="pointer-events-none absolute right-0 top-0 h-56 w-56 rounded-full bg-cyan-400/10 blur-3xl" />

      <div className="relative grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.9fr)]">
        <div className="space-y-5">
          <div className="inline-flex items-center rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.22em] text-white/80">
            {eyebrow}
          </div>
          <div className="space-y-3">
            <h1 className="max-w-4xl text-3xl font-bold tracking-[-0.04em] text-white sm:text-4xl">
              {title}
            </h1>
            <p className="max-w-3xl text-sm leading-6 text-slate-300 sm:text-[15px]">
              {description}
            </p>
          </div>
          {children ? (
            <div className="flex flex-wrap items-center gap-2">
              {children}
            </div>
          ) : null}
          {actions ? (
            <div className="flex flex-wrap items-center gap-3">
              {actions}
            </div>
          ) : null}
        </div>

        {aside ? (
          <div className="rounded-[1.5rem] border border-white/10 bg-slate-950/45 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
            {aside}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function WorkspaceMetricGrid({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('grid gap-3 sm:grid-cols-2 xl:grid-cols-5', className)}>
      {children}
    </div>
  );
}

export function WorkspaceMetricCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'slate',
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  tone?: keyof typeof metricToneMap;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'rounded-[1.35rem] border p-4 shadow-[0_18px_50px_-36px_rgba(15,23,42,0.9)]',
        metricToneMap[tone],
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] uppercase tracking-[0.18em] text-white/75">{label}</p>
        {Icon ? (
          <div className="rounded-xl border border-white/10 bg-black/20 p-2">
            <Icon className="h-4 w-4 text-white/85" />
          </div>
        ) : null}
      </div>
      <div className="mt-3 text-2xl font-bold tracking-[-0.03em] text-white">{value}</div>
      {hint ? (
        <div className="mt-1 text-xs leading-5 text-white/70">{hint}</div>
      ) : null}
    </div>
  );
}

export function WorkspaceTabRail<T extends string>({
  items,
  activeId,
  onSelect,
  className,
}: {
  items: Array<{
    id: T;
    label: string;
    description?: string;
    icon?: LucideIcon;
  }>;
  activeId: T;
  onSelect: (id: T) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'rounded-[1.5rem] border border-white/10 bg-slate-950/45 p-2 shadow-[0_22px_55px_-40px_rgba(6,182,212,0.45)] backdrop-blur-2xl',
        className,
      )}
    >
      <div className="flex gap-2 overflow-x-auto scrollbar-hide">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={cn(
                'min-w-[180px] flex-1 rounded-[1.15rem] border px-4 py-3 text-left transition-all duration-200',
                isActive
                  ? 'border-cyan-300/35 bg-cyan-500/12 text-white shadow-[0_18px_35px_-24px_rgba(34,211,238,0.65)]'
                  : 'border-transparent bg-transparent text-slate-300 hover:border-white/10 hover:bg-white/5 hover:text-white',
              )}
            >
              <div className="flex items-center gap-2">
                {Icon ? <Icon className="h-4 w-4 shrink-0" /> : null}
                <span className="text-sm font-semibold tracking-tight">{item.label}</span>
              </div>
              {item.description ? (
                <p className="mt-1 text-xs leading-5 text-inherit/75">{item.description}</p>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function WorkspaceSectionPanel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'rounded-[1.65rem] border border-white/10 bg-slate-950/42 p-4 shadow-[0_28px_65px_-46px_rgba(6,182,212,0.5)] backdrop-blur-2xl lg:p-5',
        className,
      )}
    >
      {children}
    </div>
  );
}

import { cn } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { LucideIcon } from 'lucide-react';

interface MetricCardProps {
  title: string;
  value: string | number;
  description: string;
  trend?: 'up' | 'down' | 'stable';
  icon: LucideIcon;
  tone?: 'healthy' | 'warning' | 'danger' | 'info';
  density?: 'comfortable' | 'compact';
  className?: string;
}

const TONE_CLASSES = {
  healthy: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-100',
  warning: 'border-amber-500/25 bg-amber-500/10 text-amber-100',
  danger: 'border-rose-500/25 bg-rose-500/10 text-rose-100',
  info: 'border-cyan-500/25 bg-cyan-500/10 text-cyan-100',
} as const;

export function MetricCard({
  title,
  value,
  description,
  trend,
  icon: Icon,
  tone = 'info',
  density = 'comfortable',
  className,
}: MetricCardProps) {
  const isCompact = density === 'compact';

  return (
    <Card
      className={cn(
        'group overflow-hidden border-white/10 bg-gradient-to-br from-slate-950/50 to-slate-900/30 transition-all duration-500 hover:shadow-xl hover:shadow-emerald-500/10 backdrop-blur-sm',
        TONE_CLASSES[tone],
        className,
      )}
    >
      <CardHeader className={cn(isCompact ? 'px-4 pb-2 pt-4' : 'pb-3')}>
        <div className="flex items-center justify-between">
          <CardTitle className={cn('font-bold leading-tight tracking-tight text-white', isCompact ? 'text-base' : 'text-lg')}>
            {title}
          </CardTitle>
          <div className={cn('shrink-0 rounded-xl border border-white/10 bg-white/5 transition-all duration-300 group-hover:bg-white/10', isCompact ? 'p-2' : 'p-2.5')}>
            <Icon className={cn('text-white/90 transition-transform group-hover:scale-110', isCompact ? 'h-4 w-4' : 'h-5 w-5')} />
          </div>
        </div>
      </CardHeader>
      <CardContent className={cn(isCompact ? 'px-4 pb-4 pt-0' : undefined)}>
        <div className={cn('mb-1 font-black leading-none tracking-tight text-white', isCompact ? 'text-2xl' : 'text-3xl')}>
          {value}
        </div>
        <CardDescription className={cn('leading-relaxed text-slate-300', isCompact ? 'text-xs' : 'text-sm')}>
          {description}
        </CardDescription>
        {trend ? (
          <div className={cn('inline-flex items-center gap-1.5 font-bold uppercase tracking-wider', isCompact ? 'mt-2 text-[10px]' : 'mt-3 text-xs')}>
            <div className={`h-2 w-2 rounded-full ${trend === 'up' ? 'bg-emerald-400' : trend === 'down' ? 'bg-rose-400' : 'bg-slate-400'}`} />
            {trend === 'up' ? 'Improved' : trend === 'down' ? 'Declined' : 'Stable'}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

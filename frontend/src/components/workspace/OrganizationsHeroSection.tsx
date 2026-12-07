import type { LucideIcon } from 'lucide-react';
import '@/styles/organization-overview.css';

/** Compact metrics used by the vault and item directories. */
export function OrganizationOverviewMetric({ label, value, detail, icon: Icon, tone }: {
  label: string;
  value: number | string;
  detail: string;
  icon: LucideIcon;
  tone: 'blue' | 'mint' | 'amber' | 'rose' | 'slate';
}) {
  return <article className="zk-org-overview-metric" data-tone={tone}>
    <div className="zk-org-overview-metric-top"><h2>{label}</h2><span className="zk-org-overview-icon"><Icon size={18} aria-hidden="true" /></span></div>
    <strong>{typeof value === 'number' ? value.toLocaleString() : value}</strong>
    <p>{detail}</p>
  </article>;
}

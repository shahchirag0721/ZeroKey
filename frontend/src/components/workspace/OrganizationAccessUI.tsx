import type { ReactNode } from 'react';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { AccessArtwork, type AccessArtworkKind } from './AccessArtwork';
import SyncIndicator from '@/components/ui/SyncIndicator';
import type { DashboardResourceState } from '@/lib/organizationDashboardInsights';
import '@/styles/organization-access.css';

export function AccessHeading({ eyebrow, title, description, art, actions }: { eyebrow: string; title: string; description: string; art: AccessArtworkKind; actions?: ReactNode }) {
  return <header className="zk-access-heading"><AccessArtwork kind={art} /><div><p className="zk-access-eyebrow">{eyebrow}</p><h2>{title}</h2><p>{description}</p></div>{actions && <div className="zk-access-actions">{actions}</div>}</header>;
}

export function AccessRefresh({ busy, onClick, label = 'Refresh' }: { busy: boolean; onClick: () => void; label?: string }) {
  return <button className="zk-access-button" type="button" onClick={onClick} disabled={busy}><SyncIndicator busy={busy} />{busy ? 'Updating…' : label}</button>;
}

export function AccessState({ state, retry, title = 'Details', children }: { state: DashboardResourceState; retry: () => void; title?: string; children?: ReactNode }) {
  if (state === 'ready') return children;
  return <div className="zk-access-state" role="status" aria-busy={state === 'loading'}>
    <AccessArtwork kind={state === 'restricted' ? 'restricted' : state === 'loading' ? 'groups' : 'approvals'} />
    <div><h3>{state === 'loading' ? `Loading ${title.toLowerCase()}…` : state === 'restricted' ? `${title} are restricted` : `${title} couldn’t be loaded`}</h3><p>{state === 'loading' ? 'Getting the latest information for this organization.' : state === 'restricted' ? 'Your organization role does not include this access.' : 'Refresh to try again. Unavailable information is not shown as zero.'}</p></div>
    {state === 'error' && <button type="button" className="zk-access-button" onClick={retry}><RefreshCw size={16} />Try again</button>}
  </div>;
}

export function AccessEmpty({ title, description, art = 'empty', action }: { title: string; description: string; art?: AccessArtworkKind; action?: ReactNode }) {
  return <div className="zk-access-empty"><AccessArtwork kind={art} /><h3>{title}</h3><p>{description}</p>{action}</div>;
}

export function AccessMetric({ label, value, detail, art, tone = 'blue' }: { label: string; value: ReactNode; detail: string; art: AccessArtworkKind; tone?: string }) {
  return <div className="zk-access-metric" data-tone={tone}><AccessArtwork kind={art} /><div><p>{label}</p><strong>{value}</strong><small>{detail}</small></div></div>;
}

export function AccessBadge({ children, tone = 'blue' }: { children: ReactNode; tone?: string }) {
  return <span className="zk-access-badge" data-tone={tone}>{children}</span>;
}

export function AccessFlow({ steps }: { steps: string[] }) {
  return <ol className="zk-access-flow" aria-label="Workflow">{steps.map((step, index) => <li key={step}><span>{String(index + 1).padStart(2, '0')}</span>{step}{index < steps.length - 1 && <ArrowRight size={15} aria-hidden="true" />}</li>)}</ol>;
}

export function AccessPermissions({ permissions }: { permissions: { canRead: boolean; canWrite: boolean; canManage: boolean; canExport?: boolean } }) {
  const enabled = [permissions.canRead && 'Read', permissions.canWrite && 'Write', permissions.canManage && 'Manage', permissions.canExport && 'Export'].filter(Boolean);
  return <div className="zk-access-chips">{enabled.length ? enabled.map(label => <AccessBadge key={String(label)} tone="sage">{label}</AccessBadge>) : <span>No permissions</span>}</div>;
}

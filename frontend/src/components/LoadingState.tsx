import ZeroKeyLoader from '@/components/ui/ZeroKeyLoader';
export { default as WorkspaceLoadError } from '@/components/WorkspaceLoadError';

interface LoadingStateProps {
  title?: string;
  description?: string;
  className?: string;
  fullScreen?: boolean;
  progress?: number;
  statusLabel?: string;
  phaseText?: string;
  variant?: 'default' | 'vault-unlock';
  workspace?: boolean;
}

export default function LoadingState({
  title = 'Opening ZeroKey',
  description = 'Getting everything ready for you.',
  className = '', fullScreen = false, workspace = false, progress, statusLabel = 'Progress', phaseText,
}: LoadingStateProps) {
  // Omit progress for operations that do not report measured completion.
  const value = typeof progress === 'number' && Number.isFinite(progress)
    ? Math.min(100, Math.max(0, progress)) : null;

  return (
    <div className={`zk-loading-surface${fullScreen ? ' zk-loading-surface-full' : ''}${workspace ? ' zk-loading-surface-workspace' : ''} ${className}`}>
      <section className="zk-loading-card" role="status" aria-live="polite" aria-atomic="true">
        <ZeroKeyLoader />
        <p className="zk-loading-brand">ZeroKey</p>
        <h2 className="zk-loading-title">{title}</h2>
        <p className="zk-loading-description">{description}</p>
        {value !== null && (
          <div className="zk-loading-progress">
            <div className="zk-loading-progress-label"><span>{statusLabel}</span><span>{Math.round(value)}%</span></div>
            <div className="zk-loading-track" role="progressbar" aria-label={statusLabel}
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}>
              <span style={{ width: `${value}%` }} />
            </div>
          </div>
        )}
        {phaseText && <p className="zk-loading-phase">{phaseText}</p>}
      </section>
    </div>
  );
}

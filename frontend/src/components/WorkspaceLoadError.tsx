import { useId, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowUpRight, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import '@/styles/workspace-recovery.css';

interface WorkspaceLoadErrorProps {
  title: string;
  onRetry: () => unknown | Promise<unknown>;
  error?: unknown;
  retrying?: boolean;
}

function subscribeToConnectivity(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

function RecoveryIllustration() {
  return (
    <svg viewBox="0 0 280 230" fill="none" className="zk-recovery-art" aria-hidden="true" focusable="false">
      <circle cx="138" cy="114" r="89" fill="#e5efec" />
      <circle cx="207" cy="66" r="32" fill="#f8efd9" />
      <path d="M37 190h203" stroke="#b3c7ca" strokeWidth="2" strokeLinecap="round" />
      <g stroke="#799cbe" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M68 181V59l11-9h79l11 9v122" fill="#f9fbff" />
        <rect x="70" y="53" width="91" height="132" rx="10" fill="white" />
        <rect x="81" y="66" width="68" height="104" rx="7" fill="#eaf1fb" />
        <path d="M67 80h8m-8 69h8M86 185v5m59-5v5" />
        <circle cx="115" cy="116" r="22" fill="#fff" />
        <circle cx="115" cy="116" r="6" fill="#d7e6fa" />
        <path d="M115 100v10m0 12v10m-16-16h10m12 0h10" />
        <path d="M182 53a15 15 0 0 1 29-4 11 11 0 0 1 7 21h-35a9 9 0 0 1-1-17Z" fill="#fff" />
        <path d="M202 82v27c0 9-7 15-16 15h-5" strokeDasharray="3 6" />
        <path d="M173 144h8c12 0 20 8 20 20v18" stroke="#80a899" />
        <path d="M164 137h12v15h-12z" fill="#d6e8df" stroke="#80a899" />
        <path d="M164 141h-6m6 7h-6" stroke="#80a899" />
        <path d="m170 119-5-4m7 13h-6m10-17-1-6" stroke="#ba9450" />
        <rect x="185" y="161" width="37" height="28" rx="6" fill="#fff5df" stroke="#bc9a5c" />
        <path d="M198 172h11m-11 6h6" stroke="#bc9a5c" />
        <path d="M47 102h8m-4-4v8M231 136h8m-4-4v8" stroke="#9bb8c6" />
      </g>
    </svg>
  );
}

export default function WorkspaceLoadError({ title, onRetry, error, retrying = false }: WorkspaceLoadErrorProps) {
  const headingId = useId();
  const descriptionId = useId();
  const offline = useSyncExternalStore(subscribeToConnectivity, () => !navigator.onLine, () => false);
  const [pending, setPending] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const inFlight = useRef(false);
  const busy = pending || retrying;
  const status = Number((error as { response?: { status?: number } } | null)?.response?.status || 0);
  const sessionExpired = status === 401;
  const restricted = status === 403;
  const badge = busy ? 'RETRY IN PROGRESS' : offline ? 'YOU’RE OFFLINE' : sessionExpired ? 'SIGN-IN REQUIRED' : restricted ? 'ACCESS RESTRICTED' : status >= 500 ? 'TEMPORARILY UNAVAILABLE' : 'LOAD INTERRUPTED';
  const heading = sessionExpired ? 'Sign in to continue.' : restricted ? 'This view needs permission.' : title;
  const description = offline
    ? 'Your browser is offline. Reconnect to the internet, then try loading this workspace again.'
    : sessionExpired
      ? 'Your session could not be verified. Sign in again to return to your workspace.'
      : restricted
        ? 'Your account cannot open this view. Ask an administrator to review your access, then try again.'
        : 'This workspace couldn’t be loaded. The connection may be interrupted or the service may be temporarily unavailable.';

  const retry = async () => {
    if (inFlight.current || retrying) return;
    inFlight.current = true;
    setPending(true);
    setAttempted(false);
    try {
      await onRetry();
    } catch {
      // Keep the recovery UI usable; never expose raw API errors or account data.
    } finally {
      inFlight.current = false;
      setPending(false);
      setAttempted(true);
    }
  };

  return (
    <div className="zk-recovery-surface">
      <section className="zk-recovery-panel" aria-labelledby={headingId} aria-describedby={descriptionId}>
        <div className="zk-recovery-scene">
          <span className="zk-recovery-brand">ZEROKEY / WORKSPACE</span>
          <RecoveryIllustration />
          <span className="zk-recovery-scene-caption">A pause. Then back to your workspace.</span>
        </div>
        <div className="zk-recovery-copy">
          <p className="zk-recovery-badge" data-busy={busy}><span />{badge}</p>
          <h2 id={headingId}>{heading}</h2>
          <p className="zk-recovery-description" id={descriptionId}>{description}</p>
          <div className="zk-recovery-actions">
            {sessionExpired ? (
              <Button asChild className="zk-recovery-primary"><a href="/login">Sign in again <ArrowUpRight size={16} /></a></Button>
            ) : (
              <Button type="button" className="zk-recovery-primary" onClick={() => void retry()} disabled={busy} aria-busy={busy}>
                <RefreshCw size={16} className={busy ? 'zk-recovery-spin' : ''} aria-hidden="true" />
                {busy ? 'Trying again…' : 'Try again'}
              </Button>
            )}
            <a className="zk-recovery-help" href="/docs" target="_blank" rel="noreferrer">Help and documentation <ArrowUpRight size={15} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>
          </div>
          <div className="zk-recovery-status" role="status" aria-live="polite" aria-atomic="true">
            {offline ? <WifiOff size={15} aria-hidden="true" /> : <span className="zk-recovery-status-dot" aria-hidden="true" />}
            <span>{busy ? 'Loading this workspace again…' : offline ? 'Waiting for a connection.' : attempted ? 'Still unavailable. You can try again.' : sessionExpired ? 'Your account needs a new sign-in.' : 'Retrying this view won’t reset your account.'}</span>
          </div>
        </div>
      </section>
    </div>
  );
}

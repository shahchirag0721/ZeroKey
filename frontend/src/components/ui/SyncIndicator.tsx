import { RefreshCw } from 'lucide-react';
import { ZeroKeyMark } from './ZeroKeyLoader';

/** One visual language for refresh/sync. The caller owns the actual request state. */
export default function SyncIndicator({ busy = false }: { busy?: boolean }) {
  return <span className="zk-sync-indicator" data-busy={busy} aria-hidden="true">{busy ? <ZeroKeyMark size={18}/> : <RefreshCw size={18}/>}</span>;
}

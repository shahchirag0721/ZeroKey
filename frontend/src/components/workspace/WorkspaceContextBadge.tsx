import { Fingerprint, LaptopMinimal, LockKeyhole, LockKeyholeOpen } from 'lucide-react';
import '@/styles/workspace-heading-controls.css';

export default function WorkspaceContextBadge({ kind, label, ready }: { kind:'local'|'vault'|'passkey'; label:string; ready?:boolean }) {
  const Icon=kind==='local'?LaptopMinimal:kind==='passkey'?Fingerprint:ready?LockKeyholeOpen:LockKeyhole;
  return <div className="zk-context-badge" data-kind={kind} data-ready={ready}><span className="zk-context-symbol"><Icon size={21}/></span><div><span>{kind==='local'?'PRIVATE BY DESIGN':kind==='passkey'?'BROWSER READINESS':'VAULT STATUS'}</span><strong>{label}</strong></div><i aria-hidden="true"/></div>;
}

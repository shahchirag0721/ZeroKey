import { useRef, type ReactNode } from 'react';
import { X, LockKeyhole } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import '@/styles/vault-editor.css';

const ITEM_PRESENTATIONS: Record<string, { title: string; caption: string }> = {
  login: { title: 'Login', caption: 'A place for one account’s sign-in details.' },
  note: { title: 'Note', caption: 'A private page for the details worth keeping.' },
  card: { title: 'Payment card', caption: 'Keep your payment details together.' },
  identity: { title: 'Identity', caption: 'Your contact details, thoughtfully organized.' },
  sshkey: { title: 'SSH key', caption: 'Keep your connection credentials in one place.' },
};

export function VaultItemArtwork({ mode }: { mode: string }) {
  return <svg viewBox="0 0 144 96" className="zk-item-art" fill="none" aria-hidden="true" focusable="false">
    <rect x="10" y="11" width="123" height="75" rx="34" fill="var(--item-wash)"/>
    {mode==='note'?<><g transform="rotate(-7 75 45)"><rect x="39" y="9" width="62" height="76" rx="6" fill="white" stroke="var(--item-ink)" strokeWidth="2"/><path d="M53 28h32M53 40h36M53 52h29M53 64h21" stroke="var(--item-ink)" strokeOpacity=".4" strokeWidth="3" strokeLinecap="round"/><path d="M45 11v71" stroke="var(--item-ink)" strokeOpacity=".2"/></g><path d="m95 65 19-25 6 5-19 25-9 4 3-9Z" fill="var(--item-wash)" stroke="var(--item-ink)" strokeWidth="2"/></>:mode==='card'?<><rect x="25" y="19" width="84" height="53" rx="7" fill="white" stroke="var(--item-ink)" strokeWidth="2"/><path d="M26 32h82" stroke="var(--item-ink)" strokeWidth="8" strokeOpacity=".3"/><rect x="36" y="47" width="17" height="12" rx="3" fill="var(--item-wash)" stroke="var(--item-ink)"/><path d="M63 54h24m-50 9h36" stroke="var(--item-ink)" strokeOpacity=".5" strokeWidth="2"/><circle cx="112" cy="69" r="15" fill="white" stroke="var(--item-ink)" strokeWidth="2"/><path d="m105 69 5 5 9-11" stroke="var(--item-ink)" strokeWidth="2"/></>:mode==='identity'?<><rect x="24" y="23" width="96" height="57" rx="7" fill="white" stroke="var(--item-ink)" strokeWidth="2"/><circle cx="49" cy="43" r="9" fill="var(--item-wash)" stroke="var(--item-ink)"/><path d="M35 67c0-18 28-18 28 0H35Z" fill="var(--item-wash)" stroke="var(--item-ink)"/><path d="M76 41h29M76 53h24M76 65h17" stroke="var(--item-ink)" strokeOpacity=".5" strokeWidth="3"/><rect x="60" y="14" width="25" height="15" rx="4" fill="var(--item-wash)" stroke="var(--item-ink)" strokeWidth="2"/></>:mode==='sshkey'?<><rect x="20" y="18" width="89" height="57" rx="7" fill="white" stroke="var(--item-ink)" strokeWidth="2"/><path d="M20 31h89m-74 12 8 7-8 7m14 0h18" stroke="var(--item-ink)" strokeWidth="2" strokeLinecap="round"/><circle cx="97" cy="62" r="12" fill="var(--item-wash)" stroke="var(--item-ink)" strokeWidth="3"/><path d="m88 71-14 13m7-7 4 4" stroke="var(--item-ink)" strokeWidth="4" strokeLinecap="round"/></>:<><rect x="22" y="21" width="89" height="55" rx="7" fill="white" stroke="var(--item-ink)" strokeWidth="2"/><path d="M22 34h89M34 47h38" stroke="var(--item-ink)" strokeWidth="3" strokeOpacity=".4"/><path d="M35 61h43" stroke="var(--item-ink)" strokeWidth="4" strokeDasharray="1 7" strokeLinecap="round"/><circle cx="107" cy="62" r="13" fill="var(--item-wash)" stroke="var(--item-ink)" strokeWidth="3"/><path d="m97 72-12 12m7-7 4 4" stroke="var(--item-ink)" strokeWidth="4" strokeLinecap="round"/></>}
  </svg>;
}

export default function VaultEditorShell({ mode, editing, saving, onClose, children }: { mode:string; editing:boolean; saving:boolean; onClose:()=>void; children:ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const item = ITEM_PRESENTATIONS[mode] || ITEM_PRESENTATIONS.login;
  return <Dialog open onOpenChange={open => { if (!open && !saving) onClose(); }}>
    <DialogContent ref={content} className="zk-item-editor" data-mode={mode} showCloseButton={false}
      onInteractOutside={event => event.preventDefault()}
      onEscapeKeyDown={event => { if (saving) event.preventDefault(); }}
      onOpenAutoFocus={event => { const field=content.current?.querySelector<HTMLInputElement>('form input:not([type=hidden])'); if(field){event.preventDefault();field.focus();} }}>
      <header className="zk-item-editor-heading"><div><p>YOUR VAULT / {item.title.toUpperCase()}</p><DialogTitle id="vault-item-form-title">{editing?'Edit':'New'} {item.title.toLowerCase()}</DialogTitle><DialogDescription>{item.caption}</DialogDescription></div><VaultItemArtwork mode={mode}/><button type="button" aria-label="Close item editor" disabled={saving} onClick={onClose}><X size={18}/></button></header>
      {children}
      <div className="zk-item-editor-boundary"><LockKeyhole size={13}/>Changes are encrypted on this device when you save.</div>
    </DialogContent>
  </Dialog>;
}

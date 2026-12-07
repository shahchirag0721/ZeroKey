import { FolderInput, FolderPlus, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import '@/styles/feedback-surfaces.css';

export default function VaultFolderShell({ moving = false, busy = false, count = 0, onClose, children }: { moving?: boolean; busy?: boolean; count?: number; onClose: () => void; children: ReactNode }) {
  const Icon = moving ? FolderInput : FolderPlus;
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="zk-folder-dialog" data-moving={moving} showCloseButton={false} onInteractOutside={event => event.preventDefault()} onEscapeKeyDown={event => { if (busy) event.preventDefault(); }}>
      <header><span className="zk-folder-symbol"><Icon size={30}/></span><div><p>{moving ? `${count} ITEM${count === 1 ? '' : 'S'} SELECTED` : 'A LITTLE MORE ORDER'}</p><DialogTitle>{moving ? 'Find their place.' : 'Make room for a new folder.'}</DialogTitle><DialogDescription>{moving ? 'Keep related items together in your vault.' : 'Give your everyday essentials a home.'}</DialogDescription></div><button type="button" aria-label="Close folder dialog" disabled={busy} onClick={onClose}><X size={17}/></button></header>
      {children}
    </DialogContent>
  </Dialog>;
}

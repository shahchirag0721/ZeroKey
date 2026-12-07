import React, { useRef } from 'react';
import { ArrowRight, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog';
import VaultActionArtwork from './VaultActionArtwork';
import '@/styles/feedback-surfaces.css';

export function getConfirmationKind(dialog) {
    const text = `${dialog.title || ''} ${dialog.confirmLabel || ''}`.toLowerCase();
    if (text.includes('permanent')) return 'delete';
    if (text.includes('restore')) return 'restore';
    if (text.includes('trash')) return 'trash';
    if (text.includes('clone') || text.includes('duplicate')) return 'copy';
    if (text.includes('delete')) return 'delete';
    return 'verify';
}
export default function VaultConfirmDialog({ dialog, onClose }) {
    const confirmed = useRef(false);
    const kind = getConfirmationKind(dialog);
    const labels = { trash: 'A LITTLE VAULT CLEANUP', delete: 'PERMANENT REMOVAL', restore: 'WELCOME BACK TO YOUR VAULT', copy: 'A SEPARATE COPY', verify: 'REVIEW THIS CHANGE' };
    const Icon = kind === 'restore' ? RotateCcw : ['trash','delete'].includes(kind) ? Trash2 : ArrowRight;
    return <AlertDialog open onOpenChange={open => { if (!open) onClose(); }}>
        <AlertDialogContent className="zk-confirm-dialog" data-kind={kind}>
            <div className="zk-confirm-story"><VaultActionArtwork kind={kind}/><span>{labels[kind]}</span></div>
            <div className="zk-confirm-copy"><AlertDialogTitle>{dialog.title}</AlertDialogTitle><AlertDialogDescription>{dialog.description}</AlertDialogDescription></div>
            <footer className="zk-confirm-actions">
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction className="zk-confirm-proceed" onClick={async () => {
                    if (confirmed.current) return;
                    confirmed.current = true;
                    const action = dialog.onConfirm;
                    onClose();
                    try { if (typeof action === 'function') await action(); }
                    catch { toast.error('The action could not be completed. Please try again.'); }
                }}><Icon size={16}/>{dialog.confirmLabel}</AlertDialogAction>
            </footer>
        </AlertDialogContent>
    </AlertDialog>;
}

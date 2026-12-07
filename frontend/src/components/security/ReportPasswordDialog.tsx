import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export function ReportPasswordDialog({ onClose, onExport }: {
  onClose: () => void;
  onExport: (password: string) => Promise<void>;
}) {
  const id = useId();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Protect your report</DialogTitle>
          <DialogDescription>Choose a separate password for this PDF export.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={async event => {
          event.preventDefault();
          const value = password.trim();
          if (busy || value.length < 12) return;
          setPassword('');
          setBusy(true);
          try {
            await onExport(value);
          } finally {
            onClose();
          }
        }}>
          <div className="space-y-2">
            <label htmlFor={id}>Export password</label>
            <Input id={id} type="password" autoComplete="new-password" minLength={12} maxLength={32}
              placeholder="At least 12 characters" value={password} required disabled={busy}
              onChange={event => setPassword(event.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || password.trim().length < 12}>{busy ? 'Exporting…' : 'Export PDF'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

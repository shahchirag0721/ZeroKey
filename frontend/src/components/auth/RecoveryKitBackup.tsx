import { useEffect, useRef, useState } from 'react';
import { Download, FileCheck2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  createRecoveryKit, isRecoveryKitPassphraseLengthValid, KIT_PASSPHRASE_MAX, openRecoveryKit,
  RECOVERY_KIT_FILENAME, recoveryKitMatches, type RecoveryKitKeys,
} from '@/lib/recoveryKit';
import { normalizeAccountKeyInput } from '@/lib/accountKey';
import { normalizeRecoveryKeyInput } from '@/lib/recoveryKey';
import { evaluateOfflineMasterPasswordPolicy } from '@/lib/security/masterPasswordPolicy';

type Props = RecoveryKitKeys & {
  busy: boolean;
  masterPassphrase: string;
  onVerified: (verified: boolean) => void;
};

export default function RecoveryKitBackup({ accountKey, recoveryKey, busy, masterPassphrase, onVerified }: Props) {
  const passphrase = useRef<HTMLInputElement>(null);
  const confirmation = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const operation = useRef<{ publish: boolean } | null>(null);
  const objectUrl = useRef<string | null>(null);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');

  function clearPassphrases() {
    if (passphrase.current) passphrase.current.value = '';
    if (confirmation.current) confirmation.current.value = '';
  }

  useEffect(() => {
    const clear = () => {
      if (operation.current) operation.current.publish = false;
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = null;
      clearPassphrases();
      if (fileInput.current) fileInput.current.value = '';
    };
    const onPageHide = () => {
      clear();
      setStatus('');
      setDownloadUrl('');
      onVerified(false);
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      clear();
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [onVerified]);

  async function handle(mode: 'download' | 'verify') {
    if (operation.current || busy) return;
    onVerified(false);
    const password = passphrase.current?.value ?? '';
    if (!isRecoveryKitPassphraseLengthValid(password)) {
      setStatus('Use a protection passphrase of at least 20 characters.');
      return;
    }
    const file = fileInput.current?.files?.[0];
    if (mode === 'verify' && !file) {
      setStatus('Choose the saved .zkr file first.');
      return;
    }
    if (mode === 'download') {
      if (password !== confirmation.current?.value) {
        setStatus('The protection passphrases do not match.');
        return;
      }
      const compare = (value: string) => value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
      if (compare(password) === compare(masterPassphrase)
        || normalizeAccountKeyInput(password) === normalizeAccountKeyInput(accountKey)
        || normalizeRecoveryKeyInput(password) === normalizeRecoveryKeyInput(recoveryKey)) {
        setStatus('Choose an independent passphrase you can access without your ZeroKey credentials.');
        return;
      }
    }
    clearPassphrases();
    const work = { publish: true };
    operation.current = work;
    setPending(true);
    setStatus(mode === 'download' ? 'Encrypting your kit on this device…' : 'Checking the saved file on this device…');
    try {
      const expected = { accountKey, recoveryKey };
      if (mode === 'verify' && file) {
        const matches = recoveryKitMatches(await openRecoveryKit(file, password), expected);
        if (!work.publish) return;
        onVerified(matches);
        setStatus(matches ? 'Saved file verified. Both keys match.' : 'This kit belongs to a different setup. Choose the matching file.');
        return;
      }
      const strength = await evaluateOfflineMasterPasswordPolicy(password);
      if (!work.publish) return;
      if (!strength.ok || strength.strength.score < 4) {
        setStatus(strength.reason === 'strength_check_unavailable'
          ? 'The local strength check could not load. Retry or use the manual backup option.'
          : 'Choose a stronger, independent passphrase, such as six randomly chosen words.');
        return;
      }
      const kit = await createRecoveryKit(expected, password);
      if (!work.publish) return;
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      const url = URL.createObjectURL(kit);
      objectUrl.current = url;
      setDownloadUrl(url);
      if (fileInput.current) fileInput.current.value = '';
      setStatus('Your encrypted kit is ready to download.');
    } catch {
      if (work.publish) setStatus(mode === 'download'
        ? 'The encrypted kit could not be prepared. Try again or use the manual backup option.'
        : 'Could not open the kit. Check the passphrase and choose the original .zkr file.');
    } finally {
      operation.current = null;
      if (passphrase.current) setPending(false);
    }
  }

  const disabled = busy || pending;
  return (
    <details className="zk-kit-download">
      <summary className="cursor-pointer font-medium">Download an encrypted Recovery Kit</summary>
      <div className="mt-3 space-y-3">
        <p className="auth-help">Use a separate passphrase you can access outside your vault. Choose at least 20 characters, ideally six randomly chosen words or a generated password.</p>
        <a className="zk-enrollment-link" href="/recovery-kit-reader.html" download>Download the offline reader</a>
        <div>
          <label className="auth-label" htmlFor="kit-protection">Protection passphrase</label>
          <Input id="kit-protection" ref={passphrase} type="password" autoComplete="off" spellCheck={false} maxLength={KIT_PASSPHRASE_MAX} disabled={disabled} />
        </div>
        <div>
          <label className="auth-label" htmlFor="kit-confirmation">Repeat passphrase for download</label>
          <Input id="kit-confirmation" ref={confirmation} type="password" autoComplete="off" spellCheck={false} maxLength={KIT_PASSPHRASE_MAX} disabled={disabled} />
        </div>
        <Button type="button" variant="outline" onClick={() => void handle('download')} disabled={disabled}>Prepare encrypted kit</Button>
        {downloadUrl && !disabled && <Button asChild variant="outline">
          <a href={downloadUrl} download={RECOVERY_KIT_FILENAME}
            onClick={() => setStatus('Reopen the saved file below to verify both keys.')}><Download size={16} />Download encrypted kit</a>
        </Button>}
        <div>
          <label className="auth-label" htmlFor="kit-file">Reopen your saved kit</label>
          <Input id="kit-file" ref={fileInput} type="file" accept=".zkr" disabled={disabled} onChange={() => { onVerified(false); setStatus(''); }} />
        </div>
        <Button type="button" variant="outline" onClick={() => void handle('verify')} disabled={disabled}><FileCheck2 size={16} />Verify saved file</Button>
        <p className="auth-help" role="status">{status}</p>
      </div>
    </details>
  );
}

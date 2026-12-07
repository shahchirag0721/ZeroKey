import EmergencyWorkspace from '@/components/workspace/EmergencyWorkspace';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import axios from 'axios';
import { KeyRound, Lock, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import StepUpModal from '@/components/security/StepUpModal';
import {
  approveEmergencyAccessRequest,
  createEmergencyAccessRequest,
  declineEmergencyAccessRequest,
  fetchEmergencyAccessPackage,
  fetchEmergencyAccessSnapshot,
  revokeEmergencyAccessRequest,
  upsertEmergencyAccessPackage,
  type EmergencyPackagePayload,
  type EmergencyAccessSnapshot,
} from '@/lib/emergencyAccessApi';
import {
  decryptEmergencyPackageWithPrivateKey,
  encryptEmergencyPackageForGrantee,
  generateEmergencyRecipientKeyPair,
} from '@/lib/emergencyPackageCrypto';
import {
  requestStepUpChallenge,
  verifyStepUpChallenge,
  type StepUpChallenge,
} from '@/lib/stepUpApi';
import {
  credentialToAssertionPayload,
  requestPasskeyAssertionOptions,
  toNavigatorAssertionOptions,
  verifyPasskeyAssertion,
} from '@/lib/passkeysApi';

const EMPTY_SNAPSHOT: EmergencyAccessSnapshot = {
  outgoing: [],
  incoming: [],
  stats: {
    outgoingPending: 0,
    incomingPending: 0,
    approved: 0,
    eligibleNow: 0,
  },
  serverTime: null,
};

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

function clampWaitHours(value: number) {
  if (!Number.isFinite(value)) return 24;
  return Math.min(720, Math.max(1, Math.round(value)));
}

function formatDateTime(value: string | null) {
  if (!value) return 'N/A';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'N/A';
  return DATE_TIME_FORMATTER.format(date);
}

function getErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error) && typeof error.response?.data?.error === 'string') {
    return error.response.data.error;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export default function EmergencyAccess() {
  type PendingProtectedAction =
    | { type: 'prepare_package' }
    | { type: 'fetch_package' }
    | { type: 'approve_request'; requestId: string };

  const [snapshot, setSnapshot] = useState<EmergencyAccessSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [snapshotLoaded, setSnapshotLoaded] = useState(false);
  const [snapshotError, setSnapshotError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);

  const [granteeEmail, setGranteeEmail] = useState('');
  const [waitHours, setWaitHours] = useState(24);
  const [note, setNote] = useState('');
  const [selectedOutgoingId, setSelectedOutgoingId] = useState('');
  const [selectedIncomingId, setSelectedIncomingId] = useState('');
  const [packagePlaintext, setPackagePlaintext] = useState('');
  const [granteePublicKey, setGranteePublicKey] = useState('');
  const [generatedRecipientPrivateKey, setGeneratedRecipientPrivateKey] = useState('');
  const [packagePrivateKey, setPackagePrivateKey] = useState('');
  const [selectedFetchedPackage, setSelectedFetchedPackage] = useState<EmergencyPackagePayload | null>(null);
  const [decryptedPackageText, setDecryptedPackageText] = useState('');
  const [packageBusy, setPackageBusy] = useState(false);
  const [stepUpChallenge, setStepUpChallenge] = useState<StepUpChallenge | null>(null);
  const [pendingProtectedAction, setPendingProtectedAction] = useState<PendingProtectedAction | null>(null);
  const [stepUpCode, setStepUpCode] = useState('');
  const [stepUpRecoveryCode, setStepUpRecoveryCode] = useState('');
  const [useStepUpRecovery, setUseStepUpRecovery] = useState(false);
  const [stepUpBusy, setStepUpBusy] = useState(false);

  const loadSnapshot = useCallback(async (silent = false) => {
    try {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      const data = await fetchEmergencyAccessSnapshot();
      setSnapshot(data);
      setSnapshotLoaded(true);
      setSnapshotError('');
    } catch (error: unknown) {
      const message = getErrorMessage(error, 'Unable to load emergency access right now.');
      setSnapshotError(message);
      toast.error(message);
    } finally {
      if (silent) {
        setRefreshing(false);
      } else {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadSnapshot(false);
  }, [loadSnapshot]);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!granteeEmail.trim()) {
      toast.error('Enter a grantee email first.');
      return;
    }

    try {
      setCreating(true);
      await createEmergencyAccessRequest({
        granteeEmail: granteeEmail.trim(),
        waitHours: clampWaitHours(waitHours),
        note: note.trim(),
      });
      setGranteeEmail('');
      setNote('');
      setWaitHours(24);
      toast.success('Emergency access request created.');
      await loadSnapshot(true);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Unable to create emergency request.'));
    } finally {
      setCreating(false);
    }
  };

  const handleApprove = async (requestId: string) => {
    try {
      setBusyRequestId(requestId);
      await approveEmergencyAccessRequest(requestId);
      toast.success('Emergency request approved.');
      await loadSnapshot(true);
    } catch (error: unknown) {
      const handled = await maybeHandleStepUpError(error, { type: 'approve_request', requestId });
      if (!handled) {
        toast.error(getErrorMessage(error, 'Unable to approve request.'));
      }
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleDecline = async (requestId: string) => {
    try {
      setBusyRequestId(requestId);
      await declineEmergencyAccessRequest(requestId);
      toast.success('Emergency request declined.');
      await loadSnapshot(true);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Unable to decline request.'));
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleRevoke = async (requestId: string) => {
    try {
      setBusyRequestId(requestId);
      await revokeEmergencyAccessRequest(requestId);
      toast.success('Emergency request revoked.');
      await loadSnapshot(true);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Unable to revoke request.'));
    } finally {
      setBusyRequestId(null);
    }
  };

  const sortedOutgoing = useMemo(
    () => [...snapshot.outgoing].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [snapshot.outgoing],
  );

  const sortedIncoming = useMemo(
    () => [...snapshot.incoming].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [snapshot.incoming],
  );

  const selectedOutgoingRequest = useMemo(
    () => sortedOutgoing.find((request) => request.id === selectedOutgoingId) || null,
    [selectedOutgoingId, sortedOutgoing],
  );

  const selectedIncomingRequest = useMemo(
    () => sortedIncoming.find((request) => request.id === selectedIncomingId) || null,
    [selectedIncomingId, sortedIncoming],
  );

  useEffect(() => {
    if (sortedOutgoing.length === 0) {
      if (selectedOutgoingId) setSelectedOutgoingId('');
      return;
    }
    if (!sortedOutgoing.some((request) => request.id === selectedOutgoingId)) {
      setSelectedOutgoingId(sortedOutgoing[0].id);
    }
  }, [selectedOutgoingId, sortedOutgoing]);

  useEffect(() => {
    if (sortedIncoming.length === 0) {
      if (selectedIncomingId) setSelectedIncomingId('');
      return;
    }
    if (!sortedIncoming.some((request) => request.id === selectedIncomingId)) {
      setSelectedIncomingId(sortedIncoming[0].id);
    }
  }, [selectedIncomingId, sortedIncoming]);

  useEffect(() => {
    setSelectedFetchedPackage(null);
    setDecryptedPackageText('');
  }, [selectedIncomingId]);

  const resetStepUpState = () => {
    setStepUpChallenge(null);
    setPendingProtectedAction(null);
    setStepUpCode('');
    setStepUpRecoveryCode('');
    setUseStepUpRecovery(false);
    setStepUpBusy(false);
  };

  const launchStepUpFlow = async (
    action: string,
    pendingAction: PendingProtectedAction,
  ) => {
    try {
      const challenge = await requestStepUpChallenge(action);
      setStepUpChallenge(challenge);
      setPendingProtectedAction(pendingAction);
      setStepUpCode('');
      setStepUpRecoveryCode('');
      setUseStepUpRecovery(false);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Unable to start step-up challenge.'));
    }
  };

  const maybeHandleStepUpError = async (
    error: unknown,
    pendingAction: PendingProtectedAction,
  ) => {
    if (!axios.isAxiosError(error)) return false;
    if (error.response?.status !== 403) return false;
    if (!error.response?.data?.stepUpRequired) return false;
    const action = String(error.response?.data?.action || '').trim();
    if (!action) return false;
    await launchStepUpFlow(action, pendingAction);
    return true;
  };

  const handleVerifyStepUpCode = async (credentials?: import('@/lib/stepUpApi').StepUpPasswordCredentials) => {
    if (!stepUpChallenge) return;
    const code = stepUpCode.trim();
    const recoveryCode = stepUpRecoveryCode.trim().toUpperCase();
    if (!credentials && !code && !recoveryCode) {
      toast.error('Enter TOTP code or recovery code.');
      return;
    }
    try {
      setStepUpBusy(true);
      await verifyStepUpChallenge({
        challengeId: stepUpChallenge.challengeId,
        password: credentials ? { challenge: stepUpChallenge, credentials } : undefined,
        code: code || undefined,
        recoveryCode: recoveryCode || undefined,
      });
      toast.success('Step-up verified.');
      const pending = pendingProtectedAction;
      resetStepUpState();
      if (pending) {
        if (pending.type === 'prepare_package') {
          await handlePreparePackage();
        } else if (pending.type === 'fetch_package') {
          await handleFetchPackage();
        } else {
          await handleApprove(pending.requestId);
        }
      }
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Step-up verification failed.'));
      setStepUpBusy(false);
    }
  };

  const handleVerifyStepUpPasskey = async () => {
    if (!stepUpChallenge) return;
    try {
      setStepUpBusy(true);
      const optionsPayload = await requestPasskeyAssertionOptions();
      const assertion = await navigator.credentials.get({
        publicKey: toNavigatorAssertionOptions(optionsPayload.publicKey),
      });
      if (!assertion) {
        throw new Error('Passkey assertion cancelled.');
      }
      const payload = credentialToAssertionPayload(
        assertion as PublicKeyCredential,
        optionsPayload.challengeId,
      );
      await verifyPasskeyAssertion(payload);
      toast.success('Passkey step-up verified.');
      const pending = pendingProtectedAction;
      resetStepUpState();
      if (pending) {
        if (pending.type === 'prepare_package') {
          await handlePreparePackage();
        } else if (pending.type === 'fetch_package') {
          await handleFetchPackage();
        } else {
          await handleApprove(pending.requestId);
        }
      }
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Passkey step-up failed.'));
      setStepUpBusy(false);
    }
  };

  const handleGenerateRecipientKeyPair = async () => {
    try {
      setPackageBusy(true);
      const pair = await generateEmergencyRecipientKeyPair();
      setGranteePublicKey(pair.publicKey);
      setGeneratedRecipientPrivateKey(pair.privateKey);
      setPackagePrivateKey(pair.privateKey);
      toast.success('Temporary recipient key pair generated.');
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Unable to generate recipient key pair.'));
    } finally {
      setPackageBusy(false);
    }
  };

  const handlePreparePackage = async () => {
    if (!selectedOutgoingRequest) {
      toast.error('Select an outgoing request first.');
      return;
    }
    if (!packagePlaintext.trim()) {
      toast.error('Emergency package content required.');
      return;
    }
    if (!granteePublicKey.trim()) {
      toast.error('Grantee public key is required.');
      return;
    }

    try {
      setPackageBusy(true);
      const payload = {
        version: 1,
        preparedAt: new Date().toISOString(),
        body: packagePlaintext.trim(),
      };
      const encrypted = await encryptEmergencyPackageForGrantee(payload, granteePublicKey.trim());
      await upsertEmergencyAccessPackage(selectedOutgoingRequest.id, {
        packageVersion: encrypted.packageVersion,
        emergencyPackageCiphertext: encrypted.emergencyPackageCiphertext,
        emergencyPackageNonce: encrypted.emergencyPackageNonce,
        ownerEphemeralPublicKey: encrypted.ownerEphemeralPublicKey,
        granteePublicKey: encrypted.granteePublicKey,
      });
      toast.success('Emergency package encrypted and uploaded.');
      await loadSnapshot(true);
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, { type: 'prepare_package' }))) {
        toast.error(getErrorMessage(error, 'Unable to prepare emergency package.'));
      }
    } finally {
      setPackageBusy(false);
    }
  };

  const handleFetchPackage = async () => {
    if (!selectedIncomingRequest) {
      toast.error('Select an incoming request first.');
      return;
    }
    try {
      setPackageBusy(true);
      const fetched = await fetchEmergencyAccessPackage(selectedIncomingRequest.id);
      setSelectedFetchedPackage(fetched);
      setDecryptedPackageText('');
      toast.success('Encrypted emergency package fetched.');
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, { type: 'fetch_package' }))) {
        toast.error(getErrorMessage(error, 'Unable to fetch emergency package.'));
      }
    } finally {
      setPackageBusy(false);
    }
  };

  const handleDecryptFetchedPackage = async () => {
    if (!selectedFetchedPackage) {
      toast.error('Fetch package first.');
      return;
    }
    if (!packagePrivateKey.trim()) {
      toast.error('Recipient private key is required for decrypt.');
      return;
    }
    try {
      setPackageBusy(true);
      const decrypted = await decryptEmergencyPackageWithPrivateKey<unknown>({
        packageVersion: selectedFetchedPackage.packageVersion,
        emergencyPackageCiphertext: selectedFetchedPackage.emergencyPackageCiphertext,
        emergencyPackageNonce: selectedFetchedPackage.emergencyPackageNonce,
        ownerEphemeralPublicKey: selectedFetchedPackage.ownerEphemeralPublicKey,
        granteePublicKey: selectedFetchedPackage.granteePublicKey,
        granteePrivateKey: packagePrivateKey.trim(),
      });
      const normalized = typeof decrypted === 'string'
        ? decrypted
        : JSON.stringify(decrypted, null, 2);
      setDecryptedPackageText(normalized);
      toast.success('Emergency package decrypted locally.');
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Unable to decrypt emergency package.'));
    } finally {
      setPackageBusy(false);
    }
  };

  return (
    <div>
      <EmergencyWorkspace snapshot={snapshot} loading={loading} loaded={snapshotLoaded} error={snapshotError} refreshing={refreshing}
        busyRequestId={busyRequestId} selectedOutgoingId={selectedOutgoingId} selectedIncomingId={selectedIncomingId}
        onRefresh={() => void loadSnapshot(true)} onSelectOutgoing={setSelectedOutgoingId} onSelectIncoming={setSelectedIncomingId}
        onApprove={(id) => void handleApprove(id)} onDecline={(id) => void handleDecline(id)} onRevoke={(id) => void handleRevoke(id)}
        requestForm={          <form className="space-y-4" onSubmit={handleCreate}>
            <div className="space-y-2">
              <label htmlFor="emergency-trusted-email" className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Trusted Email</label>
              <Input
                id="emergency-trusted-email"
                type="email"
                value={granteeEmail}
                onChange={(event) => setGranteeEmail(event.target.value)}
                placeholder="trusted-contact@example.com"
                className="border-border bg-card text-foreground"
                maxLength={240}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="emergency-wait-hours" className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Wait Window (Hours)</label>
              <Input
                id="emergency-wait-hours"
                type="number"
                value={waitHours}
                min={1}
                max={720}
                onChange={(event) => setWaitHours(clampWaitHours(Number(event.target.value)))}
                className="border-border bg-card text-foreground"
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="emergency-request-note" className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Optional Note</label>
              <Textarea
                id="emergency-request-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Context for the trusted person..."
                className="min-h-[96px] border-border bg-card text-foreground"
                maxLength={500}
              />
            </div>
            <Button
              type="submit"
              className="w-full bg-cyan-500 text-black hover:bg-cyan-400 disabled:opacity-60"
              disabled={creating}
            >
              {creating ? 'Creating...' : 'Create request'}
            </Button>
          </form>}
        ownerPackage={<>
          {selectedOutgoingRequest ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
                Target: <span className="text-cyan-700">{selectedOutgoingRequest.granteeEmailMasked}</span>
                <span className="text-muted-foreground"> - {selectedOutgoingRequest.status}</span>
              </div>
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Grantee Public Key</label>
                <Input
                  aria-label="Grantee public key"
                  value={granteePublicKey}
                  onChange={(event) => setGranteePublicKey(event.target.value)}
                  placeholder="Paste grantee public key (base64url)"
                  className="border-border bg-card text-foreground"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                className="border-cyan-500/30 bg-cyan-500/10 text-cyan-700 hover:bg-cyan-500/20"
                disabled={packageBusy}
                onClick={() => void handleGenerateRecipientKeyPair()}
              >
                <KeyRound className="mr-2 h-4 w-4" />
                Generate temporary recipient keys
              </Button>
              {generatedRecipientPrivateKey ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
                  <p className="text-amber-700 mb-1">Temporary recipient private key. Transfer it through a separate secure channel and store it safely.</p>
                  <code className="block break-all text-amber-700 font-mono">{generatedRecipientPrivateKey}</code>
                </div>
              ) : null}
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Package content · encrypted before upload</label>
                <Textarea
                  aria-label="Package content"
                  value={packagePlaintext}
                  onChange={(event) => setPackagePlaintext(event.target.value)}
                  placeholder="Recovery package text / instructions / wrapped key bundle..."
                  className="min-h-[140px] border-border bg-card text-foreground"
                />
              </div>
              <Button
                type="button"
                className="w-full bg-cyan-500 text-black hover:bg-cyan-400 disabled:opacity-60"
                disabled={packageBusy}
                onClick={() => void handlePreparePackage()}
              >
                {packageBusy ? <ZeroKeyMark  className="mr-2 h-4 w-4" /> : <Upload className="mr-2 h-4 w-4" />}
                Encrypt + Upload Package
              </Button>
              <p className="text-[11px] text-muted-foreground">
                Note: Package updates require step-up authentication. If you get a 403, complete step-up and retry.
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Select any outgoing request to prepare package.</p>
          )}
        </>}
        incomingPackage={<>
          {selectedIncomingRequest ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
                Source: <span className="text-violet-700">{selectedIncomingRequest.ownerEmailMasked || 'Owner account'}</span>
                <span className="text-muted-foreground"> - {selectedIncomingRequest.status}</span>
                {!selectedIncomingRequest.canFetchEmergencyPackage ? (
                  <p className="text-amber-700 mt-2">Package locked until approval + wait-window completion.</p>
                ) : null}
              </div>
              <Button
                type="button"
                variant="outline"
                className="border-violet-500/30 bg-violet-500/10 text-violet-700 hover:bg-violet-500/20 disabled:opacity-60"
                disabled={packageBusy || !selectedIncomingRequest.canFetchEmergencyPackage}
                onClick={() => void handleFetchPackage()}
              >
                {packageBusy ? <ZeroKeyMark  className="mr-2 h-4 w-4" /> : <Lock className="mr-2 h-4 w-4" />}
                Fetch Encrypted Package
              </Button>
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Recipient Private Key</label>
                <Input
                  type="password"
                  autoComplete="off"
                  aria-label="Recipient private key"
                  value={packagePrivateKey}
                  onChange={(event) => setPackagePrivateKey(event.target.value)}
                  placeholder="Paste recipient private key (base64url)"
                  className="border-border bg-card text-foreground"
                />
              </div>
              <Button
                type="button"
                className="w-full bg-violet-500 text-primary-foreground hover:bg-violet-400 disabled:opacity-60"
                disabled={packageBusy || !selectedFetchedPackage}
                onClick={() => void handleDecryptFetchedPackage()}
              >
                {packageBusy ? <ZeroKeyMark  className="mr-2 h-4 w-4" /> : <KeyRound className="mr-2 h-4 w-4" />}
                Decrypt Package
              </Button>
              {selectedFetchedPackage ? (
                <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
                  <p>Package version: <span className="text-foreground">{selectedFetchedPackage.packageVersion}</span></p>
                  <p>Prepared: <span className="text-foreground">{formatDateTime(selectedFetchedPackage.preparedAt)}</span></p>
                  <p>Released: <span className="text-foreground">{formatDateTime(selectedFetchedPackage.releasedAt)}</span></p>
                </div>
              ) : null}
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Decrypted Package Output</label>
                <Textarea
                  aria-label="Decrypted package output"
                  readOnly
                  value={decryptedPackageText}
                  placeholder="Decrypted emergency package will appear here..."
                  className="min-h-[140px] border-border bg-card text-foreground font-mono"
                />
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Select incoming request to fetch package.</p>
          )}
        </>}
      />

      <StepUpModal
        challenge={stepUpChallenge}
        busy={stepUpBusy}
        code={stepUpCode}
        recoveryCode={stepUpRecoveryCode}
        useRecovery={useStepUpRecovery}
        onCodeChange={setStepUpCode}
        onRecoveryCodeChange={setStepUpRecoveryCode}
        onToggleRecovery={() => setUseStepUpRecovery((prev) => !prev)}
        onCancel={resetStepUpState}
        onVerifyCode={credentials => void handleVerifyStepUpCode(credentials)}
        onVerifyPasskey={() => void handleVerifyStepUpPasskey()}
        formatDateTime={formatDateTime}
      />
    </div>
  );
}



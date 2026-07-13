import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import axios from 'axios';
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Upload,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import AboutSection from '@/components/AboutSection';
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
  type EmergencyAccessStatus,
  type IncomingEmergencyRequest,
  type OutgoingEmergencyRequest,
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

function formatRelative(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.max(0, Math.floor(diffMs / 60000));
  if (diffMinutes < 1) return 'just now';
  if (diffMinutes < 60) return `${diffMinutes} min ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} hr ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;
}

function getStatusPillClass(status: EmergencyAccessStatus) {
  if (status === 'approved') return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
  if (status === 'pending') return 'border-amber-500/30 bg-amber-500/10 text-amber-300';
  if (status === 'declined') return 'border-rose-500/30 bg-rose-500/10 text-rose-300';
  if (status === 'revoked') return 'border-orange-500/30 bg-orange-500/10 text-orange-300';
  return 'border-slate-500/30 bg-slate-500/10 text-slate-300';
}

function getErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error) && typeof error.response?.data?.error === 'string') {
    return error.response.data.error;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function EnhancedOutgoingRequestCard({
  request,
  busy,
  selected,
  onSelect,
  onRevoke,
}: {
  request: OutgoingEmergencyRequest;
  busy: boolean;
  selected: boolean;
  onSelect: (requestId: string) => void;
  onRevoke: (requestId: string) => void;
}) {
  return (
    <div className={`group rounded-2xl border bg-slate-900/70 p-4 transition-all duration-300 hover:-translate-y-1 hover:shadow-lg focus-within:-translate-y-1 focus-within:shadow-lg ${selected ? 'border-cyan-500/50 shadow-[0_4px_20px_rgba(6,182,212,0.15)]' : 'border-white/10 hover:border-white/20'}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 relative z-10">
        <div>
          <p className="text-sm font-semibold text-white">{request.granteeEmailMasked}</p>
          <p className="text-xs text-slate-400">
            Created {formatRelative(request.createdAt)} - Wait {request.waitHours}h
          </p>
        </div>
        <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${getStatusPillClass(request.status)}`}>
          {request.status}
        </span>
      </div>

      <div className="mt-3 grid gap-2 text-xs text-slate-400">
        <p>Unlock after: <span className="text-slate-200">{formatDateTime(request.unlockAt)}</span></p>
        <p>Expires at: <span className="text-slate-200">{formatDateTime(request.expiresAt)}</span></p>
        <p>
          Package:
          <span className={request.hasEmergencyPackage ? 'text-emerald-300 ml-1' : 'text-amber-300 ml-1'}>
            {request.hasEmergencyPackage ? `Prepared (v${request.packageVersion})` : 'Not prepared'}
          </span>
        </p>
        {request.emergencyPackagePreparedAt ? (
          <p>Package prepared: <span className="text-slate-200">{formatDateTime(request.emergencyPackagePreparedAt)}</span></p>
        ) : null}
      </div>

      <div className="mt-4 flex items-center justify-end gap-2">
        <Button
          size="sm"
          variant="outline"
          className="border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
          onClick={() => onSelect(request.id)}
        >
          {selected ? 'Selected' : 'Prepare Package'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="border-rose-500/30 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20 disabled:opacity-60"
          disabled={!request.canRevoke || busy}
          onClick={() => onRevoke(request.id)}
        >
          {busy ? 'Revoking...' : 'Revoke'}
        </Button>
      </div>
    </div>
  );
}

function EnhancedIncomingRequestCard({
  request,
  busy,
  selected,
  onSelect,
  onApprove,
  onDecline,
}: {
  request: IncomingEmergencyRequest;
  busy: boolean;
  selected: boolean;
  onSelect: (requestId: string) => void;
  onApprove: (requestId: string) => void;
  onDecline: (requestId: string) => void;
}) {
  return (
    <div className={`group rounded-2xl border bg-slate-900/70 p-4 transition-all duration-300 hover:-translate-y-1 hover:shadow-lg focus-within:-translate-y-1 focus-within:shadow-lg ${selected ? 'border-violet-500/50 shadow-[0_4px_20px_rgba(139,92,246,0.15)]' : 'border-white/10 hover:border-white/20'}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 relative z-10">
        <div>
          <p className="text-sm font-semibold text-white">{request.ownerEmailMasked || 'Owner account'}</p>
          <p className="text-xs text-slate-400">
            Requested {formatRelative(request.createdAt)} - Wait {request.waitHours}h
          </p>
        </div>
        <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${getStatusPillClass(request.status)}`}>
          {request.status}
        </span>
      </div>

      <div className="mt-3 grid gap-2 text-xs text-slate-400">
        <p>Unlock after: <span className="text-slate-200">{formatDateTime(request.unlockAt)}</span></p>
        <p>Expires at: <span className="text-slate-200">{formatDateTime(request.expiresAt)}</span></p>
        <p>
          Package:
          <span className={request.hasEmergencyPackage ? 'text-emerald-300 ml-1' : 'text-amber-300 ml-1'}>
            {request.hasEmergencyPackage ? `Prepared (v${request.packageVersion})` : 'Not prepared'}
          </span>
        </p>
        {request.emergencyPackagePreparedAt ? (
          <p>Package prepared: <span className="text-slate-200">{formatDateTime(request.emergencyPackagePreparedAt)}</span></p>
        ) : null}
      </div>

      <div className="mt-4 flex items-center justify-end gap-2">
        <Button
          size="sm"
          variant="outline"
          className="border-violet-500/30 bg-violet-500/10 text-violet-200 hover:bg-violet-500/20"
          onClick={() => onSelect(request.id)}
        >
          {selected ? 'Selected' : 'Open Package'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-60"
          disabled={!request.canApprove || busy}
          onClick={() => onApprove(request.id)}
        >
          {busy ? 'Approving...' : 'Approve'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="border-rose-500/30 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20 disabled:opacity-60"
          disabled={!request.canDecline || busy}
          onClick={() => onDecline(request.id)}
        >
          {busy ? 'Declining...' : 'Decline'}
        </Button>
      </div>
    </div>
  );
}

export default function EmergencyAccess() {
  type PendingProtectedAction =
    | { type: 'prepare_package' }
    | { type: 'fetch_package' }
    | { type: 'approve_request'; requestId: string };

  const [snapshot, setSnapshot] = useState<EmergencyAccessSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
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
    } catch (error: unknown) {
      const message = getErrorMessage(error, 'Unable to load emergency access right now.');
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

  const handleVerifyStepUpCode = async () => {
    if (!stepUpChallenge) return;
    const code = stepUpCode.trim();
    const recoveryCode = stepUpRecoveryCode.trim().toUpperCase();
    if (!code && !recoveryCode) {
      toast.error('Enter TOTP code or recovery code.');
      return;
    }
    try {
      setStepUpBusy(true);
      await verifyStepUpChallenge({
        challengeId: stepUpChallenge.challengeId,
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

  const overviewCards = [
    {
      label: 'Outgoing Pending',
      value: snapshot.stats.outgoingPending,
      tone: 'from-cyan-500 to-blue-600 shadow-cyan-500/20',
      icon: UserPlus,
    },
    {
      label: 'Incoming Pending',
      value: snapshot.stats.incomingPending,
      tone: 'from-violet-500 to-indigo-600 shadow-violet-500/20',
      icon: ShieldCheck,
    },
    {
      label: 'Approved',
      value: snapshot.stats.approved,
      tone: 'from-emerald-500 to-teal-600 shadow-emerald-500/20',
      icon: CheckCircle2,
    },
    {
      label: 'Eligible Now',
      value: snapshot.stats.eligibleNow,
      tone: 'from-amber-500 to-orange-600 shadow-amber-500/20',
      icon: AlertTriangle,
    },
  ] as const;

  return (
    <div className="space-y-6 pb-10">
      <div className="rounded-3xl border border-white/10 bg-slate-950/50 p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-cyan-300">Emergency Access</p>
            <h1 className="mt-2 text-2xl font-semibold text-white">Trusted Recovery Workflow</h1>
            <p className="mt-2 text-sm text-slate-400">
              Manage emergency approvals, encrypted package exchange, and wait-window guarded recovery.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="border-white/15 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
            onClick={() => void loadSnapshot(true)}
            disabled={refreshing}
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {overviewCards.map((card) => (
          <div key={card.label} className="rounded-2xl border border-white/10 bg-slate-950/50 p-4">
            <div className={`w-10 h-10 rounded-full flex items-center justify-center bg-gradient-to-br text-white shadow-lg ${card.tone}`}>
              <card.icon className="h-5 w-5" />
            </div>
            <p className="mt-3 text-xs uppercase tracking-[0.16em] text-slate-400">{card.label}</p>
            <p className="mt-1 text-2xl font-semibold text-white">{card.value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.1fr_1fr]">
        <div className="rounded-3xl border border-white/10 bg-slate-950/50 p-5">
          <div className="mb-6 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-lg bg-gradient-to-br from-indigo-500 to-purple-600 shadow-indigo-500/20 text-white">
              <UserPlus className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-semibold text-white">Create Emergency Request</h2>
          </div>
          <form className="space-y-4" onSubmit={handleCreate}>
            <div className="space-y-2">
              <label className="text-xs uppercase tracking-[0.16em] text-slate-400">Trusted Email</label>
              <Input
                type="email"
                value={granteeEmail}
                onChange={(event) => setGranteeEmail(event.target.value)}
                placeholder="trusted-contact@example.com"
                className="border-white/10 bg-slate-900/60 text-white"
                maxLength={240}
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs uppercase tracking-[0.16em] text-slate-400">Wait Window (Hours)</label>
              <Input
                type="number"
                value={waitHours}
                min={1}
                max={720}
                onChange={(event) => setWaitHours(clampWaitHours(Number(event.target.value)))}
                className="border-white/10 bg-slate-900/60 text-white"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs uppercase tracking-[0.16em] text-slate-400">Optional Note</label>
              <Textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Context for the trusted person..."
                className="min-h-[96px] border-white/10 bg-slate-900/60 text-white"
                maxLength={500}
              />
            </div>
            <Button
              type="submit"
              className="w-full bg-cyan-500 text-black hover:bg-cyan-400 disabled:opacity-60"
              disabled={creating}
            >
              {creating ? 'Creating...' : 'Create Emergency Access'}
            </Button>
          </form>
        </div>

        <div className="rounded-3xl border border-white/10 bg-slate-950/50 p-5">
          <div className="mb-6 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-lg bg-gradient-to-br from-amber-500 to-orange-600 shadow-amber-500/20 text-white">
              <Clock3 className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-semibold text-white">How It Works</h2>
          </div>
          <div className="space-y-3 text-sm text-slate-300">
            <p>1. Owner creates request for a trusted email with wait window.</p>
            <p>2. Grantee sees pending request in incoming section and can approve or decline.</p>
            <p>3. Approved request becomes eligible only after wait window completes.</p>
            <p>4. Owner can revoke any pending/approved request instantly.</p>
          </div>
          <div className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200">
            Fingerprint phrase is for manual verification only, not authentication.
          </div>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <div className="rounded-3xl border border-white/10 bg-slate-950/50 p-5">
          <div className="mb-6 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-lg bg-gradient-to-br from-emerald-500 to-teal-600 shadow-emerald-500/20 text-white">
              <UserCheck className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-semibold text-white">Outgoing Requests</h2>
          </div>
          {loading ? (
            <p className="text-sm text-slate-400">Loading outgoing requests...</p>
          ) : sortedOutgoing.length === 0 ? (
            <p className="text-sm text-slate-400">No outgoing emergency requests yet.</p>
          ) : (
            <div className="max-h-[540px] space-y-3 overflow-y-auto pr-1">
              {sortedOutgoing.map((request) => (
                <EnhancedOutgoingRequestCard
                  key={request.id}
                  request={request}
                  busy={busyRequestId === request.id}
                  selected={selectedOutgoingId === request.id}
                  onSelect={setSelectedOutgoingId}
                  onRevoke={handleRevoke}
                />
              ))}
            </div>
          )}
        </div>

        <div className="rounded-3xl border border-white/10 bg-slate-950/50 p-5">
          <div className="mb-6 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-lg bg-gradient-to-br from-blue-500 to-cyan-600 shadow-blue-500/20 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-semibold text-white">Incoming Requests</h2>
          </div>
          {loading ? (
            <p className="text-sm text-slate-400">Loading incoming requests...</p>
          ) : sortedIncoming.length === 0 ? (
            <p className="text-sm text-slate-400">No incoming emergency requests right now.</p>
          ) : (
            <div className="max-h-[540px] space-y-3 overflow-y-auto pr-1">
              {sortedIncoming.map((request) => (
                <EnhancedIncomingRequestCard
                  key={request.id}
                  request={request}
                  busy={busyRequestId === request.id}
                  selected={selectedIncomingId === request.id}
                  onSelect={setSelectedIncomingId}
                  onApprove={handleApprove}
                  onDecline={handleDecline}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <div className="rounded-3xl border border-cyan-500/20 bg-slate-950/60 p-5">
          <div className="mb-5 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-lg bg-gradient-to-br from-cyan-500 to-blue-600 shadow-cyan-500/20 text-white">
              <Upload className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">Owner Package Builder</h2>
              <p className="text-xs text-slate-400">Encrypt recovery package for selected outgoing request.</p>
            </div>
          </div>

          {selectedOutgoingRequest ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-white/10 bg-slate-900/70 p-3 text-xs text-slate-300">
                Target: <span className="text-cyan-300">{selectedOutgoingRequest.granteeEmailMasked}</span>
                <span className="text-slate-500"> - {selectedOutgoingRequest.status}</span>
              </div>
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-[0.16em] text-slate-400">Grantee Public Key</label>
                <Input
                  value={granteePublicKey}
                  onChange={(event) => setGranteePublicKey(event.target.value)}
                  placeholder="Paste grantee public key (base64url)"
                  className="border-white/10 bg-slate-900/60 text-white"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                className="border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
                disabled={packageBusy}
                onClick={() => void handleGenerateRecipientKeyPair()}
              >
                <KeyRound className="mr-2 h-4 w-4" />
                Generate Temporary Recipient Keys
              </Button>
              {generatedRecipientPrivateKey ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
                  <p className="text-amber-200 mb-1">Temporary recipient private key</p>
                  <code className="block break-all text-amber-100/90 font-mono">{generatedRecipientPrivateKey}</code>
                </div>
              ) : null}
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-[0.16em] text-slate-400">Encrypted Package Content</label>
                <Textarea
                  value={packagePlaintext}
                  onChange={(event) => setPackagePlaintext(event.target.value)}
                  placeholder="Recovery package text / instructions / wrapped key bundle..."
                  className="min-h-[140px] border-white/10 bg-slate-900/60 text-white"
                />
              </div>
              <Button
                type="button"
                className="w-full bg-cyan-500 text-black hover:bg-cyan-400 disabled:opacity-60"
                disabled={packageBusy}
                onClick={() => void handlePreparePackage()}
              >
                {packageBusy ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                Encrypt + Upload Package
              </Button>
              <p className="text-[11px] text-slate-500">
                Note: Package updates require step-up authentication. If you get a 403, complete step-up and retry.
              </p>
            </div>
          ) : (
            <p className="text-sm text-slate-400">Select any outgoing request to prepare package.</p>
          )}
        </div>

        <div className="rounded-3xl border border-violet-500/20 bg-slate-950/60 p-5">
          <div className="mb-5 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-lg bg-gradient-to-br from-violet-500 to-indigo-600 shadow-violet-500/20 text-white">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">Grantee Package Decrypt</h2>
              <p className="text-xs text-slate-400">Fetch and decrypt approved emergency package.</p>
            </div>
          </div>

          {selectedIncomingRequest ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-white/10 bg-slate-900/70 p-3 text-xs text-slate-300">
                Source: <span className="text-violet-300">{selectedIncomingRequest.ownerEmailMasked || 'Owner account'}</span>
                <span className="text-slate-500"> - {selectedIncomingRequest.status}</span>
                {!selectedIncomingRequest.canFetchEmergencyPackage ? (
                  <p className="text-amber-300 mt-2">Package locked until approval + wait-window completion.</p>
                ) : null}
              </div>
              <Button
                type="button"
                variant="outline"
                className="border-violet-500/30 bg-violet-500/10 text-violet-200 hover:bg-violet-500/20 disabled:opacity-60"
                disabled={packageBusy || !selectedIncomingRequest.canFetchEmergencyPackage}
                onClick={() => void handleFetchPackage()}
              >
                {packageBusy ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <Lock className="mr-2 h-4 w-4" />}
                Fetch Encrypted Package
              </Button>
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-[0.16em] text-slate-400">Recipient Private Key</label>
                <Input
                  value={packagePrivateKey}
                  onChange={(event) => setPackagePrivateKey(event.target.value)}
                  placeholder="Paste recipient private key (base64url)"
                  className="border-white/10 bg-slate-900/60 text-white"
                />
              </div>
              <Button
                type="button"
                className="w-full bg-violet-500 text-white hover:bg-violet-400 disabled:opacity-60"
                disabled={packageBusy || !selectedFetchedPackage}
                onClick={() => void handleDecryptFetchedPackage()}
              >
                {packageBusy ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
                Decrypt Package
              </Button>
              {selectedFetchedPackage ? (
                <div className="rounded-xl border border-white/10 bg-slate-900/70 p-3 text-xs text-slate-400">
                  <p>Package version: <span className="text-slate-200">{selectedFetchedPackage.packageVersion}</span></p>
                  <p>Prepared: <span className="text-slate-200">{formatDateTime(selectedFetchedPackage.preparedAt)}</span></p>
                  <p>Released: <span className="text-slate-200">{formatDateTime(selectedFetchedPackage.releasedAt)}</span></p>
                </div>
              ) : null}
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-[0.16em] text-slate-400">Decrypted Package Output</label>
                <Textarea
                  readOnly
                  value={decryptedPackageText}
                  placeholder="Decrypted emergency package will appear here..."
                  className="min-h-[140px] border-white/10 bg-slate-900/60 text-white font-mono"
                />
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-400">Select incoming request to fetch package.</p>
          )}
        </div>
      </div>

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
        onVerifyCode={() => void handleVerifyStepUpCode()}
        onVerifyPasskey={() => void handleVerifyStepUpPasskey()}
        formatDateTime={formatDateTime}
      />

      <AboutSection
        title="Emergency Access Safety Notes"
        description="Use only trusted contacts and regularly review active requests."
        bullets={[
          'Approval alone is not enough; wait window must complete before eligible access.',
          'Revocation immediately blocks pending or approved requests.',
          'All request lifecycle actions are logged to Activity Timeline under security events.',
        ]}
      />
    </div >
  );
}



import { KeyRound, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { StepUpChallenge } from '@/lib/stepUpApi';

type StepUpModalProps = {
  challenge: StepUpChallenge | null;
  busy: boolean;
  code: string;
  recoveryCode: string;
  useRecovery: boolean;
  onCodeChange: (value: string) => void;
  onRecoveryCodeChange: (value: string) => void;
  onToggleRecovery: () => void;
  onCancel: () => void;
  onVerifyCode: () => void;
  onVerifyPasskey?: () => void;
  formatDateTime: (value: string | null) => string;
};

export default function StepUpModal({
  challenge,
  busy,
  code,
  recoveryCode,
  useRecovery,
  onCodeChange,
  onRecoveryCodeChange,
  onToggleRecovery,
  onCancel,
  onVerifyCode,
  onVerifyPasskey,
  formatDateTime,
}: StepUpModalProps) {
  if (!challenge) return null;

  const hasPasskey = challenge.methods.includes('passkey');
  const hasCodeMethod = challenge.methods.includes('totp') || challenge.methods.includes('recovery_code');

  return (
    <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-950 p-5 space-y-4">
        <div>
          <h3 className="text-lg font-semibold text-white">Step-Up Authentication Required</h3>
          <p className="text-xs text-slate-400 mt-1">
            Action: <span className="text-slate-200">{challenge.action}</span>
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Expires: {formatDateTime(challenge.expiresAt)}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {challenge.methods.map((method) => (
            <span
              key={method}
              className="px-2 py-1 rounded-full border border-cyan-500/30 bg-cyan-500/10 text-[11px] text-cyan-200 uppercase tracking-wide"
            >
              {method}
            </span>
          ))}
        </div>

        {hasPasskey && onVerifyPasskey && (
          <Button
            type="button"
            variant="outline"
            className="w-full border-violet-500/30 bg-violet-500/10 text-violet-200 hover:bg-violet-500/20"
            onClick={onVerifyPasskey}
            disabled={busy}
          >
            {busy ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
            Verify With Passkey
          </Button>
        )}

        {hasCodeMethod && (
          <>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs uppercase tracking-[0.16em] text-slate-400">
                  {useRecovery ? 'Recovery Code' : 'TOTP Code'}
                </label>
                {challenge.methods.includes('recovery_code') && (
                  <button
                    type="button"
                    className="text-xs text-cyan-300 hover:text-cyan-200"
                    onClick={onToggleRecovery}
                    disabled={busy}
                  >
                    {useRecovery ? 'Use TOTP' : 'Use Recovery'}
                  </button>
                )}
              </div>
              <Input
                value={useRecovery ? recoveryCode : code}
                onChange={(event) => {
                  if (useRecovery) {
                    onRecoveryCodeChange(event.target.value.toUpperCase());
                  } else {
                    onCodeChange(event.target.value.replace(/\D/g, '').slice(0, 6));
                  }
                }}
                placeholder={useRecovery ? 'ABCD-EFGH' : '123456'}
                className="border-white/10 bg-slate-900/60 text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                className="border-white/10 bg-white/5 text-slate-200 hover:bg-white/10"
                onClick={onCancel}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button
                type="button"
                className="bg-cyan-500 text-black hover:bg-cyan-400 disabled:opacity-60"
                onClick={onVerifyCode}
                disabled={busy}
              >
                {busy ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : null}
                Verify
              </Button>
            </div>
          </>
        )}

        {!hasCodeMethod && (
          <Button
            type="button"
            variant="outline"
            className="w-full border-white/10 bg-white/5 text-slate-200 hover:bg-white/10"
            onClick={onCancel}
            disabled={busy}
          >
            Close
          </Button>
        )}
      </div>
    </div>
  );
}

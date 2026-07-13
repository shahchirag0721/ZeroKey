import { useEffect, useState } from 'react';
import { LockKeyhole, ShieldCheck, Shield, Check } from 'lucide-react';

interface LoadingStateProps {
  title?: string;
  description?: string;
  className?: string;
  fullScreen?: boolean;
  progress?: number;
  statusLabel?: string;
  phaseText?: string;
  variant?: 'default' | 'vault-unlock';
}

export default function LoadingState({
  title = 'Loading...',
  description = 'Please wait while data is being fetched.',
  className = '',
  fullScreen = false,
  progress,
  statusLabel,
  phaseText,
  variant = 'default',
}: LoadingStateProps) {
  const safeProgress =
    typeof progress === 'number' && Number.isFinite(progress)
      ? Math.max(0, Math.min(100, progress))
      : null;
  const isVaultUnlock = variant === 'vault-unlock';
  const effectiveStatusLabel = statusLabel || (isVaultUnlock ? 'Decryption status' : 'Progress');
  const effectivePhaseText =
    phaseText ||
    (isVaultUnlock
      ? safeProgress === null
        ? 'Preparing secure session...'
        : safeProgress < 35
          ? 'Deriving master key from your password...'
          : safeProgress < 70
            ? 'Decrypting vault index locally...'
            : safeProgress < 100
              ? 'Validating secure session...'
              : 'Finalizing vault unlock...'
      : '');

  const isComplete = safeProgress === 100;
  const showMinimalVaultLoader = isVaultUnlock && fullScreen;
  const vaultLoadingLines = [
    description,
    'Verifying secure unlock channel',
    'Preparing encrypted entries locally',
  ];
  const [vaultLineIndex, setVaultLineIndex] = useState(0);
  const [vaultLineVisible, setVaultLineVisible] = useState(true);

  useEffect(() => {
    if (!showMinimalVaultLoader) return;
    const fadeMs = 360;
    const cycleMs = 2600;
    let swapTimer: number | null = null;

    const timer = window.setInterval(() => {
      setVaultLineVisible(false);
      swapTimer = window.setTimeout(() => {
        setVaultLineIndex((prev) => (prev + 1) % vaultLoadingLines.length);
        setVaultLineVisible(true);
      }, fadeMs);
    }, cycleMs);

    return () => {
      window.clearInterval(timer);
      if (swapTimer !== null) window.clearTimeout(swapTimer);
    };
  }, [showMinimalVaultLoader, vaultLoadingLines.length]);

  // Calculate SVG circle dash offset based on progress
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = safeProgress !== null ? circumference - (safeProgress / 100) * circumference : circumference;

  return (
    <div
      className={`relative flex flex-col items-center justify-center text-center bg-background text-foreground border border-border rounded-3xl ${fullScreen ? 'min-h-screen rounded-none border-0 overflow-hidden' : ''} ${className}`}
      style={fullScreen ? undefined : { minHeight: 'calc(100vh - 160px)' }}
    >
      {fullScreen && !showMinimalVaultLoader ? (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute left-10 top-16 h-72 w-72 rounded-full bg-cyan-500/10 blur-3xl" />
          <div className="absolute bottom-10 right-14 h-80 w-80 rounded-full bg-blue-500/10 blur-3xl" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(56,189,248,0.07),transparent_45%)]" />
        </div>
      ) : null}
      <div
        className={`relative z-10 w-full ${
          showMinimalVaultLoader
            ? 'max-w-xl px-8 py-4'
            : fullScreen
              ? 'max-w-lg px-6 py-7 rounded-2xl border border-white/10 bg-[#071225]/85 backdrop-blur-sm shadow-[0_28px_70px_-32px_rgba(6,182,212,0.35)]'
              : ''
        }`}
      >
        {showMinimalVaultLoader ? (
          <div className="mx-auto w-full max-w-md text-center">
            <style>{`
              @keyframes zkTitleShimmer {
                0% { background-position: -160% 0; }
                100% { background-position: 220% 0; }
              }
              @keyframes zkUnderlineSweep {
                0% { transform: translateX(-130%); }
                100% { transform: translateX(250%); }
              }
            `}</style>
            <h3
              className="text-3xl font-semibold tracking-tight text-transparent bg-clip-text"
              style={{
                backgroundImage: 'linear-gradient(90deg, #7d838e 0%, #d6d8dd 45%, #7d838e 85%)',
                backgroundSize: '220% 100%',
                animation: 'zkTitleShimmer 3.4s linear infinite',
              }}
            >
              {title}
            </h3>
            <p className={`mt-2 text-xl text-slate-400 transition-all duration-500 ease-out ${vaultLineVisible ? 'opacity-100 translate-y-0' : 'opacity-20 translate-y-1'}`}>
              {vaultLoadingLines[vaultLineIndex]}
            </p>

            <div className="mt-3 mx-auto h-[2px] w-64 overflow-hidden rounded-full bg-slate-700/50">
              <div
                className="h-full w-20 rounded-full bg-gradient-to-r from-transparent via-slate-300/80 to-transparent"
                style={{ animation: 'zkUnderlineSweep 2.8s ease-in-out infinite' }}
              />
            </div>
          </div>
        ) : (
          <>
            {isVaultUnlock ? (
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-cyan-500/30 bg-cyan-500/10 text-[11px] font-semibold tracking-wide mb-5 text-cyan-200">
                <ShieldCheck className="w-3.5 h-3.5" />
                Secure Local Decryption
              </div>
            ) : null}

            <div className="relative mx-auto w-28 h-28 flex items-center justify-center">
              {safeProgress !== null ? (
                <svg className="absolute inset-0 w-full h-full -rotate-90 transform" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    className="stroke-slate-700/80 fill-none aspect-square"
                    strokeWidth="4"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    className={`fill-none aspect-square transition-all duration-700 ease-out ${isComplete ? 'stroke-emerald-500' : 'stroke-cyan-400'}`}
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                  />
                </svg>
              ) : (
                <svg className="absolute inset-0 w-full h-full animate-spin text-cyan-400" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    className="stroke-slate-700/80 fill-none aspect-square"
                    strokeWidth="4"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    className="stroke-current fill-none aspect-square opacity-80"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray={`${circumference * 0.25} ${circumference * 0.75}`}
                    strokeDashoffset="0"
                  />
                </svg>
              )}
              <div className={`relative flex items-center justify-center w-16 h-16 rounded-full border transition-all duration-500 ${isComplete ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-slate-800/90 border-slate-700/80'}`}>
                <div className={`absolute inset-0 flex items-center justify-center transition-all duration-500 transform ${isComplete ? 'opacity-0 scale-50 rotate-90' : 'opacity-100 scale-100 rotate-0'}`}>
                  <Shield className="w-8 h-8 text-cyan-400 animate-pulse" />
                </div>
                <div className={`absolute inset-0 flex items-center justify-center transition-all duration-500 transform ${isComplete ? 'opacity-100 scale-100 rotate-0' : 'opacity-0 scale-150 -rotate-90'}`}>
                  <Check className="w-9 h-9 text-emerald-500" />
                </div>
              </div>
            </div>

            <h3 className="mt-5 text-lg font-semibold text-slate-100">{title}</h3>
            <p className="mt-2 text-sm text-slate-300 max-w-sm mx-auto px-2 leading-relaxed">{description}</p>
            {safeProgress !== null ? (
              <div className="mt-5 w-full max-w-xs mx-auto">
                <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                  <span>{effectiveStatusLabel}</span>
                  <span>{Math.round(safeProgress)}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-800/90 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-cyan-500 to-blue-500 transition-[width] duration-500"
                    style={{ width: `${safeProgress}%` }}
                  />
                </div>
                {effectivePhaseText ? (
                  <div className="mt-3 flex items-center justify-center gap-2 text-[12px] text-slate-300">
                    <LockKeyhole className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{effectivePhaseText}</span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

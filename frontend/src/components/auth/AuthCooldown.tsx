export function AuthCooldownNotice({ seconds }: { seconds: number }) {
  if (seconds <= 0) return null;
  return <div className="zk-auth-cooldown">
    <strong role="status">Verification temporarily paused.</strong>
    <span> Try again in <span role="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>.</span>
  </div>;
}

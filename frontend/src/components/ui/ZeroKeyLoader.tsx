import type { ComponentProps } from 'react';
import ZeroKeySymbol from '@/components/brand/ZeroKeySymbol';
import '@/styles/brand-identity.css';
import '@/styles/zerokey-loader.css';

type MarkProps = ComponentProps<'svg'> & { size?: number | string };

/** Decorative by default: the surrounding button or status owns its accessible label. */
export function ZeroKeyMark({ className = '', size = 20, ...props }: MarkProps) {
  return (
    <ZeroKeySymbol monochrome width={size} height={size} className={`zk-loading-mark zk-symbol-motion ${className}`} {...props} />
  );
}

/** Brand animation, never a simulated indication of how much work has completed. */
export default function ZeroKeyLoader() {
  return (
    <span className="zk-loading-art" aria-hidden="true">
      <span className="zk-loading-tile zk-loading-tile-blue" />
      <span className="zk-loading-tile zk-loading-tile-mint" />
      <span className="zk-loading-vault"><ZeroKeyMark size={64} /></span>
      <span className="zk-loading-signals"><i /><i /><i /></span>
    </span>
  );
}

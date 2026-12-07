import { cn } from '@/lib/utils';
import ZeroKeySymbol from '@/components/brand/ZeroKeySymbol';
import '@/styles/brand-identity.css';

type BrandLogoProps = {
  className?: string; iconClassName?: string; imageClassName?: string; textClassName?: string;
  showText?: boolean; size?: 'sm' | 'md' | 'lg'; text?: string;
};

export default function BrandLogo({ className, iconClassName, imageClassName, textClassName, showText = true, size = 'md', text = 'ZeroKey' }: BrandLogoProps) {
  return <span className={cn('zk-brand-lockup', className)} data-size={size} role={showText ? undefined : 'img'} aria-label={showText ? undefined : text}>
    <span className={cn('zk-brand-symbol', iconClassName)}><ZeroKeySymbol className={cn('zk-brand-symbol-svg', imageClassName)} /></span>
    {showText && <span className={cn('zk-brand-name', textClassName)}>{text}</span>}
  </span>;
}

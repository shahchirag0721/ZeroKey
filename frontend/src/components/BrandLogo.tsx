import { useId, useState } from 'react';
import { cn } from '@/lib/utils';

type BrandLogoSize = 'sm' | 'md' | 'lg';

type BrandLogoProps = {
  className?: string;
  iconClassName?: string;
  imageClassName?: string;
  textClassName?: string;
  showText?: boolean;
  size?: BrandLogoSize;
  text?: string;
};

const sizeConfig: Record<BrandLogoSize, { icon: string; text: string }> = {
  sm: { icon: 'h-8 w-8 rounded-[11px]', text: 'text-lg' },
  md: { icon: 'h-10 w-10 rounded-[13px]', text: 'text-[1.72rem]' },
  lg: { icon: 'h-12 w-12 rounded-[15px]', text: 'text-3xl' },
};

function LogoMark({ className }: { className?: string }) {
  const baseId = useId().replace(/:/g, '');
  const bgId = `${baseId}-bg`;
  const zId = `${baseId}-z`;

  return (
    <svg
      viewBox="0 0 32 32"
      className={cn('h-[90%] w-[90%]', className)}
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="ZeroKey logo mark"
    >
      <defs>
        <linearGradient id={bgId} x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#0b1634" />
          <stop offset="1" stopColor="#0a2c3a" />
        </linearGradient>
        <linearGradient id={zId} x1="6" y1="6" x2="25" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#67e8f9" />
          <stop offset="0.5" stopColor="#38bdf8" />
          <stop offset="1" stopColor="#2563eb" />
        </linearGradient>
      </defs>

      <rect x="1" y="1" width="30" height="30" rx="8" fill={`url(#${bgId})`} />

      <path d="M6 6h20l-3 4H11z" fill={`url(#${zId})`} />
      <path d="M6 26l4-12h10l5-6h1l-6 8H12l-2 6h16l-3 4z" fill={`url(#${zId})`} />
      <rect x="12" y="18.5" width="7" height="2" rx="0.9" fill="#dbeafe" />
      <path d="M13.5 20.5v1.1m2-1.1v1.1" stroke="#dbeafe" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="21.8" cy="19.5" r="2.7" fill="none" stroke="#bfdbfe" strokeWidth="1.6" />
    </svg>
  );
}

export default function BrandLogo({
  className,
  iconClassName,
  imageClassName,
  textClassName,
  showText = true,
  size = 'md',
  text = 'ZeroKey',
}: BrandLogoProps) {
  const sizes = sizeConfig[size];
  const [rasterLoadFailed, setRasterLoadFailed] = useState(false);
  const rasterLogoSrc = '/zerokey-icon.png?v=3';

  return (
    <div className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <span
        className={cn(
          'relative inline-flex items-center justify-center overflow-hidden border border-white/15 bg-[#050d1f]/85 shadow-[0_14px_30px_rgba(37,99,235,0.26)]',
          sizes.icon,
          iconClassName,
        )}
      >
        <span className="pointer-events-none absolute inset-0 bg-cyan-400/20 blur-[10px]" />
        {!rasterLoadFailed ? (
          <img
            src={rasterLogoSrc}
            alt=""
            className={cn('relative h-[118%] w-[118%] object-cover object-top', imageClassName)}
            onError={() => setRasterLoadFailed(true)}
          />
        ) : (
          <LogoMark />
        )}
      </span>

      {showText && (
        <span
          className={cn(
            'font-black leading-none tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-sky-200 to-blue-300',
            sizes.text,
            textClassName,
          )}
        >
          {text}
        </span>
      )}
    </div>
  );
}

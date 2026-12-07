import { Link, type LinkProps } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

type DesignButtonProps = Omit<LinkProps, 'children'> & {
  children: string;
  hoverLabel?: string;
  variant?: 'blue' | 'white' | 'outline';
  surface?: 'light' | 'dark';
  arrow?: boolean;
};

export default function DesignButton({ children, hoverLabel, variant = 'blue', surface = 'light', arrow = true, className = '', ...props }: DesignButtonProps) {
  return (
    <Link {...props} className={`zk-cta ${className}`} data-variant={variant} data-surface={surface} aria-label={hoverLabel ? children : props['aria-label']}>
      <span className="zk-cta-copy"><span>{children}</span>{hoverLabel && <span aria-hidden="true">{hoverLabel}</span>}</span>
      {arrow && <ArrowRight aria-hidden="true" />}
    </Link>
  );
}

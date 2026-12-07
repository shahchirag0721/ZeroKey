import type { ComponentProps } from 'react';

/** The small-size Z / key-cut mark. Matches public/brand/zerokey-symbol.svg. */
export default function ZeroKeySymbol({ className = '', monochrome = false, ...props }: ComponentProps<'svg'> & { monochrome?: boolean }) {
  return <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true" focusable="false" {...props}>
    {monochrome ? <path fillRule="evenodd" clipRule="evenodd" d="M15 3h18l12 12v18L33 45H15L3 33V15L15 3ZM13 13v6h13L13 29v6h22v-6H22l13-10v-6H13Z" fill="currentColor" /> : <>
      <path d="M15 3h18l12 12v18L33 45H15L3 33V15L15 3Z" fill="#173B63" />
      <path d="M13 13h22v6L22 29h13v6H13v-6l13-10H13v-6Z" fill="#fff" />
      <path d="M29 29h6v6h-6v-6Z" fill="#73C9B6" />
    </>}
  </svg>;
}

type ProductGlyphProps = { kind: 'vault' | 'sharing' | 'health' | 'access'; className?: string };

/* Original flat geometric artwork, using the audit's 48px blue/lagoon icon system. */
export default function ProductGlyph({ kind, className = '' }: ProductGlyphProps) {
  return (
    <svg viewBox="0 0 48 48" width="48" height="48" className={className} aria-hidden="true" fill="none">
      {kind === 'vault' && <><rect x="4" y="4" width="29" height="36" rx="7" fill="#1A285F" /><rect x="15" y="11" width="29" height="33" rx="7" fill="#85BEFF" /><path d="M23 22h14M23 28h9M23 34h12" stroke="#1A285F" strokeWidth="3" strokeLinecap="round" /></>}
      {kind === 'sharing' && <><circle cx="13" cy="15" r="10" fill="#145FE4" /><circle cx="35" cy="33" r="10" fill="#94DAE3" /><path d="M24 12h10a8 8 0 0 1 8 8M24 36H14a8 8 0 0 1-8-8" stroke="#1A285F" strokeWidth="3" strokeLinecap="round" /><path d="m36 16 6 5 4-7M2 34l4-7 6 5" stroke="#1A285F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></>}
      {kind === 'health' && <><path d="M24 3a21 21 0 1 0 21 21H24Z" fill="#85BEFF" /><path d="M28 3v17h17A21 21 0 0 0 28 3" fill="#145FE4" /><path d="m13 26 6 6 12-12" stroke="#1A285F" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></>}
      {kind === 'access' && <><path d="M7 44V20a17 17 0 0 1 34 0v24" fill="#145FE4" /><path d="M16 44V21a8 8 0 0 1 16 0v23" fill="#94DAE3" /><path d="M6 44h36" stroke="#1A285F" strokeWidth="3" strokeLinecap="round" /></>}
    </svg>
  );
}

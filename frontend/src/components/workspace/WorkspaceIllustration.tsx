export type WorkspaceArtwork = 'keys' | 'devices' | 'sharing' | 'shield';

/** Small, code-native product illustrations. No customer data or network assets. */
export default function WorkspaceIllustration({ kind, className = '' }: { kind: WorkspaceArtwork; className?: string }) {
  return (
    <svg viewBox="0 0 180 128" className={`zk-workspace-art ${className}`} fill="none" aria-hidden="true" focusable="false">
      <rect x="22" y="18" width="132" height="95" rx="27" fill="var(--art-wash, #e5efff)" />
      <g className="zk-art-object" strokeLinecap="round" strokeLinejoin="round">
        {kind === 'keys' && <>
          <rect x="30" y="29" width="108" height="65" rx="12" fill="#fff" stroke="#adc5e8" strokeWidth="2" />
          <path d="M44 44h40" stroke="#bfd1eb" strokeWidth="5" />
          <path d="M44 61h66M44 77h31" stroke="#d8e4f4" strokeWidth="5" strokeDasharray="2 9" />
          <g transform="rotate(-28 122 77)" stroke="#186758" strokeWidth="7"><circle cx="134" cy="70" r="15" fill="#c6e9db" /><path d="M118 70H87m9 0v11m12-11v7" /></g>
        </>}
        {kind === 'devices' && <>
          <rect x="24" y="28" width="104" height="68" rx="10" fill="#fff" stroke="#9dbade" strokeWidth="2" />
          <rect x="33" y="37" width="86" height="44" rx="4" fill="#d9e8fb" />
          <path d="M64 96v10m-17 0h51" stroke="#607ca7" strokeWidth="4" />
          <rect x="113" y="52" width="39" height="60" rx="9" fill="#174e96" />
          <rect x="119" y="60" width="27" height="38" rx="4" fill="#e9f3ff" />
          <circle cx="132" cy="105" r="2" fill="#fff" />
          <path d="m61 59 8 8 16-18" stroke="#16705b" strokeWidth="5" />
        </>}
        {kind === 'sharing' && <>
          <rect x="27" y="37" width="115" height="64" rx="12" fill="#fff" stroke="#b6cbe8" strokeWidth="2" />
          <path d="m30 42 53 36 56-36" stroke="#7e9dc7" strokeWidth="3" />
          <rect x="101" y="20" width="42" height="42" rx="12" fill="#c8e9de" stroke="#91c9b6" strokeWidth="2" />
          <path d="M118 37v-4a5 5 0 0 1 10 0v4" stroke="#196654" strokeWidth="3" />
          <rect x="114" y="37" width="18" height="15" rx="4" fill="#196654" />
          <circle cx="142" cy="99" r="17" fill="#fff0cc" stroke="#d5b571" strokeWidth="2" />
          <path d="M142 89v11l7 4" stroke="#906518" strokeWidth="3" />
        </>}
        {kind === 'shield' && <>
          <rect x="27" y="41" width="44" height="48" rx="9" fill="#fff" stroke="#aec5e4" strokeWidth="2" />
          <path d="M39 56h20m-20 10h14" stroke="#aec5e4" strokeWidth="4" />
          <path d="m105 23 39 15v29c0 21-19 35-39 43-21-8-39-22-39-43V38z" fill="#d6e9ff" stroke="#6c95c6" strokeWidth="2" />
          <circle cx="105" cy="57" r="10" fill="#2864ad" /><path d="m101 65-4 16h16l-4-16" fill="#2864ad" />
          <circle cx="144" cy="101" r="9" fill="#bde2d4" />
        </>}
      </g>
      <path d="M154 28v8m-4-4h8M29 109v6m-3-3h6" stroke="#6388b2" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

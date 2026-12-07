import ProductPictogram, { type ProductPictogramKind } from './ProductPictogram';

export type OrganizationArtworkKind = ProductPictogramKind | 'team' | 'approval' | 'privileged' | 'offboarding' | 'invitation';

/** Organization drawings use the same ink, paper and washes as the personal vault. */
export function OrganizationArtwork({ kind, className = '' }: { kind: OrganizationArtworkKind; className?: string }) {
  if (!['team', 'approval', 'privileged', 'offboarding', 'invitation'].includes(kind)) {
    return <ProductPictogram kind={kind as ProductPictogramKind} className={className} />;
  }
  return <svg className={`zk-product-pictogram ${className}`} viewBox="0 0 72 72" fill="none" aria-hidden="true" focusable="false">
    <circle cx="36" cy="36" r="31" fill={kind === 'approval' ? '#FAF1DC' : kind === 'offboarding' ? '#FAECEB' : '#EAF2FA'} />
    <g stroke="#587DA7" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {kind === 'invitation' && <>
        <rect x="11" y="24" width="45" height="31" rx="5" fill="#fff" /><path d="m12 27 21 15 22-15" stroke="#91B1D6" />
        <rect x="25" y="14" width="24" height="20" rx="4" fill="#E4EFF8" /><path d="M31 21h12m-12 6h8" stroke="#88A9D1" />
        <circle cx="52" cy="49" r="12" fill="#DEEFE4" stroke="#76A38C" /><path d="M46 49h12m-5-5 5 5-5 5" stroke="#36735B" strokeWidth="2.2" />
      </>}
      {kind === 'team' && <>
        <rect x="12" y="19" width="39" height="36" rx="5" fill="#fff" /><path d="M12 27h39m-32-4h1m4 0h1" stroke="#ADC5DF" />
        <circle cx="27" cy="37" r="5" fill="#DAE9F8" /><path d="M18 50v-2a9 9 0 0 1 18 0v2" fill="#DAE9F8" />
        <circle cx="49" cy="38" r="6" fill="#D9ECE4" stroke="#6B9E8E" /><path d="M38 57v-5a11 11 0 0 1 22 0v5Z" fill="#D9ECE4" stroke="#6B9E8E" />
      </>}
      {kind === 'approval' && <>
        <rect x="18" y="15" width="34" height="44" rx="5" fill="#fff" /><rect x="27" y="12" width="16" height="7" rx="3" fill="#DFEAF7" />
        <path d="m25 29 2 2 4-5m4 3h9m-19 10h12m-12 8h9" stroke="#91B0D3" />
        <circle cx="50" cy="49" r="12" fill="#FAE7B4" stroke="#B99750" /><path d="M50 42v8l5 3" stroke="#886728" strokeWidth="2" />
      </>}
      {kind === 'privileged' && <>
        <rect x="15" y="16" width="34" height="42" rx="5" fill="#fff" /><circle cx="31" cy="30" r="6" fill="#DBE9F8" /><path d="M21 48v-2a10 10 0 0 1 20 0v2Z" fill="#DBE9F8" />
        <path d="m49 32 12 5v9c0 8-6 12-12 15-6-3-12-7-12-15v-9Z" fill="#D9ECE4" stroke="#70A48D" /><path d="m44 46 4 4 7-8" stroke="#28765B" strokeWidth="2.3" />
      </>}
      {kind === 'offboarding' && <>
        <rect x="16" y="14" width="33" height="43" rx="5" fill="#fff" /><circle cx="31" cy="29" r="6" fill="#DFEAF8" /><path d="M22 47v-2a9 9 0 0 1 18 0v2Z" fill="#DFEAF8" />
        <circle cx="50" cy="49" r="12" fill="#F3DEE1" stroke="#B77C85" /><path d="M43 49h13m-5-5 5 5-5 5" stroke="#955164" strokeWidth="2.2" />
      </>}
    </g>
  </svg>;
}

export function OrganizationTeamArtwork() {
  return <svg className="zk-org-team-art" viewBox="0 0 280 172" fill="none" aria-hidden="true" focusable="false">
    <path d="M35 144V65a35 35 0 0 1 35-35h125a46 46 0 0 1 46 46v68Z" fill="#DEEDE9" />
    <g stroke="#98B6C4" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M73 62h62m-64 62h65m54-36h40" strokeDasharray="4 5" />
      <rect x="102" y="38" width="89" height="109" rx="10" fill="#fff" stroke="#6384A9" /><rect x="112" y="49" width="68" height="83" rx="6" fill="#E2EDF9" />
      <circle cx="145" cy="90" r="21" fill="#fff" stroke="#6384A9" /><path d="M145 73v34m-17-17h34" stroke="#6384A9" /><circle cx="145" cy="90" r="5" fill="#6384A9" stroke="none" /><path d="M117 147v6m59-6v6" stroke="#6384A9" />
      <rect x="25" y="35" width="54" height="50" rx="8" fill="#fff" /><circle cx="52" cy="51" r="7" fill="#DCEAF8" stroke="#6384A9" /><path d="M40 74v-3a12 12 0 0 1 24 0v3Z" fill="#DCEAF8" stroke="#6384A9" />
      <rect x="43" y="100" width="43" height="43" rx="7" fill="#fff" /><circle cx="64.5" cy="114" r="6" fill="#E4EFE7" stroke="#78A38A" /><path d="M55 134v-2a9.5 9.5 0 0 1 19 0v2Z" fill="#E4EFE7" stroke="#78A38A" />
      <rect x="211" y="64" width="46" height="49" rx="8" fill="#fff" /><circle cx="234" cy="80" r="6.5" fill="#FAE9C1" stroke="#AD9562" /><path d="M224 103v-2a10 10 0 0 1 20 0v2Z" fill="#FAE9C1" stroke="#AD9562" />
      <circle cx="185" cy="129" r="19" fill="#D6EBDD" stroke="#78A891" /><path d="m176 129 6 6 12-13" stroke="#33795D" strokeWidth="3" />
      <path d="M23 153h236M201 27v8m-4-4h8M15 101v6m-3-3h6" />
    </g>
  </svg>;
}

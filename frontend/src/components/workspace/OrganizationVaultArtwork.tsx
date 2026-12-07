import type { ReactNode } from 'react';

export type VaultArtworkKind = 'library' | 'items' | 'settings' | 'keys' | 'governance' | 'permissions' | 'history';

// Each scene is drawn for the vault workspace; decorative and paired with a text label.
export function OrganizationVaultArtwork({ kind, className = '' }: { kind: VaultArtworkKind; className?: string }) {
  const scenes: Record<VaultArtworkKind, ReactNode> = {
    library: <>
      <circle cx="49" cy="49" r="40" fill="#e2efeb" stroke="none" />
      <path d="M19 76h66M24 76V28l7-7h37l7 7v48" fill="#fff" />
      <rect x="25" y="22" width="45" height="55" rx="6" fill="#f8fbff" />
      <rect x="31" y="29" width="32" height="39" rx="3" fill="#e6effc" />
      <circle cx="47" cy="48" r="10" fill="#fff" />
      <path d="M47 41v14m-7-7h14M30 77v4m34-4v4M22 36h5m-5 23h5" />
      <rect x="65" y="50" width="22" height="30" rx="4" fill="#c9e6dc" />
      <path d="M71 50v-5a5 5 0 0 1 10 0v5" stroke="#568e80" />
      <circle cx="76" cy="63" r="2" fill="#568e80" stroke="#568e80" />
      <path d="M76 65v5M77 27h7m-3.5-3.5v7" />
    </>,
    items: <>
      <circle cx="50" cy="49" r="40" fill="#e9edf9" stroke="none" />
      <path d="M20 75h65" />
      <rect x="25" y="22" width="44" height="53" rx="5" fill="#fff" transform="rotate(-8 47 48)" />
      <rect x="37" y="32" width="43" height="48" rx="5" fill="#e7effc" />
      <path d="M45 43h25M45 50h12M45 69h20" />
      <circle cx="49" cy="59" r="1.5" fill="#7294bd" /><circle cx="57" cy="59" r="1.5" fill="#7294bd" /><circle cx="65" cy="59" r="1.5" fill="#7294bd" />
      <rect x="16" y="51" width="30" height="20" rx="4" fill="#d5eae1" />
      <path d="m22 60 4 4 9-9" stroke="#568e80" />
      <path d="M76 22h8m-4-4v8" />
    </>,
    settings: <>
      <circle cx="49" cy="49" r="39" fill="#e6f0ed" stroke="none" />
      <rect x="22" y="25" width="53" height="49" rx="5" fill="#fff" />
      <path d="M22 37h53M29 31h2m5 0h2M32 48h34M32 59h34" />
      <circle cx="43" cy="48" r="4" fill="#c9e6dc" /><circle cx="58" cy="59" r="4" fill="#d8e5fb" />
      <path d="m68 63 7-4 7 4v8c0 7-7 11-7 11s-7-4-7-11z" fill="#e1eee9" stroke="#568e80" />
      <path d="m72 70 3 3 4-6" stroke="#568e80" />
    </>,
    keys: <>
      <circle cx="49" cy="50" r="40" fill="#f9efd9" stroke="none" />
      <rect x="52" y="24" width="24" height="49" rx="4" fill="#fff" />
      <path d="M59 33h10M59 40h10M59 60h10" />
      <circle cx="35" cy="37" r="14" fill="#fce5ac" stroke="#b99b55" />
      <circle cx="35" cy="35" r="5" fill="#fff" stroke="#b99b55" />
      <path d="M35 51v25h11v-8h-6v-7h6v-6" fill="#fce5ac" stroke="#b99b55" />
      <path d="M19 64c-6-18 2-36 17-43m-6-2 7 1-1 7M79 45c7 16-1 32-16 37m6 2-7-1 1-7" stroke="#568e80" />
    </>,
    governance: <>
      <circle cx="50" cy="50" r="40" fill="#eee9f6" stroke="none" />
      <path d="M29 22h32l10 10v45H29z" fill="#fff" />
      <path d="M61 22v11h10M37 40h24M37 48h24M37 56h12" />
      <path d="M20 73h39M25 77h33" />
      <path d="m64 52 17 7v10c0 8-17 16-17 16S47 77 47 69V59z" fill="#ddd3ee" stroke="#9786b3" />
      <path d="m57 67 5 5 9-11" stroke="#786690" />
      <path d="M19 29h7m-3.5-3.5v7" />
    </>,
    permissions: <>
      <circle cx="50" cy="49" r="40" fill="#e7eff8" stroke="none" />
      <rect x="16" y="28" width="31" height="39" rx="5" fill="#fff" />
      <circle cx="31.5" cy="40" r="5" fill="#d9e6f8" />
      <path d="M23 57v-4c0-8 17-8 17 0v4z" fill="#d9e6f8" />
      <path d="M47 47h10m0-18v37m0-37h11m-11 37h11" />
      <rect x="68" y="20" width="17" height="19" rx="3" fill="#d1e8df" />
      <rect x="68" y="57" width="17" height="19" rx="3" fill="#f6e7c5" />
      <path d="m72 29 3 3 6-6M72 65h9M74 70h5" />
      <path d="M26 78h10m-5-5v10" />
    </>,
    history: <>
      <circle cx="50" cy="50" r="40" fill="#e5efec" stroke="none" />
      <path d="M28 22v57" />
      <circle cx="28" cy="29" r="4" fill="#c5e2d9" /><circle cx="28" cy="49" r="4" fill="#d4e3f6" /><circle cx="28" cy="69" r="4" fill="#fff" />
      <path d="M39 26h31m-31 7h22M39 46h18M39 53h13M39 68h8" />
      <circle cx="69" cy="65" r="16" fill="#fff" />
      <path d="M69 55v11l7 4" stroke="#568e80" />
    </>,
  };
  return <svg className={`zk-vault-art ${className}`} viewBox="0 0 100 100" fill="none" stroke="#7898bc" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{scenes[kind]}</svg>;
}

import type { ReactNode } from 'react';

export type AccessArtworkKind =
  | 'members' | 'roles' | 'groups' | 'invites' | 'approvals'
  | 'offboarding' | 'granted' | 'denied' | 'empty' | 'restricted';

// Access has its own silhouettes. The palette and line weight match ZeroKey's
// illustration language; none of these drawings uses the shared pictograms.
const drawings: Record<AccessArtworkKind, { wash: string; drawing: ReactNode }> = {
  members: {
    wash: '#E8F0FA',
    drawing: <>
      <path d="M12 28c12-5 23-4 35 2 12-6 25-7 37-2v44c-12-5-25-4-37 2-12-6-23-7-35-2Z" fill="#fff" />
      <path d="M47 30v44M17 77c11-3 20-2 30 3 11-5 23-6 34-3" stroke="#9BB5D3" />
      <path d="M71 25v16l5-3 5 3V26" fill="#E7C98C" stroke="#B69B63" />
      <circle cx="29" cy="44" r="7" fill="#D6E5F6" />
      <path d="M19 62v-3a10 10 0 0 1 20 0v3Z" fill="#D6E5F6" />
      <circle cx="60" cy="46" r="4" fill="#DCECE3" stroke="#739E8B" />
      <path d="M55 55h19m-19 7h15M24 20h12" stroke="#A8BCD4" />
      <circle cx="81" cy="70" r="10" fill="#D8EBDF" stroke="#6C9D84" />
      <path d="M77 70h8m-4-4v8" stroke="#39735B" />
    </>,
  },
  roles: {
    wash: '#EDEBF6',
    drawing: <>
      <rect x="14" y="22" width="66" height="13" rx="5" fill="#fff" />
      <path d="M22 28h4m39 0h7" stroke="#ADB8D0" />
      <path d="M32 30v13m26-13v9" stroke="#647B9D" />
      <circle cx="32" cy="49" r="10" fill="#DCE8F6" />
      <circle cx="32" cy="49" r="3" fill="#fff" />
      <path d="M32 59v20h9v-6h-9m0-6h7" strokeWidth="3" />
      <path d="M50 42h16l4 5v22l-4 5H50l-4-5V47Z" fill="#E7DEEF" stroke="#9380A7" />
      <path d="M53 51h10m-10 7h7m-7 7h10" stroke="#A893B6" />
      <path d="M75 55h10v23H75" fill="#FAEDD2" stroke="#B69B65" />
      <path d="M79 61h3m-3 6h3m-3 6h3" stroke="#B69B65" />
    </>,
  },
  groups: {
    wash: '#E6F1EA',
    drawing: <>
      <path d="M48 45v12m0 0H24v8m24-8h24v8" stroke="#8FAFA0" strokeWidth="2.4" />
      <path d="m31 22 17-8 17 8v24H31Z" fill="#fff" />
      <path d="M38 26h7m6 0h7m-20 7h7m6 0h7" stroke="#9AB8D6" />
      <path d="M44 46V36h9v10" fill="#DCE8F6" />
      <rect x="9" y="63" width="32" height="21" rx="6" fill="#fff" />
      <rect x="55" y="63" width="32" height="21" rx="6" fill="#fff" stroke="#749C88" />
      <circle cx="20" cy="71" r="3.5" fill="#DCE8F6" />
      <path d="M14 80a6 6 0 0 1 12 0m4-10h5m-5 6h5" />
      <circle cx="66" cy="71" r="3.5" fill="#DEEBDF" stroke="#749C88" />
      <path d="M60 80a6 6 0 0 1 12 0m4-10h5m-5 6h5" stroke="#749C88" />
      <circle cx="48" cy="57" r="3" fill="#739B87" stroke="none" />
    </>,
  },
  invites: {
    wash: '#E9F0F9',
    drawing: <>
      <path d="M13 57h54l9 15v10H13Z" fill="#E0EBF7" />
      <path d="M13 57 6 72v10h70M7 72h21l5 6h17l5-6h20" fill="#fff" />
      <path d="m28 29 12-9 28 8-12 40-32-9Z" fill="#fff" transform="rotate(-8 46 44)" />
      <path d="m30 30 12 15 23-15M34 53l14 4" stroke="#96B3D4" />
      <path d="m56 19 29-9-9 28-7-12Z" fill="#DCEDE2" stroke="#6B9D86" />
      <path d="m69 26 16-16M53 34c-8 1-11 6-9 12" stroke="#8DB7A1" strokeDasharray="3 4" />
      <path d="M80 47v8m-4-4h8" stroke="#B8A16B" />
    </>,
  },
  approvals: {
    wash: '#FAF0DA',
    drawing: <>
      <path d="M17 28h40l10 10v42H17Z" fill="#fff" />
      <path d="M57 28v11h10M25 40h20m-20 9h14m-14 9h11m-11 9h13" stroke="#A2BBD6" />
      <ellipse cx="66" cy="22" rx="10" ry="9" fill="#DAEADF" stroke="#6B9D86" />
      <path d="M61 30v12l-9 5v8h28v-8l-9-5V30" fill="#DAEADF" stroke="#6B9D86" />
      <path d="M50 55h32v6H50Z" fill="#6E9583" stroke="#587E6C" />
      <ellipse cx="55" cy="71" rx="12" ry="7" fill="#E7F2E8" stroke="#7AA58C" strokeDasharray="2 3" />
      <path d="m49 71 4 3 8-7" stroke="#3D7B60" strokeWidth="2.4" />
      <path d="M79 68v8m-4-4h8" stroke="#C2AC78" />
    </>,
  },
  offboarding: {
    wash: '#F7E9E7',
    drawing: <>
      <path d="M16 80V18h34v62" fill="#fff" />
      <path d="m23 24 21 5v45l-21 6Z" fill="#E2EAF4" />
      <circle cx="37" cy="53" r="2" fill="#6784A9" stroke="none" />
      <path d="M11 81h74" stroke="#BDADAF" />
      <path d="M65 47V35c0-7 14-7 14 0v9" stroke="#AE8490" />
      <rect x="57" y="44" width="29" height="31" rx="5" fill="#fff" stroke="#B08088" />
      <path d="M65 51h13" stroke="#BC9CA2" />
      <circle cx="72" cy="62" r="6" fill="#F2DBDF" stroke="#AF7480" />
      <path d="M68 62h8M52 31l7-3m-7-4 4-5" stroke="#B1858C" />
    </>,
  },
  granted: {
    wash: '#E4F1E7',
    drawing: <>
      <path d="M19 42h16v34H19Z" fill="#fff" />
      <path d="M35 48h14V24c0-5 9-6 11 0l2 21h14c6 0 9 5 7 10l-7 21H35Z" fill="#D5E9DD" stroke="#6C9B83" />
      <path d="M20 68h7m42-50 5-5m2 17h8" stroke="#91B59E" />
    </>,
  },
  denied: {
    wash: '#F8E9EA',
    drawing: <>
      <path d="M22 16h40l11 11v51H22Z" fill="#fff" />
      <path d="M62 16v12h11M31 33h22m-22 9h13m-13 9h10" stroke="#A3BBD4" />
      <path d="m57 45 10-4 10 4 4 10-4 10-10 4-10-4-4-10Z" fill="#F2DADE" stroke="#B47B85" />
      <path d="m62 50 10 10m0-10L62 60" stroke="#A35F6E" strokeWidth="2.5" />
    </>,
  },
  empty: {
    wash: '#EFF2F7',
    drawing: <>
      <path d="M13 34V25h25l8 9h28v41H13Z" fill="#DFEAF6" />
      <path d="M13 43h67l-7 32H13Z" fill="#fff" />
      <path d="M23 59h18m-18 7h11" stroke="#B3C4D9" strokeDasharray="3 4" />
      <circle cx="65" cy="32" r="15" fill="#F8FBFD" stroke="#8DA8C6" />
      <path d="m76 43 10 10" stroke="#587DA7" strokeWidth="5" />
      <path d="M59 32h12" stroke="#ABBFD4" />
    </>,
  },
  restricted: {
    wash: '#F8EFDF',
    drawing: <>
      <path d="M19 49v31m56-31v31M13 80h12m44 0h12" strokeWidth="3" />
      <rect x="10" y="38" width="76" height="13" rx="4" fill="#fff" />
      <path d="m22 39-6 11m23-11-6 11m23-11-6 11m23-11-6 11" stroke="#D4B676" strokeWidth="5" />
      <path d="M39 26v-6a9 9 0 0 1 18 0v6" />
      <rect x="33" y="25" width="30" height="23" rx="5" fill="#E6ECF6" />
      <circle cx="48" cy="35" r="3" fill="#738BA9" stroke="none" />
      <path d="M48 37v4" />
    </>,
  },
};

/** Decorative artwork: all meaning and counts are provided by adjacent text. */
export function AccessArtwork({ kind, className = '' }: { kind: AccessArtworkKind; className?: string }) {
  const { wash, drawing } = drawings[kind];
  return (
    <svg className={`zk-product-pictogram zk-access-artwork ${className}`} data-access-art={kind} viewBox="0 0 96 96" fill="none" aria-hidden="true" focusable="false">
      <circle cx="48" cy="48" r="43" fill={wash} />
      <g stroke="#6584AA" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {drawing}
      </g>
    </svg>
  );
}

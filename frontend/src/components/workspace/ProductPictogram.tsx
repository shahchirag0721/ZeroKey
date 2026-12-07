import '@/styles/product-pictograms.css';

export type ProductPictogramKind = 'vault' | 'weak' | 'reuse' | 'monitor' | 'breach' | 'clear' | 'risk' | 'device' | 'session' | 'activity' | 'history' | 'passkey' | 'platform' | 'autofill' | 'connection' | 'backup' | 'folder';

/** Small editorial pictograms: shared palette, a distinct drawing for each job. */
export default function ProductPictogram({ kind, className = '' }: { kind: ProductPictogramKind; className?: string }) {
  const warm = kind === 'risk' || kind === 'weak';
  const rose = kind === 'breach';
  const green = kind === 'clear' || kind === 'connection';
  return <svg viewBox="0 0 72 72" className={`zk-product-pictogram ${className}`} data-kind={kind} fill="none" aria-hidden="true" focusable="false">
    <circle cx="36" cy="36" r="31" fill={warm ? '#FAF1DC' : rose ? '#FAECEB' : green ? '#E6F2EC' : '#EAF2FA'} />
    <g stroke="#587DA7" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {kind === 'vault' && <><rect x="17" y="16" width="37" height="42" rx="5" fill="#fff" /><rect x="22" y="21" width="27" height="30" rx="3" fill="#DCEAF9" /><circle cx="35.5" cy="36" r="8" fill="#fff" /><path d="M35.5 28v16m-8-8h16M23 57v4m25-4v4" /><circle cx="35.5" cy="36" r="2" fill="#173B63" stroke="none" /></>}
      {kind === 'weak' && <><rect x="16" y="21" width="34" height="32" rx="5" fill="#fff" /><path d="M22 30h17m-17 9h11" stroke="#ADC5DF" /><path d="m42 28 16 28H26l16-28Z" fill="#F8DFA0" stroke="#AE8641" /><path d="M42 38v8m0 4v1" stroke="#86611F" strokeWidth="2.5" /></>}
      {kind === 'reuse' && <><rect x="13" y="15" width="32" height="33" rx="5" fill="#fff" /><rect x="27" y="28" width="32" height="32" rx="5" fill="#E4EDF9" /><path d="M20 25h17m-4 13h18m-18 8h12" stroke="#96B4D8" /><path d="M18 53c-5-4-6-10-4-16m-3 2 3-3 3 3M54 22c3 2 5 6 5 9m-3-2 3 3 3-3" stroke="#217E70" /></>}
      {kind === 'monitor' && <><rect x="16" y="18" width="41" height="30" rx="5" fill="#fff" /><path d="m18 22 18 13 19-13M22 53h21" stroke="#8CAED1" /><circle cx="51" cy="50" r="11" fill="#DCEFF0" stroke="#6AAFA6" /><path d="M51 42v8l5 3" stroke="#247569" /></>}
      {kind === 'breach' && <><path d="m29 14 16 6v15c0 10-8 17-16 21-8-4-16-11-16-21V20l16-6Z" fill="#fff" /><path d="M29 24v11m0 6v1" stroke="#B86166" strokeWidth="2.6" /><circle cx="48" cy="44" r="11" fill="#F1DBDE" stroke="#B47780" /><path d="m56 52 7 8" stroke="#8C4F60" strokeWidth="4" /></>}
      {kind === 'clear' && <><rect x="19" y="15" width="33" height="43" rx="5" fill="#fff" /><path d="M26 25h18m-18 8h12" stroke="#B2C7DE" /><circle cx="46" cy="47" r="13" fill="#D1EADD" stroke="#77AD94" /><path d="m39 47 5 5 9-10" stroke="#246F53" strokeWidth="2.5" /></>}
      {kind === 'risk' && <><path d="m36 14 21 8v14c0 12-10 21-21 26-11-5-21-14-21-26V22l21-8Z" fill="#FFFCF3" stroke="#BEA16B" /><circle cx="36" cy="35" r="10" fill="#FAE6AC" stroke="#BF9848" /><path d="M36 29v7m0 4v1" stroke="#8A651F" strokeWidth="2.4" /></>}
      {kind === 'device' && <><rect x="11" y="17" width="42" height="30" rx="4" fill="#fff" /><path d="M16 22h31v18H16z" fill="#DCEBF9" stroke="none" /><path d="M25 47v7m-10 1h30" /><rect x="44" y="33" width="17" height="28" rx="4" fill="#fff" /><path d="M49 38h7v15h-7z" fill="#D4EAE6" stroke="none" /><path d="M51 56h3" /></>}
      {kind === 'session' && <><rect x="13" y="19" width="43" height="30" rx="4" fill="#fff" /><path d="M13 27h43M19 23h1m4 0h1M25 49v7m-9 0h31" /><path d="m48 37 12 5v8c0 7-6 11-12 14-6-3-12-7-12-14v-8l12-5Z" fill="#DDECE5" stroke="#7BAC97" /><path d="m43 49 4 4 6-7" stroke="#297354" /></>}
      {kind === 'activity' && <><rect x="17" y="13" width="38" height="46" rx="5" fill="#fff" /><path d="M24 23h17m-17 8h11m-11 8h17m-17 8h11" stroke="#ACC4DF" /><path d="m35 42 6-8 5 13 5-7h10" stroke="#268977" strokeWidth="2.4" /></>}
      {kind === 'history' && <><path d="M19 22A23 23 0 1 1 14 43" fill="#fff" /><path d="M18 13v11H8" /><circle cx="37" cy="36" r="17" fill="#E4EEF9" stroke="#ADC5DF" /><path d="M37 24v13l9 5" stroke="#234E7D" strokeWidth="2.5" /></>}
      {kind === 'passkey' && <><rect x="17" y="12" width="29" height="46" rx="6" fill="#fff" /><path d="M26 17h10m-8 35h7" stroke="#B2C7DE" /><circle cx="48" cy="38" r="11" fill="#D1E9E1" stroke="#5A9B88" /><circle cx="48" cy="38" r="4" stroke="#24715D" /><path d="M40 46 29 57m0 0v5h5m0-10 4 4" stroke="#24715D" strokeWidth="3" /></>}
      {kind === 'platform' && <><rect x="16" y="17" width="40" height="30" rx="4" fill="#fff" /><path d="m16 47-6 9h52l-6-9" fill="#DBE9F8" /><path d="M28 37v-5a8 8 0 0 1 16 0v4m-11 7v-11a3 3 0 0 1 6 0v8m-16-4v-4a13 13 0 0 1 26 0" stroke="#2D7D76" /></>}
      {kind === 'autofill' && <><rect x="12" y="16" width="46" height="38" rx="5" fill="#fff" /><path d="M12 25h46M19 21h1m5 0h1" /><rect x="20" y="32" width="28" height="8" rx="2" fill="#E4EFFB" stroke="#B3CAE5" /><rect x="30" y="39" width="32" height="18" rx="4" fill="#E3F0E9" stroke="#8FBBA5" /><path d="m38 48 3 3 6-7m4 4h5" stroke="#357D61" /></>}
      {kind === 'connection' && <><path d="m36 13 21 8v15c0 12-10 20-21 25-11-5-21-13-21-25V21l21-8Z" fill="#fff" stroke="#87B29B" /><rect x="26" y="32" width="20" height="15" rx="4" fill="#D9EDE1" stroke="#589577" /><path d="M30 32v-5a6 6 0 0 1 12 0v5m-6 6v4" stroke="#286C50" /></>}
      {kind === 'backup' && <><path d="M19 13h24l10 11v35H19V13Z" fill="#fff" /><path d="M43 13v12h10M26 32h12m-12 7h8" stroke="#ACC4DF" /><circle cx="46" cy="47" r="9" fill="#DFEDE6" stroke="#7BAA97" /><path d="m40 53-8 8m3-3 3 3" stroke="#347760" strokeWidth="3" /></>}
      {kind === 'folder' && <><path d="M13 22h17l5 6h24v28H13V22Z" fill="#fff" /><path d="M12 34h50l-6 23H16l-4-23Z" fill="#E3EDF9" /><path d="M21 42h13" stroke="#90AFD5" /></>}
    </g>
  </svg>;
}

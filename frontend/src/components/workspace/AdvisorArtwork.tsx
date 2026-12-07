export type AdvisorArtKind = 'desk' | 'weak' | 'reused' | 'pwned' | '2fa' | 'breach' | 'scan';

/** Editorial drawings made for the Advisor, separate from workspace status icons. */
export default function AdvisorArtwork({ kind }: { kind: AdvisorArtKind }) {
  if (kind === 'desk') return <svg className="zk-advisor-desk" viewBox="0 0 360 250" fill="none" aria-hidden="true" focusable="false">
    <path d="M39 201V85c0-30 25-55 55-55h152c39 0 70 31 70 70v101H39Z" fill="#E8E6F5" />
    <path d="M66 55h53v52H66z" fill="#F9F6EF" /><path d="m75 91 10-13 10 5 15-18" stroke="#8B85AC" strokeWidth="3" />
    <g className="zk-advisor-floating-sheet"><rect x="230" y="23" width="77" height="90" rx="8" fill="#fff" stroke="#9B96BC" strokeWidth="2" /><path d="M245 41h30m-30 12h45m-45 12h21" stroke="#C0BCD5" strokeWidth="4" strokeLinecap="round" /><circle cx="283" cy="91" r="18" fill="#DAEBDF" stroke="#76A58F" strokeWidth="2" /><path d="m275 91 6 6 10-12" stroke="#33775F" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></g>
    <path d="M86 183h66c8 0 14 6 14 14v3H86v-17Z" fill="#AAA8CC" /><path d="M96 200v37m60-37v37" stroke="#6C688F" strokeWidth="5" strokeLinecap="round" />
    <path d="M94 113c-14 14-14 45-8 70l51 7 26-34-17-41-52-2Z" fill="#718EB6" stroke="#3E608A" strokeWidth="2" />
    <path d="m105 182 32 3 24 17-12 27-12-4 9-19-30-7-13-9Z" fill="#45517E" />
    <path d="M98 180h30l47 12c5 1 8 5 8 10v28h-14v-25l-46-3-25-10v-12Z" fill="#343F6A" />
    <path d="m138 225 12 3 6 4h8c3 0 5 3 5 6h-30l-3-5 2-8ZM169 229h14l4 3h12c4 0 6 3 6 6h-36v-9Z" fill="#252F50" />
    <path d="M105 79c-1-15 27-26 41-5l-1 32-20 14-20-10V79Z" fill="#E8B79A" stroke="#BD8972" strokeWidth="1.5" /><path d="M104 102c-12-5-17-20-10-32 6-15 28-20 43-10 7 4 10 12 10 18-13 4-22 0-28-7 2 15-7 17-10 25l-5 6Z" fill="#303B62" /><path d="M136 86h1m-2 14c-5 2-9 0-11-3" stroke="#70514B" strokeWidth="2" strokeLinecap="round" /><path d="m143 87 5 7h-7" stroke="#BD8972" strokeWidth="1.5" />
    <path d="m135 135 17 28 39-13 4 11-48 19c-8 1-21-20-25-29" fill="#8EAAD0" stroke="#3E608A" strokeWidth="2" /><path d="m190 151 11-8 12 3-5 7-13 8" fill="#E8B79A" stroke="#BD8972" strokeWidth="1.5" />
    <path d="M155 180h151m-134 1-6 57m123-57 6 57" stroke="#766C84" strokeWidth="5" strokeLinecap="round" />
    <path d="m204 139 51-6-11 42h-52l12-36Z" fill="#FBFCFF" stroke="#7985AB" strokeWidth="2" /><path d="M190 175h65" stroke="#7985AB" strokeWidth="4" strokeLinecap="round" /><circle cx="228" cy="155" r="5" fill="#C8D7E9" />
    <path d="M281 160h13v17h-13z" fill="#D9AD80" /><path d="M287 160v-26m0 16c-16 0-19-13-16-14 8-2 13 5 16 14Zm0-7c1-14 9-20 13-15 4 5-4 12-13 15Z" fill="#78A28E" stroke="#5C8975" strokeWidth="2" />
    <path d="M44 239h272" stroke="#C4CAD7" strokeWidth="2" strokeLinecap="round" />
  </svg>;
  return <svg className="zk-advisor-guide-art" data-art={kind} viewBox="0 0 140 150" fill="none" aria-hidden="true" focusable="false">
    <g strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {kind === 'weak' && <><path d="M25 115V36h83v79H25Z" fill="#fff" stroke="#9C89B6" /><path d="M36 49h35M36 62h23" stroke="#C4B2D9" /><rect x="15" y="76" width="113" height="26" rx="13" fill="#E2D6EE" stroke="#9273AE" /><path d="M30 88h1m12 0h1m12 0h1m12 0h1" stroke="#755091" strokeWidth="5" /><path d="m86 89 9 8 17-18" stroke="#6E5587" strokeWidth="4" /></>}
      {kind === 'reused' && <><rect x="12" y="32" width="74" height="58" rx="7" fill="#fff" stroke="#6D9DAB" /><rect x="53" y="70" width="74" height="58" rx="7" fill="#D8ECEE" stroke="#6D9DAB" /><path d="M27 47h38m-38 14h23m58 32H74m35 14H87" stroke="#90B8BF" /><path d="m83 42 8 1 9 8m-2 6 7-2 1-8M47 113l-9-1-8-8m2-6-8 3-1 8" stroke="#377689" strokeWidth="3" /></>}
      {kind === 'pwned' && <><path d="M26 24h58l26 25v77H26V24Z" fill="#fff" stroke="#AF8287" /><path d="M84 24v26h26M41 43h23m-23 14h23m-23 14h36" stroke="#C9A4A8" /><path d="m89 72 31 50H59l30-50Z" fill="#F2D9C6" stroke="#AF795D" /><path d="M89 91v13m0 8v1" stroke="#975C48" strokeWidth="4" /></>}
      {kind === '2fa' && <><rect x="29" y="19" width="60" height="115" rx="11" fill="#fff" stroke="#789C7F" /><path d="M49 27h20m-18 98h15" stroke="#A2BD9D" /><rect x="41" y="58" width="82" height="36" rx="8" fill="#D7E9CD" stroke="#83A679" /><path d="m58 73 5 7 11-13m12 9h21" stroke="#4D7950" strokeWidth="3" /></>}
      {kind === 'breach' && <><circle cx="69" cy="76" r="48" fill="#fff" stroke="#7B9DBF" /><circle cx="69" cy="76" r="33" stroke="#BED0E4" /><circle cx="69" cy="76" r="17" stroke="#BED0E4" /><path d="m69 76 28-35M21 76h16m64 0h16M69 28v15m0 67v14" stroke="#7B9DBF" /><circle cx="89" cy="53" r="6" fill="#739DAF" /><circle cx="47" cy="94" r="5" fill="#B0CADB" /><path d="m104 109 18 19" stroke="#456F98" strokeWidth="6" /></>}
      {kind === 'scan' && <><rect x="29" y="22" width="78" height="109" rx="6" fill="#fff" stroke="#A2987A" /><path d="M45 45h46m-46 17h30m-30 17h38m-38 18h26" stroke="#CEC4A7" /><path d="M16 69h103" stroke="#6D8F8B" strokeWidth="4" /><path d="m94 107 8 8 19-22" stroke="#6D8F8B" strokeWidth="4" /></>}
    </g>
  </svg>;
}

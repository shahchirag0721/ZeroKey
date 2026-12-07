import type { TravelModePreset } from '@/lib/travelModeState';

/** A luggage vignette and four individual packing drawings, used only by Travel Mode. */
export default function TravelArtwork({ kind = 'journey' }: { kind?: TravelModePreset | 'journey' }) {
  if (kind === 'journey') return <svg viewBox="0 0 360 270" className="zk-travel-journey" fill="none" aria-hidden="true" focusable="false">
    <path d="M28 201V87c0-34 26-62 61-62h148c51 0 93 42 93 94v82H28Z" fill="#E2EBE4" />
    <path d="M41 87c39-41 81 8 124-11 42-18 58-55 122-32" stroke="#91AAA0" strokeWidth="2" strokeDasharray="5 7" />
    <g className="zk-travel-plane"><path d="m281 33 32 10-29 9 4-9-7-10Z" fill="#FCFCF5" stroke="#6E9385" strokeWidth="2" /><path d="m288 43 25 0" stroke="#6E9385" strokeWidth="1.5" /></g>
    <path d="M53 234h260" stroke="#B8CBBF" strokeWidth="2" strokeLinecap="round" />
    <path d="M103 91V75c0-8 6-13 13-13h31c7 0 13 5 13 13v16" stroke="#577C74" strokeWidth="8" /><path d="M110 90V76c0-3 2-6 6-6h31c4 0 6 3 6 6v14" stroke="#BAD2C8" strokeWidth="4" />
    <rect x="72" y="86" width="125" height="137" rx="19" fill="#7DA79D" stroke="#426D65" strokeWidth="2.5" /><path d="M94 100v106m82-106v106" stroke="#BAD2C8" strokeWidth="5" strokeLinecap="round" /><rect x="112" y="130" width="47" height="55" rx="7" fill="#DAE9DE" stroke="#527E70" strokeWidth="2" /><path d="m127 155 7 7 14-17" stroke="#527E70" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /><circle cx="96" cy="227" r="7" fill="#355E56" /><circle cx="175" cy="227" r="7" fill="#355E56" />
    <g transform="rotate(9 243 155)"><rect x="193" y="111" width="91" height="116" rx="9" fill="#F9F1DC" stroke="#B09D73" strokeWidth="2" /><circle cx="239" cy="153" r="24" stroke="#B6A678" strokeWidth="2" /><ellipse cx="239" cy="153" rx="11" ry="24" stroke="#B6A678" strokeWidth="2" /><path d="M215 153h48m-67 49h58m-44 10h30" stroke="#B6A678" strokeWidth="2" /></g>
    <g transform="rotate(-12 216 107)"><rect x="173" y="75" width="109" height="51" rx="5" fill="#fff" stroke="#B2BBC6" strokeWidth="2" /><path d="M248 76v49" stroke="#B2BBC6" strokeDasharray="3 4" /><path d="M184 92h47m-47 11h25" stroke="#A6B9C9" strokeWidth="3" strokeLinecap="round" /><path d="M258 85v31m5-31v31m5-31v31" stroke="#7E94AA" strokeWidth="2" /></g>
    <path d="M310 188v39m0-12c-16-3-19-15-14-17 6-1 13 7 14 17Zm0-13c1-13 9-20 13-16 4 6-4 13-13 16Z" fill="#9EBAA8" stroke="#6E9580" strokeWidth="2" />
  </svg>;
  return <svg viewBox="0 0 84 84" className="zk-travel-packing-art" data-packing={kind} fill="none" aria-hidden="true" focusable="false"><g strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {kind === 'minimal' && <><path d="M32 21v-5h20v5" stroke="#8E9E83" /><rect x="21" y="23" width="43" height="48" rx="13" fill="#E3E9D7" stroke="#849571" /><path d="M26 32h33m-30 9h28v22H29V41Z" fill="#F9FAF2" stroke="#9DAC8D" /><path d="M35 49h16m-9 0v7" stroke="#849571" /></>}
    {kind === 'work' && <><path d="M31 29V18h23v11" stroke="#879AB5" /><rect x="13" y="29" width="59" height="41" rx="6" fill="#DEE7F5" stroke="#8398B6" /><path d="M13 45c20 9 39 9 59 0" stroke="#8398B6" /><rect x="36" y="43" width="12" height="12" rx="2" fill="#F8FBFF" stroke="#8398B6" /></>}
    {kind === 'finance' && <><rect x="14" y="24" width="56" height="40" rx="6" fill="#EFE2D4" stroke="#AB8C71" /><path d="M14 35h56" stroke="#AB8C71" strokeWidth="6" /><path d="M24 53h17" stroke="#AB8C71" /><path d="m49 51 22 22m0-22L49 73" stroke="#8D735E" strokeWidth="3" /></>}
    {kind === 'custom' && <><rect x="20" y="17" width="45" height="56" rx="5" fill="#E6E0EF" stroke="#9884AC" /><path d="M31 12h24v11H31V12Z" fill="#F9F6FC" stroke="#9884AC" /><path d="M43 38h12M43 51h12m-12 12h12m-27-26 3 3 5-6m-8 16 3 3 5-6" stroke="#9884AC" /><rect x="28" y="59" width="6" height="6" stroke="#9884AC" /></>}
  </g></svg>;
}

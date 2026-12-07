import { Check, Circle, Info } from 'lucide-react';
import '@/styles/auth-enrollment.css';

/** Code-native artwork in ZeroKey's existing flat editorial illustration system. */
export function EnrollmentArtwork({ kind }: { kind: 'authenticator' | 'prepare' | 'recovery' }) {
  return <svg className="zk-enrollment-art" viewBox="0 0 280 190" fill="none" aria-hidden="true" focusable="false" data-scene={kind}>
    {kind === 'authenticator' && <>
      <rect x="28" y="38" width="219" height="129" rx="64" fill="#E0EFE8" />
      <rect x="93" y="15" width="89" height="156" rx="15" fill="#fff" stroke="#69998A" strokeWidth="2.5" />
      <path d="M124 24h28m-24 137h19" stroke="#AAC8BD" strokeWidth="3" strokeLinecap="round" />
      <rect x="105" y="42" width="65" height="73" rx="8" fill="#EDF6F1" />
      <path d="m138 51 18 7v16c0 12-9 22-18 26-9-4-18-14-18-26V58l18-7Z" fill="#ACD6C3" stroke="#59927B" strokeWidth="2" />
      <path d="m128 74 7 7 13-15" stroke="#246750" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <g className="zk-enrollment-float"><rect x="42" y="116" width="116" height="35" rx="8" fill="#fff" stroke="#91B2A6" strokeWidth="2" />{[58,75,92,109,126,143].map(x=><circle key={x} cx={x} cy="134" r="3.5" fill="#477E69" />)}</g>
      <circle cx="207" cy="89" r="24" fill="#FFFAEE" stroke="#D5B879" strokeWidth="2" /><path d="M207 75v15l10 6" stroke="#A18145" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M62 56v10m-5-5h10m165 74v8m-4-4h8" stroke="#8AAFA0" strokeWidth="2" />
    </>}
    {kind === 'prepare' && <>
      <path d="M24 158V80c0-42 44-64 94-47 61-28 129 1 129 58v67H24Z" fill="#E1ECF9" />
      <rect x="71" y="32" width="119" height="131" rx="13" fill="#fff" stroke="#759AC0" strokeWidth="2.5" />
      <rect x="82" y="45" width="97" height="97" rx="7" fill="#D1E1F4" stroke="#ABC5E0" strokeWidth="2" />
      <circle cx="130" cy="94" r="26" fill="#F7FAFE" stroke="#7196BB" strokeWidth="2.5" /><path d="M130 68v52m-26-26h52" stroke="#A6BDDA" strokeWidth="2" /><circle cx="130" cy="94" r="9" fill="#537FAB" />
      <path d="M90 162v9m81-9v9" stroke="#527FA7" strokeWidth="5" strokeLinecap="round" />
      <g className="zk-enrollment-float"><rect x="163" y="105" width="71" height="51" rx="8" fill="#FFF6DF" stroke="#CAB074" strokeWidth="2" /><circle cx="187" cy="130" r="9" stroke="#9C793B" strokeWidth="3" /><path d="M196 130h24m-8 0v7m6-7v5" stroke="#9C793B" strokeWidth="3" strokeLinecap="round" /></g>
      <rect x="38" y="80" width="27" height="39" rx="6" fill="#E4F1EB" stroke="#7AA68F" strokeWidth="2" /><path d="m44 99 5 5 10-11" stroke="#397458" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </>}
    {kind === 'recovery' && <>
      <rect x="24" y="46" width="229" height="124" rx="61" fill="#F4E8CD" />
      <g transform="rotate(-8 120 90)"><rect x="71" y="24" width="116" height="128" rx="9" fill="#fff" stroke="#B6A16D" strokeWidth="2" /><path d="M91 45h50m-50 14h70m-70 14h35" stroke="#D5C6A5" strokeWidth="4" strokeLinecap="round" /></g>
      <path d="M53 90h155a8 8 0 0 1 8 8v63H45V98a8 8 0 0 1 8-8Z" fill="#E8D9B5" stroke="#B6A16D" strokeWidth="2" /><path d="m48 94 82 53 82-53" stroke="#B6A16D" strokeWidth="2" />
      <g className="zk-enrollment-float"><circle cx="206" cy="140" r="30" fill="#D8ECE3" stroke="#82B49D" strokeWidth="2" /><path d="M196 138v-8a10 10 0 0 1 20 0v8" stroke="#427B64" strokeWidth="3" /><rect x="190" y="137" width="32" height="23" rx="5" fill="#81B49C" /><path d="M206 145v7" stroke="#fff" strokeWidth="3" strokeLinecap="round" /></g>
      <path d="M226 49v10m-5-5h10M36 78v8m-4-4h8" stroke="#BDA776" strokeWidth="2" />
    </>}
  </svg>;
}

export function CodeReadiness({ value }: { value: string }) {
  const length = Math.min(6, value.replace(/\D/g, '').length);
  return <div className="zk-code-readiness"><div aria-hidden="true">{Array.from({length:6},(_,i)=><i key={i} data-filled={i<length} />)}</div><span>{length}/6 digits entered · not yet verified</span></div>;
}

export function PassphraseReadiness({ score, label, requirements = [], warning }: {
  score: number; label: string; requirements?: {met:boolean;text:string}[]; warning?:string;
}) {
  const value = Number.isFinite(score) ? Math.max(0,Math.min(100,score)) : 0;
  return <div className="zk-passphrase-readiness" data-tone={value>=75?'good':value>=50?'fair':'weak'}>
    <div><strong>{label}</strong><span>Local strength estimate</span></div>
    <div className="zk-strength-track" role="meter" aria-label="Passphrase strength estimate" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={label}><span style={{width:`${value}%`}} /></div>
    <details><summary>Passphrase checks <span>{requirements.filter(item=>item.met).length}/{requirements.length}</span></summary><ul>{requirements.map(item=><li key={item.text} data-met={item.met}>{item.met?<Check size={13}/>:<Circle size={12}/>}<span>{item.text}</span></li>)}</ul></details>
    {warning && <p className="zk-enrollment-warning"><Info size={14}/>{warning}</p>}
  </div>;
}

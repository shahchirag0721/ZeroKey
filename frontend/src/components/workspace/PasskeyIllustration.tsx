/** An original device-and-key drawing used only by the Passkeys workspace. */
export default function PasskeyIllustration() {
  return <svg viewBox="0 0 280 190" className="zk-passkey-illustration" fill="none" aria-hidden="true" focusable="false">
    <ellipse cx="139" cy="101" rx="113" ry="77" fill="#E3EEF9" />
    <circle cx="230" cy="49" r="16" fill="#D2EADF" />
    <g strokeLinecap="round" strokeLinejoin="round">
      <rect x="47" y="38" width="135" height="98" rx="10" fill="#fff" stroke="#A7C0DE" strokeWidth="2" />
      <path d="M47 59h135" stroke="#C6D8EB" strokeWidth="2" /><circle cx="59" cy="49" r="2" fill="#8BAACA" /><circle cx="68" cy="49" r="2" fill="#8BAACA" />
      <path d="M91 136v12m-20 7h81" stroke="#7496BD" strokeWidth="5" />
      <path d="M94 110V92a20 20 0 0 1 40 0v12m-32 17V92a12 12 0 0 1 24 0v22m-16 11V92a4 4 0 0 1 8 0v27m-32-17v-10" stroke="#347E83" strokeWidth="3" />
      <rect x="167" y="63" width="60" height="98" rx="12" fill="#fff" stroke="#819FBF" strokeWidth="2" /><path d="M187 71h19m-15 81h12" stroke="#A7C0DE" strokeWidth="2" />
      <circle cx="199" cy="103" r="15" fill="#D7EBE1" stroke="#82B69F" strokeWidth="2" /><circle cx="199" cy="103" r="5" stroke="#2C745A" strokeWidth="3" /><path d="m189 114-11 12v7h7m-2-12 5 5" stroke="#2C745A" strokeWidth="4" />
      <path d="M36 147h7m-3-4v7M241 120h7m-3-4v7" stroke="#8BAACA" strokeWidth="2" />
    </g>
  </svg>;
}

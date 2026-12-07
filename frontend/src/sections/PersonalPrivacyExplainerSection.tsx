import { Check, ShieldCheck, Heart, Lock } from 'lucide-react';

export default function PersonalPrivacyExplainerSection() {
  const whatsInside = [
    {
      title: 'Unlimited Passwords & Accounts',
      desc: 'Store all your web logins, streaming accounts, and app credentials encrypted with zero storage limits.',
    },
    {
      title: 'Digital Wallet & Credit Cards',
      desc: 'Autofill credit cards, CVVs, billing addresses, and passports safely without storing them in browser plaintext.',
    },
    {
      title: 'Passkeys & Biometric Touch ID',
      desc: 'Sign in to Google, Apple, and supported websites using Touch ID, Face ID, or hardware security keys.',
    },
    {
      title: 'Watchtower Dark Web Scanner',
      desc: 'Breach-monitoring checks alert you if your email or passwords appear in known data breaches.',
    },
    {
      title: 'Encrypted Confidential Notes',
      desc: 'Keep Wi-Fi passwords, PINs, tax records, and medical records encrypted in your private vault.',
    },
    {
      title: 'Emergency Family Access',
      desc: 'Designate trusted family members for emergency recovery so accounts are never lost in unforeseen events.',
    },
  ];

  return (
    <section className="bg-[#F8FAFC] py-20 px-6 border-b border-gray-200 text-[#1A1A1A]">
      <div className="max-w-[1248px] mx-auto space-y-20">
        {/* Row 1: Smiling Girl Photo + Individual Privacy Explainer */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          {/* Left Column: AI Photo of Smiling Girl using Phone */}
          <div className="lg:col-span-6 order-2 lg:order-1">
            <div className="rounded-3xl overflow-hidden shadow-2xl border border-gray-200 aspect-[3/2] bg-gray-100 relative group">
              <img
                src="/girl-phone.jpg"
                alt="Smiling woman effortlessly managing personal vault"
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute bottom-4 left-4 bg-white/90 backdrop-blur-md px-4 py-2 rounded-2xl text-xs font-bold text-[#0F172A] border border-white/40 shadow-lg flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>100% Client-Side Decryption</span>
              </div>
            </div>
          </div>

          {/* Right Column: Explainer Text */}
          <div className="lg:col-span-6 space-y-6 order-1 lg:order-2">
            <span className="text-xs font-bold text-[#145FE4] uppercase tracking-widest bg-blue-50 px-3.5 py-1 rounded-full border border-blue-200">
              INDIVIDUAL PRIVACY &amp; FREEDOM
            </span>

            <h2 className="text-3xl sm:text-5xl font-bold tracking-tight text-[#0F172A] leading-tight">
              Total digital peace of mind in your pocket
            </h2>

            <p className="text-base text-gray-600 font-normal leading-relaxed">
              Never worry about forgotten passwords or typing complex credentials again. ZeroKey autofills logins and credit cards seamlessly on your phone, tablet, and laptop with biometric Touch ID or Face ID unlock.
            </p>

            <div className="space-y-3 pt-2">
              <div className="flex items-center gap-3 text-sm font-semibold text-gray-800">
                <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
                <span>1-Click automatic login autofill on Chrome, Safari, iOS &amp; Android</span>
              </div>
              <div className="flex items-center gap-3 text-sm font-semibold text-gray-800">
                <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
                <span>Zero cloud password storage — master key never leaves your device</span>
              </div>
            </div>
          </div>
        </div>

        {/* Row 2: Father & Son Family Photo + Family Protection Explainer */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          {/* Left Column: Explainer Text */}
          <div className="lg:col-span-6 space-y-6">
            <span className="text-xs font-bold text-purple-600 uppercase tracking-widest bg-purple-50 px-3.5 py-1 rounded-full border border-purple-200">
              FAMILY PROTECTION &amp; RECOVERY
            </span>

            <h2 className="text-3xl sm:text-5xl font-bold tracking-tight text-[#0F172A] leading-tight">
              Protect your household and digital legacy
            </h2>

            <p className="text-base text-gray-600 font-normal leading-relaxed">
              Share Wi-Fi passwords, streaming accounts, and family bills safely with loved ones. ZeroKey Family gives up to 6 members their own private vaults plus a shared household vault for stress-free living.
            </p>

            <div className="space-y-3 pt-2">
              <div className="flex items-center gap-3 text-sm font-semibold text-gray-800">
                <div className="w-5 h-5 rounded-full bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
                  <Heart className="w-3.5 h-3.5 fill-purple-600 stroke-none" />
                </div>
                <span>Private individual vaults for up to 6 family members</span>
              </div>
              <div className="flex items-center gap-3 text-sm font-semibold text-gray-800">
                <div className="w-5 h-5 rounded-full bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
                  <Lock className="w-3.5 h-3.5 stroke-[2]" />
                </div>
                <span>Digital Inheritance emergency recovery kit for trusted contacts</span>
              </div>
            </div>
          </div>

          {/* Right Column: AI Photo of Father Lifting Son */}
          <div className="lg:col-span-6">
            <div className="rounded-3xl overflow-hidden shadow-2xl border border-gray-200 aspect-[3/2] bg-gray-100 relative group">
              <img
                src="/family-father-son.jpg"
                alt="Happy father holding son on shoulders"
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute bottom-4 right-4 bg-white/90 backdrop-blur-md px-4 py-2 rounded-2xl text-xs font-bold text-[#0F172A] border border-white/40 shadow-lg flex items-center gap-2">
                <Heart className="w-4 h-4 text-purple-600 fill-purple-600" />
                <span>ZeroKey Family Protection</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Feature Grid: What's Inside ZeroKey Personal */}
        <div className="pt-8 border-t border-gray-200/80">
          <div className="text-center mb-12">
            <h3 className="text-3xl font-bold text-[#0F172A] tracking-tight mb-2">
              What's inside your ZeroKey Personal Vault?
            </h3>
            <p className="text-sm text-gray-600">All your digital credentials organized in one encrypted application</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {whatsInside.map((item, idx) => (
              <div key={idx} className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm space-y-2">
                <h4 className="font-bold text-base text-[#0F172A] flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#145FE4]"></span>
                  {item.title}
                </h4>
                <p className="text-xs text-gray-600 leading-relaxed font-normal">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

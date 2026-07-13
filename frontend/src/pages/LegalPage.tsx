type LegalPageProps = {
  variant: 'terms' | 'privacy';
};

const LEGAL_CONTENT = {
  terms: {
    eyebrow: 'Terms of Service',
    title: 'ZeroKey Terms of Service',
    updatedAt: 'April 8, 2026',
    intro:
      'These terms describe the acceptable use of ZeroKey and the responsibilities that apply when you create or use an account.',
    sections: [
      {
        title: 'Account Responsibility',
        paragraphs: [
          'You are responsible for the accuracy of your account information and for keeping your master passphrase, recovery kit, and trusted devices secure.',
          'You must not attempt to misuse the service, bypass security controls, interfere with other users, or test production defenses without authorization.',
        ],
      },
      {
        title: 'Security Model',
        paragraphs: [
          'ZeroKey is designed around client-side secret derivation and encrypted vault storage, but you remain responsible for protecting your local device and saved recovery material.',
          'Loss of your master passphrase or recovery kit can permanently impact account recovery depending on your configured protections.',
        ],
      },
      {
        title: 'Service Use',
        paragraphs: [
          'The service may suspend or limit access for abuse, fraud, security events, or policy violations.',
          'Features, limits, and availability may change as the product evolves or as security controls are tightened.',
        ],
      },
    ],
  },
  privacy: {
    eyebrow: 'Privacy Notice',
    title: 'ZeroKey Privacy Notice',
    updatedAt: 'April 8, 2026',
    intro:
      'This notice explains what operational data ZeroKey processes to run the product and how that differs from encrypted vault content.',
    sections: [
      {
        title: 'Data We Process',
        paragraphs: [
          'ZeroKey processes account, session, device, and security-event data needed for authentication, recovery, fraud prevention, and product operation.',
          'Vault content is designed to remain encrypted at rest, and sensitive secrets are intended to be derived or decrypted only in trusted client flows.',
        ],
      },
      {
        title: 'Security and Retention',
        paragraphs: [
          'Operational logs and security records may be retained for audit, abuse prevention, and recovery workflows.',
          'Retention periods can vary by feature, incident response needs, or legal and compliance obligations.',
        ],
      },
      {
        title: 'User Choices',
        paragraphs: [
          'You can manage account settings, device sessions, recovery posture, and deletion-related controls from the product when available.',
          'If you schedule account deletion, access can be restricted during the grace window according to product policy.',
        ],
      },
    ],
  },
} as const;

export default function LegalPage({ variant }: LegalPageProps) {
  const content = LEGAL_CONTENT[variant];

  return (
    <div className="min-h-screen bg-[#040914] text-white">
      <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="overflow-hidden rounded-[2rem] border border-white/10 bg-[#070e1d]/90 shadow-[0_30px_70px_-30px_rgba(8,145,178,0.35)]">
          <div className="border-b border-white/10 bg-[radial-gradient(circle_at_top,rgba(34,211,238,0.12),transparent_55%)] px-6 py-10 sm:px-10">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-300">{content.eyebrow}</p>
            <h1 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-5xl">{content.title}</h1>
            <p className="mt-4 max-w-3xl text-sm leading-relaxed text-slate-300 sm:text-base">{content.intro}</p>
            <p className="mt-4 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              Updated {content.updatedAt}
            </p>
          </div>

          <div className="space-y-8 px-6 py-8 sm:px-10 sm:py-10">
            {content.sections.map((section) => (
              <section key={section.title} className="rounded-2xl border border-white/8 bg-white/[0.02] p-5 sm:p-6">
                <h2 className="text-xl font-bold text-white">{section.title}</h2>
                <div className="mt-4 space-y-4">
                  {section.paragraphs.map((paragraph) => (
                    <p key={paragraph} className="text-sm leading-relaxed text-slate-300 sm:text-[15px]">
                      {paragraph}
                    </p>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

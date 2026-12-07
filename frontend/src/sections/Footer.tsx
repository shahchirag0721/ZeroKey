import { Link } from 'react-router-dom';
import { ArrowUpRight, KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';

const footerLinks = {
  Product: [
    { label: 'Encrypted vault', href: '/features/password-vault' },
    { label: 'Passkey sign-in', href: '/features/passkeys' },
    { label: 'Secure sharing', href: '/features/secure-sharing' },
    { label: 'Emergency access', href: '/features/emergency-access' },
  ],
  Security: [
    { label: 'Security overview', href: '/features/security-overview' },
    { label: 'Zero-knowledge model', href: '/features/zero-knowledge' },
    { label: 'Argon2id derivation', href: '/features/argon2id-kdf' },
    { label: 'Device controls', href: '/features/device-security' },
  ],
  Resources: [
    { label: 'Documentation', href: '/docs' },
    { label: 'Security architecture', href: '/docs/technical-whitepaper-code-verified' },
    { label: 'Pricing', href: '/#pricing' },
    { label: 'Talk to sales', href: '/sales' },
  ],
  Legal: [
    { label: 'Privacy', href: '/privacy' },
    { label: 'Terms', href: '/terms' },
    { label: 'Contact', href: '/contact' },
  ],
};

export default function Footer() {
  return (
    <footer className="border-t border-white/10 bg-[#050B14] px-6 py-14 text-white/65 sm:py-16">
      <div className="mx-auto max-w-[1248px]">
        <div className="grid gap-12 lg:grid-cols-[1.25fr_3fr]">
          <div>
            <Link to="/" className="inline-flex items-center gap-3 text-white">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#145FE4] shadow-[0_10px_26px_rgba(20,95,228,0.3)]">
                <KeyRound className="h-5 w-5" />
              </span>
              <span className="text-xl font-black tracking-tight">ZeroKey</span>
            </Link>
            <p className="mt-5 max-w-sm text-sm font-medium leading-relaxed text-white/50">
              A client-side encrypted web vault for personal credentials, secure sharing, and organization access controls.
            </p>
            <Link
              to="/docs/technical-whitepaper-code-verified"
              className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-sky-300 transition-colors hover:text-white"
            >
              Read how encryption works
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
            {Object.entries(footerLinks).map(([category, links]) => (
              <div key={category}>
                <h3 className="text-xs font-black uppercase tracking-[0.16em] text-white">{category}</h3>
                <ul className="mt-5 space-y-3.5">
                  {links.map((link) => (
                    <li key={link.label}>
                      <Link to={link.href} className="text-sm font-medium transition-colors hover:text-white">
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-5 border-t border-white/10 pt-7 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-white/40">© {new Date().getFullYear()} ZeroKey. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-bold text-white/55">
            <span className="inline-flex items-center gap-2">
              <span className="zk-status-pulse h-2 w-2 rounded-full bg-emerald-400" />
              Ciphertext-first vault design
            </span>
            <span className="inline-flex items-center gap-2">
              <LockKeyhole className="h-3.5 w-3.5 text-sky-300" />
              Client-side unlock
            </span>
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="h-3.5 w-3.5 text-sky-300" />
              Step-up protected actions
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}

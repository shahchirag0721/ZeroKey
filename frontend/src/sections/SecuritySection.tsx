import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Fingerprint, LockKeyhole, ServerCog, ShieldCheck } from 'lucide-react';

const securityControls = [
  'Client-side encryption before sync',
  'Argon2id key derivation',
  'AES-256-GCM protected vault values',
  'Ciphertext-first server storage',
];

const pipeline = [
  {
    icon: Fingerprint,
    title: 'You unlock locally',
    subtitle: 'Biometric or master passphrase',
  },
  {
    icon: LockKeyhole,
    title: 'Keys derive on device',
    subtitle: 'Argon2id hardens the vault key',
  },
  {
    icon: ShieldCheck,
    title: 'Vault fields encrypt',
    subtitle: 'AES-256-GCM protects sensitive values',
  },
  {
    icon: ServerCog,
    title: 'Only ciphertext syncs',
    subtitle: 'Servers store encrypted records and verifier material',
  },
];

export default function SecuritySection() {
  return (
    <section id="security" className="bg-[#08111F] py-20 px-6 text-white">
      <div className="max-w-[1248px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
        <div className="lg:col-span-6">
          <p className="text-xs font-bold uppercase tracking-widest text-sky-300">
            ZERO-KNOWLEDGE ARCHITECTURE
          </p>
          <h2 className="mt-4 text-4xl md:text-5xl font-light tracking-tight leading-tight">
            Your vault locks before it leaves your browser
          </h2>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-white/78">
            ZeroKey encrypts sensitive vault values on the client with keys derived through Argon2id. The server handles encrypted records and verifier material, not your plaintext vault secrets.
          </p>

          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            {securityControls.map((control, index) => (
              <div
                key={control}
                className="zk-panel-in flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 px-4 py-3"
                style={{ animationDelay: `${index * 80}ms` }}
              >
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-300" />
                <span className="text-sm font-semibold text-white/88">{control}</span>
              </div>
            ))}
          </div>

          <div className="mt-9 flex flex-col sm:flex-row items-center gap-3">
            <Link
              to="/signup"
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-white px-7 py-3.5 font-bold text-[#08111F] transition-colors hover:bg-sky-50"
            >
              Get started free
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/docs/technical-whitepaper-code-verified"
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-white/20 px-7 py-3.5 font-bold text-white transition-colors hover:bg-white/10"
            >
              Read security architecture
              <ShieldCheck className="h-4 w-4" />
            </Link>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="zk-soft-float rounded-lg border border-white/12 bg-white/[0.04] p-4 shadow-[0_30px_90px_rgba(0,0,0,0.35)]">
            <div className="rounded-lg border border-white/10 bg-[#0E1B2C]">
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
                <div>
                  <p className="text-sm font-bold text-white">Encryption pipeline</p>
                  <p className="text-xs text-white/55">What happens before anything syncs</p>
                </div>
                <span className="rounded-md bg-emerald-400/12 px-2.5 py-1 text-xs font-bold text-emerald-300">
                  Code-backed
                </span>
              </div>

              <div className="grid gap-4 p-5">
                {pipeline.map((item, index) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.title} className="zk-panel-in rounded-lg border border-white/10 bg-white/[0.06] p-4" style={{ animationDelay: `${index * 100}ms` }}>
                      <div className="flex items-center gap-4">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-white text-[#145FE4]">
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white">{item.title}</p>
                          <p className="text-xs text-white/55">{item.subtitle}</p>
                        </div>
                        <span className="ml-auto text-xs font-bold text-white/38">0{index + 1}</span>
                      </div>
                    </div>
                  );
                })}

                <div className="grid grid-cols-3 divide-x divide-white/10 overflow-hidden rounded-lg border border-white/10 bg-[#08111F]">
                  <div className="p-4">
                    <p className="text-2xl font-semibold">0</p>
                    <p className="mt-1 text-[11px] leading-snug text-white/55">Staff can decrypt</p>
                  </div>
                  <div className="p-4">
                    <p className="text-2xl font-semibold">256</p>
                    <p className="mt-1 text-[11px] leading-snug text-white/55">Bit encryption</p>
                  </div>
                  <div className="p-4">
                    <p className="text-2xl font-semibold">GCM</p>
                    <p className="mt-1 text-[11px] leading-snug text-white/55">Authenticated mode</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

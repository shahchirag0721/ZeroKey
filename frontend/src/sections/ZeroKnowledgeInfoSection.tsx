import { useEffect, useRef } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Database, KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';

gsap.registerPlugin(ScrollTrigger);

const infoCards = [
  {
    icon: LockKeyhole,
    title: 'Vault Lock Lifecycle',
    description:
      'When the vault is unlocked, a runtime decryption key is active in memory. On lock, that key is cleared immediately.',
    points: ['Locked state: passwords hidden', 'Unlocked state: passwords readable on device'],
    color: 'from-blue-500 to-cyan-500',
  },
  {
    icon: Database,
    title: 'Server Storage Model',
    description:
      'The backend stores vault records, but password values remain encrypted ciphertext.',
    points: ['Stored: encryptedPassword + iv', 'Also stored: title, username, url, notes'],
    color: 'from-cyan-500 to-teal-500',
  },
  {
    icon: KeyRound,
    title: 'Client-Side Key Derivation',
    description:
      'Vault and auth secrets are derived on the client with an Argon2id-based flow before vault operations.',
    points: ['Argon2id-derived vault key', 'Derived auth secret used for backend login'],
    color: 'from-indigo-500 to-blue-500',
  },
  {
    icon: ShieldCheck,
    title: 'Operational Security',
    description:
      'After lock or logout, vault data cannot be decrypted until the user unlocks again.',
    points: ['Session unlock flag cleared on lock', 'Protected API access with JWT auth'],
    color: 'from-emerald-500 to-green-500',
  },
];

export default function ZeroKnowledgeInfoSection() {
  const sectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.zk-info-card',
        { y: 40, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.7,
          stagger: 0.12,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: sectionRef.current,
            start: 'top 75%',
            toggleActions: 'play none none none',
          },
        }
      );
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  return (
    <section id="zero-knowledge" ref={sectionRef} className="relative py-24 lg:py-28 overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-b from-background via-slate-900/30 to-background" />

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-14">
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-white mb-4">
            Inside <span className="text-gradient">ZeroKey Architecture</span>
          </h2>
          <p className="text-lg text-muted-foreground max-w-3xl mx-auto">
            A clear box-by-box view of what gets encrypted, what gets stored, and how unlock behavior works.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8">
          {infoCards.map((card) => (
            <div key={card.title} className="zk-info-card p-6 lg:p-7 rounded-2xl glass border border-white/10">
              <div
                className={`w-12 h-12 rounded-xl bg-gradient-to-br ${card.color} flex items-center justify-center mb-5`}
              >
                <card.icon className="w-6 h-6 text-white" />
              </div>
              <h3 className="text-xl font-bold text-white mb-2">{card.title}</h3>
              <p className="text-muted-foreground leading-relaxed mb-4">{card.description}</p>
              <div className="space-y-2">
                {card.points.map((point) => (
                  <p key={point} className="text-sm text-slate-300">
                    - {point}
                  </p>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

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
  },
  {
    icon: Database,
    title: 'Server Storage Model',
    description:
      'The backend stores vault records, but password values remain encrypted ciphertext.',
    points: ['Stored: encryptedPassword + iv', 'Also stored: title, username, url, notes'],
  },
  {
    icon: KeyRound,
    title: 'Client-Side Key Derivation',
    description:
      'Vault and auth secrets are derived on the client with an Argon2id-based flow before vault operations.',
    points: ['Argon2id-derived vault key', 'Derived auth secret used for backend login'],
  },
  {
    icon: ShieldCheck,
    title: 'Operational Security',
    description:
      'After lock or logout, vault data cannot be decrypted until the user unlocks again.',
    points: ['Session unlock flag cleared on lock', 'Protected API access with JWT auth'],
  },
];

export default function ZeroKnowledgeInfoSection() {
  const sectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.zk-info-card',
        { y: 30, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.6,
          stagger: 0.1,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: sectionRef.current,
            start: 'top 80%',
            toggleActions: 'play none none none',
          },
        }
      );
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  return (
    <section id="zero-knowledge" ref={sectionRef} className="py-20 px-6 bg-white overflow-hidden">
      <div className="max-w-[1248px] mx-auto">
        <div className="mb-14 text-center md:text-left">
          <p className="text-xs text-[#145FE4] uppercase tracking-wider font-semibold mb-4">ARCHITECTURE</p>
          <h2 className="text-4xl md:text-5xl font-light tracking-tight text-[#1A1A1A] mb-4">
            Inside ZeroKey Architecture
          </h2>
          <p className="text-lg text-[#3D3D3D] max-w-3xl">
            A clear box-by-box view of what gets encrypted, what gets stored, and how unlock behavior works.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8">
          {infoCards.map((card) => (
            <div key={card.title} className="zk-info-card bg-[#F5F5F5] p-8 rounded-2xl border border-gray-200 hover:-translate-y-1 transition-transform duration-300">
              <div
                className="w-12 h-12 rounded-full bg-[#145FE4]/10 text-[#145FE4] flex items-center justify-center mb-5"
              >
                <card.icon className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-semibold text-[#1A1A1A] mb-3">{card.title}</h3>
              <p className="text-sm text-[#3D3D3D] leading-relaxed mb-5">{card.description}</p>
              <ul className="space-y-2">
                {card.points.map((point) => (
                  <li key={point} className="text-xs text-[#3D3D3D]/80 flex items-center before:content-[''] before:w-1 before:h-1 before:bg-[#145FE4] before:rounded-full before:mr-2">
                    {point}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

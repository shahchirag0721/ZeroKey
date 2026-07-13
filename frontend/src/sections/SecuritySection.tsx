import { useEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Shield, Lock, EyeOff, Fingerprint, Server, Key } from 'lucide-react';

gsap.registerPlugin(ScrollTrigger);

const securityFeatures = [
  {
    icon: Lock,
    title: 'AES-256 Encryption',
    description: 'Military-grade encryption used by governments and banks worldwide.',
  },
  {
    icon: EyeOff,
    title: 'Zero-Knowledge Architecture',
    description: 'We can\'t see your passwords. Only you have the key to your vault.',
  },
  {
    icon: Fingerprint,
    title: 'Two-Factor Authentication',
    description: 'Add an extra layer of security with TOTP, SMS, or hardware keys.',
  },
  {
    icon: Server,
    title: 'Secure Data Centers',
    description: 'Your data is stored in SOC 2 Type II certified facilities.',
  },
  {
    icon: Key,
    title: 'Argon2id Key Derivation',
    description: 'Memory-hard Argon2id derivation hardens keys against brute-force attacks.',
  },
];

export default function SecuritySection() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const shieldRef = useRef<HTMLDivElement>(null);
  const shardsRef = useRef<(HTMLDivElement | null)[]>([]);
  const [isHovered, setIsHovered] = useState(false);

  useEffect(() => {
    const ctx = gsap.context(() => {
      // Shield assembly animation
      gsap.fromTo(
        shieldRef.current,
        { scale: 0, opacity: 0 },
        {
          scale: 1,
          opacity: 1,
          duration: 1,
          ease: 'elastic.out(1, 0.5)',
          scrollTrigger: {
            trigger: sectionRef.current,
            start: 'top 70%',
            toggleActions: 'play none none none',
          },
        }
      );

      // Shards rotation
      shardsRef.current.forEach((shard, index) => {
        if (!shard) return;
        gsap.to(shard, {
          rotation: 360,
          duration: 20 + index * 5,
          repeat: -1,
          ease: 'none',
        });
      });
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  // Hover effect - shards disperse
  useEffect(() => {
    shardsRef.current.forEach((shard, index) => {
      if (!shard) return;
      const angle = (index / 6) * Math.PI * 2;
      const distance = isHovered ? 30 : 0;

      gsap.to(shard, {
        x: Math.cos(angle) * distance,
        y: Math.sin(angle) * distance,
        duration: 0.5,
        ease: 'power2.out',
      });
    });
  }, [isHovered]);

  return (
    <section
      id="security"
      ref={sectionRef}
      className="relative py-24 lg:py-32 overflow-hidden"
    >
      {/* Background */}
      <div className="absolute inset-0">
        <div className="absolute top-0 left-1/4 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl" />
        <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-cyan-500/10 rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid lg:grid-cols-2 gap-12 lg:gap-20 items-center">
          {/* Left: Shield Animation */}
          <div className="flex justify-center">
            <div
              ref={shieldRef}
              className="relative w-64 h-64 lg:w-80 lg:h-80 cursor-pointer"
              onMouseEnter={() => setIsHovered(true)}
              onMouseLeave={() => setIsHovered(false)}
            >
              {/* Shield Shards */}
              {[...Array(6)].map((_, i) => (
                <div
                  key={i}
                  ref={(el) => { shardsRef.current[i] = el; }}
                  className="absolute top-1/2 left-1/2 w-16 h-16 -ml-8 -mt-8"
                  style={{
                    transform: `rotate(${i * 60}deg) translateY(-80px)`,
                  }}
                >
                  <div className="w-full h-full rounded-lg bg-gradient-to-br from-blue-500/40 to-cyan-500/40 backdrop-blur-sm border border-white/20" />
                </div>
              ))}

              {/* Central Shield */}
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="relative w-40 h-40 lg:w-48 lg:h-48">
                  {/* Shield Background */}
                  <div className="absolute inset-0 rounded-3xl bg-gradient-to-br from-blue-600 to-cyan-600 opacity-20 blur-xl animate-pulse" />

                  {/* Shield Icon */}
                  <div className="relative w-full h-full rounded-3xl bg-gradient-to-br from-blue-600 to-cyan-600 flex items-center justify-center">
                    <Shield className="w-20 h-20 lg:w-24 lg:h-24 text-white" />
                  </div>

                  {/* Lock Badge */}
                  <div className="absolute -bottom-2 -right-2 w-12 h-12 rounded-full bg-green-500 flex items-center justify-center border-4 border-background">
                    <Lock className="w-6 h-6 text-white" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Content */}
          <div>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-white mb-6">
              Bank-Level <span className="text-gradient">Security</span>
            </h2>
            <p className="text-lg text-muted-foreground mb-8">
              Your security is our top priority. We employ the same encryption standards used by banks and governments worldwide.
            </p>

            {/* Security Features */}
            <div className="space-y-4">
              {securityFeatures.map((feature, index) => (
                <div
                  key={index}
                  className="flex items-start gap-4 p-4 rounded-xl glass border border-white/5 hover:border-white/10 transition-colors group"
                >
                  <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-blue-500/20 to-cyan-500/20 flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                    <feature.icon className="w-5 h-5 text-cyan-400" />
                  </div>
                  <div>
                    <h4 className="text-white font-semibold mb-1">{feature.title}</h4>
                    <p className="text-sm text-muted-foreground">{feature.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

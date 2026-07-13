import { useEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Shield, Sparkles, Share2, Key, Fingerprint, Globe } from 'lucide-react';

gsap.registerPlugin(ScrollTrigger);

const features = [
  {
    icon: Shield,
    title: 'Password Vault',
    description: 'Store all your passwords in one secure place. Access them instantly with military-grade encryption.',
    color: 'from-blue-500 to-blue-600',
    glowColor: 'shadow-blue-500/30',
  },
  {
    icon: Sparkles,
    title: 'Password Generator',
    description: 'Create unbreakable passwords with our advanced generator. Customize length, symbols, and complexity.',
    color: 'from-cyan-500 to-cyan-600',
    glowColor: 'shadow-cyan-500/30',
  },
  {
    icon: Share2,
    title: 'Secure Sharing',
    description: 'Share passwords securely with family and team members. Control access with granular permissions.',
    color: 'from-purple-500 to-purple-600',
    glowColor: 'shadow-purple-500/30',
  },
  {
    icon: Key,
    title: 'Passkey Support',
    description: 'Embrace the future with passkey authentication. No more passwords to remember or type.',
    color: 'from-green-500 to-green-600',
    glowColor: 'shadow-green-500/30',
  },
  {
    icon: Fingerprint,
    title: 'Biometric Unlock',
    description: 'Access your vault instantly with Face ID, Touch ID, or fingerprint authentication.',
    color: 'from-orange-500 to-orange-600',
    glowColor: 'shadow-orange-500/30',
  },
  {
    icon: Globe,
    title: 'Cross-Platform',
    description: 'Sync across all devices seamlessly. Available on iOS, Android, Windows, macOS, and browsers.',
    color: 'from-pink-500 to-pink-600',
    glowColor: 'shadow-pink-500/30',
  },
];

export default function FeaturesSection() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const cardsRef = useRef<(HTMLDivElement | null)[]>([]);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      cardsRef.current.forEach((card, index) => {
        if (!card) return;
        gsap.fromTo(
          card,
          { rotateY: 90, opacity: 0 },
          {
            rotateY: 0,
            opacity: 1,
            duration: 0.8,
            ease: 'power3.out',
            scrollTrigger: {
              trigger: card,
              start: 'top 85%',
              toggleActions: 'play none none none',
            },
            delay: index * 0.1,
          }
        );
      });
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>, index: number) => {
    const card = cardsRef.current[index];
    if (!card) return;

    const rect = card.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    const rotateX = (y - centerY) / 10;
    const rotateY = (centerX - x) / 10;

    gsap.to(card, {
      rotateX: -rotateX,
      rotateY: rotateY,
      duration: 0.3,
      ease: 'power2.out',
    });
  };

  const handleMouseLeave = (index: number) => {
    const card = cardsRef.current[index];
    if (!card) return;

    gsap.to(card, {
      rotateX: 0,
      rotateY: 0,
      duration: 0.5,
      ease: 'elastic.out(1, 0.5)',
    });
    setHoveredIndex(null);
  };

  return (
    <section
      id="features"
      ref={sectionRef}
      className="relative py-24 lg:py-32 overflow-hidden"
    >
      {/* Background */}
      <div className="absolute inset-0 bg-gradient-to-b from-background via-slate-900/50 to-background" />

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="text-center mb-16">
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-white mb-4">
            Everything You Need to{' '}
            <span className="text-gradient">Stay Secure</span>
          </h2>
          <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
            Powerful features designed to protect your digital identity while making password management effortless.
          </p>
        </div>

        {/* Features Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8">
          {features.map((feature, index) => (
            <div
              key={index}
              ref={(el) => { cardsRef.current[index] = el; }}
              className="relative group"
              style={{ perspective: '1000px', transformStyle: 'preserve-3d' }}
              onMouseMove={(e) => handleMouseMove(e, index)}
              onMouseLeave={() => handleMouseLeave(index)}
            >
              <div
                className={`relative p-6 lg:p-8 rounded-2xl glass border border-white/10 transition-all duration-300 ${
                  hoveredIndex === index ? `shadow-2xl ${feature.glowColor}` : ''
                }`}
                style={{ transformStyle: 'preserve-3d' }}
              >
                {/* Glow Effect */}
                <div
                  className={`absolute inset-0 rounded-2xl bg-gradient-to-br ${feature.color} opacity-0 group-hover:opacity-10 transition-opacity duration-300`}
                />

                {/* Icon */}
                <div
                  className={`w-14 h-14 rounded-xl bg-gradient-to-br ${feature.color} flex items-center justify-center mb-6 group-hover:scale-110 group-hover:rotate-6 transition-all duration-300`}
                  style={{ transform: 'translateZ(20px)' }}
                >
                  <feature.icon className="w-7 h-7 text-white" />
                </div>

                {/* Content */}
                <h3
                  className="text-xl font-bold text-white mb-3"
                  style={{ transform: 'translateZ(10px)' }}
                >
                  {feature.title}
                </h3>
                <p
                  className="text-muted-foreground leading-relaxed"
                  style={{ transform: 'translateZ(5px)' }}
                >
                  {feature.description}
                </p>

                {/* Hover Border Glow */}
                <div className="absolute inset-0 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none">
                  <div
                    className={`absolute inset-0 rounded-2xl bg-gradient-to-r ${feature.color} opacity-20 blur-xl`}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

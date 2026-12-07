import { useEffect, useRef } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { UserPlus, Lock, Globe, Check } from 'lucide-react';

gsap.registerPlugin(ScrollTrigger);

const steps = [
  {
    icon: UserPlus,
    title: 'Create Your Vault',
    description: 'Sign up in seconds with your email. Set up your master password - the only password you\'ll ever need to remember.',
    features: ['Email verification', 'Master password setup', '2FA configuration'],
  },
  {
    icon: Lock,
    title: 'Add Your Passwords',
    description: 'Import existing passwords or add new ones from the web dashboard.',
    features: ['Bulk import', 'Browser extension', 'Auto-save passwords'],
  },
  {
    icon: Globe,
    title: 'Access Anywhere',
    description: 'Your vault syncs across all devices. Access your passwords on mobile, desktop, or web - anytime, anywhere.',
    features: ['Cross-platform sync', 'Offline access', 'Secure cloud backup'],
  },
];

export default function HowItWorksSection() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const stepsRef = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const ctx = gsap.context(() => {
      stepsRef.current.forEach((step) => {
        if (!step) return;
        gsap.fromTo(
          step,
          { opacity: 0, y: 30 },
          {
            opacity: 1,
            y: 0,
            duration: 0.8,
            ease: 'power2.out',
            scrollTrigger: {
              trigger: step,
              start: 'top 85%',
              toggleActions: 'play none none none',
            },
          }
        );
      });
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  return (
    <section id="how-it-works" ref={sectionRef} className="bg-[#F5F5F5] py-20 px-6">
      <div className="max-w-[1248px] mx-auto">
        <h2 className="text-5xl font-light tracking-tight text-[#1A1A1A] text-center mb-16">
          How ZeroKey Works
        </h2>

        <div className="space-y-24">
          {steps.map((step, index) => {
            const isReversed = index % 2 !== 0;

            return (
              <div
                key={index}
                ref={(el) => { stepsRef.current[index] = el; }}
                className={`grid grid-cols-1 md:grid-cols-2 gap-12 items-center`}
              >
                {/* Text Content */}
                <div className={`flex flex-col items-start ${isReversed ? 'md:order-2' : 'md:order-1'}`}>
                  <div className="bg-[#145FE4] text-white w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold mb-6">
                    {index + 1}
                  </div>
                  <h3 className="text-2xl sm:text-3xl font-normal text-[#1A1A1A] mb-4">
                    {step.title}
                  </h3>
                  <p className="text-base text-[#3D3D3D] leading-relaxed mb-8">
                    {step.description}
                  </p>
                  <ul className="space-y-3">
                    {step.features.map((feature, fIndex) => (
                      <li key={fIndex} className="flex items-center gap-3 text-sm text-[#3D3D3D]">
                        <Check className="w-5 h-5 text-[#145FE4] flex-shrink-0" />
                        {feature}
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Illustration Placeholder */}
                <div className={`w-full aspect-video bg-white rounded-2xl p-8 shadow-sm border border-gray-200 flex items-center justify-center ${isReversed ? 'md:order-1' : 'md:order-2'}`}>
                  <step.icon className="w-20 h-20 text-gray-200" strokeWidth={1} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

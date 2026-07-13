import { useState, useEffect, useRef } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Plus, Minus } from 'lucide-react';

gsap.registerPlugin(ScrollTrigger);

const faqs = [
  {
    question: 'How secure is ZeroKey?',
    answer: 'ZeroKey uses strong vault encryption and a zero-knowledge design approach. Sensitive vault values are handled through encrypted flows, and dashboard security modules are built to help you detect and fix risky credentials quickly.',
  },
  {
    question: 'What happens if I forget my master password?',
    answer: 'Use your configured recovery flow and emergency access safeguards. Recovery and reset paths are protected and should be executed from trusted devices. Keep your recovery material and trusted contact settings updated before you need them.',
  },
  {
    question: 'Can I import passwords from other managers?',
    answer: 'Yes. ZeroKey includes import/export workflow in dashboard so you can migrate from previous managers and structured files. Imported rows are normalized before appearing in your vault views.',
  },
  {
    question: 'Is there a free plan?',
    answer: 'Yes, our free plan includes unlimited passwords, secure notes, password generator, browser extension, and mobile app access. It\'s perfect for individual users who want basic password management.',
  },
  {
    question: 'How does the family plan work?',
    answer: 'The family plan includes up to 6 members. Each member gets their own private vault, plus you can create shared vaults for family credentials like Netflix, WiFi passwords, etc. The plan owner can manage members and permissions.',
  },
  {
    question: 'Do you offer business/enterprise plans?',
    answer: 'Current product is heavily focused on personal/family security workflows. Business-oriented capabilities can be layered on top with dedicated admin, role, and SSO modules as the roadmap expands.',
  },
  {
    question: 'What platforms are supported?',
    answer: 'ZeroKey is designed around cross-device account access patterns with web-first dashboard workflows. Device/session visibility and security actions are available in the app to manage trusted usage.',
  },
  {
    question: 'How do I cancel my subscription?',
    answer: 'You can cancel anytime from your account settings. After cancellation, you\'ll continue to have access until the end of your billing period. Your data remains accessible on the free plan.',
  },
  {
    question: 'What is the difference between login and unlock?',
    answer: 'Login authenticates your account session. Unlock is a separate vault state. You may be logged in but still locked until unlock flow is completed.',
  },
  {
    question: 'How does passkey login work in ZeroKey?',
    answer: 'Passkey sign-in uses browser/device credential APIs and server-side verification flow. It can be used as a stronger authentication path on supported devices.',
  },
  {
    question: 'Can I share passwords securely with someone else?',
    answer: 'Yes. Use the Secret Sharing module for controlled encrypted sharing. Share lifecycle supports expiry and protected open behavior so you can reduce long-term exposure.',
  },
  {
    question: 'How does Emergency Access work?',
    answer: 'Emergency Access supports request, approval/decline, wait-window behavior, and controlled release pattern. It is built for continuity while keeping account safety controls in place.',
  },
  {
    question: 'What is Watchtower in ZeroKey?',
    answer: 'Watchtower is the security report module that analyzes weak, reused, and potentially compromised password patterns and provides action items to remediate them.',
  },
  {
    question: 'What does Breach Monitor show?',
    answer: 'Breach Monitor provides exposure signals and works with Watchtower/security pages so you can move quickly from alert to credential updates.',
  },
  {
    question: 'Can I export security reports?',
    answer: 'Yes. Security report export supports protected document output so users can keep audit-style evidence of current vault posture.',
  },
  {
    question: 'How do device controls improve security?',
    answer: 'Device controls let you review active/trusted sessions and revoke unknown ones. Activity timeline and device module together improve operational account safety.',
  },
  {
    question: 'Is account deletion immediate?',
    answer: 'Deletion flow includes deliberate confirmation and scheduled safeguards to reduce accidental irreversible actions. Pending state protections help prevent bypasses.',
  },
  {
    question: 'Can I use monthly and yearly billing?',
    answer: 'Yes. Pricing flow supports monthly/yearly selection, and checkout preserves the selected billing mode and plan context.',
  },
  {
    question: 'Where can I read full technical details?',
    answer: 'Open the ZeroKey Docs Center from the top navigation. It includes detailed guides for architecture, auth/unlock flow, vault operations, sharing, emergency access, and security controls.',
  },
];

export default function FAQSection() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const contentRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.faq-item',
        { y: 30, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.6,
          stagger: 0.1,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: sectionRef.current,
            start: 'top 70%',
            toggleActions: 'play none none none',
          },
        }
      );
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  const toggleFAQ = (index: number) => {
    const content = contentRefs.current[index];
    if (!content) return;

    if (openIndex === index) {
      // Close with bounce
      gsap.to(content, {
        height: 0,
        opacity: 0,
        duration: 0.4,
        ease: 'power2.inOut',
      });
      setOpenIndex(null);
    } else {
      // Close previous
      if (openIndex !== null && contentRefs.current[openIndex]) {
        gsap.to(contentRefs.current[openIndex], {
          height: 0,
          opacity: 0,
          duration: 0.3,
          ease: 'power2.inOut',
        });
      }
      // Open new with bounce
      gsap.to(content, {
        height: 'auto',
        opacity: 1,
        duration: 0.5,
        ease: 'elastic.out(1, 0.8)',
      });
      setOpenIndex(index);
    }
  };

  return (
    <section
      id="faq"
      ref={sectionRef}
      className="relative py-24 lg:py-32 overflow-hidden"
    >
      {/* Background */}
      <div className="absolute inset-0 bg-gradient-to-b from-background via-slate-900/20 to-background" />

      <div className="relative z-10 max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="text-center mb-12">
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-white mb-4">
            Frequently Asked <span className="text-gradient">Questions</span>
          </h2>
          <p className="text-lg text-muted-foreground">
            Everything you need to know about ZeroKey.
          </p>
        </div>

        {/* FAQ List */}
        <div className="space-y-4">
          {faqs.map((faq, index) => (
            <div
              key={index}
              className={`faq-item rounded-xl border transition-all duration-300 ${
                openIndex === index
                  ? 'bg-white/5 border-blue-500/30 shadow-lg shadow-blue-500/10'
                  : 'glass border-white/10 hover:border-white/20'
              }`}
            >
              <button
                onClick={() => toggleFAQ(index)}
                className="w-full flex items-center justify-between p-5 text-left"
              >
                <span className="text-white font-medium pr-4">{faq.question}</span>
                <div
                  className={`flex-shrink-0 w-8 h-8 rounded-lg flex items-center justify-center transition-all duration-300 ${
                    openIndex === index
                      ? 'bg-blue-500 text-white rotate-180'
                      : 'bg-white/10 text-slate-400'
                  }`}
                >
                  {openIndex === index ? (
                    <Minus className="w-4 h-4" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                </div>
              </button>
              <div
                ref={(el) => { contentRefs.current[index] = el; }}
                className="overflow-hidden"
                style={{ height: 0, opacity: 0 }}
              >
                <div className="px-5 pb-5">
                  <p className="text-muted-foreground leading-relaxed">
                    {faq.answer}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Contact CTA */}
        <div className="text-center mt-12">
          <p className="text-muted-foreground mb-4">
            Still have questions?
          </p>
          <a
            href="mailto:support@zerokey.com"
            className="inline-flex items-center gap-2 text-cyan-400 hover:text-cyan-300 transition-colors"
          >
            Contact our support team
            <svg
              className="w-4 h-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M14 5l7 7m0 0l-7 7m7-7H3"
              />
            </svg>
          </a>
        </div>
      </div>
    </section>
  );
}

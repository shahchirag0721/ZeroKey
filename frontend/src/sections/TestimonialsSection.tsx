import { useRef, useState } from 'react';
import { Star, Quote } from 'lucide-react';

const testimonials = [
  {
    name: 'Sarah Chen',
    role: 'Product Manager',
    avatar: 'SC',
    content: 'ZeroKey has completely transformed how I manage passwords. The autofill feature saves me hours every week.',
    rating: 5,
    color: 'from-pink-500 to-rose-500',
  },
  {
    name: 'Michael Rodriguez',
    role: 'Software Engineer',
    avatar: 'MR',
    content: 'As a developer, I appreciate the zero-knowledge architecture. Finally a password manager I can trust with my credentials.',
    rating: 5,
    color: 'from-blue-500 to-cyan-500',
  },
  {
    name: 'Emily Watson',
    role: 'Marketing Director',
    avatar: 'EW',
    content: 'The family plan is perfect for us. Sharing passwords securely with my husband has never been easier.',
    rating: 5,
    color: 'from-purple-500 to-violet-500',
  },
  {
    name: 'David Kim',
    role: 'IT Consultant',
    avatar: 'DK',
    content: 'I recommend ZeroKey to all my clients. The security features are top-notch and the UI is beautiful.',
    rating: 5,
    color: 'from-green-500 to-emerald-500',
  },
  {
    name: 'Lisa Thompson',
    role: 'Freelance Designer',
    avatar: 'LT',
    content: 'The cross-platform sync is flawless. I can access my passwords on any device, anytime.',
    rating: 5,
    color: 'from-orange-500 to-amber-500',
  },
  {
    name: 'James Wilson',
    role: 'Business Owner',
    avatar: 'JW',
    content: 'Switched from LastPass and never looked back. ZeroKey is faster, more secure, and has better features.',
    rating: 5,
    color: 'from-red-500 to-pink-500',
  },
];

// Duplicate testimonials for seamless loop
const duplicatedTestimonials = [...testimonials, ...testimonials];

export default function TestimonialsSection() {
  const marqueeRef = useRef<HTMLDivElement>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  return (
    <section id="testimonials" className="relative py-24 lg:py-32 overflow-hidden">
      {/* Background */}
      <div className="absolute inset-0 bg-gradient-to-b from-background via-slate-900/20 to-background" />

      <div className="relative z-10">
        {/* Header */}
        <div className="text-center mb-16 px-4">
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-white mb-4">
            Trusted by <span className="text-gradient">Millions</span>
          </h2>
          <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
            See what our users have to say about their experience with ZeroKey.
          </p>
        </div>

        {/* Marquee Container */}
        <div
          ref={marqueeRef}
          className="relative"
          onMouseEnter={() => setIsPaused(true)}
          onMouseLeave={() => {
            setIsPaused(false);
            setHoveredIndex(null);
          }}
        >
          {/* Gradient Overlays */}
          <div className="absolute left-0 top-0 bottom-0 w-32 bg-gradient-to-r from-background to-transparent z-10 pointer-events-none" />
          <div className="absolute right-0 top-0 bottom-0 w-32 bg-gradient-to-l from-background to-transparent z-10 pointer-events-none" />

          {/* Marquee Track */}
          <div
            className="flex gap-6 animate-marquee"
            style={{
              width: 'fit-content',
              animationPlayState: isPaused ? 'paused' : 'running',
            }}
          >
            {duplicatedTestimonials.map((testimonial, index) => (
              <div
                key={index}
                className={`flex-shrink-0 w-80 p-6 rounded-2xl glass border border-white/10 transition-all duration-300 cursor-pointer ${
                  hoveredIndex === index ? 'scale-105 border-white/20' : ''
                }`}
                onMouseEnter={() => setHoveredIndex(index)}
              >
                {/* Quote Icon */}
                <Quote className="w-8 h-8 text-blue-500/30 mb-4" />

                {/* Content */}
                <p className="text-slate-300 mb-6 leading-relaxed">
                  "{testimonial.content}"
                </p>

                {/* Rating */}
                <div className="flex gap-1 mb-4">
                  {[...Array(testimonial.rating)].map((_, i) => (
                    <Star key={i} className="w-4 h-4 fill-yellow-500 text-yellow-500" />
                  ))}
                </div>

                {/* Author */}
                <div className="flex items-center gap-3">
                  <div
                    className={`w-12 h-12 rounded-full bg-gradient-to-br ${testimonial.color} flex items-center justify-center text-white font-bold`}
                  >
                    {testimonial.avatar}
                  </div>
                  <div>
                    <p className="text-white font-semibold">{testimonial.name}</p>
                    <p className="text-sm text-muted-foreground">{testimonial.role}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Stats */}
        <div className="max-w-4xl mx-auto mt-16 px-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              { value: '10M+', label: 'Active Users' },
              { value: '50M+', label: 'Passwords Secured' },
              { value: '99.9%', label: 'Uptime' },
              { value: '4.9', label: 'App Store Rating' },
            ].map((stat, index) => (
              <div key={index} className="text-center p-4 rounded-xl glass">
                <p className="text-2xl lg:text-3xl font-bold text-gradient mb-1">
                  {stat.value}
                </p>
                <p className="text-sm text-muted-foreground">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

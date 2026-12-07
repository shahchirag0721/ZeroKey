import { Quote } from 'lucide-react';

export default function TestimonialsSection() {
  const stats = [
    { value: '10M+', label: 'Active Users' },
    { value: '50M+', label: 'Passwords Secured' },
    { value: '99.9%', label: 'Uptime' },
    { value: '4.9', label: 'App Store Rating' },
  ];

  return (
    <section id="testimonials" className="bg-white py-20 px-6">
      <div className="max-w-[1248px] mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 mb-20 items-center">
          {/* Left: Image */}
          <div className="rounded-2xl overflow-hidden shadow-lg border border-gray-200 aspect-square max-w-[480px]">
            <img
              src="/testimonial-sarah.jpg"
              alt="Sarah Chen, Product Manager at Acme Corp"
              className="w-full h-full object-cover"
            />
          </div>

          {/* Right: Content */}
          <div className="flex flex-col items-start">
            <span className="text-sm text-[#145FE4] font-semibold uppercase tracking-wider mb-6">
              ACME CORP
            </span>
            <div className="relative mb-8">
              <Quote className="w-10 h-10 text-gray-200 absolute -top-4 -left-4 -z-10" />
              <p className="text-2xl sm:text-3xl font-light text-[#1A1A1A] leading-relaxed">
                "ZeroKey has completely transformed how I manage passwords. The autofill feature saves me hours every week, and the zero-knowledge architecture gives me peace of mind."
              </p>
            </div>
            <div className="mb-8">
              <p className="text-base text-[#1A1A1A] font-medium">Sarah Chen</p>
              <p className="text-sm text-[#3D3D3D]">Product Manager</p>
            </div>
            <a href="#" className="text-[#145FE4] font-medium hover:underline">
              Read the story &rarr;
            </a>
          </div>
        </div>

        {/* Stats Strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 border-t border-gray-100 pt-12">
          {stats.map((stat, index) => (
            <div key={index} className="flex flex-col items-center md:items-start">
              <span className="text-3xl font-light text-[#1A1A1A] mb-2">{stat.value}</span>
              <span className="text-sm text-[#3D3D3D]">{stat.label}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

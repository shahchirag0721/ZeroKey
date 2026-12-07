import { Brain, ShieldAlert, AlertOctagon } from 'lucide-react';

export default function PersonalPainPointsSection() {
  const painPoints = [
    {
      icon: Brain,
      bgColor: 'bg-[#145FE4]',
      badge: 'MEMORY FATIGUE',
      title: 'Cognitive Overload & Reset Exhaustion',
      description:
        'Remembering 50+ complex passwords is humanly impossible. Constant password reset emails, forgotten PINs, and locked accounts cause daily frustration.',
    },
    {
      icon: ShieldAlert,
      bgColor: 'bg-[#D97706]',
      badge: 'REUSE VULNERABILITY',
      title: 'The Ripple Effect of Reused Logins',
      description:
        'Using the same password across multiple websites means a single leak on an obscure app exposes your primary email, banking, and personal records.',
    },
    {
      icon: AlertOctagon,
      bgColor: 'bg-[#DC2626]',
      badge: 'SILENT BREACHES',
      title: 'Silent Threats & Dark Web Leaks',
      description:
        'Data breaches happen quietly every single day. Without real-time dark web monitoring, stolen logins can circulate unnoticed on hacker forums for months.',
    },
  ];

  return (
    <section className="bg-white py-20 px-6 border-b border-gray-200 text-[#1A1A1A]">
      <div className="max-w-[1248px] mx-auto">
        <div className="text-center mb-16 space-y-3">
          <span className="text-xs font-bold text-[#145FE4] uppercase tracking-widest bg-blue-50 px-3.5 py-1 rounded-full border border-blue-200">
            WHY TRADITIONAL PASSWORDS FAIL US TODAY
          </span>
          <h2 className="text-4xl sm:text-5xl font-bold tracking-tight text-[#0F172A]">
            The hidden friction of everyday digital security
          </h2>
          <p className="text-base text-gray-600 max-w-xl mx-auto font-normal">
            Managing your digital life shouldn't involve stress, account lockouts, or privacy risks.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {painPoints.map((point, idx) => {
            const Icon = point.icon;
            return (
              <div
                key={idx}
                className="bg-[#F8FAFC] rounded-3xl p-8 border border-gray-200/80 shadow-sm hover:shadow-md transition-all duration-300 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <div
                      className={`w-12 h-12 rounded-2xl ${point.bgColor} text-white flex items-center justify-center shadow-md`}
                    >
                      <Icon className="w-6 h-6" />
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 bg-gray-200/70 px-2.5 py-1 rounded-full">
                      {point.badge}
                    </span>
                  </div>

                  <h3 className="text-xl font-bold text-[#0F172A] mb-3 leading-snug">
                    {point.title}
                  </h3>
                  <p className="text-xs text-gray-600 leading-relaxed font-normal">
                    {point.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

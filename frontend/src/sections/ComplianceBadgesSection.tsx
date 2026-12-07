import { ShieldCheck, Lock, Award, FileCheck2 } from 'lucide-react';

export default function ComplianceBadgesSection() {
  const compliances = [
    {
      icon: Award,
      title: 'SOC 2 Control Mapping',
      description: 'Security, availability, and confidentiality controls prepared for audit evidence workflows.',
      tag: 'Evidence',
      color: 'text-[#145FE4]',
      bg: 'bg-blue-50 border-blue-200',
    },
    {
      icon: ShieldCheck,
      title: 'ISO/IEC 27001 Alignment',
      description: 'Controls organized around information security management best practices.',
      tag: 'Aligned',
      color: 'text-emerald-600',
      bg: 'bg-emerald-50 border-emerald-200',
    },
    {
      icon: FileCheck2,
      title: 'Privacy Control Readiness',
      description: 'Data minimization, encryption, and access-review features for regulated workflows.',
      tag: 'Readiness',
      color: 'text-purple-600',
      bg: 'bg-purple-50 border-purple-200',
    },
    {
      icon: Lock,
      title: 'AES-256 Zero-Knowledge',
      description: 'Client-side encryption. ZeroKey employees never have access to your data.',
      tag: 'Architectural',
      color: 'text-amber-600',
      bg: 'bg-amber-50 border-amber-200',
    },
  ];

  return (
    <section className="bg-[#F8FAFC] py-16 px-6 border-b border-gray-200">
      <div className="max-w-[1248px] mx-auto">
        <div className="text-center mb-12">
          <p className="text-xs font-bold text-[#145FE4] uppercase tracking-widest mb-2">
            ENTERPRISE SECURITY CONTROLS
          </p>
          <h2 className="text-3xl sm:text-4xl font-semibold text-[#0F172A] tracking-tight">
            Audit-ready controls for security-conscious teams
          </h2>
        </div>

        {/* 4 Compliance Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {compliances.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={idx}
                className="bg-white rounded-2xl p-6 border border-gray-200 shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <div className={`p-3 rounded-xl ${item.bg}`}>
                      <Icon className={`w-6 h-6 ${item.color}`} />
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider bg-gray-100 text-gray-700 px-2 py-1 rounded-md">
                      {item.tag}
                    </span>
                  </div>
                  <h3 className="font-bold text-base text-[#0F172A] mb-2">{item.title}</h3>
                  <p className="text-xs text-gray-600 leading-relaxed font-normal">{item.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

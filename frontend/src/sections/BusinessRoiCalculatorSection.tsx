import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Calculator, ArrowRight, DollarSign, Clock, ShieldAlert } from 'lucide-react';

export default function BusinessRoiCalculatorSection() {
  const [employees, setEmployees] = useState(50);

  // Live ROI Calculations
  const hoursSavedPerYear = Math.round(employees * 2.4); // 2.4 hours saved per employee/yr on IT resets
  const estimatedCostSavings = Math.round(employees * 288); // $288 saved per employee/yr
  const riskReductionPct = employees > 100 ? 98 : 95;

  return (
    <section className="bg-white py-20 px-6 border-b border-gray-200">
      <div className="max-w-[1248px] mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          {/* Left Column: Explainer */}
          <div className="lg:col-span-5 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#145FE4]/10 text-[#145FE4] text-xs font-bold uppercase tracking-wider border border-[#145FE4]/20">
              <Calculator className="w-3.5 h-3.5" />
              <span>INTERACTIVE ROI CALCULATOR</span>
            </div>

            <h2 className="text-3xl sm:text-5xl font-semibold text-[#0F172A] tracking-tight leading-tight">
              Calculate your business savings with ZeroKey
            </h2>

            <p className="text-base text-gray-600 font-normal leading-relaxed">
              Eliminate IT helpdesk password reset tickets, prevent costly credential breaches, and streamline employee onboarding across your entire organization.
            </p>

            <div className="pt-2">
              <Link
                to="/sales"
                className="inline-flex items-center gap-2 bg-[#145FE4] text-white rounded-full px-6 py-3 text-sm font-semibold hover:bg-[#0F4BB8] transition-colors shadow-md"
              >
                <span>Talk to Sales for Custom Seats</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          {/* Right Column: Calculator Card */}
          <div className="lg:col-span-7 bg-[#F8FAFC] rounded-3xl p-6 sm:p-10 border border-gray-200 shadow-xl space-y-8">
            {/* Slider Controls */}
            <div>
              <div className="flex justify-between items-center mb-3">
                <label className="text-sm font-bold text-gray-800 uppercase tracking-wider">
                  Number of Employees
                </label>
                <span className="text-2xl font-bold text-[#145FE4] bg-blue-100/80 px-4 py-1 rounded-xl">
                  {employees} seats
                </span>
              </div>

              <input
                type="range"
                min="10"
                max="500"
                step="5"
                value={employees}
                onChange={(e) => setEmployees(parseInt(e.target.value))}
                className="w-full h-2.5 bg-gray-300 rounded-lg appearance-none cursor-pointer accent-[#145FE4]"
              />
              <div className="flex justify-between text-xs text-gray-400 mt-2 font-medium">
                <span>10 seats</span>
                <span>250 seats</span>
                <span>500+ seats</span>
              </div>
            </div>

            {/* Live Metrics Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-gray-200">
              {/* Metric 1 */}
              <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex flex-col justify-between">
                <div className="flex items-center justify-between text-gray-400 mb-2">
                  <span className="text-xs font-bold uppercase">Estimated Savings</span>
                  <DollarSign className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="text-2xl sm:text-3xl font-extrabold text-emerald-600">
                  ${estimatedCostSavings.toLocaleString()}
                  <span className="text-xs text-gray-400 font-normal block">/year saved</span>
                </div>
              </div>

              {/* Metric 2 */}
              <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex flex-col justify-between">
                <div className="flex items-center justify-between text-gray-400 mb-2">
                  <span className="text-xs font-bold uppercase">IT Time Saved</span>
                  <Clock className="w-4 h-4 text-[#145FE4]" />
                </div>
                <div className="text-2xl sm:text-3xl font-extrabold text-[#145FE4]">
                  {hoursSavedPerYear}
                  <span className="text-xs text-gray-400 font-normal block">hours/year</span>
                </div>
              </div>

              {/* Metric 3 */}
              <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex flex-col justify-between">
                <div className="flex items-center justify-between text-gray-400 mb-2">
                  <span className="text-xs font-bold uppercase">Breach Risk</span>
                  <ShieldAlert className="w-4 h-4 text-purple-600" />
                </div>
                <div className="text-2xl sm:text-3xl font-extrabold text-purple-600">
                  -{riskReductionPct}%
                  <span className="text-xs text-gray-400 font-normal block">vulnerability</span>
                </div>
              </div>
            </div>

            <div className="text-center text-xs text-gray-500 font-normal">
              *Based on average IT helpdesk ticket costs ($32/ticket) and 2026 enterprise password risk benchmarks.
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

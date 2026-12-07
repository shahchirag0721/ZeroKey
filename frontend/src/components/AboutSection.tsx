import { Info, type LucideIcon } from 'lucide-react';

type AboutSectionProps = {
  title: string;
  description: string;
  bullets?: string[];
  icon?: LucideIcon;
  iconColor?: string;
  iconBg?: string;
};

export default function AboutSection({
  title,
  description,
  bullets,
  icon: Icon = Info,
  iconColor = 'text-cyan-700',
  iconBg = 'bg-cyan-500/10'
}: AboutSectionProps) {
  return (
    <div className="mt-8 rounded-2xl border border-border bg-card/60 p-5 shadow-[0_20px_60px_-45px_rgba(15,23,42,0.9)]">
      <div className="flex items-start gap-3">
        <div className={`mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl border border-border ${iconBg} ${iconColor} shrink-0`}>
          <Icon className="h-4 w-4" />
        </div>
        <div className="space-y-2">
          <div>
            <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
            <p className="text-[12px] text-muted-foreground">{description}</p>
          </div>
          {bullets && bullets.length > 0 && (
            <ul className="space-y-1 text-[12px] text-muted-foreground">
              {bullets.map((item, index) => (
                <li key={index} className="flex items-start gap-2">
                  <span className="mt-1 h-1.5 w-1.5 rounded-full bg-cyan-400/70" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

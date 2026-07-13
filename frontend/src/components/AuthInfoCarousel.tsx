import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';

export type AuthInfoSlide = {
  kicker?: string;
  title: string;
  description: string;
  bullets: string[];
};

type AuthInfoCarouselProps = {
  slides: AuthInfoSlide[];
  autoMs?: number;
  className?: string;
};

export default function AuthInfoCarousel({
  slides,
  autoMs = 4200,
  className,
}: AuthInfoCarouselProps) {
  const safeSlides = useMemo(() => (Array.isArray(slides) ? slides : []), [slides]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const currentIndex = safeSlides.length > 0 ? activeIndex % safeSlides.length : 0;

  useEffect(() => {
    if (safeSlides.length <= 1 || isPaused) return undefined;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % safeSlides.length);
    }, autoMs);
    return () => window.clearInterval(timer);
  }, [autoMs, isPaused, safeSlides.length]);

  if (!safeSlides.length) return null;

  return (
    <div
      className={cn('space-y-5', className)}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02]">
        <div
          className="flex transition-transform duration-500 ease-out"
          style={{ transform: `translateX(-${currentIndex * 100}%)` }}
        >
          {safeSlides.map((slide, index) => (
            <article key={`${slide.title}-${index}`} className="w-full shrink-0 p-5 lg:p-6">
              {slide.kicker ? (
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-cyan-300/80">
                  {slide.kicker}
                </p>
              ) : null}
              <h3 className="mt-1 text-[24px] leading-[1.2] font-semibold text-white">
                {slide.title}
              </h3>
              <p className="mt-3 text-slate-300 text-[15px] leading-relaxed">
                {slide.description}
              </p>
              <div className="mt-5 space-y-2.5">
                {slide.bullets.map((item, bulletIndex) => (
                  <div key={`${index}-${bulletIndex}`} className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-cyan-400" />
                    <p className="text-sm text-slate-300">{item}</p>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2">
        {safeSlides.map((_, index) => (
          <button
            key={`dot-${index}`}
            type="button"
            onClick={() => setActiveIndex(index)}
            className={cn(
              'h-2 rounded-full transition-all duration-300',
              index === currentIndex
                ? 'w-7 bg-cyan-400'
                : 'w-2 bg-white/30 hover:bg-white/50',
            )}
            aria-label={`Go to slide ${index + 1}`}
          />
        ))}
      </div>
    </div>
  );
}

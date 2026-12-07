import { useEffect } from 'react';
import '@/styles/action-feedback.css';

// Decorative feedback only: never intercept, delay, or repeat the actual action.
export const ACTION_MOTIONS = [
  { selector: '.lucide-download,.lucide-arrow-down-to-line,.lucide-file-down', frames: [{ transform: 'translateY(0)' }, { transform: 'translateY(5px)', offset: .55 }, { transform: 'translateY(0)' }] },
  { selector: '.lucide-refresh-cw,.lucide-rotate-cw,.lucide-rotate-ccw', frames: [{ transform: 'rotate(0)' }, { transform: 'rotate(360deg)' }] },
  { selector: '.lucide-check,.lucide-check-check,.lucide-shield-check,.lucide-circle-check', frames: [{ transform: 'scale(1)' }, { transform: 'scale(.8)', offset: .25 }, { transform: 'scale(1.15)', offset: .65 }, { transform: 'scale(1)' }] },
  { selector: '.lucide-copy,.lucide-copy-check', frames: [{ transform: 'translate(0,0)' }, { transform: 'translate(2px,-2px)', offset: .5 }, { transform: 'translate(0,0)' }] },
  { selector: '.lucide-trash-2', frames: [{ transform: 'rotate(0)' }, { transform: 'rotate(-9deg)', offset: .3 }, { transform: 'rotate(6deg)', offset: .65 }, { transform: 'rotate(0)' }] },
  { selector: '.lucide-search,.lucide-scan-line', frames: [{ transform: 'translateX(0)' }, { transform: 'translateX(3px)', offset: .5 }, { transform: 'translateX(0)' }] },
];

export default function ActionFeedback() {
  useEffect(() => {
    const active = new Map<Element, Animation>();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stop = () => { active.forEach(animation => animation.cancel()); active.clear(); };
    const onClick = (event: MouseEvent) => {
      if (reduced.matches || !(event.target instanceof Element)) return;
      const button = event.target.closest('button');
      if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') return;
      for (const motion of ACTION_MOTIONS) {
        const icon = button.querySelector(motion.selector);
        if (!icon || typeof icon.animate !== 'function') continue;
        active.get(icon)?.cancel();
        const animation = icon.animate(motion.frames, { duration: 480, easing: 'cubic-bezier(.22,.8,.3,1)' });
        active.set(icon, animation);
        animation.onfinish = animation.oncancel = () => { if (active.get(icon) === animation) active.delete(icon); };
        break;
      }
    };
    document.addEventListener('click', onClick, true);
    reduced.addEventListener('change', stop);
    return () => { document.removeEventListener('click', onClick, true); reduced.removeEventListener('change', stop); stop(); };
  }, []);
  return null;
}

import { Building2, ShieldCheck, Award, Wrench } from 'lucide-react';
import { useReveal } from '@/hooks/useReveal';

const highlights = [
  {
    icon: ShieldCheck,
    title: 'Since 1992',
    text: 'Decades of experience in the electrical products industry.',
  },
  {
    icon: Building2,
    title: 'Wholesale Trader',
    text: 'Serving businesses with quality electrical and automation products.',
  },
  {
    icon: Award,
    title: 'Authorized Dealer',
    text: 'Authorized dealer for Jai Balaji and Dolphin Automation.',
  },
  {
    icon: Wrench,
    title: 'Industrial Focus',
    text: 'Electrical, control, sensing, switching, and automation products.',
  },
];

export function TrustHighlights() {
  const { ref, visible } = useReveal();

  return (
    <section ref={ref} aria-labelledby="trust-heading" className="border-b border-navy-100 bg-white py-8 sm:py-12">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2 id="trust-heading" className="sr-only">Why buyers trust Protect Electricals</h2>
        <div className={`grid grid-cols-2 gap-3 reveal ${visible ? 'is-visible' : ''} sm:gap-4 lg:grid-cols-4`}>
          {highlights.map((h) => (
            <div
              key={h.title}
              className="flex flex-col items-start gap-3 rounded-xl border border-navy-100 bg-navy-50/40 p-4 sm:flex-row sm:gap-4 sm:p-5 transition-colors hover:border-accent-200 hover:bg-accent-50/40"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-accent-400 sm:h-11 sm:w-11">
                <h.icon className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-[15px] font-bold text-navy-900 sm:text-base">{h.title}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-navy-600 sm:text-sm">{h.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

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
    <section ref={ref} className="border-b border-navy-100 bg-white py-12">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className={`grid gap-4 reveal ${visible ? 'is-visible' : ''} sm:grid-cols-2 lg:grid-cols-4`}>
          {highlights.map((h) => (
            <div
              key={h.title}
              className="flex items-start gap-4 rounded-xl border border-navy-100 bg-navy-50/40 p-5 transition-colors hover:border-accent-200 hover:bg-accent-50/40"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-accent-400">
                <h.icon className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-semibold text-navy-900">{h.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-navy-600">{h.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

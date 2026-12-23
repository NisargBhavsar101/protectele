import { ShieldCheck, Award, BadgeCheck, Building2, Layers, MapPin } from 'lucide-react';
import { useReveal } from '@/hooks/useReveal';

const features = [
  {
    icon: ShieldCheck,
    title: 'Since 1992',
    text: 'Decades of experience in the electrical products industry.',
  },
  {
    icon: BadgeCheck,
    title: 'Trusted Products',
    text: 'Products sourced from trusted and renowned vendors.',
  },
  {
    icon: Award,
    title: 'Authorized Dealer',
    text: 'Authorized dealer for Jai Balaji and Dolphin Automation.',
  },
  {
    icon: Building2,
    title: 'B2B Expertise',
    text: 'Serving businesses and industrial customers with electrical and automation products.',
  },
  {
    icon: Layers,
    title: 'Wide Product Range',
    text: 'A diverse range of electrical, control, sensing, switching, and automation products.',
  },
  {
    icon: MapPin,
    title: 'Ahmedabad Location',
    text: 'Conveniently located on Gandhi Road, Ahmedabad.',
  },
];

export function WhyChoose() {
  const { ref, visible } = useReveal();

  return (
    <section id="why" ref={ref} className="bg-navy-900 py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className={`reveal ${visible ? 'is-visible' : ''} mx-auto max-w-2xl text-center`}>
          <span className="text-sm font-semibold uppercase tracking-wider text-accent-400">
            Why Choose Us
          </span>
          <h2 className="mt-3 text-3xl font-bold text-white sm:text-4xl">
            Why Choose {''}
            <span className="text-accent-400">Protect Electricals?</span>
          </h2>
        </div>

        <div className={`reveal ${visible ? 'is-visible' : ''} mt-10 grid gap-3 sm:mt-14 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3`}>
          {features.map((f) => (
            <div
              key={f.title}
              className="group flex gap-4 rounded-2xl border border-white/10 bg-white/5 p-5 transition-all sm:block sm:p-6 hover:border-accent-400/40 hover:bg-white/10"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-500/15 text-accent-400 transition-transform group-hover:scale-110 sm:h-12 sm:w-12">
                <f.icon className="h-6 w-6" />
              </div>
              <div>
              <h3 className="font-display text-base font-bold text-white sm:mt-5 sm:text-lg">{f.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-navy-200 sm:mt-2">{f.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

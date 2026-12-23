import { Cpu, CircuitBoard, Gauge, ScanLine, PanelTop, Plug, ToggleLeft, Bot } from 'lucide-react';
import { useReveal } from '@/hooks/useReveal';

const industries = [
  { icon: Bot, title: 'Industrial Automation', text: 'Automation components for industrial processes.' },
  { icon: CircuitBoard, title: 'Electrical Control Systems', text: 'Products for electrical control and monitoring.' },
  { icon: Cpu, title: 'Machine Control', text: 'Switches, sensors and counters for machine operation.' },
  { icon: ScanLine, title: 'Industrial Sensing', text: 'Sensors for detection and measurement.' },
  { icon: PanelTop, title: 'Control Panels', text: 'Components for control panel assembly.' },
  { icon: Plug, title: 'Electrical Components', text: 'Plugs, sockets, and electrical accessories.' },
  { icon: ToggleLeft, title: 'Industrial Switching', text: 'Switching solutions for industrial use.' },
  { icon: Gauge, title: 'Automation Applications', text: 'Products for diverse automation applications.' },
];

export function Industries() {
  const { ref, visible } = useReveal();

  return (
    <section ref={ref} className="bg-navy-50/50 py-14 sm:py-20 lg:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className={`reveal ${visible ? 'is-visible' : ''} mx-auto max-w-2xl text-center`}>
          <span className="text-sm font-semibold uppercase tracking-wider text-accent-600">
            Industries & Applications
          </span>
          <h2 className="mt-3 text-3xl font-bold text-navy-900 sm:text-4xl">
            Electrical & Automation Solutions for Industry
          </h2>
          <p className="mt-4 text-navy-600">
            Our products serve a wide range of industrial electrical and automation applications.
          </p>
        </div>

        <div className={`reveal ${visible ? 'is-visible' : ''} mt-10 grid grid-cols-2 gap-3 sm:mt-12 sm:gap-4 lg:grid-cols-4`}>
          {industries.map((ind) => (
            <div
              key={ind.title}
              className="group rounded-xl border border-navy-100 bg-white p-4 shadow-card sm:p-5 transition-all hover:-translate-y-1 hover:shadow-card-hover"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy-50 text-accent-600 transition-colors group-hover:bg-accent-500 group-hover:text-white">
                <ind.icon className="h-5 w-5" />
              </div>
              <h3 className="mt-3 font-display text-sm font-bold leading-snug text-navy-900 sm:mt-4">{ind.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-navy-600 sm:text-[13px]">{ind.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

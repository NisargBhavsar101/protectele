import { Calendar, Wrench, ShoppingBag } from 'lucide-react';
import { useReveal } from '@/hooks/useReveal';
import { company } from '@/config/company';
import { useCatalogue } from '@/context/CatalogueContext';
import { CatalogueImage } from './CatalogueImage';

export function About() {
  const { ref, visible } = useReveal();
  const { catalogue } = useCatalogue();
  const aboutImages = catalogue.siteImages.filter((i) => i.slot === 'about');
  const aboutImage = aboutImages.find((i) => i.isPrimary) ?? aboutImages[0];

  const timeline = [
    {
      year: '1992',
      title: 'Established',
      text: 'Founded as an electrical products business in Ahmedabad, Gujarat.',
      icon: Calendar,
    },
    {
      year: 'Experience',
      title: 'Electrical Products Industry',
      text: 'Decades serving businesses with electrical and automation products.',
      icon: Wrench,
    },
    {
      year: 'Today',
      title: 'Wholesale Trader & Authorized Dealer',
      text: 'A leading wholesale trader and authorized dealer for trusted brands.',
      icon: ShoppingBag,
    },
  ];

  return (
    <section id="about" ref={ref} className="bg-navy-50/50 py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-12 lg:grid-cols-2 lg:gap-16">
          {/* Left: copy + image */}
          <div className={`reveal ${visible ? 'is-visible' : ''}`}>
            <span className="text-sm font-semibold uppercase tracking-wider text-accent-600">
              About Us
            </span>
            <h2 className="mt-3 text-3xl font-bold text-navy-900 sm:text-4xl">
              About {company.name}
            </h2>
            <p className="mt-6 text-lg leading-relaxed text-navy-700">
              Established in 1992, {company.name} has been a cornerstone in the electrical
              products industry, serving clients with dedication and excellence from our base
              in Ahmedabad, Gujarat, India. With decades of experience, we have evolved into a
              leading Wholesale Trader, specializing in a diverse array of electrical
              components and solutions.
            </p>

            {/* Set in admin: Images, Website images. Hidden until a real photo is chosen. */}
            {aboutImage && (
              <div className="mt-8 overflow-hidden rounded-2xl border border-navy-100 shadow-card">
                <CatalogueImage
                  src={aboutImage.url}
                  alt={aboutImage.alt || company.name}
                  className="aspect-[16/10] w-full object-cover"
                />
              </div>
            )}
          </div>

          {/* Right: timeline */}
          <div className={`reveal ${visible ? 'is-visible' : ''}`}>
            <div className="relative space-y-8 pl-8 before:absolute before:left-3 before:top-2 before:bottom-2 before:w-0.5 before:bg-navy-200">
              {timeline.map((item, i) => (
                <div key={i} className="relative">
                  <div className="absolute -left-8 flex h-7 w-7 items-center justify-center rounded-full border-2 border-accent-500 bg-white">
                    <span className="h-2 w-2 rounded-full bg-accent-500" />
                  </div>
                  <div className="rounded-xl border border-navy-100 bg-white p-5 shadow-card transition-shadow hover:shadow-card-hover">
                    <div className="flex items-center gap-3">
                      <item.icon className="h-5 w-5 text-accent-600" />
                      <span className="font-display text-lg font-bold text-navy-900">
                        {item.year}
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-semibold text-navy-800">{item.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-navy-600">{item.text}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

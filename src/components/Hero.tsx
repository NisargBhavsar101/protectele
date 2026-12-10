import { ArrowRight, Phone, ShieldCheck, Award, MapPin, Building2 } from 'lucide-react';
import { company } from '@/config/company';
import { buildTelUrl } from '@/lib/contact';
import { useEnquiry } from '@/context/EnquiryContext';
import { useCatalogue } from '@/context/CatalogueContext';
import { productCoverImage } from '@/catalogue/images';
import { CatalogueImage } from './CatalogueImage';

const trustIndicators = [
  { icon: ShieldCheck, label: 'Since 1992' },
  { icon: Building2, label: 'Wholesale Trader' },
  { icon: Award, label: 'Authorized Dealer' },
  { icon: MapPin, label: 'Ahmedabad, Gujarat' },
];

export function Hero() {
  const { openEnquiry } = useEnquiry();
  const { catalogue, products } = useCatalogue();
  const heroImages = catalogue.siteImages.filter((i) => i.slot === 'hero');
  const heroImage = heroImages.find((i) => i.isPrimary) ?? heroImages[0];
  // No hero photo chosen yet: show real catalogue photos, featured first.
  const collage = heroImage
    ? []
    : [...products]
        .sort((a, b) => Number(b.featured) - Number(a.featured) || a.sortOrder - b.sortOrder)
        .flatMap((p) => {
          const img = productCoverImage(p);
          return img ? [{ p, img }] : [];
        })
        .slice(0, 4);

  const scrollTo = (href: string) => {
    document.querySelector(href)?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <section id="home" className="relative overflow-hidden bg-navy-900 pt-20">
      {/* Background grid + glow */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:48px_48px]" aria-hidden />
      <div className="absolute -left-32 top-20 h-96 w-96 rounded-full bg-accent-500/20 blur-3xl" aria-hidden />
      <div className="absolute -right-20 bottom-0 h-80 w-80 rounded-full bg-accent-700/30 blur-3xl" aria-hidden />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid items-center gap-12 py-16 lg:grid-cols-2 lg:py-24">
          {/* Left: copy */}
          <div className="animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-accent-300">
              <span className="h-1.5 w-1.5 rounded-full bg-accent-400 animate-blink" />
              Electrical & Industrial Automation
            </span>

            <h1 className="mt-6 text-4xl font-bold leading-[1.1] text-white text-balance sm:text-5xl lg:text-[3.4rem]">
              Reliable Electrical & Automation Products{' '}
              <span className="text-accent-400">Since 1992</span>
            </h1>

            <p className="mt-6 max-w-xl text-lg leading-relaxed text-navy-200">
              {company.name} is a trusted wholesale trader and authorized dealer of
              electrical and industrial automation products, serving businesses with quality
              products and dependable service from Ahmedabad, Gujarat.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                onClick={() => scrollTo('#products')}
                className="group inline-flex items-center gap-2 rounded-lg bg-accent-500 px-6 py-3.5 text-sm font-semibold text-white shadow-glow transition-all hover:bg-accent-600 hover:shadow-card-hover active:scale-95"
              >
                Explore Products
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </button>
              <button
                onClick={() => openEnquiry()}
                className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/5 px-6 py-3.5 text-sm font-semibold text-white transition-all hover:bg-white/10"
              >
                Send Product Enquiry
              </button>
              <a
                href={buildTelUrl(company.phones[0])}
                className="inline-flex items-center gap-2 text-sm font-semibold text-navy-100 transition-colors hover:text-white"
              >
                <Phone className="h-4 w-4" />
                Call Us
              </a>
            </div>

            {/* Trust indicators */}
            <div className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {trustIndicators.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2.5"
                >
                  <item.icon className="h-4 w-4 shrink-0 text-accent-400" />
                  <span className="text-xs font-medium text-navy-100">{item.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Right: hero visual */}
          <div className="relative animate-scale-in lg:pl-8">
            {heroImage ? (
              <div className="relative overflow-hidden rounded-2xl border border-white/10 shadow-2xl">
                <CatalogueImage
                  src={heroImage.url}
                  alt={heroImage.alt || `${company.name} products`}
                  priority
                  className="aspect-[4/3] w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-navy-950/60 via-transparent to-transparent" />
              </div>
            ) : (
              collage.length > 0 && (
                <div className="grid aspect-[4/3] grid-cols-2 gap-3 rounded-2xl border border-white/10 bg-white/5 p-3 shadow-2xl">
                  {collage.map(({ p, img }, i) => (
                    <a
                      key={p.id}
                      href="#products"
                      className="flex min-h-0 flex-col overflow-hidden rounded-xl bg-white p-2 transition-transform hover:-translate-y-0.5"
                    >
                      <div className="flex min-h-0 flex-1 items-center justify-center">
                        <CatalogueImage
                          src={img.url}
                          alt={img.alt || p.name}
                          priority={i < 2}
                          maxUpscale={2.5}
                          className="h-full w-full object-contain"
                        />
                      </div>
                      <span className="mt-1 truncate text-[11px] font-semibold text-navy-700">{p.name}</span>
                    </a>
                  ))}
                </div>
              )
            )}

            {/* Floating stat card */}
            <div className="absolute -bottom-5 -left-4 hidden rounded-xl border border-navy-100 bg-white p-4 shadow-card-hover sm:block lg:-left-8">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-accent-50 text-accent-600">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <div>
                  <p className="font-display text-2xl font-bold text-navy-900">Since 1992</p>
                  <p className="text-xs text-navy-500">Years of industry experience</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom wave separator */}
      <div className="relative">
        <svg viewBox="0 0 1440 60" className="block w-full" preserveAspectRatio="none" aria-hidden>
          <path d="M0,60 L1440,60 L1440,20 Q720,0 0,20 Z" fill="white" />
        </svg>
      </div>
    </section>
  );
}

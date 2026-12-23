import { Award, BadgeCheck, Send } from 'lucide-react';
import { useEnquiry } from '@/context/EnquiryContext';
import { track } from '@/lib/analytics';
import { useReveal } from '@/hooks/useReveal';
import { company } from '@/config/company';
import { useCatalogue } from '@/context/CatalogueContext';
import { CatalogueImage } from './CatalogueImage';

export function AuthorizedDealer() {
  const { ref, visible } = useReveal();
  const { catalogue } = useCatalogue();
  const { openEnquiry } = useEnquiry();
  // Brands marked "authorized dealer" in the admin; their logos are managed there too.
  const fromCatalogue = catalogue.brands
    .filter((b) => b.isAuthorizedDealer)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const dealers = fromCatalogue.length
    ? fromCatalogue.map((b) => ({ key: b.id, brandId: b.id as string | null, name: b.name, logo: b.logoUrl, note: b.description }))
    : company.dealers.map((name) => ({ key: name, brandId: null as string | null, name, logo: '', note: '' }));

  return (
    <section ref={ref} className="bg-white py-14 sm:py-20 lg:py-24">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div className={`reveal ${visible ? 'is-visible' : ''} text-center`}>
          <span className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-accent-600">
            <Award className="h-4 w-4" />
            Authorized Dealer
          </span>
          <h2 className="mt-3 text-3xl font-bold text-navy-900 sm:text-4xl">
            Trusted Brand Partnerships
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-navy-600">
            {company.name} is an authorized dealer for the following trusted brands in the
            electrical and industrial automation segment.
          </p>
        </div>

        <div className={`reveal ${visible ? 'is-visible' : ''} mt-12 grid gap-6 sm:grid-cols-2`}>
          {dealers.map((d) => (
            <div
              key={d.key}
              className="flex flex-col items-start gap-4 rounded-2xl border border-navy-100 bg-gradient-to-br from-navy-50/60 to-white p-5 shadow-card sm:flex-row sm:items-center sm:gap-5 sm:p-6 transition-all hover:border-accent-200 hover:shadow-card-hover sm:p-8"
            >
              {d.logo ? (
                <div className="flex h-20 w-40 shrink-0 items-center justify-center rounded-xl border border-navy-100 bg-white p-2 sm:w-36">
                  <CatalogueImage
                    src={d.logo}
                    alt={`${d.name} logo`}
                    className="h-full w-full object-contain"
                    fallback={<BadgeCheck className="h-9 w-9 text-accent-500" aria-hidden />}
                  />
                </div>
              ) : (
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-navy-900 shadow-glow">
                  <BadgeCheck className="h-9 w-9 text-accent-400" aria-hidden />
                </div>
              )}
              <div className="min-w-0">
                <h3 className="font-display text-xl font-bold text-navy-900">{d.name}</h3>
                <p className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-green-700">
                  <BadgeCheck className="h-4 w-4" aria-hidden />
                  Authorized Dealer
                </p>
                {d.note && <p className="mt-1 text-[13px] leading-relaxed text-navy-600">{d.note}</p>}
                <button
                  type="button"
                  aria-label={`Send an enquiry about ${d.name}`}
                  onClick={() => {
                    track('enquiry_started', { brand: d.name });
                    openEnquiry(d.brandId ? { kind: 'brand', brandId: d.brandId } : undefined);
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-600"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send enquiry
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

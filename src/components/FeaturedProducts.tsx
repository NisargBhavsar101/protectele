import { Star, ArrowRight } from 'lucide-react';
import { useCatalogue } from '@/context/CatalogueContext';
import { productSummary } from '@/catalogue/selectors';
import { ProductPhoto } from './ProductPhoto';
import { useEnquiry } from '@/context/EnquiryContext';
import { useProductDetail } from '@/context/ProductDetailContext';
import { track } from '@/lib/analytics';
import { useReveal } from '@/hooks/useReveal';

export function FeaturedProducts() {
  const { openEnquiry } = useEnquiry();
  const { openDetail } = useProductDetail();
  const { ref, visible } = useReveal();
  const { products, index } = useCatalogue();
  const featuredProducts = products.filter((p) => p.featured);

  const scrollToProducts = () =>
    document.querySelector('#products')?.scrollIntoView({ behavior: 'smooth' });

  return (
    <section ref={ref} className="bg-white py-14 sm:py-20 lg:py-24" hidden={featuredProducts.length === 0}>
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className={`reveal ${visible ? 'is-visible' : ''} flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end`}>
          <div>
            <span className="text-sm font-semibold uppercase tracking-wider text-accent-600">
              Featured
            </span>
            <h2 className="mt-3 text-3xl font-bold text-navy-900 sm:text-4xl">Featured Products</h2>
          </div>
          <button
            onClick={scrollToProducts}
            type="button"
            className="group inline-flex items-center gap-1.5 py-2 text-sm font-semibold text-accent-600 transition-colors hover:text-accent-700"
          >
            View all products
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </button>
        </div>

        <div className={`reveal ${visible ? 'is-visible' : ''} mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4`}>
          {featuredProducts.map((p) => (
            <div
              key={p.id}
              className="group flex flex-col overflow-hidden rounded-2xl border border-navy-100 bg-white shadow-card transition-all duration-300 hover:-translate-y-1 hover:shadow-card-hover"
            >
              <div className="relative aspect-[4/3] overflow-hidden bg-navy-50">
                <ProductPhoto product={p} imgClassName="transition-transform duration-500 group-hover:scale-105" />
                <span className="absolute left-3 top-3 flex items-center gap-1 rounded-full bg-accent-500 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-white">
                  <Star className="h-3 w-3 fill-white" />
                  Featured
                </span>
              </div>
              <div className="flex flex-1 flex-col p-5">
                <span className="text-xs font-medium text-accent-600">
                  {[p.brandId && index.brandById.get(p.brandId)?.name, index.categoryById.get(p.categoryId)?.name]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <h3 className="mt-1 font-display text-base font-bold text-navy-900">{p.name}</h3>
                <p className="mt-2 line-clamp-2 text-sm text-navy-600">{productSummary(p)}</p>
                <div className="mt-auto flex items-center gap-2 pt-4">
                  <button
                    onClick={() => {
                      track('enquiry_started', { product: p.name });
                      openEnquiry({ kind: 'product', productId: p.id });
                    }}
                    className="flex-1 rounded-lg bg-accent-500 px-3 py-2 text-xs font-semibold text-white transition-all hover:bg-accent-600"
                  >
                    Enquire Now
                  </button>
                  <button
                    onClick={() => {
                      track('product_viewed', { product: p.name });
                      openDetail(p.slug);
                    }}
                    className="rounded-lg border border-navy-200 px-3 py-2 text-xs font-semibold text-navy-700 transition-all hover:border-accent-300"
                  >
                    Details
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

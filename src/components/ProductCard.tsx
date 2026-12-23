import { Send, Eye, Tag, Layers } from 'lucide-react';
import type { Product } from '@/catalogue/types';
import { productSummary } from '@/catalogue/selectors';
import { usedOptions, type FacetSelection } from '@/catalogue/options';
import { ProductPhoto } from './ProductPhoto';
import { AddToEnquiryButton } from './AddToEnquiryButton';
import { useCatalogue } from '@/context/CatalogueContext';
import { useEnquiry } from '@/context/EnquiryContext';
import { useProductDetail } from '@/context/ProductDetailContext';
import { track } from '@/lib/analytics';

interface Props {
  product: Product;
  /** Active website filters, passed on so the detail view opens preselected. */
  filters?: FacetSelection;
}

export function ProductCard({ product, filters }: Props) {
  const { openEnquiry } = useEnquiry();
  const { openDetail } = useProductDetail();
  const { index } = useCatalogue();
  const category = index.categoryById.get(product.categoryId);
  // Product photos plus distinct model photos.
  const photoCount = new Set([...product.images, ...product.variants.flatMap((v) => v.images)].map((i) => i.url)).size;
  const brand = product.brandId ? index.brandById.get(product.brandId) : undefined;
  const models = product.variants.filter((v) => v.isActive);
  const hasModelNumbers = models.some((v) => v.modelNumber);
  // Preview of the first configuration axis, e.g. "M12 · M18 · M30 · M50".
  const preview = usedOptions(product, models)[0];

  const handleEnquire = () => {
    track('enquiry_started', { product: product.name });
    openEnquiry({ kind: 'product', productId: product.id });
  };

  const handleView = () => {
    track('product_viewed', { product: product.name });
    openDetail(product.slug, filters);
  };

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-navy-100 bg-white shadow-card transition-all duration-300 hover:-translate-y-1 hover:shadow-card-hover">
      {/* Image */}
      <button
        type="button"
        onClick={handleView}
        className="relative block aspect-[4/3] overflow-hidden bg-navy-50"
        aria-label={`View details for ${product.name}`}
      >
        <ProductPhoto product={product} imgClassName="transition-transform duration-500 group-hover:scale-105" />
        {product.featured && (
          <span className="absolute left-3 top-3 rounded-full bg-accent-500 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-white shadow-glow">
            Featured
          </span>
        )}
        {category && (
          <span
            className={`absolute right-3 top-3 flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-navy-700 backdrop-blur ${
              product.featured ? 'max-w-[calc(100%-7rem)]' : 'max-w-[calc(100%-1.5rem)]'
            }`}
            title={category.name}
          >
            <Tag className="h-3 w-3 shrink-0" />
            <span className="truncate">{category.name}</span>
          </span>
        )}
        {photoCount > 1 && (
          <span className="absolute bottom-3 right-3 rounded-full bg-navy-900/70 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
            {photoCount} photos
          </span>
        )}
      </button>

      {/* Body */}
      <div className="flex flex-1 flex-col p-5">
        {brand && (
          <span className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-accent-600">
            {brand.name}
          </span>
        )}
        <h3 className="font-display text-base font-bold leading-snug text-navy-900">{product.name}</h3>
        <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-navy-600">{productSummary(product)}</p>

        {models.length > 0 && (
          <div className="mt-3 space-y-1.5">
            <p className="flex items-center gap-1.5 text-xs text-navy-500">
              <Layers className="h-3.5 w-3.5" />
              {models.length === 1 && models[0].modelNumber
                ? `Model ${models[0].modelNumber}`
                : `${models.length} ${hasModelNumbers ? 'model' : 'option'}${models.length > 1 ? 's' : ''} available`}
            </p>
            {preview && preview.values.length > 1 && (
              <p className="flex flex-wrap items-center gap-1" aria-label={`${preview.name} options`}>
                <span className="mr-0.5 text-[11px] font-semibold uppercase tracking-wide text-navy-400">{preview.name}</span>
                {preview.values.slice(0, 4).map((v) => (
                  <span key={v.id} className="rounded bg-navy-50 px-1.5 py-0.5 text-[11px] font-medium text-navy-600">
                    {v.label}
                  </span>
                ))}
                {preview.values.length > 4 && (
                  <span className="text-[11px] font-medium text-navy-400">+{preview.values.length - 4}</span>
                )}
              </p>
            )}
          </div>
        )}

        <div className="mt-auto grid grid-cols-2 gap-2 pt-5">
          <button
            type="button"
            onClick={handleEnquire}
            className="col-span-2 flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-accent-500 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-accent-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-500 active:bg-accent-700"
          >
            <Send className="h-4 w-4 shrink-0" />
            Enquire Now
          </button>
          <button
            type="button"
            onClick={handleView}
            className="flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-navy-200 bg-white px-3 text-xs font-semibold text-navy-700 transition-colors hover:border-accent-300 hover:bg-accent-50 hover:text-accent-600"
            aria-label={`View details for ${product.name}`}
          >
            <Eye className="h-4 w-4 shrink-0" />
            Details
          </button>
          <AddToEnquiryButton
            target={{ kind: 'product', productId: product.id }}
            name={product.name}
            short
            className="h-10 whitespace-nowrap px-3 text-xs"
          />
        </div>
      </div>
    </article>
  );
}

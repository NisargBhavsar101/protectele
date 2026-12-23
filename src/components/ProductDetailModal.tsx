import { useEffect, useRef, useState } from 'react';
import { X, Send, Phone, Tag, CheckCircle2, ChevronLeft, ChevronRight, Building2, Layers, ShieldCheck } from 'lucide-react';
import { productGallery } from '@/catalogue/images';
import { CatalogueImage } from './CatalogueImage';
import { useProductDetail } from '@/context/ProductDetailContext';
import { useEnquiry } from '@/context/EnquiryContext';
import { useCatalogue } from '@/context/CatalogueContext';
import type { ProductVariant, Specification } from '@/catalogue/types';
import { ProductPhoto } from './ProductPhoto';
import { VariantPicker } from './VariantPicker';
import { AddToEnquiryButton } from './AddToEnquiryButton';
import { resolveTarget, type EnquiryTarget } from '@/enquiries/items';
import { facetsToSelection, variantSummary } from '@/catalogue/options';
import { company } from '@/config/company';
import { buildWhatsAppUrl, buildEnquiryWhatsAppMessage, buildTelUrl } from '@/lib/contact';
import { track } from '@/lib/analytics';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';

function groupSpecs(specs: Specification[]): [string, Specification[]][] {
  const groups = new Map<string, Specification[]>();
  for (const s of specs) {
    const key = s.group || 'Specifications';
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.entries()];
}

const formatValue = (s: Specification) => (s.unit ? `${s.value} ${s.unit}` : s.value);

export function ProductDetailModal() {
  const { slug, filters, closeDetail, openDetail } = useProductDetail();
  const { openEnquiry } = useEnquiry();
  const { index, products, catalogue } = useCatalogue();
  const product = slug ? index.productBySlug.get(slug) : undefined;
  const [imageIndex, setImageIndex] = useState(0);
  const [focused, setFocused] = useState<ProductVariant | undefined>();
  const panelRef = useRef<HTMLDivElement>(null);
  useDialogFocus(!!product, panelRef);

  useEffect(() => {
    setImageIndex(0);
    setFocused(undefined);
    panelRef.current?.scrollTo({ top: 0 });
    if (!slug) return;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDetail();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [slug, closeDetail]);

  if (!product) return null;

  const images = productGallery(product, focused);
  const focusedCount = focused?.images.length ?? 0;
  const focusedLabel = focused
    ? focused.modelNumber || focused.name || variantSummary(product, focused) || 'the chosen model'
    : '';
  const focusVariant = (v: ProductVariant | undefined) => {
    setFocused(v);
    setImageIndex(0);
  };
  const current = images.length > 0 ? images[Math.min(imageIndex, images.length - 1)] : undefined;
  const category = index.categoryById.get(product.categoryId);
  const brand = product.brandId ? index.brandById.get(product.brandId) : undefined;
  const family = product.familyId ? index.familyById.get(product.familyId) : undefined;
  // Other series / product lines in the same family, same brand first.
  const siblings = family
    ? products
        .filter((p) => p.familyId === family.id && p.id !== product.id)
        .sort((a, b) => Number(b.brandId === product.brandId) - Number(a.brandId === product.brandId) || a.sortOrder - b.sortOrder)
    : [];

  const step = (d: number) => setImageIndex((i) => (i + d + images.length) % images.length);

  const targetFor = (variant?: ProductVariant): EnquiryTarget =>
    variant ? { kind: 'model', productId: product.id, variantId: variant.id } : { kind: 'product', productId: product.id };

  const handleEnquire = (variant?: ProductVariant) => {
    track('enquiry_started', { product: product.name, model: variant?.modelNumber });
    closeDetail();
    openEnquiry(targetFor(variant));
  };

  const handleBrandEnquire = () => {
    if (!brand) return;
    track('enquiry_started', { brand: brand.name });
    closeDetail();
    openEnquiry({ kind: 'brand', brandId: brand.id });
  };

  // WhatsApp message with the product (and the model being looked at) details attached.
  const handleWhatsApp = () => {
    track('whatsapp_clicked', { product: product.name, model: focused?.modelNumber });
    const item = resolveTarget(targetFor(focused), catalogue, index)?.item;
    window.open(
      buildWhatsAppUrl(buildEnquiryWhatsAppMessage({ items: item ? [{ ...item, quantity: '' }] : [], product: product.name })),
      '_blank',
      'noopener,noreferrer'
    );
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-detail-title"
    >
      <div className="absolute inset-0 bg-navy-950/70 backdrop-blur-sm" onClick={closeDetail} />

      <div ref={panelRef} tabIndex={-1} className="relative z-10 w-full max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl outline-none animate-slide-up max-h-[90vh] max-h-[90dvh] overflow-y-auto scrollbar-thin">
        <button
          onClick={closeDetail}
          className="absolute right-4 top-4 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-navy-700 shadow-card transition-colors hover:bg-white"
          aria-label="Close details"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Gallery */}
        <div className="bg-navy-50">
          <div className="relative aspect-[16/9] overflow-hidden">
            <ProductPhoto key={current?.id ?? 'placeholder'} product={product} image={current} lazy={false} maxUpscale={3} className="animate-fade-in" />
            {focusedCount > 0 && imageIndex < focusedCount && (
              <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-navy-900/80 py-1 pl-3 pr-1 text-xs font-semibold text-white backdrop-blur">
                Photo of {focusedLabel}
                <button
                  type="button"
                  onClick={() => focusVariant(undefined)}
                  className="rounded-full p-0.5 hover:bg-white/20"
                  aria-label="Show all product photos"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            )}
            {product.featured && (
              <span className="absolute left-4 top-4 rounded-full bg-accent-500 px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">
                Featured
              </span>
            )}
            {images.length > 1 && (
              <>
                <button
                  onClick={() => step(-1)}
                  className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-navy-800 shadow-card hover:bg-white"
                  aria-label="Previous image"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  onClick={() => step(1)}
                  className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-navy-800 shadow-card hover:bg-white"
                  aria-label="Next image"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
                <span className="absolute bottom-3 right-3 rounded-full bg-navy-900/70 px-2.5 py-0.5 text-xs font-medium text-white">
                  {imageIndex + 1} / {images.length}
                </span>
              </>
            )}
          </div>
          {images.length > 1 && (
            <div className="flex gap-2 overflow-x-auto px-4 py-3 scrollbar-thin">
              {images.map((img, i) => (
                <button
                  key={img.id}
                  onClick={() => setImageIndex(i)}
                  className={`h-14 w-20 shrink-0 overflow-hidden rounded-lg border-2 bg-white p-1 transition-all ${
                    i === imageIndex ? 'border-accent-500' : 'border-transparent opacity-70 hover:opacity-100'
                  }`}
                  aria-label={`Show image ${i + 1}`}
                  aria-current={i === imageIndex ? 'true' : undefined}
                >
                  <CatalogueImage src={img.url} alt="" className="h-full w-full object-contain" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Content */}
        <div className="p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            {category && (
              <span className="inline-flex items-center gap-1 rounded-full bg-navy-50 px-3 py-1 text-xs font-semibold text-navy-600">
                <Tag className="h-3 w-3" />
                {category.name}
              </span>
            )}
            {brand && (
              <button
                type="button"
                onClick={handleBrandEnquire}
                title={`Enquire about the full ${brand.name} range`}
                className="inline-flex items-center gap-1 rounded-full bg-accent-50 px-3 py-1.5 text-xs font-semibold text-accent-700 transition-colors hover:bg-accent-100"
              >
                <Building2 className="h-3 w-3" />
                {brand.name}
                <span className="font-normal text-accent-700">· enquire about brand</span>
              </button>
            )}
            {brand?.isAuthorizedDealer && (
              <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-3 py-1 text-xs font-semibold text-green-700">
                <ShieldCheck className="h-3 w-3" />
                Authorized dealer
              </span>
            )}
            {family && (
              <span className="inline-flex items-center gap-1 rounded-full border border-navy-100 px-3 py-1 text-xs font-medium text-navy-500">
                <Layers className="h-3 w-3" />
                {family.name}
              </span>
            )}
          </div>

          <h2 id="product-detail-title" className="mt-3 font-display text-2xl font-bold text-navy-900">{product.name}</h2>
          {product.shortDescription && (
            <p className="mt-2 text-navy-600 leading-relaxed">{product.shortDescription}</p>
          )}

          {product.description && (
            <div className="mt-6">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-accent-600">Overview</h3>
              <p className="mt-2 whitespace-pre-line text-navy-700 leading-relaxed">{product.description}</p>
            </div>
          )}

          {product.specifications.length > 0 && (
            <div className="mt-6">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-accent-600">Specifications</h3>
              <div className="mt-3 space-y-4">
                {groupSpecs(product.specifications).map(([group, specs]) => (
                  <div key={group} className="overflow-hidden rounded-xl border border-navy-100">
                    {groupSpecs(product.specifications).length > 1 && (
                      <div className="bg-navy-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-navy-600">
                        {group}
                      </div>
                    )}
                    <dl className="divide-y divide-navy-100">
                      {specs.map((s) => (
                        <div key={s.id} className="grid grid-cols-5 gap-4 px-4 py-2.5 text-sm">
                          <dt className="col-span-2 font-medium text-navy-500">{s.label}</dt>
                          <dd className="col-span-3 text-navy-900">{formatValue(s)}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
            </div>
          )}

          <VariantPicker
            key={product.id}
            product={product}
            initialSelection={facetsToSelection(product, filters)}
            onEnquire={handleEnquire}
            focusedId={focused?.id}
            onFocus={focusVariant}
          />

          {product.applications.length > 0 && (
            <div className="mt-6">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-accent-600">Applications</h3>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {product.applications.map((app) => (
                  <li key={app} className="flex items-center gap-2 text-sm text-navy-700">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-accent-500" />
                    {app}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {siblings.length > 0 && family && (
            <div className="mt-6">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-accent-600">More in {family.name}</h3>
              <ul className="mt-3 flex flex-wrap gap-2">
                {siblings.slice(0, 12).map((p) => {
                  const n = p.variants.filter((v) => v.isActive).length;
                  const b = p.brandId ? index.brandById.get(p.brandId) : undefined;
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => openDetail(p.slug)}
                        className="rounded-lg border border-navy-100 px-3 py-2 text-left text-xs transition-colors hover:border-accent-300 hover:bg-accent-50/40"
                      >
                        <span className="block font-semibold text-navy-800">{p.name}</span>
                        <span className="text-navy-400">
                          {b && b.id !== product.brandId ? `${b.name} · ` : ''}
                          {n > 0 ? `${n} ${p.variants.some((v) => v.modelNumber) ? 'model' : 'option'}${n > 1 ? 's' : ''}` : 'Ask for models'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* CTAs */}
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <button
              onClick={() => handleEnquire(focused)}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-accent-500 px-5 py-3 text-sm font-semibold text-white shadow-glow transition-all hover:bg-accent-600 active:scale-95"
            >
              <Send className="h-4 w-4" />
              {focused ? `Enquire for ${focusedLabel}` : 'Request Product Enquiry'}
            </button>
            <AddToEnquiryButton target={targetFor(focused)} name={focused ? focusedLabel : product.name} />
            <button
              onClick={handleWhatsApp}
              className="flex items-center justify-center gap-2 rounded-lg border border-green-200 bg-green-50 px-5 py-3 text-sm font-semibold text-green-700 transition-all hover:bg-green-100"
            >
              <WhatsAppIcon className="h-4 w-4 text-[#1DAA61]" />
              WhatsApp
            </button>
            <a
              href={buildTelUrl(company.phones[0])}
              onClick={() => track('phone_clicked', { product: product.name })}
              className="flex items-center justify-center gap-2 rounded-lg border border-navy-200 px-5 py-3 text-sm font-semibold text-navy-700 transition-all hover:border-accent-300 hover:text-accent-600"
            >
              <Phone className="h-4 w-4" />
              Call
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

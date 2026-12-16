import type { Catalogue, Product, ProductImage, ProductVariant, Specification } from '@/catalogue/types';
import type { CatalogueIndex } from '@/catalogue/selectors';
import { enquiryLabel } from '@/catalogue/selectors';
import { variantSummary } from '@/catalogue/options';
import { productCoverImage } from '@/catalogue/images';

// What a visitor can put in an enquiry: a whole product, one model of it, or a
// brand's entire range. Targets hold ids only; the details (names, model
// number, specs) are looked up from the live catalogue and snapshotted into an
// EnquiryItem when the enquiry is sent.

export type EnquiryTarget =
  | { kind: 'product'; productId: string }
  | { kind: 'model'; productId: string; variantId: string }
  | { kind: 'brand'; brandId: string };

export type EnquiryItemKind = EnquiryTarget['kind'];

/** One line of a submitted enquiry, as the visitor saw it at the time. */
export interface EnquiryItem {
  kind: EnquiryItemKind;
  productId: string | null;
  variantId: string | null;
  brandId: string | null;
  /** One-line description, e.g. "Industrial Plugs — J20 3 SP (16 Amps · Straight)". */
  label: string;
  productName: string;
  brandName: string;
  categoryName: string;
  familyName: string;
  modelNumber: string;
  /** Chosen option values, e.g. "M18 · PNP · NO". */
  configuration: string;
  /** Key specifications, e.g. "Rated current: 16 A". */
  specs: string[];
  quantity: string;
}

export const targetKey = (t: EnquiryTarget): string =>
  t.kind === 'brand' ? `brand:${t.brandId}` : t.kind === 'model' ? `model:${t.variantId}` : `product:${t.productId}`;

const MAX_SPECS = 8;
const formatSpec = (s: Specification) => `${s.label}: ${s.unit ? `${s.value} ${s.unit}` : s.value}`;

/** Model specs first (they override product specs with the same label), then the product's. */
function keySpecs(p: Product, v?: ProductVariant): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of [...(v?.specifications ?? []), ...p.specifications]) {
    const key = s.label.trim().toLowerCase();
    if (!s.value.trim() || seen.has(key)) continue;
    seen.add(key);
    out.push(formatSpec(s));
    if (out.length >= MAX_SPECS) break;
  }
  return out;
}

export interface ResolvedTarget {
  item: Omit<EnquiryItem, 'quantity'>;
  product?: Product;
  variant?: ProductVariant;
  image?: ProductImage;
  /** Number of published products, for brand targets. */
  productCount?: number;
}

/** Look a target up in the catalogue. Undefined when it no longer exists or is hidden. */
export function resolveTarget(t: EnquiryTarget, catalogue: Catalogue, idx: CatalogueIndex): ResolvedTarget | undefined {
  if (t.kind === 'brand') {
    const brand = idx.brandById.get(t.brandId);
    if (!brand) return undefined;
    const productCount = catalogue.products.filter((p) => p.brandId === brand.id && p.status === 'published').length;
    return {
      productCount,
      image: brand.logoUrl ? { id: brand.id, url: brand.logoUrl, alt: brand.name, isPrimary: true, sortOrder: 0 } : undefined,
      item: {
        kind: 'brand', productId: null, variantId: null, brandId: brand.id,
        label: `${brand.name} — full product range`, productName: '', brandName: brand.name,
        categoryName: '', familyName: '', modelNumber: '', configuration: '', specs: [],
      },
    };
  }
  const product = catalogue.products.find((p) => p.id === t.productId && p.status === 'published');
  if (!product) return undefined;
  const variant = t.kind === 'model' ? product.variants.find((v) => v.id === t.variantId && v.isActive) : undefined;
  if (t.kind === 'model' && !variant) return undefined;
  const brand = product.brandId ? idx.brandById.get(product.brandId) : undefined;
  return {
    product,
    variant,
    image: variant?.images[0] ?? productCoverImage(product),
    item: {
      kind: t.kind,
      productId: product.id,
      variantId: variant?.id ?? null,
      brandId: brand?.id ?? null,
      label: enquiryLabel(product, variant),
      productName: product.name,
      brandName: brand?.name ?? '',
      categoryName: idx.categoryById.get(product.categoryId)?.name ?? '',
      familyName: product.familyId ? idx.familyById.get(product.familyId)?.name ?? '' : '',
      modelNumber: variant?.modelNumber ?? '',
      configuration: variant ? variantSummary(product, variant) : '',
      specs: keySpecs(product, variant),
    },
  };
}

/** One-line summary stored with the enquiry, e.g. "Industrial Plugs (×50); DA Sensors — M18 · PNP". */
export function summarizeItems(items: EnquiryItem[]): string {
  if (items.length === 0) return 'General enquiry';
  return items.map((i) => (i.quantity ? `${i.label} (×${i.quantity})` : i.label)).join('; ').slice(0, 2000);
}

/** Detail line under an item: brand · model · configuration. */
export function itemMeta(i: Pick<EnquiryItem, 'kind' | 'brandName' | 'modelNumber' | 'configuration'>): string {
  return [
    i.kind !== 'brand' && i.brandName,
    i.modelNumber && `Model ${i.modelNumber}`,
    i.configuration && i.configuration !== i.modelNumber ? i.configuration : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** WhatsApp text listing every item; trimmed to stay within what wa.me links accept. */
export function itemsWhatsAppLines(items: EnquiryItem[]): string[] {
  return items.map((i, n) => {
    const head = i.kind === 'brand' ? `${n + 1}. ${i.brandName} — full range` : `${n + 1}. ${i.brandName ? `${i.brandName} ` : ''}${i.productName}`;
    const detail = [i.modelNumber && `Model: ${i.modelNumber}`, i.configuration && i.configuration !== i.modelNumber && `Config: ${i.configuration}`, i.quantity && `Qty: ${i.quantity}`]
      .filter(Boolean)
      .join(' · ');
    return detail ? `${head}\n   ${detail}` : head;
  });
}

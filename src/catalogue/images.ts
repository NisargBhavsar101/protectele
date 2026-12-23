import type { Catalogue, Product, ProductImage, ProductVariant, SiteImageSlot } from './types';

// Where catalogue images are used, and how galleries are assembled.

export type ImageUsage =
  | { kind: 'product'; productId: string; label: string }
  | { kind: 'variant'; productId: string; variantId: string; label: string }
  | { kind: 'brand-logo'; brandId: string; label: string }
  | { kind: 'brand'; brandId: string; label: string }
  | { kind: 'site'; slot: SiteImageSlot; label: string };

export const SITE_SLOT_LABELS: Record<SiteImageSlot, string> = {
  hero: 'Home page hero',
  about: 'About us section',
};

export function variantLabel(v: ProductVariant, index: number): string {
  return v.modelNumber || v.name || `Variant ${index + 1}`;
}

/** Every image URL in the catalogue → the places that use it. */
export function imageUsage(c: Catalogue): Map<string, ImageUsage[]> {
  const map = new Map<string, ImageUsage[]>();
  const add = (url: string, u: ImageUsage) => {
    if (!url) return;
    map.set(url, [...(map.get(url) ?? []), u]);
  };
  for (const p of c.products) {
    for (const img of p.images) add(img.url, { kind: 'product', productId: p.id, label: p.name });
    p.variants.forEach((v, i) => {
      for (const img of v.images) {
        add(img.url, { kind: 'variant', productId: p.id, variantId: v.id, label: `${p.name} › ${variantLabel(v, i)}` });
      }
    });
  }
  for (const b of c.brands) {
    add(b.logoUrl, { kind: 'brand-logo', brandId: b.id, label: `${b.name} logo` });
    for (const img of b.images) add(img.url, { kind: 'brand', brandId: b.id, label: `${b.name} brand image` });
  }
  for (const s of c.siteImages) add(s.url, { kind: 'site', slot: s.slot, label: SITE_SLOT_LABELS[s.slot] });
  return map;
}

export function allImageUrls(c: Catalogue): Set<string> {
  return new Set(imageUsage(c).keys());
}

const primaryFirst = (images: ProductImage[]) => [...images].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));

/**
 * The picture that represents a product on cards: its primary image, else the
 * first model image (products documented only through model photos).
 */
export function productCoverImage(p: Product): ProductImage | undefined {
  const own = p.images.find((i) => i.isPrimary) ?? p.images[0];
  if (own) return own;
  for (const v of p.variants) {
    if (!v.isActive) continue;
    const img = v.images.find((i) => i.isPrimary) ?? v.images[0];
    if (img) return img;
  }
  return undefined;
}

/** Gallery for the detail view: the chosen model's photos first, then the product's. */
export function productGallery(p: Product, variant?: ProductVariant): ProductImage[] {
  const own = primaryFirst(p.images);
  if (variant && variant.images.length > 0) {
    const seen = new Set(variant.images.map((i) => i.url));
    return [...primaryFirst(variant.images), ...own.filter((i) => !seen.has(i.url))];
  }
  if (own.length > 0) return own;
  // No product photos: show every model photo so the gallery isn't empty.
  const seen = new Set<string>();
  return p.variants
    .filter((v) => v.isActive)
    .flatMap((v) => primaryFirst(v.images))
    .filter((i) => (seen.has(i.url) ? false : (seen.add(i.url), true)));
}

/** Accepted image URL forms: https, site paths (/products/x.jpg), local uploads. */
export const IMAGE_URL_PATTERN = /^(https?:\/\/|\/[^/]|local-media:)/i;

/**
 * Photos bundled with the site (public/products, public/brands) have a WebP copy
 * made by scripts/optimize-images.py, about a third of the size. Returns its URL.
 */
export function webpSibling(src: string): string | null {
  return /^\/(products|brands)\/[^?#]+\.(jpe?g|png)$/i.test(src) ? src.replace(/\.(jpe?g|png)$/i, '.webp') : null;
}

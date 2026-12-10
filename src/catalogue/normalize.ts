import type { Brand, Catalogue, Product, ProductImage, ProductOption, Specification } from './types';

// Normalization helpers shared by the UI and mirrored in SQL.
// IMPORTANT: normalizeKey must stay identical to the SQL expression
//   regexp_replace(lower(x), '[^a-z0-9]+', '', 'g')
// used by the generated *_key columns, so client-side duplicate checks agree
// with the database's unique indexes.

/** "CEE EM-45 Limit Switch" → "ceeem45limitswitch" */
export function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** "DA Standard SMPS (24V)" → "da-standard-smps-24v" */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
}

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  // Fallback for non-secure contexts (plain http on a LAN IP).
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** Re-number sortOrder 0..n-1 following array order. */
export function resequence<T extends { sortOrder: number }>(items: T[]): T[] {
  return items.map((item, i) => (item.sortOrder === i ? item : { ...item, sortOrder: i }));
}

function tidySpecs(specs: Specification[]): Specification[] {
  return resequence(
    specs
      .map((s) => ({
        ...s,
        group: s.group.trim(),
        label: s.label.trim(),
        value: s.value.trim(),
        unit: s.unit.trim(),
      }))
      .filter((s) => s.label || s.value)
  );
}

/** Trim, drop empty URLs, re-sequence and keep exactly one primary (if any images). */
export function tidyImages<T extends ProductImage>(images: T[]): T[] {
  const list = resequence(
    images.map((img) => ({ ...img, url: img.url.trim(), alt: img.alt.trim() })).filter((img) => img.url)
  );
  const primary = Math.max(0, list.findIndex((img) => img.isPrimary));
  return list.map((img, i) => (img.isPrimary === (i === primary) ? img : { ...img, isPrimary: i === primary }));
}

export function tidyBrand(b: Brand): Brand {
  return {
    ...b,
    name: b.name.trim(),
    description: b.description.trim(),
    website: b.website.trim(),
    logoUrl: b.logoUrl.trim(),
    images: tidyImages(b.images ?? []),
  };
}

/** Trim strings, drop empty rows, ensure exactly one primary image, re-sequence. */
export function tidyProduct(p: Product): Product {

  const options: ProductOption[] = resequence(
    p.options
      .map((o) => ({
        ...o,
        name: o.name.trim(),
        values: resequence(o.values.map((v) => ({ ...v, label: v.label.trim() })).filter((v) => v.label)),
      }))
      .filter((o) => o.name || o.values.length > 0)
  );
  // Option id → its value ids, to drop selections pointing at removed options/values.
  const validValues = new Map(options.map((o) => [o.id, new Set(o.values.map((v) => v.id))]));
  const cleanSelections = (sel: Record<string, string>) =>
    Object.fromEntries(Object.entries(sel).filter(([o, v]) => v && validValues.get(o)?.has(v)));

  return {
    ...p,
    name: p.name.trim(),
    slug: p.slug.trim(),
    shortDescription: p.shortDescription.trim(),
    description: p.description.trim(),
    applications: p.applications.map((a) => a.trim()).filter(Boolean),
    specifications: tidySpecs(p.specifications),
    options,
    variants: resequence(
      p.variants
        .map((v) => ({
          ...v,
          modelNumber: v.modelNumber.trim(),
          name: v.name.trim(),
          optionValues: cleanSelections(v.optionValues),
          specifications: tidySpecs(v.specifications),
          images: tidyImages(v.images ?? []),
        }))
        .filter(
          (v) =>
            v.modelNumber ||
            v.name ||
            v.specifications.length > 0 ||
            v.images.length > 0 ||
            Object.keys(v.optionValues).length > 0
        )
    ),
    images: tidyImages(p.images),
  };
}

/**
 * Fill fields added after data was first stored (e.g. browser storage from an
 * older version), so older saved catalogues keep working.
 */
export function hydrateProduct(p: Product): Product {
  return {
    ...p,
    images: p.images ?? [],
    options: (p.options ?? []).map((o) => ({ ...o, values: o.values ?? [] })),
    variants: (p.variants ?? []).map((v) => ({ ...v, optionValues: v.optionValues ?? {}, images: v.images ?? [] })),
  };
}

export function hydrateCatalogue(c: Catalogue): Catalogue {
  return {
    ...c,
    families: c.families ?? [],
    brands: (c.brands ?? []).map((b) => ({ ...b, logoUrl: b.logoUrl ?? '', images: b.images ?? [] })),
    products: c.products.map(hydrateProduct),
    siteImages: c.siteImages ?? [],
  };
}

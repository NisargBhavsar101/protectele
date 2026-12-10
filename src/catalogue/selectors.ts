import type { Brand, Catalogue, Category, Product, ProductFamily, ProductVariant } from './types';
import { variantConfig, variantSummary } from './options';

export interface CatalogueIndex {
  categoryById: Map<string, Category>;
  brandById: Map<string, Brand>;
  familyById: Map<string, ProductFamily>;
  productBySlug: Map<string, Product>;
}

export function buildIndex(c: Catalogue): CatalogueIndex {
  return {
    categoryById: new Map(c.categories.map((x) => [x.id, x])),
    brandById: new Map(c.brands.map((x) => [x.id, x])),
    familyById: new Map(c.families.map((x) => [x.id, x])),
    productBySlug: new Map(c.products.map((x) => [x.slug, x])),
  };
}

export function productSummary(p: Product): string {
  return p.shortDescription || p.description;
}

/** Published products only, for the public site. */
export function publicProducts(c: Catalogue): Product[] {
  return c.products.filter((p) => p.status === 'published');
}

/** Product-level text a visitor might search for: names, brand, family, option names, specs. */
export function searchText(p: Product, idx: CatalogueIndex): string {
  return [
    p.name,
    p.shortDescription,
    p.description,
    idx.categoryById.get(p.categoryId)?.name,
    p.brandId ? idx.brandById.get(p.brandId)?.name : '',
    p.familyId ? idx.familyById.get(p.familyId)?.name : '',
    ...p.applications,
    ...p.specifications.map((s) => `${s.label} ${s.value}${s.unit}`),
    ...p.options.map((o) => o.name),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/** Text belonging to one variant: model number, name, option values, spec values. */
export function variantSearchText(p: Product, v: ProductVariant): string {
  return [
    v.modelNumber,
    v.name,
    ...variantConfig(p, v).map((c) => c.value.label),
    ...v.specifications.map((s) => `${s.value}${s.unit}`),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/**
 * Terms of 1–2 characters (NO, NC, M8, 16 …) must match a whole word —
 * otherwise "nc" would match inside "non-contact" and "no" inside "normal".
 * Longer terms match anywhere, also ignoring spaces/dashes ("jb2700" → "JB 2700").
 */
function allTermsIn(text: string, terms: string[]): boolean {
  const compact = text.replace(/[^a-z0-9]+/g, '');
  const words = new Set(text.split(/[^a-z0-9]+/));
  return terms.every((t) => {
    const bare = t.replace(/[^a-z0-9]+/g, '');
    if (bare.length > 0 && bare.length <= 2) return words.has(bare);
    return text.includes(t) || (bare.length > 0 && compact.includes(bare));
  });
}

/**
 * Every term must match (AND search). Model numbers match ignoring spaces/dashes.
 * Variant-specific terms must all be satisfied by the SAME variant, so
 * "PNP NC" only finds products that really have a PNP + NC variant — not one
 * with a PNP NO and an NPN NC variant.
 */
export function matchesQuery(
  p: Product,
  idx: CatalogueIndex,
  query: string,
  { includeInactive = false }: { includeInactive?: boolean } = {}
): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const base = searchText(p, idx);
  if (allTermsIn(base, terms)) return true;
  return p.variants.some(
    (v) => (includeInactive || v.isActive) && allTermsIn(`${base} ${variantSearchText(p, v)}`, terms)
  );
}

/** "J20 3 SP (16 Amps · Straight)", "M18 · PNP · NO" (no model number yet) or "EM 45". */
export function variantDetail(p: Product, v: ProductVariant): string {
  const summary = variantSummary(p, v);
  if (!v.modelNumber) return summary || v.name;
  return summary ? `${v.modelNumber} (${summary})` : v.modelNumber;
}

/** Label used in enquiries, e.g. "DA Inductive Proximity Sensors — M18 · PNP · NO" or "… — EM 45". */
export function enquiryLabel(p: Product, variant?: ProductVariant): string {
  const detail = variant ? variantDetail(p, variant) : '';
  return detail ? `${p.name} — ${detail}` : p.name;
}

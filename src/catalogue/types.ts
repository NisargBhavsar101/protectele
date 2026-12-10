// Catalogue domain model.
// Mirrors the normalized Postgres schema in supabase/migrations, but nested
// (product → options/variants/specs/images/applications) for convenient UI use.
//
// Configurable products (e.g. sensors: NPN/PNP × NO/NC × 2/3-wire × size)
// declare their choice axes as `options`. Each variant states which value it
// has for each option. Only the variants listed exist — the catalogue never
// assumes every combination of option values is available.

export type ProductStatus = 'published' | 'draft';

export interface Category {
  id: string;
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
}

export interface Brand {
  id: string;
  slug: string;
  name: string;
  description: string;
  website: string;
  /** Brand logo (uploaded or a site path). Empty when none has been added. */
  logoUrl: string;
  /** Further brand pictures — catalogue covers, product range shots, banners. */
  images: ProductImage[];
  /** Protect Electricals is an authorized dealer for this brand. */
  isAuthorizedDealer: boolean;
  sortOrder: number;
}

/** A product line, e.g. "Limit Switches" from a given brand. */
export interface ProductFamily {
  id: string;
  slug: string;
  name: string;
  categoryId: string;
  brandId: string | null;
  description: string;
  sortOrder: number;
}

/**
 * An image attached to a product, a model (variant), a brand or a site slot.
 * `url` is an absolute https URL, a site path shipped with the website
 * (/products/…), or `local-media:<id>` for a file uploaded in local mode
 * (stored in this browser's IndexedDB).
 */
export interface ProductImage {
  id: string;
  url: string;
  alt: string;
  isPrimary: boolean;
  sortOrder: number;
}

export interface Specification {
  id: string;
  /** Optional grouping heading, e.g. "Electrical", "Mechanical". */
  group: string;
  label: string;
  value: string;
  unit: string;
  sortOrder: number;
}

/** One choice within an option, e.g. "PNP" within "Output type". */
export interface ProductOptionValue {
  id: string;
  label: string;
  sortOrder: number;
}

/** A configuration axis of a product, e.g. "Output type", "Contact", "Wiring", "Size". */
export interface ProductOption {
  id: string;
  name: string;
  values: ProductOptionValue[];
  sortOrder: number;
}

export interface ProductVariant {
  id: string;
  /**
   * Manufacturer model / part number. Unique across the whole catalogue when
   * set. May be empty if the variant's option values identify it (part number
   * not yet known / supplied on request).
   */
  modelNumber: string;
  name: string;
  isActive: boolean;
  /**
   * Option id → value id for this variant. An option missing here does not
   * apply to this variant (e.g. "Output type" on a 2-wire sensor).
   */
  optionValues: Record<string, string>;
  /** Specs that differ for this variant (override/extend product specs). */
  specifications: Specification[];
  /**
   * Photos of this exact model. Shown first when a visitor picks the model;
   * the product's own images still follow in the gallery.
   */
  images: ProductImage[];
  sortOrder: number;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  categoryId: string;
  brandId: string | null;
  familyId: string | null;
  shortDescription: string;
  description: string;
  applications: string[];
  specifications: Specification[];
  /** Configuration axes. Empty for products that are simply a list of models. */
  options: ProductOption[];
  variants: ProductVariant[];
  images: ProductImage[];
  featured: boolean;
  status: ProductStatus;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** Places on the website whose picture the admin chooses. */
export type SiteImageSlot = 'hero' | 'about';

export interface SiteImage extends ProductImage {
  slot: SiteImageSlot;
}

export interface Catalogue {
  categories: Category[];
  brands: Brand[];
  families: ProductFamily[];
  products: Product[];
  /** Website pictures (hero, about). An empty slot falls back to real product photos. */
  siteImages: SiteImage[];
}

export const EMPTY_CATALOGUE: Catalogue = {
  categories: [],
  brands: [],
  families: [],
  products: [],
  siteImages: [],
};

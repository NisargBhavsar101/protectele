import type { SupabaseClient } from '@supabase/supabase-js';
import type { Brand, Catalogue, Category, Product, ProductFamily, ProductImage, SiteImage, Specification } from './types';
import type { CatalogueRepository } from './repository';
import { CatalogueError } from './repository';
import { tidyBrand } from './normalize';

// ── Row shapes (snake_case, as stored in Postgres) ──────────────────────────

interface CategoryRow { id: string; slug: string; name: string; description: string; sort_order: number }
interface ImageRow { id: string; url: string; alt: string; is_primary: boolean; sort_order: number }
interface BrandRow {
  id: string; slug: string; name: string; description: string; website: string;
  logo_url: string; is_authorized_dealer: boolean; sort_order: number;
  brand_images: ImageRow[];
}
interface SiteImageRow extends ImageRow { slot: SiteImage['slot'] }
interface FamilyRow {
  id: string; slug: string; name: string; category_id: string; brand_id: string | null;
  description: string; sort_order: number;
}
interface SpecRow {
  id: string; variant_id: string | null; spec_group: string; label: string; value: string;
  unit: string; sort_order: number;
}
interface OptionRow {
  id: string; name: string; sort_order: number;
  product_option_values: { id: string; label: string; sort_order: number }[];
}
interface VariantRow {
  id: string; model_number: string; name: string; is_active: boolean; sort_order: number;
  product_variant_option_values: { option_id: string; value_id: string }[];
}
interface ProductRow {
  id: string; slug: string; name: string; category_id: string; brand_id: string | null;
  family_id: string | null; short_description: string; description: string; featured: boolean;
  status: 'draft' | 'published'; sort_order: number; created_at: string; updated_at: string;
  product_options: OptionRow[];
  product_variants: VariantRow[];
  specifications: SpecRow[];
  product_applications: { label: string; sort_order: number }[];
  product_images: (ImageRow & { variant_id: string | null })[];
}

const bySort = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;

const toImages = (rows: ImageRow[]): ProductImage[] =>
  [...rows].sort(bySort).map((i) => ({ id: i.id, url: i.url, alt: i.alt, isPrimary: i.is_primary, sortOrder: i.sort_order }));

const imagePayload = (images: ProductImage[]) =>
  images.map((i) => ({ id: i.id, url: i.url, alt: i.alt, is_primary: i.isPrimary }));

const toSpec = (s: SpecRow): Specification => ({
  id: s.id, group: s.spec_group, label: s.label, value: s.value, unit: s.unit, sortOrder: s.sort_order,
});

function toProduct(r: ProductRow): Product {
  const specs = [...r.specifications].sort(bySort);
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    categoryId: r.category_id,
    brandId: r.brand_id,
    familyId: r.family_id,
    shortDescription: r.short_description,
    description: r.description,
    featured: r.featured,
    status: r.status,
    sortOrder: r.sort_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    applications: [...r.product_applications].sort(bySort).map((a) => a.label),
    images: toImages(r.product_images.filter((i) => !i.variant_id)),
    specifications: specs.filter((s) => !s.variant_id).map(toSpec),
    options: [...(r.product_options ?? [])].sort(bySort).map((o) => ({
      id: o.id,
      name: o.name,
      sortOrder: o.sort_order,
      values: [...o.product_option_values].sort(bySort).map((v) => ({ id: v.id, label: v.label, sortOrder: v.sort_order })),
    })),
    variants: [...r.product_variants].sort(bySort).map((v) => ({
      id: v.id,
      modelNumber: v.model_number,
      name: v.name,
      isActive: v.is_active,
      sortOrder: v.sort_order,
      optionValues: Object.fromEntries((v.product_variant_option_values ?? []).map((s) => [s.option_id, s.value_id])),
      specifications: specs.filter((s) => s.variant_id === v.id).map(toSpec),
      images: toImages(r.product_images.filter((i) => i.variant_id === v.id)),
    })),
  };
}

// ── Friendly error messages for constraint violations ──────────────────────

const CONSTRAINT_MESSAGES: Record<string, string> = {
  categories_slug_uniq: 'Another category already uses this slug.',
  categories_name_uniq: 'A category with this name already exists.',
  brands_slug_uniq: 'Another brand already uses this slug.',
  brands_name_uniq: 'A brand with this name already exists.',
  product_families_slug_uniq: 'Another product family already uses this slug.',
  product_families_name_uniq: 'This product family already exists for the chosen category and brand.',
  products_slug_uniq: 'Another product already uses this URL slug.',
  products_name_uniq: 'A product with this name already exists for this brand.',
  product_variants_model_uniq: 'One of these model numbers is already used by another product.',
  product_variants_identified: 'Each variant needs a model number or at least one option value.',
  product_variants_config_uniq: 'Two variants have the same configuration — change an option or add model numbers.',
  product_options_name_uniq: 'An option name is listed twice.',
  product_option_values_label_uniq: 'An option value is listed twice within one option.',
  specifications_label_uniq: 'A specification label is repeated.',
  product_applications_uniq: 'An application is listed twice.',
  product_images_url_uniq: 'The same image is added twice.',
  product_images_one_primary: 'Only one image can be the primary image.',
  brand_images_url_uniq: 'The same brand image is added twice.',
  brand_images_one_primary: 'Only one brand image can be the primary image.',
  site_images_url_uniq: 'The same website image is added twice.',
  brands_logo_url_format: 'The logo URL must start with https://.',
  products_family_category: 'The product family belongs to a different category.',
  products_family_brand: 'The product family is specific to another brand.',
};

interface PgError { code?: string; message?: string; details?: string }

function toCatalogueError(err: PgError, context: string): CatalogueError {
  const text = `${err.message ?? ''} ${err.details ?? ''}`;
  const constraint = Object.keys(CONSTRAINT_MESSAGES).find((c) => text.includes(c));
  if (constraint) return new CatalogueError(CONSTRAINT_MESSAGES[constraint]);
  if (err.code === '23503') return new CatalogueError(`Cannot ${context}: it is still referenced by other records.`);
  if (err.code === '42501' || /row-level security/i.test(text)) {
    return new CatalogueError('You do not have permission to edit the catalogue. Ask an admin to add your account.');
  }
  return new CatalogueError(`Could not ${context}: ${err.message ?? 'unknown error'}`);
}

// ── Repository ──────────────────────────────────────────────────────────────

// FK hints (!constraint) are required: product_variant_option_values links
// options and values too, and product_images links products and variants, so
// PostgREST would otherwise see several possible relationships and refuse the
// embed as ambiguous.
const PRODUCT_SELECT =
  '*, product_options(id, name, sort_order, ' +
  'product_option_values!product_option_values_option_fk(id, label, sort_order)), ' +
  'product_variants!product_variants_product_id_fkey(*, ' +
  'product_variant_option_values!product_variant_option_values_variant_fk(option_id, value_id)), ' +
  'specifications(*), product_applications(label, sort_order), ' +
  'product_images!product_images_product_id_fkey(*)';

export class SupabaseRepository implements CatalogueRepository {
  readonly mode = 'supabase' as const;
  constructor(private readonly db: SupabaseClient) {}

  async load(): Promise<Catalogue> {
    const [cats, brands, fams, prods, site] = await Promise.all([
      this.db.from('categories').select('id, slug, name, description, sort_order').order('sort_order'),
      this.db
        .from('brands')
        .select('id, slug, name, description, website, logo_url, is_authorized_dealer, sort_order, brand_images(*)')
        .order('sort_order'),
      this.db.from('product_families').select('id, slug, name, category_id, brand_id, description, sort_order').order('sort_order'),
      this.db.from('products').select(PRODUCT_SELECT).order('sort_order'),
      this.db.from('site_images').select('*').order('sort_order'),
    ]);
    const err = cats.error ?? brands.error ?? fams.error ?? prods.error ?? site.error;
    if (err) throw toCatalogueError(err, 'load the catalogue');

    return {
      categories: (cats.data as CategoryRow[]).map((c) => ({
        id: c.id, slug: c.slug, name: c.name, description: c.description, sortOrder: c.sort_order,
      })),
      brands: (brands.data as BrandRow[]).map((b) => ({
        id: b.id, slug: b.slug, name: b.name, description: b.description, website: b.website,
        logoUrl: b.logo_url, isAuthorizedDealer: b.is_authorized_dealer, sortOrder: b.sort_order,
        images: toImages(b.brand_images ?? []),
      })),
      families: (fams.data as FamilyRow[]).map((f) => ({
        id: f.id, slug: f.slug, name: f.name, categoryId: f.category_id, brandId: f.brand_id,
        description: f.description, sortOrder: f.sort_order,
      })),
      products: (prods.data as unknown as ProductRow[]).map(toProduct),
      siteImages: (site.data as SiteImageRow[]).map((i) => ({
        id: i.id, slot: i.slot, url: i.url, alt: i.alt, isPrimary: i.is_primary, sortOrder: i.sort_order,
      })),
    };
  }

  async saveProduct(p: Product) {
    const payload = {
      id: p.id,
      slug: p.slug,
      name: p.name,
      category_id: p.categoryId,
      brand_id: p.brandId,
      family_id: p.familyId,
      short_description: p.shortDescription,
      description: p.description,
      featured: p.featured,
      status: p.status,
      sort_order: p.sortOrder,
      applications: p.applications,
      images: imagePayload(p.images),
      options: p.options.map((o) => ({
        id: o.id,
        name: o.name,
        values: o.values.map((v) => ({ id: v.id, label: v.label })),
      })),
      variants: p.variants.map((v) => ({
        id: v.id,
        model_number: v.modelNumber,
        name: v.name,
        is_active: v.isActive,
        images: imagePayload(v.images),
        option_values: Object.entries(v.optionValues).map(([option_id, value_id]) => ({ option_id, value_id })),
      })),
      specifications: [
        ...p.specifications.map((s) => ({ s, variantId: null as string | null })),
        ...p.variants.flatMap((v) => v.specifications.map((s) => ({ s, variantId: v.id as string | null }))),
      ].map(({ s, variantId }) => ({
        id: s.id, variant_id: variantId, spec_group: s.group, label: s.label, value: s.value, unit: s.unit,
      })),
    };
    const { error } = await this.db.rpc('save_product', { payload });
    if (error) throw toCatalogueError(error, 'save the product');
  }

  async deleteProduct(id: string) {
    const { error } = await this.db.from('products').delete().eq('id', id);
    if (error) throw toCatalogueError(error, 'delete the product');
  }

  async saveCategory(c: Category) {
    const { error } = await this.db.from('categories').upsert({
      id: c.id, slug: c.slug, name: c.name.trim(), description: c.description.trim(), sort_order: c.sortOrder,
    });
    if (error) throw toCatalogueError(error, 'save the category');
  }

  async deleteCategory(id: string) {
    const { error } = await this.db.from('categories').delete().eq('id', id);
    if (error) throw toCatalogueError(error, 'delete the category');
  }

  async saveBrand(brand: Brand) {
    const b = tidyBrand(brand);
    const { error } = await this.db.rpc('save_brand', {
      payload: {
        id: b.id, slug: b.slug, name: b.name, description: b.description, website: b.website,
        logo_url: b.logoUrl, is_authorized_dealer: b.isAuthorizedDealer, sort_order: b.sortOrder,
        images: imagePayload(b.images),
      },
    });
    if (error) throw toCatalogueError(error, 'save the brand');
  }

  async deleteBrand(id: string) {
    const { error } = await this.db.from('brands').delete().eq('id', id);
    if (error) throw toCatalogueError(error, 'delete the brand');
  }

  async saveFamily(f: ProductFamily) {
    const { error } = await this.db.from('product_families').upsert({
      id: f.id, slug: f.slug, name: f.name.trim(), category_id: f.categoryId, brand_id: f.brandId,
      description: f.description.trim(), sort_order: f.sortOrder,
    });
    if (error) throw toCatalogueError(error, 'save the product family');
  }

  async deleteFamily(id: string) {
    const { error } = await this.db.from('product_families').delete().eq('id', id);
    if (error) throw toCatalogueError(error, 'delete the product family');
  }

  async saveSiteImages(images: SiteImage[]) {
    const { error } = await this.db.rpc('save_site_images', {
      payload: images.map((i) => ({ id: i.id, slot: i.slot, url: i.url, alt: i.alt, is_primary: i.isPrimary })),
    });
    if (error) throw toCatalogueError(error, 'save the website images');
  }
}

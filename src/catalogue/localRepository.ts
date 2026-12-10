import type { Catalogue, SiteImage } from './types';
import type { CatalogueRepository } from './repository';
import { CatalogueError } from './repository';
import { seedCatalogue, SEED_TIMESTAMP } from './seed';
import { hydrateCatalogue, tidyBrand } from './normalize';
import {
  validateBrand, validateCategory, validateFamily, validateProduct, validateSiteImages, deletionBlocker,
} from './validation';

// Local mode: the seed catalogue plus any edits, persisted to this browser's
// localStorage (uploaded image files go to IndexedDB, see media.ts). Used when
// Supabase isn't configured, so the site and the admin editor work out of the
// box. Edits are NOT visible to other visitors.

// v5: model, brand and site images. v6: catalogue photos replaced by clean cutouts.
const STORAGE_KEY = 'protect-electricals.catalogue.v6';
// Older versions migrated forward so local edits survive an upgrade.
const PREVIOUS_KEYS = ['protect-electricals.catalogue.v5', 'protect-electricals.catalogue.v4'];

/** Site images that were shipped once and have since been removed or renamed. */
const RETIRED_IMAGES = new Set([
  '/products/jb-plugs-sockets.jpg',
  '/products/jb-pull-cord-beltsway.jpg',
  '/products/jb-limit-switch-page.jpg',
  '/products/pankaj-range.jpg',
]);

function parse(raw: string | null): Catalogue | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Catalogue;
    if (!Array.isArray(parsed.products) || !Array.isArray(parsed.categories)) return null;
    return hydrateCatalogue(parsed);
  } catch {
    return null;
  }
}

/**
 * Bring a catalogue saved by an older version up to date with the seed:
 * products the admin never edited are replaced by their current seed version;
 * edited products only gain seed model photos for models that have none, and
 * brands only gain a seed logo where none is set. Admin choices always win.
 */
function migrate(old: Catalogue): Catalogue {
  const seedProducts = new Map(seedCatalogue.products.map((p) => [p.id, p]));
  const seedBrands = new Map(seedCatalogue.brands.map((b) => [b.id, b]));
  return {
    ...old,
    brands: old.brands.map((b) => {
      const seed = seedBrands.get(b.id);
      return seed && !b.logoUrl && seed.logoUrl ? { ...b, logoUrl: seed.logoUrl } : b;
    }),
    products: old.products.map((p) => {
      const seed = seedProducts.get(p.id);
      if (!seed) return p;
      if (p.updatedAt === SEED_TIMESTAMP) return structuredClone(seed);
      const seedVariants = new Map(seed.variants.map((v) => [v.id, v]));
      const kept = p.images.filter((i) => !RETIRED_IMAGES.has(i.url));
      return {
        ...p,
        images: kept.length === p.images.length ? p.images : kept.length ? kept : structuredClone(seed.images),
        variants: p.variants.map((v) => {
          const sv = seedVariants.get(v.id);
          return sv && v.images.length === 0 && sv.images.length > 0 ? { ...v, images: structuredClone(sv.images) } : v;
        }),
      };
    }),
  };
}

function readStored(): Catalogue | null {
  try {
    const current = parse(localStorage.getItem(STORAGE_KEY));
    if (current) return current;
    for (const key of PREVIOUS_KEYS) {
      const old = parse(localStorage.getItem(key));
      if (old) return migrate(old);
    }
  } catch {
    /* storage unavailable */
  }
  return null;
}

export function hasLocalEdits(): boolean {
  try {
    return [STORAGE_KEY, ...PREVIOUS_KEYS].some((k) => localStorage.getItem(k) !== null);
  } catch {
    return false;
  }
}

export function resetLocalCatalogue(): void {
  try {
    for (const k of [STORAGE_KEY, ...PREVIOUS_KEYS]) localStorage.removeItem(k);
  } catch {
    /* storage unavailable */
  }
}

/** Synchronous read for instant first paint in local mode. */
export function readLocalCatalogue(): Catalogue {
  return readStored() ?? structuredClone(seedCatalogue);
}

function fail(errors: { message: string }[]): never {
  throw new CatalogueError(errors.map((e) => e.message).join('\n'));
}

export class LocalRepository implements CatalogueRepository {
  readonly mode = 'local' as const;
  private data: Catalogue = readLocalCatalogue();

  private commit(next: Catalogue) {
    this.data = next;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      for (const k of PREVIOUS_KEYS) localStorage.removeItem(k);
    } catch {
      throw new CatalogueError('Could not save — browser storage is full or disabled.');
    }
  }

  async load() {
    this.data = readLocalCatalogue();
    return structuredClone(this.data);
  }

  async saveProduct(product: Catalogue['products'][number]) {
    const v = validateProduct(product, this.data);
    if (!v.ok) fail(v.errors);
    const now = new Date().toISOString();
    const exists = this.data.products.some((p) => p.id === product.id);
    const saved = { ...product, updatedAt: now, createdAt: exists ? product.createdAt : now };
    this.commit({
      ...this.data,
      products: exists
        ? this.data.products.map((p) => (p.id === product.id ? saved : p))
        : [...this.data.products, saved],
    });
  }

  async deleteProduct(id: string) {
    this.commit({ ...this.data, products: this.data.products.filter((p) => p.id !== id) });
  }

  async saveCategory(category: Catalogue['categories'][number]) {
    const v = validateCategory(category, this.data);
    if (!v.ok) fail(v.errors);
    this.commit({ ...this.data, categories: upsert(this.data.categories, category) });
  }

  async deleteCategory(id: string) {
    const blocker = deletionBlocker('category', id, this.data);
    if (blocker) throw new CatalogueError(blocker);
    this.commit({ ...this.data, categories: this.data.categories.filter((c) => c.id !== id) });
  }

  async saveBrand(brand: Catalogue['brands'][number]) {
    const tidy = tidyBrand(brand);
    const v = validateBrand(tidy, this.data);
    if (!v.ok) fail(v.errors);
    this.commit({ ...this.data, brands: upsert(this.data.brands, tidy) });
  }

  async deleteBrand(id: string) {
    const blocker = deletionBlocker('brand', id, this.data);
    if (blocker) throw new CatalogueError(blocker);
    this.commit({ ...this.data, brands: this.data.brands.filter((b) => b.id !== id) });
  }

  async saveFamily(family: Catalogue['families'][number]) {
    const v = validateFamily(family, this.data);
    if (!v.ok) fail(v.errors);
    this.commit({ ...this.data, families: upsert(this.data.families, family) });
  }

  async deleteFamily(id: string) {
    const blocker = deletionBlocker('family', id, this.data);
    if (blocker) throw new CatalogueError(blocker);
    this.commit({ ...this.data, families: this.data.families.filter((f) => f.id !== id) });
  }

  async saveSiteImages(images: SiteImage[]) {
    const v = validateSiteImages(images);
    if (!v.ok) fail(v.errors);
    this.commit({ ...this.data, siteImages: images });
  }
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  return list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];
}

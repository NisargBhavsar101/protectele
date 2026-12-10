import type { Brand, Catalogue, Category, Product, ProductFamily, SiteImage } from './types';

export type CatalogueMode = 'local' | 'supabase';

/**
 * Storage-agnostic catalogue persistence.
 * Implementations: LocalRepository (browser storage, seed data) and
 * SupabaseRepository (Postgres). UI code depends only on this interface.
 */
export interface CatalogueRepository {
  readonly mode: CatalogueMode;
  /** Admins receive drafts too; the public only gets published products. */
  load(): Promise<Catalogue>;
  saveProduct(product: Product): Promise<void>;
  deleteProduct(id: string): Promise<void>;
  saveCategory(category: Category): Promise<void>;
  deleteCategory(id: string): Promise<void>;
  saveBrand(brand: Brand): Promise<void>;
  deleteBrand(id: string): Promise<void>;
  saveFamily(family: ProductFamily): Promise<void>;
  deleteFamily(id: string): Promise<void>;
  /** Replace all website images (hero, about …). */
  saveSiteImages(images: SiteImage[]): Promise<void>;
}

/** Error with a message safe to show to admins. */
export class CatalogueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CatalogueError';
  }
}

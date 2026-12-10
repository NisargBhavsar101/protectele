import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Brand, Catalogue, Category, Product, ProductFamily, SiteImage } from '@/catalogue/types';
import { EMPTY_CATALOGUE } from '@/catalogue/types';
import type { CatalogueMode, CatalogueRepository } from '@/catalogue/repository';
import { LocalRepository, readLocalCatalogue } from '@/catalogue/localRepository';
import { SupabaseRepository } from '@/catalogue/supabaseRepository';
import { buildIndex, publicProducts, type CatalogueIndex } from '@/catalogue/selectors';
import { tidyBrand, tidyImages, tidyProduct } from '@/catalogue/normalize';
import {
  validateBrand, validateCategory, validateFamily, validateProduct, validateSiteImages, deletionBlocker,
} from '@/catalogue/validation';
import { CatalogueError } from '@/catalogue/repository';
import { allImageUrls, imageUsage } from '@/catalogue/images';
import { LocalMediaStore, SupabaseMediaStore, type MediaFile, type MediaStore } from '@/catalogue/media';
import { PRODUCT_IMAGE_BUCKET, supabase } from '@/lib/supabase';

export interface BulkResult {
  saved: number;
  failed: { name: string; message: string }[];
}

export type BulkProgress = (done: number, total: number) => void;

export interface ImportTaxonomy {
  categories: Category[];
  brands: Brand[];
  families: ProductFamily[];
}

interface CatalogueContextValue {
  mode: CatalogueMode;
  /** Full catalogue as visible to the current user (admins also see drafts). */
  catalogue: Catalogue;
  /** Published products only — use for public-facing UI. */
  products: Product[];
  index: CatalogueIndex;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  /** Store an image file (browser storage locally, Supabase Storage live) and return its URL. */
  uploadImage: (file: File, folder: string) => Promise<string>;
  /** Every uploaded file, for the media library. */
  listMedia: () => Promise<MediaFile[]>;
  /** Delete an uploaded file. Refused while the catalogue still uses it. */
  deleteMedia: (url: string) => Promise<void>;
  /** True for URLs of uploaded files (as opposed to site paths or external links). */
  isUploaded: (url: string) => boolean;
  saveSiteImages: (images: SiteImage[]) => Promise<void>;
  saveProduct: (p: Product) => Promise<Product>;
  deleteProduct: (id: string) => Promise<void>;
  saveCategory: (c: Category) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  saveBrand: (b: Brand) => Promise<void>;
  deleteBrand: (id: string) => Promise<void>;
  saveFamily: (f: ProductFamily) => Promise<void>;
  deleteFamily: (id: string) => Promise<void>;
  /** Save many products with a single reload at the end. Continues past failures. */
  saveProducts: (products: Product[], onProgress?: BulkProgress) => Promise<BulkResult>;
  deleteProducts: (ids: string[], onProgress?: BulkProgress) => Promise<BulkResult>;
  /** Create the taxonomy an import needs, then save its products. */
  importProducts: (taxonomy: ImportTaxonomy, products: Product[], onProgress?: BulkProgress) => Promise<BulkResult>;
}

const CatalogueContext = createContext<CatalogueContextValue | null>(null);

function createRepository(): CatalogueRepository {
  return supabase ? new SupabaseRepository(supabase) : new LocalRepository();
}

function createMediaStore(): MediaStore {
  return supabase ? new SupabaseMediaStore(supabase, PRODUCT_IMAGE_BUCKET) : new LocalMediaStore();
}

function assertValid(result: { ok: boolean; errors: { message: string }[] }) {
  if (!result.ok) throw new CatalogueError(result.errors.map((e) => e.message).join('\n'));
}

export function CatalogueProvider({ children }: { children: ReactNode }) {
  const [repo] = useState(createRepository);
  const [media] = useState(createMediaStore);
  // Files uploaded since the last save. An editor may upload, then replace or
  // remove before saving; those files are never in the saved catalogue, so
  // they're tracked here to be cleaned up with the next save.
  const pendingUploads = useRef(new Set<string>());
  // Local mode renders instantly from storage/seed; Supabase mode waits for the network.
  const [catalogue, setCatalogue] = useState<Catalogue>(() =>
    repo.mode === 'local' ? readLocalCatalogue() : EMPTY_CATALOGUE
  );
  const [loading, setLoading] = useState(repo.mode === 'supabase');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<Catalogue | null> => {
    try {
      setError(null);
      const next = await repo.load();
      setCatalogue(next);
      return next;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load catalogue');
      return null;
    } finally {
      setLoading(false);
    }
  }, [repo]);
  const refresh = useCallback(async () => {
    await load();
  }, [load]);

  useEffect(() => {
    void refresh();
    // Reload when an admin signs in/out so drafts appear/disappear.
    const sub = supabase?.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') void refresh();
    });
    return () => sub?.data.subscription.unsubscribe();
  }, [refresh]);

  // Live updates: reload when the catalogue changes elsewhere, so the public
  // website reflects admin edits without a page refresh.
  //  • Supabase: Realtime signal row bumped by triggers on every catalogue table.
  //  • Local mode: edits made in another tab of this browser.
  //  • Fallback: reload when a visitor returns to a tab left in the background.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // One save touches several tables; collapse the burst into one reload.
    const schedule = (delay = 600) => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), delay);
    };

    const channel = supabase
      ?.channel(`catalogue-live-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'catalogue_revision' }, () => schedule())
      .subscribe();

    const onStorage = (e: StorageEvent) => {
      if (e.key?.startsWith('protect-electricals.catalogue')) schedule(100);
    };
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 60_000) schedule(0);
    };
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(timer);
      if (channel) void supabase?.removeChannel(channel);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [load]);

  const value = useMemo<CatalogueContextValue>(() => {
    // Save, reload, then delete uploaded files that the change stopped using
    // (a replaced or removed image). Files still used elsewhere are kept.
    const mutate = async (fn: () => Promise<void>) => {
      const candidates = new Set([...allImageUrls(catalogue), ...pendingUploads.current]);
      await fn();
      const after = await load();
      if (!after) return;
      const stillUsed = allImageUrls(after);
      pendingUploads.current.clear();
      const orphans = [...candidates].filter((u) => !stillUsed.has(u) && media.owns(u));
      await Promise.allSettled(orphans.map((u) => media.remove(u)));
    };

    // Run fn for each item, collecting failures instead of stopping at the first.
    const each = async <T,>(items: T[], name: (t: T) => string, fn: (t: T) => Promise<void>, onProgress?: BulkProgress) => {
      const res: BulkResult = { saved: 0, failed: [] };
      for (const [i, item] of items.entries()) {
        try {
          await fn(item);
          res.saved++;
        } catch (e) {
          res.failed.push({ name: name(item), message: e instanceof Error ? e.message : 'Unknown error' });
        }
        onProgress?.(i + 1, items.length);
      }
      return res;
    };

    return {
      mode: repo.mode,
      catalogue,
      products: publicProducts(catalogue),
      index: buildIndex(catalogue),
      loading,
      error,
      refresh,
      uploadImage: async (file, folder) => {
        const url = await media.upload(file, folder);
        pendingUploads.current.add(url);
        return url;
      },
      listMedia: () => media.list(),
      isUploaded: (url) => media.owns(url),
      deleteMedia: async (url) => {
        const users = imageUsage(catalogue).get(url);
        if (users?.length) {
          throw new CatalogueError(`Still used by ${users.map((u) => u.label).join(', ')} — remove it there first.`);
        }
        await media.remove(url);
      },
      saveSiteImages: (images) => {
        const tidy = (['hero', 'about'] as const).flatMap((slot) => tidyImages(images.filter((i) => i.slot === slot)));
        assertValid(validateSiteImages(tidy));
        return mutate(() => repo.saveSiteImages(tidy));
      },
      saveProduct: async (p) => {
        const tidy = tidyProduct(p);
        assertValid(validateProduct(tidy, catalogue));
        await mutate(() => repo.saveProduct(tidy));
        return tidy;
      },
      deleteProduct: (id) => mutate(() => repo.deleteProduct(id)),
      saveCategory: (c) => {
        assertValid(validateCategory(c, catalogue));
        return mutate(() => repo.saveCategory(c));
      },
      deleteCategory: (id) => {
        const b = deletionBlocker('category', id, catalogue);
        if (b) return Promise.reject(new CatalogueError(b));
        return mutate(() => repo.deleteCategory(id));
      },
      saveBrand: (brand) => {
        const b = tidyBrand(brand);
        assertValid(validateBrand(b, catalogue));
        return mutate(() => repo.saveBrand(b));
      },
      deleteBrand: (id) => {
        const b = deletionBlocker('brand', id, catalogue);
        if (b) return Promise.reject(new CatalogueError(b));
        return mutate(() => repo.deleteBrand(id));
      },
      saveFamily: (f) => {
        assertValid(validateFamily(f, catalogue));
        return mutate(() => repo.saveFamily(f));
      },
      deleteFamily: (id) => {
        const b = deletionBlocker('family', id, catalogue);
        if (b) return Promise.reject(new CatalogueError(b));
        return mutate(() => repo.deleteFamily(id));
      },
      saveProducts: async (products, onProgress) => {
        let res: BulkResult = { saved: 0, failed: [] };
        await mutate(async () => {
          res = await each(products, (p) => p.name, (p) => repo.saveProduct(tidyProduct(p)), onProgress);
        });
        return res;
      },
      deleteProducts: async (ids, onProgress) => {
        const name = (id: string) => catalogue.products.find((p) => p.id === id)?.name ?? id;
        let res: BulkResult = { saved: 0, failed: [] };
        await mutate(async () => {
          res = await each(ids, name, (id) => repo.deleteProduct(id), onProgress);
        });
        return res;
      },
      importProducts: async (taxonomy, products, onProgress) => {
        let res: BulkResult = { saved: 0, failed: [] };
        await mutate(async () => {
          // Taxonomy first; a failure here would make every product fail, so stop.
          for (const c of taxonomy.categories) await repo.saveCategory(c);
          for (const b of taxonomy.brands) await repo.saveBrand(tidyBrand(b));
          for (const f of taxonomy.families) await repo.saveFamily(f);
          res = await each(products, (p) => p.name, (p) => repo.saveProduct(p), onProgress);
        });
        return res;
      },
    };
  }, [repo, media, catalogue, loading, error, load, refresh]);

  return <CatalogueContext.Provider value={value}>{children}</CatalogueContext.Provider>;
}

export function useCatalogue() {
  const ctx = useContext(CatalogueContext);
  if (!ctx) throw new Error('useCatalogue must be used within CatalogueProvider');
  return ctx;
}

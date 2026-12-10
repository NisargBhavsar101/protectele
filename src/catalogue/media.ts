import type { SupabaseClient } from '@supabase/supabase-js';
import { CatalogueError } from './repository';
import { slugify } from './normalize';

// Image file storage, separate from catalogue records.
//
//   • Local mode  → files live in this browser's IndexedDB and are referenced
//                   as `local-media:<id>`. <CatalogueImage> turns them into
//                   object URLs when rendering.
//   • Supabase    → files live in the public `product-images` storage bucket
//                   and are referenced by their public URL.
//
// Catalogue records only ever hold the URL string, so the same image can be
// used by several products/models/brands, and replacing a file means pointing
// the record at a new URL. Files no longer referenced anywhere are removed
// after a save (see CatalogueContext) or from the media library.

export const LOCAL_MEDIA_PREFIX = 'local-media:';

export interface MediaFile {
  url: string;
  name: string;
  size: number;
  type: string;
  /** Upload folder, e.g. "product-da-capacitive-proximity-sensors". */
  folder: string;
  createdAt: string;
}

export interface MediaStore {
  readonly kind: 'local' | 'supabase';
  /** Store a file and return the URL to save in the catalogue. */
  upload(file: File, folder: string): Promise<string>;
  /** Delete a stored file. URLs this store doesn't own are ignored. */
  remove(url: string): Promise<void>;
  /** Every file this store holds. */
  list(): Promise<MediaFile[]>;
  /** True when this store uploaded the URL (so it may delete it). */
  owns(url: string): boolean;
}

// ── Preparing uploads ───────────────────────────────────────────────────────

const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const MAX_STORED_BYTES = 8 * 1024 * 1024;
const MAX_EDGE = 2000;
const RECOMPRESS_ABOVE_BYTES = 1.2 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'image/avif'];
export const IMAGE_ACCEPT = ACCEPTED.join(',');

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Validate an image and shrink oversized photos (phone photos are often
 * 4000px / 5 MB) to at most 2000px on the long edge. Small images, GIFs and
 * SVGs are stored untouched.
 */
export async function prepareImage(file: File): Promise<File> {
  if (!ACCEPTED.includes(file.type)) {
    throw new CatalogueError(`"${file.name}" isn't a supported image. Use JPG, PNG, WebP, GIF, AVIF or SVG.`);
  }
  if (file.size > MAX_INPUT_BYTES) throw new CatalogueError(`"${file.name}" is larger than 25 MB.`);
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') {
    if (file.size > MAX_STORED_BYTES) throw new CatalogueError(`"${file.name}" is larger than 8 MB.`);
    return file;
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new CatalogueError(`"${file.name}" could not be read — the file may be damaged.`);
  }
  const { width, height } = bitmap;
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  if (scale === 1 && file.size <= RECOMPRESS_ABOVE_BYTES) {
    bitmap.close();
    return file;
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    return file;
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  // WebP keeps transparency (logos) and is much smaller than PNG/JPEG.
  let blob = await canvasToBlob(canvas, 'image/webp', 0.86);
  if (!blob || blob.type !== 'image/webp') blob = await canvasToBlob(canvas, 'image/jpeg', 0.88);
  if (!blob || blob.size >= file.size) {
    if (file.size > MAX_STORED_BYTES) throw new CatalogueError(`"${file.name}" is larger than 8 MB.`);
    return file;
  }
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.' + ext, { type: blob.type });
}

function storedName(file: File): { base: string; ext: string } {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const base = slugify(file.name.replace(/\.[^.]+$/, '')) || 'image';
  return { base, ext };
}

// ── Local (IndexedDB) ───────────────────────────────────────────────────────

const DB_NAME = 'protect-electricals-media';
const STORE = 'files';

interface LocalRecord {
  id: string;
  blob: Blob;
  name: string;
  type: string;
  size: number;
  folder: string;
  createdAt: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new CatalogueError('This browser cannot store images (IndexedDB unavailable).'));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new CatalogueError('Could not open image storage in this browser.'));
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        t.oncomplete = () => resolve(req.result);
        t.onerror = () => {
          const name = t.error?.name;
          reject(
            new CatalogueError(
              name === 'QuotaExceededError'
                ? 'Browser storage is full — remove unused images in Images → Media library.'
                : 'Image storage failed in this browser.'
            )
          );
        };
      })
  );
}

const localId = (url: string) => (url.startsWith(LOCAL_MEDIA_PREFIX) ? url.slice(LOCAL_MEDIA_PREFIX.length) : null);

// Object URLs are created once per file and reused by every <img> that shows it.
const objectUrlCache = new Map<string, Promise<string | null>>();

/** Resolve a `local-media:` URL to an object URL (null if the file is gone). */
export function resolveLocalMedia(url: string): Promise<string | null> {
  const id = localId(url);
  if (!id) return Promise.resolve(url);
  let p = objectUrlCache.get(id);
  if (!p) {
    p = tx<LocalRecord | undefined>('readonly', (s) => s.get(id))
      .then((rec) => (rec ? URL.createObjectURL(rec.blob) : null))
      .catch(() => null);
    objectUrlCache.set(id, p);
  }
  return p;
}

function newMediaId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${rand}`;
}

export class LocalMediaStore implements MediaStore {
  readonly kind = 'local' as const;

  owns(url: string) {
    return url.startsWith(LOCAL_MEDIA_PREFIX);
  }

  async upload(input: File, folder: string): Promise<string> {
    const file = await prepareImage(input);
    const { base, ext } = storedName(file);
    const rec: LocalRecord = {
      id: newMediaId(),
      blob: file,
      name: `${base}.${ext}`,
      type: file.type,
      size: file.size,
      folder,
      createdAt: new Date().toISOString(),
    };
    await tx('readwrite', (s) => s.put(rec));
    return LOCAL_MEDIA_PREFIX + rec.id;
  }

  async remove(url: string) {
    const id = localId(url);
    if (!id) return;
    await tx('readwrite', (s) => s.delete(id));
    const cached = objectUrlCache.get(id);
    objectUrlCache.delete(id);
    cached?.then((u) => u && URL.revokeObjectURL(u));
  }

  async list(): Promise<MediaFile[]> {
    const all = await tx<LocalRecord[]>('readonly', (s) => s.getAll() as IDBRequest<LocalRecord[]>);
    return all.map((r) => ({
      url: LOCAL_MEDIA_PREFIX + r.id,
      name: r.name,
      size: r.size,
      type: r.type,
      folder: r.folder,
      createdAt: r.createdAt,
    }));
  }
}

// ── Supabase Storage ────────────────────────────────────────────────────────

export class SupabaseMediaStore implements MediaStore {
  readonly kind = 'supabase' as const;
  private readonly publicPrefix: string;

  constructor(private readonly db: SupabaseClient, private readonly bucket: string) {
    // e.g. https://x.supabase.co/storage/v1/object/public/product-images/
    this.publicPrefix = db.storage.from(bucket).getPublicUrl('x').data.publicUrl.replace(/x$/, '');
  }

  owns(url: string) {
    return url.startsWith(this.publicPrefix);
  }

  async upload(input: File, folder: string): Promise<string> {
    const file = await prepareImage(input);
    const { base, ext } = storedName(file);
    const path = `${slugify(folder) || 'unsorted'}/${Date.now()}-${base}.${ext}`;
    const { error } = await this.db.storage.from(this.bucket).upload(path, file, {
      cacheControl: '31536000',
      contentType: file.type,
      upsert: false,
    });
    if (error) throw new CatalogueError(`Upload failed: ${error.message}`);
    return this.db.storage.from(this.bucket).getPublicUrl(path).data.publicUrl;
  }

  async remove(url: string) {
    if (!this.owns(url)) return;
    const path = decodeURIComponent(url.slice(this.publicPrefix.length).split('?')[0]);
    const { error } = await this.db.storage.from(this.bucket).remove([path]);
    if (error) throw new CatalogueError(`Could not delete the image: ${error.message}`);
  }

  async list(): Promise<MediaFile[]> {
    const bucket = this.db.storage.from(this.bucket);
    const root = await bucket.list('', { limit: 1000 });
    if (root.error) throw new CatalogueError(`Could not list images: ${root.error.message}`);
    // Uploads are stored one folder deep (<folder>/<file>). Folders have no id.
    const folders = root.data.filter((e) => !e.id).map((e) => e.name);
    const files = root.data.filter((e) => e.id).map((e) => ({ folder: '', e }));
    const nested = await Promise.all(
      folders.map(async (folder) => {
        const res = await bucket.list(folder, { limit: 1000, sortBy: { column: 'created_at', order: 'desc' } });
        if (res.error) throw new CatalogueError(`Could not list images: ${res.error.message}`);
        return res.data.filter((e) => e.id).map((e) => ({ folder, e }));
      })
    );
    return [...files, ...nested.flat()].map(({ folder, e }) => {
      const path = folder ? `${folder}/${e.name}` : e.name;
      const meta = (e.metadata ?? {}) as { size?: number; mimetype?: string };
      return {
        url: bucket.getPublicUrl(path).data.publicUrl,
        name: e.name,
        size: meta.size ?? 0,
        type: meta.mimetype ?? '',
        folder,
        createdAt: e.created_at ?? '',
      };
    });
  }
}

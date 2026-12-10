import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import {
  ArrowLeft, ArrowRight, Check, FolderOpen, ImagePlus, Link2, Loader2, RefreshCw, Search, Star, Trash2, Upload, X,
} from 'lucide-react';
import type { ProductImage } from '@/catalogue/types';
import { useCatalogue } from '@/context/CatalogueContext';
import { newId } from '@/catalogue/normalize';
import { imageUsage, IMAGE_URL_PATTERN } from '@/catalogue/images';
import { IMAGE_ACCEPT, type MediaFile } from '@/catalogue/media';
import { seedCatalogue } from '@/catalogue/seed';
import { CatalogueImage } from '@/components/CatalogueImage';
import type { ValidationIssue } from '@/catalogue/validation';
import { btn, IssueText, TextInput } from './ui';
import { move } from './listOps';

// Reusable image editing for products, models, brands and website slots.
// Nothing is saved until the surrounding form is saved; replaced or removed
// uploads are deleted from storage after that save (see CatalogueContext).

const fileList = (files: FileList | File[] | null) => Array.from(files ?? []).filter((f) => f.size > 0);

function useUploader(folder: string) {
  const { uploadImage } = useCatalogue();
  const [busy, setBusy] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);

  /** Upload files in order; returns the URLs that succeeded. */
  const upload = async (files: File[]): Promise<{ url: string; name: string }[]> => {
    setErrors([]);
    setBusy(files.length);
    const done: { url: string; name: string }[] = [];
    const failed: string[] = [];
    for (const f of files) {
      try {
        done.push({ url: await uploadImage(f, folder), name: f.name });
      } catch (e) {
        failed.push(e instanceof Error ? e.message : `"${f.name}" could not be uploaded.`);
      } finally {
        setBusy((n) => n - 1);
      }
    }
    setErrors(failed);
    return done;
  };
  return { upload, busy, errors, clearErrors: () => setErrors([]) };
}

function useFileDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const props = {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
    },
    onDrop: (e: DragEvent) => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      setOver(false);
      onFiles(fileList(e.dataTransfer.files));
    },
  };
  return { over, props };
}

/** Pretty alt text from a file name: "j20-3-sp_front.jpg" → "j20 3 sp front". */
const altFromFile = (name: string) => name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();

// ── Multi-image manager ─────────────────────────────────────────────────────

interface ManagerProps {
  images: ProductImage[];
  onChange: (images: ProductImage[]) => void;
  /** Storage folder for uploads, e.g. "product-da-capacitive-sensors". */
  folder: string;
  /** Alt text given to new images; the admin can refine it per image. */
  defaultAlt: string;
  /** Validation issues keyed "<path>.<index>.url|alt". */
  issues?: Map<string, ValidationIssue>;
  path?: string;
  emptyText?: string;
  compact?: boolean;
}

export function ImageManager({
  images, onChange, folder, defaultAlt, issues, path = 'images', emptyText, compact,
}: ManagerProps) {
  const { upload, busy, errors, clearErrors } = useUploader(folder);
  const fileRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const replaceIndex = useRef(-1);
  const [replacing, setReplacing] = useState<number | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  // Keep the latest list for async callbacks (uploads finish after re-renders).
  const latest = useRef(images);
  latest.current = images;

  const append = (added: { url: string; alt: string }[]) => {
    const cur = latest.current;
    const fresh = added.filter((a) => !cur.some((i) => i.url === a.url));
    if (fresh.length === 0) return;
    onChange([
      ...cur,
      ...fresh.map((a, k) => ({
        id: newId(),
        url: a.url,
        alt: a.alt,
        isPrimary: cur.length === 0 && k === 0,
        sortOrder: cur.length + k,
      })),
    ]);
  };

  const addFiles = async (files: File[]) => {
    if (files.length === 0) return;
    const done = await upload(files);
    append(done.map((d) => ({ url: d.url, alt: defaultAlt || altFromFile(d.name) })));
  };

  const replaceWith = async (index: number, file: File | undefined) => {
    if (!file) return;
    setReplacing(index);
    const [done] = await upload([file]);
    setReplacing(null);
    if (done) onChange(latest.current.map((img, i) => (i === index ? { ...img, url: done.url } : img)));
  };

  const remove = (index: number) => {
    const next = images.filter((_, i) => i !== index);
    if (images[index].isPrimary && next.length) next[0] = { ...next[0], isPrimary: true };
    onChange(next);
  };

  const addLink = () => {
    const url = link.trim();
    if (!IMAGE_URL_PATTERN.test(url)) return;
    append([{ url, alt: defaultAlt }]);
    setLink('');
    setLinkOpen(false);
  };

  const { over, props: dropProps } = useFileDrop((files) => void addFiles(files));
  const listIssue = issues?.get(path);

  return (
    <div {...dropProps} className={`relative rounded-xl ${over ? 'ring-2 ring-accent-400 ring-offset-2' : ''}`}>
      <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} multiple hidden onChange={(e) => {
        void addFiles(fileList(e.target.files));
        e.target.value = '';
      }} />
      <input ref={replaceRef} type="file" accept={IMAGE_ACCEPT} hidden onChange={(e) => {
        void replaceWith(replaceIndex.current, e.target.files?.[0]);
        e.target.value = '';
      }} />

      {listIssue && <IssueText issue={listIssue} />}

      <ul className={`grid gap-3 ${compact ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
        {images.map((img, i) => {
          const urlIssue = issues?.get(`${path}.${i}.url`);
          const altIssue = issues?.get(`${path}.${i}.alt`);
          return (
            <li
              key={img.id}
              className={`flex flex-col overflow-hidden rounded-xl border bg-white ${
                img.isPrimary ? 'border-accent-300 ring-1 ring-accent-200' : urlIssue ? 'border-red-300' : 'border-navy-100'
              }`}
            >
              <div className={`relative ${compact ? 'h-28' : 'h-40'} bg-navy-50/60 p-2`}>
                <CatalogueImage src={img.url} alt={img.alt} className="h-full w-full object-contain" />
                {replacing === i && (
                  <div className="absolute inset-0 flex items-center justify-center bg-white/70">
                    <Loader2 className="h-5 w-5 animate-spin text-navy-500" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onChange(images.map((x, j) => ({ ...x, isPrimary: j === i })))}
                  aria-pressed={img.isPrimary}
                  title={img.isPrimary ? 'Primary image' : 'Make primary'}
                  className={`absolute left-2 top-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide shadow-sm transition-colors ${
                    img.isPrimary ? 'bg-accent-500 text-white' : 'bg-white/90 text-navy-500 hover:text-accent-600'
                  }`}
                >
                  <Star className={`h-3 w-3 ${img.isPrimary ? 'fill-white' : ''}`} />
                  {img.isPrimary ? 'Primary' : 'Set primary'}
                </button>
              </div>
              <div className="flex flex-1 flex-col gap-2 p-2">
                <TextInput
                  value={img.alt}
                  onChange={(e) => onChange(images.map((x, j) => (j === i ? { ...x, alt: e.target.value } : x)))}
                  placeholder="Describe the image (alt text)"
                  aria-label={`Alt text for image ${i + 1}`}
                  issue={altIssue}
                  className="!py-1.5 text-xs"
                />
                <IssueText issue={urlIssue} />
                <div className="mt-auto flex items-center justify-between">
                  <div className="flex">
                    <button type="button" className={btn.icon} disabled={i === 0} onClick={() => onChange(move(images, i, -1))} aria-label="Move earlier">
                      <ArrowLeft className="h-4 w-4" />
                    </button>
                    <button type="button" className={btn.icon} disabled={i === images.length - 1} onClick={() => onChange(move(images, i, 1))} aria-label="Move later">
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex">
                    <button
                      type="button"
                      className={btn.icon}
                      disabled={busy > 0}
                      title="Replace with another file"
                      aria-label={`Replace image ${i + 1}`}
                      onClick={() => {
                        replaceIndex.current = i;
                        replaceRef.current?.click();
                      }}
                    >
                      <RefreshCw className="h-4 w-4" />
                    </button>
                    <button type="button" className={`${btn.icon} hover:!text-red-600`} onClick={() => remove(i)} title="Remove" aria-label={`Remove image ${i + 1}`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            </li>
          );
        })}

        {/* Drop / add tile */}
        <li>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy > 0}
            className={`flex h-full ${compact ? 'min-h-[9rem]' : 'min-h-[12rem]'} w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 text-center transition-colors ${
              over ? 'border-accent-400 bg-accent-50' : 'border-navy-200 text-navy-500 hover:border-accent-300 hover:bg-accent-50/40 hover:text-accent-700'
            }`}
          >
            {busy > 0 ? (
              <>
                <Loader2 className="h-6 w-6 animate-spin" />
                <span className="text-xs font-semibold">Uploading {busy}…</span>
              </>
            ) : (
              <>
                <Upload className="h-6 w-6" />
                <span className="text-sm font-semibold">Upload images</span>
                <span className="text-[11px] text-navy-400">or drop files here · JPG, PNG, WebP</span>
              </>
            )}
          </button>
        </li>
      </ul>

      {images.length === 0 && emptyText && <p className="mt-2 text-xs text-navy-500">{emptyText}</p>}

      {errors.length > 0 && (
        <div className="mt-3 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
          <span className="flex-1 whitespace-pre-line">{errors.join('\n')}</span>
          <button type="button" onClick={clearErrors} aria-label="Dismiss"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className={btn.ghost} onClick={() => setLibraryOpen(true)}>
          <FolderOpen className="h-3.5 w-3.5" />
          Choose from library
        </button>
        <button type="button" className={btn.ghost} onClick={() => setLinkOpen((o) => !o)} aria-expanded={linkOpen}>
          <Link2 className="h-3.5 w-3.5" />
          Add by link
        </button>
      </div>

      {linkOpen && (
        <div className="mt-2 flex gap-2">
          <TextInput
            autoFocus
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addLink();
              }
            }}
            placeholder="https://… (only images you have the right to use)"
            className="text-xs"
            aria-label="Image link"
          />
          <button type="button" className={btn.secondary} onClick={addLink} disabled={!IMAGE_URL_PATTERN.test(link.trim())}>
            <ImagePlus className="h-4 w-4" />
            Add
          </button>
        </div>
      )}

      {libraryOpen && (
        <LibraryPicker
          multiple
          exclude={new Set(images.map((i) => i.url))}
          onClose={() => setLibraryOpen(false)}
          onPick={(picked) => {
            append(picked.map((p) => ({ url: p.url, alt: p.alt || defaultAlt })));
            setLibraryOpen(false);
          }}
        />
      )}
    </div>
  );
}

// ── Single image (brand logo) ───────────────────────────────────────────────

interface SingleProps {
  url: string;
  onChange: (url: string) => void;
  folder: string;
  label: string;
  issue?: ValidationIssue;
  hint?: ReactNode;
}

export function SingleImageField({ url, onChange, folder, label, issue, hint }: SingleProps) {
  const { upload, busy, errors } = useUploader(folder);
  const fileRef = useRef<HTMLInputElement>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    const [done] = await upload([file]);
    if (done) onChange(done.url);
  };
  const { over, props: dropProps } = useFileDrop((files) => void pick(files[0]));

  return (
    <div {...dropProps} className={`flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center ${over ? 'border-accent-400 bg-accent-50' : 'border-navy-100'}`}>
      <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} hidden onChange={(e) => {
        void pick(e.target.files?.[0]);
        e.target.value = '';
      }} />
      <div className="flex h-20 w-full shrink-0 items-center justify-center rounded-lg bg-navy-50/60 p-2 sm:w-40">
        {busy > 0 ? (
          <Loader2 className="h-5 w-5 animate-spin text-navy-400" />
        ) : url ? (
          <CatalogueImage src={url} alt={label} className="h-full w-full object-contain" />
        ) : (
          <span className="text-xs text-navy-400">No {label.toLowerCase()}</span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn.secondary} onClick={() => fileRef.current?.click()} disabled={busy > 0}>
            {url ? <RefreshCw className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
            {url ? 'Replace' : 'Upload'}
          </button>
          <button type="button" className={btn.ghost} onClick={() => setLibraryOpen(true)}>
            <FolderOpen className="h-3.5 w-3.5" />
            Library
          </button>
          {url && (
            <button type="button" className={`${btn.ghost} hover:!text-red-600`} onClick={() => onChange('')}>
              <Trash2 className="h-3.5 w-3.5" />
              Remove
            </button>
          )}
        </div>
        {errors.length > 0 ? (
          <p className="mt-2 text-xs text-red-600">{errors.join(' ')}</p>
        ) : issue ? (
          <IssueText issue={issue} />
        ) : (
          hint && <p className="mt-2 text-xs text-navy-400">{hint}</p>
        )}
      </div>
      {libraryOpen && (
        <LibraryPicker
          exclude={new Set(url ? [url] : [])}
          onClose={() => setLibraryOpen(false)}
          onPick={([p]) => {
            if (p) onChange(p.url);
            setLibraryOpen(false);
          }}
        />
      )}
    </div>
  );
}

// ── Library picker ──────────────────────────────────────────────────────────

interface LibraryItem {
  url: string;
  alt: string;
  usedBy: string[];
  uploaded: boolean;
}

/** Every image already available: catalogue photos, shipped catalogue crops and uploads. */
export function useImageLibrary() {
  const { catalogue, listMedia, isUploaded } = useCatalogue();
  const [files, setFiles] = useState<MediaFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    listMedia()
      .then((f) => live && setFiles(f))
      .catch((e) => {
        if (!live) return;
        setFiles([]);
        setError(e instanceof Error ? e.message : 'Could not list uploaded images');
      });
    return () => {
      live = false;
    };
  }, [listMedia, version]);

  const items = useMemo(() => {
    const usage = imageUsage(catalogue);
    const map = new Map<string, LibraryItem>();
    const add = (url: string, alt: string) => {
      if (!url) return;
      const cur = map.get(url);
      if (cur) {
        if (!cur.alt && alt) cur.alt = alt;
        return;
      }
      map.set(url, { url, alt, usedBy: (usage.get(url) ?? []).map((u) => u.label), uploaded: isUploaded(url) });
    };
    const all = (c: typeof catalogue) => [
      ...c.products.flatMap((p) => [...p.images, ...p.variants.flatMap((v) => v.images)]),
      ...c.brands.flatMap((b) => [...b.images, { url: b.logoUrl, alt: `${b.name} logo` }]),
      ...c.siteImages,
    ];
    for (const img of all(catalogue)) add(img.url, img.alt);
    // Catalogue crops shipped with the site stay pickable even after being unassigned.
    for (const img of all(seedCatalogue)) add(img.url, img.alt);
    for (const f of files ?? []) add(f.url, altFromFile(f.name));
    return [...map.values()];
  }, [catalogue, files, isUploaded]);

  return { items, loading: files === null, error, reload: () => setVersion((v) => v + 1), files };
}

function LibraryPicker({
  onPick, onClose, exclude, multiple,
}: {
  onPick: (items: LibraryItem[]) => void;
  onClose: () => void;
  exclude: Set<string>;
  multiple?: boolean;
}) {
  const { items, loading, error } = useImageLibrary();
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = items.filter((it) => {
    if (exclude.has(it.url)) return false;
    const hay = `${it.alt} ${it.usedBy.join(' ')} ${it.url}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });

  const toggle = (url: string) =>
    setChosen((c) => (c.includes(url) ? c.filter((u) => u !== url) : multiple ? [...c, url] : [url]));

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Image library">
      <div className="absolute inset-0 bg-navy-950/60" onClick={onClose} />
      <div className="relative flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b border-navy-100 px-5 py-4">
          <h3 className="font-display text-base font-bold text-navy-900">Image library</h3>
          <div className="relative ml-auto w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-navy-400" />
            <TextInput autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by model, product, brand…" className="pl-9" aria-label="Search images" />
          </div>
          <button type="button" className={btn.icon} onClick={onClose} aria-label="Close"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 scrollbar-thin">
          {error && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{error}</p>}
          {shown.length === 0 ? (
            <p className="py-12 text-center text-sm text-navy-500">
              {loading ? 'Loading…' : q ? 'No images match your search.' : 'No other images yet — upload some first.'}
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {shown.map((it) => {
                const on = chosen.includes(it.url);
                return (
                  <li key={it.url}>
                    <button
                      type="button"
                      onClick={() => toggle(it.url)}
                      onDoubleClick={() => onPick([it])}
                      aria-pressed={on}
                      className={`group relative flex w-full flex-col overflow-hidden rounded-xl border text-left transition-all ${
                        on ? 'border-accent-500 ring-2 ring-accent-200' : 'border-navy-100 hover:border-accent-300'
                      }`}
                    >
                      <div className="h-28 bg-navy-50/60 p-2">
                        <CatalogueImage src={it.url} alt={it.alt} className="h-full w-full object-contain" />
                      </div>
                      <div className="p-2">
                        <p className="line-clamp-2 text-[11px] font-medium leading-snug text-navy-700">{it.alt || 'Untitled image'}</p>
                        <p className="mt-0.5 truncate text-[10px] text-navy-400">
                          {it.usedBy.length ? `Used: ${it.usedBy[0]}${it.usedBy.length > 1 ? ` +${it.usedBy.length - 1}` : ''}` : it.uploaded ? 'Uploaded · unused' : 'Catalogue photo · unused'}
                        </p>
                      </div>
                      {on && (
                        <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-accent-500 text-white">
                          <Check className="h-4 w-4" />
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-navy-100 px-5 py-3">
          <p className="text-xs text-navy-500">
            {multiple ? 'Select one or more images.' : 'Select an image.'} The same file can be used in several places.
          </p>
          <div className="flex gap-2">
            <button type="button" className={btn.secondary} onClick={onClose}>Cancel</button>
            <button
              type="button"
              className={btn.primary}
              disabled={chosen.length === 0}
              onClick={() => onPick(items.filter((it) => chosen.includes(it.url)))}
            >
              {multiple && chosen.length > 1 ? `Add ${chosen.length} images` : 'Use image'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

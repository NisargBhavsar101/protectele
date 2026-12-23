import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle2, HardDrive, Loader2, Save, Search, Trash2 } from 'lucide-react';
import type { Product, SiteImage, SiteImageSlot } from '@/catalogue/types';
import { useCatalogue } from '@/context/CatalogueContext';
import { imageUsage, productCoverImage, SITE_SLOT_LABELS } from '@/catalogue/images';
import { CatalogueImage } from '@/components/CatalogueImage';
import { ImageManager, useImageLibrary } from './ImageManager';
import { btn, ConfirmButton, Section, Select, TextInput } from './ui';

type Filter = 'all' | 'no-product-photo' | 'models-missing' | 'complete';

const SLOT_HINTS: Record<SiteImageSlot, string> = {
  hero: 'Large picture beside the headline. Empty = a collage of featured product photos.',
  about: 'Picture under the company story. Empty = no picture is shown there.',
};

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export function ImagesTab({ onEdit }: { onEdit: (p: Product) => void }) {
  return (
    <div className="space-y-6">
      <Coverage onEdit={onEdit} />
      <SiteImages />
      <MediaLibrary />
    </div>
  );
}

// ── Coverage: which products and models still need photos ─────────────────

function Coverage({ onEdit }: { onEdit: (p: Product) => void }) {
  const { catalogue, index } = useCatalogue();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');

  const rows = useMemo(
    () =>
      catalogue.products.map((p) => {
        const models = p.variants.filter((v) => v.isActive);
        return {
          p,
          cover: productCoverImage(p),
          brand: p.brandId ? index.brandById.get(p.brandId)?.name ?? '' : '',
          own: p.images.length,
          models: models.length,
          modelsWithPhotos: models.filter((v) => v.images.length > 0).length,
        };
      }),
    [catalogue.products, index]
  );

  const stats = {
    withPhoto: rows.filter((r) => r.cover).length,
    models: rows.reduce((n, r) => n + r.models, 0),
    modelsWithPhotos: rows.reduce((n, r) => n + r.modelsWithPhotos, 0),
    logos: catalogue.brands.filter((b) => b.logoUrl).length,
  };

  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rows.filter((r) => {
    if (filter === 'no-product-photo' && r.cover) return false;
    if (filter === 'models-missing' && !(r.models > 0 && r.modelsWithPhotos < r.models)) return false;
    if (filter === 'complete' && !(r.cover && r.modelsWithPhotos === r.models)) return false;
    const hay = `${r.p.name} ${r.brand} ${r.p.variants.map((v) => v.modelNumber).join(' ')}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });

  return (
    <Section
      title="Photo coverage"
      description="Which products and models have photos. Products without a photo show a branded “photo coming soon” card — never a stock picture."
    >
      <dl className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Products with a photo', stats.withPhoto, catalogue.products.length],
          ['Models with their own photo', stats.modelsWithPhotos, stats.models],
          ['Brands with a logo', stats.logos, catalogue.brands.length],
        ].map(([label, n, total]) => (
          <div key={label as string} className="rounded-xl border border-navy-100 p-3">
            <dt className="text-xs text-navy-500">{label}</dt>
            <dd className="mt-1 font-display text-xl font-bold text-navy-900">
              {n}
              <span className="text-sm font-medium text-navy-400"> / {total}</span>
            </dd>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-navy-100">
              <div className="h-full rounded-full bg-accent-500" style={{ width: `${total ? ((n as number) / (total as number)) * 100 : 0}%` }} />
            </div>
          </div>
        ))}
        <div className="col-span-2 flex items-center rounded-xl border border-dashed border-navy-200 p-3 text-xs text-navy-500 lg:col-span-1">
          Model photos are shown when a visitor picks that model. Models without one fall back to the product photos.
        </div>
      </dl>

      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-navy-400" />
          <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product, brand or model number" className="pl-9" aria-label="Search products" />
        </div>
        <Select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="sm:!w-60" aria-label="Filter">
          <option value="all">All products ({rows.length})</option>
          <option value="no-product-photo">No photo at all</option>
          <option value="models-missing">Some models without a photo</option>
          <option value="complete">Fully photographed</option>
        </Select>
      </div>

      <ul className="divide-y divide-navy-100 overflow-hidden rounded-xl border border-navy-100">
        {shown.map((r) => (
          <li key={r.p.id} className="flex flex-wrap items-center gap-3 px-3 py-2 sm:flex-nowrap">
            <div className="h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-navy-50 p-1">
              {r.cover ? (
                <CatalogueImage src={r.cover.url} alt="" className="h-full w-full object-contain" />
              ) : (
                <span className="flex h-full items-center justify-center text-navy-300"><Camera className="h-4 w-4" /></span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-navy-900">{r.p.name}</p>
              <p className="flex flex-wrap items-center gap-x-3 text-xs text-navy-500">
                {r.brand && <span>{r.brand}</span>}
                <span>{r.own} product photo{r.own === 1 ? '' : 's'}</span>
                {r.models > 0 && (
                  <span className={r.modelsWithPhotos === r.models ? 'text-green-700' : ''}>
                    {r.modelsWithPhotos}/{r.models} models photographed
                  </span>
                )}
              </p>
            </div>
            {!r.cover ? (
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" aria-label="No photo" />
            ) : r.modelsWithPhotos === r.models ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" aria-label="Complete" />
            ) : null}
            <button type="button" className={`${btn.ghost} w-full whitespace-nowrap border border-navy-200 sm:w-auto sm:border-0`} onClick={() => onEdit(r.p)}>
              Manage photos
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="px-4 py-8 text-center text-sm text-navy-500">Nothing matches.</li>}
      </ul>
    </Section>
  );
}

// ── Website images (hero / about) ───────────────────────────────────────────

function SiteImages() {
  const { catalogue, saveSiteImages } = useCatalogue();
  const [draft, setDraft] = useState<SiteImage[]>(catalogue.siteImages);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(catalogue.siteImages);
  // Show the saved (tidied) version after a save or reload.
  useEffect(() => setDraft(catalogue.siteImages), [catalogue.siteImages]);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await saveSiteImages(draft);
      setMessage({ ok: true, text: 'Website images saved.' });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'Save failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Website images"
      description="Pictures used outside the product catalogue. Use your own shop, stock or team photos — not generic internet pictures."
      action={
        <button type="button" className={btn.primary} onClick={() => void save()} disabled={busy || !dirty}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save website images
        </button>
      }
    >
      <div className="grid gap-6 lg:grid-cols-2">
        {(Object.keys(SITE_SLOT_LABELS) as SiteImageSlot[]).map((slot) => (
          <div key={slot}>
            <h4 className="text-sm font-semibold text-navy-800">{SITE_SLOT_LABELS[slot]}</h4>
            <p className="mb-3 text-xs text-navy-500">{SLOT_HINTS[slot]} The primary image is shown.</p>
            <ImageManager
              compact
              images={draft.filter((i) => i.slot === slot)}
              onChange={(images) =>
                setDraft((d) => [...d.filter((i) => i.slot !== slot), ...images.map((i) => ({ ...i, slot }))])
              }
              folder={`site-${slot}`}
              defaultAlt=""
            />
          </div>
        ))}
      </div>
      {message && (
        <p className={`mt-4 rounded-lg px-3 py-2 text-sm ${message.ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>{message.text}</p>
      )}
    </Section>
  );
}

// ── Media library: uploaded files ───────────────────────────────────────────

function MediaLibrary() {
  const { catalogue, deleteMedia, mode } = useCatalogue();
  const { files, loading, error, reload } = useImageLibrary();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const usage = useMemo(() => imageUsage(catalogue), [catalogue]);

  const list = [...(files ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const unused = list.filter((f) => !usage.has(f.url));
  const total = list.reduce((n, f) => n + f.size, 0);

  const remove = async (urls: string[]) => {
    setBusy(true);
    setMessage(null);
    const failed: string[] = [];
    for (const u of urls) {
      try {
        await deleteMedia(u);
      } catch (e) {
        failed.push(e instanceof Error ? e.message : 'Delete failed');
      }
    }
    if (failed.length) setMessage(failed.join('\n'));
    reload();
    setBusy(false);
  };

  return (
    <Section
      title="Media library"
      description={
        mode === 'local'
          ? 'Files you uploaded, stored in this browser. They are not visible to other visitors until Supabase is connected.'
          : 'Files you uploaded to Supabase Storage. Replaced or removed images are deleted automatically when you save.'
      }
      action={
        unused.length > 0 ? (
          <ConfirmButton
            onConfirm={() => void remove(unused.map((f) => f.url))}
            disabled={busy}
            label={`Delete ${unused.length} unused`}
            confirmLabel={`Delete ${unused.length} file${unused.length > 1 ? 's' : ''} permanently?`}
            icon={<Trash2 className="h-4 w-4" />}
          />
        ) : undefined
      }
    >
      <p className="mb-3 flex items-center gap-2 text-xs text-navy-500">
        <HardDrive className="h-3.5 w-3.5" />
        {list.length} uploaded file{list.length === 1 ? '' : 's'} · {formatSize(total)}
        {unused.length > 0 && <span className="text-amber-700">· {unused.length} not used anywhere</span>}
      </p>
      {error && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{error}</p>}
      {message && <p className="mb-3 whitespace-pre-line rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{message}</p>}
      {loading ? (
        <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-navy-400" /></div>
      ) : list.length === 0 ? (
        <p className="rounded-xl border border-dashed border-navy-200 px-4 py-8 text-center text-sm text-navy-500">
          No uploads yet. Upload photos from a product, model, brand or the website images above. Catalogue photos
          shipped with the site are listed in each editor's “Choose from library”.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {list.map((f) => {
            const users = usage.get(f.url) ?? [];
            return (
              <li key={f.url} className={`flex flex-col overflow-hidden rounded-xl border ${users.length ? 'border-navy-100' : 'border-amber-200'}`}>
                <div className="h-28 bg-navy-50/60 p-2">
                  <CatalogueImage src={f.url} alt={f.name} className="h-full w-full object-contain" />
                </div>
                <div className="flex flex-1 flex-col gap-1 p-2 text-[11px]">
                  <p className="truncate font-medium text-navy-700" title={f.name}>{f.name}</p>
                  <p className="text-navy-400">{formatSize(f.size)}</p>
                  <p className={`line-clamp-2 ${users.length ? 'text-navy-500' : 'text-amber-700'}`} title={users.map((u) => u.label).join('\n')}>
                    {users.length ? `Used by ${users.map((u) => u.label).join(', ')}` : 'Not used'}
                  </p>
                  {!users.length && (
                    <button type="button" className={`${btn.ghost} mt-auto self-start !px-0 hover:!bg-transparent hover:!text-red-600`} disabled={busy} onClick={() => void remove([f.url])}>
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

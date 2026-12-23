import { useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, Eye, EyeOff, FileSpreadsheet, ImageOff, Loader2, Plus, Search, Star, StarOff, Trash2, X } from 'lucide-react';
import type { Product } from '@/catalogue/types';
import { useCatalogue } from '@/context/CatalogueContext';
import { matchesQuery } from '@/catalogue/selectors';
import { productCoverImage } from '@/catalogue/images';
import { CatalogueImage } from '@/components/CatalogueImage';
import { normalizeKey } from '@/catalogue/normalize';
import { exportSheets } from '@/catalogue/bulk';
import { datedName, downloadSpreadsheet } from '@/lib/spreadsheet';
import type { BulkResult } from '@/context/CatalogueContext';
import { btn, ConfirmButton, Select, TextInput } from './ui';

interface Props {
  onEdit: (p: Product) => void;
  onCreate: () => void;
}

/** Groups of products whose normalized names collide (across brands). */
function findSimilarNames(products: Product[]): Set<string> {
  const byKey = new Map<string, string[]>();
  for (const p of products) {
    const k = normalizeKey(p.name);
    byKey.set(k, [...(byKey.get(k) ?? []), p.id]);
  }
  return new Set([...byKey.values()].filter((ids) => ids.length > 1).flat());
}

export function ProductList({ onEdit, onCreate }: Props) {
  const { catalogue, index, saveProducts, deleteProducts } = useCatalogue();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [brand, setBrand] = useState('all');
  const [status, setStatus] = useState<'all' | 'published' | 'draft' | 'featured' | 'incomplete'>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const similar = useMemo(() => findSimilarNames(catalogue.products), [catalogue.products]);

  const isIncomplete = (p: Product) =>
    p.images.length === 0 || !p.shortDescription || p.specifications.length + p.variants.length === 0;

  const rows = useMemo(
    () =>
      catalogue.products
        .filter(
          (p) =>
            (category === 'all' || p.categoryId === category) &&
            (brand === 'all' || (brand === 'none' ? !p.brandId : p.brandId === brand)) &&
            (status === 'all' ||
              (status === 'incomplete' ? isIncomplete(p) : status === 'featured' ? p.featured : p.status === status)) &&
            matchesQuery(p, index, query, { includeInactive: true })
        )
        .sort((a, b) => a.name.localeCompare(b.name)),
    [catalogue.products, index, query, category, brand, status]
  );

  // Selection survives filtering; ids of deleted products drop out.
  const selectedProducts = catalogue.products.filter((p) => selected.has(p.id));
  const allVisibleSelected = rows.length > 0 && rows.every((p) => selected.has(p.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAllVisible = () =>
    setSelected((s) => {
      const next = new Set(s);
      for (const p of rows) {
        if (allVisibleSelected) next.delete(p.id);
        else next.add(p.id);
      }
      return next;
    });

  const report = (verb: string, res: BulkResult) => {
    if (res.failed.length === 0) {
      setNotice({ tone: 'ok', text: `${res.saved} product${res.saved === 1 ? '' : 's'} ${verb}. The website is updated.` });
    } else {
      setNotice({
        tone: 'error',
        text: `${res.saved} ${verb}, ${res.failed.length} failed: ${res.failed.map((f) => `${f.name} (${f.message})`).join('; ')}`,
      });
    }
  };

  const runBulk = async (label: string, verb: string, fn: (progress: (d: number, t: number) => void) => Promise<BulkResult>) => {
    setNotice(null);
    setBusy(label);
    try {
      report(verb, await fn((d, t) => setBusy(`${label} ${d}/${t}…`)));
    } catch (e) {
      setNotice({ tone: 'error', text: e instanceof Error ? e.message : 'Something went wrong.' });
    } finally {
      setBusy(null);
    }
  };

  const bulkUpdate = (label: string, verb: string, patch: Partial<Product>) => {
    const targets = selectedProducts.filter((p) => Object.entries(patch).some(([k, v]) => p[k as keyof Product] !== v));
    if (targets.length === 0) {
      setNotice({ tone: 'ok', text: `All selected products are already ${verb}.` });
      return;
    }
    void runBulk(label, verb, (progress) => saveProducts(targets.map((p) => ({ ...p, ...patch })), progress));
  };

  const toggleFeatured = (p: Product) =>
    void runBulk(p.featured ? 'Unfeaturing' : 'Featuring', p.featured ? 'unfeatured' : 'featured', () =>
      saveProducts([{ ...p, featured: !p.featured }])
    );

  const exportSelected = (format: 'csv' | 'xlsx') => {
    const list = selectedProducts.length ? selectedProducts : rows;
    downloadSpreadsheet(format, datedName('protect-products'), exportSheets(list, catalogue));
  };

  const totals = {
    all: catalogue.products.length,
    published: catalogue.products.filter((p) => p.status === 'published').length,
    variants: catalogue.products.reduce((n, p) => n + p.variants.length, 0),
    incomplete: catalogue.products.filter(isIncomplete).length,
  };

  return (
    <div>
      {/* Summary */}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Products', totals.all],
          ['Published', totals.published],
          ['Models & configurations', totals.variants],
          ['Need details', totals.incomplete],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-navy-100 bg-white px-4 py-3 shadow-card">
            <dt className="text-xs font-medium text-navy-500">{label}</dt>
            <dd className="mt-0.5 font-display text-2xl font-bold tabular-nums text-navy-900">{value}</dd>
          </div>
        ))}
      </dl>

      {/* Toolbar */}
      <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-navy-400" />
          <TextInput
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, model number, spec…"
            className="pl-9"
            aria-label="Search products"
          />
        </div>
        <div className="grid grid-cols-3 gap-2 lg:flex">
          <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter by category" className="lg:!w-44">
            <option value="all">All categories</option>
            {catalogue.categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
          <Select value={brand} onChange={(e) => setBrand(e.target.value)} aria-label="Filter by brand" className="lg:!w-40">
            <option value="all">All brands</option>
            <option value="none">No brand</option>
            {catalogue.brands.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Filter by status" className="lg:!w-36">
            <option value="all">Any status</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="featured">Featured</option>
            <option value="incomplete">Needs details</option>
          </Select>
        </div>
        <button type="button" className={btn.primary} onClick={onCreate}>
          <Plus className="h-4 w-4" />
          New product
        </button>
      </div>

      {notice && (
        <div
          role="status"
          className={`mt-4 flex items-start gap-3 rounded-xl px-4 py-3 text-sm ${
            notice.tone === 'ok' ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'
          }`}
        >
          <p className="flex-1">{notice.text}</p>
          <button type="button" onClick={() => setNotice(null)} className="shrink-0 opacity-60 hover:opacity-100" aria-label="Dismiss">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Bulk actions */}
      {selected.size > 0 && (
        <div className="sticky top-[60px] z-20 mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-navy-800 bg-navy-900 px-3 py-2 text-white shadow-card-hover">
          <span className="px-1 text-sm font-semibold tabular-nums">{selected.size} selected</span>
          <span className="mx-1 h-5 w-px bg-navy-700" />
          {busy ? (
            <span className="flex items-center gap-2 px-2 text-sm text-navy-200">
              <Loader2 className="h-4 w-4 animate-spin" />
              {busy}
            </span>
          ) : (
            <>
              <BarButton icon={<Star className="h-4 w-4" />} onClick={() => bulkUpdate('Featuring', 'featured', { featured: true })}>Feature</BarButton>
              <BarButton icon={<StarOff className="h-4 w-4" />} onClick={() => bulkUpdate('Unfeaturing', 'unfeatured', { featured: false })}>Unfeature</BarButton>
              <BarButton icon={<Eye className="h-4 w-4" />} onClick={() => bulkUpdate('Publishing', 'published', { status: 'published' })}>Publish</BarButton>
              <BarButton icon={<EyeOff className="h-4 w-4" />} onClick={() => bulkUpdate('Hiding', 'moved to draft', { status: 'draft' })}>Move to draft</BarButton>
              <BarButton icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => exportSelected('xlsx')}>Excel</BarButton>
              <BarButton icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => exportSelected('csv')}>CSV</BarButton>
              <ConfirmButton
                label="Delete"
                confirmLabel={`Delete ${selected.size} permanently?`}
                icon={<Trash2 className="h-4 w-4" />}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-red-300 transition-colors hover:bg-red-500/15 hover:text-red-200"
                onConfirm={() =>
                  void runBulk('Deleting', 'deleted', async (progress) => {
                    const res = await deleteProducts([...selected], progress);
                    setSelected(new Set());
                    return res;
                  })
                }
              />
            </>
          )}
          <button type="button" onClick={() => setSelected(new Set())} className="ml-auto rounded-lg p-1.5 text-navy-300 hover:bg-white/10 hover:text-white" aria-label="Clear selection">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Table */}
      <div className="mt-4 overflow-x-auto rounded-2xl border border-navy-100 bg-white shadow-card">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-navy-100 bg-navy-50/60 text-xs font-semibold uppercase tracking-wide text-navy-500">
            <tr>
              <th className="w-10 py-3 pl-4">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleAllVisible}
                  aria-label="Select all shown products"
                  className="h-4 w-4 cursor-pointer rounded border-navy-300 accent-accent-500"
                />
              </th>
              <th className="w-10 py-3" aria-label="Featured" />
              <th className="px-4 py-3">Product</th>
              <th className="px-4 py-3">Category / family</th>
              <th className="px-4 py-3">Brand</th>
              <th className="px-4 py-3 text-right">Models</th>
              <th className="px-4 py-3 text-right">Specs</th>
              <th className="px-4 py-3 text-right">Images</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-navy-100">
            {rows.map((p) => {
              const img = productCoverImage(p);
              const fam = p.familyId ? index.familyById.get(p.familyId) : undefined;
              const specCount = p.specifications.length + p.variants.reduce((n, v) => n + v.specifications.length, 0);
              return (
                <tr
                  key={p.id}
                  onClick={() => onEdit(p)}
                  className={`cursor-pointer transition-colors hover:bg-accent-50/40 ${selected.has(p.id) ? 'bg-accent-50/60' : ''}`}
                >
                  <td className="py-3 pl-4" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selected.has(p.id)}
                      onChange={() => toggle(p.id)}
                      aria-label={`Select ${p.name}`}
                      className="h-4 w-4 cursor-pointer rounded border-navy-300 accent-accent-500"
                    />
                  </td>
                  <td className="py-3">
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFeatured(p);
                      }}
                      title={p.featured ? 'Featured on the website — click to remove' : 'Click to feature on the website'}
                      aria-pressed={p.featured}
                      aria-label={p.featured ? `Unfeature ${p.name}` : `Feature ${p.name}`}
                      className={`${btn.icon} ${p.featured ? '!text-accent-500' : 'text-navy-200 hover:!text-accent-500'}`}
                    >
                      <Star className={`h-4 w-4 ${p.featured ? 'fill-current' : ''}`} />
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-navy-50">
                        {img ? (
                          <CatalogueImage src={img.url} alt="" className="h-full w-full object-contain" />
                        ) : (
                          <ImageOff className="h-4 w-4 text-navy-300" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEdit(p);
                          }}
                          className="flex items-center gap-1.5 text-left font-semibold text-navy-900 hover:text-accent-600"
                        >
                          {p.name}
                        </button>
                        <div className="flex items-center gap-1.5 font-mono text-[11px] text-navy-400">
                          {p.slug}
                          {similar.has(p.id) && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1 font-sans text-amber-700" title="Another product has a very similar name">
                              <AlertTriangle className="h-3 w-3" /> similar name
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-navy-700">
                    {index.categoryById.get(p.categoryId)?.name ?? '—'}
                    {fam && <div className="text-xs text-navy-400">{fam.name}</div>}
                  </td>
                  <td className="px-4 py-3 text-navy-700">{p.brandId ? index.brandById.get(p.brandId)?.name : <span className="text-navy-400">—</span>}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-navy-700">{p.variants.length || <span className="text-navy-400">0</span>}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-navy-700">{specCount || <span className="text-navy-400">0</span>}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-navy-700">{p.images.length || <span className="font-semibold text-red-600">0</span>}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                        p.status === 'published' ? 'bg-green-50 text-green-700' : 'bg-navy-100 text-navy-600'
                      }`}
                    >
                      {p.status === 'published' ? 'Published' : 'Draft'}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="px-4 py-10 text-center text-sm text-navy-500">No products match these filters.</p>}
      </div>
      <p className="mt-2 text-xs text-navy-400">
        Showing {rows.length} of {catalogue.products.length}. Click a row to edit, the star to feature it, or tick rows for bulk actions.
      </p>
    </div>
  );
}

function BarButton({ icon, children, onClick }: { icon: ReactNode; children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-navy-100 transition-colors hover:bg-white/10 hover:text-white"
    >
      {icon}
      {children}
    </button>
  );
}

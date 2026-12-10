import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import type { Brand, Category, ProductFamily } from '@/catalogue/types';
import { useCatalogue } from '@/context/CatalogueContext';
import { newId, slugify } from '@/catalogue/normalize';
import { validateBrand, validateCategory, validateFamily, deletionBlocker } from '@/catalogue/validation';
import { btn, ConfirmButton, Field, issueMap, Select, TextArea, TextInput, Toggle } from './ui';
import { ImageManager, SingleImageField } from './ImageManager';

export type TaxonomyKind = 'category' | 'brand' | 'family';
type Item = Category | Brand | ProductFamily;

const LABELS: Record<TaxonomyKind, { singular: string; plural: string; blurb: string }> = {
  category: { singular: 'Category', plural: 'Categories', blurb: 'Top-level groups used for filtering on the website.' },
  brand: { singular: 'Brand', plural: 'Brands', blurb: 'Manufacturers. Mark the ones you are an authorized dealer for.' },
  family: { singular: 'Product family', plural: 'Product families', blurb: 'Product lines within a category, optionally tied to one brand.' },
};

function blank(kind: TaxonomyKind, sortOrder: number, categoryId = ''): Item {
  const base = { id: newId(), slug: '', name: '', description: '', sortOrder };
  if (kind === 'brand') return { ...base, website: '', logoUrl: '', images: [], isAuthorizedDealer: false };
  if (kind === 'family') return { ...base, categoryId, brandId: null };
  return base;
}

export function TaxonomyManager({ kind, startWithNew = false }: { kind: TaxonomyKind; startWithNew?: boolean }) {
  const ctx = useCatalogue();
  const { catalogue } = ctx;
  const list: Item[] =
    kind === 'category' ? catalogue.categories : kind === 'brand' ? catalogue.brands : catalogue.families;
  const sorted = useMemo(() => [...list].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)), [list]);

  // Opened from a dashboard "Add …" shortcut: start on a blank form.
  const [initial] = useState<Item | null>(() =>
    startWithNew ? blank(kind, sorted.length, catalogue.categories[0]?.id) : sorted[0] ? structuredClone(sorted[0]) : null
  );
  const [selectedId, setSelectedId] = useState<string | null>(initial?.id ?? null);
  const [draft, setDraft] = useState<Item | null>(initial);
  const [isNew, setIsNew] = useState(startWithNew);
  const [slugTouched, setSlugTouched] = useState(!startWithNew);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  const select = (item: Item) => {
    setSelectedId(item.id);
    setDraft(structuredClone(item));
    setIsNew(false);
    setSlugTouched(true);
    setMessage(null);
  };

  const startNew = () => {
    const item = blank(kind, sorted.length, catalogue.categories[0]?.id);
    setSelectedId(item.id);
    setDraft(item);
    setIsNew(true);
    setSlugTouched(false);
    setMessage(null);
  };

  const validation = useMemo(() => {
    if (!draft) return null;
    if (kind === 'category') return validateCategory(draft as Category, catalogue);
    if (kind === 'brand') return validateBrand(draft as Brand, catalogue);
    return validateFamily(draft as ProductFamily, catalogue);
  }, [draft, kind, catalogue]);
  const issues = issueMap(validation ? [...validation.errors, ...validation.warnings].filter((i) => !i.required || !isNew || draft?.name) : []);

  const usage = (id: string) => {
    const field = kind === 'category' ? 'categoryId' : kind === 'brand' ? 'brandId' : 'familyId';
    return catalogue.products.filter((p) => p[field] === id).length;
  };

  const save = async (item: Item) => {
    setBusy(true);
    setMessage(null);
    try {
      if (kind === 'category') await ctx.saveCategory(item as Category);
      else if (kind === 'brand') await ctx.saveBrand(item as Brand);
      else await ctx.saveFamily(item as ProductFamily);
      setIsNew(false);
      setSlugTouched(true);
      setMessage({ kind: 'ok', text: `${LABELS[kind].singular} saved.` });
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Save failed' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    setMessage(null);
    try {
      if (kind === 'category') await ctx.deleteCategory(id);
      else if (kind === 'brand') await ctx.deleteBrand(id);
      else await ctx.deleteFamily(id);
      setSelectedId(null);
      setDraft(null);
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Delete failed' });
    } finally {
      setBusy(false);
    }
  };

  /** Swap sort order with a neighbour and persist both. */
  const reorder = async (i: number, d: number) => {
    const a = sorted[i];
    const b = sorted[i + d];
    if (!a || !b) return;
    setBusy(true);
    try {
      const saveFn = (x: Item) =>
        kind === 'category' ? ctx.saveCategory(x as Category) : kind === 'brand' ? ctx.saveBrand(x as Brand) : ctx.saveFamily(x as ProductFamily);
      // Use indices (not stored values) so ties are resolved deterministically.
      await saveFn({ ...a, sortOrder: i + d });
      await saveFn({ ...b, sortOrder: i });
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Reorder failed' });
    } finally {
      setBusy(false);
    }
  };

  const set = (patch: Partial<Item>) => setDraft((d) => (d ? ({ ...d, ...patch } as Item) : d));
  const blocker = draft && !isNew ? deletionBlocker(kind, draft.id, catalogue) : null;
  const L = LABELS[kind];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      {/* List */}
      <div>
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-sm text-navy-500">{L.blurb}</p>
          <button type="button" className={btn.primary} onClick={startNew}>
            <Plus className="h-4 w-4" />
            Add
          </button>
        </div>
        <ul className="divide-y divide-navy-100 overflow-hidden rounded-2xl border border-navy-100 bg-white shadow-card">
          {sorted.map((item, i) => {
            const count = usage(item.id);
            const active = item.id === selectedId;
            return (
              <li key={item.id} className={`flex items-center gap-2 px-3 py-2 ${active ? 'bg-accent-50/60' : ''}`}>
                <button type="button" onClick={() => select(item)} className="min-w-0 flex-1 py-1 text-left">
                  <span className="flex items-center gap-1.5 font-semibold text-navy-900">
                    {item.name}
                    {'isAuthorizedDealer' in item && item.isAuthorizedDealer && (
                      <ShieldCheck className="h-3.5 w-3.5 text-green-600" aria-label="Authorized dealer" />
                    )}
                  </span>
                  <span className="text-xs text-navy-400">
                    {count} product{count === 1 ? '' : 's'}
                    {'categoryId' in item && ` · ${ctx.index.categoryById.get(item.categoryId)?.name ?? '—'}`}
                    {'brandId' in item && item.brandId && ` · ${ctx.index.brandById.get(item.brandId)?.name}`}
                  </span>
                </button>
                <button type="button" className={btn.icon} disabled={busy || i === 0} onClick={() => void reorder(i, -1)} aria-label="Move up">
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button type="button" className={btn.icon} disabled={busy || i === sorted.length - 1} onClick={() => void reorder(i, 1)} aria-label="Move down">
                  <ArrowDown className="h-4 w-4" />
                </button>
              </li>
            );
          })}
          {sorted.length === 0 && <li className="px-4 py-8 text-center text-sm text-navy-500">No {L.plural.toLowerCase()} yet.</li>}
        </ul>
      </div>

      {/* Editor */}
      {draft ? (
        <div className="rounded-2xl border border-navy-100 bg-white p-5 shadow-card sm:p-6">
          <h3 className="font-display text-base font-bold text-navy-900">
            {isNew ? `New ${L.singular.toLowerCase()}` : `Edit ${L.singular.toLowerCase()}`}
          </h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Name" required issue={issues.get('name')}>
              <TextInput
                value={draft.name}
                onChange={(e) => set(slugTouched ? { name: e.target.value } : { name: e.target.value, slug: slugify(e.target.value) })}
                issue={issues.get('name')}
              />
            </Field>
            <Field label="Slug" required issue={issues.get('slug')}>
              <TextInput
                value={draft.slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  set({ slug: e.target.value.toLowerCase().replace(/\s+/g, '-') });
                }}
                className="font-mono"
                issue={issues.get('slug')}
              />
            </Field>

            {'categoryId' in draft && (
              <>
                <Field label="Category" required issue={issues.get('categoryId')}>
                  <Select value={draft.categoryId} onChange={(e) => set({ categoryId: e.target.value })} issue={issues.get('categoryId')}>
                    <option value="">Choose…</option>
                    {catalogue.categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Brand" hint="Leave empty for a family that spans brands." issue={issues.get('brandId')}>
                  <Select value={draft.brandId ?? ''} onChange={(e) => set({ brandId: e.target.value || null })} issue={issues.get('brandId')}>
                    <option value="">Any brand</option>
                    {catalogue.brands.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </Select>
                </Field>
              </>
            )}

            {'website' in draft && (
              <>
                <Field label="Website" issue={issues.get('website')}>
                  <TextInput value={draft.website} onChange={(e) => set({ website: e.target.value })} placeholder="https://" issue={issues.get('website')} />
                </Field>
                <div className="flex items-end pb-2">
                  <Toggle checked={draft.isAuthorizedDealer} onChange={(v) => set({ isAuthorizedDealer: v })} label="Protect Electricals is an authorized dealer" />
                </div>
                <Field label="Logo" className="sm:col-span-2">
                  <SingleImageField
                    url={draft.logoUrl}
                    onChange={(logoUrl) => set({ logoUrl })}
                    folder={`brand-${draft.slug || 'new'}`}
                    label="Logo"
                    issue={issues.get('logoUrl')}
                    hint="Shown on the authorized dealer cards and product pages. Use the brand's official logo."
                  />
                </Field>
                <Field label="Brand images" className="sm:col-span-2" hint="Catalogue covers, range photos or banners from this brand.">
                  <ImageManager
                    compact
                    images={draft.images}
                    onChange={(images) => set({ images })}
                    folder={`brand-${draft.slug || 'new'}`}
                    defaultAlt={draft.name}
                    issues={issues}
                    path="images"
                  />
                </Field>
              </>
            )}

            <Field label="Description" className="sm:col-span-2">
              <TextArea rows={3} value={draft.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
          </div>

          {message && (
            <p className={`mt-4 whitespace-pre-line rounded-lg px-3 py-2 text-sm ${message.kind === 'error' ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
              {message.text}
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            {!isNew ? (
              <ConfirmButton
                onConfirm={() => void remove(draft.id)}
                label="Delete"
                disabled={busy || Boolean(blocker)}
                icon={<Trash2 className="h-4 w-4" />}
              />
            ) : (
              <span />
            )}
            <button type="button" className={btn.primary} disabled={busy || !validation?.ok} onClick={() => void save(draft)}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save
            </button>
          </div>
          {blocker && <p className="mt-2 text-xs text-navy-500">{blocker}</p>}
        </div>
      ) : (
        <div className="flex items-center justify-center rounded-2xl border border-dashed border-navy-200 p-10 text-sm text-navy-500">
          Select an item or add a new one.
        </div>
      )}
    </div>
  );
}

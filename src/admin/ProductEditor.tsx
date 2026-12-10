import { useMemo, useState } from 'react';
import {
  ArrowDown, ArrowLeft, ArrowUp, Camera, ChevronDown, Copy, Loader2, Plus, Save, Trash2, X,
  AlertCircle, CheckCircle2, Shuffle,
} from 'lucide-react';
import type { Product, ProductVariant } from '@/catalogue/types';
import { useCatalogue } from '@/context/CatalogueContext';
import { newId, slugify, tidyProduct } from '@/catalogue/normalize';
import { validateProduct } from '@/catalogue/validation';
import { btn, ConfirmButton, Field, issueMap, Section, Select, TextArea, TextInput, Toggle, IssueText } from './ui';
import { ImageManager } from './ImageManager';
import { CatalogueImage } from '@/components/CatalogueImage';
import { SpecTable } from './SpecTable';
import { OptionsEditor } from './OptionsEditor';
import { CombinationBuilder } from './CombinationBuilder';
import { variantSummary } from '@/catalogue/options';
import { move, patchAt, removeAt } from './listOps';

export function blankProduct(categoryId = ''): Product {
  const now = new Date().toISOString();
  return {
    id: newId(),
    slug: '',
    name: '',
    categoryId,
    brandId: null,
    familyId: null,
    shortDescription: '',
    description: '',
    applications: [],
    specifications: [],
    options: [],
    variants: [],
    images: [],
    featured: false,
    status: 'draft',
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  };
}

/** Clone with fresh ids. Model numbers are cleared because they must be unique. */
export function duplicateProduct(p: Product, existingSlugs: Set<string>): Product {
  let slug = `${p.slug}-copy`;
  for (let n = 2; existingSlugs.has(slug); n++) slug = `${p.slug}-copy-${n}`;
  const now = new Date().toISOString();
  // Options and values get new ids; variant selections are remapped to them.
  const idMap = new Map<string, string>();
  const fresh = (old: string) => {
    const id = newId();
    idMap.set(old, id);
    return id;
  };
  const options = p.options.map((o) => ({
    ...o,
    id: fresh(o.id),
    values: o.values.map((v) => ({ ...v, id: fresh(v.id) })),
  }));
  return {
    ...structuredClone(p),
    id: newId(),
    name: `${p.name} (copy)`,
    slug,
    status: 'draft',
    featured: false,
    createdAt: now,
    updatedAt: now,
    images: p.images.map((i) => ({ ...i, id: newId() })),
    specifications: p.specifications.map((s) => ({ ...s, id: newId() })),
    options,
    variants: p.variants.map((v) => ({
      ...v,
      id: newId(),
      modelNumber: '',
      optionValues: Object.fromEntries(
        Object.entries(v.optionValues).map(([o, val]) => [idMap.get(o) ?? o, idMap.get(val) ?? val])
      ),
      specifications: v.specifications.map((s) => ({ ...s, id: newId() })),
      images: v.images.map((i) => ({ ...i, id: newId() })),
    })),
  };
}

function blankVariant(): ProductVariant {
  return { id: newId(), modelNumber: '', name: '', isActive: true, optionValues: {}, specifications: [], images: [], sortOrder: 0 };
}

interface Props {
  initial: Product;
  isNew: boolean;
  onClose: () => void;
  onDuplicate: (copy: Product) => void;
}

export function ProductEditor({ initial, isNew, onClose, onDuplicate }: Props) {
  const { catalogue, saveProduct, deleteProduct } = useCatalogue();
  const [draft, setDraft] = useState<Product>(initial);
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [newApplication, setNewApplication] = useState('');
  const [builderOpen, setBuilderOpen] = useState(false);
  // Model photo panels start open for models that already have photos.
  const [photosOpen, setPhotosOpen] = useState<Set<string>>(() => new Set());
  const togglePhotos = (id: string) =>
    setPhotosOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const uploadFolder = `product-${draft.slug || slugify(draft.name) || 'new'}`;

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const set = (patch: Partial<Product>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setSavedAt(null);
  };

  // Live validation. "Required" errors only appear after the first save attempt;
  // duplicate/format problems appear as soon as they happen.
  const validation = useMemo(() => validateProduct(draft, catalogue), [draft, catalogue]);
  const shown = useMemo(
    () => issueMap([...validation.errors, ...validation.warnings].filter((i) => attempted || !i.required)),
    [validation, attempted]
  );

  // Suggestions harvested from the catalogue keep spec naming consistent.
  const { labelSuggestions, groupSuggestions } = useMemo(() => {
    const labels = new Set<string>();
    const groups = new Set<string>(['General', 'Electrical', 'Mechanical', 'Environmental', 'Dimensions']);
    for (const p of catalogue.products) {
      for (const s of [...p.specifications, ...p.variants.flatMap((v) => v.specifications)]) {
        if (s.label) labels.add(s.label);
        if (s.group) groups.add(s.group);
      }
    }
    return { labelSuggestions: [...labels].sort(), groupSuggestions: [...groups].sort() };
  }, [catalogue.products]);

  const familyOptions = catalogue.families.filter(
    (f) => f.categoryId === draft.categoryId && (!f.brandId || f.brandId === draft.brandId)
  );

  const handleName = (name: string) => set(slugTouched ? { name } : { name, slug: slugify(name) });

  const handleCategory = (categoryId: string) => {
    const fam = catalogue.families.find((f) => f.id === draft.familyId);
    set({ categoryId, familyId: fam && fam.categoryId === categoryId ? draft.familyId : null });
  };

  const handleBrand = (brandId: string) => {
    const b = brandId || null;
    const fam = catalogue.families.find((f) => f.id === draft.familyId);
    set({ brandId: b, familyId: fam && (!fam.brandId || fam.brandId === b) ? draft.familyId : null });
  };

  const addApplication = () => {
    const a = newApplication.trim();
    if (!a) return;
    set({ applications: [...draft.applications, a] });
    setNewApplication('');
  };

  const handleSave = async () => {
    const tidy = tidyProduct(draft);
    setDraft(tidy);
    setAttempted(true);
    setSaveError(null);
    if (!validateProduct(tidy, catalogue).ok) {
      setSaveError('Please fix the highlighted fields.');
      return;
    }
    setSaving(true);
    try {
      await saveProduct(tidy);
      setSavedAt(Date.now());
      setAttempted(false);
      onClose();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    try {
      await deleteProduct(draft.id);
      onClose();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Delete failed');
    }
  };

  const errorCount = validation.errors.filter((i) => attempted || !i.required).length;

  return (
    <div className="mx-auto max-w-5xl">
      {/* Sticky action bar */}
      <div className="sticky top-[calc(env(safe-area-inset-top,0px)+57px)] z-20 -mx-4 mb-6 border-b border-navy-100 bg-navy-50/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={onClose} className={btn.ghost}>
            <ArrowLeft className="h-4 w-4" />
            All products
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-lg font-bold text-navy-900">
              {isNew ? 'New product' : draft.name || 'Untitled product'}
            </h2>
            <p className="text-xs text-navy-500">
              {dirty ? 'Unsaved changes' : savedAt ? 'Saved' : isNew ? 'Not saved yet' : `Last updated ${new Date(initial.updatedAt).toLocaleString()}`}
            </p>
          </div>
          {!isNew && (
            <button type="button" className={btn.secondary} onClick={() => onDuplicate(duplicateProduct(draft, new Set(catalogue.products.map((p) => p.slug))))}>
              <Copy className="h-4 w-4" />
              <span className="hidden sm:inline">Duplicate</span>
            </button>
          )}
          <button type="button" className={btn.primary} onClick={handleSave} disabled={saving || (!dirty && !isNew)}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saving ? 'Saving…' : 'Save product'}
          </button>
        </div>
        {saveError && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="whitespace-pre-line">{saveError}</span>
          </div>
        )}
        {errorCount === 0 && validation.warnings.length > 0 && (
          <p className="mt-2 text-xs text-amber-700">
            {validation.warnings.length} warning{validation.warnings.length > 1 ? 's' : ''} — you can still save.
          </p>
        )}
      </div>

      <div className="space-y-6">
        {/* ── Basics ── */}
        <Section title="Product details" description="Name, classification and descriptions shown on the website.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Product name" htmlFor="p-name" required issue={shown.get('name')} className="sm:col-span-2">
              <TextInput id="p-name" value={draft.name} onChange={(e) => handleName(e.target.value)} placeholder="e.g. Inductive Proximity Sensor" issue={shown.get('name')} />
            </Field>
            <Field
              label="URL slug"
              htmlFor="p-slug"
              required
              issue={shown.get('slug')}
              hint={slugTouched ? 'Changing the slug changes links to this product.' : 'Generated from the name.'}
            >
              <TextInput
                id="p-slug"
                value={draft.slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  set({ slug: e.target.value.toLowerCase().replace(/\s+/g, '-') });
                }}
                className="font-mono"
                issue={shown.get('slug')}
              />
            </Field>
            <Field label="Visibility" htmlFor="p-status">
              <div className="flex flex-wrap items-center gap-4 pt-1.5">
                <Select id="p-status" value={draft.status} onChange={(e) => set({ status: e.target.value as Product['status'] })} className="!w-auto">
                  <option value="draft">Draft (hidden)</option>
                  <option value="published">Published</option>
                </Select>
                <Toggle checked={draft.featured} onChange={(featured) => set({ featured })} label="Featured" />
              </div>
            </Field>
            <Field label="Category" htmlFor="p-cat" required issue={shown.get('categoryId')}>
              <Select id="p-cat" value={draft.categoryId} onChange={(e) => handleCategory(e.target.value)} issue={shown.get('categoryId')}>
                <option value="">Choose a category…</option>
                {catalogue.categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Brand" htmlFor="p-brand" issue={shown.get('brandId')}>
              <Select id="p-brand" value={draft.brandId ?? ''} onChange={(e) => handleBrand(e.target.value)} issue={shown.get('brandId')}>
                <option value="">No brand / unbranded</option>
                {catalogue.brands.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}{b.isAuthorizedDealer ? ' (authorized)' : ''}</option>
                ))}
              </Select>
            </Field>
            <Field
              label="Product family"
              htmlFor="p-family"
              issue={shown.get('familyId')}
              hint={draft.categoryId && familyOptions.length === 0 ? 'No families for this category/brand yet — add one in the Families tab.' : undefined}
              className="sm:col-span-2"
            >
              <Select id="p-family" value={draft.familyId ?? ''} onChange={(e) => set({ familyId: e.target.value || null })} disabled={!draft.categoryId} issue={shown.get('familyId')}>
                <option value="">None</option>
                {familyOptions.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Short description" htmlFor="p-short" hint={`${draft.shortDescription.length}/200 — shown on product cards.`} className="sm:col-span-2">
              <TextArea id="p-short" rows={2} maxLength={200} value={draft.shortDescription} onChange={(e) => set({ shortDescription: e.target.value })} />
            </Field>
            <Field label="Full description" htmlFor="p-desc" hint="Shown in the product detail view. Line breaks are kept." className="sm:col-span-2">
              <TextArea id="p-desc" rows={5} value={draft.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
          </div>
        </Section>

        {/* ── Images ── */}
        <Section
          title="Product images"
          description="Photos of the product range. The primary image is used on cards. Photos of one specific model belong under that model in “Variants & model numbers” — they are shown when a visitor picks it."
        >
          <ImageManager
            images={draft.images}
            onChange={(images) => set({ images })}
            folder={uploadFolder}
            defaultAlt={draft.name}
            issues={shown}
            path="images"
          />
        </Section>

        {/* ── Specifications ── */}
        <Section title="Specifications" description="Specs that apply to every model of this product. Model-specific values go under each variant.">
          <SpecTable
            specs={draft.specifications}
            onChange={(specifications) => set({ specifications })}
            path="specifications"
            issues={shown}
            labelSuggestions={labelSuggestions}
            groupSuggestions={groupSuggestions}
          />
        </Section>

        {/* ── Configuration options ── */}
        <Section
          title="Configuration options"
          description="Choices this product comes in — e.g. Output type (NPN / PNP), Contact (NO / NC), Wiring, Size. Only the combinations you add as variants below are offered on the website; nothing is assumed."
        >
          <OptionsEditor product={draft} onChange={(patch) => set(patch)} issues={shown} />
        </Section>

        {/* ── Variants ── */}
        <Section
          title="Variants & model numbers"
          description={
            draft.options.length > 0
              ? 'One row per model or configuration that actually exists. Model numbers are optional when the options identify the variant, and unique across the catalogue when set.'
              : 'Each model number must be unique across the whole catalogue.'
          }
          action={
            <div className="flex flex-wrap gap-2">
              {draft.options.some((o) => o.values.length > 0) && (
                <button type="button" className={btn.secondary} onClick={() => setBuilderOpen((o) => !o)} aria-expanded={builderOpen}>
                  <Shuffle className="h-4 w-4" />
                  Add combinations
                </button>
              )}
              <button type="button" className={btn.secondary} onClick={() => set({ variants: [...draft.variants, blankVariant()] })}>
                <Plus className="h-4 w-4" />
                Add variant
              </button>
            </div>
          }
        >
          {builderOpen && (
            <CombinationBuilder
              product={draft}
              onAdd={(added) => set({ variants: [...draft.variants, ...added] })}
              onClose={() => setBuilderOpen(false)}
            />
          )}
          {draft.variants.length === 0 ? (
            <p className="rounded-xl border border-dashed border-navy-200 px-4 py-6 text-center text-sm text-navy-500">
              {draft.options.length > 0
                ? 'No variants yet. Add each model or configuration you supply — use “Add combinations” to add several at once.'
                : 'No variants yet. Add one for each model / part number you stock.'}
            </p>
          ) : (
            <div className="space-y-4">
              {draft.variants.map((v, i) => {
                const modelIssue = shown.get(`variants.${i}.modelNumber`);
                const configIssue = shown.get(`variants.${i}.config`);
                const summary = variantSummary(draft, v);
                return (
                  <div key={v.id} className={`rounded-xl border p-4 ${v.isActive ? 'border-navy-100' : 'border-dashed border-navy-200 bg-navy-50/50'}`}>
                    <p className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-navy-400">
                      Variant {i + 1}
                      {summary && <span className="normal-case tracking-normal text-navy-600">· {summary}</span>}
                    </p>
                    <div className="grid gap-3 sm:grid-cols-[1fr_1.4fr_auto]">
                      <Field
                        label="Model number"
                        required={draft.options.length === 0}
                        issue={modelIssue}
                        hint={draft.options.length > 0 ? 'Optional if the options below identify it' : undefined}
                      >
                        <TextInput
                          value={v.modelNumber}
                          onChange={(e) => set({ variants: patchAt(draft.variants, i, { modelNumber: e.target.value }) })}
                          placeholder="e.g. PX-18-8N"
                          className="font-mono"
                          issue={modelIssue}
                        />
                      </Field>
                      <Field label="Variant name" hint="Optional — e.g. long body, with cable">
                        <TextInput value={v.name} onChange={(e) => set({ variants: patchAt(draft.variants, i, { name: e.target.value }) })} />
                      </Field>
                      <div className="flex items-end justify-between gap-1 sm:flex-col sm:items-end sm:justify-start">
                        <Toggle checked={v.isActive} onChange={(isActive) => set({ variants: patchAt(draft.variants, i, { isActive }) })} label="Active" />
                        <div className="flex">
                          <button type="button" className={btn.icon} disabled={i === 0} onClick={() => set({ variants: move(draft.variants, i, -1) })} aria-label="Move variant up">
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button type="button" className={btn.icon} disabled={i === draft.variants.length - 1} onClick={() => set({ variants: move(draft.variants, i, 1) })} aria-label="Move variant down">
                            <ArrowDown className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            className={btn.icon}
                            title="Duplicate variant"
                            onClick={() => {
                              const copy = {
                                ...v,
                                id: newId(),
                                modelNumber: '',
                                specifications: v.specifications.map((s) => ({ ...s, id: newId() })),
                                images: [],
                              };
                              set({ variants: [...draft.variants.slice(0, i + 1), copy, ...draft.variants.slice(i + 1)] });
                            }}
                            aria-label="Duplicate variant"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                          <button type="button" className={`${btn.icon} hover:!text-red-600`} onClick={() => set({ variants: removeAt(draft.variants, i) })} aria-label="Remove variant">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                    {draft.options.length > 0 && (
                      <div className="mt-3">
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                          {draft.options.map((o) => (
                            <Field key={o.id} label={o.name || 'Untitled option'}>
                              <Select
                                value={v.optionValues[o.id] ?? ''}
                                onChange={(e) => {
                                  const optionValues = { ...v.optionValues };
                                  if (e.target.value) optionValues[o.id] = e.target.value;
                                  else delete optionValues[o.id];
                                  set({ variants: patchAt(draft.variants, i, { optionValues }) });
                                }}
                                issue={configIssue}
                              >
                                <option value="">— Not applicable —</option>
                                {o.values.map((val) => (
                                  <option key={val.id} value={val.id}>{val.label}</option>
                                ))}
                              </Select>
                            </Field>
                          ))}
                        </div>
                        <IssueText issue={configIssue} />
                      </div>
                    )}
                    <div className="mt-3 border-t border-navy-100 pt-3">
                      <button
                        type="button"
                        onClick={() => togglePhotos(v.id)}
                        aria-expanded={photosOpen.has(v.id)}
                        className="flex w-full items-center gap-2 text-left"
                      >
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-navy-400">Model photos</span>
                        {v.images.length > 0 ? (
                          <span className="flex -space-x-2">
                            {v.images.slice(0, 4).map((img) => (
                              <span key={img.id} className="h-7 w-7 overflow-hidden rounded-md border-2 border-white bg-navy-50 shadow-sm">
                                <CatalogueImage src={img.url} alt="" className="h-full w-full object-contain" />
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-navy-400">
                            <Camera className="h-3.5 w-3.5" /> none — uses product images
                          </span>
                        )}
                        <span className="ml-auto text-xs font-semibold text-accent-600">
                          {photosOpen.has(v.id) ? 'Close' : v.images.length > 0 ? `Manage ${v.images.length}` : 'Add photos'}
                        </span>
                        <ChevronDown className={`h-4 w-4 text-navy-400 transition-transform ${photosOpen.has(v.id) ? 'rotate-180' : ''}`} />
                      </button>
                      {photosOpen.has(v.id) && (
                        <div className="mt-3">
                          <ImageManager
                            compact
                            images={v.images}
                            onChange={(images) => set({ variants: patchAt(draft.variants, i, { images }) })}
                            folder={uploadFolder}
                            defaultAlt={[draft.name, v.modelNumber || summary].filter(Boolean).join(' ')}
                            issues={shown}
                            path={`variants.${i}.images`}
                          />
                        </div>
                      )}
                    </div>
                    <div className="mt-3 border-t border-navy-100 pt-3">
                      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-navy-400">Model-specific specifications</p>
                      <SpecTable
                        compact
                        specs={v.specifications}
                        onChange={(specifications) => set({ variants: patchAt(draft.variants, i, { specifications }) })}
                        path={`variants.${i}.specifications`}
                        issues={shown}
                        labelSuggestions={labelSuggestions}
                        groupSuggestions={groupSuggestions}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Section>

        {/* ── Applications ── */}
        <Section title="Applications" description="Where this product is typically used.">
          {draft.applications.length > 0 && (
            <ul className="mb-3 flex flex-wrap gap-2">
              {draft.applications.map((a, i) => {
                const issue = shown.get(`applications.${i}`);
                return (
                  <li
                    key={`${a}-${i}`}
                    className={`inline-flex items-center gap-1 rounded-full py-1 pl-3 pr-1 text-sm ${issue ? 'bg-red-50 text-red-700 ring-1 ring-red-200' : 'bg-navy-50 text-navy-700'}`}
                    title={issue?.message}
                  >
                    {a}
                    <button type="button" onClick={() => set({ applications: removeAt(draft.applications, i) })} className="rounded-full p-0.5 hover:bg-navy-200/60" aria-label={`Remove ${a}`}>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex gap-2">
            <TextInput
              value={newApplication}
              onChange={(e) => setNewApplication(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addApplication();
                }
              }}
              placeholder="e.g. Conveyor systems — press Enter to add"
              aria-label="New application"
            />
            <button type="button" className={btn.secondary} onClick={addApplication} disabled={!newApplication.trim()}>
              <Plus className="h-4 w-4" />
              Add
            </button>
          </div>
        </Section>

        {/* ── Danger zone ── */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-10">
          {!isNew ? (
            <ConfirmButton onConfirm={() => void handleDelete()} label="Delete product" confirmLabel="Click again to delete permanently" icon={<Trash2 className="h-4 w-4" />} />
          ) : (
            <span />
          )}
          <div className="flex items-center gap-3">
            {errorCount === 0 && !dirty && savedAt && (
              <span className="flex items-center gap-1 text-sm text-green-700">
                <CheckCircle2 className="h-4 w-4" /> Saved
              </span>
            )}
            <button type="button" className={btn.primary} onClick={handleSave} disabled={saving || (!dirty && !isNew)}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save product
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

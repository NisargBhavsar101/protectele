import { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Check, ChevronDown, Package, Plus, Search } from 'lucide-react';
import { useCatalogue } from '@/context/CatalogueContext';
import { variantDetail } from '@/catalogue/selectors';
import { productCoverImage } from '@/catalogue/images';
import { variantSummary } from '@/catalogue/options';
import { targetKey, type EnquiryTarget } from '@/enquiries/items';
import { CatalogueImage } from './CatalogueImage';

interface Props {
  /** Keys of targets already in the enquiry. */
  listed: Set<string>;
  hasItems: boolean;
  onPick: (t: EnquiryTarget) => void;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Searchable list of brands, products and their models (as indented sub-items).
 * Opens inline below its trigger so it never gets clipped by the modal.
 */
export function EnquiryItemPicker({ listed, hasItems, onPick }: Props) {
  const { products, catalogue, index } = useCatalogue();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) searchRef.current?.focus();
    else setQuery('');
  }, [open]);

  const q = norm(query);

  const brands = useMemo(
    () =>
      catalogue.brands
        .filter((b) => products.some((p) => p.brandId === b.id))
        .filter((b) => !q || norm(b.name).includes(q))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [catalogue.brands, products, q]
  );

  const groups = useMemo(
    () =>
      catalogue.categories
        .map((cat) => {
          const rows = products
            .filter((p) => p.categoryId === cat.id)
            .map((p) => {
              const models = p.variants.filter((v) => v.isActive);
              const brand = p.brandId ? index.brandById.get(p.brandId)?.name ?? '' : '';
              const productHit = !q || norm(`${p.name} ${brand} ${cat.name}`).includes(q);
              const shown = productHit
                ? models
                : models.filter((v) => norm(`${v.modelNumber} ${v.name} ${variantDetail(p, v)}`).includes(q));
              return { product: p, brand, models: shown, total: models.length, visible: productHit || shown.length > 0 };
            })
            .filter((r) => r.visible);
          return { cat, rows };
        })
        .filter((g) => g.rows.length > 0),
    [catalogue.categories, products, index, q]
  );

  const nothing = brands.length === 0 && groups.length === 0;

  const addState = (added: boolean) =>
    added ? (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-700">
        <Check className="h-3 w-3" /> Added
      </span>
    ) : (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-accent-200 px-2 py-0.5 text-[11px] font-semibold text-accent-600 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
        <Plus className="h-3 w-3" /> Add
      </span>
    );

  const rowCls =
    'group flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent-50 focus-visible:bg-accent-50 focus-visible:outline-none disabled:cursor-default disabled:hover:bg-transparent';

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`flex w-full items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-semibold transition-colors ${
          open
            ? 'border-accent-400 bg-accent-50 text-accent-700'
            : 'border-dashed border-navy-300 bg-white text-navy-700 hover:border-accent-400 hover:bg-accent-50/50 hover:text-accent-700'
        }`}
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent-500 text-white">
          <Plus className="h-4 w-4" />
        </span>
        <span className="flex-1 text-left">{hasItems ? 'Add another product, model or brand' : 'Add a product, model or brand'}</span>
        <ChevronDown className={`h-4 w-4 text-navy-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="mt-2 overflow-hidden rounded-xl border border-navy-200 bg-white shadow-card animate-scale-in">
          <div className="flex items-center gap-2 border-b border-navy-100 bg-navy-50/60 px-3 py-2">
            <Search className="h-4 w-4 shrink-0 text-navy-400" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setOpen(false);
                }
              }}
              placeholder="Search by product, model number or brand…"
              aria-label="Search products, models and brands"
              className="w-full bg-transparent py-1.5 text-sm text-navy-900 placeholder:text-navy-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-navy-500 hover:bg-navy-100 hover:text-navy-800"
            >
              Done
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto p-2 scrollbar-thin">
            {nothing && (
              <p className="px-3 py-6 text-center text-sm text-navy-500">
                No match for “{query}”. Describe it in the requirement below and we'll source it for you.
              </p>
            )}

            {brands.length > 0 && (
              <div className="mb-1">
                <p className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-navy-400">
                  Brands — entire range
                </p>
                {brands.map((b) => {
                  const t: EnquiryTarget = { kind: 'brand', brandId: b.id };
                  const added = listed.has(targetKey(t));
                  return (
                    <button key={b.id} type="button" disabled={added} onClick={() => onPick(t)} className={rowCls}>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-navy-100 bg-white p-0.5">
                        {b.logoUrl ? (
                          <CatalogueImage src={b.logoUrl} alt="" className="h-full w-full object-contain" />
                        ) : (
                          <Building2 className="h-4 w-4 text-navy-300" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-navy-900">{b.name}</span>
                        <span className="block text-xs text-navy-500">All products from this brand</span>
                      </span>
                      {addState(added)}
                    </button>
                  );
                })}
              </div>
            )}

            {groups.map(({ cat, rows }) => (
              <div key={cat.id} className="mb-1">
                <p className="sticky top-0 z-[1] bg-white/95 px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-navy-400 backdrop-blur">
                  {cat.name}
                </p>
                {rows.map(({ product: p, brand, models, total }) => {
                  const t: EnquiryTarget = { kind: 'product', productId: p.id };
                  const added = listed.has(targetKey(t));
                  const img = productCoverImage(p);
                  return (
                    <div key={p.id}>
                      <button type="button" disabled={added} onClick={() => onPick(t)} className={rowCls}>
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-navy-100 bg-white p-0.5">
                          {img ? (
                            <CatalogueImage src={img.url} alt="" className="h-full w-full object-contain" lazy />
                          ) : (
                            <Package className="h-4 w-4 text-navy-300" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-navy-900">{p.name}</span>
                          <span className="block truncate text-xs text-navy-500">
                            {[brand, total ? `Any of ${total} model${total > 1 ? 's' : ''}` : 'Product'].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        {addState(added)}
                      </button>

                      {models.length > 0 && (
                        <ul className="mb-1 ml-[1.6rem] border-l-2 border-navy-100 pl-3">
                          {models.map((v) => {
                            const mt: EnquiryTarget = { kind: 'model', productId: p.id, variantId: v.id };
                            const mAdded = listed.has(targetKey(mt));
                            const detail = variantDetail(p, v);
                            return (
                              <li key={v.id}>
                                <button
                                  type="button"
                                  disabled={mAdded}
                                  onClick={() => onPick(mt)}
                                  className={`${rowCls} py-1.5`}
                                >
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[13px] text-navy-800">
                                      {v.modelNumber ? (
                                        <span className="mr-1.5 rounded bg-navy-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-navy-700">
                                          {v.modelNumber}
                                        </span>
                                      ) : null}
                                      {v.modelNumber ? variantSummary(p, v) : detail}
                                    </span>
                                    {v.name && v.name !== detail && (
                                      <span className="block truncate text-[11px] text-navy-400">{v.name}</span>
                                    )}
                                  </span>
                                  {addState(mAdded)}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

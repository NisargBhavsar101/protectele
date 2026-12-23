import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Search, SlidersHorizontal, X, PackageSearch, Building2, AlertCircle, ChevronDown } from 'lucide-react';
import { useCatalogue } from '@/context/CatalogueContext';
import { matchesQuery } from '@/catalogue/selectors';
import { buildFacets, matchesFacets, type FacetSelection } from '@/catalogue/options';
import { useReveal } from '@/hooks/useReveal';
import { ProductCard } from './ProductCard';

type SortKey = 'featured' | 'name-asc' | 'name-desc';

/** Cards shown at first and added per "Show more": keeps the page short on phones and saves image downloads. */
const PAGE_SIZE = 12;

export function Products() {
  const { ref, visible } = useReveal();
  const { products, catalogue, index, loading, error, refresh } = useCatalogue();
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [activeBrand, setActiveBrand] = useState<string>('all');
  const [activeFamily, setActiveFamily] = useState<string>('all');
  const [facetSel, setFacetSel] = useState<FacetSelection>({});
  const [sort, setSort] = useState<SortKey>('featured');
  const [shown, setShown] = useState(PAGE_SIZE);
  // Typing stays responsive while the list re-filters.
  const deferredQuery = useDeferredValue(query);

  const chooseCategory = (id: string) => {
    setActiveCategory(id);
    setActiveFamily('all');
    setFacetSel({});
  };

  // Only offer categories/brands that actually have published products.
  const categoryCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of products) m.set(p.categoryId, (m.get(p.categoryId) ?? 0) + 1);
    return m;
  }, [products]);
  const visibleCategories = catalogue.categories.filter((c) => categoryCounts.has(c.id));
  const visibleBrands = catalogue.brands.filter((b) => products.some((p) => p.brandId === b.id));

  // Product families (series / product lines) within the chosen category.
  const visibleFamilies = useMemo(
    () =>
      activeCategory === 'all'
        ? []
        : catalogue.families
            .filter((f) => f.categoryId === activeCategory)
            .map((f) => ({ family: f, count: products.filter((p) => p.familyId === f.id).length }))
            .filter((x) => x.count > 0),
    [activeCategory, catalogue.families, products]
  );

  const inScope = useMemo(
    () =>
      products.filter(
        (p) =>
          (activeCategory === 'all' || p.categoryId === activeCategory) &&
          (activeFamily === 'all' || p.familyId === activeFamily) &&
          (activeBrand === 'all' || p.brandId === activeBrand)
      ),
    [products, activeCategory, activeFamily, activeBrand]
  );

  // Option filters (Output type, Contact, Size …) appear once a category is chosen,
  // built only from configurations that actually exist.
  const facets = useMemo(
    () => (activeCategory === 'all' ? [] : buildFacets(inScope).filter((f) => f.values.length > 1)),
    [activeCategory, inScope]
  );
  const activeFacetSel = useMemo(
    () => Object.fromEntries(Object.entries(facetSel).filter(([k]) => facets.some((f) => f.key === k))),
    [facetSel, facets]
  );

  const toggleFacet = (facetKey: string, valueKey: string) =>
    setFacetSel((s) => {
      const next = { ...s };
      if (next[facetKey] === valueKey) delete next[facetKey];
      else next[facetKey] = valueKey;
      return next;
    });

  const filtered = useMemo(() => {
    let list = inScope.filter((p) => matchesFacets(p, activeFacetSel) && matchesQuery(p, index, deferredQuery));
    list = [...list];
    switch (sort) {
      case 'name-asc':
        list.sort((a, b) => a.name.localeCompare(b.name));
        break;
      case 'name-desc':
        list.sort((a, b) => b.name.localeCompare(a.name));
        break;
      default:
        list.sort((a, b) => Number(b.featured) - Number(a.featured) || a.sortOrder - b.sortOrder);
    }
    return list;
  }, [inScope, activeFacetSel, index, deferredQuery, sort]);

  // A new search or filter starts again from the first page.
  useEffect(() => setShown(PAGE_SIZE), [deferredQuery, activeCategory, activeFamily, activeBrand, activeFacetSel, sort]);
  const visibleProducts = filtered.slice(0, shown);

  const resetFilters = () => {
    setQuery('');
    chooseCategory('all');
    setActiveBrand('all');
  };

  const chip = (active: boolean) =>
    `shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold transition-all sm:py-1.5 ${
      active ? 'bg-navy-900 text-white shadow-card' : 'bg-navy-50 text-navy-600 hover:bg-navy-100'
    }`;

  return (
    <section id="products" ref={ref} className="bg-white py-14 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Heading */}
        <div className={`reveal ${visible ? 'is-visible' : ''} mx-auto max-w-2xl text-center`}>
          <span className="text-sm font-semibold uppercase tracking-wider text-accent-600">
            Product Catalogue
          </span>
          <h2 className="mt-3 text-3xl font-bold text-navy-900 sm:text-4xl">Our Products</h2>
          <p className="mt-4 text-navy-600">
            At Protect Electricals, we take pride in our extensive catalog of electrical products,
            sourced from the most trusted and renowned vendors.
          </p>
        </div>

        {/* Search + filters */}
        <div className="mx-auto mt-10 max-w-3xl">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-navy-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by product, brand or model number..."
                aria-label="Search products"
                className="w-full rounded-lg border border-navy-200 bg-white py-3 pl-11 pr-10 text-sm text-navy-900 placeholder:text-navy-400 transition-colors focus:border-accent-400 focus:ring-2 focus:ring-accent-100"
              />
              {query && (
                <button
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-navy-400 hover:text-navy-700"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:flex">
            {visibleBrands.length > 0 && (
              <div className="relative">
                <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-navy-400" />
                <select
                  value={activeBrand}
                  onChange={(e) => setActiveBrand(e.target.value)}
                  aria-label="Filter by brand"
                  className="w-full appearance-none rounded-lg border border-navy-200 bg-white py-3 pl-9 pr-8 text-sm font-medium text-navy-700 transition-colors focus:border-accent-400 focus:ring-2 focus:ring-accent-100 sm:w-44"
                >
                  <option value="all">All brands</option>
                  {visibleBrands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="relative">
              <SlidersHorizontal className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-navy-400" />
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                aria-label="Sort products"
                className="w-full appearance-none rounded-lg border border-navy-200 bg-white py-3 pl-9 pr-8 text-sm font-medium text-navy-700 transition-colors focus:border-accent-400 focus:ring-2 focus:ring-accent-100 sm:w-44"
              >
                <option value="featured">Featured first</option>
                <option value="name-asc">Name: A to Z</option>
                <option value="name-desc">Name: Z to A</option>
              </select>
            </div>
            </div>
          </div>

          {/* Category filters */}
          {/* Phones: one swipeable row. Larger screens: wrapped and centred. */}
          <div
            className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-thin sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0 sm:pb-0"
            role="group"
            aria-label="Filter by category"
          >
            <button type="button" onClick={() => chooseCategory('all')} aria-pressed={activeCategory === 'all'} className={chip(activeCategory === 'all')}>
              All
            </button>
            {visibleCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => chooseCategory(cat.id)}
                aria-pressed={activeCategory === cat.id}
                className={chip(activeCategory === cat.id)}
              >
                {cat.name}
                <span className={`ml-1.5 ${activeCategory === cat.id ? 'text-white/70' : 'text-navy-500'}`}>{categoryCounts.get(cat.id)}</span>
              </button>
            ))}
          </div>

          {visibleFamilies.length > 1 && (
            <div className="mt-3 flex flex-wrap justify-center gap-1.5" role="group" aria-label="Filter by product family">
              {[{ id: 'all', name: 'All families', count: inScope.length }, ...visibleFamilies.map((x) => ({ id: x.family.id, name: x.family.name, count: x.count }))].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={activeFamily === f.id}
                  onClick={() => {
                    setActiveFamily(f.id);
                    setFacetSel({});
                  }}
                  className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-all ${
                    activeFamily === f.id
                      ? 'border-accent-500 bg-accent-50 text-accent-700'
                      : 'border-navy-100 bg-white text-navy-500 hover:border-navy-200 hover:text-navy-700'
                  }`}
                >
                  {f.name}
                  {f.id !== 'all' && <span className="ml-1 text-navy-500">{f.count}</span>}
                </button>
              ))}
            </div>
          )}

          {facets.length > 0 && (
            <div className="mt-4 space-y-2 rounded-xl border border-navy-100 bg-navy-50/40 px-4 py-3">
              {facets.map((f) => (
                <div key={f.key} className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Filter by ${f.name}`}>
                  <span className="mr-1 w-24 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-navy-500">{f.name}</span>
                  {f.values.map((v) => {
                    const on = activeFacetSel[f.key] === v.key;
                    return (
                      <button
                        key={v.key}
                        onClick={() => toggleFacet(f.key, v.key)}
                        aria-pressed={on}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all ${
                          on ? 'bg-navy-900 text-white' : 'bg-white text-navy-600 ring-1 ring-navy-100 hover:ring-navy-300'
                        }`}
                      >
                        {v.label}
                      </button>
                    );
                  })}
                </div>
              ))}
              {Object.keys(activeFacetSel).length > 0 && (
                <button onClick={() => setFacetSel({})} className="text-xs font-semibold text-accent-700 hover:underline">
                  Clear option filters
                </button>
              )}
            </div>
          )}
        </div>

        {error && (
          <div className="mx-auto mt-8 flex max-w-xl items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="flex-1">We couldn't load the product catalogue right now.</span>
            <button onClick={() => void refresh()} className="font-semibold underline">
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-busy="true">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="overflow-hidden rounded-2xl border border-navy-100">
                <div className="aspect-[4/3] animate-pulse bg-navy-50" />
                <div className="space-y-2 p-5">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-navy-100" />
                  <div className="h-3 w-full animate-pulse rounded bg-navy-50" />
                  <div className="h-3 w-4/5 animate-pulse rounded bg-navy-50" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            <p className="mt-6 text-center text-sm text-navy-500" aria-live="polite">
              {filtered.length} {filtered.length === 1 ? 'product' : 'products'} found
            </p>

            {filtered.length > 0 ? (
              <>
              <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {visibleProducts.map((product) => (
                  <ProductCard key={product.id} product={product} filters={activeFacetSel} />
                ))}
              </div>
              {filtered.length > shown && (
                <div className="mt-10 flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShown((n) => n + PAGE_SIZE)}
                    className="inline-flex items-center gap-2 rounded-lg border border-navy-200 bg-white px-6 py-3 text-sm font-semibold text-navy-800 shadow-card transition-all hover:border-accent-300 hover:text-accent-700"
                  >
                    Show more products
                    <ChevronDown className="h-4 w-4" aria-hidden />
                  </button>
                  <p className="text-xs text-navy-500">
                    Showing {visibleProducts.length} of {filtered.length}
                  </p>
                </div>
              )}
              </>
            ) : (
              !error && (
                <div className="mt-12 flex flex-col items-center justify-center text-center">
                  <PackageSearch className="h-12 w-12 text-navy-300" />
                  <p className="mt-4 text-lg font-semibold text-navy-700">No products found</p>
                  <p className="mt-1 text-sm text-navy-500">Try adjusting your search or filters.</p>
                  <button
                    onClick={resetFilters}
                    className="mt-4 rounded-lg bg-navy-50 px-4 py-2 text-sm font-semibold text-navy-700 hover:bg-navy-100"
                  >
                    Reset filters
                  </button>
                </div>
              )
            )}
          </>
        )}
      </div>
    </section>
  );
}

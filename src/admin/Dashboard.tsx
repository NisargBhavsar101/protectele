import { useMemo, type ReactNode } from 'react';
import {
  AlertTriangle, ArrowRight, Boxes, ChevronRight, ExternalLink, FileSpreadsheet, FolderTree, ImageOff, Images, Inbox,
  Layers, MessageSquare, Package, Plus, Star, Tag,
} from 'lucide-react';
import type { Product } from '@/catalogue/types';
import { useCatalogue } from '@/context/CatalogueContext';
import { productCoverImage } from '@/catalogue/images';
import { CatalogueImage } from '@/components/CatalogueImage';
import { ENQUIRY_STATUSES, enquirySubject, type Enquiry } from '@/enquiries/enquiries';
import type { EnquiriesState } from './useEnquiries';
import type { AdminSection } from './sections';

interface Props {
  enquiryState: EnquiriesState;
  go: (section: AdminSection, action?: 'new') => void;
  onEditProduct: (p: Product) => void;
}

function relative(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days} d ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

interface DemandRow {
  key: string;
  label: string;
  sub: string;
  enquiries: number;
}

/**
 * Products and brands customers ask about most (spam excluded). A product
 * counts once per enquiry, however many of its models were listed; a brand
 * counts for its own range enquiries and for any of its products.
 */
function demand(list: Enquiry[]): { products: DemandRow[]; brands: DemandRow[] } {
  const products = new Map<string, DemandRow>();
  const brands = new Map<string, DemandRow>();
  const bump = (m: Map<string, DemandRow>, key: string, label: string, sub: string) => {
    const row = m.get(key) ?? { key, label, sub, enquiries: 0 };
    row.enquiries++;
    m.set(key, row);
  };
  for (const e of list) {
    if (e.status === 'spam') continue;
    const seenP = new Set<string>();
    const seenB = new Set<string>();
    for (const i of e.items) {
      if (i.kind !== 'brand') {
        const key = i.productId ?? i.productName.toLowerCase();
        if (key && !seenP.has(key)) {
          seenP.add(key);
          bump(products, key, i.productName, i.brandName);
        }
      }
      const bkey = i.brandId ?? i.brandName.toLowerCase();
      if (bkey && !seenB.has(bkey)) {
        seenB.add(bkey);
        bump(brands, bkey, i.brandName, '');
      }
    }
  }
  const top = (m: Map<string, DemandRow>) => [...m.values()].sort((a, b) => b.enquiries - a.enquiries || a.label.localeCompare(b.label)).slice(0, 6);
  return { products: top(products), brands: top(brands) };
}

function DemandList({ rows, empty }: { rows: DemandRow[]; empty: string }) {
  if (rows.length === 0) return <p className="px-5 py-10 text-center text-sm text-navy-500">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.enquiries));
  return (
    <ul className="space-y-2.5 px-5 py-4">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="min-w-0 truncate font-medium text-navy-700">
              {r.label}
              {r.sub && <span className="font-normal text-navy-400"> · {r.sub}</span>}
            </span>
            <span className="shrink-0 tabular-nums text-navy-500">
              {r.enquiries} enquir{r.enquiries === 1 ? 'y' : 'ies'}
            </span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-navy-100">
            <div className="h-full rounded-full bg-green-500" style={{ width: `${(r.enquiries / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Why a product needs attention, most important first. */
function problems(p: Product): string[] {
  const out: string[] = [];
  if (p.images.length === 0) out.push('No photo');
  if (!p.shortDescription) out.push('No short description');
  if (p.specifications.length + p.variants.length === 0) out.push('No specs or models');
  if (p.status === 'draft') out.push('Draft — hidden from website');
  return out;
}

function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-navy-100 bg-white shadow-card">
      <header className="flex items-center justify-between gap-3 border-b border-navy-100 px-5 py-3.5">
        <h2 className="font-display text-sm font-bold text-navy-900">{title}</h2>
        {action}
      </header>
      <div className="flex-1">{children}</div>
    </section>
  );
}

function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap py-1.5 text-xs font-semibold text-accent-600 hover:text-accent-700">
      {children}
      <ArrowRight className="h-3.5 w-3.5" />
    </button>
  );
}

export function Dashboard({ enquiryState, go, onEditProduct }: Props) {
  const { catalogue, mode } = useCatalogue();
  const { products, categories, brands, families } = catalogue;

  const stats = useMemo(() => {
    const published = products.filter((p) => p.status === 'published').length;
    return {
      products: products.length,
      published,
      drafts: products.length - published,
      featured: products.filter((p) => p.featured).length,
      models: products.reduce((n, p) => n + p.variants.length, 0),
      photos: products.reduce((n, p) => n + p.images.length + p.variants.reduce((m, v) => m + v.images.length, 0), 0),
      noPhoto: products.filter((p) => p.images.length === 0).length,
    };
  }, [products]);

  const attention = useMemo(
    () =>
      products
        .map((p) => ({ p, issues: problems(p) }))
        .filter((x) => x.issues.length > 0)
        .sort((a, b) => b.issues.length - a.issues.length || a.p.name.localeCompare(b.p.name)),
    [products]
  );

  const recent = useMemo(() => [...products].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6), [products]);

  const byCategory = useMemo(() => {
    const rows = categories
      .map((c) => ({ c, n: products.filter((p) => p.categoryId === c.id).length }))
      .sort((a, b) => b.n - a.n);
    return { rows, max: Math.max(1, ...rows.map((r) => r.n)) };
  }, [categories, products]);

  const topDemand = useMemo(() => demand(enquiryState.list), [enquiryState.list]);

  const openEnquiries = enquiryState.list.filter((e) => ['new', 'in_progress', 'quoted'].includes(e.status)).length;

  const statCards: { label: string; value: number; sub: string; icon: ReactNode; tone: string; to: AdminSection }[] = [
    { label: 'Products', value: stats.products, sub: `${stats.published} live · ${stats.drafts} draft`, icon: <Package className="h-5 w-5" />, tone: 'bg-accent-50 text-accent-600', to: 'products' },
    { label: 'New enquiries', value: enquiryState.newCount, sub: `${openEnquiries} open in total`, icon: <MessageSquare className="h-5 w-5" />, tone: 'bg-green-50 text-green-600', to: 'enquiries' },
    { label: 'Featured', value: stats.featured, sub: 'shown on the home page', icon: <Star className="h-5 w-5" />, tone: 'bg-amber-50 text-amber-600', to: 'products' },
    { label: 'Photos', value: stats.photos, sub: stats.noPhoto ? `${stats.noPhoto} products without one` : 'every product has one', icon: <Images className="h-5 w-5" />, tone: 'bg-violet-50 text-violet-600', to: 'images' },
    { label: 'Models', value: stats.models, sub: 'variants & part numbers', icon: <Boxes className="h-5 w-5" />, tone: 'bg-sky-50 text-sky-600', to: 'products' },
    { label: 'Categories & brands', value: categories.length + brands.length, sub: `${categories.length} categories · ${brands.length} brands`, icon: <FolderTree className="h-5 w-5" />, tone: 'bg-navy-100 text-navy-700', to: 'categories' },
  ];

  const actions: { label: string; hint: string; icon: ReactNode; onClick: () => void }[] = [
    { label: 'Add product', hint: 'with models, specs & photos', icon: <Package className="h-5 w-5" />, onClick: () => go('products', 'new') },
    { label: 'Upload images', hint: 'products, brands, home page', icon: <Images className="h-5 w-5" />, onClick: () => go('images') },
    { label: 'Add category', hint: 'group products together', icon: <FolderTree className="h-5 w-5" />, onClick: () => go('categories', 'new') },
    { label: 'Add brand', hint: 'logo, website, dealer status', icon: <Tag className="h-5 w-5" />, onClick: () => go('brands', 'new') },
    { label: 'Add family', hint: 'a product line / series', icon: <Layers className="h-5 w-5" />, onClick: () => go('families', 'new') },
    { label: 'Import / export', hint: 'Excel or CSV in bulk', icon: <FileSpreadsheet className="h-5 w-5" />, onClick: () => go('import') },
  ];

  return (
    <div className="space-y-6">
      {/* Welcome */}
      <div className="flex flex-col gap-4 rounded-2xl bg-gradient-to-br from-navy-900 via-navy-800 to-accent-900 px-6 py-6 text-white shadow-card sm:flex-row sm:items-center">
        <div className="flex-1">
          <p className="text-sm text-navy-200">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h2 className="mt-1 font-display text-2xl font-bold">{greeting()} 👋</h2>
          <p className="mt-1 max-w-xl text-sm text-navy-200">
            {enquiryState.newCount > 0
              ? `You have ${enquiryState.newCount} new enquir${enquiryState.newCount === 1 ? 'y' : 'ies'} waiting for a reply.`
              : 'No new enquiries right now.'}{' '}
            {mode === 'supabase' ? 'Every change you save appears on the website straight away.' : 'Local mode — changes are saved in this browser only.'}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => go('products', 'new')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-navy-900 transition hover:bg-accent-50"
          >
            <Plus className="h-4 w-4" />
            Add product
          </button>
          <a
            href="/"
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/10"
          >
            <ExternalLink className="h-4 w-4" />
            View website
          </a>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {statCards.map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={() => go(s.to)}
            className="group rounded-2xl border border-navy-100 bg-white p-4 text-left shadow-card transition hover:-translate-y-0.5 hover:border-accent-200 hover:shadow-card-hover"
          >
            <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${s.tone}`}>{s.icon}</span>
            <span className="mt-3 block font-display text-2xl font-bold tabular-nums text-navy-900">{s.value}</span>
            <span className="block text-sm font-semibold text-navy-700">{s.label}</span>
            <span className="mt-0.5 block text-xs text-navy-400">{s.sub}</span>
          </button>
        ))}
      </div>

      {/* Quick actions */}
      <section>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-navy-500">Quick actions</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={a.onClick}
              className="group flex flex-col items-start gap-2 rounded-2xl border border-dashed border-navy-200 bg-white/70 p-4 text-left transition hover:border-accent-400 hover:bg-white hover:shadow-card"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy-900 text-white transition group-hover:bg-accent-500">{a.icon}</span>
              <span>
                <span className="block text-sm font-semibold text-navy-900">{a.label}</span>
                <span className="block text-xs text-navy-400">{a.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
        {/* Recent enquiries */}
        <Panel title="Latest enquiries" action={<LinkButton onClick={() => go('enquiries')}>All enquiries</LinkButton>}>
          {enquiryState.list.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-10 text-center">
              <Inbox className="h-7 w-7 text-navy-300" />
              <p className="mt-2 text-sm text-navy-500">Enquiries from the website form will appear here.</p>
            </div>
          ) : (
            <ul className="divide-y divide-navy-100">
              {enquiryState.list.slice(0, 6).map((e) => {
                const s = ENQUIRY_STATUSES.find((x) => x.id === e.status)!;
                return (
                  <li key={e.id}>
                    <button type="button" onClick={() => go('enquiries')} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-navy-50/60">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy-100 text-sm font-bold text-navy-700">
                        {e.fullName.trim().charAt(0).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-navy-900">{e.fullName}</span>
                          <span className={`shrink-0 rounded-full px-1.5 py-px text-[11px] font-semibold ring-1 ring-inset ${s.tone}`}>{s.label}</span>
                        </span>
                        <span className="block truncate text-xs text-navy-500">{enquirySubject(e)}</span>
                      </span>
                      <span className="shrink-0 text-[11px] text-navy-400">{relative(e.createdAt)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        {/* Needs attention */}
        <Panel
          title={`Needs attention${attention.length ? ` (${attention.length})` : ''}`}
          action={<LinkButton onClick={() => go('products')}>All products</LinkButton>}
        >
          {attention.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-navy-500">Every product is complete and published. 🎉</p>
          ) : (
            <ul className="divide-y divide-navy-100">
              {attention.slice(0, 6).map(({ p, issues }) => (
                <li key={p.id}>
                  <button type="button" onClick={() => onEditProduct(p)} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-navy-50/60">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                      {issues[0] === 'No photo' ? <ImageOff className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-navy-900">{p.name}</span>
                      <span className="block truncate text-xs text-amber-700">{issues.join(' · ')}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-navy-300" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* Catalogue by category */}
        <Panel title="Products by category" action={<LinkButton onClick={() => go('categories')}>Manage</LinkButton>}>
          <ul className="space-y-2.5 px-5 py-4">
            {byCategory.rows.slice(0, 9).map(({ c, n }) => (
              <li key={c.id}>
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-navy-700">{c.name}</span>
                  <span className="tabular-nums text-navy-500">{n}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-navy-100">
                  <div className="h-full rounded-full bg-accent-500" style={{ width: `${(n / byCategory.max) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="border-t border-navy-100 px-5 py-2.5 text-xs text-navy-400">
            {categories.length} categories · {brands.length} brands · {families.length} families
          </p>
        </Panel>
      </div>

      {/* Demand */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Most enquired products" action={<LinkButton onClick={() => go('enquiries')}>Enquiries</LinkButton>}>
          <DemandList rows={topDemand.products} empty="Products customers enquire about will be ranked here." />
        </Panel>
        <Panel title="Most enquired brands" action={<LinkButton onClick={() => go('brands')}>Brands</LinkButton>}>
          <DemandList rows={topDemand.brands} empty="Brands customers enquire about will be ranked here." />
        </Panel>
      </div>

      {/* Recently updated */}
      <Panel title="Recently updated products" action={<LinkButton onClick={() => go('products')}>Open product list</LinkButton>}>
        <ul className="grid grid-cols-1 gap-px bg-navy-100 sm:grid-cols-2 xl:grid-cols-3">
          {recent.map((p) => {
            const img = productCoverImage(p);
            return (
              <li key={p.id} className="bg-white">
                <button type="button" onClick={() => onEditProduct(p)} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-navy-50/60">
                  <span className="flex h-11 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-navy-50">
                    {img ? <CatalogueImage src={img.url} alt="" className="h-full w-full object-contain" /> : <ImageOff className="h-4 w-4 text-navy-300" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      {p.featured && <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />}
                      <span className="truncate text-sm font-semibold text-navy-900">{p.name}</span>
                    </span>
                    <span className="block text-xs text-navy-400">
                      {p.status === 'published' ? 'Live' : 'Draft'} · updated {relative(p.updatedAt)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}

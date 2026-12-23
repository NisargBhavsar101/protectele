import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Building2, Check, Clock, Download, FileSpreadsheet, Inbox, Loader2, Mail, MailCheck, Package, Pencil, Phone,
  RotateCcw, Search, Trash2, X,
} from 'lucide-react';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import type { Product } from '@/catalogue/types';
import {
  enquiries, enquirySubject, ENQUIRY_STATUSES, sourceLabel, statusLabel,
  type ChannelNotification, type Enquiry, type EnquiryStatus, type NotificationChannel,
} from '@/enquiries/enquiries';
import { itemMeta, type EnquiryItem } from '@/enquiries/items';
import { useCatalogue } from '@/context/CatalogueContext';
import { productCoverImage } from '@/catalogue/images';
import { CatalogueImage } from '@/components/CatalogueImage';
import { buildTelUrl } from '@/lib/contact';
import { datedName, downloadSpreadsheet, type SpreadsheetFormat } from '@/lib/spreadsheet';
import { company } from '@/config/company';
import type { EnquiriesState } from './useEnquiries';
import { btn, ConfirmButton, Select, TextArea, TextInput } from './ui';

type StatusFilter = 'all' | 'open' | EnquiryStatus;

const OPEN: EnquiryStatus[] = ['new', 'in_progress', 'quoted'];

function StatusBadge({ status }: { status: EnquiryStatus }) {
  const s = ENQUIRY_STATUSES.find((x) => x.id === status)!;
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${s.tone}`}>{s.label}</span>;
}

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

function relative(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.round(hrs / 24);
  if (days < 7) return `${days} d ago`;
  return dateFmt.format(new Date(iso)).split(',')[0];
}

function toRows(list: Enquiry[]) {
  return [
    ['Received', 'Status', 'Name', 'Company', 'Mobile', 'Email', 'Preferred contact', 'Items', 'Products', 'Quantity', 'Requirement', 'Notes', 'Source'],
    ...list.map((e) => [
      dateFmt.format(new Date(e.createdAt)), statusLabel(e.status), e.fullName, e.companyName, e.phone, e.email,
      e.contactMethod, String(e.items.length), e.product, e.quantity, e.message, e.adminNotes, sourceLabel(e.source),
    ]),
  ];
}

/** One row per enquired product / model / brand, for pivoting demand by brand or model. */
function toItemRows(list: Enquiry[]) {
  return [
    ['Received', 'Status', 'Name', 'Company', 'Mobile', 'Type', 'Brand', 'Category', 'Family', 'Product', 'Model no.', 'Configuration', 'Quantity', 'Key specs'],
    ...list.flatMap((e) =>
      e.items.map((i) => [
        dateFmt.format(new Date(e.createdAt)), statusLabel(e.status), e.fullName, e.companyName, e.phone,
        i.kind === 'brand' ? 'Brand range' : i.kind === 'model' ? 'Model' : 'Product',
        i.brandName, i.categoryName, i.familyName, i.productName, i.modelNumber, i.configuration, i.quantity, i.specs.join('; '),
      ])
    ),
  ];
}

const itemText = (i: EnquiryItem) => `${i.label} ${i.brandName} ${i.modelNumber} ${i.configuration} ${i.categoryName} ${i.familyName}`;

// Keep the open enquiry when the admin pops into the product editor and back.
const ACTIVE_KEY = 'protect-electricals.admin.active-enquiry';

export function EnquiriesTab({ state, onEditProduct }: { state: EnquiriesState; onEditProduct?: (p: Product) => void }) {
  const { list, loading, error, reload } = state;
  const [filter, setFilter] = useState<StatusFilter>('open');
  const [brandFilter, setBrandFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [query, setQuery] = useState('');
  const [activeId, setActiveIdState] = useState<string | null>(() => sessionStorage.getItem(ACTIVE_KEY));
  const setActiveId = (id: string | null) => {
    setActiveIdState(id);
    if (id) sessionStorage.setItem(ACTIVE_KEY, id);
    else sessionStorage.removeItem(ACTIVE_KEY);
  };
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: list.length, open: 0 };
    for (const e of list) {
      c[e.status] = (c[e.status] ?? 0) + 1;
      if (OPEN.includes(e.status)) c.open++;
    }
    return c;
  }, [list]);

  // Brands asked about, most enquired first.
  const brandOptions = useMemo(() => {
    const n = new Map<string, number>();
    for (const e of list) for (const b of new Set(e.items.map((i) => i.brandName).filter(Boolean))) n.set(b, (n.get(b) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [list]);
  const sources = useMemo(() => [...new Set(list.map((e) => e.source))].sort(), [list]);

  const shown = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return list.filter((e) => {
      if (filter === 'open' ? !OPEN.includes(e.status) : filter !== 'all' && e.status !== filter) return false;
      if (brandFilter && !e.items.some((i) => i.brandName === brandFilter)) return false;
      if (sourceFilter && e.source !== sourceFilter) return false;
      if (!terms.length) return true;
      const text = `${e.fullName} ${e.companyName} ${e.phone} ${e.email} ${e.product} ${e.message} ${e.adminNotes} ${e.items.map(itemText).join(' ')}`.toLowerCase();
      return terms.every((t) => text.includes(t));
    });
  }, [list, filter, brandFilter, sourceFilter, query]);

  const active = list.find((e) => e.id === activeId) ?? null;

  // Drop checks for enquiries that no longer exist.
  useEffect(() => {
    setChecked((s) => {
      const ids = new Set(list.map((e) => e.id));
      const next = new Set([...s].filter((id) => ids.has(id)));
      return next.size === s.size ? s : next;
    });
  }, [list]);

  const run = async (fn: () => Promise<void>) => {
    setActionError(null);
    setBusy(true);
    try {
      await fn();
      await reload();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const doExport = (format: SpreadsheetFormat) => {
    const target = checked.size ? list.filter((e) => checked.has(e.id)) : shown;
    downloadSpreadsheet(format, datedName('protect-enquiries'), [
      { name: 'Enquiries', rows: toRows(target), widths: [20, 12, 22, 22, 16, 26, 12, 8, 50, 10, 60, 40, 14] },
      { name: 'Items', rows: toItemRows(target), widths: [20, 12, 22, 22, 16, 12, 20, 22, 22, 34, 18, 30, 10, 60] },
    ]);
  };

  const thisMonth = list.filter((e) => e.createdAt.slice(0, 7) === new Date().toISOString().slice(0, 7)).length;

  return (
    <div>
      {!enquiries.live && (
        <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>Local mode:</strong> only enquiries sent from this browser appear here. Connect Supabase so visitors' enquiries reach you.
        </p>
      )}

      {/* Summary */}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['New', counts.new ?? 0, 'text-accent-600'],
          ['Open (new, in progress, quoted)', counts.open, 'text-navy-900'],
          ['Won', counts.won ?? 0, 'text-green-700'],
          ['Received this month', thisMonth, 'text-navy-900'],
        ].map(([label, value, tone]) => (
          <div key={label} className="rounded-xl border border-navy-100 bg-white px-4 py-3 shadow-card">
            <dt className="text-xs font-medium text-navy-500">{label}</dt>
            <dd className={`mt-0.5 font-display text-2xl font-bold tabular-nums ${tone}`}>{value}</dd>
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
            placeholder="Search name, mobile, company, product, model no., message…"
            className="pl-9"
            aria-label="Search enquiries"
          />
        </div>
        <Select value={filter} onChange={(e) => setFilter(e.target.value as StatusFilter)} aria-label="Filter by status" className="lg:!w-52">
          <option value="open">Open ({counts.open})</option>
          <option value="all">All ({counts.all})</option>
          {ENQUIRY_STATUSES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label} ({counts[s.id] ?? 0})
            </option>
          ))}
        </Select>
        {brandOptions.length > 0 && (
          <Select value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)} aria-label="Filter by brand" className="lg:!w-48">
            <option value="">All brands</option>
            {brandOptions.map(([b, n]) => (
              <option key={b} value={b}>
                {b} ({n})
              </option>
            ))}
          </Select>
        )}
        {sources.length > 1 && (
          <Select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} aria-label="Filter by source" className="lg:!w-40">
            <option value="">All sources</option>
            {sources.map((s) => (
              <option key={s} value={s}>
                {sourceLabel(s)}
              </option>
            ))}
          </Select>
        )}
        <div className="flex gap-2">
          <button type="button" className={btn.secondary} onClick={() => doExport('xlsx')} disabled={!shown.length && !checked.size}>
            <FileSpreadsheet className="h-4 w-4" />
            Excel
          </button>
          <button type="button" className={btn.secondary} onClick={() => doExport('csv')} disabled={!shown.length && !checked.size}>
            <Download className="h-4 w-4" />
            CSV
          </button>
        </div>
      </div>

      {checked.size > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-navy-800 bg-navy-900 px-3 py-2 text-sm text-white">
          <span className="px-1 font-semibold">{checked.size} selected</span>
          <span className="mx-1 h-5 w-px bg-navy-700" />
          <span className="text-navy-300">Mark as</span>
          {ENQUIRY_STATUSES.map((s) => (
            <button
              key={s.id}
              type="button"
              disabled={busy}
              onClick={() => void run(() => enquiries.updateMany([...checked], { status: s.id }))}
              className="rounded-lg px-2 py-1 font-semibold text-navy-100 hover:bg-white/10 hover:text-white disabled:opacity-50"
            >
              {s.label}
            </button>
          ))}
          <ConfirmButton
            label="Delete"
            confirmLabel={`Delete ${checked.size}?`}
            icon={<Trash2 className="h-4 w-4" />}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-red-300 hover:bg-red-500/15"
            onConfirm={() =>
              void run(async () => {
                await enquiries.remove([...checked]);
                if (activeId && checked.has(activeId)) setActiveId(null);
                setChecked(new Set());
              })
            }
          />
          <button type="button" onClick={() => setChecked(new Set())} className="ml-auto rounded-lg p-1 text-navy-300 hover:bg-white/10" aria-label="Clear selection">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {(error || actionError) && <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{actionError ?? error}</p>}

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        {/* List */}
        <div className="overflow-hidden rounded-2xl border border-navy-100 bg-white shadow-card">
          {loading ? (
            <div className="flex justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-navy-400" />
            </div>
          ) : shown.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-16 text-center">
              <Inbox className="h-8 w-8 text-navy-300" />
              <p className="mt-2 text-sm font-semibold text-navy-700">{list.length ? 'No enquiries match' : 'No enquiries yet'}</p>
              <p className="mt-1 text-xs text-navy-500">
                {list.length ? 'Try another status or search.' : 'Enquiries sent from the website form appear here instantly.'}
              </p>
            </div>
          ) : (
            <ul className="max-h-[70vh] divide-y divide-navy-100 overflow-y-auto">
              {shown.map((e) => (
                <li key={e.id} className={`flex gap-3 px-3 py-3 transition-colors ${e.id === activeId ? 'bg-accent-50/70' : 'hover:bg-navy-50/60'}`}>
                  <input
                    type="checkbox"
                    checked={checked.has(e.id)}
                    onChange={() =>
                      setChecked((s) => {
                        const n = new Set(s);
                        if (n.has(e.id)) n.delete(e.id);
                        else n.add(e.id);
                        return n;
                      })
                    }
                    aria-label={`Select enquiry from ${e.fullName}`}
                    className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-navy-300 accent-accent-500"
                  />
                  <button type="button" onClick={() => setActiveId(e.id)} className="min-w-0 flex-1 text-left">
                    <div className="flex items-center gap-2">
                      {e.status === 'new' && <span className="h-2 w-2 shrink-0 rounded-full bg-accent-500" aria-label="New" />}
                      <span className={`truncate text-sm ${e.status === 'new' ? 'font-bold text-navy-900' : 'font-semibold text-navy-800'}`}>{e.fullName}</span>
                      <span className="ml-auto shrink-0 text-[11px] text-navy-400">{relative(e.createdAt)}</span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-navy-600">{enquirySubject(e)}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <StatusBadge status={e.status} />
                      {e.whatsappNotification?.status === 'failed' && (
                        <span title="WhatsApp notification failed: open for details" className="inline-flex items-center gap-0.5 rounded-full bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700 ring-1 ring-inset ring-red-200">
                          <AlertTriangle className="h-2.5 w-2.5" /> Not sent
                        </span>
                      )}
                      {e.source === 'whatsapp' && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-green-50 px-1.5 py-0.5 text-[11px] font-semibold text-green-700 ring-1 ring-inset ring-green-200">
                          <WhatsAppIcon className="h-2.5 w-2.5" /> WhatsApp
                        </span>
                      )}
                      <span className="truncate text-[11px] text-navy-400">{e.companyName || e.phone}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Detail */}
        {active ? (
          <EnquiryDetail key={active.id} enquiry={active} busy={busy} run={run} onClose={() => setActiveId(null)} onEditProduct={onEditProduct} />
        ) : (
          <div className="hidden items-center justify-center rounded-2xl border border-dashed border-navy-200 bg-white/50 text-sm text-navy-400 lg:flex">
            Select an enquiry to see the details
          </div>
        )}
      </div>
    </div>
  );
}

function EnquiryItems({ items, onEditProduct }: { items: EnquiryItem[]; onEditProduct?: (p: Product) => void }) {
  const { catalogue } = useCatalogue();
  return (
    <ul className="mt-1.5 divide-y divide-navy-100 rounded-xl border border-navy-100">
      {items.map((i, n) => {
        // Current catalogue entry, if it still exists (the snapshot above is what the customer saw).
        const product = i.productId ? catalogue.products.find((p) => p.id === i.productId) : undefined;
        const variant = product && i.variantId ? product.variants.find((v) => v.id === i.variantId) : undefined;
        const brand = i.brandId ? catalogue.brands.find((b) => b.id === i.brandId) : undefined;
        const img = variant?.images[0] ?? (product ? productCoverImage(product) : undefined);
        const imgUrl = img?.url ?? (i.kind === 'brand' ? brand?.logoUrl : undefined);
        return (
          <li key={n} className="flex gap-3 p-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-navy-100 bg-white p-0.5">
              {imgUrl ? (
                <CatalogueImage src={imgUrl} alt="" className="h-full w-full object-contain" />
              ) : i.kind === 'brand' ? (
                <Building2 className="h-5 w-5 text-navy-300" />
              ) : (
                <Package className="h-5 w-5 text-navy-300" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <p className="font-semibold text-navy-900">{i.kind === 'brand' ? `${i.brandName} — full range` : i.productName || i.label}</p>
                <span className="text-[11px] font-semibold uppercase tracking-wide text-navy-400">
                  {i.kind === 'brand' ? 'Brand' : i.kind === 'model' ? 'Model' : 'Product'}
                </span>
              </div>
              {i.kind !== 'brand' && (
                <p className="text-xs text-navy-600">
                  {[itemMeta(i), i.categoryName, i.familyName].filter(Boolean).join(' · ') || 'Any model'}
                </p>
              )}
              {i.specs.length > 0 && (
                <details className="mt-1 text-xs text-navy-500">
                  <summary className="cursor-pointer select-none font-medium text-navy-500 hover:text-navy-700">Key specs ({i.specs.length})</summary>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {i.specs.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </details>
              )}
              {i.productId && !product && <p className="mt-1 text-[11px] text-amber-700">No longer in the catalogue</p>}
              {product && onEditProduct && (
                <button
                  type="button"
                  onClick={() => onEditProduct(product)}
                  className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-accent-600 hover:text-accent-700"
                >
                  <Pencil className="h-3 w-3" /> Open product
                </button>
              )}
            </div>
            <div className="shrink-0 text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-navy-400">Qty</p>
              <p className="font-semibold tabular-nums text-navy-900">{i.quantity || '—'}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const shortTime = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Whether the automatic WhatsApp to the shop went out, with a retry when it didn't. */
function NotificationStatus({ enquiry: e, busy, run }: { enquiry: Enquiry; busy: boolean; run: (fn: () => Promise<void>) => Promise<void> }) {
  if (!enquiries.live) return null;
  return (
    <div className="mt-4 space-y-1.5">
      <ChannelLine channel="whatsapp" n={e.whatsappNotification} enquiryId={e.id} busy={busy} run={run} />
    </div>
  );
}

function ChannelLine({
  channel,
  n,
  enquiryId,
  busy,
  run,
}: {
  channel: NotificationChannel;
  n: ChannelNotification | null | undefined;
  enquiryId: string;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const isEmail = channel === 'email';
  const name = isEmail ? 'Email' : 'WhatsApp';
  const to = isEmail ? company.email : company.phones[0];
  const retry = (
    <button type="button" className={`${btn.ghost} ml-auto`} disabled={busy} onClick={() => void run(() => enquiries.retryEmail(enquiryId))}>
      <RotateCcw className="h-3.5 w-3.5" />
      {n ? 'Retry' : 'Send'}
    </button>
  );
  const ChannelIcon = isEmail ? Mail : WhatsAppIcon;

  let tone = 'bg-navy-50 text-navy-600';
  let icon = <ChannelIcon className="h-3.5 w-3.5 shrink-0" />;
  let text: string;
  let action: JSX.Element | null = null;
  let detail = '';

  if (!n) {
    text = `${name} to ${to}: not sent.`;
    action = retry;
  } else if (n.status === 'sent') {
    tone = 'bg-green-50 text-green-700';
    icon = isEmail ? <MailCheck className="h-3.5 w-3.5 shrink-0" /> : <Check className="h-3.5 w-3.5 shrink-0" />;
    text = `${name} sent to ${to}${n.sentAt ? ` · ${shortTime.format(new Date(n.sentAt))}` : ''}`;
  } else if (n.status === 'skipped') {
    text = `${name} not sent: ${n.lastError || 'same enquiry was sent moments earlier.'}`;
    action = retry;
  } else if (n.status === 'failed') {
    tone = 'bg-red-50 text-red-700';
    icon = <AlertTriangle className="h-3.5 w-3.5 shrink-0" />;
    text = `${name} to ${to} failed after ${n.attempts} attempt${n.attempts === 1 ? '' : 's'}.`;
    detail = n.lastError;
    action = retry;
  } else if (n.lastError) {
    tone = 'bg-amber-50 text-amber-800';
    icon = <AlertTriangle className="h-3.5 w-3.5 shrink-0" />;
    text = `${name} not sent yet; trying again ${shortTime.format(new Date(n.nextAttemptAt))}.`;
    detail = n.lastError;
    action = retry;
  } else {
    icon = <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />;
    text = `Sending ${name} to ${to}…`;
  }

  return (
    <div className={`rounded-lg px-3 py-2 text-xs ${tone}`}>
      <div className="flex items-center gap-2">
        {icon}
        <span className="font-semibold">{text}</span>
        {action}
      </div>
      {detail && <p className="mt-1 break-words pl-5 opacity-80">{detail}</p>}
    </div>
  );
}

function EnquiryDetail({
  enquiry: e,
  busy,
  run,
  onClose,
  onEditProduct,
}: {
  enquiry: Enquiry;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  onClose: () => void;
  onEditProduct?: (p: Product) => void;
}) {
  const [notes, setNotes] = useState(e.adminNotes);
  const notesDirty = notes !== e.adminNotes;

  const about =
    e.items.length === 0
      ? e.product && e.product !== 'General enquiry' ? ` about ${e.product}` : ''
      : e.items.length === 1
        ? ` about ${e.items[0].label}`
        : ` about:\n${e.items.map((i) => `• ${i.label}${i.quantity ? ` × ${i.quantity}` : ''}`).join('\n')}\n`;
  const reply = `Hello ${e.fullName.split(' ')[0]}, thank you for your enquiry${about} with ${company.name}. `;
  // Indian 10-digit mobiles get the +91 country code; numbers given with a code are used as typed.
  const digits = e.phone.replace(/\D/g, '').replace(/^0+/, '');
  const waUrl = `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(reply)}`;

  return (
    <article className="rounded-2xl border border-navy-100 bg-white p-5 shadow-card sm:p-6">
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-lg font-bold text-navy-900">{e.fullName}</h3>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-navy-500">
            <Clock className="h-3.5 w-3.5" />
            {dateFmt.format(new Date(e.createdAt))} · prefers {e.contactMethod} · via {sourceLabel(e.source)}
          </p>
        </div>
        <button type="button" onClick={onClose} className={btn.icon} aria-label="Close details">
          <X className="h-4 w-4" />
        </button>
      </header>

      <NotificationStatus enquiry={e} busy={busy} run={run} />

      {/* Quick actions */}
      <div className="mt-4 flex flex-wrap gap-2">
        <a href={buildTelUrl(e.phone)} className={btn.secondary}>
          <Phone className="h-4 w-4" />
          {e.phone}
        </a>
        <a href={waUrl} target="_blank" rel="noopener noreferrer" className={btn.secondary}>
          <WhatsAppIcon className="h-4 w-4 text-[#1DAA61]" />
          WhatsApp
        </a>
        {e.email && (
          <a href={`mailto:${e.email}?subject=${encodeURIComponent(`Your enquiry${e.items.length ? `: ${enquirySubject(e)}` : e.product ? `: ${e.product}` : ''}`)}`} className={btn.secondary}>
            <Mail className="h-4 w-4" />
            {e.email}
          </a>
        )}
      </div>

      <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
        {e.items.length > 0 ? (
          <div className="sm:col-span-2">
            <dt className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-navy-500">
              <Package className="h-3.5 w-3.5" /> {e.items.length === 1 ? 'Product' : `Products (${e.items.length})`}
            </dt>
            <dd>
              <EnquiryItems items={e.items} onEditProduct={onEditProduct} />
            </dd>
          </div>
        ) : (
          <>
            <div>
              <dt className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-navy-500">
                <Package className="h-3.5 w-3.5" /> Product
              </dt>
              <dd className="mt-0.5 text-navy-900">{e.product || 'General enquiry'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-navy-500">Quantity</dt>
              <dd className="mt-0.5 text-navy-900">{e.quantity || '—'}</dd>
            </div>
          </>
        )}
        {e.companyName && (
          <div className="sm:col-span-2">
            <dt className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-navy-500">
              <Building2 className="h-3.5 w-3.5" /> Company
            </dt>
            <dd className="mt-0.5 text-navy-900">{e.companyName}</dd>
          </div>
        )}
        <div className="sm:col-span-2">
          <dt className="text-xs font-semibold uppercase tracking-wide text-navy-500">Requirement</dt>
          <dd className="mt-1 whitespace-pre-wrap rounded-lg bg-navy-50/70 px-3 py-2 text-navy-800">{e.message}</dd>
        </div>
      </dl>

      {/* Status */}
      <div className="mt-5">
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-navy-500">Status</p>
        <div className="flex flex-wrap gap-1.5">
          {ENQUIRY_STATUSES.map((s) => (
            <button
              key={s.id}
              type="button"
              disabled={busy}
              onClick={() => s.id !== e.status && void run(() => enquiries.update(e.id, { status: s.id }))}
              aria-pressed={s.id === e.status}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset transition-all disabled:opacity-60 ${
                s.id === e.status ? s.tone : 'bg-white text-navy-500 ring-navy-200 hover:ring-navy-400'
              }`}
            >
              {s.id === e.status && <Check className="h-3 w-3" />}
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Notes */}
      <div className="mt-5">
        <label htmlFor="enquiry-notes" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-navy-500">
          Internal notes
        </label>
        <TextArea
          id="enquiry-notes"
          rows={4}
          value={notes}
          maxLength={8000}
          onChange={(ev) => setNotes(ev.target.value)}
          placeholder="Quoted price, follow-up date, who is handling it… (never shown to the customer)"
        />
        <div className="mt-2 flex items-center gap-2">
          <button type="button" className={btn.primary} disabled={!notesDirty || busy} onClick={() => void run(() => enquiries.update(e.id, { adminNotes: notes }))}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Save notes
          </button>
          {notesDirty && <span className="text-xs text-amber-700">Unsaved changes</span>}
          <ConfirmButton
            label="Delete enquiry"
            confirmLabel="Delete permanently?"
            icon={<Trash2 className="h-4 w-4" />}
            disabled={busy}
            className={`${btn.danger} ml-auto`}
            onConfirm={() =>
              void run(async () => {
                await enquiries.remove([e.id]);
                onClose();
              })
            }
          />
        </div>
      </div>
    </article>
  );
}

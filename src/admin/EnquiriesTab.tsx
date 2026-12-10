import { useEffect, useMemo, useState } from 'react';
import {
  Building2, Check, Clock, Download, FileSpreadsheet, Inbox, Loader2, Mail, MessageCircle, Package, Phone, Search, Trash2, X,
} from 'lucide-react';
import { enquiries, ENQUIRY_STATUSES, statusLabel, type Enquiry, type EnquiryStatus } from '@/enquiries/enquiries';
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
    ['Received', 'Status', 'Name', 'Company', 'Phone', 'Email', 'Preferred contact', 'Product', 'Quantity', 'Requirement', 'Notes', 'Source'],
    ...list.map((e) => [
      dateFmt.format(new Date(e.createdAt)), statusLabel(e.status), e.fullName, e.companyName, e.phone, e.email,
      e.contactMethod, e.product, e.quantity, e.message, e.adminNotes, e.source,
    ]),
  ];
}

export function EnquiriesTab({ state }: { state: EnquiriesState }) {
  const { list, loading, error, reload } = state;
  const [filter, setFilter] = useState<StatusFilter>('open');
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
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

  const shown = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return list.filter((e) => {
      if (filter === 'open' ? !OPEN.includes(e.status) : filter !== 'all' && e.status !== filter) return false;
      if (!terms.length) return true;
      const text = `${e.fullName} ${e.companyName} ${e.phone} ${e.email} ${e.product} ${e.message} ${e.adminNotes}`.toLowerCase();
      return terms.every((t) => text.includes(t));
    });
  }, [list, filter, query]);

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
      { name: 'Enquiries', rows: toRows(target), widths: [20, 12, 22, 22, 16, 26, 12, 34, 10, 60, 40, 10] },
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
            placeholder="Search name, phone, company, product, message…"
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
                    <p className="mt-0.5 truncate text-xs text-navy-600">{e.product || 'General enquiry'}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <StatusBadge status={e.status} />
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
          <EnquiryDetail key={active.id} enquiry={active} busy={busy} run={run} onClose={() => setActiveId(null)} />
        ) : (
          <div className="hidden items-center justify-center rounded-2xl border border-dashed border-navy-200 bg-white/50 text-sm text-navy-400 lg:flex">
            Select an enquiry to see the details
          </div>
        )}
      </div>
    </div>
  );
}

function EnquiryDetail({
  enquiry: e,
  busy,
  run,
  onClose,
}: {
  enquiry: Enquiry;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  onClose: () => void;
}) {
  const [notes, setNotes] = useState(e.adminNotes);
  const notesDirty = notes !== e.adminNotes;

  const reply = `Hello ${e.fullName.split(' ')[0]}, thank you for your enquiry${e.product ? ` about ${e.product}` : ''} with ${company.name}. `;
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
            {dateFmt.format(new Date(e.createdAt))} · prefers {e.contactMethod}
          </p>
        </div>
        <button type="button" onClick={onClose} className={btn.icon} aria-label="Close details">
          <X className="h-4 w-4" />
        </button>
      </header>

      {/* Quick actions */}
      <div className="mt-4 flex flex-wrap gap-2">
        <a href={buildTelUrl(e.phone)} className={btn.secondary}>
          <Phone className="h-4 w-4" />
          {e.phone}
        </a>
        <a href={waUrl} target="_blank" rel="noopener noreferrer" className={btn.secondary}>
          <MessageCircle className="h-4 w-4" />
          WhatsApp
        </a>
        {e.email && (
          <a href={`mailto:${e.email}?subject=${encodeURIComponent(`Your enquiry${e.product ? `: ${e.product}` : ''}`)}`} className={btn.secondary}>
            <Mail className="h-4 w-4" />
            {e.email}
          </a>
        )}
      </div>

      <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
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

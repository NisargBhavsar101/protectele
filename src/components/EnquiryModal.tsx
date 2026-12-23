import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  X, Send, CheckCircle2, AlertCircle, Loader2, Trash2, Package, Plus, Minus, Building2, ShoppingBag,
  ClipboardList, Phone, Mail,
} from 'lucide-react';
import { useEnquiry } from '@/context/EnquiryContext';
import { company } from '@/config/company';
import { buildWhatsAppUrl, buildEnquiryWhatsAppMessage, buildTelUrl } from '@/lib/contact';
import { track } from '@/lib/analytics';
import { enquiries, type ContactMethod } from '@/enquiries/enquiries';
import { itemMeta, summarizeItems, targetKey, type EnquiryTarget } from '@/enquiries/items';
import { useEnquiryList } from '@/enquiries/useEnquiryList';
import { CatalogueImage } from './CatalogueImage';
import { EnquiryItemPicker } from './EnquiryItemPicker';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import { useDialogFocus } from '@/hooks/useDialogFocus';

type Status = 'idle' | 'loading' | 'success' | 'error';

interface FormState {
  fullName: string;
  companyName: string;
  phone: string;
  email: string;
  quantity: string;
  message: string;
  contactMethod: ContactMethod;
}

const initial: FormState = {
  fullName: '',
  companyName: '',
  phone: '',
  email: '',
  quantity: '',
  message: '',
  contactMethod: 'Phone',
};

type Errors = Partial<Record<keyof FormState, string>>;

const digitCount = (s: string) => s.replace(/\D/g, '').length;

function contactErrors(form: FormState): Errors {
  const e: Errors = {};
  if (!form.fullName.trim()) e.fullName = 'Full name is required';
  const phone = form.phone.trim();
  if (!phone) e.phone = 'Mobile number is required';
  else if (!/^[+0-9 ()-]{7,25}$/.test(phone) || digitCount(phone) < 10 || digitCount(phone) > 15) {
    e.phone = 'Please enter a valid mobile number (10 digits, or with country code)';
  }
  if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    e.email = 'Please enter a valid email address';
  }
  return e;
}

function SectionTitle({ n, title, hint, id }: { n: number; title: string; hint?: string; id?: string }) {
  return (
    <div className="mb-3 flex items-start gap-3">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy-900 text-xs font-bold text-white">
        {n}
      </span>
      <div>
        <h3 id={id} className="font-display text-base font-semibold text-navy-900">
          {title}
        </h3>
        {hint && <p className="text-xs text-navy-500">{hint}</p>}
      </div>
    </div>
  );
}

export function EnquiryModal() {
  const { enquiryOpen, closeEnquiry, addToList, removeFromList, setQuantity, clearList } = useEnquiry();
  const { entries, items } = useEnquiryList();
  const [form, setForm] = useState<FormState>(initial);
  const [status, setStatus] = useState<Status>('idle');
  const [sentVia, setSentVia] = useState<'form' | 'whatsapp'>('form');
  const [sentCount, setSentCount] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Honeypot: hidden from people, filled in by spam bots.
  const [trap, setTrap] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);
  useDialogFocus(enquiryOpen, panelRef);

  useEffect(() => {
    if (!enquiryOpen) return;
    setStatus('idle');
    setErrors({});
    setSubmitError(null);
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeEnquiry();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [enquiryOpen, closeEnquiry]);

  const listed = useMemo(() => new Set(entries.map((e) => e.entry.key)), [entries]);

  const validate = (): boolean => {
    const e = contactErrors(form);
    if (!form.message.trim()) e.message = 'Please describe your requirement';
    setErrors(e);
    const first = (['fullName', 'phone', 'email', 'message'] as const).find((k) => e[k]);
    if (first) document.getElementById(first)?.focus();
    return Object.keys(e).length === 0;
  };

  const payload = (source: 'website' | 'whatsapp', fallbackMessage = '') => ({
    fullName: form.fullName.trim(),
    companyName: form.companyName.trim(),
    phone: form.phone.trim(),
    email: form.email.trim(),
    product: summarizeItems(items),
    productId: items.find((i) => i.productId)?.productId ?? null,
    quantity: items.length ? '' : form.quantity.trim(),
    message: form.message.trim() || fallbackMessage,
    contactMethod: source === 'whatsapp' ? ('WhatsApp' as const) : form.contactMethod,
    source,
    items,
  });

  const finish = (via: 'form' | 'whatsapp') => {
    setSentVia(via);
    setSentCount(items.length);
    setStatus('success');
    clearList();
    setForm((f) => ({ ...initial, fullName: f.fullName, companyName: f.companyName, phone: f.phone, email: f.email }));
  };

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!validate()) return;
    setStatus('loading');
    setSubmitError(null);
    try {
      if (!trap) await enquiries.submit(payload('website'));
      track('enquiry_submitted', { items: items.length, product: summarizeItems(items), method: form.contactMethod });
      finish('form');
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : null);
      setStatus('error');
    }
  };

  const handleWhatsApp = () => {
    track('whatsapp_clicked', { source: 'enquiry_form', items: items.length });
    const msg = buildEnquiryWhatsAppMessage({
      items,
      product: 'General enquiry',
      quantity: form.quantity.trim(),
      name: form.fullName.trim(),
      company: form.companyName.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      message: form.message.trim(),
    });
    // Open first: browsers block pop-ups opened after an await.
    window.open(buildWhatsAppUrl(msg), '_blank', 'noopener,noreferrer');
    // Keep a copy for the admin when the contact details are usable; WhatsApp works either way.
    if (!trap && Object.keys(contactErrors(form)).length === 0) {
      void enquiries.submit(payload('whatsapp', 'Sent via WhatsApp.')).catch(() => undefined);
    }
    finish('whatsapp');
  };

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const pick = (t: EnquiryTarget) => {
    addToList(t);
    track('enquiry_started', { source: 'enquiry_form', target: targetKey(t) });
  };

  if (!enquiryOpen) return null;

  const inputCls = (key: keyof FormState) =>
    `w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-navy-900 placeholder:text-navy-400 transition-colors focus:ring-2 focus:outline-none ${
      errors[key]
        ? 'border-red-300 focus:border-red-400 focus:ring-red-100'
        : 'border-navy-200 focus:border-accent-400 focus:ring-accent-100'
    }`;

  const labelCls = 'mb-1.5 block text-xs font-semibold uppercase tracking-wide text-navy-600';

  // Quantity is free text ("50 units", "2 boxes"); the stepper adjusts its leading number.
  const stepQty = (key: string, current: string, delta: number) => {
    const m = current.match(/^\s*(\d+)(.*)$/);
    const n = Math.max(0, (m ? parseInt(m[1], 10) : 0) + delta);
    setQuantity(key, n === 0 ? '' : `${n}${m ? m[2] : ''}`);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center p-0 animate-fade-in sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="enquiry-title"
    >
      <div className="absolute inset-0 bg-navy-950/70 backdrop-blur-sm" onClick={closeEnquiry} />

      <div ref={panelRef} tabIndex={-1} className="relative z-10 flex max-h-[96vh] max-h-[96dvh] w-full max-w-3xl outline-none flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl animate-slide-up sm:max-h-[92vh] sm:rounded-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 bg-gradient-to-r from-navy-900 to-navy-800 px-5 py-4 sm:px-7 sm:py-5">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-500/20 text-accent-300 sm:flex">
              <ClipboardList className="h-5 w-5" />
            </span>
            <div>
              <h2 id="enquiry-title" className="font-display text-lg font-bold text-white sm:text-xl">
                Request a Quotation
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-navy-300 sm:text-sm">
                Add one product, specific models or a whole brand — we'll reply with availability and best price.
              </p>
            </div>
          </div>
          <button
            onClick={closeEnquiry}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-navy-200 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Close form"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {status === 'success' ? (
          <div className="overflow-y-auto px-6 py-10 sm:px-8">
            <div className="flex flex-col items-center text-center animate-scale-in" role="status">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-green-50 text-green-500">
                <CheckCircle2 className="h-9 w-9" />
              </div>
              <h3 className="mt-5 font-display text-xl font-bold text-navy-900">
                {sentVia === 'whatsapp' ? 'Continue in WhatsApp' : 'Thank you! Your enquiry has been received.'}
              </h3>
              <p className="mt-2 max-w-sm text-sm text-navy-600">
                {sentVia === 'whatsapp'
                  ? 'Your message is ready in WhatsApp — just press send. If it did not open, message us at '
                  : `We received your enquiry${sentCount ? ` for ${sentCount} item${sentCount > 1 ? 's' : ''}` : ''}. Our team will get back to you shortly.`}
                {sentVia === 'whatsapp' && (
                  <a href={buildWhatsAppUrl('')} target="_blank" rel="noopener noreferrer" className="font-semibold text-green-700">
                    +{company.whatsappRaw}
                  </a>
                )}
              </p>
              <button
                onClick={closeEnquiry}
                className="mt-6 rounded-lg bg-navy-900 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-5 py-6 scrollbar-thin sm:px-7">
              <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <label htmlFor="enquiry-website">Website</label>
                <input id="enquiry-website" type="text" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
              </div>

              {/* 1 · Items */}
              <section aria-labelledby="enquiry-items-heading">
                <div className="flex items-start justify-between gap-2">
                  <SectionTitle
                    n={1}
                    id="enquiry-items-heading"
                    title={`Products & models${entries.length ? ` (${entries.length})` : ''}`}
                    hint="Set a quantity for each line. Leave blank if you're not sure yet."
                  />
                  {entries.length > 1 && (
                    <button
                      type="button"
                      onClick={clearList}
                      className="mt-1 shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-navy-400 transition-colors hover:bg-red-50 hover:text-red-600"
                    >
                      Remove all
                    </button>
                  )}
                </div>

                {entries.length === 0 ? (
                  <div className="flex items-center gap-3 rounded-xl border border-dashed border-navy-200 bg-navy-50/50 px-4 py-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-navy-300 shadow-sm">
                      <ShoppingBag className="h-5 w-5" />
                    </span>
                    <p className="text-sm text-navy-600">
                      No products added yet — this will be sent as a <strong className="text-navy-800">general enquiry</strong>.
                      Add items below, or use <strong className="text-navy-800">Add to enquiry</strong> while browsing.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-xl border border-navy-200">
                    <div className="hidden grid-cols-[2rem_1fr_9rem_2.25rem] items-center gap-3 border-b border-navy-200 bg-navy-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-navy-500 sm:grid">
                      <span>#</span>
                      <span>Item</span>
                      <span className="text-center">Quantity</span>
                      <span className="sr-only">Remove</span>
                    </div>
                    <ul className="divide-y divide-navy-100">
                      {entries.map(({ entry, item, image, productCount }, i) => {
                        const kindLabel = item.kind === 'brand' ? 'Brand range' : item.kind === 'model' ? 'Model' : 'Product';
                        const kindCls =
                          item.kind === 'brand'
                            ? 'bg-purple-50 text-purple-700 ring-purple-200'
                            : item.kind === 'model'
                              ? 'bg-accent-50 text-accent-700 ring-accent-200'
                              : 'bg-navy-50 text-navy-600 ring-navy-200';
                        return (
                          <li
                            key={entry.key}
                            className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-3 px-4 py-3.5 transition-colors hover:bg-navy-50/40 sm:grid-cols-[2rem_1fr_9rem_2.25rem]"
                          >
                            <span className="hidden text-sm font-semibold tabular-nums text-navy-400 sm:block">{i + 1}</span>

                            <div className="flex min-w-0 items-start gap-3">
                              <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-navy-100 bg-white p-1">
                                {image ? (
                                  <CatalogueImage src={image.url} alt="" className="h-full w-full object-contain" />
                                ) : item.kind === 'brand' ? (
                                  <Building2 className="h-5 w-5 text-navy-300" />
                                ) : (
                                  <Package className="h-5 w-5 text-navy-300" />
                                )}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <p className="text-sm font-semibold leading-snug text-navy-900">
                                    {item.kind === 'brand' ? item.brandName : item.productName}
                                  </p>
                                  <span className={`rounded-full px-2 py-px text-[11px] font-semibold uppercase tracking-wide ring-1 ring-inset ${kindCls}`}>
                                    {kindLabel}
                                  </span>
                                </div>
                                {item.kind === 'model' && item.modelNumber && (
                                  <p className="mt-1">
                                    <span className="rounded bg-navy-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-navy-700">
                                      {item.modelNumber}
                                    </span>
                                  </p>
                                )}
                                <p className="mt-1 text-xs leading-relaxed text-navy-500">
                                  {item.kind === 'brand'
                                    ? `Entire range${productCount ? ` · ${productCount} product${productCount > 1 ? 's' : ''}` : ''}`
                                    : item.kind === 'product'
                                      ? [item.brandName, item.categoryName, 'Any model — specify in requirement'].filter(Boolean).join(' · ')
                                      : [item.brandName, item.configuration !== item.modelNumber && item.configuration]
                                          .filter(Boolean)
                                          .join(' · ') || itemMeta(item)}
                                </p>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => removeFromList(entry.key)}
                              className="order-none self-start rounded-lg p-2 text-navy-500 transition-colors hover:bg-red-50 hover:text-red-600 sm:order-last sm:self-center"
                              aria-label={`Remove ${item.label}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>

                            <div className="col-span-2 flex items-center justify-end gap-2 sm:col-span-1 sm:justify-center">
                              <span className="text-xs font-medium text-navy-500 sm:hidden">Qty</span>
                              <div className="flex h-9 items-stretch overflow-hidden rounded-lg border border-navy-200 bg-white focus-within:border-accent-400 focus-within:ring-2 focus-within:ring-accent-100">
                                <button
                                  type="button"
                                  onClick={() => stepQty(entry.key, entry.quantity, -1)}
                                  className="flex w-8 items-center justify-center text-navy-500 transition-colors hover:bg-navy-50 hover:text-navy-900"
                                  aria-label={`Decrease quantity for ${item.label}`}
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <label className="sr-only" htmlFor={`qty-${entry.key}`}>
                                  Quantity for {item.label}
                                </label>
                                <input
                                  id={`qty-${entry.key}`}
                                  type="text"
                                  inputMode="numeric"
                                  value={entry.quantity}
                                  maxLength={60}
                                  onChange={(e) => setQuantity(entry.key, e.target.value)}
                                  placeholder="—"
                                  className="w-14 border-x border-navy-200 text-center text-sm font-semibold tabular-nums text-navy-900 placeholder:font-normal placeholder:text-navy-300 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => stepQty(entry.key, entry.quantity, 1)}
                                  className="flex w-8 items-center justify-center text-navy-500 transition-colors hover:bg-navy-50 hover:text-navy-900"
                                  aria-label={`Increase quantity for ${item.label}`}
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                <EnquiryItemPicker listed={listed} hasItems={entries.length > 0} onPick={pick} />
              </section>

              {/* 2 · Contact details */}
              <section aria-labelledby="enquiry-contact-heading">
                <SectionTitle n={2} id="enquiry-contact-heading" title="Your contact details" hint="So we can send you the quotation." />
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="fullName" className={labelCls}>
                      Full name <span className="text-red-600" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="fullName"
                      type="text"
                      value={form.fullName}
                      maxLength={120}
                      onChange={(e) => update('fullName', e.target.value)}
                      className={inputCls('fullName')}
                      placeholder="Your full name"
                      autoComplete="name"
                      aria-invalid={!!errors.fullName}
                      aria-describedby={errors.fullName ? 'fullName-error' : undefined}
                      aria-required="true"
                    />
                    {errors.fullName && <p id="fullName-error" className="mt-1 text-xs text-red-600">{errors.fullName}</p>}
                  </div>
                  <div>
                    <label htmlFor="companyName" className={labelCls}>
                      Company <span className="font-normal normal-case tracking-normal text-navy-400">(optional)</span>
                    </label>
                    <input
                      id="companyName"
                      type="text"
                      value={form.companyName}
                      maxLength={160}
                      onChange={(e) => update('companyName', e.target.value)}
                      className={inputCls('companyName')}
                      placeholder="Company name"
                      autoComplete="organization"
                    />
                  </div>
                  <div>
                    <label htmlFor="phone" className={labelCls}>
                      Mobile number <span className="text-red-600" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="phone"
                      type="tel"
                      inputMode="tel"
                      value={form.phone}
                      maxLength={25}
                      onChange={(e) => update('phone', e.target.value)}
                      className={inputCls('phone')}
                      placeholder="+91 98765 43210"
                      autoComplete="tel"
                      aria-invalid={!!errors.phone}
                      aria-describedby={errors.phone ? 'phone-error' : undefined}
                      aria-required="true"
                    />
                    {errors.phone && <p id="phone-error" className="mt-1 text-xs text-red-600">{errors.phone}</p>}
                  </div>
                  <div>
                    <label htmlFor="email" className={labelCls}>
                      Email <span className="font-normal normal-case tracking-normal text-navy-400">(optional)</span>
                    </label>
                    <input
                      id="email"
                      type="email"
                      value={form.email}
                      maxLength={254}
                      onChange={(e) => update('email', e.target.value)}
                      className={inputCls('email')}
                      placeholder="you@company.com"
                      autoComplete="email"
                      aria-invalid={!!errors.email}
                      aria-describedby={errors.email ? 'email-error' : undefined}
                    />
                    {errors.email && <p id="email-error" className="mt-1 text-xs text-red-600">{errors.email}</p>}
                  </div>
                </div>

                <div className="mt-4">
                  <p className={labelCls}>Preferred contact method</p>
                  <div className="grid grid-cols-3 gap-2" role="group" aria-label="Preferred contact method">
                    {(
                      [
                        ['Phone', Phone],
                        ['WhatsApp', WhatsAppIcon],
                        ['Email', Mail],
                      ] as const
                    ).map(([m, Icon]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => update('contactMethod', m as ContactMethod)}
                        aria-pressed={form.contactMethod === m}
                        className={`flex min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 text-[13px] font-medium transition-all sm:gap-2 sm:px-3 sm:text-sm ${
                          form.contactMethod === m
                            ? 'border-accent-400 bg-accent-50 text-accent-700 ring-1 ring-accent-400'
                            : 'border-navy-200 text-navy-600 hover:border-navy-300 hover:bg-navy-50'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {/* 3 · Requirement */}
              <section aria-labelledby="enquiry-req-heading">
                <SectionTitle
                  n={3}
                  id="enquiry-req-heading"
                  title="Requirement details"
                  hint="Application, ratings, delivery location, required date — anything that helps us quote accurately."
                />
                {entries.length === 0 && (
                  <div className="mb-4 sm:max-w-xs">
                    <label htmlFor="quantity" className={labelCls}>
                      Quantity
                    </label>
                    <input
                      id="quantity"
                      type="text"
                      value={form.quantity}
                      maxLength={60}
                      onChange={(e) => update('quantity', e.target.value)}
                      className={inputCls('quantity')}
                      placeholder="e.g. 50 units"
                    />
                  </div>
                )}
                <label htmlFor="message" className={labelCls}>
                  Message <span className="text-red-600" aria-hidden="true">*</span>
                </label>
                <textarea
                  id="message"
                  value={form.message}
                  maxLength={4000}
                  onChange={(e) => update('message', e.target.value)}
                  rows={4}
                  className={`${inputCls('message')} resize-y`}
                  placeholder="e.g. Required for panel upgrade at Ahmedabad site, delivery within 2 weeks…"
                  aria-invalid={!!errors.message}
                  aria-describedby={errors.message ? 'message-error' : undefined}
                  aria-required="true"
                />
                <div className="mt-1 flex justify-between gap-2 text-xs">
                  <span id="message-error" className="text-red-600">{errors.message}</span>
                  <span className="text-navy-400 tabular-nums">{form.message.length}/4000</span>
                </div>
              </section>

              {status === 'error' && (
                <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {submitError || 'Something went wrong. Please try again or contact us directly.'}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="shrink-0 border-t border-navy-100 bg-navy-50/60 px-5 py-4 sm:px-7">
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
                <p className="flex-1 text-center text-xs text-navy-500 sm:text-left">
                  {entries.length > 0 ? (
                    <>
                      <strong className="text-navy-800">{entries.length}</strong> item{entries.length > 1 ? 's' : ''} · details attached
                      automatically.{' '}
                    </>
                  ) : null}
                  Or call{' '}
                  <a href={buildTelUrl(company.phones[0])} className="font-semibold text-navy-700 hover:text-accent-600">
                    {company.phones[0]}
                  </a>
                </p>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={handleWhatsApp}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-green-200 bg-white px-4 py-2.5 text-sm font-semibold text-green-700 transition-all hover:border-green-300 hover:bg-green-50 sm:flex-none"
                  >
                    <WhatsAppIcon className="h-4 w-4 text-[#1DAA61]" />
                    WhatsApp
                  </button>
                  <button
                    type="submit"
                    disabled={status === 'loading'}
                    className="flex flex-[2] items-center justify-center gap-2 rounded-lg bg-accent-500 px-6 py-2.5 text-sm font-semibold text-white shadow-glow transition-all hover:bg-accent-600 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70 sm:flex-none"
                  >
                    {status === 'loading' ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Submitting…
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4" />
                        Submit Enquiry
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

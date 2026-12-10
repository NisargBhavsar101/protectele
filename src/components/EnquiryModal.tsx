import { useEffect, useState, type FormEvent } from 'react';
import { X, Send, CheckCircle2, AlertCircle, Loader2, MessageCircle } from 'lucide-react';
import { useEnquiry } from '@/context/EnquiryContext';
import { useCatalogue } from '@/context/CatalogueContext';
import { enquiryLabel, variantDetail } from '@/catalogue/selectors';
import { company } from '@/config/company';
import { buildWhatsAppUrl, buildEnquiryWhatsAppMessage } from '@/lib/contact';
import { track } from '@/lib/analytics';
import { enquiries } from '@/enquiries/enquiries';

type Status = 'idle' | 'loading' | 'success' | 'error';
type ContactMethod = 'Phone' | 'WhatsApp' | 'Email';

interface FormState {
  fullName: string;
  companyName: string;
  phone: string;
  email: string;
  product: string;
  quantity: string;
  message: string;
  contactMethod: ContactMethod;
}

const initial: FormState = {
  fullName: '',
  companyName: '',
  phone: '',
  email: '',
  product: '',
  quantity: '',
  message: '',
  contactMethod: 'Phone',
};

export function EnquiryModal() {
  const { enquiryOpen, closeEnquiry, selectedProduct } = useEnquiry();
  const { products, catalogue } = useCatalogue();
  const [form, setForm] = useState<FormState>(initial);
  const [status, setStatus] = useState<Status>('idle');
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Honeypot: hidden from people, filled in by spam bots.
  const [trap, setTrap] = useState('');

  // Populate selected product when modal opens
  useEffect(() => {
    if (enquiryOpen) {
      setForm((f) => ({ ...f, product: selectedProduct || f.product }));
      setStatus('idle');
      setErrors({});
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [enquiryOpen, selectedProduct]);

  // Close on Escape
  useEffect(() => {
    if (!enquiryOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeEnquiry();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enquiryOpen, closeEnquiry]);

  const validate = (): boolean => {
    const e: Partial<Record<keyof FormState, string>> = {};
    if (!form.fullName.trim()) e.fullName = 'Full name is required';
    if (!form.phone.trim()) {
      e.phone = 'Phone number is required';
    } else if (!/^[+0-9 ()-]{7,25}$/.test(form.phone.trim())) {
      e.phone = 'Please enter a valid phone number';
    }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      e.email = 'Please enter a valid email address';
    }
    if (!form.product) e.product = 'Please select a product';
    if (!form.message.trim()) e.message = 'Please describe your requirement';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!validate()) return;
    setStatus('loading');

    setSubmitError(null);
    try {
      if (!trap) {
        // Link the enquiry to the catalogue product (or model) it names.
        const match = products.find(
          (p) => p.name === form.product || p.variants.some((v) => enquiryLabel(p, v) === form.product)
        );
        await enquiries.submit({
          fullName: form.fullName.trim(),
          companyName: form.companyName.trim(),
          phone: form.phone.trim(),
          email: form.email.trim(),
          product: form.product,
          productId: match?.id ?? null,
          quantity: form.quantity.trim(),
          message: form.message.trim(),
          contactMethod: form.contactMethod,
          source: 'website',
        });
      }
      track('enquiry_submitted', { product: form.product, method: form.contactMethod });
      setStatus('success');
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : null);
      setStatus('error');
    }
  };

  const handleWhatsApp = () => {
    track('whatsapp_clicked', { source: 'enquiry_form', product: form.product });
    const msg = buildEnquiryWhatsAppMessage({
      name: form.fullName,
      product: form.product,
      quantity: form.quantity,
      message: form.message,
    });
    window.open(buildWhatsAppUrl(msg), '_blank', 'noopener,noreferrer');
  };

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const reset = () => {
    setForm(initial);
    setStatus('idle');
    closeEnquiry();
  };

  if (!enquiryOpen) return null;

  const inputCls = (key: keyof FormState) =>
    `w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-navy-900 placeholder:text-navy-400 transition-colors focus:ring-2 focus:outline-none ${
      errors[key]
        ? 'border-red-300 focus:border-red-400 focus:ring-red-100'
        : 'border-navy-200 focus:border-accent-400 focus:ring-accent-100'
    }`;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Send enquiry form"
    >
      <div className="absolute inset-0 bg-navy-950/70 backdrop-blur-sm" onClick={reset} />

      <div className="relative z-10 w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl animate-slide-up max-h-[92vh] overflow-y-auto scrollbar-thin">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-navy-100 bg-navy-900 px-6 py-5">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Send Us Your Requirement</h2>
            <p className="mt-0.5 text-xs text-navy-300">
              Fill in your details and our team will get back to you.
            </p>
          </div>
          <button
            onClick={reset}
            className="flex h-9 w-9 items-center justify-center rounded-full text-navy-200 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Close form"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 sm:p-8">
          {status === 'success' ? (
            <div className="flex flex-col items-center py-8 text-center animate-scale-in">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-green-50 text-green-500">
                <CheckCircle2 className="h-9 w-9" />
              </div>
              <h3 className="mt-5 font-display text-xl font-bold text-navy-900">
                Thank you! Your enquiry has been received.
              </h3>
              <p className="mt-2 max-w-sm text-sm text-navy-600">
                Our team will get back to you shortly.
              </p>
              <button
                onClick={reset}
                className="mt-6 rounded-lg bg-navy-900 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800"
              >
                Close
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <label htmlFor="enquiry-website">Website</label>
                <input id="enquiry-website" type="text" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="fullName" className="mb-1.5 block text-sm font-medium text-navy-800">
                    Full Name <span className="text-red-500">*</span>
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
                  />
                  {errors.fullName && (
                    <p className="mt-1 text-xs text-red-600">{errors.fullName}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="companyName" className="mb-1.5 block text-sm font-medium text-navy-800">
                    Company Name
                  </label>
                  <input
                    id="companyName"
                    type="text"
                    value={form.companyName}
                    maxLength={160}
                    onChange={(e) => update('companyName', e.target.value)}
                    className={inputCls('companyName')}
                    placeholder="Company name (optional)"
                    autoComplete="organization"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="phone" className="mb-1.5 block text-sm font-medium text-navy-800">
                    Phone Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="phone"
                    type="tel"
                    value={form.phone}
                    maxLength={25}
                    onChange={(e) => update('phone', e.target.value)}
                    className={inputCls('phone')}
                    placeholder="+91 98765 43210"
                    autoComplete="tel"
                  />
                  {errors.phone && <p className="mt-1 text-xs text-red-600">{errors.phone}</p>}
                </div>

                <div>
                  <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-navy-800">
                    Email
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
                  />
                  {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email}</p>}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="product" className="mb-1.5 block text-sm font-medium text-navy-800">
                    Product <span className="text-red-500">*</span>
                  </label>
                  <select
                    id="product"
                    value={form.product}
                    onChange={(e) => update('product', e.target.value)}
                    className={inputCls('product')}
                  >
                    <option value="">Select a product</option>
                    <option value="General Enquiry">General Enquiry</option>
                    {/* Keep a pre-selected value visible even if it isn't in the list */}
                    {form.product &&
                      form.product !== 'General Enquiry' &&
                      !products.some(
                        (p) =>
                          p.name === form.product ||
                          p.variants.some((v) => enquiryLabel(p, v) === form.product)
                      ) && <option value={form.product}>{form.product}</option>}
                    {catalogue.categories.map((cat) => {
                      const inCat = products.filter((p) => p.categoryId === cat.id);
                      if (inCat.length === 0) return null;
                      return (
                        <optgroup key={cat.id} label={cat.name}>
                          {inCat.flatMap((p) => [
                            <option key={p.id} value={p.name}>
                              {p.name}
                            </option>,
                            ...p.variants
                              .filter((v) => v.isActive)
                              .map((v) => (
                                <option key={v.id} value={enquiryLabel(p, v)}>
                                  {'   '}↳ {variantDetail(p, v)}
                                  {v.name ? ` (${v.name})` : ''}
                                </option>
                              )),
                          ])}
                        </optgroup>
                      );
                    })}
                  </select>
                  {errors.product && <p className="mt-1 text-xs text-red-600">{errors.product}</p>}
                </div>

                <div>
                  <label htmlFor="quantity" className="mb-1.5 block text-sm font-medium text-navy-800">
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
              </div>

              <div>
                <label htmlFor="message" className="mb-1.5 block text-sm font-medium text-navy-800">
                  Requirement / Message <span className="text-red-500">*</span>
                </label>
                <textarea
                  id="message"
                  value={form.message}
                    maxLength={4000}
                  onChange={(e) => update('message', e.target.value)}
                  rows={3}
                  className={inputCls('message')}
                  placeholder="Describe your requirement..."
                />
                {errors.message && <p className="mt-1 text-xs text-red-600">{errors.message}</p>}
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-navy-800">
                  Preferred Contact Method
                </label>
                <div className="flex flex-wrap gap-2">
                  {(['Phone', 'WhatsApp', 'Email'] as ContactMethod[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => update('contactMethod', m)}
                      className={`rounded-lg border px-4 py-2 text-sm font-medium transition-all ${
                        form.contactMethod === m
                          ? 'border-accent-400 bg-accent-50 text-accent-700'
                          : 'border-navy-200 text-navy-600 hover:border-navy-300'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {status === 'error' && (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {submitError || 'Something went wrong. Please try again or contact us directly.'}
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-col gap-3 pt-2 sm:flex-row">
                <button
                  type="submit"
                  disabled={status === 'loading'}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-accent-500 px-6 py-3 text-sm font-semibold text-white shadow-glow transition-all hover:bg-accent-600 active:scale-95 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {status === 'loading' ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Submitting...
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      Submit Enquiry
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleWhatsApp}
                  className="flex items-center justify-center gap-2 rounded-lg border border-green-200 bg-green-50 px-6 py-3 text-sm font-semibold text-green-700 transition-all hover:bg-green-100"
                >
                  <MessageCircle className="h-4 w-4" />
                  Send via WhatsApp
                </button>
              </div>

              <p className="pt-2 text-center text-xs text-navy-400">
                Or call us directly at{' '}
                <a
                  href={`tel:${company.phones[0].replace(/\s/g, '')}`}
                  className="font-semibold text-navy-600"
                >
                  {company.phones[0]}
                </a>
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

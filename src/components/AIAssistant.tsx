import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  AlertTriangle, ArrowUp, BadgeCheck, Clock, Eye, Info, LayoutGrid, MapPin, Phone, RotateCcw, Send, X,
} from 'lucide-react';
import type { Product } from '@/catalogue/types';
import { variantConfig, variantTitle, type FacetSelection } from '@/catalogue/options';
import { normalizeKey } from '@/catalogue/normalize';
import { answer, welcome, type Action, type Block, type ContextItem, type ProductHit, type Reply } from '@/assistant/engine';
import { useCatalogue } from '@/context/CatalogueContext';
import { useEnquiry } from '@/context/EnquiryContext';
import { useProductDetail } from '@/context/ProductDetailContext';
import { useAI } from '@/context/AIContext';
import { company } from '@/config/company';
import { track } from '@/lib/analytics';
import { buildTelUrl, buildWhatsAppUrl } from '@/lib/contact';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import { AssistantAvatar } from './AssistantIcon';
import { ProductPhoto } from './ProductPhoto';
import { AddToEnquiryButton } from './AddToEnquiryButton';

// The Protect AI Assistant chat. Replies come from the catalogue retrieval
// engine (src/assistant/engine.ts), which answers only from the live product
// database. Messages store ids, so product cards always show current data.

type ChatMessage =
  | { id: string; role: 'user'; text: string }
  | { id: string; role: 'assistant'; reply: Reply };

const STORAGE_KEY = 'protect-electricals.assistant.v1';
const MAX_STORED = 40;
const MAX_INPUT = 300;

const uid = () => Math.random().toString(36).slice(2, 10);

function loadMessages(): ChatMessage[] {
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]') as ChatMessage[];
    return Array.isArray(raw) ? raw.filter((m) => m && (m.role === 'user' || m.role === 'assistant')) : [];
  } catch {
    return [];
  }
}

/** The models' option values as website filters, so the detail view opens on that configuration. */
function filtersFor(p: Product, variantIds: string[]): FacetSelection {
  if (variantIds.length !== 1) return {};
  const v = p.variants.find((x) => x.id === variantIds[0]);
  if (!v) return {};
  return Object.fromEntries(variantConfig(p, v).map((c) => [normalizeKey(c.option.name), normalizeKey(c.value.label)]));
}

export function AIAssistant() {
  const { open, setOpen } = useAI();
  const { products, index, loading } = useCatalogue();
  const { openEnquiry } = useEnquiry();
  const { openDetail } = useProductDetail();

  const [messages, setMessages] = useState<ChatMessage[]>(loadMessages);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);

  const data = useMemo(() => ({ products, index }), [products, index]);
  const greeting = useMemo(() => welcome(data), [data]);

  // Persist the conversation for this browser tab.
  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_STORED)));
    } catch {
      // Storage disabled: the chat still works for this visit.
    }
  }, [messages]);

  // Open/close housekeeping: analytics, focus, Escape, mobile scroll lock.
  useEffect(() => {
    if (open) {
      track('ai_assistant_opened');
      const t = setTimeout(() => inputRef.current?.focus(), 60);
      const onKey = (e: globalThis.KeyboardEvent) => {
        if (e.key === 'Escape' && !document.querySelector('[aria-modal="true"]:not([data-assistant])')) setOpen(false);
      };
      window.addEventListener('keydown', onKey);
      const mobile = window.matchMedia('(max-width: 639px)').matches;
      const prevOverflow = document.body.style.overflow;
      if (mobile) document.body.style.overflow = 'hidden';
      wasOpen.current = true;
      return () => {
        clearTimeout(t);
        window.removeEventListener('keydown', onKey);
        if (mobile) document.body.style.overflow = prevOverflow;
      };
    }
    if (wasOpen.current) {
      wasOpen.current = false;
      launcherRef.current?.focus();
    }
  }, [open, setOpen]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, pending, open]);

  // Answer the pending question once the catalogue has loaded.
  const catalogueReady = !(loading && products.length === 0);
  useEffect(() => {
    if (pending === null || !catalogueReady) return;
    const t = setTimeout(() => {
      const context = lastContext(messages);
      const reply = answer(pending, data, { items: context });
      setMessages((m) => [...m, { id: uid(), role: 'assistant', reply }]);
      setPending(null);
    }, 450);
    return () => clearTimeout(t);
  }, [pending, catalogueReady, data, messages]);

  const send = useCallback(
    (text: string) => {
      const trimmed = text.trim().slice(0, MAX_INPUT);
      if (!trimmed || pending !== null) return;
      setMessages((m) => [...m, { id: uid(), role: 'user', text: trimmed }]);
      setInput('');
      setPending(trimmed);
    },
    [pending]
  );

  const reset = () => {
    setMessages([]);
    setPending(null);
    setInput('');
    inputRef.current?.focus();
  };

  const runAction = (a: Action) => {
    if (a.kind === 'enquiry') {
      track('ai_enquiry_generated', { items: a.targets.length });
      openEnquiry(a.targets.length ? a.targets : undefined);
    } else if (a.kind === 'browse') {
      setOpen(false);
      document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const viewProduct = (p: Product, hit: ProductHit) => {
    track('product_viewed', { product: p.name, source: 'ai_assistant' });
    openDetail(p.slug, filtersFor(p, hit.variantIds));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(input);
    }
  };

  // Auto-grow the input up to four lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [input, open]);

  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;
  const busy = pending !== null;

  return (
    <>
      {/* Launcher */}
      {!open && (
        <button
          ref={launcherRef}
          type="button"
          onClick={() => setOpen(true)}
          className="group fixed bottom-6 right-6 z-40 hidden items-center gap-3 rounded-full bg-navy-900 p-1.5 text-white shadow-[0_10px_30px_rgba(11,31,58,0.35)] ring-1 ring-white/10 transition-all duration-200 hover:-translate-y-0.5 hover:bg-navy-800 hover:shadow-[0_14px_36px_rgba(11,31,58,0.42)] active:translate-y-0 lg:flex lg:pr-5"
          aria-label="Open Protect AI Assistant"
          aria-haspopup="dialog"
        >
          <span className="relative">
            <AssistantAvatar size="lg" className="!rounded-full transition-transform duration-300 group-hover:rotate-12" />
            <span className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-full border-2 border-navy-900 bg-green-400" aria-hidden />
          </span>
          <span className="flex flex-col items-start leading-tight">
            <span className="text-sm font-semibold">AI Product Assistant</span>
            <span className="text-[11px] font-medium text-navy-300">Find the right product</span>
          </span>
        </button>
      )}

      {/* Panel */}
      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Protect AI Assistant"
          data-assistant
          className="fixed inset-0 z-[55] flex flex-col overflow-hidden bg-white animate-slide-up sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(680px,calc(100vh-3rem))] sm:w-[420px] sm:rounded-2xl sm:border sm:border-navy-100 sm:shadow-[0_24px_60px_rgba(11,31,58,0.28)]"
        >
          {/* Header */}
          <div className="relative flex items-center justify-between gap-3 bg-gradient-to-br from-navy-900 via-navy-900 to-navy-800 px-4 py-3.5">
            <div
              className="pointer-events-none absolute inset-0 opacity-[0.06]"
              style={{
                backgroundImage:
                  'linear-gradient(rgba(255,255,255,.9) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.9) 1px, transparent 1px)',
                backgroundSize: '18px 18px',
              }}
              aria-hidden
            />
            <div className="relative flex min-w-0 items-center gap-3">
              <span className="relative">
                <AssistantAvatar />
                <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-navy-900 bg-green-400" aria-hidden />
              </span>
              <div className="min-w-0">
                <h2 className="truncate font-display text-[15px] font-bold text-white">Protect AI Assistant</h2>
                <p className="truncate text-[11px] text-navy-300">Answers from our live product catalogue</p>
              </div>
            </div>
            <div className="relative flex items-center gap-1">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={reset}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-navy-200 transition-colors hover:bg-white/10 hover:text-white"
                  aria-label="Start a new conversation"
                  title="New conversation"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full text-navy-200 transition-colors hover:bg-white/10 hover:text-white"
                aria-label="Close assistant"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Conversation */}
          <div
            ref={scrollRef}
            className="flex-1 space-y-4 overflow-y-auto overscroll-contain bg-navy-50/50 px-3.5 py-4 scrollbar-thin"
            aria-live="polite"
            aria-busy={busy}
          >
            <AssistantMessage
              reply={greeting}
              showFollowUps={messages.length === 0}
              onFollowUp={send}
              onAction={runAction}
              onView={viewProduct}
              disabled={busy}
            />

            {messages.map((m) =>
              m.role === 'user' ? (
                <div key={m.id} className="flex justify-end">
                  <p className="max-w-[85%] whitespace-pre-line break-words rounded-2xl rounded-br-md bg-accent-500 px-3.5 py-2.5 text-sm leading-relaxed text-white shadow-sm">
                    {m.text}
                  </p>
                </div>
              ) : (
                <AssistantMessage
                  key={m.id}
                  reply={m.reply}
                  showFollowUps={m.id === lastAssistantId && !busy}
                  onFollowUp={send}
                  onAction={runAction}
                  onView={viewProduct}
                  disabled={busy}
                />
              )
            )}

            {busy && (
              <div className="flex items-end gap-2">
                <AssistantAvatar size="sm" />
                <div className="rounded-2xl rounded-bl-md border border-navy-100 bg-white px-4 py-3 shadow-sm">
                  <span className="sr-only">{catalogueReady ? 'Searching the catalogue…' : 'Loading the catalogue…'}</span>
                  <span className="flex items-center gap-2 text-xs text-navy-400" aria-hidden>
                    <span className="flex gap-1">
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent-400 [animation-delay:0ms]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent-400 [animation-delay:150ms]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent-400 [animation-delay:300ms]" />
                    </span>
                    {catalogueReady ? 'Searching the catalogue' : 'Loading the catalogue'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Composer */}
          <div className="border-t border-navy-100 bg-white px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
              className="flex items-end gap-2 rounded-xl border border-navy-200 bg-white p-1.5 pl-3 transition-colors focus-within:border-accent-400 focus-within:ring-2 focus-within:ring-accent-100"
            >
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value.slice(0, MAX_INPUT))}
                onKeyDown={onKeyDown}
                rows={1}
                maxLength={MAX_INPUT}
                placeholder="Describe what you need, e.g. M18 sensor for metal"
                aria-label="Message the AI assistant"
                className="max-h-28 min-h-[36px] flex-1 resize-none bg-transparent py-2 text-sm leading-5 text-navy-900 placeholder:text-navy-400 focus:outline-none focus-visible:outline-none"
              />
              <button
                type="submit"
                disabled={!input.trim() || busy}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-500 text-white transition-all hover:bg-accent-600 active:scale-95 disabled:cursor-not-allowed disabled:bg-navy-200"
                aria-label="Send message"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </form>
            <div className="mt-2 flex items-center justify-between gap-2 px-0.5">
              <p className="text-[11px] leading-snug text-navy-500">
                Uses only our catalogue. Prices &amp; stock confirmed on enquiry.
              </p>
              <div className="flex shrink-0 items-center gap-0.5">
                <a
                  href={buildWhatsAppUrl(`Hello ${company.name}, I would like to enquire about your products.`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => track('whatsapp_clicked', { source: 'ai_assistant' })}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-green-600 transition-colors hover:bg-green-50"
                  aria-label="Chat on WhatsApp"
                  title="WhatsApp"
                >
                  <WhatsAppIcon className="h-4 w-4 text-[#1DAA61]" />
                </a>
                <a
                  href={buildTelUrl(company.phones[0])}
                  onClick={() => track('phone_clicked', { source: 'ai_assistant' })}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-navy-500 transition-colors hover:bg-navy-50 hover:text-accent-600"
                  aria-label={`Call ${company.phones[0]}`}
                  title="Call"
                >
                  <Phone className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  onClick={() => openEnquiry()}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-accent-600 transition-colors hover:bg-accent-50"
                  aria-label="Open enquiry form"
                  title="Enquiry form"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** Products the latest answer was about, so "price?" or "M18?" can refer back. */
function lastContext(messages: ChatMessage[]): ContextItem[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'assistant' && m.reply.context?.length) return m.reply.context;
  }
  return [];
}

// ── Message rendering ───────────────────────────────────────────────────────

interface MessageProps {
  reply: Reply;
  showFollowUps: boolean;
  disabled: boolean;
  onFollowUp: (text: string) => void;
  onAction: (a: Action) => void;
  onView: (p: Product, hit: ProductHit) => void;
}

function AssistantMessage({ reply, showFollowUps, disabled, onFollowUp, onAction, onView }: MessageProps) {
  const actions = reply.actions.filter((a) => a.kind !== 'call' && a.kind !== 'whatsapp');
  const contactActions = reply.actions.filter((a) => a.kind === 'call' || a.kind === 'whatsapp');

  return (
    <div className="flex items-start gap-2">
      <AssistantAvatar size="sm" className="mt-0.5" />
      <div className="min-w-0 max-w-[calc(100%-2.25rem)] flex-1 space-y-2.5">
        <div className="space-y-2.5 rounded-2xl rounded-tl-md border border-navy-100 bg-white px-3.5 py-3 text-sm leading-relaxed text-navy-800 shadow-sm">
          {reply.blocks.map((b, i) => (
            <BlockView key={i} block={b} onFollowUp={onFollowUp} onView={onView} onAction={onAction} disabled={disabled} />
          ))}

          {(actions.length > 0 || contactActions.length > 0) && (
            <div className="flex flex-wrap gap-2 pt-0.5">
              {actions.map((a, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => onAction(a)}
                  className={
                    a.kind === 'enquiry'
                      ? 'inline-flex items-center gap-1.5 rounded-lg bg-accent-500 px-3 py-2 text-xs font-semibold text-white transition-all hover:bg-accent-600 active:scale-95'
                      : 'inline-flex items-center gap-1.5 rounded-lg border border-navy-200 px-3 py-2 text-xs font-semibold text-navy-700 transition-colors hover:border-accent-300 hover:text-accent-600'
                  }
                >
                  {a.kind === 'enquiry' ? <Send className="h-3.5 w-3.5" /> : <LayoutGrid className="h-3.5 w-3.5" />}
                  {a.label}
                </button>
              ))}
              {contactActions.map((a, i) =>
                a.kind === 'whatsapp' ? (
                  <a
                    key={`c${i}`}
                    href={buildWhatsAppUrl(a.message)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => track('whatsapp_clicked', { source: 'ai_assistant' })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs font-semibold text-green-700 transition-colors hover:bg-green-100"
                  >
                    <WhatsAppIcon className="h-3.5 w-3.5 text-[#1DAA61]" />
                    {a.label}
                  </a>
                ) : (
                  <a
                    key={`c${i}`}
                    href={buildTelUrl(company.phones[0])}
                    onClick={() => track('phone_clicked', { source: 'ai_assistant' })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-navy-200 px-3 py-2 text-xs font-semibold text-navy-700 transition-colors hover:border-accent-300 hover:text-accent-600"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    {a.label}
                  </a>
                )
              )}
            </div>
          )}
        </div>

        {showFollowUps && reply.followUps.length > 0 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Suggested questions">
            {reply.followUps.map((f) => (
              <button
                key={f}
                type="button"
                disabled={disabled}
                onClick={() => onFollowUp(f)}
                className="rounded-full border border-accent-200 bg-white px-3 py-1.5 text-xs font-medium text-accent-700 shadow-sm transition-colors hover:border-accent-400 hover:bg-accent-50 disabled:opacity-50"
              >
                {f}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface BlockProps {
  block: Block;
  disabled: boolean;
  onFollowUp: (text: string) => void;
  onAction: (a: Action) => void;
  onView: (p: Product, hit: ProductHit) => void;
}

function BlockView({ block, disabled, onFollowUp, onAction, onView }: BlockProps) {
  const { products, index } = useCatalogue();

  switch (block.type) {
    case 'text':
      return <p className="whitespace-pre-line">{block.text}</p>;

    case 'notice':
      return (
        <div
          className={`flex gap-2 rounded-lg px-3 py-2 text-xs leading-relaxed ${
            block.tone === 'warn' ? 'border border-amber-200 bg-amber-50 text-amber-900' : 'border border-accent-100 bg-accent-50/70 text-navy-700'
          }`}
        >
          {block.tone === 'warn' ? (
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden />
          ) : (
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-600" aria-hidden />
          )}
          <span>{block.text}</span>
        </div>
      );

    case 'products': {
      const items = block.items
        .map((hit) => ({ hit, product: products.find((p) => p.id === hit.productId) }))
        .filter((x): x is { hit: ProductHit; product: Product } => Boolean(x.product));
      if (items.length === 0) return null;
      return (
        <div className="space-y-2">
          {items.map(({ hit, product }) => (
            <ProductResult key={product.id} product={product} hit={hit} onView={onView} />
          ))}
          {block.more > 0 && (
            <button
              type="button"
              onClick={() => onAction({ kind: 'browse', label: '' })}
              className="w-full rounded-lg border border-dashed border-navy-200 py-2 text-xs font-medium text-navy-500 transition-colors hover:border-accent-300 hover:text-accent-600"
            >
              +{block.more} more in the catalogue
            </button>
          )}
        </div>
      );
    }

    case 'categories': {
      const cats = block.items
        .map((c) => ({ ...c, category: index.categoryById.get(c.categoryId) }))
        .filter((c) => c.category);
      if (cats.length === 0) return null;
      return (
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-navy-400">{block.title}</p>
          <div className="flex flex-wrap gap-1.5">
            {cats.map(({ category, count }) => (
              <button
                key={category!.id}
                type="button"
                disabled={disabled}
                onClick={() => onFollowUp(`Show all ${category!.name}`)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-navy-200 bg-navy-50/60 px-2.5 py-1.5 text-xs font-medium text-navy-700 transition-colors hover:border-accent-300 hover:bg-accent-50 hover:text-accent-700 disabled:opacity-50"
              >
                {category!.name}
                <span className="rounded bg-white px-1 text-[11px] font-semibold text-navy-400">{count}</span>
              </button>
            ))}
          </div>
        </div>
      );
    }

    case 'brands': {
      const brands = block.items.map((b) => ({ ...b, brand: index.brandById.get(b.brandId) })).filter((b) => b.brand);
      return (
        <div className="flex flex-wrap gap-1.5">
          {brands.map(({ brand, count }) => (
            <button
              key={brand!.id}
              type="button"
              disabled={disabled}
              onClick={() => onFollowUp(brand!.name)}
              className="inline-flex items-center gap-1 rounded-lg border border-navy-200 bg-white px-2.5 py-1.5 text-xs font-medium text-navy-700 transition-colors hover:border-accent-300 hover:text-accent-700 disabled:opacity-50"
            >
              {brand!.isAuthorizedDealer && <BadgeCheck className="h-3.5 w-3.5 text-accent-500" aria-label="Authorized dealer" />}
              {brand!.name}
              <span className="text-[11px] text-navy-400">({count})</span>
            </button>
          ))}
        </div>
      );
    }

    case 'specs':
      return (
        <div className="overflow-hidden rounded-lg border border-navy-100">
          <table className="w-full text-xs">
            <caption className="sr-only">{block.title}</caption>
            <tbody>
              {block.rows.map((r, i) => (
                <tr key={i} className={i % 2 ? 'bg-navy-50/50' : 'bg-white'}>
                  <th scope="row" className="w-2/5 px-2.5 py-1.5 text-left align-top font-medium text-navy-500">
                    {r.label}
                  </th>
                  <td className="px-2.5 py-1.5 font-medium text-navy-900">{r.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case 'prices':
      return (
        <div className="overflow-hidden rounded-lg border border-navy-100">
          <table className="w-full text-xs">
            <thead className="bg-navy-50 text-[11px] uppercase tracking-wider text-navy-500">
              <tr>
                <th scope="col" className="px-2.5 py-1.5 text-left font-semibold">Model</th>
                <th scope="col" className="px-2.5 py-1.5 text-right font-semibold">Printed M.R.P.</th>
              </tr>
            </thead>
            <tbody>
              {block.rows.map((r, i) => (
                <tr key={i} className="border-t border-navy-100">
                  <td className="px-2.5 py-1.5 text-navy-700">{r.label}</td>
                  <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-semibold text-navy-900">{r.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case 'contact':
      return (
        <ul className="space-y-1.5 rounded-lg border border-navy-100 bg-navy-50/50 p-3 text-xs text-navy-700">
          <li className="flex items-start gap-2">
            <Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-600" aria-hidden />
            <span>
              {company.phones.map((p, i) => (
                <span key={p}>
                  {i > 0 && ' · '}
                  <a href={buildTelUrl(p)} className="font-medium hover:text-accent-600">
                    {p}
                  </a>
                </span>
              ))}
            </span>
          </li>
          <li className="flex items-start gap-2">
            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-600" aria-hidden />
            <span>
              {company.days}, {company.hours}
            </span>
          </li>
          <li className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-600" aria-hidden />
            <a href={company.mapsDirectionsUrl} target="_blank" rel="noopener noreferrer" className="hover:text-accent-600">
              {company.address.full}
            </a>
          </li>
        </ul>
      );
  }
}

function ProductResult({ product, hit, onView }: { product: Product; hit: ProductHit; onView: (p: Product, hit: ProductHit) => void }) {
  const { index } = useCatalogue();
  const brand = product.brandId ? index.brandById.get(product.brandId) : undefined;
  const category = index.categoryById.get(product.categoryId);
  const models = hit.variantIds
    .map((id) => product.variants.find((v) => v.id === id && v.isActive))
    .filter((v): v is NonNullable<typeof v> => Boolean(v));
  const totalModels = product.variants.filter((v) => v.isActive).length;
  const target =
    models.length === 1
      ? ({ kind: 'model', productId: product.id, variantId: models[0].id } as const)
      : ({ kind: 'product', productId: product.id } as const);
  const label = models.length === 1 ? `${product.name} ${variantTitle(product, models[0])}` : product.name;

  return (
    <article className="flex gap-3 rounded-xl border border-navy-100 bg-white p-2.5 transition-colors hover:border-accent-200">
      <button
        type="button"
        onClick={() => onView(product, hit)}
        className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-navy-100 bg-white"
        aria-label={`View details for ${product.name}`}
      >
        <ProductPhoto product={product} image={models[0]?.images[0]} className="!p-1" maxUpscale={2} />
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-accent-600">
          {[brand?.name, category?.name].filter(Boolean).join(' · ')}
        </p>
        <h3 className="line-clamp-2 font-display text-[13px] font-bold leading-snug text-navy-900">{product.name}</h3>
        {hit.reason && <p className="mt-0.5 line-clamp-1 text-[11px] text-navy-500">{hit.reason}</p>}

        {models.length > 1 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {models.slice(0, 4).map((v) => (
              <span key={v.id} className="rounded bg-navy-50 px-1.5 py-0.5 text-[11px] font-medium text-navy-600">
                {variantTitle(product, v)}
              </span>
            ))}
            {models.length > 4 && <span className="text-[11px] font-medium text-navy-400">+{models.length - 4} more</span>}
          </div>
        )}
        {models.length === 0 && totalModels > 1 && (
          <p className="mt-0.5 text-[11px] text-navy-400">{totalModels} models / options listed</p>
        )}

        <div className="mt-2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onView(product, hit)}
            className="inline-flex items-center gap-1 rounded-md border border-navy-200 px-2 py-1 text-[11px] font-semibold text-navy-700 transition-colors hover:border-accent-300 hover:text-accent-600"
          >
            <Eye className="h-3 w-3" />
            Details
          </button>
          <AddToEnquiryButton target={target} name={label} compact className="!px-2 !py-1 !text-[11px]" />
        </div>
      </div>
    </article>
  );
}


import { useEffect, useRef, useState } from 'react';
import { Bot, X, Send, Sparkles, MessageCircle, Phone, Search } from 'lucide-react';
import type { Product } from '@/catalogue/types';
import { matchesQuery, type CatalogueIndex } from '@/catalogue/selectors';
import { normalizeKey } from '@/catalogue/normalize';
import { useCatalogue } from '@/context/CatalogueContext';
import { company } from '@/config/company';
import { useEnquiry } from '@/context/EnquiryContext';
import { useAI } from '@/context/AIContext';
import { track } from '@/lib/analytics';
import { buildWhatsAppUrl } from '@/lib/contact';

interface Message {
  role: 'assistant' | 'user';
  text: string;
  productSuggestions?: string[];
}

const suggestions = [
  'Find a product',
  'I need a sensor',
  'Limit switches',
  'Counters',
  'Send an enquiry',
  'Contact Protect Electricals',
];

interface AssistantData {
  products: Product[];
  index: CatalogueIndex;
}

interface Topic {
  pattern: RegExp;
  /** Category slug (stable even if the display name is edited). */
  category: string;
  intro: string;
  /** Optional [keyword, product-name substring] pairs to narrow results. */
  narrow?: [RegExp, string][];
}

const TOPICS: Topic[] = [
  {
    pattern: /sensor|detect|proximity|photo|inductive|capacitive/,
    category: 'sensors',
    intro: 'We stock inductive, capacitive and photoelectric sensors.',
    narrow: [[/inductive/, 'inductive'], [/capacitive/, 'capacitive'], [/photo/, 'photoelectric']],
  },
  {
    pattern: /switch|limit|rotary|\bjls\b|\bjw\b|\bbc ?9|foot|pull cord|beltsway|epha/,
    category: 'switches',
    intro: 'We stock Jai Balaji, Kaycee, Essen and Salzer switches — limit, micro, rotary, foot, pull cord and beltsway.',
    narrow: [
      [/limit|\bjls\b|\bjw\b|\bbc ?9|epha/, 'limit'],
      [/micro|snap/, 'micro'],
      [/micro|snap/, 'snap'],
      [/rotary/, 'rotary'],
      [/foot/, 'foot'],
      [/pull cord/, 'pull cord'],
      [/beltsway/, 'beltsway'],
    ],
  },
  {
    pattern: /counter|stroke|revolution|measur/,
    category: 'counters-and-measuring',
    intro: 'We stock Kaycee stroke and revolution counters and measuring machines.',
    narrow: [[/stroke/, 'stroke'], [/revolution/, 'revolution'], [/measur/, 'measuring']],
  },
  { pattern: /smps|power supply/, category: 'power-supplies', intro: 'We stock SMPS from Mean Well and Lubi.' },
  { pattern: /\bssr\b|relay/, category: 'relays', intro: 'We stock DA solid state relays.' },
  {
    pattern: /potentiometer|\bpot\b|wire wound|conductive plastic/,
    category: 'potentiometers',
    intro: 'We stock Pankaj wire wound and conductive plastic potentiometers.',
  },
  { pattern: /plug|socket|connector/, category: 'plugs-and-sockets', intro: 'We stock Jai Balaji industrial plugs, sockets and connectors.' },
  {
    pattern: /junction|distribution|\bbox/,
    category: 'distribution-and-junction-boxes',
    intro: 'We stock Jai Balaji distribution boxes (with interlock and IP67) and IP67 junction boxes.',
  },
  { pattern: /tower|light|indicator/, category: 'signalling', intro: 'We stock tower lights, including our own manufactured range.' },
  {
    pattern: /\blugs?\b|cable tie|tie mount|sleev|\bties?\b/,
    category: 'cable-management',
    intro: 'We stock cable lugs, cable ties, tie mounts and sleeving.',
    narrow: [[/\blugs?\b/, 'lug'], [/cable tie|\bties?\b/, 'ties'], [/mount/, 'mount'], [/sleev/, 'sleeving']],
  },
  { pattern: /\bfan|brush|telescopic/, category: 'panel-accessories', intro: 'We stock panel fans and telescopic brushes.' },
];

function inCategory({ products, index }: AssistantData, categorySlug: string) {
  return products.filter((p) => index.categoryById.get(p.categoryId)?.slug === categorySlug);
}

const names = (list: Product[]) => list.slice(0, 6).map((p) => p.name);

/** Exact model-number or brand mention, e.g. "do you have EM45?" or "dolphin products". */
function directMatch({ products, index }: AssistantData, text: string): Message | null {
  const tokens = text.toLowerCase().split(/[^a-z0-9-]+/).filter((t) => t.length >= 3);
  const compact = normalizeKey(text);

  const byModel = products.filter((p) =>
    p.variants.some((v) => {
      const k = normalizeKey(v.modelNumber);
      return k.length >= 3 && compact.includes(k);
    })
  );
  if (byModel.length > 0) {
    return {
      role: 'assistant',
      text: `Yes — we list that model under ${byModel.map((p) => p.name).join(', ')}. Would you like to enquire?`,
      productSuggestions: names(byModel),
    };
  }

  const brand = [...index.brandById.values()].find((b) => {
    const k = normalizeKey(b.name);
    return k.length >= 3 && tokens.some((t) => normalizeKey(t) === k || compact.includes(k));
  });
  if (brand) {
    const list = products.filter((p) => p.brandId === brand.id);
    if (list.length > 0) {
      return {
        role: 'assistant',
        text: `${brand.isAuthorizedDealer ? `We are an authorized dealer for ${brand.name}. ` : ''}Here are the ${brand.name} products in our catalogue:`,
        productSuggestions: names(list),
      };
    }
  }
  return null;
}

function generateResponse(userText: string, data: AssistantData): Message {
  const q = userText.toLowerCase();
  const { products } = data;

  // Contact intent first — "Contact Protect Electricals" also names a brand.
  if (/contact|call|phone|whatsapp|reach/.test(q)) {
    return {
      role: 'assistant',
      text: `Sure. You can call us at ${company.phones[0]}, WhatsApp us, or submit an enquiry through the form. Our business hours are ${company.hours}, ${company.days}.`,
    };
  }

  const direct = directMatch(data, userText);
  if (direct) return direct;

  // Topic keywords → category. Replies are built from the live catalogue, so
  // they stay correct as products are added or renamed in the admin.
  for (const topic of TOPICS) {
    if (!topic.pattern.test(q)) continue;
    let matches = inCategory(data, topic.category);
    // Narrow within the category when the question names a specific type.
    const narrowed = topic.narrow
      ?.filter(([re]) => re.test(q))
      .flatMap(([, term]) => matches.filter((p) => p.name.toLowerCase().includes(term)));
    if (narrowed && narrowed.length > 0) matches = [...new Set(narrowed)];
    if (matches.length === 0) continue;
    return {
      role: 'assistant',
      text: `${topic.intro} Tap a product to send an enquiry.`,
      productSuggestions: names(matches),
    };
  }

  if (/enquir|enquiry|quote|buy|purchase/.test(q)) {
    return {
      role: 'assistant',
      text: 'I can help you start an enquiry. Click the "Send Enquiry" button or tell me which product you need and I\'ll open the enquiry form for you.',
    };
  }

  if (/find|search|product|what.*do.*you|list/.test(q)) {
    const cats = [...new Set(products.map((p) => data.index.categoryById.get(p.categoryId)?.name).filter(Boolean))];
    return {
      role: 'assistant',
      text: `We carry ${products.length} products across categories like ${cats.slice(0, 6).join(', ')}${cats.length > 6 ? ', and more' : ''}. What type of product are you looking for? You can also ask me about a model number or brand.`,
    };
  }

  // Last resort: free-text search over names, specs, applications and models.
  const searched = products.filter((p) => matchesQuery(p, data.index, userText));
  if (searched.length > 0 && searched.length < products.length) {
    return {
      role: 'assistant',
      text: `These products match "${userText}":`,
      productSuggestions: names(searched),
    };
  }

  return {
    role: 'assistant',
    text: `I can help you find products, start an enquiry, or find contact information. You can ask about switches, sensors, counters, SMPS, SSRs, tower lights, lugs, cable ties, sleeving and more — or name a brand like Jai Balaji, Kaycee or Salzer.`,
  };
}

export function AIAssistant() {
  const { open, setOpen } = useAI();
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      text: `Hello! I'm the Protect AI Assistant. I can help you find products, start an enquiry, or get contact information. How can I help you today?`,
    },
  ]);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { openEnquiry } = useEnquiry();
  const { products, index } = useCatalogue();

  useEffect(() => {
    if (open) {
      track('ai_assistant_opened');
    }
  }, [open]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, typing]);

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    setMessages((m) => [...m, { role: 'user', text: trimmed }]);
    setInput('');
    setTyping(true);

    // Integration point: replace this local logic with a call to your AI API.
    // The backend should receive the conversation and return a response.
    setTimeout(() => {
      const response = generateResponse(trimmed, { products, index });
      setTyping(false);
      setMessages((m) => [...m, response]);
      if (/enquir/.test(trimmed.toLowerCase())) {
        track('ai_enquiry_generated', { query: trimmed });
      }
    }, 700);
  };

  const handleSuggestionClick = (s: string) => send(s);

  const handleProductSuggestion = (name: string) => {
    track('ai_enquiry_generated', { product: name });
    const match = products.find((p) => p.name === name);
    openEnquiry(match ? { kind: 'product', productId: match.id } : undefined);
    setOpen(false);
  };

  return (
    <>
      {/* Floating button */}
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="group fixed bottom-6 right-6 z-40 flex items-center gap-2.5 rounded-full bg-navy-900 px-4 py-3.5 text-white shadow-card-hover transition-all hover:scale-105 hover:bg-navy-800 animate-pulse-soft"
          aria-label="Open Protect AI Assistant"
        >
          <span className="relative flex h-7 w-7 items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-accent-500/30 animate-ping" />
            <Bot className="h-6 w-6 text-accent-400" />
          </span>
          <span className="hidden text-sm font-semibold sm:block">AI Assistant</span>
        </button>
      )}

      {/* Chat panel */}
      {open && (
        <div className="fixed bottom-6 right-6 z-50 flex h-[520px] w-[calc(100vw-3rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-navy-100 bg-white shadow-2xl animate-slide-up">
          {/* Header */}
          <div className="flex items-center justify-between bg-navy-900 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-500/20 text-accent-400">
                <Bot className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-white">Protect AI Assistant</h3>
                <p className="flex items-center gap-1 text-[11px] text-navy-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-green-400" />
                  Online
                </p>
              </div>
            </div>
            <button
              onClick={() => setOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-navy-200 transition-colors hover:bg-white/10 hover:text-white"
              aria-label="Close assistant"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-navy-50/40 p-4 scrollbar-thin">
            {messages.map((msg, i) => (
              <div
                key={i}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'rounded-br-sm bg-accent-500 text-white'
                      : 'rounded-bl-sm bg-white text-navy-800 shadow-card'
                  }`}
                >
                  {msg.role === 'assistant' && (
                    <Sparkles className="mb-1 h-3.5 w-3.5 text-accent-500" />
                  )}
                  <p>{msg.text}</p>

                  {/* Product suggestions */}
                  {msg.productSuggestions && msg.productSuggestions.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {msg.productSuggestions.map((p) => (
                        <button
                          key={p}
                          onClick={() => handleProductSuggestion(p)}
                          className="rounded-full bg-accent-50 px-2.5 py-1 text-xs font-medium text-accent-700 transition-colors hover:bg-accent-100"
                        >
                          Enquire: {p}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {typing && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-sm bg-white px-4 py-3 shadow-card">
                  <div className="flex gap-1">
                    <span className="h-2 w-2 rounded-full bg-navy-300 animate-bounce [animation-delay:0ms]" />
                    <span className="h-2 w-2 rounded-full bg-navy-300 animate-bounce [animation-delay:150ms]" />
                    <span className="h-2 w-2 rounded-full bg-navy-300 animate-bounce [animation-delay:300ms]" />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Quick actions */}
          {messages.length <= 1 && (
            <div className="flex flex-wrap gap-1.5 border-t border-navy-100 bg-white px-3 py-2.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => handleSuggestionClick(s)}
                  className="rounded-full border border-navy-200 px-2.5 py-1 text-xs font-medium text-navy-600 transition-colors hover:border-accent-300 hover:text-accent-600"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {/* Input */}
          <div className="flex items-center gap-2 border-t border-navy-100 bg-white p-3">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') send(input);
              }}
              placeholder="Ask about products..."
              aria-label="Type your message"
              className="flex-1 rounded-lg border border-navy-200 bg-white px-3 py-2 text-sm text-navy-900 placeholder:text-navy-400 focus:border-accent-400 focus:ring-2 focus:ring-accent-100 focus:outline-none"
            />
            <button
              onClick={() => send(input)}
              disabled={!input.trim()}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-500 text-white transition-all hover:bg-accent-600 disabled:opacity-40"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>

          {/* Footer actions */}
          <div className="flex items-center justify-center gap-4 border-t border-navy-100 bg-white px-3 py-2 text-xs">
            <a
              href={buildWhatsAppUrl(`Hello ${company.name}, I'd like to enquire.`)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => track('whatsapp_clicked', { source: 'ai_assistant' })}
              className="flex items-center gap-1 font-medium text-green-600 hover:text-green-700"
            >
              <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
            </a>
            <a
              href={`tel:${company.phones[0].replace(/\s/g, '')}`}
              onClick={() => track('phone_clicked', { source: 'ai_assistant' })}
              className="flex items-center gap-1 font-medium text-navy-600 hover:text-accent-600"
            >
              <Phone className="h-3.5 w-3.5" /> Call
            </a>
            <button
              onClick={() => {
                openEnquiry();
                setOpen(false);
              }}
              className="flex items-center gap-1 font-medium text-accent-600 hover:text-accent-700"
            >
              <Search className="h-3.5 w-3.5" /> Enquiry
            </button>
          </div>
        </div>
      )}
    </>
  );
}

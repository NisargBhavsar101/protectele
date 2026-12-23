import { useMemo } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { useReveal } from '@/hooks/useReveal';
import { useAI } from '@/context/AIContext';
import { useCatalogue } from '@/context/CatalogueContext';
import { answer } from '@/assistant/engine';
import { AssistantAvatar, AssistantIcon } from './AssistantIcon';

const SAMPLE_QUESTION = 'I need a sensor to detect metal parts';

const POINTS = [
  'Understands your application, size and rating',
  'Recommends only products listed in our catalogue',
  'Never guesses prices, stock or model numbers',
];

export function AIAssistantCTA() {
  const { setOpen } = useAI();
  const { ref, visible } = useReveal();
  const { products, index } = useCatalogue();

  // The preview shows the assistant's real answer from the live catalogue.
  const sampleAnswer = useMemo(() => {
    if (products.length === 0) return null;
    const reply = answer(SAMPLE_QUESTION, { products, index });
    const block = reply.blocks.find((b) => b.type === 'products');
    const names =
      block?.type === 'products'
        ? block.items.map((h) => products.find((p) => p.id === h.productId)?.name).filter(Boolean)
        : [];
    return names.length ? names.slice(0, 2).join(' and ') : null;
  }, [products, index]);

  return (
    <section ref={ref} className="bg-white py-14 sm:py-20 lg:py-24">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div
          className={`reveal ${visible ? 'is-visible' : ''} grid items-center gap-10 overflow-hidden rounded-3xl border border-navy-100 bg-gradient-to-br from-navy-50/60 to-accent-50/40 p-6 sm:p-12 lg:grid-cols-2`}
        >
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-accent-500/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-accent-700">
              <AssistantIcon className="h-3.5 w-3.5" />
              AI Product Assistant
            </span>
            <h2 className="mt-5 text-3xl font-bold text-navy-900 sm:text-4xl">Tell us what you need. We’ll find it.</h2>
            <p className="mt-4 leading-relaxed text-navy-600">
              Describe your requirement in your own words — the Protect AI Assistant searches our product catalogue and
              recommends the matching categories and models, then helps you send an enquiry.
            </p>
            <ul className="mt-5 space-y-2">
              {POINTS.map((p) => (
                <li key={p} className="flex items-start gap-2 text-sm text-navy-700">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent-500" aria-hidden />
                  {p}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="group mt-7 inline-flex w-full items-center justify-center gap-2.5 rounded-lg bg-navy-900 sm:w-auto px-6 py-3.5 text-sm font-semibold text-white transition-all hover:bg-navy-800 active:scale-95"
            >
              <AssistantIcon className="h-4 w-4 text-accent-400" />
              Ask the AI Assistant
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>

          {/* Preview */}
          <div className="relative hidden lg:block" aria-hidden>
            <div className="rounded-2xl border border-navy-100 bg-white p-5 shadow-card-hover">
              <div className="flex items-center gap-3 border-b border-navy-100 pb-3">
                <AssistantAvatar />
                <div>
                  <p className="font-display text-sm font-bold text-navy-900">Protect AI Assistant</p>
                  <p className="flex items-center gap-1 text-[11px] text-navy-500">
                    <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                    Answers from our live catalogue
                  </p>
                </div>
              </div>
              <div className="mt-4 space-y-3">
                <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-accent-500 px-3.5 py-2 text-xs text-white">
                  {SAMPLE_QUESTION}
                </div>
                <div className="flex items-start gap-2">
                  <AssistantAvatar size="sm" />
                  <div className="max-w-[85%] rounded-2xl rounded-tl-md border border-navy-100 bg-navy-50/60 px-3.5 py-2 text-xs leading-relaxed text-navy-700">
                    {sampleAnswer
                      ? `From our catalogue: ${sampleAnswer}. Would you like to see the models or send an enquiry?`
                      : 'I’ll search our catalogue and show you the matching products and models.'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

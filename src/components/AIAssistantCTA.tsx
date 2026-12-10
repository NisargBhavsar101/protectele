import { Bot, ArrowRight } from 'lucide-react';
import { useReveal } from '@/hooks/useReveal';
import { useAI } from '@/context/AIContext';

export function AIAssistantCTA() {
  const { setOpen } = useAI();
  const { ref, visible } = useReveal();

  return (
    <section ref={ref} className="bg-white py-20 lg:py-24">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div className={`reveal ${visible ? 'is-visible' : ''} grid items-center gap-8 overflow-hidden rounded-3xl border border-navy-100 bg-gradient-to-br from-navy-50/60 to-accent-50/40 p-8 sm:p-12 lg:grid-cols-2`}>
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-accent-500/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-accent-700">
              <Bot className="h-3.5 w-3.5" />
              AI Powered
            </span>
            <h2 className="mt-5 text-3xl font-bold text-navy-900 sm:text-4xl">
              Meet the Protect AI Assistant
            </h2>
            <p className="mt-4 text-navy-600 leading-relaxed">
              Our AI assistant helps you find the right electrical and automation products,
              understand which product category you need, start an enquiry, or get in touch —
              all in seconds.
            </p>
            <button
              onClick={() => setOpen(true)}
              className="group mt-7 inline-flex items-center gap-2 rounded-lg bg-navy-900 px-6 py-3.5 text-sm font-semibold text-white transition-all hover:bg-navy-800 active:scale-95"
            >
              <Bot className="h-4 w-4 text-accent-400" />
              Open AI Assistant
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>

          {/* Visual preview */}
          <div className="relative hidden lg:block">
            <div className="rounded-2xl border border-navy-100 bg-white p-5 shadow-card-hover">
              <div className="flex items-center gap-3 border-b border-navy-100 pb-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-900 text-accent-400">
                  <Bot className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-display text-sm font-bold text-navy-900">Protect AI Assistant</p>
                  <p className="text-[11px] text-green-600">● Online</p>
                </div>
              </div>
              <div className="mt-3 space-y-2">
                <div className="rounded-xl rounded-bl-sm bg-navy-50 px-3 py-2 text-xs text-navy-700">
                  I need a sensor for detecting objects.
                </div>
                <div className="ml-auto w-fit rounded-xl rounded-br-sm bg-accent-500 px-3 py-2 text-xs text-white">
                  We offer Inductive Proximity Sensors and Photoelectric Sensors. Would you like to enquire?
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

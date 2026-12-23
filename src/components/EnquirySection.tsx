import { Send, Sparkles } from 'lucide-react';
import { useEnquiry } from '@/context/EnquiryContext';
import { useReveal } from '@/hooks/useReveal';
import { company } from '@/config/company';

export function EnquirySection() {
  const { openEnquiry } = useEnquiry();
  const { ref, visible } = useReveal();

  return (
    <section id="enquiry" ref={ref} className="bg-white py-14 sm:py-20 lg:py-24">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div
          className={`reveal ${visible ? 'is-visible' : ''} relative overflow-hidden rounded-2xl bg-navy-900 px-5 py-10 text-center shadow-card sm:rounded-3xl sm:px-12 sm:py-14 lg:px-16`}
        >
          {/* Decorative */}
          <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-accent-500/15 blur-3xl" aria-hidden />
          <div className="absolute -bottom-20 -left-10 h-64 w-64 rounded-full bg-accent-700/20 blur-3xl" aria-hidden />

          <div className="relative">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-accent-300">
              <Sparkles className="h-3.5 w-3.5" />
              Get a Quote
            </span>
            <h2 className="mx-auto mt-6 max-w-2xl text-3xl font-bold text-white text-balance sm:text-4xl">
              Looking for electrical or automation products?
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-navy-200">
              Send us your requirement and our team will help you find the right products for your
              business. {company.name} — your trusted partner since 1992.
            </p>

            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <button
                onClick={() => openEnquiry()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent-500 px-7 py-3.5 text-sm font-semibold text-white shadow-glow transition-all hover:bg-accent-600 hover:shadow-card-hover active:scale-95"
              >
                <Send className="h-4 w-4" />
                Send Enquiry
              </button>
              <button
                onClick={() => document.querySelector('#products')?.scrollIntoView({ behavior: 'smooth' })}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/5 px-7 py-3.5 text-sm font-semibold text-white transition-all hover:bg-white/10"
              >
                Browse Products
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
